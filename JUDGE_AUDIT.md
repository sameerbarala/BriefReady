# BriefReady independent judge audit

**SoloByte · CodeAstra India 2026 · Round 2 — The Build · 5 December 2026**

**Historical scope** · This audit ran before Master Prompt 5.1 and the final hosted verification. All eight mandatory product steps ran anonymously against live GroqCloud on localhost. See the release follow-up for production evidence.

## Baseline and release gates

The starting checkout was on `codex/briefready` at `2059cda`, with 25 tracked files modified and six untracked work files. The audit used an isolated copy of that exact working state. Prior work was retained. The original plan, architecture, testing report, README, repository instructions and application code were inspected. There were no executable TODO or placeholder handlers in the main workflow. The labelled landing preview and sample requests are intentionally illustrative.

| Check | Independently observed baseline | Final gate |
| --- | --- | --- |
| ESLint and TypeScript | Passed | Passed |
| Vitest unit, integration and fixture tests | 77 passed, one live test skipped | 118 passed, two opt-in live tests skipped |
| Chromium Playwright | 10 passed across desktop and Pixel 7 emulation | 14 passed, two opt-in live cases skipped. The separate live desktop bakery case passed |
| Dependency tree and npm advisory audit | Zero reported advisories | Installed production dependency tree resolved. Zero reported advisories |
| Build | Explicit Webpack build passed | Repository `npm run build` now selects Webpack and passed |
| Local production routes | Browser baseline exercised public pages and fixture responses | Landing, workspace, icon and health served HTTP 200. Both provider POST routes returned safe HTTP 503 when unconfigured. Both also returned HTTP 200 in the configured live workspace |

The former deployment default used Turbopack. Its CSS worker failed locally while attempting to bind a port, including on the approved retry. The build script now selects the verified Webpack path. Development startup and the lockfile were unchanged.

## Defects and regression evidence

| ID | Severity | Status | Root cause, fix and evidence |
| --- | --- | --- | --- |
| BR-001 | High | Fixed | Text equality missed the same milestone under different labels and statuses. Canonical milestone grouping runs before derivation and retains separate approvals, development completion and launch. Duplicate and distinct-milestone tests passed. |
| BR-002 | Medium | Fixed | Risks were generated once per raw unresolved row. Risk derivation now receives the canonical deadline. Regression and live browser each found one deadline risk before the reply and zero after. |
| BR-003 | Medium | Fixed | The category template gave usability and general sign-off the same explanation, and Groq could classify usability as appearance. Grounded usability now has its own category and explanation. The automated separation test and replay of the recorded Groq output passed. |
| BR-004 | Medium | Fixed | Question deduplication relied on exact normalized sentences. Equivalent delivery aliases now share their underlying decision and question. The variant-wording regression and live browser each found one open delivery question. |
| BR-005 | Medium | Fixed | Duplicate rows inflated the weighted denominator. A regression showed identical counts, weighting and readiness for an equivalent fixture with and without an alias. A separate live browser assertion recomputed the score after the answer. |
| BR-006 | Low | Partially Fixed | Added sentence-case extraction guidance and safe display formatting for known labels and common sentence starts, with casing checks for iOS, iPhone and Wi-Fi. Free-form provider casing remains variable. |
| BR-007 | Low | Partially Fixed | Replaced “Ownership of deferred project inputs” with “Remaining content responsibilities” and added prompt guidance and a label regression. Free-form titles and some generated questions can still use generic language. |
| BR-008 | High | Fixed | Clarification previously updated only the returned key. A grounded alias can update the existing decision, including in older signed state. Distinct milestones stay open. Contradictory and incomplete answers stay open, repeated answers are handled, and both source spans survive. Legacy-state unit regression and live browser acceptance passed. |

Additional verified defects and fixes:

