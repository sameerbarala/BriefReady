# Round 2 progress against the original proposal

**BriefReady · SoloByte · CodeAstra India 2026**

This comparison uses the original three-page Round 1 proposal held privately by the participant. The proposal is excluded from the public source tree.

| Original commitment | Round 2 status | Implementation and evidence |
| --- | --- | --- |
| Help freelancers, small agencies and clients turn incomplete email or message requests into scope they can review together | Implemented | The account-free workspace accepts pasted text and exposes decisions about scope, timing, responsibilities and acceptance. Users review and edit the output. |
| Paste → structured AI extraction → server validation → review → checklist and editable brief → copy and clarify | Implemented | Real GroqCloud extraction, Zod validation and same-origin APIs are in `lib/server/` and `app/api/`. The live localhost judge audit exercised all eight required steps. |
| Classify Confirmed, Unclear and Missing and show supporting text | Implemented | The original stays visible. Source spans in the original request and later answers are selectable in the workspace. The deterministic suite and browser tests cover offsets and highlighting. |
| Differentiate through evidence verification | Implemented for exact quotation provenance, partial for semantic support | The server verifies exact text and offsets, drops unusable evidence and conservatively flags some conflicts or qualifications. Verbatim quotes can still be semantically insufficient. See the independent audit. |
| Differentiate through scope-risk prioritisation | Implemented for the initial risk model | Impact-weighted readiness, risks and prioritised questions draw from grounded and unresolved decisions. English-oriented heuristics have limited coverage. |
| Differentiate through the clarification loop | Implemented for a single tab session | Answers become new sources and can update decisions while preserving the original, manual edits and checked items. Conflicts can stay open. Version history and explicit conflict resolution remain future work. |
| Generate an editable brief, confirmed-only checklist and prioritised client questions | Implemented | Copy, checklist state, Markdown, print/PDF layout, manual editing and draft refresh are covered by Chromium workflows. |
| Keep one Next.js/React/TypeScript app with Tailwind, server-side LLM access, Zod, Vitest and Playwright | Implemented | GroqCloud with `openai/gpt-oss-120b` was selected for the free-tier integration. OpenAI remains an explicit alternative. Source and lockfile are local Git artifacts. |
| Keep the MVP anonymous and database-free, keep keys server-side, warn about sensitive text and review provider handling | Implemented in app, hosted safeguards pending | Drafts stay in tab memory. Clarification state is signed, short-lived and carried by the browser. The app names the provider and links its data-controls documentation in the audit. Public edge enforcement and hosted checks remain deployment gates. |
| Track development on GitHub, deploy the MVP to Vercel, and prepare architecture and test evidence | Partial | Local Git history and release documents exist. GitHub publication, Vercel deployment and the hosted judge run are pending. |
| Test vague and explicit requests, contradictions, empty input, malformed model output and API failures. Evaluate at least 20 representative requests | Implemented for deterministic scenarios, partial for live breadth | The independent evaluation used 21 deterministic scenarios and a smaller live sample of five synthetic analyses with two successful clarifications. Cue-based measures and sample limits are documented. |
| Seek anonymised examples or feedback from 3–5 freelancers or student developers where possible | Unverified | No research interviews, external feedback or measured user outcomes are reported. |
| Round 3 refinement, accessibility, deployment testing and final demonstration | Pending | Round 2 covered responsive Chromium and keyboard operation. Real device and assistive-technology checks, the hosted demonstration and the three improvements remain open. |

## Changes and additions

- The proposal left the LLM vendor open based on access and cost. GroqCloud became the default and the server uses structured outputs, bounded retries and redacted errors. A dedicated production signing secret protects client-held state independently of the provider key.
- The repository uses Webpack for production because the local Turbopack CSS worker failed to bind. The existing Next.js architecture, local-only draft storage and anonymous workflow remain in use.
- Round 2 advanced the proposed improvements with coverage profiles, exclusions and contradiction checks, milestone deduplication, readiness explanations, keyboard navigation, checklist continuity and preserving manual edits. Markdown download and browser print-to-PDF arrived early. Saved projects and approval integrations remain future scope.
- Hosted public access is a separate release gate. The in-memory throttles apply to individual instances. The Vercel Hobby deployment plan specifies a combined edge rule and an anonymous hosted workflow.

[Architecture](ARCHITECTURE.md) · [Judge audit and benchmarks](JUDGE_AUDIT.md) · [Release verification](TESTING.md) · [Submission and Round 3 criteria](ROUND2_SUBMISSION.md)
