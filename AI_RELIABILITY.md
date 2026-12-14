# BriefReady AI reliability

## Round 3 release review · 14 December 2026

The local release configuration selects `gemini-3.5-flash-lite` with cross-provider fallback disabled. Public health reported Groq. The release review made no live AI calls. The dated Groq and Gemini records below describe earlier environments and provider observations. A local health regression now covers an invalid Gemini model name: health reports the deployment as unconfigured consistently with the existing provider path.

The extraction, narrow clarification and audit stages retain their separate output contracts. Local Zod validation and exact source checks apply after provider output. Mocked regressions cover rejected arguments and credentials (including Google's HTTP 400 credential variant), HTTP 401/403/429/500/503, timeouts and network errors, malformed or truncated responses, cooldown admission, and redacted errors. Initial extraction and recorded answers survive failed audit as verification pending. Audit-only recovery reuses signed sources, and exact in-flight submissions share work on a warm instance. Contextual short answers and explicit conflict choices retain their local paths.

Free-tier capacity, available models and provider policy are external. The process-local counters bound dispatch on a warm instance. Deployment-level throttling and eligible-access controls remain operator responsibilities. [Deployment](DEPLOYMENT.md) · [Verification](TESTING.md)

Master Prompt 10, verified locally on Node.js 22.24.0. Live provider measurements require a separate opt-in and available organization quota.

In the Final Round 3 correctness hotfix, deterministically interpreted contextual answers matching the signed question, decision topic, and established project context (`threshold`, `recipients`, `channel`, `fields`, `scope`) resolve with `availability: "deterministic"` (`verdict: "supported"`, `needsAudit: false`) without unnecessary AI calls, while preserving all input validation, strict vs inclusive threshold semantics, uncertain/ambiguous handling, conflict detection, and Semantic Evidence Auditor checks on free-form or AI-proposed interpretations (plus defense-in-depth `isDeterministicContextualMatch` corroboration in `auditSnapshot`).

## Incident evidence

The December 12 Groq dashboard figures supplied with the request show 149 GPT-OSS 120B requests and approximately 300,500 total tokens, including 30,200 cached input, 179,600 uncached input and 90,800 output. The displayed 529-second delay is consistent with the old adapter's forwarding of a numeric upstream HTTP 429 Retry-After. The incident response body, quota headers and corresponding accounting window were unavailable. Aggregate dashboard usage cannot distinguish RPM, TPM, RPD or TPD as the first exhausted limit. Master Prompt 9.1 also recorded live validation errors. The historical results do not establish whether those errors began with constrained decoding, provider schema validation or the application's stricter validation.

Groq publishes a free-plan baseline of 30 RPM, 1,000 RPD, 8,000 TPM and 200,000 TPD for each listed GPT-OSS model. Exact account limits and possible input/output subdivisions are shown in the organization's Limits view. Groq excludes cached tokens from quota after processing, and cache hits are opportunistic. The organization remains responsible for keeping all callers within its allowance. The application uses one account and adds no services. [Groq rate limits](https://console.groq.com/docs/rate-limits) · [Prompt caching](https://console.groq.com/docs/prompt-caching)

## Historical Groq provider and failure policy

- The default configuration is `LLM_PROVIDER=groq` with `GROQ_MODEL=openai/gpt-oss-120b` and the existing server-side `GROQ_API_KEY`. Production also needs the existing independent `BRIEFREADY_STATE_SECRET`. The existing explicit OpenAI alternative still uses `OPENAI_API_KEY` and `OPENAI_MODEL`.
- Leave `GROQ_FALLBACK_MODEL` unset in Preview and Production. The supported candidate is `openai/gpt-oss-20b`. On an eligible extraction transport failure, timeout or transient service failure, a configured candidate takes the second attempt. Without it, the primary takes that attempt. HTTP 429 and explicit cooldowns stop upstream calls for that attempt. Authentication, configuration, refusal, context overflow and truncation end extraction immediately. A validation error gets one corrective attempt on the same model. Groq's explicit output-validation rejection permits best-effort schema mode for that corrective attempt.
- Both GPT-OSS models support strict structured outputs. The existing wire schema uses required fields, closed objects and nullable alternatives. The Groq adapter removes constraint keywords from the wire schema and applies the complete Zod schema locally, followed by exact quote verification and the existing semantic and conflict checks. Length termination is reported distinctly from a provider context rejection. [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Groq API reference](https://console.groq.com/docs/api-reference)
- A model-backed action has up to two extraction attempts capped at 22 and 15 seconds and one primary-model audit capped at 12 seconds. The audit never automatically retries. There are at most three upstream calls and 49 seconds of upstream wait. The browser times out after 55 seconds and supports cancellation.
- Numeric and HTTP-date Retry-After values take precedence. For Groq, zero observed remaining requests or tokens suggests a quota category. Reset headers describe RPD and TPM respectively. Where both counters are exhausted or the limiting dimension is unknown, the category stays generic. Without a usable delay, 429 defaults to 60 seconds. The application guard has a separate code, and Vercel can throttle independently before the route runs.
- Warm instances remember a provider/model cooldown. The browser blocks model-backed submissions and shows the remaining time without holding a request open. The existing in-flight guard rejects rapid duplicate submissions in the workspace. Explicit conflict selection remains locally deterministic and can proceed during a provider cooldown. Failed clarification retains the answer, signed project state, requirements, checklist, history and edited draft.
- A completed extraction can produce a partial result if its audit is unavailable. The workspace flags affected claims as Not verified, and the dependency engine requires a supported audit before clearing a prerequisite. A previously rejected unchanged claim remains rejected if its recheck fails. Deterministically verified adjudications and unrelated valid audit results are preserved.

Cooldown and duplicate protection are local to a warm process and the current browser workspace, respectively. Cold starts and separate Vercel instances do not coordinate. Simultaneous upstream work can already be in flight when the first 429 arrives. The existing edge firewall is unchanged.

## Provider calls by workflow

Counts below represent successful actions without failures or retries. An audit can be skipped when there are no eligible claims. The maximum for the two model-backed actions remains three upstream calls.

| Action | Previous | Master Prompt 10 |
| --- | ---: | ---: |
| Initial extraction and semantic audit | 1 + 0–1 | 1 + 0–1 |
| New clarification, conflict detection and semantic audit | 1 + 0–1 | 1 + 0–1 |
| Equivalent or already recorded answer that hits an existing short-circuit | 0 | 0 |
| Explicit acceptance or rejection of a supported budget/date option | 0 | 0 |
| Dependency graph, readiness, requirements and brief derivation | 0 additional | 0 additional |
| History creation/comparison, refresh recovery, clipboard, Markdown, PDF and history exports | 0 | 0 |

Conflict detection combines extraction with deterministic source checks. Only the validated evidence chain can authorize an explicit selection. Generated briefs, graphs and comparisons are derived from the applied project state.

## Input efficiency and observed measurements

Extraction retains a stable system prefix and the full original request. Clarifications include the new answer and active prior evidence. Prior answer text is represented by active quotations in extraction. Audit receives full source text and question context, drops unused source metadata, and omits repeated rendered text when it matches the description and carries no explicit qualifier. The existing narrow audit reuse for a resolved numeric budget answer now also verifies that the prior source, clarification and adjudication context is identical. Claim text, displayed wording, classification, intent, review reason and evidence must still match. Free-form answers are rechecked because unrelated commitments can change. No user source text is shortened for this optimization. The existing audit batch budget can leave claims unverified.

The existing GPT-OSS low reasoning setting was retained. Completion caps remain 3,000 or 4,600 for extraction, 2,000 for clarification and 4,500 for auditing on Groq. Production diagnostics are needed before lowering them further.

| Mocked workflow | Calls before → after | Extraction, initial bytes | Audit, initial bytes | Extraction, clarification bytes | Audit, clarification bytes | Total before → after |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Website and launch clarification | 4 → 4 | 4,481 → 4,228 | 3,252 → 3,215 | 7,950 → 7,685 | 3,754 → 3,648 | 19,437 → 18,776 (3.4% smaller) |
| Store and bare numeric budget clarification | 4 → 4 | 4,731 → 4,478 | 4,124 → 4,087 | 8,604 → 8,339 | 3,409 → 3,295 | 20,868 → 20,199 (3.2% smaller) |

The same deterministic fixtures ran through both checkout copies. Measurements count UTF-8 bytes of serialized model messages and exclude the schema and other envelope fields. They are not token counts. No live input, output, cached-token or latency comparison was collected. Historical dashboard totals cover a different workload and cannot serve as the comparison baseline.

## Server diagnostics

Runtime JSON events named `briefready.provider` share a server-generated action correlation ID. Each event includes operation, provider/model, elapsed time, sanitized status/category, retry index and fallback result when applicable. Safe numeric quota headers and provider usage fields (input, output and cached input) are included when present. A cooldown that suppresses transport has no upstream status or usage. The event excludes raw provider bodies, authorization, input, output content, client answers, signed state and drafts. Public API errors omit provider headers except for the derived Retry-After needed for recovery.

## Quality evidence and live evaluation

The deterministic semantic and dependency regressions exercise audit verdicts, exact evidence, conflicting commitments, and prerequisite reconciliation. They do not measure model accuracy. The GPT-OSS 20B model was not called in this run, so its accuracy, paired token usage and live workflow reliability remain unmeasured. It stays disabled. A credentials check alone cannot establish available live quota.

For a future opt-in, review both models' exact allowances and remaining capacity in the Groq dashboard first. Load credentials privately, keep the fallback variable unset and select one command at a time. Start with the development batch and a synthetic workflow. The two supplied harnesses enforce per-run call bounds and stop on the first HTTP 429. Run the same workflows on the prior checkout for paired measurements, with no competing workloads. Read the provider diagnostics for actual input, output, cache usage, retry count and latency. Compare the candidates against the frozen semantic labels and the dependency results the synthetic workflows produce.

```sh
GROQ_MODEL=openai/gpt-oss-20b BRIEFREADY_AUDIT_EVAL=development npm test -- tests/audit-evaluation.live.test.ts
GROQ_MODEL=openai/gpt-oss-20b BRIEFREADY_AUDIT_EVAL=held-out npm test -- tests/audit-evaluation.live.test.ts
GROQ_MODEL=openai/gpt-oss-20b BRIEFREADY_ROUND3_SMOKE=dispute npm test -- tests/round3-smoke.live.test.ts
npm test -- tests/dependencies.test.ts
```

## Local verification and release

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e -- --workers=2
git diff --check
```

Use the installed Chromium or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to the absolute path of local Chrome. The five opt-in Vitest files cover semantic evaluation, extraction coverage, judge benchmarking, Round 3 smoke and selected semantic workflows. The live judge Playwright workflow is skipped in both profile listings on default runs.

After reviewing existing in-progress redesign work and the release diff, the following commands create a review branch and stage interactively. Stage newly added reliability files explicitly, and include any previously uncommitted dependencies your release needs. Review every staged path and hunk before committing.

```sh
git status --short
git switch -c codex/briefready-ai-reliability
git add -p
git add -- AI_RELIABILITY.md lib/retry-after.ts lib/server/provider-diagnostics.ts tests/provider-reliability.test.ts
git diff --cached --check
git diff --cached
git commit -m "Improve BriefReady AI reliability"
git push -u origin codex/briefready-ai-reliability
```

A Git-connected Vercel project can create the preview from the branch push. For a manual CLI release, use a clean checkout of the reviewed commit and confirm the linked Vercel project and scoped environment variables. Keep the existing firewall active. Use the preview URL for a health check and bounded synthetic smoke only after confirming available quota. Use a single production release path. Merging to the connected production branch can already trigger a deployment. [BriefReady deployment runbook](DEPLOYMENT.md) · [Vercel deploy documentation](https://vercel.com/docs/cli/deploy)

```sh
git status --short
vercel link
vercel deploy
# Once the preview is verified and production release is authorized:
vercel deploy --prod
```

## Master Prompt 10.2 response validation

The older strict HTTP 400 was followed by an attempted retry. In the adapter version used at the time, Groq's `json_validate_failed` was the retryable HTTP 400 branch. That identifies the likely provider output-validation rejection. The original body was unavailable, so the provider's specific validation complaint could not be recovered. Groq documents strict Structured Outputs support for GPT-OSS 120B. [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs)

The earlier successful-status probe recorded one upstream HTTP 200 and a final local `provider_network` error. Its guard threw when extraction attempted another call, and the adapter classified the guard error as a transport failure. That final code does not identify why the first completion was unusable. The previous answer content, finish reason and local validation issues were not retained.

The adapter now distinguishes HTTP rejection, unreadable or invalid envelope JSON, invalid response structure, finish reason, empty content, invalid answer JSON, and local schema failures. Missing fields, incorrect types and constraint failures are distinct diagnostic categories. HTTP 200 reaches the `validated` stage only after the answer passes Zod. Outer whitespace, a BOM and one complete JSON fence can be removed without rewriting any JSON field or quotation. Separately supplied reasoning is ignored. A declared length stop is terminal and prompts the user for a more focused request.

Server diagnostics add the processing stage, allowlisted finish reason, answer length in UTF-16 code units, validation category, Zod issue codes, structured output mode and reasoning-token count when supplied. Logs exclude validation paths, values, provider body text and credentials. An explicit structured-format rejection terminates with a configuration error. Groq's output-validation rejection still permits the existing single same-model best-effort retry. The full local schema and subsequent source and semantic verification still apply.

Prompts, schema constraints, model settings, timeouts and token allocations were unchanged. The optional GPT-OSS 20B fallback was unset for the live verification. The analysis retained the maximum of two extraction attempts and one audit. A successfully parsed extraction with an unavailable audit still produces a reviewable result, with unverified decisions withheld from confirmed readiness and mandatory work.

## Master Prompt 10.3 functional consistency

The 10.2 live probe retained pass/fail flags and provider metadata, without the analysed inventory payload. The original wording and the identity of the missing planning category cannot be recovered from that record. Controlled fixtures reproduced two independent issues. The Admin-only check required a mandatory checklist item even when extraction correctly classified a restriction under Constraints. In addition, permission reconciliation compared word order literally and could mark a valid paraphrase such as “Admin-only product deletion” unsupported. Both the assertion and the application path needed correction. The checklist and generated brief now show the restrictive wording while retaining both original passages as evidence.

A second fixture reproduced the product-fields gap when the model returned one compound capability. The product-fields trigger ran before permission splitting and expected a narrow standalone action label. The combined alert routing question also conflated recipient and channel, and suppression relied on wording instead of actual values. The application now derives fields, threshold, recipients and channel separately from the reconciled capability and explicit source answers. Planning facets reconcile equivalent wording and feed dependencies. The live assertion verifies individual planning facets through open questions.

The specific role limitation governs a broader action list. A separate explicit grant at the same specificity still raises a high-priority clarification. A scoped permission answer leaves budget and delivery conflicts open. Permission constraints can lead to verification activities without adding a new deliverable. The semantic-audit instruction adds one 120-character sentence about role restrictions. Provider, completion caps, retry policy and audit-call count are unchanged.

The bounded 10.3 probe passed all four planning facets and withheld Staff deletion. It also returned two functional failures after otherwise valid provider responses. The final local paths keep a rejected or unverified exact restriction in action-scoped clarification and continue recovering the exact alert action when extraction provides only an unresolved mention. Both paths have deterministic regression coverage. The final patch needs manual live verification of the two failed checks. See [Testing](TESTING.md).

## Master Prompt 10.4 semantic consistency

The 10.3 reconciliation path skipped partially supported rows, so it could retain an extracted compound permission even after all its atomic actions were independently verified. The 10.4 pass recognizes a bounded action-grant grammar, checks the same actor and object against exact source clauses, and retires redundant rows only when verified atomic decisions cover every action and source span. Conditions, exceptions, revised scope, distinct actors and objects, unresolved questions and independently meaningful audit issues stay separate. Retired IDs use the existing alias mechanism. Prior saved history remains immutable.

The reported audit explanation attributed deletion to a displayed claim that contained addition and updating only. The manual result did not include the provider payload, so a stale explanation could not be attributed to a specific provider response. The reproducible mismatch is between a narrow display label and a broader attached quotation. The audit now marks an explanation about a source-only action as requiring human review when it explicitly attributes that action to the displayed claim. Attaching historical evidence preserves the displayed wording when active evidence is unchanged. Existing audit reuse still checks the claim and its evidence.

The exclusive permission passage supports the narrow rule. The broader list is conflicting wording, so both exact excerpts have distinct roles in the audit input and inspector. A supported verdict must cite the specific restriction. When the audit corroborates that passage, the app gives a deterministic explanation of how it limits the broader wording. This does not upgrade an unsupported or partial verdict. A separate contradictory grant, or an audit that leaves the recognized restriction unverified, continues through high-priority permission review independently of commitments such as budget and delivery.

No provider configuration, retry policy or call budget changed. The fixture uses one mocked extraction and one mocked audit. No additional live provider calls were made for this change.

## Master Prompt 10.5 mocked clarification measurements

The exact permission answer originally failed the entire-answer single-sentence matcher. The generic clarification path then skipped decisions protected by the outstanding permission conflict. The regression reproduced the resulting Open answer with a fictional extraction omission. The manual 53% to 61% readiness change and unidentified resolved question cannot be reconstructed without the original live response and signed state.

The matrix uses equivalent fictional provider responses on the pre-change and current API paths. Prompt sizes count serialized message arrays, including system prompts, excluding schemas and HTTP envelopes. Prior rows are the extraction context size. Preserved counts include previously supported rows with the same audit that were not re-audited. A pair means before → after.

| Operation | Extraction / audit attempts | UTF-8 bytes | Characters | Prior rows | Claims audited | Verified claims preserved |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Initial | 1 / 1 → 1 / 1 | 12,429 → 12,429 | 12,421 → 12,421 | 0 → 0 | 11 → 11 | — |
| Budget | 1 / 1 → 1 / 1 | 16,262 → 6,998 | 16,218 → 6,956 | 19 → 2 | 1 → 1 | 11 → 11 |
| Permission | 1 / 1 → 0 / 0 | 20,200 → 0 | 20,170 → 0 | 19 → 0 | 11 → 0 | 0 → 11 |
| Missing threshold | 1 / 1 → 1 / 1 | 20,246 → 7,943 | 20,232 → 7,935 | 19 → 7 | 12 → 1 | 0 → 11 |
| Multiple changes | 1 / 1 → 1 / 1 | 20,352 → 15,953 | 20,338 → 15,941 | 19 → 19 | 13 → 13 | 0 → 0 |
| Ambiguous | 1 / 1 → 1 / 1 | 19,637 → 15,238 | 19,623 → 15,226 | 19 → 19 | 11 → 11 | 0 → 0 |
| Broader review | 1 / 1 → 1 / 1 | 20,112 → 15,713 | 20,098 → 15,701 | 19 → 19 | 12 → 12 | 0 → 0 |

The first, budget and missing-threshold fixtures retain their previous outcomes. The permission fixture moves from Open to Resolved. The other fixtures retain wider context so omissions in a model patch cannot justify recycling unrelated verdicts as current. The broader fixture adds a weekly-report decision while its selected threshold question remains open. No operation invokes the initial-analysis endpoint again. Live tokens and latency were unmeasured. No live API calls occurred, and provider, token allocations, retry budgets and cooldown policy remain unchanged. The browser displays a countdown only when the response provides a usable delay.

## Master Prompt 10.6 provider failures and quota recovery

The supplied localhost record reports 1,498 input and 2,556 output tokens for extraction, then 1,951 input and 963 output for semantic audit, or 6,968 total. The next clarification received HTTP 400 during strict output validation. Its best-effort retry reported 2,223 input and 2,000 output tokens, then ended with `finish_reason: length` and 7,593 response characters. A later submission returned 429 with Retry-After 8 seconds, 3,137 tokens remaining, 37 seconds to token reset, and 998 requests remaining. The account figures supplied with the incident were 30 RPM, 1,000 RPD, 8,000 TPM and 200,000 TPD for each listed model. The original rejected body is unavailable. The numeric diagnostics identify separate failure stages and cannot establish the specific historical schema violation or the quota dimension charged for each attempt.

The former clarification wire schema required initial-analysis fields even for a one-decision answer. The adapter now requests only project relevance, changed decisions and conflicts. It still checks the full local decision schema, verifies exact quotes against immutable sources, and keeps the 2,000-token Groq clarification ceiling. Closed answers for missing low-stock thresholds, named recipient roles and notification channels build a one-decision patch locally and send it for semantic audit. The server verifies explicit selections of a single existing budget or date alternative against signed source evidence. General replacements, ambiguous scope, multi-topic answers and non-matching wording continue through the grounded patch path. Existing explicit conflict choice controls and the deterministic permission correction remain available. The simulated strict 400 takes one best-effort attempt, and truncation ends that submission immediately.

Groq reservations use UTF-8 request bytes divided by three, the maximum completion allowance, and 128 tokens of framing headroom. This is a conservative planning heuristic, with no guarantee of matching provider accounting. The audit completion allowance scales with claim count up to 4,500. The warm process holds outstanding reservations and reads observed remaining counts and valid reset durations before dispatching another step. Groq's request headers describe the daily request window and token headers describe the minute token window. Valid Retry-After has priority for an upstream 429. A local preflight can defer a request until the relevant observed reset. A reservation-only collision or absent/invalid timing has no countdown. A cold instance has no preceding observations, and all upstream calls remain subject to organisation-side limits. [Groq rate limits](https://console.groq.com/docs/rate-limits) · [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs)

Both GPT-OSS sizes use the same local schemas and grounding. GPT-OSS 20B remains opt-in and disabled for release. It could be evaluated later on constrained synthetic patch cases against 120B verdict and evidence agreement. This change measured zero live calls, so there is no comparative evidence to enable it. Quota errors never trigger model fallback. GPT-OSS reasoning stays at low effort with separate reasoning excluded from responses.

### Mock workload comparison

Call pairs show extraction / audit. UTF-8 bytes are serialized message arrays, excluding wire schemas and envelopes. The comparison used the same synthetic inputs and equivalent semantic verdict fixtures on Node 22. It does not measure provider tokens or model accuracy. Logs report Groq usage separately from the request estimate.

| Operation | Calls before → after | Extraction bytes before → after | Audit bytes before → after | Total reduction |
| --- | --- | ---: | ---: | ---: |
| Initial | 1/1 → 1/1 | 5,186 → 4,512 | 7,243 → 5,884 | 16.4% |
| Bare budget | 1/1 → 1/1 | 3,040 → 3,049 | 3,958 → 2,924 | 14.6% |
| Permission correction | 0/0 → 0/0 | 0 → 0 | 0 → 0 | — |
| Missing threshold | 1/1 → 0/1 | 4,000 → 0 | 3,943 → 2,781 | 65.0% |
| Explicit budget selection | 1/1 → 0/0 | 7,914 → 0 | 7,980 → 0 | 100% |
| Missing recipients | 1/1 → 0/1 | 3,971 → 0 | 3,824 → 2,699 | 65.4% |
| Missing channel | 1/1 → 0/1 | 3,953 → 0 | 3,776 → 2,663 | 65.5% |
| Multiple changes | 1/1 → 1/1 | 7,884 → 7,893 | 8,069 → 6,564 | 9.4% |
| Ambiguous | 1/1 → 1/1 | 7,850 → 7,859 | 7,388 → 6,029 | 8.9% |
| Broader review | 1/1 → 1/1 | 7,938 → 7,947 | 7,775 → 6,343 | 9.1% |

The 25% target was reached for mocked message bytes in the local planning and explicit selection paths. Initial analysis and broader paths retained all source context and fell below 25%. Groq completion usage, reserve accuracy on real traffic, and the reduced audit ceiling should be checked in the next authorised smoke test. See [Testing](TESTING.md).

## Master Prompt 10.7 Gemini routing

Google documents `gemini-3.5-flash-lite` as a stable model with structured output, thinking and Standard free-tier access. Project access and actual limits are checked separately in AI Studio. This checkout uses the documented REST endpoint to preserve response headers and apply one network generation per application attempt. It uses `LOW` thinking only for the selected Flash-Lite model and leaves other models at their defaults. Exact quality and the effect of that setting await live measurement. [Model](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Generation API](https://ai.google.dev/api/generate-content) · [Structured output](https://ai.google.dev/gemini-api/docs/structured-output)

Gemini's local caps default to the observed project settings of 15 requests per minute, 250,000 input tokens per minute and 500 requests per Pacific calendar day. Groq supports configurable local RPM, combined TPM, rolling RPD and rolling TPD caps. Omitting the Groq overrides preserves header-based admission for existing deployments. Specify a non-secret quota scope when multiple keys share a project or organisation. The local counters track observed input and output separately from request estimates. When valid, the app respects Gemini `google.rpc.RetryInfo` and HTTP `Retry-After` and uses Groq's actual reset headers. An unknown upstream reset has no countdown. Local settings are planning controls, and provider quota remains authoritative. [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) · [Groq rate limits](https://console.groq.com/docs/rate-limits)

A source-proven local decision can apply without a provider call. Gemini can switch to GroqCloud once per stage after eligible quota, service, timeout, network or output failures. A blocked response, ineligible deployment, invalid configuration, authentication failure or cancelled request ends provider routing for that stage. Normal extraction and audit use one call each. An audit fallback or recovery targets the audit only. No SDK or intermediary adds retries. Provider responses and rejected credentials stay server-side. The client can display the actual fallback attempt after the response.

The legacy Groq-only `GROQ_FALLBACK_MODEL` remains a separate extraction compatibility setting. It retains the earlier temporary-failure policy described in the 10.6 notes. See [Testing](TESTING.md) for the bounded Gemini smoke and [Deployment](DEPLOYMENT.md) for eligibility and rollback.

### 10.7 mocked before-and-after measurements

The comparison replayed the same fictional inventory input and deterministic verdicts through both versions. Each clarification started from the same initial state for its version. Message bytes count the UTF-8 serialized system and user message array. Wire bytes also include the provider's schema and options. Estimated input uses the wire bytes divided by three, rounded up, plus 128 tokens per call. These measurements do not establish actual usage or latency.

| Equivalent operation | Configuration | Extraction / clarification / audit attempts | Message bytes | Wire bytes | Estimated input | Fallback attempts | Same-provider retries |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Initial | 10.6 Groq | 1 / 0 / 1 | 11,489 | 14,830 | 5,200 | 0 | 0 |
| Initial | 10.7 Groq | 1 / 0 / 1 | 11,052 | 14,393 | 5,054 | 0 | 0 |
| Initial | 10.7 Gemini | 1 / 0 / 1 | 11,052 | 14,638 | 5,136 | 0 | 0 |
| Threshold shorthand | 10.6 Groq | 0 / 1 / 1 | 16,329 | 19,178 | 6,649 | 0 | 0 |
| Threshold shorthand | 10.7 Groq | 0 / 0 / 1 | 2,697 | 3,733 | 1,373 | 0 | 0 |
| Threshold shorthand | 10.7 Gemini | 0 / 0 / 1 | 2,697 | 3,740 | 1,375 | 0 | 0 |
| Initial with a Gemini audit 429 | 10.7 Gemini and Groq | 1 / 0 / 2 | 17,583 | 22,206 | 7,787 | 1 | 0 |

Budget and delivery choices made zero calls on both versions and preserved all unrelated verified rows in their respective starting state. Under 10.6, the exact inventory fixture had no permission dispute question. Under 10.7 it has three source conflicts and the local correction closes only the deletion dispute. The initial 10.7 inventory run merged two permission aliases. The local correction retired two more permission rows and retained the original evidence. The threshold update preserved 11 prior supported audits in 10.7 versus 14 in 10.6. The input state changed because the duplicate and disputed rows were reconciled.

No real input, output or reasoning-token measurements or provider latency are available for 10.7. Mocked usage-field checks supply synthetic counts to exercise parsing and quota reconciliation.

## Gemini HTTP 400 follow-up

The operator reported a successful plain-text request to Gemini 3.5 Flash-Lite and a 400 from BriefReady's structured extraction. The previous adapter discarded Google's error body for HTTP 400 and classified every 400 as configuration failure. A successful plain-text probe establishes basic access for that probe. The original Google error details are unavailable, so the rejected parameter remains unknown.

The application uses `POST /v1beta/models/{model}:generateContent`, the server-side `x-goog-api-key` header, separate `systemInstruction` and `contents`, and `generationConfig.responseFormat.text` with `mimeType: "APPLICATION_JSON"` and the JSON `schema`. It sends one output-format control. Gemini 3.5 Flash-Lite retains its documented low thinking level and the existing per-operation output limits. No Groq or OpenAI generation options are sent to Gemini. [GenerateContent reference](https://ai.google.dev/api/generate-content) · [Thinking controls](https://ai.google.dev/gemini-api/docs/thinking)

Extraction, clarification and audit still use separate Zod contracts. The Gemini schema projects supported keywords, uses native nullable type arrays where equivalent, and keeps current required fields, nesting and enums. The schemas are generated inline. Unresolved references fail locally. Length, pattern and other application constraints remain in Zod, and the prompts already specify compact wording, key format, verbatim evidence and occurrence handling. Evidence grounding, signed state and downstream validation remain active. [Structured output limitations](https://ai.google.dev/gemini-api/docs/structured-output)

For Gemini HTTP rejections, the server records the correlation ID, operation, model, HTTP status, allowlisted Google status and HTTP-style code when supplied, a fixed diagnostic summary, and recognizable field-violation paths. Unknown field components are masked and array indices are suppressed. Request metadata lists configuration field names and schema bytes, node count and depth. Google's free-form message and violation descriptions can echo private inputs. They are excluded from the log and client response. Known schema, request argument, credential, access and model rejections end the stage without a retry or fallback. Quota and overload handling still respect provider retry metadata. [Google troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting)

An offline replay of the fictional inventory extraction serialized to 7,063 bytes with the prior adapter, matching the reported request size. The updated request serialized to 6,976 bytes. Its schema went from 2,362 to 2,267 bytes, with five nullable `anyOf` branches replaced by equivalent type arrays. Neither schema had references. These are local serialization measurements. Google has not yet evaluated this candidate request in an authorized live check.

## Full extraction schema diagnostic

The operator's independent minimal JSON probe succeeded on `gemini-3.5-flash-lite` at `v1beta/models/{model}:generateContent`. It reported 11 input and 11 output tokens. On 13 December 2026, one separately authorized Gemini request tested the actual BriefReady extraction schema and a short fictional approval-portal request on the same endpoint. The generation settings were `responseMimeType: "application/json"`, `responseJsonSchema` and `maxOutputTokens: 6500`. The request omitted `responseFormat` and `thinkingConfig`.

The request returned HTTP 400 with Google status `INVALID_ARGUMENT` and no safe field-violation paths. The sanitized category was `provider_request_invalid`. The request was 6,349 bytes, and the inline schema was 2,267 bytes with 36 nodes at depth six. The HTTP response arrived in 497 ms on this run. Google provided no generation or usage metadata. No retry, fallback, clarification or audit was dispatched. The production payload was not changed because the full extraction schema did not pass the live acceptance condition.

Offline validation accepted the expected fixture against the projected schema and rejected invalid evidence occurrence, undersized conflict evidence and oversized decision arrays. The schema contains required nested evidence objects, exact enums and bounded arrays. Google's constrained-decoding documentation identifies grammar-state limits as a possible source of this HTTP status. The 40-item decision array can contain up to four evidence objects per decision, in addition to the separate summary and conflict arrays. This is a candidate for isolating complexity with separately authorized testing. A useful next controlled probe changes only the decision-array bound in the wire schema, with the original Zod limit and evidence validation retained locally. The rejected field and the historical cause remain unknown. [Google structured output limitations](https://ai.google.dev/gemini-api/docs/structured-output#limitations)

## Gemini array-bound simplification

Diagnostic A removed only `minItems` and `maxItems` from the actual Gemini extraction projection, including nested decision and conflict evidence arrays. The current projected schema shrank from 2,267 to 2,162 bytes and retained 36 nodes at depth six. These are schema size measurements, not a measurement of Google's grammar-state count. The fictional approval-portal input, endpoint, model, output allowance of 6,500 and `responseMimeType` plus `responseJsonSchema` configuration matched the prior full-schema check. The request omitted `responseFormat` and `thinkingConfig` and was 6,244 bytes.

On 13 December 2026, the single dispatched Diagnostic A returned HTTP 503 `UNAVAILABLE` after 1,206 ms. The sanitized response had no field paths and no generation or token usage counters. No retries or fallback were dispatched. Diagnostics B and C were conditional on schema rejection and were not sent. A 503 cannot establish schema acceptance or identify why the earlier full-schema request returned 400. [Google structured output limitations](https://ai.google.dev/gemini-api/docs/structured-output#limitations) · [Google troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting)

The Gemini projection supports an explicit `local-array-limits` mode for verification. It preserves named properties, required fields, types, enum values, nullability and numeric bounds. The original local Zod contracts still enforce all array minima and maxima, including 40 decisions and four evidence objects per decision, and all existing string and numeric constraints. Production continues to select the bounded projection until live compatibility is established. Groq and OpenAI schema generation are independent of this mode.
