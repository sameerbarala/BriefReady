# Versioned brief history and conflict resolution

BriefReady records how each project moved from the original request to reviewed commitments. Open **History** to select any two snapshots and inspect their changes, or **Conflicts** to assess unresolved alternatives and choose the commitment that applies.

## Data and comparison

A project has a server-issued UUID. Each immutable browser snapshot has its own UUID, sequential number, creation time, parent ID and origin. It captures the final reviewed decisions, classification, intent, semantic verdicts, conflicts and adjudications, questions, risks, readiness, generated Markdown, working draft checkpoint and checked item IDs. It also captures the dependency graph with its profile identifier and version. Whole source texts are stored once per project. Each snapshot references the sources it knew about by ID. The latest working state retains answer records, including unresolved attempts.

The initial successful analysis records version 1. A change to requirements, evidence, conflicts, resolved questions, activity status or adjudication generates another version. An unchanged response, tab switch, manual edit, checklist toggle or refresh does not. Older versions stay read-only and are never restored into authoritative state.

Comparison joins stable decision IDs, then follows explicit alias mappings produced by decision reconciliation. It compares classification, intent, wording, exact evidence locations and audit outcomes. Budget qualifiers come from quoted evidence so occasional total-versus-maximum label errors do not decide conflicts or version comparisons. Whitespace and terminal punctuation alone are ignored in wording comparisons. Reconciled IDs are shown alongside their canonical decision and excluded from removed counts. Historical evidence links still point to the original source. Differences in conflicts, resolved questions and activity status are deterministic and use the stored graph.

## Conflict transitions

The existing guarded clarification route checks the HMAC signature, expiry, signed project identity and a digest of the applicable revision. It recomputes valid choices against that state and accepts a decision ID and an evidence index. The browser cannot submit authoritative budget amounts or dates directly. Original disputes offer a selection among valid alternatives. A supported proposal against a confirmed budget or milestone can be accepted, or rejected by retaining the valid prior commitment. Leaving the conflict open keeps both evidence and warnings. Other disagreements use a client question where deterministic selection cannot establish authority.

Explicit decisions have distinct adjudication records. They do not create a client quotation or add a fabricated answer. Each selected budget or milestone is independently parsed and checked against the exact evidence. The semantic audit records that deterministic check and carries unrelated verdicts forward. A later clarification follows the normal provider-backed extraction and semantic audit pipeline. Past alternatives remain in evidence; a new contradictory answer can reopen review. After reconciliation, the app recalculates readiness, risks, questions, dependencies and the generated brief. Manual Markdown stays in the editor. Unchanged checklist items keep their completion state.

Old signed states can be replayed to reproduce a branch because the anonymous service has no shared head across requests. A choice made against a new or incompatible state is rejected. A replay of a valid selection against the same signed state produces the same authoritative state digest. The workspace blocks concurrent submissions and deduplicates material snapshots.

## Browser storage and privacy

Select **Save this project in this tab** to keep the project, original request, answers, signed continuation token, snapshots, draft and checklist in session storage. Each tab has independent updates. A browser may clone session data when duplicating a tab or restore it after a restart. There is no cloud sync. **Clear saved project** asks for confirmation and clears both the saved project and visible workspace; unchecking save removes the persisted copy while keeping the active workspace. Shared-device users should clear data before leaving. The original request and answers may be sent to the configured provider for extraction and semantic verification. Remove unnecessary confidential information before submitting.

The saved envelope is schema version 1 and limited to 1.5 million UTF-16 code units and 50 revisions. Corrupt or incompatible data is not displayed. Quota and availability failures leave the live workspace open and show a warning. Export history as JSON and the working brief as Markdown or PDF before clearing a project or reanalysing. History export contains source text and manual edits but excludes the signed continuation token. An expired token leaves the project readable. Reanalysis starts a new project with a fresh server-issued token and requires confirmation before replacing the workspace.

## Verification

Use Node.js 22 and run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` and `git diff --check`. On Node.js 22.24.0, ESLint, TypeScript, the production build and whitespace checks passed. Vitest passed 249 tests with five opt-in skips. Playwright passed 32 tests with two opt-in skips. Both browser projects verified a five-version workflow with refresh recovery. A separate live GroqCloud run verified both signed conflict outcomes and confirmed the explicit selections made zero upstream calls. [Verification report](TESTING.md)

## Known limits

The deterministic selector covers exact, independently understood single-decision budget and milestone disputes. Unsupported or ambiguous alternatives, competing scope statements and multi-decision conflicts still require clarification. Session storage is optional and browser-specific. History JSON is a read-only export with no import or restore command. Historical semantic and dependency benchmarks retain their original published measurements.

## Commitment presentation and repeat handling

Requirements, Evidence audit, Questions, Conflicts and History use active evidence, open conflicts and adjudication records to label commitments. The current amount or date appears with its source. Historical sections keep superseded approvals, rejected proposals and unselected original alternatives accessible at their original offsets. The generated brief distinguishes an approved commitment from a pending proposal. Confirmation records cite the selected source and retain the prior approval when one existed.

A repeat of the same single amount or calendar date for an unambiguous signed subject returns an unchanged response. The comparison includes currency and parses supported bare amounts in the context of the approved currency. It does not treat a new ceiling, estimate, allocation or conditional offer as equivalent. The unchanged response does not issue a fresh token, record an unresolved answer, create a version or derive a new graph. Distinct proposals and ambiguous wording continue through clarification. Only genuinely new source evidence can bring an old value back into a pending dispute.

Budget qualifier claims are checked against their enclosing source clause. Comparisons track the financial qualifier independently of proposal and approval status. Existing frozen snapshots retain the content originally recorded. Signed tokens remain stateless, so an older valid token can still reproduce an independent branch.

## Timeline and comparisons

History puts the latest immutable snapshot first. Compare any two versions to see readiness, requirement, conflict, question and activity changes. On mobile each comparison row stacks its before and after values with the version shown on each side. Exact quotations open the Evidence inspector with their historical role. [Frontend redesign](FRONTEND_REDESIGN.md)
