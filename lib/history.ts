import { budgetQualifier } from "./budget-meaning";
import { dependencyGraphSchema, inspectDependencies } from "./dependency-graph";
import { z } from "zod";
import { analysisSchema, MAX_CLARIFICATIONS, sourceSchema, type AnalysisResult, type Requirement } from "./models";

export const STORAGE_KEY = "briefready:project";
export const MAX_REVISIONS = 50;
const maxStorage = 1_500_000;
const draftSchema = z.string().max(250_000).nullable();
const snapshotSchema = analysisSchema.omit({ state: true, sources: true, projectId: true, revisionId: true,
  expiresAt: true, conflictChoices: true, revisable: true, clarifications: true }).extend({
  dependencies: dependencyGraphSchema.nullable().optional(),
}).strict();
const parseSnapshot = snapshotSchema.strip();
const revisionSchema = z.strictObject({
  id: z.uuid(), number: z.number().int().positive(), parentId: z.uuid().nullable(),
  created: z.iso.datetime(), origin: z.enum(["Initial analysis", "Client clarification", "Request verification", "Answer verification", "Conflict accepted", "Conflict rejected"]),
  snapshot: snapshotSchema, sourceIds: z.array(z.string()).max(MAX_CLARIFICATIONS + 1),
  answerId: z.string().regex(/^answer-\d+$/).optional(), draft: draftSchema, done: z.array(z.string()).max(300),
});
const historySchema = z.strictObject({
  projectId: z.uuid(), sources: z.array(sourceSchema).max(MAX_CLARIFICATIONS + 1),
  latestRevisionId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  revisions: z.array(revisionSchema).min(1).max(MAX_REVISIONS),
}).superRefine(({ revisions, sources }, ctx) => {
  const sourceIndex = new Map(sources.map((source) => [source.id, source]));
  const ids = new Set<string>();
  if (sourceIndex.size !== sources.length || sources[0]?.id !== "request" ||
      sources.some(({ id, kind }, index) => index === 0 ? kind !== "request" : kind !== "clarification" || id !== `answer-${index}`)) ctx.addIssue({ code: "custom", message: "Invalid sources" });
  revisions.forEach((revision, index) => {
    const parent = revisions[index - 1];
    if (revision.number !== index + 1 || revision.parentId !== (parent?.id ?? null) ||
        (parent && parent.created > revision.created) || ids.has(revision.id) ||
        revision.sourceIds[0] !== "request" || (revision.answerId && !revision.sourceIds.includes(revision.answerId)) || revision.sourceIds.some((id, position) => id !== sources[position]?.id) ||
        parent?.sourceIds.some((id, position) => revision.sourceIds[position] !== id)) {
      ctx.addIssue({ code: "custom", message: "Invalid revision chain" });
    }
    const evidence = [
      ...revision.snapshot.requirements.flatMap((row) => row.evidence),
      ...revision.snapshot.conflicts.flatMap((row) => row.evidence),
      ...(revision.snapshot.resolutions ?? []).flatMap((event) => [event.selected, ...event.previous ? [event.previous] : [], ...event.alternatives]),
    ];
    const available = new Set(revision.sourceIds);
    if (evidence.some(({ sourceId, start, end, quote }) => !available.has(sourceId) || start < 0 ||
        sourceIndex.get(sourceId)?.text.slice(start, end) !== quote)) {
      ctx.addIssue({ code: "custom", message: "Invalid snapshot evidence" });
    }
    ids.add(revision.id);
  });
});
const savedSchema = z.strictObject({
  version: z.literal(1), history: historySchema, result: analysisSchema.omit({ sources: true }).extend({
    state: z.string().max(320_000).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/),
    dependencies: dependencyGraphSchema.nullable().optional(),
  }).strict(),
  draft: draftSchema, draftAtEdit: draftSchema, done: z.array(z.string()).max(300),
}).refine(({ history, result }) => result.projectId === history.projectId &&
  (!history.latestRevisionId || history.latestRevisionId === result.revisionId) &&
  history.sources.slice(1).every(({ id, text }, index) => result.clarifications[index]?.id === id && result.clarifications[index].text === text) &&
  result.clarifications.length === history.sources.length - 1);

export type ProjectHistory = z.infer<typeof historySchema>;
export type Revision = z.infer<typeof revisionSchema>;
type Snapshot = Revision["snapshot"];

function freeze<T extends object>(value: T): T {
  for (const entry of Object.values(value)) if (entry && typeof entry === "object" && !Object.isFrozen(entry)) freeze(entry);
  return Object.freeze(value);
}

const normalize = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ").replace(/[.!]+$/, "");
const evidenceKey = ({ sourceId, start, end }: Requirement["evidence"][number]) => [sourceId, start, end];
const qualifier = (row: Requirement) => row.category === "budget"
  ? row.evidence[0] && budgetQualifier(row.evidence[0].quote)
  : row.scopeQualifier;

function changes(before: Requirement, after: Requirement) {
  const fields: string[] = [];
  if (before.category !== after.category) fields.push("Category");
  if (before.status !== after.status) fields.push("Classification");
  if (before.intent !== after.intent) fields.push("Intent");
  if (qualifier(before) !== qualifier(after)) fields.push("Qualifier");
  const wording = (row: Requirement) => normalize(row.commitmentDisplay ?? row.description);
  if (!(after.category === "budget" && before.evidence.length && after.evidence.length) && wording(before) !== wording(after)) fields.push("Wording");
  if (before.semanticAudit?.verdict !== after.semanticAudit?.verdict || before.semanticAudit?.needsReview !== after.semanticAudit?.needsReview)
    fields.push("Semantic verdict");
  if (JSON.stringify(before.evidence.map(evidenceKey)) !== JSON.stringify(after.evidence.map(evidenceKey)) ||
      (before.currentEvidenceCount ?? before.evidence.length) !== (after.currentEvidenceCount ?? after.evidence.length)) fields.push("Evidence");
  return fields;
}

