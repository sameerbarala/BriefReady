# BriefReady · Round 2 submission

| Field | Submission value |
| --- | --- |
| Event | CodeAstra India 2026 · Round 2 — The Build |
| Team | SoloByte |
| Participant | Sameer Barala |
| Institution | BMS Institute of Technology and Management |
| Deadline | 8 December 2026, 10:00 AM IST |
| Working project | [BriefReady production website](https://briefready-beta.vercel.app) |
| Source code | [BriefReady on GitHub](https://github.com/sameerbarala/BriefReady) |

## Problem, solution and contribution

Freelancers and small development teams often receive client messages with incomplete scope, deadlines, ownership or acceptance criteria. BriefReady turns those messages into editable briefs, links decisions to source wording and helps users clarify scope before committing to work. Clients can answer prioritised questions in plain language.

SoloByte is a one-participant team. Sameer Barala led product planning, design, implementation, provider integration, testing, deployment and documentation. OpenAI Codex provided substantial assistance with architecture, code, tests and documentation. [AI disclosure](AI_DISCLOSURE.md)

## Delivered workflow

| Mandatory workflow step | Delivered behaviour |
| --- | --- |
| Paste a project request | The anonymous workspace accepts a pasted request and offers labelled samples |
| Analyse using real AI | The production backend uses GroqCloud to extract structured project decisions |
| Classify requirements | Confirmed, Unclear and Missing decisions are displayed separately |
| Display and quote the original source | Exact source spans can be selected to highlight the matching text in the request or a client answer |
| Produce a deliverables checklist | Confirmed required work becomes a checklist. Progress survives clarification for unchanged items |
| Prioritise questions | Ranked client questions link to unresolved decisions and scope risks. Users can copy them individually or together |
| Edit the generated brief | Users can edit the Markdown and keep their edits when later answers regenerate the draft |
| Copy without signing in | The workspace supports clipboard copying, Markdown download and browser print or save as PDF |

The workspace displays category-weighted readiness and prioritises risks that can affect cost, timing or acceptance. The clarification loop records answers as new evidence and updates the relevant decisions, risks and readiness. Source-based reconciliation holds conflicting project totals and same-milestone dates open, even when one value is absent from model output. The interface supports desktop and narrow screens. [Feature record](FEATURE_COMPLETION.md)

## Approach and progress from Round 1

The original proposal identified three differentiators. Exact quotation verification links extracted requirements to real client wording. Scope-risk prioritisation helps users decide which questions to ask first. The clarification loop uses new evidence to update the brief while retaining the original request.

Round 1 left provider selection open. Round 2 selected GroqCloud for structured output and free-tier access, strengthened the proposed validation with source reconciliation and delivered Markdown and print/PDF before the original future-scope timeline. The planned single-app GitHub and Vercel architecture shipped. Signed state supports clarification without a database. The original proposal is held privately. [Detailed proposal comparison](ROUND2_PROGRESS.md)

## Architecture, privacy and security

A Next.js App Router application uses React, strict TypeScript, Tailwind CSS, Lucide and Zod. Same-origin Node.js routes call GroqCloud with `openai/gpt-oss-120b` and validate structured output. The server checks exact UTF-16 quote offsets, reconciles supported commitments and derives the brief, checklist, readiness and questions. Upstream calls have bounded timeouts and at most one retry. HMAC-SHA-256 protects the integrity of clarification state, which expires after 12 hours without renewal. Vercel serves the app and GitHub hosts the source.

The interface identifies the provider and advises users to remove confidential details. GroqCloud receives the request, the latest answer and relevant clarification context. The app uses server-only credentials, HTTPS, streamed body limits, runtime schemas, escaped rendering and redacted errors. Work stays in the current tab. The server has no persistent project database. [Architecture](ARCHITECTURE.md)

The production Vercel firewall applies one rule to **POST** requests matching `^/api/(analyse|clarify)/?$`. It permits three requests per IP in a fixed 60-second window and returns HTTP 429 above that limit. Before enabling the provider key, the owner manually observed **503, 503, 503, 429**. Production analysis subsequently succeeded. Per-IP edge throttling complements the app's per-instance counters. [Deployment record](DEPLOYMENT.md)

## Verification and benchmarks

**Master Prompt 5.2 local verification:** BR-013 addressed a clarification failure where currency-free amounts went unrecognized and explicitly superseded amounts were counted as new conflicts. The patched workflow resolves supported budget and deadline replies in the context of the selected question, keeps original evidence, and preserves independent open decisions. **188 Vitest tests and 16 Playwright tests passed, for 204 passing automated tests.** Two opt-in cases were skipped in each default suite. ESLint, TypeScript and the Node.js 22 Webpack build passed. All six real-GroqCloud requests returned HTTP 200 on localhost. The clothing-store case resolved ₹60,000 and 28 February 2027 while preserving prior evidence. A different synthetic case confirmed £7,250 and 30 March 2027 in one answer. The hosted evidence below describes the published 5.1 patch. [BR-013 evidence](TESTING.md)

**Master Prompt 5.1 release checks:** 156 Vitest tests and 14 Playwright tests passed, for **170 passing automated tests**. Each default suite skipped two opt-in tests. ESLint, TypeScript, the Node.js 22 Webpack production build and the targeted privacy scan passed. The final real-GroqCloud localhost run kept both travel-agency disputes open, then resolved them in one clarification to ₹40,000 and 25 January 2027. The analysis and clarification took 3.874 s and 1.386 s, respectively. [Test evidence](TESTING.md)

**Hosted Master Prompt 5.1 verification:** The owner's screenshots showed both competing budgets and dates, both decisions unresolved, four unrelated confirmed requirements and visible contradiction warnings. A direct anonymous API check on 6 December 2026 also found both disputes open with exact source evidence, one high-priority question and risk each, and all four unrelated requirements confirmed. The landing page, workspace, health and analysis returned HTTP 200. The hosted analysis took 3.258 s in that single sample. Clarification and the full browser workflow were verified locally. [Production evidence and scope](TESTING.md)

### Historical benchmark before the conflict patch

The independent audit used **21 deterministic scenarios** with seeded model proposals and **five live synthetic analyses** with two successful clarifications. The evaluator compared expected concepts, evidence anchors and exclusion intent. This cue-based approach can miss valid paraphrases, split facts and relevant questions outside the expected topic list. The five live analyses are a small sample. These scores were measured before Master Prompt 5.1 and were not recalculated for the patch.

| Measure | Deterministic scenarios | Five live analyses |
| --- | ---: | ---: |
| Confirmed precision against expected cues | 68/69 (98.6%) | 16/18 (88.9%) |
| Confirmed recall against expected cues | 68/72 (94.4%) | 17/18 (94.4%) |
| Unclear decision coverage | 21/21 | 8/8 |
| Expected missing decision coverage | 14/15 | 5/7 |
| Exact source spans | 96/96 | 27/27 |
| Explicit exclusions covered | 13/14 | 4/4 |
| Open questions matching expected topics | 39/90 | 13/27 |

Historical live analysis took 1.756–3.416 s. The two clarifications took 0.786 s and 1.006 s. These are end-to-end localhost measurements using real GroqCloud. Exact span verification establishes where a quote occurs. Human review is still needed to determine whether a quote supports the claim. [Historical judge audit](JUDGE_AUDIT.md)

## Limitations

- The model can miss details, produce generic wording or vary its decisions on repeat runs. Unusual language, currency formats and date formats can require manual interpretation. Deterministic coverage rules are English-oriented.
- Readiness is based on the category weights and decisions the system found. Treat it as a cue for scope discussion.
- GroqCloud's free-tier quota is shared across users. Shared networks can hit the same IP allowance, and requests from many IPs can still exhaust the provider quota.
- Drafts and checklist progress live in the current tab. Export work before leaving it. Responsive checks used Chromium and mobile emulation. Physical-device and assistive-technology coverage remain incomplete.
- External user validation and measured impact remain unverified. The evaluation covers fixtures and synthetic live requests.

## Planned Round 3 improvements

| Improvement | Existing Round 2 support | Proposed extension and technical approach | Expected user benefit | Measurable acceptance criteria |
| --- | --- | --- | --- | --- |
| Semantic Evidence Auditor | Exact spans and targeted number, scope and qualifier checks | Run a separate claim-and-quote review with structured support verdicts, preserving source coordinates and routing weakly supported claims to review | See when authentic wording fails to support the full requirement before accepting it | On at least 30 labelled claim/quote pairs, flag ≥90% of unsupported pairs and retain ≥90% of supported pairs. Include negation, quantities and conditions, with inspectable source spans. |
| Requirement Dependency Engine | Category-weighted risks and ranked open questions | Represent decisions and deliverables as a directed prerequisite graph, validate cycles and derive blocked activities with their open prerequisites | Know which work can proceed and which client answer will unblock other work | On at least 10 labelled briefs, identify ≥90% of expected blocker-to-activity links. Clear an activity only after every prerequisite resolves. Cover a transitive chain and a cycle. |
| Versioned Brief History and Conflict Resolution | Basic contradiction detection, clarification-driven resolution, retained evidence and a current editable draft | Store ordered snapshots with linked evidence and change metadata, compare versions side by side and record explicit accept/reject actions for competing instructions | Recover prior wording and see who selected which commitment with its supporting evidence | Browser tests cover three revisions, side-by-side diffs, both conflict outcomes, retained original evidence and manual edits, and checklist continuity after an unrelated change. |
