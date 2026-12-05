# Implementation plan

| Phase | Acceptance criteria | Status and evidence |
| --- | --- | --- |
| 1 | One Next.js project with strict TypeScript, lockfile and project instructions | Complete. npm installation and TypeScript checks passed |
| 2 | Shared models, request schemas and response contracts | Complete. Type checks and Vitest schema tests passed |
| 3 | Real OpenAI adapter and bounded API routes | Implemented. Mock transport and production unconfigured route passed. Live credentials pending |
| 4 | Evidence verification and classifications | Complete. Domain tests cover exact, repeated, overlapping and invalid quotes |
| 5 | Readiness, risks and client questions | Complete. Domain and browser tests cover score, ranking and deduplication |
| 6 | Landing, input and results pages | Complete. Browser tests and visual inspection at desktop and mobile widths |
| 7 | Editable brief, checklist, copy and exports | Complete. Browser tests cover edits, check state, clipboard, download and print view |
| 8 | Client clarifications and conflict review | Complete. Integration and browser tests cover signed state, preserved edits and decision updates |
| 9 | Accessible controls and responsive layout | Implemented. Desktop/mobile browser checks, visible focus styles and accessibility labels |
| 10 | Error handling, regressions and dependency review | Complete. 37 Vitest and 8 Playwright tests passed. npm audit reported zero advisories |
| 11 | Production build and deployment setup | Build and local production smoke passed. Public deployment pending |
| 12 | Setup, architecture, testing, feature audit and AI disclosure | Complete. See the companion documents |

Open release items are the real-provider smoke test, public deployment, and physical-device verification. A Round 1 comparison needs the original proposal.