type RequirementChange = { kind: "added" | "removed" | "modified" | "reconciled"; before?: Requirement; after?: Requirement; fields: string[] };

export function compareSnapshots(before: Snapshot | undefined, after: Snapshot) {
  const rows: RequirementChange[] = [];
  const old = new Map(before?.requirements.map((row) => [row.id, row]));
  for (const row of after.requirements) {
    const previous = old.get(row.id);
    if (previous) {
      old.delete(previous.id);
      const fields = changes(previous, row);
      if (fields.length) rows.push({ kind: "modified", before: previous, after: row, fields });
    }
    let reconciled = false;
    for (const { formerId: retired } of (after.aliases ?? []).filter(({ decisionId }) => decisionId === row.id)) {
      const alias = old.get(retired);
      if (alias && !after.requirements.some(({ id }) => id === retired)) {
        old.delete(retired);
        reconciled = true;
        rows.push({ kind: "reconciled", before: alias, after: row, fields: ["Decision identifier reconciled"] });
      }
    }
    if (!previous && !reconciled) rows.push({ kind: "added", after: row, fields: [] });
  }
  for (const row of old.values()) rows.push({ kind: "removed", before: row, fields: [] });
  const introduced = after.conflicts.filter(({ id }) => !before?.conflicts.some((conflict) => conflict.id === id));
  const closed = (before?.conflicts ?? []).filter(({ id }) => !after.conflicts.some((conflict) => conflict.id === id));
  const resolved = after.questions.filter(({ id, status }) => status === "resolved" &&
    !before?.questions.some((question) => question.id === id && question.status === status));
  const counts = { added: 0, removed: 0, modified: 0, reconciled: 0 };
  for (const { kind } of rows) counts[kind]++;
  const priorActivities = inspectDependencies(before?.dependencies)?.activities ?? [];
  const activityChanges = (inspectDependencies(after.dependencies)?.activities ?? []).flatMap(({ node, status }) => {
    const previous = priorActivities.find((item) => item.node.id === node.id);
    return previous && previous.status !== status ? [{ label: node.label, before: previous.status, after: status }] : [];
  });
  return { rows, counts, introduced, closed, resolved, activityChanges };
}

export function recordRevision(history: ProjectHistory | null, result: AnalysisResult, origin: Revision["origin"],
  draft: string | null, done: string[], answerId?: string): ProjectHistory {
  const { sources } = result;
  const projectId = result.projectId ?? history?.projectId ?? crypto.randomUUID();
  const snapshot = parseSnapshot.parse(result);
  const previous = history?.revisions.at(-1);
  const difference = compareSnapshots(previous?.snapshot, snapshot);
  const material = !previous || difference.rows.length || difference.introduced.length || difference.closed.length ||
    difference.resolved.length || difference.activityChanges.length || (previous.snapshot.resolutions?.length ?? 0) !== (snapshot.resolutions?.length ?? 0);
  const sameProject = history && history.projectId === projectId;
  // Whole source texts are stored once. Unresolved answers remain visible even when no revision is created.
  const sourceIndex = sameProject && history.sources.length === sources.length ? history.sources : freeze(structuredClone(sources));
  if (sameProject && (!material || history.revisions.length >= MAX_REVISIONS)) {
    return { ...history, sources: sourceIndex, latestRevisionId: result.revisionId };
  }
  const parent = sameProject ? previous : undefined;
  const revision = freeze({
    id: crypto.randomUUID(), number: (parent?.number ?? 0) + 1, parentId: parent?.id ?? null,
    created: [parent?.created ?? "", new Date().toISOString()].sort()[1],
    origin, snapshot: structuredClone(snapshot), sourceIds: sources.map(({ id }) => id), ...(answerId && { answerId }), draft, done: [...done],
  });
  return { projectId, sources: sourceIndex, latestRevisionId: result.revisionId, revisions: [...(sameProject ? history.revisions : []), revision] };
}

export function restoreProject(storage: Pick<Storage, "getItem">) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return null;
  if (raw.length > maxStorage) throw new Error("Saved project exceeds the storage limit");
  const { result, history, ...rest } = savedSchema.parse(JSON.parse(raw));
  return { ...rest, history: freeze(history), result: { ...result, sources: history.sources } };
}

export function saveProject(storage: Pick<Storage, "setItem">, history: ProjectHistory, result: AnalysisResult, draft: string | null,
  draftAtEdit: string | null, done: string[]) {
  const current = analysisSchema.omit({ sources: true }).parse(result);
  const encoded = JSON.stringify({ version: 1, history, result: current, draft, draftAtEdit, done });
  if (encoded.length > maxStorage) throw new Error("Saved project exceeds the storage limit");
  storage.setItem(STORAGE_KEY, encoded);
}

export function exportHistory(history: ProjectHistory, result: AnalysisResult, draft: string | null, done: string[]) {
  const { clarifications } = result;
  const json = JSON.stringify({ version: 1, history, clarifications, draft, done }, null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "briefready-project-history.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
