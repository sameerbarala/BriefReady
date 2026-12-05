import { verifyEvidence } from "./evidence";
import {
  categoryLabel, type Category, type Clarification, type ClientQuestion, type Conflict,
  type Extraction, type ProposedDecision, type Requirement, type Risk, type Source,
} from "./models";

const priority = { high: 0, medium: 1, low: 2 } as const;
const impact: Record<Category, Risk["severity"]> = {
  scope: "high", objective: "medium", deliverables: "high", features: "medium",
  constraints: "medium", timeline: "high", budget: "high", responsibilities: "medium",
  acceptance: "high", revisions: "medium", integrations: "high", hosting: "medium",
};
const riskImpact: Record<Category, string> = {
  scope: "Unclear boundaries make estimating effort and handling change requests harder.",
  objective: "The work may solve a different problem than the client expects.",
  deliverables: "The client and team may expect different hand-off items.",
  features: "An underspecified capability can lead to extra development and revisions.",
  constraints: "Late constraints can force design or implementation changes.",
  timeline: "An undefined milestone makes scheduling and dependencies harder to coordinate.",
  budget: "Budget assumptions can put the proposed scope outside the client's expectations.",
  responsibilities: "Missing ownership can delay inputs, approvals or hand-off.",
  acceptance: "Without acceptance criteria, the client and team may disagree on when work is done.",
  revisions: "Unbounded revisions can add work after a first delivery.",
  integrations: "Unknown access, platform limits or dependencies can change feasibility and effort.",
  hosting: "The launch or hand-off may stall if ongoing ownership is unclear.",
};