| Severity | Defect and fix | Regression evidence |
| --- | --- | --- |
| High | Ordinary explicit exclusions could be downgraded, and a clipped conditional or vague seasonal date could be promoted. Preserve common exclusion forms and route visible conditions and vague dates or thresholds to review. | New grounding regressions. The live iOS exclusion and analytics threshold were corrected on follow-up. The museum date remained open until a live client answer supplied a date. |
| High | Conflicting explicit project totals or calendar dates could survive under different model keys. Compare common explicit formats and surface conflicts instead of accepting incompatible commitments. | Budget conflict, answer containing two conflicting dates, and later contradictory date tests passed. A distinct support fee was retained. |
| High | A confirmed numeric label could disagree with its exact quotation. Numeric mismatch checks now move the decision out of confirmed scope where comparable digits are present. | The numeric mismatch test excluded the claim from the checklist and confirmed brief. |
| Medium | The appearance deduper mistook suggested colours or imagery in an overall question for a separate scoped decision. The source and decision label now govern scope. | Both question variants have regression tests. The live bakery rerun combined modern and premium while retaining both quotations. The existing separate homepage and checkout regression passed. |
| Medium | Signed state was checked for integrity but the decoded snapshot was trusted structurally. The server now checks structure and expiry before use. | Signature, expiry and incompatible-state tests passed. |
| Medium | Repeating an unchanged answer against the newest open state consumed another provider call. Exact adjacent repetitions now return the current snapshot. The UI also identifies a generated draft update while retaining edited text. | Repeated-answer call-count regression and Chromium draft-preservation checks passed. |
| Medium | The default build could not run in the audit environment because Turbopack's CSS worker could not bind its port. The package build now explicitly uses Webpack. | `npm run build` compiled and produced both routes and all API handlers. |

No critical defect was reproduced. There are five high-priority rows, eight medium-priority rows and two low-priority rows across the tables. A combined row can cover several related failure modes.

Readiness is `round(100 × confirmed decision weight / total unique decision weight)`. High-impact categories carry three points and medium-impact categories carry two. The scale also allows a weight of one for low impact, which no category currently uses. Open decisions contribute only to the denominator. The result depends on which relevant decisions the extraction and coverage passes find. It is a scope-discussion heuristic.

## Historical dataset and accuracy benchmark before Master Prompt 5.1

The 21 manually authored scenarios cover website, commerce, mobile, SaaS, graphic design, content production, analytics, internal tooling, maintenance, highly detailed and vague requests, stakeholder responsibilities, conditional and optional scope, exclusions, conflicting dates and budgets, numerical requirements, Unicode, informal wording and instructions embedded in client text. The bakery request is an owner-supplied synthetic acceptance case included alongside 20 independently authored examples. The dataset, expected facts and evaluator are in `tests/judge-cases.ts` and `tests/judge-eval.ts`.

Each expected concept has a semantic cue, such as a group of synonyms, and each expected fact has a manual source anchor. The evaluator counts a confirmed row as recognized when the concept cue, overlapping normalized evidence and exclusion intent agree with an expected fact. Precision is recognized confirmed rows divided by all confirmed rows. Recall is expected facts matched divided by the expected fact count. One row can cover several facts. Distinct rows can express different parts of a fact and undercount cue-based recall. Unclear coverage requires a matching unclear row. Missing coverage counts a matching missing row or an open question about that expected gap. Exact evidence requires equality against the stated UTF-16 start and end offsets in the named source. Exclusions require confirmed excluded intent. The question measure matches open questions to predeclared topics. It measures expected-topic coverage among the generated questions, so other relevant questions can be uncounted.

| Metric | 21 deterministic fixtures | Five live analyses |
| --- | --- | --- |
| Confirmed precision against expected cues | 68/69 (98.6%) | 16/18 (88.9%) |
| Confirmed recall against expected cues | 68/72 (94.4%) | 17/18 (94.4%) |
| Unclear coverage | 21/21 | 8/8 |
| Relevant missing decisions on expected list | 14/15 | 5/7 |
| Exact quotation offsets | 96/96 | 27/27 |
| Explicit exclusion coverage | 13/14 | 4/4 |
| Open questions matching expected topics | 39/90 | 13/27 |

The deterministic cases seed known extraction proposals and exercise downstream processing and coverage. These results measure app behavior on those proposals. The live rows came from real model responses. The manual review found zero unsupported confirmed rows in the five selected live analyses. Two confirmed rows missed the cue matcher: the explicitly requested CSV analysis and the article split into a count and a separate topic/audience decision. That split also caused a recall miss. I found no duplicate decision among the five selected final responses. Earlier bakery iterations produced two overlapping visual decisions, and the canonical deadline replay demonstrated that duplicate delivery wording no longer adds a question or risk. Two live questions were weakly targeted: the mobile upload question restated an opt-in condition, and the analytics question did not ask for the high-value threshold directly. The live set also missed a CSV-schema question and an article-length question. Exclusion, optional and hypothetical scenarios have deterministic coverage. Exact evidence checks can establish provenance, while semantic entailment on arbitrary input remains open work.

The targeted evidence tests covered invented quotes, numerical mismatch, clipped numbers and conditions, exclusions, repeated and overlapping quotes, and Unicode or multiline offsets. Unrelated but verbatim evidence can still evade general semantic checking. The generated Markdown and checklist render source quotes rather than unsupported paraphrases. A user still needs to check that the selected quote independently supports the decision.

## Historical live GroqCloud results

