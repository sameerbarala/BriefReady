# BriefReady · Round 2 submission

**Team** SoloByte
**Event** CodeAstra India 2026, Round 2 — The Build
**Deadline** 8 December 2026, 10:00 AM IST
**Working project URL** Pending verified public production deployment
**Source repository URL** Pending verified GitHub publication

## Problem, solution and contribution

Freelancers and small development teams often receive requests with undeclared scope, ownership, deadlines or acceptance criteria. BriefReady turns the request into an editable brief, keeps source evidence visible and helps users ask targeted questions before promising work. Clients can answer those questions in plain language and the user records the answers as additional evidence.

SoloByte has one participant responsible for product planning, design, frontend and backend development, provider integration, validation, documentation and the submission. OpenAI Codex made substantial development contributions, including architecture, application code, tests and technical writing. [AI disclosure](AI_DISCLOSURE.md)

## Completed workflow

- Anonymous paste-to-analysis workspace with labelled samples, exact source highlighting and Confirmed, Unclear and Missing classifications.
- Scope risks, explainable weighted readiness, ranked client questions and a confirmed-only deliverables checklist.
- Clarifications with original and answer evidence, conflict flags, resolved-question and risk updates, continued checklist progress and preservation of manual edits.
- Editable Markdown brief, clipboard tools, Markdown download and browser print/PDF output.
- Responsive layouts and keyboard controls, bounded API requests and provider retries, safe error messages and a health endpoint.

The application differentiates through **evidence verification**, **scope-risk prioritisation** and a **clarification loop with new evidence**. The proposal left the provider open. Round 2 selected GroqCloud, added local coverage and conflict heuristics, and delivered Markdown and print export ahead of the original future-scope outline. Version history, explicit conflict resolution and user research remain open. [Round 1 comparison](ROUND2_PROGRESS.md)

## Architecture and implementation

One Next.js App Router application uses React, strict TypeScript, Tailwind CSS, Lucide and Zod. Vitest covers logic and route behavior. Playwright covers the Chromium browser flow. The browser sends requests to same-origin Node.js endpoints. The server sends structured prompts to GroqCloud using `openai/gpt-oss-120b`, validates the response, checks source spans and derives the requirements, risks, brief and checklist. One bounded retry can recover from a transient or malformed response. HMAC-SHA-256 protects the integrity of 12-hour clarification state held by the browser. The application has no database or login. [Architecture](ARCHITECTURE.md)

## Evaluation evidence

The earlier independent audit used 21 authored deterministic scenarios with seeded extraction proposals and five live synthetic GroqCloud analyses with two successful clarification calls. It used predeclared concepts and source anchors. Cue matching can miss valid phrasing or separately expressed parts of a fact. Exact quotation checks verify substring provenance. A human still verifies that quoted words actually support the claim.

| Measure | Deterministic fixtures | Five live analyses |
| --- | ---: | ---: |
| Confirmed precision against expected cues | 68/69 (98.6%) | 16/18 (88.9%) |
| Confirmed recall against expected cues | 68/72 (94.4%) | 17/18 (94.4%) |
| Unclear decision coverage | 21/21 | 8/8 |
| Expected missing decision coverage | 14/15 | 5/7 |
| Exact source spans | 96/96 | 27/27 |
| Explicit exclusions covered | 13/14 | 4/4 |
| Open questions matching expected topics | 39/90 | 13/27 |

The five live analysis operations took **1.756–3.416 seconds** end to end. The two clarifications took **0.786 and 1.006 seconds**. Those measurements include actual GroqCloud access from locally exercised routes and the localhost browser. They are a small convenience sample. A later release smoke test on localhost recorded **3.955 seconds** for one analysis and **0.826 seconds** for one clarification, both HTTP 200. Hosted timing is pending. The audit records the per-scenario measurements, manual review and model misses. [Judge audit](JUDGE_AUDIT.md)

The release gate passed ESLint, TypeScript, the Node.js 22 Webpack production build, 121 Vitest cases and 14 default Playwright cases. A separate live browser case passed. [Release verification](TESTING.md)

## Privacy, security and limitations

GroqCloud receives the project request, submitted answers and context necessary for clarification. The interface identifies the provider, advises against pasting confidential details and keeps the editable draft in tab memory. Its privacy and data terms apply. The backend uses server-only keys and requires a dedicated production signing secret. HMAC protects integrity and HTTPS protects traffic in transit. Input and streamed-body caps, redacted errors and escaped text rendering protect normal request handling. Production edge controls and anonymous access require hosted verification. Free plan quota can still be exhausted by concurrent users.

Readiness is heuristic. Grounding and conflict rules can miss semantic errors, edge cases and non-English wording. Users must verify claims, omissions and priorities. BR-006 (inconsistent wording/casing) and BR-007 (generic labels) remain partially addressed. Chromium emulation does not establish real-device or assistive-technology coverage. No external user feedback is claimed. [Verification](TESTING.md) · [Deployment gates](DEPLOYMENT.md)

## Planned Round 3 improvements

| Improvement | Round 2 baseline | Proposed enhancement and user value | Acceptance criteria |
| --- | --- | --- | --- |
| Semantic Evidence Auditor | Exact spans and targeted number, scope and condition safeguards | Independently assess whether a quote supports the full claim and flag weak evidence before users commit | In a labelled set of at least 30 claim/quote pairs, flag at least 90% of unsupported pairs and retain at least 90% of supported pairs. Include negation, numbers and conditions. Keep source spans inspectable. |
| Requirement Dependency Engine | Open decisions are ranked independently | Link decisions to dependent development activities and explain what is blocked and why | In at least 10 labelled briefs, identify at least 90% of expected blocker-to-activity links and clear a blocked status only after every prerequisite resolves. Cover one transitive chain and a cycle. |
| Versioned Brief History and Conflict Resolution | Signed current snapshot, retained source text and independently edited draft | Preserve revisions and manual text, show changes side by side and record an explicit scope decision with evidence | Browser tests cover three revisions, side-by-side comparison, accept/reject outcomes for a conflicting answer, retained manual edits and original evidence, and a checked item surviving an unrelated change. |
