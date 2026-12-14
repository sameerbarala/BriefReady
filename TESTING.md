# Verification report

## Final Round 3 correctness hotfix · 14 December 2026

Verified on Node.js v26.13.1 against the local Webpack production build with mocked providers and desktop Chromium plus Pixel 7 mobile emulation. All opt-in live provider tests remained skipped.

- Added `tests/urgent-hotfix-contextual.test.ts` (4 Vitest cases) covering the `below 10` on `"At what stock level should an alert trigger?"` reproduction (`Needs evidence review` prevention and zero unnecessary clarification AI calls), all 11 natural answer variations (`below 10`, `less than 10`, `under 10 units`, `10 or below`, `admin`, `admin users`, `email`, `80000`, `10 march`, `yes it is optional`, `Name, SKU, price, quantity, category`), strict vs inclusive threshold semantics, cross-domain ambiguous/repeated/contradictory/unknown answers, and redundant permission-conflict question deduplication.
- Added `tests/round3-hotfix-regressions.test.ts` (9 Vitest cases) covering Bug A (duplicate recipient question prevention), Bug B (initial optional/future clause recovery across multi-clause extractions, `yes it is optional` confirmation, distinction among optional/required/excluded/future/ambiguous `no`), the mandatory 7-answer `inventory107` regression (`admin`, `80000`, `10 march`, `below 10`, `Name, SKU, price, quantity, category`, `admin`, `email`), and cross-domain scenarios across e-commerce, education, healthcare scheduling, booking portals, and internal business apps.
- Added `tests/compound-coverage.test.ts` (8 Vitest cases) covering grouped compound requirements containing both conflicting permissions and non-conflicting tracking/alert actions across inventory management, booking systems, e-commerce, employee management, and healthcare scheduling, as well as omitted actions, overbroad model conflicts, and non-permission grouped tracking/alert rows.
- Added `tests/e2e/round3-hotfix.spec.ts` (desktop and Pixel 7 mobile Playwright cases) covering the full 7-answer `inventory107` browser workflow, grouped compound decomposition in the UI, zero duplicate or optional confirmation questions, tab refresh recovery, dependencies, checklist, history, Markdown download, document preview, and PDF export.
- Verified zero horizontal overflow on desktop (`1440x900`) and mobile (`Pixel 7`) workspace views and confirmed `GET /api/health` without upstream provider calls.

## Round 3 release verification · 14 December 2026

The release review used Node.js 22.24.0, the existing installed dependencies and an isolated copy of the working tree. Playwright used installed Chrome against the production Webpack build with desktop Chromium and Pixel 7 emulation. All opt-in tests were disabled.

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Starting Vitest suite | 503 | 0 | 6 |
| Starting Playwright suite | 58 | 0 | 2 |
| Final Vitest suite | 504 | 0 | 6 |
| Final Playwright suite | 58 | 0 | 2 |
| Final combined | 562 | 0 | 8 |

ESLint, TypeScript, the production build and Git whitespace checks passed. The added model-name health regression reproduced the false positive before the fix and passed afterward. The owner separately reported passing seven contextual short-answer cases. These results cover deterministic fixtures and automated browser flows. No live provider test ran during this review. Earlier live Groq and Gemini records below are historical. Hosted GETs verified the existing landing, workspace and Groq health response without provider usage.

| Acceptance area | Primary regression evidence |
| --- | --- |
| Audit verdicts, exact sources and audit-only recovery | `auditor.test.ts`, `provider-response.test.ts`, `reliability106.spec.ts`, `workspace.spec.ts` |
| Dependency states, indirect blockers, optional scope and question impact | `dependencies.test.ts`, `dependency-integration.test.ts`, `contextual-answers.test.ts`, `workspace.spec.ts` |
| Signed disputes, version comparison, historical evidence and exports | `version-history.test.ts`, `version-history.spec.ts`, `commitment-reliability.spec.ts`, `clarification105.spec.ts` |
| Contextual wording, independent decisions, retry and retained edits | `contextual-answers.test.ts`, `contextual-answers.spec.ts`, `inventory107.test.ts` |
| Gemini contracts, status handling, quota, timeout, and input/access boundaries | `gemini-provider.test.ts`, `provider-reliability.test.ts`, `provider-response.test.ts`, `api-boundaries.test.ts`, `redesign.spec.ts` |

The historical [semantic benchmark](SEMANTIC_AUDITOR.md) reports live Groq results for 31 held-out pairs. The [dependency benchmark](DEPENDENCY_ENGINE.md) replay uses 12 held-out reviewed briefs. These are focused evaluations. Physical-device and independent live Gemini checks remain open. [Deployment gates](DEPLOYMENT.md)

## Round 3 semantic evidence auditor

The default fixture suite validates the audited pipeline and preserves existing Round 2 regression coverage. The provider contract tests still assert extraction retry semantics and now also validate the separate audit wire operation. Live semantic judgment is measured with 31 held-out pairs and a separate opt-in application smoke test. [Dataset, confusion matrix and reproduction commands](SEMANTIC_AUDITOR.md) · [Local release checks and baseline](ROUND3_PROGRESS.md)


## BR-014 through BR-016 · Master Prompt 6.1

| Defect | Cause and regression |
| --- | --- |
| BR-014 | The fallback required a trigger-word match, skipped overlapping quotes and marked every recovered clause unclear. The representative replay now exercises missing staff/manager actions, exclusions, conditional recipient and threshold, and optional/future language. |
| BR-015 | The general exclusion checks treated “must not exceed” as uncertainty, and fixed-budget processing lacked a distinct ceiling. The fix recovers the exact ceiling, keeps compatible fixed prices separate and flags a same-currency fixed price above the cap. |
| BR-016 | The extraction prompt directed the model to put optional, future and conditional language under Unclear. The fresh live baseline even returned Missing with evidence for the optional/future items, which the grounding stage correctly strips from missing rows. The corrected prompt and source recovery preserve explicit intent independently of current scope. A Supported audit still cannot resolve genuine ambiguity. |

The original manual run's raw provider payload was unavailable. A representative fixture on the archived pre-fix checkout reproduced one confirmed, four unclear and five grounded clauses; it had three missing rows, compared with two in the manual report. With the same fixture after the fix, eight labelled clauses are grounded and confirmed, including the optional and future records with their own intent. Only the four mandatory deliverables enter the checklist. Legacy optional-intent assertions now verify the explicit optional status and its continued exclusion from mandatory scope. Fixtures cover 26 labelled statements across six fictional request types, independent of the historical semantic benchmark.

Run the credential-backed checks using `BRIEFREADY_COVERAGE_LIVE=inventory`, `ecommerce` or `mobile` with `node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/coverage-live.test.ts`. Set `BRIEFREADY_COVERAGE_REPORT` to save the fictional response summary locally. [Round 3 verification results](ROUND3_PROGRESS.md)

## BR-013 · Master Prompt 5.2 clarification

The pre-patch analysis detected both conflicts in the synthetic clothing-store request. Its clarification parser required a currency marker in labelled amounts and treated wording such as “This replaces the earlier budget” as another active amount. The generated model patch could also add a warning by comparing the selected value with the old dispute. A fixture replay against the published code reproduced **Open → Conflict → Open** for the exact three answers. The explicit replacement also stayed open when submitted immediately after a fresh analysis. The original hosted model responses were unavailable. The signed-state and browser checks isolate backend resolution from question display.