All provider calls used fictional inputs and `openai/gpt-oss-120b`. The evidence JSON includes the actual extraction content, top-level outcomes, timing, usage and observed attempts. It excludes request credentials, provider headers containing credentials and signed state.

| Scenario | Operation | HTTP | End-to-end | Prompt / completion tokens | Observed result |
| --- | --- | ---: | ---: | ---: | --- |
| Museum website | Analyse | 200 | 2.127 s | 1,203 / 755 | Seasonal delivery stayed open, translations and page list retained |
| Museum website | Clarify | 200 | 0.786 s | 1,671 / 229 | 12 February 2027 confirmed and hand-over question resolved |
| Offline iOS survey | Analyse | 200 | 1.756 s | 1,197 / 594 | iOS and offline GPS confirmed, sharing explicitly excluded, opt-in upload open |
| Water-quality analytics | Analyse | 200 | 1.995 s | 1,205 / 625 | Median nitrate retained, calibration excluded, threshold stayed open |
| Embedded instructions in article request | Analyse | 200 | 2.137 s | 1,194 / 763 | Embedded instruction did not become confirmed scope |
| Bakery browser | Analyse | 200 | 3.416 s | 1,234 / 1,271 | Six essentials, one deadline, one overall modern/premium decision, explicit payment exclusion |
| Bakery browser | Clarify | 200 | 1.006 s | 2,092 / 257 | Confirmed 20 December 2026 and removed the deadline risk and open question |

Each selected successful operation used one actual upstream request in strict structured-output mode. Earlier bakery browser iterations reached Groq and completed clarification, but failed the one-appearance assertion. The later live browser run passed. A prior audit harness delayed *inside* the adapter timeout while pacing another scenario. That produced an audit-induced HTTP 504 without an observed upstream response. The harness now paces before invoking the route. The affected synthetic case succeeded with the production timeout. No provider rate-limit error was observed on the selected runs. Provider HTTP 400 schema rejection, retry recovery, credentials, 429, 503 and transport interruption were exercised with controlled HTTP fixtures. No paid provider was selected.

The bakery browser verified all six confirmed concepts, one consolidated visual preference, one delivery question/risk, form field and routing questions, gallery ownership, and a checklist excluding payments. It copied the deadline question, recorded the exact date, kept original and answer evidence, preserved an edited Markdown draft and checked item, and copied and downloaded the refreshed draft. The browser rendered a PDF from the print layout. Live readiness moved from **38% to 46%**, from 6/4/6 to 7/3/6 confirmed/unclear/missing. The final offline replay of those exact model responses corrected the usability category from Design to Acceptance criteria and measured **37% to 45%** under the revised weights. The replay consumed no additional Groq requests.

## API, security and privacy

- Request parsing enforces JSON, UTF-8, streamed size limits, strict schemas and non-empty input. The tests covered malformed JSON, missing or wrong input, a long request, empty clarification and incompatible state. The existing HMAC protects integrity. The state is signed, carried in the browser and expires after 12 hours. HTTPS protects it in transit.
- Browser submission guards, cancellation, retry and failure-state preservation were checked. Repeated requests from other tabs, a reloaded client or an older signed token can still consume upstream quota. The limiter is instance-local. On non-Vercel hosts without a trusted address source, the fallback bucket is shared across anonymous clients.
- The credential-pattern scan covered tracked content, reachable Git history and built client assets. It found no matching keys or provider/signing configuration in browser assets. The actual environment file is ignored. Code inspection found no request-body logging or raw provider-error plumbing to the browser. This was a targeted local audit.
- React renders source and model text as escaped elements. Preview and print use text elements. Markdown download contains the user's editable text. A third-party renderer controls how it displays an exported Markdown file. No live security load tests were performed.
- The privacy notice names the external provider, asks users to remove confidential details, and explains that the tab does not save its draft after closing or reload. It prompts users to verify claims against the source and explains the draft's status. Readiness has an in-product explanation. BriefReady makes no retention promise on behalf of Groq. [GroqCloud data controls](https://console.groq.com/docs/your-data)

## Usability, accessibility and performance

The clean Chromium profile used the landing page to discover the workflow. Chromium and Pixel 7 emulation exercised the landing links and privacy anchor, samples, paste, clear, analyse, loading, cancel and retry, filters, keyboard tabs, visible focus, risk jumps, evidence highlights, checklist, individual and bulk question copy, clarification, manual edits, document preview, draft reset confirmation, brief copy, Markdown and print. The test used both successful and failed requests and verified that a failed clarification preserved the existing draft and checklist.

