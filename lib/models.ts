import { z } from "zod";
import { dependencyGraphSchema } from "./dependency-graph";

export const MAX_REQUEST = 12_000;
export const MAX_ANSWER = 2_000;
export const MAX_CLARIFICATIONS = 30;
export const categories = [
  "scope", "objective", "deliverables", "features", "design", "constraints", "timeline",
  "budget", "responsibilities", "acceptance", "revisions", "integrations", "hosting",
] as const;
export const categoryLabel: Record<Category, string> = {
  scope: "Scope", objective: "Objective", deliverables: "Deliverables", features: "Features",
  design: "Design", constraints: "Constraints", timeline: "Timeline", budget: "Budget",
  responsibilities: "Responsibilities", acceptance: "Acceptance criteria",
  revisions: "Revisions", integrations: "Integrations", hosting: "Hosting and maintenance",
};

const meaningfulText = (limit: number) => z.string().max(limit).refine((value) => value.trim().length > 0);
export const projectRequestSchema = z.object({ request: meaningfulText(MAX_REQUEST) }).strict();
export const clarificationInputSchema = z.object({
  state: z.string().min(1).max(320_000),
  questionId: z.string().min(1).max(100),
  answer: meaningfulText(MAX_ANSWER),
  projectId: z.uuid().optional(),
  revisionId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict().refine(({ projectId, revisionId }) => Boolean(projectId) === Boolean(revisionId));
export const verificationActionSchema = z.strictObject({
  state: z.string().min(1).max(320_000), projectId: z.uuid(),
  revisionId: z.string().regex(/^[a-f0-9]{64}$/), answerId: z.string().regex(/^(?:request|answer-\d+)$/),
  action: z.literal("verify"),
});
export const conflictActionSchema = z.strictObject({
  state: z.string().min(1).max(320_000),
  projectId: z.uuid(),
  revisionId: z.string().regex(/^[a-f0-9]{64}$/),
  conflictId: z.string().min(1).max(150),
  decisionId: z.string().min(1).max(100),
  alternative: z.number().int().min(0).max(64),
  action: z.enum(["accept", "reject"]),
});
export const sourceSchema = z.object({
  id: z.string(), text: meaningfulText(MAX_REQUEST),
  kind: z.enum(["request", "clarification"]), questionId: z.string().nullable(),
});

const proposedEvidenceSchema = z.object({
  sourceId: z.string().min(1).max(32),
  quote: z.string().min(1).max(500),
  occurrence: z.number().int().min(0).max(MAX_REQUEST).nullable(),
});
export const statusSchema = z.enum(["confirmed", "unclear", "missing"]);
export const prioritySchema = z.enum(["high", "medium", "low"]);
export const proposedDecisionSchema = z.object({
  key: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64),
  category: z.enum(categories),
  description: z.string().trim().min(1).max(240),
  status: statusSchema,
  intent: z.enum(["required", "excluded", "optional", "future", "undecided"]),
  evidence: z.array(proposedEvidenceSchema).max(4),
  explanation: z.string().max(300),
  needsReview: z.boolean(),
  question: z.string().max(220),
});
const conflictProposal = z.object({
  keys: z.array(z.string().max(64)).min(1).max(5),
  explanation: z.string().trim().min(1).max(300),
  evidence: z.array(proposedEvidenceSchema).min(2).max(4),
});
export const extractionSchema = z.object({
  isProjectRequest: z.boolean(),
  title: proposedEvidenceSchema.nullable(),
  summary: z.array(proposedEvidenceSchema).max(3),
  decisions: z.array(proposedDecisionSchema).max(40),
  conflicts: z.array(conflictProposal).max(8),
});
// Clarification never changes the project title or summary.
export const clarificationPatchSchema = extractionSchema.pick({
  isProjectRequest: true, decisions: true, conflicts: true,
}).strict();
export const evidenceSchema = proposedEvidenceSchema.extend({ start: z.number().int(), end: z.number().int() });
export const auditVerdictSchema = z.enum(["supported", "partial", "unsupported", "not_verified"]);
export const auditIssueSchema = z.enum([
  "none", "assumption", "quantity", "budget", "currency", "date", "threshold", "condition",
  "qualifier", "negation", "optional_scope", "future_scope", "hypothetical", "ownership",
  "permission", "scope", "conflict", "superseded", "preference", "misleading_quote",
  "unrelated_evidence", "insufficient_evidence", "invalid_evidence", "unavailable",
]);
export const semanticAuditSchema = z.strictObject({
  verdict: auditVerdictSchema,
  issue: auditIssueSchema,
  explanation: z.string().trim().min(1).max(300),
  availability: z.enum(["completed", "unavailable", "deterministic"]),
  needsReview: z.boolean(),
  suggestedEvidenceIndex: z.number().int().min(0).optional(),
  evidenceIndices: z.array(z.number().int().min(0)).max(8).optional(),
});
export const isSemanticallyRejected = (audit?: z.infer<typeof semanticAuditSchema>) =>
  audit?.verdict === "unsupported" || audit?.verdict === "partial" || audit?.issue === "invalid_evidence";
export const requirementSchema = proposedDecisionSchema.omit({ evidence: true }).extend({
  id: z.string(),
  evidence: z.array(evidenceSchema),
  reviewReason: z.string().nullable(),
  semanticAudit: semanticAuditSchema.optional(),
  scopeQualifier: z.enum(["conditional", "maximum_budget", "preference"]).optional(),
  commitmentDisplay: z.string().max(100).optional(),
  currentEvidenceCount: z.number().int().positive().max(4).optional(),
  contextual: z.literal(true).optional(),
});
export const missingDecisionSchema = requirementSchema.extend({ status: z.literal("missing") });
export const riskSchema = z.object({
  title: z.string(), severity: prioritySchema, explanation: z.string(), action: z.string(), requirementIds: z.array(z.string()),
});
export const clientQuestionSchema = z.object({
  id: z.string(), text: z.string(), priority: prioritySchema, status: z.enum(["open", "resolved", "verification_pending"]),
  requirementId: z.string(),
});
export const deliverableSchema = z.object({
  id: z.string(), description: z.string(), requirementId: z.string(), evidence: z.array(evidenceSchema).min(1), completed: z.boolean(), qualityCheck: z.literal(true).optional(),
});
export const readinessSchema = z.object({
  percentage: z.number().int().min(0).max(100), confirmed: z.number().int(), unclear: z.number().int(), missing: z.number().int(),
  reasons: z.array(z.string()), actions: z.array(z.string()), pendingVerification: z.number().int().positive().optional(),
});
export const briefSchema = z.object({ title: z.string(), markdown: z.string() });
export const clarificationSchema = sourceSchema.extend({
  kind: z.literal("clarification"), questionId: z.string(), question: z.string(), outcome: z.enum(["resolved", "open", "conflict", "review", "pending_verification"]),
  interpretedRequirementId: z.string().optional(),
  followUp: z.string().max(220).optional(),
});
export const conflictSchema = z.object({
  id: z.string(), requirementIds: z.array(z.string()), explanation: z.string(), evidence: z.array(evidenceSchema),
  priorCommitment: requirementSchema.optional(),
});
export const resolutionSchema = z.strictObject({
  conflictId: z.string(), decisionId: z.string(), action: z.enum(["accept", "reject"]),
  selected: evidenceSchema, previous: evidenceSchema.optional(), alternatives: z.array(evidenceSchema), reason: z.string(),
});
export const conflictChoiceSchema = z.strictObject({
  conflictId: z.string(), decisionId: z.string(), alternative: z.number().int().nonnegative(),
  action: z.enum(["accept", "reject"]),
});
export const analysisSchema = z.object({
  title: z.string(), summary: z.string(), sources: z.array(sourceSchema), requirements: z.array(requirementSchema), risks: z.array(riskSchema),
  questions: z.array(clientQuestionSchema), deliverables: z.array(deliverableSchema), readiness: readinessSchema,
  dependencies: dependencyGraphSchema.nullable().optional().catch(null),
  projectId: z.uuid().optional(), revisionId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  expiresAt: z.number().int().optional(),
  aliases: z.array(z.strictObject({ formerId: z.string().max(100), decisionId: z.string().max(100) })).max(400).optional(),
  resolutions: z.array(resolutionSchema).max(32).optional(),
  conflictChoices: z.array(conflictChoiceSchema).optional(),
  revisable: z.array(z.string()).optional(),
  brief: briefSchema, clarifications: z.array(clarificationSchema), conflicts: z.array(conflictSchema), state: z.string(),
});
export type Category = typeof categories[number];
export type ProjectRequest = z.infer<typeof projectRequestSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Extraction = z.infer<typeof extractionSchema>;
export type ProposedDecision = z.infer<typeof proposedDecisionSchema>;
export type ProposedEvidence = z.infer<typeof proposedEvidenceSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type Requirement = z.infer<typeof requirementSchema>;
export type MissingDecision = z.infer<typeof missingDecisionSchema>;
export type Risk = z.infer<typeof riskSchema>;
export type ClientQuestion = z.infer<typeof clientQuestionSchema>;
export type Deliverable = z.infer<typeof deliverableSchema>;
export type ReadinessScore = z.infer<typeof readinessSchema>;
export type ProjectBrief = z.infer<typeof briefSchema>;
export type Clarification = z.infer<typeof clarificationSchema>;
export type Conflict = z.infer<typeof conflictSchema>;
export type AnalysisResult = z.infer<typeof analysisSchema>;

export function verificationPending(row: Requirement) {
  return row.semanticAudit?.verdict === "not_verified" && row.semanticAudit.availability === "unavailable";
}

export function awaitingSourceVerification(row: Requirement, sourceId: string) {
  if (!verificationPending(row)) return false;
  const active = row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length);
  const answer = active.find(({ sourceId }) => sourceId !== "request");
  return (answer?.sourceId ?? active[0]?.sourceId) === sourceId;
}
