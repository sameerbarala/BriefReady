# Implementation plan

| Phase | Acceptance criteria | Status and evidence |
| --- | --- | --- |
| 1 | One Next.js project with strict TypeScript, lockfile and project instructions | Complete. npm installation and TypeScript checks passed |
| 2 | Shared models, request schemas and response contracts | Complete. Type checks and Vitest schema tests passed |
| 3 | GroqCloud by default, explicit OpenAI option and bounded API routes | Implemented. GroqCloud transport, both analysis routes and provider-aware health passed in controlled tests. Live credentials pending |
| 4 | Evidence verification and classifications | Complete. Domain tests cover exact, repeated, overlapping and invalid quotes |
| 5 | Readiness, risks and client questions | Complete. Domain and browser tests cover score, ranking and deduplication |
| 6 | Landing, input and results pages | Complete. Browser tests and visual inspection at desktop and mobile widths |
| 7 | Editable brief, checklist, copy and exports | Complete. Browser tests cover edits, check state, clipboard, download and print view |
| 8 | Client clarifications and conflict review | Complete. Integration and browser tests cover signed state, preserved edits and decision updates |
| 9 | Accessible controls and responsive layout | Implemented. Desktop/mobile browser checks, visible focus styles and accessibility labels |
| 10 | Error handling, regressions and dependency review | Complete. 50 Vitest and 8 Playwright tests passed. The initial npm audit reported zero advisories |
| 11 | Production build and deployment setup | Build and local production smoke passed. Public deployment pending |
| 12 | Setup, architecture, testing, feature audit and AI disclosure | Complete. See the companion documents |

See the later audit below for local live-provider evidence and [Round 2 progress](ROUND2_PROGRESS.md) for the completed proposal comparison. Publication, public deployment, shared edge enforcement and physical-device verification remain open.


## Round 2 reliability follow-up

- Added clause-level extraction guidance, deterministic coverage by project type, exact-evidence safeguards, and conflict handling after clarification.
- Added 15 semantic regression cases and a separate credential-backed Groq evaluation harness.
- Live semantic validation remains a release check. The deterministic replay covers the reported failure and downstream behavior.

## Round 2 product refinement

- Give appearance preferences a Design category and consolidate overlapping questions about the same overall visual direction while keeping exact source spans.
- Check for separate form field and recipient decisions and gallery content responsibilities when the project requests those capabilities.
- Make the anonymous path from intake to brief review shorter with a focused request editor, compact requirement rows, classification filters and keyboard-accessible analysis tabs.
- Make client answers and their evidence easy to find. Keep checklist progress, manual draft edits and exports available throughout the review.

## Independent Round 2 audit

- Rechecked anonymous production navigation and the eight mandatory workflow steps using a live GroqCloud result. The independent audit also exercised state preservation, clipboard, Markdown, print and hosted-build prerequisites.
- Added milestone normalisation, downstream deduplication, targeted clarification of aliases, and conservative safeguards for explicit exclusions, conditional scope, numerical claims and contradictory dates or total project budgets.
- Added 21 independent scenarios and a separate synthetic live harness. See `JUDGE_AUDIT.md` for evidence, model quality limits and the provisional rubric assessment. The original Round 1 submission was unavailable for comparison.
- Public rollout remains pending. Configure shared edge throttling, server-only credentials, a dedicated signing secret and a judge-facing production smoke test.
- Round 3 remains scoped to separate semantic evidence auditing, requirement dependency and blocked-development analysis, and versioned brief history with explicit conflict resolution.