The patch uses the selected budget or milestone to interpret a clear approval. It normalizes equivalent amounts, infers a currency only from consistent quoted alternatives, keeps rejected or historical wording available, and compares later contradictions with the active commitment. A successful answer retires the associated conflict, question and risk while preserving unrelated work and recalculating readiness. Older signed states with prior unsuccessful attempts remain usable.

- The three production answers resolve against their appropriate open states. After the first successful answer, the updated token correctly rejects a repeat submission to its closed question. A separate regression takes an older token containing the first two unsuccessful attempts and resolves it with the exact third answer.
- Added 32 Vitest cases for currency forms, either original value, approved ranges, scoped allocations, ambiguous answers, short and explicit dates, combined answers, new contradictions, exact evidence and signed-state transitions. The new Chromium test ran on desktop and Pixel 7 emulation and verifies independent budget/date updates, current source selection, manual edits and checklist continuity.
- ESLint, TypeScript, the Node.js 22 Webpack build and Git diff checks passed. The default suites passed **188 Vitest tests and 16 Playwright tests**, for **204 passing automated tests**, with two opt-in tests skipped in each suite.
- The targeted clarification parser recognises common English approval patterns and full calendar dates. Unclear currency, yearless dates and unsupported wording can still need review.

### Local live GroqCloud verification

The 5.2 Webpack production build ran on localhost with `openai/gpt-oss-120b`. All six synthetic operations returned HTTP 200. Groups were spaced one provider quota window apart.

| Operation | End-to-end | Observed result |
| --- | ---: | --- |
| Clothing-store analysis | 2.930 s | Both original disputes open, readiness 50% |
| Clothing-store short budget answer | 1.144 s | ₹60,000 confirmed, deadline still open, readiness 64% |
| Clothing-store explicit budget replacement from fresh analysis state | 1.262 s | ₹60,000 confirmed, original quotes retained, readiness 64% |
| Clothing-store delivery replacement | 1.339 s | 28 February 2027 confirmed, both disputes cleared, readiness 77% |
| Theatre portal analysis | 3.469 s | Separate GBP budget and March delivery conflicts, readiness 44% |
| Theatre combined clarification | 1.305 s | £7,250 inferred from `7.25k` and 30 March 2027 confirmed, readiness 81% |

The hosted record below covers the published 5.1 release. Master Prompt 5.2 is verified locally and awaits publication.

## Hosted verification · 6 December 2026

| Evidence | Observed result |
| --- | --- |
| Public source | GitHub `main` returned patch commit `70f704e` |
| Direct anonymous check | Landing, workspace and health returned HTTP 200. Health reported `provider: "groq"` and `analysisConfigured: true` |
| Direct hosted travel-agency check | `POST /api/analyse` returned HTTP 200 in 3.258 s. Readiness counts were four Confirmed, two Unclear and seven Missing |
| Hosted conflict assertions | Both budget values and both dates remained in exact source evidence. Both decisions stayed Unclear, each with one high-priority question and one risk. The four unrelated requirements remained confirmed |
| Owner's production screenshots | Showed the competing values, both unresolved decisions, four unrelated confirmed requirements and visible contradiction warnings |
| Owner's pre-credential firewall check | POST path `^/api/(analyse\|clarify)/?$`, three requests per IP per fixed 60-second window. Observed 503, 503, 503, then 429. Production AI analysis subsequently succeeded |

The direct smoke check used one synthetic request over the public API, with no session or authentication. Clarification, interactive highlighting, draft edits, checklist persistence and export evidence below come from localhost testing. The 3.258 s observation is a single hosted request time.