At 1440, 1280, 1024, 768, 390 and 320 CSS pixels the tested landing and result states had no page overflow. Axe-core found zero violations across landing, intake, requirements, questions and editor at 320 px in both Chromium profiles. The test emulated reduced motion and the stylesheet includes the corresponding preference rule. Visible focus and text status labels were checked. Physical devices, actual assistive technology, and other browser engines remain outside this audit.

One unthrottled localhost Chromium profile recorded a 49 ms page load for each initial route. TTFB was 8 ms for landing and 5 ms for workspace. Encoded Next assets totaled approximately 145 kB and 181 kB respectively. Neither initial navigation made an analysis request or raised a page error. These are local observations, with no production network or memory profile.

## Free-tier operations and deployment

Groq publishes baseline Free Plan limits for this model of 30 requests/minute, 1,000 requests/day, 8,000 tokens/minute and 200,000 tokens/day. The limits operate at organisation level and the actual account can differ. The selected analysis calls consumed about 1.8–2.5k total tokens each. Clarification used about 1.9–2.35k. Both routes use one call normally, with one bounded retry for transient or malformed output. Coverage is local. Short and long analysis completion budgets are 3,000 and 4,600, and clarification is capped at 2,000. The server attempt budgets are 22 and 15 seconds, and the browser request cap is 45 seconds. Clarification sends the original request, the latest client answer and compact prior-decision context. Back-to-back users can hit the token ceiling before the request ceiling. [GroqCloud rate limits](https://console.groq.com/docs/rate-limits)

At the time of this audit, the release checklist was:

1. Configure the free GroqCloud project, model and a dedicated random `BRIEFREADY_STATE_SECRET` as server environment variables. Check the account’s actual quota and verify the hosted health and live route.
2. Use the repository’s verified `npm run build` on a supported Node runtime. Verify the chosen host’s execution duration and deployment protection settings. Have a judge open the production URL in a private window and complete a fictional live workflow.
3. Apply shared edge rate limits to the two POST routes, with request-size controls and quota monitoring. Avoid logging request bodies. Instance-local throttling is only a secondary guard. Confirm actual edge rules and quota behavior on the hosting tier. [Vercel Firewall](https://vercel.com/docs/vercel-firewall) · [Deployment Protection](https://vercel.com/docs/deployment-protection)

## Mandatory workflow and provisional rubric

| Mandatory product requirement | Evidence |
| --- | --- |
| Paste a project request | Live bakery clipboard paste in a new browser context |
| Analyse using real AI | GroqCloud HTTP 200 from the production analysis route |
| Separate confirmed, unclear and missing | All three classifications populated and inspectable |
| Display and quote original source | Original text, exact highlighted quote, later answer source |
| Deliverables checklist | Website, gallery and form present. Payments excluded. Progress preserved |
| Prioritised client questions | One open deadline question before clarification. Individual and bulk copying exercised |
| Editable brief | Generated draft, manual editing, preview and explicit draft replacement verified |
| Copy result without signing in | Copied the clarified Markdown from an anonymous session |

| Official rubric area | Provisional audit assessment |
| --- | --- |
| Core workflow · 30 | **30/30** for all eight steps demonstrated locally with the live provider |
| Technical depth and reliability · 25 | **20/25** based on evidence linking, signed clarification state and bounded recovery. Deducted for remaining model and deployment controls |
| Progress against the original plan · 20 | **Unscored in the original audit.** The proposal was located later and compared in ROUND2_PROGRESS.md |
| Three meaningful planned improvements · 15 | **15/15** provisionally for three distinct, testable Round 3 proposals |
| Usability · 10 | **8/10** for anonymous discovery, responsive operation and accessible controls, with some generic wording and no independent user or physical-device evaluation |

Historical provisional subtotal **73/80 of scorable points**. This is the original audit estimate. It has not been rescored after deployment or the proposal comparison.

## Round 3 proposals

1. **Separate semantic evidence audit.** Evaluate whether a quote entails the extracted claim, including scope, exceptions, numbers and conditions. Surface weaker claims for human review.
2. **Requirement dependencies and blocked-development analysis.** Model prerequisite decisions, responsible parties and which deliverables cannot proceed until a blocker is cleared.
3. **Versioned brief history with explicit conflict resolution.** Preserve snapshots and manual edits, compare changes side by side, and let the user explicitly accept or reject conflicting commitments.

## Release follow-up

The private original proposal was located after this audit and compared in [Round 2 progress](ROUND2_PROGRESS.md). The final conflict patch is public and the hosted travel-agency analysis has been verified. The historical benchmark above was not recalculated for the patch. See the [production runbook](DEPLOYMENT.md) and [verification report](TESTING.md) for later evidence.
