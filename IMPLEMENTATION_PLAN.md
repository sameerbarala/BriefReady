# Implementation plan

## Round 3 release checkpoint · 14 December 2026

All three Round 2 commitments are implemented in the local candidate. Feature work is frozen. The release review preserves the selected Gemini model, exact short-answer evidence, signing and fallback configuration. It aligns health configuration reporting with model-name validation and verifies the candidate with deterministic and browser checks. The public deployment reports Groq and predates the final working-tree revision. Publication, protected judge access for Gemini and separately authorized live acceptance remain release gates. [Testing](TESTING.md) · [Deployment](DEPLOYMENT.md)

## Initial implementation milestones

| Phase | Acceptance criteria | Status and evidence |
| --- | --- | --- |
| 1 | One Next.js project with strict TypeScript, lockfile and project instructions | Complete. npm installation and TypeScript checks passed |
| 2 | Shared models, request schemas and response contracts | Complete. Type checks and Vitest schema tests passed |
| 3 | GroqCloud by default, explicit OpenAI option and bounded API routes | Complete. GroqCloud passed live local and hosted analysis checks, with clarification also verified locally |
| 4 | Evidence verification and classifications | Complete. Domain tests cover exact, repeated, overlapping and invalid quotes |
| 5 | Readiness, risks and client questions | Complete. Domain and browser tests cover score, ranking and deduplication |
| 6 | Landing, input and results pages | Complete. Browser tests and visual inspection at desktop and mobile widths |
| 7 | Editable brief, checklist, copy and exports | Complete. Browser tests cover edits, check state, clipboard, download and print view |
| 8 | Client clarifications and conflict review | Complete. Integration and browser tests cover signed state, preserved edits and decision updates |
| 9 | Accessible controls and responsive layout | Implemented. Desktop/mobile browser checks, visible focus styles and accessibility labels |
| 10 | Error handling, regressions and dependency review | Complete. The 5.2 clarification patch passed 188 Vitest tests and 16 Playwright tests. See the dated verification report for earlier results |
| 11 | Production build and deployment setup | Complete. The GitHub repository and Vercel deployment are public. The owner verified the firewall before enabling AI credentials |
| 12 | Setup, architecture, testing, feature audit and AI disclosure | Complete. See the companion documents |

See the later audit below for local live-provider evidence and [Round 2 progress](ROUND2_PROGRESS.md) for the completed proposal comparison. The deployed analysis and conflict smoke check passed. Physical-device and external user validation remain open. [Production runbook](DEPLOYMENT.md)


## Round 2 reliability follow-up

- Added clause-level extraction guidance, deterministic coverage by project type, exact-evidence safeguards, and conflict handling after clarification.
- Added 15 semantic regression cases and a separate credential-backed Groq evaluation harness.
- The deterministic replay covers the reported failure and downstream behavior. Historical live evaluation used a small synthetic sample.

## Round 2 product refinement

- Give appearance preferences a Design category and consolidate overlapping questions about the same overall visual direction while keeping exact source spans.
- Check for separate form field and recipient decisions and gallery content responsibilities when the project requests those capabilities.
- Make the anonymous path from intake to brief review shorter with a focused request editor, compact requirement rows, classification filters and keyboard-accessible analysis tabs.
- Make client answers and their evidence easy to find. Keep checklist progress, manual draft edits and exports available throughout the review.

## Independent Round 2 audit

- Rechecked anonymous navigation and the eight mandatory workflow steps locally using a live GroqCloud result. The independent audit also exercised state preservation, clipboard, Markdown, print and hosted-build prerequisites.
- Added milestone normalisation, downstream deduplication, targeted clarification of aliases, and conservative safeguards for explicit exclusions, conditional scope, numerical claims and contradictory dates or total project budgets.
- Added 21 independent scenarios and a separate synthetic live harness. See `JUDGE_AUDIT.md` for evidence, model quality limits and the provisional rubric assessment. The original proposal was later located and compared in ROUND2_PROGRESS.md.
- Public rollout is complete. The final source reconciliation patch keeps contradictory budgets and delivery dates open in the hosted travel example. See TESTING.md for observed production evidence.
- The separate semantic evidence auditor was the first Round 3 phase, followed by dependency analysis and versioned brief history. [Round 3 progress](ROUND3_PROGRESS.md)

## Round 3 dependency engine

The second Round 3 commitment adds validated prerequisite graphs, direct and indirect blockers, question impact and a responsive workspace tab. It uses audited, reviewed scope and regenerates results after clarification. The profile evaluation and fixture, browser and local production checks are documented with the feature. Versioned history uses the stable decision IDs and reviewed-state boundary. [Dependency engine](DEPENDENCY_ENGINE.md)

## Round 3 version history

The workspace records reviewed versions, compares their commitments and evidence, and captures signed decisions to adopt a supported alternative or keep a valid prior commitment. Opt-in tab storage recovers project work after refresh. [Version history](VERSION_HISTORY.md)

## Round 3 frontend redesign

The landing page explains the product and opens an editable fictional sample. The workspace groups review, analysis and brief tools, adds a project overview, and uses a responsive Evidence inspector. Production browser checks cover both the existing domain workflows and the new shell. Physical-device and cross-browser accessibility checks remain follow-up work. [Frontend redesign](FRONTEND_REDESIGN.md)

## Master Prompt 9.1 follow-up

Record explicit deferral as future intent, keep it out of current planning, and keep real ambiguities and conflicting commitments available for review. Separate required quality checks from mandatory deliverables. Preserve scoped evidence, stable completion keys and one-version history, and enable read-only comparison when two snapshots exist. [Implementation notes](FRONTEND_REDESIGN.md) · [Verification](TESTING.md)

## Master Prompt 10.1 follow-up

Initial coverage checks now recover recognized compound permissions, tracking and notifications while preserving exact evidence. The reviewed output projection excludes unresolved and unverified claims from confirmed work. The existing graph supports inferred implementation and verification activities for grounded actions that lack a dedicated profile. Regression fixtures cover ten project categories and independent permission and budget review.

## Master Prompt 10.5 follow-up

Added bounded signed permission corrections, explicit quoted replacements for grounded model patches, and an audit-only retry of a recorded answer. Single-value clarifications use focused active context. Broad or ambiguous answers continue through the general patch and verification path. See [Architecture](ARCHITECTURE.md), [AI reliability](AI_RELIABILITY.md) and [Testing](TESTING.md).

## Master Prompt 10.6 follow-up

Implemented a clarification-specific wire schema, closed single-decision planning patches, deterministic selection of existing budget and date alternatives, and quota-aware provider admission. Initial and clarification audit failures can resume from the signed extraction. Reconciliation preserves supporting spans when retiring exact atomic aliases, retires obsolete grants after a proven permission correction, and recognises explicit non-current scope from full clauses. Keep GPT-OSS 20B disabled. The release candidate has a deterministic smoke procedure for desktop and mobile and still needs an authorised bounded live production-build smoke when quota is available. See [AI reliability](AI_RELIABILITY.md) and [Testing](TESTING.md).

## Master Prompt 10.7 follow-up

Gemini Developer API is available as an explicit primary with independent quota admission and an optional, bounded GroqCloud fallback. Structured output, source evidence, signed state and deterministic decision rules stay shared. The permission pipeline distinguishes incompatible compound grants from explicitly linked exceptions. Pending verification remains recoverable with an audit-only request, including after a tab refresh. The release gate includes mocked provider and inventory regressions, then the separately authorised Gemini smoke and operator eligibility review. [Testing](TESTING.md) · [Deployment](DEPLOYMENT.md)
