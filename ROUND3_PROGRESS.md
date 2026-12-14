# Round 3 progress

## Final Round 3 correctness hotfix · 14 December 2026

Resolved two post-release correctness bugs discovered during manual evaluation while preserving all existing Round 3 work, Gemini settings, signing configuration, and provider protections:

- **Duplicate questions after resolution (Bug A) & context-aware verification**: Unambiguous deterministic contextual answers grounded in the linked question, decision topic, established project context/roles, and exact answer span (`below 10`, `less than 10`, `under 10 units`, `10 or below`, `admin`, `admin users`, `email`, `80000`, `10 march`, `yes it is optional`, `Name, SKU, price, quantity, category`) resolve with `availability: "deterministic"` and `needsAudit: false` without unnecessary AI calls, preventing LLM `partial`/`unsupported`/`not_verified` rejections (`Needs evidence review`) or duplicate confirmation questions while keeping strict vs inclusive thresholds, ambiguous/contradictory handling, and AI-proposed audit verification intact.
- **Redundant permission-conflict deduplication**: Folded duplicate unclear/missing permission-conflict rows and overlapping role-list model conflicts into the single canonical `conflict-request-permission-*` decision so incompatible permission statements produce one question and retire cleanly upon resolution.
- **Optional-feature confirmations (Bug B)**: Improved multi-clause/multi-span explicit non-current scope recovery in `groundDecision` and `completeCoverage`, added question-aware interpretation distinguishing optional confirmation, current-release inclusion, exclusion, future deferral, and ambiguous `no`, and updated `buildBrief` to pass `sources` to `isNonCurrentScope`.
- **Compound requirement decomposition & source coverage consistency**: Ordered `reconcileQualifiedPermissions` before generalized `atomicClauseActions` decomposition in `completeCoverage`, prevented compound/grouped rows and `track stock levels` wording from suppressing independent tracking/alert actions or `stock-threshold`/`alert-recipients`/`alert-channel` planning gaps, and enabled `supersededPermissionGrant`/`redundantActionAliases` to retire grouped compound rows cleanly once all atomic actions are supported.

## Final release candidate · 14 December 2026

