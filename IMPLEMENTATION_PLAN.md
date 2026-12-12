# Implementation plan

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
- Round 3 implements the separate semantic evidence auditor first. Requirement dependency and blocked-development analysis, and versioned brief history with explicit conflict resolution, are subsequent phases. [Round 3 progress](ROUND3_PROGRESS.md)

## Round 3 dependency engine

The second Round 3 commitment adds validated prerequisite graphs, direct and indirect blockers, question impact and a responsive workspace tab. It uses audited, reviewed scope and regenerates results after clarification. The profile evaluation and fixture, browser and local production checks are documented with the feature. Versioned history uses the stable decision IDs and reviewed-state boundary. [Dependency engine](DEPENDENCY_ENGINE.md)

## Round 3 version history

The workspace records reviewed versions, compares their commitments and evidence, and captures signed decisions to adopt a supported alternative or keep a valid prior commitment. Opt-in tab storage recovers project work after refresh. [Version history](VERSION_HISTORY.md)