[Production website](https://briefready-beta.vercel.app) · [GitHub branch](https://github.com/sameerbarala/BriefReady/tree/main) · [Deployment configuration](DEPLOYMENT.md)

## Master Prompt 5.1 · production accuracy patch

The reported hosted travel-agency analysis confirmed ₹25,000 and 10 January 2027 despite competing values. The original hosted model payload was unavailable. An isolated pre-patch replay using representative extraction rows reproduced the reported counts and both incorrect confirmations. The row-based budget check excluded “final project budget” and required confirmed rows. The timeline comparison also required confirmed rows, while general coverage missed the omitted final-delivery wording. The release tests demonstrate the downstream failure independently of whether the original model omitted a date or proposed a row that was later dropped.

| Check | Confirmed / Unclear / Missing | Readiness | Budget and delivery |
| --- | --- | ---: | --- |
| Pre-patch representative fixture | 6 / 1 / 6 | 47% | ₹25,000 and 10 January 2027 confirmed. Zero conflict records. |
| Final patch on localhost, real GroqCloud | 4 / 2 / 7 | 29% | Both disputes open with the exact original values. Each has one high-priority question and risk. |
| Final patch on localhost after one clarification | 6 / 0 / 7 | 48% | ₹40,000 and 25 January 2027 in the generated brief. Both risks cleared, both questions resolved, original evidence and deliverables preserved. |

The final run returned HTTP 200 for analysis in **3.874 s** and clarification in **1.386 s**, measured from the localhost production API request through receipt of the response. Two earlier live repeats also returned HTTP 200 for both operations and moved from 31% to 52% readiness with six missing decisions. The model produced one additional missing decision on the final run. A separate live scheduling request returned five distinct milestones without a conflict, four confirmed and one open (HTTP 200, **1.816 s**). The live bakery request returned one modern/premium appearance decision and a separate ease-of-use decision. Both were unclear with required intent (HTTP 200, **3.005 s**). These are synthetic localhost observations with the real GroqCloud provider. The hosted results above independently confirm the published conflict behaviour.

The added regressions exercise multiple model output variations, amount and date omissions, exact UTF-16 evidence spans, scoped allocations, ranges, corrected commitments, stage boundaries, combined and ambiguous answers, readiness and expected-versus-optional quality. The final release gate passed ESLint, TypeScript, the Node.js 22 production Webpack build, 156 Vitest cases and 14 Playwright cases, for 170 passing automated tests. Two opt-in cases were skipped in each default suite. The targeted credential and privacy scan passed. The browser suite exercises retention of manual edits and checklist progress during clarification.

## Earlier local production verification · 5 December 2026

Release checks ran on Node.js **22.23.5** with a clean `npm ci` from the lockfile.

| Check | Observed result |
| --- | --- |
| ESLint and TypeScript | Passed. ESLint used `--max-warnings=0` |
| Vitest | **121 passed**, two opt-in live suites skipped in the default run |
| Playwright | **14 passed**, two opt-in cases skipped in the default run across desktop Chromium and Pixel 7 emulation |
| Production build | Passed with `npm run build`, which runs `next build --webpack` |
| npm production advisory audit | Zero advisories reported |
| Credential-free production smoke | Landing, workspace and health returned HTTP 200. The configured security headers were present. Health indicated live analysis was unavailable, and both POSTs returned a redacted HTTP 503 |
| Live production smoke on localhost | **1 desktop browser workflow passed** with real GroqCloud. Synthetic bakery analysis returned HTTP 200 in **3.955 s**. Its clarification returned HTTP 200 in **0.826 s** |
| Browser asset and source scan | No exact local secret values or recognised credential patterns found in the reviewed source, Git blobs or built browser assets. A later privacy-only history rewrite removed the private commit email and historical setup path. The post-rewrite scan found neither issue in the reviewed history, refs, index, working files or browser assets |

The live test timed from the browser action to receipt of the localhost production API response. It started at 37% readiness with six confirmed, four unclear and six missing decisions. The answer raised readiness to 45%, confirmed the delivery date and removed the corresponding open question and risk. The test checked evidence from the original and answer, checklist continuity, a retained manual edit, updated brief copying, Markdown download contents and PDF output. Desktop and emulated mobile fixture tests covered source highlighting, classification, keyboard navigation, cancellation and failure recovery. A dedicated Vitest regression checks recovery text for a non-JSON edge 429. Production configuration tests verify missing, malformed and reused signing secrets fail before the upstream request.

The two timings above describe one synthetic case on localhost using the live provider. The independent judge audit below and in [JUDGE_AUDIT.md](JUDGE_AUDIT.md) records its separate five-analysis sample and two clarification timings. The later hosted check and owner-reported firewall sequence are recorded above. [Production runbook](DEPLOYMENT.md)

## Round 2 premium UI and accuracy follow-up

| Check | Observed result |
| --- | --- |
| Vitest | 77 unit and integration tests passed. The credentialed suite runs separately. |
| Chromium Playwright | 10 repository cases passed, five each in desktop Chrome and Pixel 7 emulation. Two additional screenshot workflows passed. |
| Responsive workflow | Local Chromium covered landing, intake, evidence, risks, checklist, questions, clarification and brief review at 1440, 1024, 768 and 390 CSS px without page overflow. |
| Lint and TypeScript | Passed using the repository commands. |
| Production build | Passed with `npm run build -- --webpack`. |
| Live GroqCloud | The bakery analysis and resolving clarification scenarios passed. The bakery checks covered one overall Design decision, a separate usability question and the three feature-specific decisions. |

The new tests cover appearance categorisation, consolidation of overlapping visual direction while retaining quotes, independent appearance decisions for distinct surfaces, commercial premium access, form fields, form routing and gallery content responsibility. They also check that covered, excluded and unrelated features do not get extra questions.

Browser checks exercised keyboard tab navigation, classification filters, decision focus, source highlighting, checklist persistence, client answers, manual draft preservation and Markdown export. Measured text contrast was 8.54:1 for the primary action and 5.89:1 or higher for the three status labels. Screenshots use a synthetic request and production application code with a fixture provider. Live checks used the repository's synthetic inputs and the GroqCloud adapter. Physical-device and assistive-technology testing remain release checks.

## Round 2 requirement coverage audit

The deterministic semantic suite exercises 15 cases with manually defined expected concepts and multiple acceptable phrasings. It verifies classifications, ownership, exclusions, open questions, conflicts, evidence presence and offsets across websites, commerce, mobile, design and content briefs. It includes deliberately imperfect extraction fixtures to pressure-test the backend.

The bakery replay starts with the six rows reported in the submission (five confirmed, one unclear). The coverage pipeline returns six confirmed, five unclear and three missing decisions, with 41% readiness. It preserves the five-page site, gallery, enquiry form, budget and payment prohibition, and adds the client's logo commitment. The unclear rows address modern style, premium appearance, ease of use, timing and remaining content ownership. The missing rows ask about acceptance checks, hosting ownership and page structure. This is a deterministic replay of the reported extraction.

The semantic dataset and evaluator are in `tests/semantic-cases.ts`. `tests/semantic.test.ts` runs with the ordinary suite. The separate live suite is opt-in and sends only the named examples. Run it from the repository root with a valid Groq key and choose a small set for available quota:

```sh
BRIEFREADY_LIVE_CASES=bakery,mobile,resolving-reply node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/semantic.live.test.ts
```

The live harness compares raw and grounded status/intent labels for these examples and reports semantic failures by concept. It does not log request bodies, keys or signed state. The raw extraction behind the original website failure was unavailable. A later authorized run used the exact synthetic bakery request and the production analysis and clarification handlers with GroqCloud.

| Round 2 check | Observed result |
| --- | --- |
| Lint and TypeScript | Passed |
| Vitest | 73 passed, including all 15 deterministic semantic scenarios. The live suite is skipped by default |
| Chromium desktop and mobile Playwright | 8 passed. Verified highlight offsets, checklist state, copy, export, error recovery and preservation of manual brief edits |
| Production build | webpack passed. Turbopack was blocked by the local environment when its CSS worker tried to open a port |
| Groq live fixtures | Android and the resolving club website clarification each passed a live run. Earlier Android runs returned a Wi-Fi decision from Groq that failed to survive processing. Repeatability remains unmeasured |
| Groq live bakery example | Final run returned HTTP 200 in 3.212 s with six confirmed, five unclear, three missing and 41% readiness |
| Groq live bakery deadline | HTTP 200 in 1.049 s. The answer confirmed 29 January 2027, resolved the deadline question and raised readiness to 50% |

During iteration Groq also returned two HTTP 400 structured-output validation failures. The analysis handler redacted both and returned HTTP 502 after its bounded retry. A focused HTTP-contract test covers recovery through Groq's best-effort schema mode and a second test confirms the same local validator rejects invalid recovery output. Both final live requests succeeded in strict mode.

## Earlier observed results

| Check | Result | Coverage |
| --- | --- | --- |
| Dependency installation | Passed | npm installed the lockfile-backed project dependencies |
| Lint | Passed, 0 warnings | ESLint with `--max-warnings=0` |
| Type checking | Passed | `tsc --noEmit` in strict mode |
| Vitest unit tests | 18 passed | Validation, exact spans, deduplication, score, risks, brief and domain updates |
| Vitest integration tests | 32 passed | 19 existing cases and 13 GroqCloud cases with controlled HTTP fixtures |
| Playwright | 8 passed | Four workflows each in Chrome desktop and a mobile viewport |
| Production build | Passed | Turbopack compiled both pages, the favicon and all three API routes |
| Production route smoke | Passed | Health and privacy identified both provider selections. Both Groq analysis routes returned 503 without a Groq key |
| Initial npm advisory audit | 0 reported vulnerabilities | Pre-integration registry snapshot. The Groq integration adds no dependencies |
| Client bundle review | Passed | No Groq or OpenAI API endpoint, key variable or signing-secret variable found in generated browser assets |

Browser checks ran against the local production Next.js build and invoked the actual analysis handlers with a fixture provider. They exercised landing navigation, sample entry, validation, classification, highlighting, risks, checklist state, clipboard permissions, Markdown download, print view, manual edits, clarification and error recovery. The landing and intake screenshots were inspected at 1440px desktop and 390px mobile widths. No horizontal page overflow was observed at either width. Browser emulation covered layout, with a physical-device check left to the release checklist.

The GroqCloud cases exercise both production route exports, selected-key signing, strict request structure, preserved source offsets, compact clarification payloads, OpenAI opt-in, rate-limit delay, token exhaustion, rejected credentials, malformed output and timeout handling. The tests use mocked upstream HTTP responses and make no provider calls.

The deterministic scenario set includes ambiguous and detailed websites, commerce and payments, mobile and graphic design work, exact and loose budgets and deadlines, contradictory dates, exclusions, optional and future scope, embedded instructions, invalid and unrelated inputs, resolving and contradictory answers, invented quotations, provider failures and manual edits. Fixture success measures domain and application behaviour, while extraction quality was evaluated separately on a small, historical live sample.

## Reproduce

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm audit
```

## Live workflow checks for future releases

- Configure a valid GroqCloud key and confirm health reports `provider: "groq"` and `analysisConfigured: true`.
- Analyse a new, non-confidential request. Verify exact quotes, an unresolved decision, excluded scope and an appropriate client question.
- Edit the draft and submit a client answer. Check that readiness and evidence update, the original source stays visible and the manual edit remains.
- Submit a contradictory answer in a separate session. Verify both quotations remain visible for review.
- Copy the brief, questions and checklist, download Markdown, and save a PDF from print preview.
- Use the public Vercel production URL in a private window and on a physical phone. Verify the entire flow works without signing in.

Use the hosted evidence above for the public analysis check and the local studies for the broader workflow. Physical-device and external user validation remain incomplete.

## Historical independent Round 2 judge audit

See `JUDGE_AUDIT.md` for the baseline, owner-issue results, live provider findings and remaining release checks. The pre-patch judge fixture set contains 21 deterministic scenarios, including the owner-supplied bakery example. The live scorecard used five synthetic analyses and cue-based matching. Its metrics were not recalculated after the conflict patch. It evaluates deterministic processing against approximate concept cues. The separate opt-in live suite sends only the synthetic judge cases selected in its harness.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
BRIEFREADY_JUDGE_FIXTURE_REPORT=/tmp/briefready-judge-fixtures.jsonl npm test -- tests/judge-fixture.test.ts
BRIEFREADY_JUDGE_LIVE_REPORT=/tmp/briefready-judge-live.jsonl node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/judge-live.test.ts
```

To run browser accessibility assertions, set `BRIEFREADY_AXE_PATH` to a local axe-core `axe.min.js` copy. To run the bakery browser study separately, configure only the intended free GroqCloud project and set `BRIEFREADY_JUDGE_BROWSER_REPORT` to a writable JSON path. Run `npm run test:e2e -- --project=desktop --grep 'live bakery judge'` after building. Leave the opt-in variable unset for ordinary local checks. The test records synthetic data, response time and derived results. It omits the signed state. The live API harness also records actual model extractions, token usage and upstream attempts.

## Round 3 dependency verification

On 12 December 2026, Node.js 22.24.0 passed ESLint, TypeScript and the Webpack production build. The default suites passed **233 Vitest tests** and **26 Playwright tests** for **259 passing checks**. They skipped five opt-in Vitest tests and two opt-in Playwright tests. Browser verification used installed Chrome via `PLAYWRIGHT_CHROMIUM_EXECUTABLE` and two workers. Existing Round 2, audit and coverage regressions remained in the suites.

The 12 held-out reviewed-input briefs had 25 expected blocker-to-activity relationships and 25 matching predictions with no extras. The two development briefs had eight expected and eight matching relationships. Recall and precision were both 100% on each split. The targeted evaluation measured about 4.6 ms for the development split and 8.5 ms for the held-out split on this machine, including fixture materialization, graph construction, validation and processing. The 160-node path test passed. These timings describe small local fixtures. [Method and limitations](DEPENDENCY_ENGINE.md)

| Local production smoke | HTTP | Observed result |
| --- | --- | --- |
| Website analysis | 200, 3.51 s | Form fields directly blocked the interface. Fields and destination directly blocked submission and indirectly blocked the workflow test. Gallery layout and content stayed Ready. |
| Website clarification | 200, 2.35 s | Answering with name, email and message made the interface Ready. Destination still blocked submission and testing. Gallery status stayed Ready. |
| E-commerce analysis after the shipping recovery fix | 200, 3.61 s | Product browsing was Ready. Gateway selection blocked payment integration and testing. Shipping zones and delivery charges both blocked shipping rules and tests. |

The first store run surfaced only delivery charges. A fixture reproduces the omitted shipping-zones decision and verifies recovery of both independent decisions from an explicit open clause. The follow-up local production run used the regular provider route. Live smoke checks are observations from fictional requests and are separate from the held-out scores. To repeat a live smoke check, run `npm run build` and `npm run start` with the existing server environment, submit a fictional dependency sample in the workspace, and open Dependencies before and after answering an open question.

## BR-017 and BR-018 verification

The BR-017 fixture uses the exact travel request and answers, with representative provider rows. It reproduces the stale Integrations alias under baseline commit `e51142a` after the Features question has been marked Resolved. It also covers providers returning either existing key or a new alias. The original provider payload from manual testing was unavailable. BR-018 checks that the confirmed photo assignment leaves a maintenance-only question. Unit fixtures also check separate named forms, email reliability, payment methods, conflicts, audit failure and duplicate submissions. Desktop and mobile browser fixtures inspect Requirements, Questions, Scope risks, Evidence audit, Dependencies and Checklist. They verify preserved manual edits and the Markdown export. Existing browser regressions cover print and PDF.

### Exact travel request with local production GroqCloud

| Step | HTTP | Form interface | Form submission | Workflow testing | Readiness |
| --- | --- | --- | --- | --- | --- |
| Initial analysis | 200 (4.05 s) | Blocked | Blocked | Blocked | 41% |
| Client confirms fields | 200 (2.58 s) | Ready | Blocked | Blocked | 47% |
| Client confirms destination | 200 (2.58 s) | Ready | Ready | Ready | 59% |

After the second answer, the API returned eight Confirmed and five Missing requirements. Both destination questions were Resolved against one supported requirement. The page-structure blocker and gallery maintenance question remained open. The gallery stayed Ready. The live provider labelled the budget as a maximum in the requirement title, while the generated brief preserved the original fixed-total quote. The first unpaced smoke encountered provider HTTP 429. Subsequent requests were paced to respect quota.

### Dependency evaluation

The unchanged 12-brief reviewed-input evaluation retained 25 correct matches, zero missed and zero extra. Precision and recall were both 100%. The two development cases retained 8/8 matches. The targeted held-out pass took about 5.0 ms including fixture materialization and graph processing.

### Final local checks

Node.js 22.24.0 passed ESLint, TypeScript and the Webpack production build. The default suites passed **244 Vitest tests** and **28 Playwright tests**, totalling **272 passing checks**. They skipped five opt-in Vitest tests and two opt-in Playwright tests. Playwright used installed Chrome, desktop and Pixel 7 profiles, and two workers. `git diff --check` passed in the target checkout.

### Bookshop provider clarification

On the final local production build, the fictional bookshop analysis returned HTTP 200 in 3.26 s. The payment processor was Missing and both integration and testing were Blocked. “Use Stripe to process online card payments” returned HTTP 200 in 2.37 s. The existing processor ID became Confirmed and Supported, the question became Resolved and both activities became Ready. The Visa-only constraint stayed Confirmed and Supported.

Earlier store smoke runs also exposed a Future label on an explicitly undecided gateway, a Partial audit that treated the earlier pending wording as contradictory, and an unrelated-answer response for a valid reply. Fixture tests cover exact scope recovery, active versus historical evidence and the audit-backed fallback when extraction returns no patch.

## Master Prompt 8 · version-history verification

The starting checkout was clean at `5ce7916d81528d703c63954429685a083116ce44`. The default checks ran on Node.js 22.24.0 and passed ESLint, TypeScript, the production build and `git diff --check`. Vitest passed 249 tests with five opt-in tests skipped. Playwright passed 32 tests with two opt-in tests skipped, using desktop Chrome and Pixel 7 emulation with the local Chrome executable. This preserves the 244 Vitest and 28 Playwright baseline passes and adds nine default passes.

The browser scenarios exercised five saved revisions on both viewports, a non-adjacent comparison, original evidence navigation, refresh recovery, manual Markdown and unchanged checklist state, corrupted session storage, clearing saved data, and new-project initialization. Desktop accepted the ₹55,000 proposal and mobile rejected it after each independently selected ₹40,000 and 25 January 2027. The integration suite verified both outcomes from the same prior signed state, deterministic retry, expiry and signature checks, budget ceiling enforcement, requirement addition and removal comparison, alias lineage and dependency unblocking. Existing browser regressions also exercised clipboard, Markdown download and print.

The opt-in `BRIEFREADY_ROUND3_SMOKE=dispute` test passed against live GroqCloud. A separate focused synthetic local check also passed with live travel extraction and semantic auditing, the ₹55,000 client proposal, signing, both resolution branches and a five-snapshot comparison. It verified no upstream calls for the explicit selections. Early live attempts revealed a duplicate provider conflict citing historical evidence and a proposal classified as unrelated. Regressions cover both paths. Refresh was verified in the fixture-backed browser suite. The historical Round 3 semantic and dependency benchmarks were not rerun.

An exact-value scan found zero configured-secret matches in changed files or compiled browser assets. [Architecture and limitations](VERSION_HISTORY.md)

## Master Prompt 8.1 · commitment reliability

The starting checkout was clean at `c204b2f9daefcaf4e91b96cee840e69b1cd78293`. The regression in `tests/commitment-reliability.test.ts` covers the exact reported proposal, a provider patch that cites an unselected original amount and invents a parallel budget decision, two sequential proposals, re-proposing a former amount with new evidence, stale revisions, equivalent amounts and dates, ambiguity and currency, and budget qualifier recovery from clipped evidence. The browser scenario in `tests/e2e/commitment-reliability.spec.ts` executes the signed app flow on desktop and mobile. It verifies duplicate clicks, separate evidence labels, an exact no-op, acceptance of ₹55,000, rejection of ₹30,000, provider failure and retry, enquiry form dependency updates, nine versions, refresh recovery, manual Markdown, checklist progress, history JSON, Markdown and print-to-PDF.

The full live GroqCloud attempt reached the exact ₹55,000 proposal and both signed outcomes before an upstream 429 interrupted the second proposal. A separate focused live call from a fixture-seeded signed state verified the ₹30,000 proposal and rejection, preserving ₹55,000 and 25 January 2027. Explicit resolutions and the unchanged amount incurred no provider calls. A paced follow-up also passed the complete seven-snapshot signed journey in one live run, using a 55-second gap before the second proposal to stay within quota. No hosted deployment was used for these checks.

On Node.js 22.24.0, the default suites passed **258 Vitest tests** and **34 Playwright tests**, with five and two opt-in skips respectively. All 281 baseline passes were preserved. ESLint, TypeScript, the production build and `git diff --check` passed. The configured-secret scan found zero exact matches in changed files or compiled browser assets.

## Master Prompt 9 · frontend redesign

The clean `0d31faf` baseline and the redesign were built with Node.js 22.24.0 and the installed lockfile dependencies. Browser runs used the production build, local Chrome, desktop and Pixel 7 profiles, and two workers. The live bakery workflow used the desktop profile and one worker. The redesign changed presentation and local interaction state.

| Gate | Baseline | Redesign |
| --- | --- | --- |
| ESLint, TypeScript, production Webpack build | Passed | Passed |
| Deterministic Vitest | 258 passed, 0 failed, 5 opt-in skips | 258 passed, 0 failed, 5 opt-in skips |
| Mocked Playwright | 34 passed, 0 failed, 2 opt-in skips | 44 passed, 0 failed, 2 opt-in skips |
| Local capture and extra axe checks | 2 capture runs | 2 capture and verification runs passed |

The five new browser scenarios run under both profiles. They cover editable sample intake and overview navigation, search and inspector focus restoration, quota and malformed-response recovery, an expired-response fixture with draft recovery and explicit opt-out, and all workspace views at eight widths with long titles and source text. Existing browser tests were preserved. The last run executed 46 passing browser checks, including the two temporary capture runs, with no failures.

### Required browser journeys

| Journey | Observed verification |
| --- | --- |
| Analysis | Both browser profiles reviewed the inventory fixture’s conditional notification, cap, optional and future features, exclusion, exact quote, checklist, questions and draft. |
| Conflicts | Both profiles resolved budget and date independently and checked sequential proposal acceptance and rejection, active and historical evidence and the resulting brief. The redesigned inspector was fixed to open the relevant answer after resolving a decision. |
| Dependencies | Both profiles inspected direct and indirect blockers, checked list and graph views, answered fields and routing questions, kept independent work ready and verified alias reconciliation. |
| History | Both profiles checked historical events, non-adjacent comparison, active and rejected commitments, dependency changes, original evidence and the recovered snapshot chain. Unit tests checked snapshot immutability. |
| Recovery and exports | Both profiles checked draft and checklist recovery, history and evidence, clipboard, downloaded Markdown, print and JSON history. The opt-out case verified session storage was deleted. The live bakery check inspected the updated PDF and Markdown. |
| Reliability | Fixtures exercised empty input, failed and cancelled requests, duplicate submissions, provider failure, rate limits, malformed payloads, expired clarification feedback, corrupted storage, long text and repeated navigation. |

The latest deterministic gate reran the documented BR-013 through BR-023 cases. BR-013 is covered by contextual clarification tests. BR-014 through BR-016 are covered by scope recovery and the inventory browser case. BR-017 and BR-018 are covered by reconciliation and dependency integration tests and the travel browser case. BR-019 through BR-023 are covered by commitment reliability, version history and sequential proposal browser tests.

### Live GroqCloud

The inventory coverage test returned HTTP 200 in 4,528 ms with two upstream HTTP 200 calls. All eight expected statements were supported with the intended scope classifications. The separate bakery browser journey passed, including a local production analysis at HTTP 200 in 5,084 ms and clarification at HTTP 200 in 996 ms. The live checks used the existing server-side credentials and fictional inputs. The default runs skipped the opt-in cases as listed above.

### Accessibility, visual output and privacy

Axe reported zero violations in the checked states of both profiles. Checks included the landing, intake, requirements, overview, questions, evidence audit, dependency graph, version history, conflict outcomes, editor and preview. Keyboard checks covered tabs, visible focus, quote selection and returning from the inspector. Chrome captured before-and-after screenshots. Poppler rendered both pages of the fictional travel brief, and PDF text extraction confirmed that document headings were present and workspace controls absent.

The targeted scan found zero exact matches for configured provider and signing values across changed files and compiled browser assets. Git ignored the local environment and private submission paths. The preview renders user content as React text. The API, signing and recovery storage contracts use their existing implementations.

### Performance

| Local measurement | Baseline | Redesign |
| --- | ---: | ---: |
| Cold production build, one run | 7.63 s | 7.00 s |
| Compiled JavaScript, total raw | 1,105,410 bytes | 1,126,770 bytes |
| Compiled JavaScript, gzip each asset | 338,937 bytes | 345,822 bytes |
| Compiled CSS, raw | 29,401 bytes | 33,623 bytes |
| Compiled CSS, gzip | 7,382 bytes | 8,038 bytes |

Assets are totals under `.next/static`, with gzip computed per file. These figures describe local builds and emitted assets. The UI adds no provider requests or runtime packages.

## Master Prompt 9.1 · post-redesign corrections

The current Desktop checkout already contained the uncommitted redesign and the BR-028 dependency follow-up. The corrections preserve those changes and run against the same Next.js application.

| Issue | Cause | Verification |
| --- | --- | --- |
| BR-024 · Deferred scope | Grounding treated qualifiers as uncertainty and the recovery matcher recognized only narrow deferred phrasing. A definitely stated later feature could continue to count as current, and deferred text could mask a current dependency gap. | Domain and API fixtures cover optional and deferred scope, an ambiguous conditional clause, a required future milestone, a conditional stock alert, two conflicting intents, missing-row recovery, current dependency gaps and later explicit approval with original evidence retained. |
| BR-025 · Checklist | Checklist generation omitted the acceptance category. Opt-in saved on a later animation frame, which could lose the first save on immediate refresh. | The travel browser fixture checks three mandatory deliverables and one required responsiveness check, exact evidence focus and immediate opt-in refresh. |
| BR-026 · History | Comparison always rendered, so the only version could compare against itself. | Both browser profiles check the initial explanation, then compare Versions 1 and 2 after resolving the budget while the date conflict remains open. |
| BR-027 · Wording | Titles and exported checklist text could reuse source fragments directly, and the formatted checklist label was separate from the audited text. | The fixture verifies actionable brief labels, exact source offsets, and the distinction between total and maximum budget. Audit input includes rendered titles and checklist labels. |
| BR-028 · Dependencies | Indirect blockers previously listed decisions without showing how their effect reached the selected activity. | The dependency browser test checks the actual decision-to-activity path and that resolving form fields changes the affected activity's status. |

### Travel request comparison

| Measure | Baseline fixture and live run | Corrected fixture |
| --- | ---: | ---: |
| Confirmed / unclear / missing | 7 / 3 / 6 | 8 / 2 / 6 |
| Open client questions | 9 | 8 |
| Unresolved budget and delivery-date conflicts | 2 | 2 |
| Mandatory deliverables / required quality checks | 3 / 0 | 3 / 1 |
| Current project readiness | 41% | 41% |

The loyalty programme moves from Unclear to Confirmed future intent and drops out of current-scope questions and risks. A confirmed mobile responsiveness check is presented separately. The percentage happens to be the same in this fixture. The new readiness invariant checks that adding optional or deferred work has no effect on a current-scope score.

### Live provider

GroqCloud returned HTTP 200 for the baseline exact travel request and reproduced both conflicts and the Supported but Unclear loyalty row. The first post-fix travel attempt returned an invalid model response. The bounded retry returned HTTP 429 after a GroqCloud validation failure. The new fictional order-management analysis initially returned HTTP 429. A delayed retry returned HTTP 200 for extraction. It classified gift receipts as optional, the supplier portal as future, mobile operation as required quality and the dated launch as required. GroqCloud rate-limited its semantic audit, so the audited claims showed Not verified. Live post-fix travel analysis, clarification and proposal outcomes remain unverified. Signed choices, proposal acceptance and rejection, dependency unblock, recovery and exports are covered by the deterministic or mocked browser gates.

### Manual reproduction

Use Node.js 22 and the existing local provider configuration. Run `npm run build` and `npm start`. Paste the travel request in `tests/master91-fixture.ts` into the workspace. Check the loyalty programme under Future considerations and mobile responsiveness under Required quality checks. Open History to see the first-version explanation. Resolve the budget in Conflicts, check that the date still needs review, then compare the two versions. In Dependencies, answer the form fields and submission destination questions independently. Save the project in the tab and refresh to confirm the latest checklist and draft recover.

### Final automated checks

Node.js 22.24.0 passed ESLint, TypeScript and the production Webpack build. Vitest passed 265 tests with no failures and five opt-in skips. The seven new domain and API cases include the source-context and current-gap regressions. Playwright passed 48 desktop and mobile tests with no failures and two opt-in skips. The four new browser cases cover both Chrome profiles. The existing axe checks passed on the sampled views. Git whitespace checks passed. The targeted scan found no configured credential values in changed sources, public documentation or emitted browser assets.

The follow-up changed `lib/analysis.ts`, `lib/coverage.ts`, `lib/decisions.ts`, `lib/models.ts`, `lib/server/prompt.ts`, `lib/server/semantic-audit.ts`, `components/history.tsx`, `components/results.tsx` and `components/workspace.tsx`. It added the travel fixture and unit/API and browser coverage, updated the older future-scope assertion to the required classification, and updated the implementation plan, redesign notes, verification and Round 3 progress.

## Master Prompt 10 reliability verification

The copied redesign and Master Prompt 9.1 baseline passed 265 Vitest tests and 48 Playwright tests. The reliability change passed 285 Vitest tests and 50 Playwright tests, with five and two opt-in skips, respectively. The final checks used Node.js 22.24.0 and installed Chrome with desktop and Pixel 7 profiles. ESLint, TypeScript, the production build and the patch whitespace check passed. Mocked provider tests cover quota headers, cooldowns, bounded fallback and failure, structured response parsing, audit reuse and invalidation, diagnostics redaction, and preserved browser work. See [AI reliability](AI_RELIABILITY.md) for message-size measurements and live-verification limits.

## Master Prompt 10.1 local regression

Run `npm test` for the default deterministic suites. The source coverage tests exercise compound permissions across five subject areas, exact offsets, omitted tracking and alerts, a permission answer that leaves a budget conflict open, and action planning across ten project categories.

Run `npm run build` followed by `npm run test:e2e -- --workers=2` for both browser projects. The inventory spec uses mocked extraction and audit through the actual API handlers. It checks compound action and quality-check labels, alert planning, threshold clarification, independent budget and delivery disputes, and version comparison. Set `BRIEFREADY_101_VISUAL_DIR` to capture the desktop and mobile checklist screenshots. Browser verification can point `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to an installed Chrome binary.

| Check | Result |
| --- | --- |
| Existing Vitest baseline | 285 passed, 5 opt-in skips |
| Candidate Vitest | 303 passed, 5 opt-in skips |
| Candidate Playwright | 52 passed across desktop Chrome and Pixel 7 emulation, 2 opt-in live skips |
| ESLint, TypeScript, production build | Passed |
| Live GroqCloud | The post-fix result remains unverified. The capped extraction returned HTTP 200 with unusable output and did not reach semantic audit. |

A controlled replay used the same mocked extraction for the dirty-tree baseline and the candidate. Readiness changed from 69% to 61%, confirmed decisions from 10 to 12, missing decisions from 0 to 3, open questions from 2 to 5 and suggested activities from 0 to 10. Both runs retained three unclear decisions and two open commitment disputes. The original manual run used a live model and returned 74% readiness with different extractions.

The extraction system prompt added 347 characters and the fixture audit user payload increased from 4,764 to 4,804 characters. These are character counts. Both replay runs used one extraction and one audit call.

The first strict live extraction returned HTTP 400. A separate best-effort probe reached extraction and audit, both with HTTP 200, and exposed a checklist permission wording gap. The permission guard now matches action inflections and overlapping source spans, including exact quotes that retain sentence punctuation. The post-fix probe made one upstream request and blocked a repeat after the unusable result. No response was a rate-limit response.

## Master Prompt 10.2 validation and live inventory

The working-tree baseline was 303 passing Vitest cases with five opt-in skips. The default suite adds 20 response-boundary cases for 323 passing tests. These cover strict HTTP 200, formatting recovery, invalid envelopes and JSON, missing fields and wrong types, local schema constraints, truncation, empty content and separate reasoning, unsupported structured output, corrective retry exhaustion, refusal to accept invented evidence, signed-state preservation after a failed clarification, and a single rate-limited audit. The desktop and mobile browser suite passed 52 cases with two live skips. ESLint, TypeScript, the production build and the Git whitespace check passed.

The one credential-backed inventory workflow used the shared fictional fixture and GPT-OSS 120B. Both strict responses returned HTTP 200 with finish reason `stop` and passed local schema validation. No retries or quota errors occurred. Groq reported 1,487 input and 2,191 output tokens for extraction and 1,706 input and 1,097 output tokens for audit. The workflow reported 58% readiness. It passed nine of eleven product assertions, including staff addition and updating, no mandatory staff deletion, supported alerts, separate budget and delivery conflicts, dependencies, optional and future scope, brief and checklist agreement, and exact evidence. The workflow did not show an Admin-only deletion checklist label or all three expected planning-question categories. Those assertions failed even though extraction and audit validation succeeded. The workflow was not repeated.

The live command is opt-in and allows one synthetic analysis. It uses the configured Groq model with the optional fallback disabled and stops on the first HTTP 429. Run it only when the provider is available and there is no active cooldown.

```sh
BRIEFREADY_COVERAGE_LIVE=inventory-102 node --env-file=.env.local \
  node_modules/vitest/vitest.mjs run --disableConsoleIntercept tests/coverage-live.test.ts
```

## Master Prompt 10.3 release verification

Node.js 22.24.0 ran 337 passing Vitest tests and 52 passing Playwright desktop/mobile tests. Five Vitest checks and two Playwright cases remained opt-in. ESLint, TypeScript, the production build and Git whitespace checks passed. The new regressions cover compound and standalone permission wording, paraphrased permission constraints and their evidence, narrower conflict scope, independent conflict resolution, answered and distinct planning facets, duplicate questions, and conservative review when an audit cannot corroborate a restriction.

The single live inventory workflow ran after the initial automated and mocked suites passed. Both GPT-OSS 120B responses used strict mode, returned HTTP 200, finished with `stop`, and validated locally on attempt zero. Extraction reported 1,487 input and 2,652 output tokens. Audit reported 1,878 input and 1,231 output tokens. The total was 7,248 reported tokens across two calls, with no retries, fallback or rate limit. The result reported 46% readiness.

| Live assertion | Result |
| --- | --- |
| Separate Staff addition | Passed |
| Separate Staff updating | Passed |
| Verified Admin-only deletion with both evidence passages and matching rendered output | Failed |
| No confirmed or mandatory Staff deletion | Passed |
| Semantically supported low-stock alerts | Failed |
| Open questions for product fields, threshold, recipients and channel | Passed, all four |
| Independent budget and delivery conflicts | Passed |
| Inferred dependency activities | Passed |
| Separate optional and future scope | Passed |
| Brief and checklist agreement | Passed |
| Exact source evidence | Passed |

The live report retained sanitized outcomes only. It did not identify whether the two remaining assertions failed because of omitted candidates, review status or audit verdicts. The subsequent local hardening preserves a high-priority clarification when an audit withholds confirmation of an exact role restriction, and preserves exact alert recovery when extraction contains only an unresolved alert mention. The final automated counts include these changes. The one-workflow limit precluded another live run, so both remaining checks require manual release verification.

The opt-in command remains `BRIEFREADY_COVERAGE_LIVE=inventory-102 node --env-file=.env.local node_modules/vitest/vitest.mjs run --disableConsoleIntercept tests/coverage-live.test.ts`. It performs one analysis workflow and stops at a provider rate limit.

## Master Prompt 10.4 semantic reconciliation

Node.js 22.24.0 passed 363 Vitest tests and 52 mocked Playwright tests across desktop and mobile. Five Vitest cases and two browser cases remained opt-in. ESLint, TypeScript, the production build and Git whitespace checks passed.

The inventory replay injects the reported redundant Staff add/update requirement, a partial audit explanation that incorrectly attributes deletion to the displayed claim, and a supported Admin-only verdict citing both source passages. The reconciled result retains the two independently verified Staff actions, removes the redundant row and its risk and dependency effects, and preserves both original permission passages. The broader passage is labelled conflicting wording. Only the exclusive restriction is cited as support. An alternate replay with unverified Staff updating keeps the compound visible under review with a corrected explanation. A restriction supported solely by the broader wording remains unverified and generates a high-priority question. Budget and delivery conflicts remain independent.

The replay retains low-stock alerts, all four planning questions and the unresolved threshold, recipient and channel dependencies. Additional regression fixtures exercise the same action and permission behaviours for hospital, document, e-commerce, employee and education requests. Actor, object, condition, permission limit, exception, revision, unique evidence and history cases prevent over-consolidation.

The 57% readiness score in the request is from the user's live run before this patch. No new live probe or token measurement was performed. Recognized equivalence is intentionally restricted to the supported action-grant grammar, exact shared evidence and independently verified atomic decisions. Broader paraphrases, unique evidence and uncertain audit explanations remain reviewable.

## Master Prompt 10.5 clarification reliability

The exact three-sentence Admin-only answer failed the baseline integration check with outcome Open. The current fixture resolves only that permission without extraction or audit calls, preserves the two other conflicts and 11 supported rows, and retains the old grants as historical evidence. The same check covers standalone grants and audit-reported contradictions anchored to the original combined sentence. Domain fixtures span commerce, healthcare, education, banking, employee systems, travel, restaurants, documents, mobile and SaaS. Cases include contrary and qualified answers, unrelated additions, quoted replacements, historical references, and fresh contradictory grants.

The browser inventory journey verifies permission, threshold, alert recipients and channel, blockers, independent budget and delivery selection, Markdown, print/PDF, immutable history, recovery, draft edits, and checklist progress. It injects overload and a rate-limited semantic audit. The latter records the client's answer once and makes a separate verification retry available. Existing production-adapter fixtures also exercise network and timeout failures, malformed JSON, schema failures and truncation. The headerless throttle assertions were corrected to require a recovery message with retained input and no timer. An explicit Retry-After still disables retry for the indicated interval.

Before-and-after mocked call and message measurements are in [AI reliability](AI_RELIABILITY.md). To reproduce the current measurement without a provider:

```sh
BRIEFREADY_MOCK_REPORT=/tmp/briefready-clarification-mock.json npm test -- tests/clarification105-efficiency.test.ts
```

No live provider runs were executed. For a later authorized pass, activate Node 22, use the existing configured environment with the optional fallback unset, and run `npm run build` then `npm run start -- --hostname 127.0.0.1 --port 4173`. Open `http://127.0.0.1:4173/workspace`. Confirm quota before submitting one fictional request from the clarification fixture. Check all three disputes, then submit the exact Admin-only answer once. The permission branch should produce no new provider diagnostics. If quota permits, record one threshold answer and verify that recipient/channel blockers remain. Stop on the first quota response and retain the local workspace for review. Keep raw provider responses and private input out of the release record.

The matched baseline replay stayed at 53% and recorded the correction as Open. The corrected replay moved from 53% to 61%, kept the original question ID, updated the selected deletion decision, and retired its opposing decision through an alias. Its other eleven supported audits were preserved. This is independent fixture evidence. The original live payload and revision were unavailable.

Final Node 22.24.0 checks passed 388 Vitest tests and 54 desktop/mobile Playwright tests. Five Vitest and two browser opt-in cases remained skipped. ESLint, TypeScript, the production Webpack build and the Git patch whitespace check passed.

## Master Prompt 10.6 verification

Use Node 22 to run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:e2e`, and `git diff --check`. Keep live opt-ins unset. Use `PLAYWRIGHT_PORT` to isolate the production browser server when another development server is listening on port 4173. The 10.6 fixtures cover strict HTTP 400, terminal HTTP 200 truncation, subsequent 429, header-based deferral before extraction and between stages, invalid and missing timing, concurrent reservations, identical in-flight requests, and audit-only recovery. The desktop and mobile profiles also cover tab refresh, checklist promotion only after verification, and existing Markdown and PDF exports. The mock measurement command is `BRIEFREADY_MOCK_REPORT=/tmp/briefready-mock.json npm test -- tests/clarification105-efficiency.test.ts`.

### Bounded production-build smoke for later authorisation

1. Complete the mocked commands above. Check available Groq quota and use GPT-OSS 120B with `GROQ_FALLBACK_MODEL` unset. Configure credentials through the existing local environment file without printing them.
2. Use Node 22 and run `npm run build` followed by `npm run start -- --hostname 127.0.0.1`. Open the workspace and paste the fictional inventory fixture in `tests/clarification105-fixture.ts`. Use a clean tab and opt in to tab recovery if testing refresh.
3. Submit one initial analysis. Capture only sanitised correlation IDs, operation, HTTP status, finish reason, validation category, retry timing and separate input/output usage. If verification is deferred, check that verified prerequisites and mandatory checklist remain blocked for affected claims. Stop on a quota error and wait for the provided time or verify quota in the dashboard when timing is absent. Retry request verification once after recovery and verify the log contains only an audit operation.
4. If the initial analysis is verified and quota allows, submit the fixture's Admin-only clarification. Confirm that budget and delivery conflicts remain and historical evidence preserves the Staff grant. This local step should consume zero calls. Submit the fixture's threshold answer once. Expect an audit at most, confirm exact evidence, and if the audit is deferred use its verification button after the cooldown without resubmitting the answer.
5. Compare desktop and mobile layouts, reload with tab recovery, and check that Requirements, Scope risks, Questions, Evidence audit, Dependencies, Checklist, History and Markdown/PDF agree. Save the reported usage and verdicts together. End the smoke after this one project and one audit recovery, or at the first unexplained validation error or HTTP 429.

## Master Prompt 10.7 Gemini and cross-provider verification

The deterministic suite exercises all three Gemini wire schemas, exact local validation, authorization and eligibility errors, empty and malformed responses, truncation, safety refusals, user cancellation, one provider switch, quota reservations, Pacific midnight, duplicate submissions and audit-only recovery. The fictional inventory request exercises compound deletion conflicts, permission aliases, the original quotes, optional and future terms in a shared sentence, exclusions and alert prerequisites. Legacy tests for a qualifying exception now state explicitly that the restriction qualifies the broader grant. Their original verification assertions remain. The existing browser timeout case checks the new pending-and-retained message, the retry control and the original generated-brief restriction.

### Authorised Gemini smoke

1. Confirm availability and unpaid terms for the selected project and deployment using the [restricted runbook](DEPLOYMENT.md). Use Node.js 22, install dependencies with `npm ci`, and use only the test's fictional request.
2. In your local, ignored environment file, set `LLM_PROVIDER=gemini`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_ELIGIBILITY_CONFIRMED=true` and the server-side `GEMINI_API_KEY` for your eligible free-tier project. Keep `LLM_FALLBACK_ENABLED=false`. Adjust Gemini limits to the project dashboard if needed. Keep billing disabled for this evaluation.
3. After explicitly authorising live generation, run the following once from the repository root.

   ```sh
   BRIEFREADY_GEMINI_SMOKE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/gemini-smoke.live.test.ts
   ```

4. The test checks one minimal structured request, then runs the exact inventory fixture through both API handlers. It checks extraction, audit, the local Admin-only correction, both local commitment choices, one threshold clarification and the remaining alert blockers. A normal run makes four Gemini calls. The transport caps the entire run at six and stops dispatching on the first rate limit, policy rejection, credential or configuration response. It records request bytes, estimated input, observed input, output and thinking usage when provided, and latency. Review the structured test results and stop on a failed check.
5. For an interactive local walkthrough after the bounded test has been reviewed, run `npm run build` and `npm start -- --hostname 127.0.0.1` in an eligible local environment. The interface submits live requests when used. Keep testing within separately approved quota.

Live Gemini generation, actual usage, latency, project eligibility and semantic quality remain pending.

### Automated result · 13 December 2026

The 10.6 starting checkout reproduced 400 passing Vitest tests and 56 passing Playwright tests. The 10.7 candidate passed 428 Vitest tests and 56 Playwright tests, totalling 484 passes and zero failures. Six Vitest cases and two browser cases are opt-in and were skipped. Node.js 22.24.0 passed ESLint, TypeScript, the Webpack production build and Git whitespace checks. Playwright used installed Chrome with desktop and Pixel 7 profiles.

The isolated production build passed runtime configuration checks for Groq only, Gemini only with fallback disabled, Gemini with Groq fallback, missing credentials and unconfirmed Gemini eligibility. Synthetic credential and signing-secret canaries produced zero matches across 76 emitted browser and server files. Provider behavior was checked with mocked responses. [Mock efficiency measurements](AI_RELIABILITY.md#107-mocked-before-and-after-measurements)

## Gemini HTTP 400 compatibility check

The prior incident did not capture the rejected field from Google. Mocked coverage verifies the native request format for all three operations, nullable and inline schemas, the local Zod boundary, separate HTTP failure categories, no retry or fallback on invalid arguments, and diagnostics that omit raw messages and private data. Mocks cannot determine what rejected the historical request.

### One authorized localhost submission

With Node.js 22 and the existing eligible Gemini project and signing settings, rebuild and bind to loopback. Override fallback for this one run while preserving the local environment file.

```sh
npm run build
LLM_FALLBACK_ENABLED=false npm start -- --hostname 127.0.0.1
```

Open `http://127.0.0.1:3000/workspace` and submit once using fictional text such as “Build an internal approval portal. Staff submit requests and managers approve them. The client supplies the approval policy.” In the normal successful path, expect HTTP 200 from `/api/analyse`, separate `analyse` and `audit` provider logs at `stage: "validated"`, and grounded requirements in the workspace. The single submission has at most two extraction attempts and one audit attempt. An HTTP 400 ends extraction after one attempt. If Google still rejects it, stop and capture only the sanitized `briefready.provider` event for the corresponding correlation ID. If audit is pending, keep the saved workspace and record that result as incomplete verification.

On Node.js 22.24.0, the current starting checkout passed 428 Vitest and 56 Playwright tests. The updated checkout passed 434 Vitest and 56 Playwright tests, with zero failures and eight opt-in skips. Lint, TypeScript, the production build and Git whitespace checks passed. Live Gemini verification remains pending.

## Full-schema diagnostic result

The single authorized extraction-only call returned HTTP 400 with `INVALID_ARGUMENT` and no reported field paths or token usage. It used the same model and endpoint as the successful minimal JSON probe, with the complete projected schema and no explicit thinking configuration. Production provider serialization remains unchanged. Regression coverage checks the projected constraints locally and verifies that signed model parts and non-answer thought content stay outside the parsed answer and logs. A mocked error with the same status and missing field details stops after one dispatch, even if fallback is configured.

The localhost walkthrough above is the end-to-end acceptance check for a separately verified correction. Keep Gemini deployment pending until a full schema is accepted and a localhost request completes both extraction and semantic audit.

## Gemini array-bound projection verification

The separately authorized Diagnostic A returned HTTP 503 before compatibility could be established. Diagnostics B and C were not triggered. The offline regression tests compare the bounded and staged projections for extraction, clarification and audit. They verify input immutability and show that the same projected response can pass the provider shape check but still fail the original application contract for excess decisions, excess evidence, insufficient conflict evidence or an invalid enum. Existing mocked coverage exercises malformed and truncated responses, thought signatures, quota and invalid-argument handling, evidence grounding, audit-only recovery, and the other provider adapters.

Use the localhost procedure above after a separately authorized diagnostic confirms a compatible projection and the production adapter is updated. The full workflow must show validated extraction and semantic audit, source-backed requirements, conflicts pending explicit resolution, local resolution without provider calls, scoped clarification, updated dependency blockers and recorded history.