const normalise = (text: string) => text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
const uncertain = /\b(?:if|maybe|might|could|optional|possibly|nice to have|someday|in the future|phase (?:two|2)|asap|affordable|user[- ]friendly)\b/i;
const excluded = /\b(?:do not|don’t|don't|must not|should not|without|exclude|no\s|not required)\b/i;
const deliverableCategories: Category[] = ["scope", "deliverables", "features", "integrations"];
const slugToId = (key: string) => `decision-${key}`;
const questionId = (key: string) => `question-${key}`;
const supportedText = (requirement: Requirement) => requirement.evidence.map(({ quote }) => quote).join(" / ");

function groundDecision(candidate: ProposedDecision, sources: Source[]): Requirement {
  const evidence = candidate.status === "missing" ? [] : candidate.evidence
    .map((span) => verifyEvidence(span, sources)).filter((span) => span !== null);
  let reviewReason: string | null = null;
  if (candidate.status !== "missing") {
    if (!evidence.length || evidence.length !== candidate.evidence.length) {
      reviewReason = "Some or all supporting quotations could not be located exactly.";
    } else if (candidate.needsReview) {
      reviewReason = "The meaning of the source needs human review.";
    } else if (candidate.status === "confirmed" && (
      ["optional", "future", "undecided"].includes(candidate.intent) ||
      evidence.some(({ quote }) => uncertain.test(quote) || (candidate.intent === "required" && excluded.test(quote)))
    )) {
      reviewReason = "The quotation contains a qualifier or exclusion that needs human review.";
    }
  }
  return {
    ...candidate,
    id: slugToId(candidate.key),
    status: reviewReason ? "unclear" : candidate.status,
    evidence,
    reviewReason,
  };
}

function sameEvidence(left: Requirement, right: Requirement) {
  return Boolean(left.evidence.length && right.evidence.length) &&
    left.evidence.map(({ quote }) => normalise(quote)).sort().join("|") === right.evidence.map(({ quote }) => normalise(quote)).sort().join("|");
}

function groundConflicts(extraction: Extraction, sources: Source[], batch: string): Conflict[] {
  return extraction.conflicts.flatMap((conflict, index) => {
    const evidence = conflict.evidence.map((span) => verifyEvidence(span, sources));
    const distinct = new Set(evidence.map((span) => span && `${span.sourceId}:${span.start}:${span.end}`));
    if (evidence.some((span) => !span) || distinct.size < 2) return [];
    return [{ id: `conflict-${batch}-${index}`, explanation: conflict.explanation,
      requirementIds: conflict.keys.map(slugToId), evidence: evidence.filter((span) => span !== null) }];
  });
}

export interface AnalysisSnapshot {
  title: string;
  summary: string;
  sources: Source[];
  requirements: Requirement[];
  conflicts: Conflict[];
  clarifications: Clarification[];
  resolved: ClientQuestion[];
}

function markDisputed(requirements: Requirement[], conflicts: Conflict[]) {
  return requirements.map((row): Requirement => conflicts.some(({ requirementIds }) => requirementIds.includes(row.id))
    ? { ...row, status: "unclear", reviewReason: "The source contains a potential contradiction. Confirm which commitment applies." }
    : row);
}

function distinctDecisions(rows: Requirement[]) {
  const seen = new Set<string>();
  const reviewFirst = rows.toSorted((a, b) => Number(Boolean(b.reviewReason)) - Number(Boolean(a.reviewReason)));
  const keep = new Set(reviewFirst.filter((row) => {
    const label = normalise(row.description);
    const spans = row.evidence.map(({ sourceId, start, end }) => `${sourceId}:${start}:${end}`).sort().join("|");
    const keys = [`text:${row.category}:${label}`, ...(spans ? [`span:${spans}`] : [])];
    if (keys.some((signature) => seen.has(signature))) return false;
    keys.forEach((signature) => seen.add(signature));
    return true;
  }));
  return rows.filter((row) => keep.has(row));
}

function groundedSummary(requirements: Requirement[], proposed: Extraction["summary"], sources: Source[]) {
  const confirmed = requirements.filter(({ status }) => status === "confirmed");
  const valid = proposed.map((item) => verifyEvidence(item, sources)).filter((span) =>
    span && confirmed.some((row) => row.evidence.some((item) => item.sourceId === span.sourceId && item.start === span.start && item.end === span.end)));
  return valid.length ? valid.map((span) => span?.quote).join(" / ") :
    confirmed.filter(({ category }) => ["scope", "objective", "deliverables"].includes(category)).slice(0, 2).map(supportedText).join(" / ");
}

export function initialSnapshot(extraction: Extraction, source: Source): AnalysisSnapshot {
  const sources = [source];
  const conflicts = groundConflicts(extraction, sources, "request");
  const rows = new Map<string, Requirement>();
  for (const candidate of extraction.decisions) {
    const row = groundDecision(candidate, sources);
    const previous = rows.get(row.key);
    if (!previous) rows.set(row.key, row);
    else if (previous.evidence.length && row.evidence.length && !sameEvidence(previous, row)) {
      conflicts.push({
        id: `conflict-request-duplicate-${conflicts.length}`, requirementIds: [row.id],
        explanation: "Two different quotations were assigned to the same decision. Confirm the intended scope.",
        evidence: [...previous.evidence, ...row.evidence],
      });
    } else if (previous.status === "missing" && row.status !== "missing") rows.set(row.key, row);
  }
  const title = extraction.title && verifyEvidence(extraction.title, sources)?.quote;
  const requirements = distinctDecisions(markDisputed([...rows.values()], conflicts));
  return {
    title: title && title.length <= 80 && !title.includes("\n") ? title : "Project brief",
    sources, requirements, summary: groundedSummary(requirements, extraction.summary, sources),
    conflicts, clarifications: [], resolved: [],
  };
}

export function applyClarification(
  prior: AnalysisSnapshot, extraction: Extraction, source: Source, question: ClientQuestion,
): AnalysisSnapshot {
  const sources = [...prior.sources, source];
  const rows = new Map(prior.requirements.map((row) => [row.key, row]));
  const newConflicts = groundConflicts(extraction, sources, source.id)
    .filter((conflict) => conflict.evidence.some(({ sourceId }) => sourceId === source.id));
  const affected = new Set(newConflicts.flatMap(({ requirementIds }) => requirementIds));
  for (const candidate of extraction.decisions) {
    const row = groundDecision(candidate, sources);
    const previous = rows.get(row.key);
    if (row.status === "missing" || !row.evidence.some(({ sourceId }) => sourceId === source.id)) continue;
    if (prior.conflicts.some(({ requirementIds }) => requirementIds.includes(row.id))) continue;
    if (affected.has(row.id)) {
      if (!previous) rows.set(row.key, row);
      continue;
    }
    if (previous?.status === "confirmed") {
      if (!sameEvidence(previous, row)) {
        newConflicts.push({
          id: `conflict-${source.id}-changed-${newConflicts.length}`, requirementIds: [row.id],
          explanation: "This answer changes or rephrases a previously confirmed commitment. Review both sources before adopting it.",
          evidence: [...previous.evidence, ...row.evidence],
        });
        affected.add(row.id);
      }
      continue;
    }
    if (!previous || previous.id === question.requirementId || row.status === "confirmed") rows.set(row.key, row);
  }
  const conflicts = [...prior.conflicts, ...newConflicts];
  const requirements = distinctDecisions(markDisputed([...rows.values()], conflicts));
  const resolved = requirements.some((row) => row.id === question.requirementId && row.status === "confirmed");
  const outcome = newConflicts.length ? "conflict" : resolved ? "resolved" : "open";
  const clarification: Clarification = { ...source, kind: "clarification", questionId: question.id, question: question.text, outcome };
  return {
    ...prior, sources, requirements, conflicts, summary: groundedSummary(requirements, extraction.summary, sources), clarifications: [...prior.clarifications, clarification],
    resolved: resolved ? [...prior.resolved.filter(({ id }) => id !== question.id), { ...question, status: "resolved" }] : prior.resolved,
  };
}

export function deriveAnalysis(snapshot: AnalysisSnapshot, state = "") {
  const confirmed = snapshot.requirements.filter(({ status }) => status === "confirmed");
  const unresolved = snapshot.requirements.filter(({ status }) => status !== "confirmed");
  const risks = unresolved.map((row): Risk => ({
    title: `${categoryLabel[row.category]} · ${row.description}`,
    severity: row.reviewReason?.includes("contradiction") ? "high" : impact[row.category],
    explanation: row.reviewReason?.includes("contradiction") ? row.reviewReason : riskImpact[row.category],
    requirementIds: [row.id],
    action: row.question.trim() || `Could you confirm this project detail: ${row.description.replace(/[.!?]+$/, '')}?`,
  })).sort((a, b) => priority[a.severity] - priority[b.severity]);
  const questions: ClientQuestion[] = [];
  const seenQuestions = new Set<string>();
  const seenConfirmed = new Set(confirmed.map((row) => normalise(row.description)));
  for (const risk of risks) {
    const row = unresolved.find(({ id }) => id === risk.requirementIds[0])!;
    const subject = normalise(row.description);
    const fingerprint = normalise(risk.action);
    if (seenQuestions.has(fingerprint) || seenConfirmed.has(subject)) continue;
    seenQuestions.add(fingerprint);
    questions.push({ id: questionId(row.key), text: risk.action, priority: risk.severity, status: "open", requirementId: row.id });
  }
  questions.push(...snapshot.resolved.filter(({ requirementId }) => confirmed.some(({ id }) => id === requirementId)));

  const checklistSeen = new Set<string>();
  const deliverables = confirmed.flatMap((row) => {
    const description = supportedText(row);
    const fingerprint = normalise(description);
    if (row.intent !== "required" || !deliverableCategories.includes(row.category) || !description || checklistSeen.has(fingerprint)) return [];
    checklistSeen.add(fingerprint);
    return [{ id: `deliverable-${row.key}`, description, requirementId: row.id, evidence: row.evidence, completed: false }];
  });

  const weight = (row: Requirement) => 3 - priority[impact[row.category]];
  const totalWeight = snapshot.requirements.reduce((total, row) => total + weight(row), 0);
  const confirmedWeight = confirmed.reduce((total, row) => total + weight(row), 0);
  const readiness = {
    percentage: totalWeight ? Math.round(100 * confirmedWeight / totalWeight) : 0,
    confirmed: confirmed.length,
    unclear: unresolved.filter(({ status }) => status === "unclear").length,
    missing: unresolved.filter(({ status }) => status === "missing").length,
    reasons: risks.slice(0, 4).map(({ title }) => title),
    actions: questions.filter(({ status }) => status === "open").slice(0, 3).map(({ text }) => text),
  };
  const markdown = buildBrief(snapshot.title, snapshot.requirements, deliverables.map(({ description }) => description), snapshot.conflicts, snapshot.summary);
  return { ...snapshot, risks, questions, deliverables, readiness, brief: { title: snapshot.title, markdown }, state };
}

const markdownText = (text: string) => text.replace(/[\t\r\n]+/g, " ").replace(/[\\<>&`*_\[\]]/g, "\\$&");

export function buildBrief(title: string, requirements: Requirement[], deliverables: string[], conflicts: Conflict[], summary = "") {
  const confirmed = requirements.filter(({ status }) => status === "confirmed");
  const section = (heading: string, lines: string[]) =>
    [`## ${heading}`, "", ...(lines.length ? lines.map((line) => `- ${markdownText(line)}`) : ["To be confirmed." ]), ""];
  const confirmedFor = (category: Category) => confirmed.filter((row) => row.category === category).map(supportedText);
  return [
    `# ${markdownText(title)}`, "", "AI-assisted working draft for human review.", "",
    ...section("Project overview", summary ? [summary] : confirmedFor("scope")),
    ...section("Project objective", confirmedFor("objective")),
    ...section("Confirmed requirements", confirmed.map(supportedText)),
    "## Deliverables", "", ...(deliverables.length ? deliverables.map((line) => `- [ ] ${markdownText(line)}`) : ["To be confirmed."]), "",
    ...section("Features", confirmedFor("features")),
    ...section("Constraints", [...confirmedFor("constraints"), ...confirmedFor("integrations")]),
    ...section("Budget", confirmedFor("budget")),
    ...section("Timeline", confirmedFor("timeline")),
    ...section("Responsibilities", [...confirmedFor("responsibilities"), ...confirmedFor("hosting"), ...confirmedFor("revisions")]),
    ...section("Acceptance criteria", confirmedFor("acceptance")),
    "## Unresolved decisions", "",
    ...requirements.filter(({ status }) => status !== "confirmed").map(({ description }) => `- To be confirmed · ${markdownText(description)}`),
    ...conflicts.map(({ evidence }) => `- Review conflicting wording · ${markdownText(evidence.map(({ quote }) => quote).join(" / "))}`),
  ].join("\n").trimEnd() + "\n";
}
