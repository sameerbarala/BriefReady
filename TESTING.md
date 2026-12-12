# Verification report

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