The candidate includes the three improvements listed in the [Round 2 submission](ROUND2_SUBMISSION.md#planned-round-3-improvements) and adds follow-up coverage for contextual short answers, independent conflicts, conservative verification and in-tab recovery. The workspace preserves exact source text and displays normalized decisions separately. The final health regression addresses an invalid Gemini model name being reported as configured. The public Groq deployment and GitHub main were checked read-only. The final local candidate has yet to be published. [Testing](TESTING.md) · [Deployment](DEPLOYMENT.md)

## Round 2 baseline

On 12 December 2026 (IST), the checkout began clean on `main` at `165cf0cc49f8f3728fb42166cb4356dd0384d635`. The local `origin/main` reference and a fresh read-only `git ls-remote origin refs/heads/main` both returned that exact commit. The relative history shows the BR-013 clarification fix at `165cf0c`, Round 2 submission documentation at `3640e33` and the prior hosted conflict patch at `70f704e`. The BR-013 commit contains the patch and verification notes reporting 188 Vitest and 16 Playwright passes. There is no submitted-commit tag or confirmed submission receipt in the checkout. The exact submitted commit remains unverified.

## Master Prompt 6

The local checkout now includes the separate Semantic Evidence Auditor, existing-route integration, source-linked audit UI, fictional inventory sample, frozen 40-pair dataset, opt-in evaluation and application smoke tests. Unsupported and materially partial claims enter human review and stay out of confirmed scope. Existing coverage follow-ups whose sole confirmed feature was rejected are dropped. A client answer can update the audit on the same stable decision ID. The existing draft editor, signed state and checklist progress handling remain in use. The live test exposed an additional explicit budget wording variant, “as the total budget,” now covered by the Round 2 contextual clarification regression suite.

| Verification | Result |
| --- | --- |
| ESLint, TypeScript and production Webpack build | Passed using Node.js 22.24.0 |
| Vitest default suite | 204 passed, 4 opt-in tests skipped |
| Playwright default suite | 20 passed, 2 opt-in tests skipped with two workers using installed Chrome |
| Whitespace and conflict markers | `git diff --check` passed |
| Held-out live evaluation | Unsupported 13/13, supported 11/11, partial 5/7. Three audit calls |
| Targeted privacy scan | No exact configured secret values in changed files or compiled browser assets. The local environment file is untracked |

The default fixtures cover signed-state integrity, shortened and abbreviated budgets, explicit replacements, separate milestone conflicts, scoped allocations, original evidence, manual edits, checklist continuity, exclusions, duplicate decisions, readiness, and copy/export. The extraction adapter tests still verify retry decisions and now expect the separate audit operation.

## Local provider smoke

These are measurements of local route handlers with real GroqCloud, separate from the held-out evaluation and from deployment testing.

| Synthetic operation | HTTP | Provider calls | Wall time | Outcome |
| --- | ---: | ---: | ---: | --- |
| Straightforward coffee shop site | 200 | 2 | 2,813 ms | All five audited claims supported |
| Inventory sample with conditions and exclusions | 200 | 2 | 4,095 ms | Eight supported semantic verdicts. The budget cap, optional view and future feature remained unclear under the existing classifications |
| BR-013 shop budget and delivery disputes | 200 | 2 | 4,741 ms | Two deterministic conflicts remained open |
| Explicitly replace the prior shop budget with ₹60,000 | 200 | 2 | 2,801 ms | Budget supported and confirmed. The delivery dispute remained open and readiness rose from 50% to 64% |

An earlier attempt received a redacted 429 at the free-tier limit. A follow-up flower-shop scenario returned a conflict for the budget wording before the parser fix and an invalid extraction on the next provider attempt. The independently rerun BR-013 fixture above passed after the parser fix. The current hosted deployment was outside this verification scope.

## Master Prompt 6.1

This pass began from clean `main` at `7e1a3aa`. It fixes BR-014 through BR-016 in extraction, source coverage, and classification. The earlier manual inventory observation was 15% readiness, one confirmed, four unclear, two missing and five grounded. A new live call against the archived pre-fix checkout produced a different result and exposed the same budget bug plus loss of optional/future evidence. The original provider payload was unavailable.

| Local GroqCloud run | HTTP | Grounded labelled clauses | Confirmed / unclear / missing | Readiness | Calls / elapsed |
| --- | ---: | ---: | --- | ---: | --- |
| Exact inventory, pre-fix checkout | 200 | 6/8 | 5 / 1 / 3 | 52% | 2 / 5.99 s |
| Exact inventory, fixed checkout | 200 | 8/8 | 8 / 0 / 1 | 86% | 2 / 5.43 s |
| Online shop, fixed checkout | 200 | 5/5 | 5 / 0 / 2 | 65% | 2 / 3.32 s |
| Android app, fixed checkout | 200 | 4/4 | 4 / 0 / 4 | 45% | 2 / 2.50 s |

All labelled rows in the fixed live runs were Supported. The live inventory checklist contained the four mandatory tasks, including the manager alert below 10 units. The only generated question was delivery timing. The brief rendered the ₹40,000 ceiling, payment exclusion, optional view and future scanning in their appropriate sections. The two other requests retained their explicit exclusions and numerical triggers in source-grounded rows.

A later e-commerce verification returned HTTP 200 with all five classifications intact, but the audit marked all five Not verified and the brief asked the user to review the source. The isolated retry shown in the table returned five Supported verdicts, with HTTP 200 from both upstream calls. The earlier Not verified run did not capture the upstream status.

Final local verification on Node.js 22.24.0 passed ESLint, TypeScript, the production Webpack build, 217 Vitest tests, 22 desktop/mobile Playwright tests, and `git diff --check`. The default commands skipped five opt-in Vitest tests and two opt-in Playwright tests.

The literal recovery rules cover common English forms. Indirect wording, compound quotes, historical or conditional context, and the bounded coverage budget can still leave gaps for review. A successful semantic audit measures only represented claims. [Defect and test details](TESTING.md)

## Status after the auditor milestone

At the end of the auditor milestone, dependency planning and versioned history were still scheduled for the following phases. Their completed implementation and verification are recorded below. The [auditor design and evaluation](SEMANTIC_AUDITOR.md) document lists the measured errors, provider limits and reproduction commands.

## Requirement Dependency Engine

Master Prompt 7 started from clean `main` at `f2ed3d5`, which contains BR-014 through BR-016. The second commitment now has a validated directed graph, an interactive Dependencies view and a generated-brief summary. It distinguishes intent, classification and audit verdict, shows direct and indirect blockers, and recalculates affected activities from reviewed state after clarification. The held-out reviewed-input evaluation identified 25 of 25 expected relationships with zero extra predictions across 12 briefs. Two development examples are measured separately. [Implementation and evaluation](DEPENDENCY_ENGINE.md) · [Verification](TESTING.md)

## Clarification consistency follow-up

BR-017 addressed duplicate active decisions after clarification. At baseline, a representative travel fixture kept the alternate Missing destination even after the selected question was marked Resolved. BR-018 narrowed the compound gallery question after verified evidence assigned destination photographs to the client. A live store check also exposed an undecided primary gateway mislabelled as Future. Exact source coverage preserves that open prerequisite under its existing ID. A narrowly recognized stand-alone gateway answer is still reviewable when extraction returns no patch. The follow-up preserves stable decision IDs, source evidence and the existing provider budget. See the [verification report](TESTING.md) for fixture, browser and local provider observations.

## Master Prompt 8

The history and conflict work starts from clean commit `5ce7916`, which includes BR-017 and BR-018. Version comparisons follow retired decision IDs to the authoritative row and preserve earlier sources. The full implementation scope, measured checks and limitations are in [Version history](VERSION_HISTORY.md).

## Master Prompt 8.1

BR-019 through BR-023 address source-backed budget qualifiers, evidence roles, repeat no-ops, preservation of approved commitments through sequential proposals, and duplicate contradiction explanations. Both local browser projects exercised the reported travel request with nine versions through two proposal decisions and two enquiry-form answers. [Version history](VERSION_HISTORY.md) · [Verification](TESTING.md)

## Master Prompt 9

The redesign starts from clean commit `0d31faf`. The local build adds grouped workspace navigation, an overview, search and category filtering, a quote inspector, a focused dependency graph, and a timeline with responsive comparisons. The existing evidence, signed conflict actions, version history and opt-in recovery still use the same data contracts. The local verification and remaining limits are recorded in the redesign report. [Frontend redesign](FRONTEND_REDESIGN.md) · [Verification](TESTING.md)

## Master Prompt 9.1

The exact travel-agency request drove corrections for future scope, checklist completeness, wording and the one-version history state. Ranked client questions, real blocker paths and responsive graph connectors were verified in the dependency follow-up. Browser checks also reproduced and corrected a refresh race when saving a project for the first time. [Implementation notes](FRONTEND_REDESIGN.md) · [Verification](TESTING.md)

## Master Prompt 10.1

The local follow-up addresses shared quotation leakage, omitted alert and tracking actions, unanswered inventory planning details and empty activity graphs for recognizable actions outside the earlier profiles. Explicit standalone permission disagreements use the question workflow and preserve prior sources. See [Architecture](ARCHITECTURE.md), [Testing](TESTING.md) and [Dependency engine](DEPENDENCY_ENGINE.md).
