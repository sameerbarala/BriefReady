# Semantic Evidence Auditor

## What the auditor checks

An exact quotation can still be paired with the wrong claim. BriefReady audits the decision description, scope intent, category and wording used in the generated brief. The auditor checks quantities, currency, dates, conditions, exclusions, optional or future scope, responsibilities, access permissions and superseded commitments. It accepts faithful paraphrases.

The Evidence audit tab shows counts and filters for Supported, Partially supported, Unsupported and Not verified. Each audited requirement links to its source quotation and the corresponding Requirements entry. Requirements shows the semantic verdict alongside its existing classification. The fictional inventory sample exercises mandatory and optional work, a stock threshold, a spending cap, future scope and an explicit exclusion using the ordinary live pipeline.

## Processing and contracts

1. The existing routes validate the request and obtain structured extraction. Evidence grounding, coverage, and commitment reconciliation produce the candidate decisions.
2. The audit stage replays exact UTF-16 evidence verification and checks linked source conflicts. It also carries forward the existing deterministic number-mismatch finding. These rows bypass the model batch.
3. A separate structured Chat Completions request evaluates the reconciled claims against their verified evidence and chronological source context. Its system message directs the model to treat claims, source text and client answers as untrusted data.
4. Zod validates the audit response. The server checks decision membership, duplicate identifiers, evidence-index membership and verdict–issue consistency. Evidence indices reference existing server-verified spans. Unknown or duplicate decision identifiers invalidate the batch. A missing verdict or invalid reference leaves its row unverified.
5. The server derives readiness, risks, questions, checklist and the generated brief from the reviewed classification. The client uses that brief for built-in preview, copy, Markdown download and print. Manual drafts remain editable and carry their own review label.

The optional signed audit record lives under the existing stable requirement ID. It carries a verdict, issue, explanation, availability, human-review flag and evidence indices. Each evidence index resolves to the existing source ID, quote, and verified offsets. The model cannot create decisions, provide new offsets, or modify the working wording. An exact source clause can be shown as suggested wording when the deterministic check finds a differing number in otherwise matching text. The suggestion is advisory and never rewrites the working brief.

Supported claims keep their deterministic classification. Master Prompt 6.1 strengthens the upstream exact-clause recovery, so an explicit and safely recoverable commitment can reach the auditor already classified as confirmed. Audit counts cover grounded rows and do not measure which source clauses extraction may have missed. Partial and unsupported claims are held for review and excluded from confirmed deliverables and the generated brief's confirmed sections. Invalid exact evidence also blocks confirmation. The audit preserves genuine conflict questions and suppresses extraction-review questions that would ask clients to validate invented scope. Unsupported wording stays inspectable in the workspace.

For an unavailable or inconclusive audit, the existing exact-grounded draft remains usable and carries a review notice. The auditor never overrides a deterministic veto. A previously rejected unchanged claim remains blocked if its recheck is unavailable.

## Clarification and cost

The server authenticates the existing HMAC state before reading decisions or audit records. Older tokens lack the optional audit record and remain readable. Original sources and all client answers remain available for context. Stable IDs retain links to decisions and deliverables. An audit rejection of an apparent resolution is shown as evidence review. The workspace keeps manual edits and retains completed checklist entries whose ID and wording still match.

The auditor reuses completed verdicts for unchanged, unrelated decisions only after a resolved, narrowly scoped numeric budget answer. A new free-form answer can supersede a claim even when extraction leaves that row unchanged, so it triggers a new bounded context-aware batch. The request includes source history and the relevant clarification questions. If the context and a claim cannot fit together, the claim remains unverified.

Each operation uses at most one audit call, up to 24 claims, 24,000 JSON characters, and 4,500 completion tokens. The first extraction attempt has a 22-second cap, its existing retry has a 15-second cap, and the audit has a 12-second cap with zero retries. Those provider waits total at most 49 seconds. The browser times out after 55 seconds and the route has a 60-second runtime cap. Cancellation reaches both stages. The same protected POST handlers, local counters, cross-site checks and existing Vercel firewall apply. Browser locking prevents concurrent submissions from the same workspace. Signed-state replay and parallel clients can still consume the shared quota.

Rate limits, invalid output, cancellations and timeouts are shown without exposing provider response bodies. Request and clarification text can be sent to the configured provider during both stages. Both stages use the same provider configuration by default. A separate call has a different prompt and context, while errors can still be correlated when the same model performs both tasks.

## Provider-backed evaluation

`tests/audit-cases.ts` contains 40 manually labelled fictional pairs. Nine development pairs were reserved separately. The held-out split has 31 pairs with 11 supported, seven partial and 13 unsupported labels. The labels were fixed before live execution.

The 12 December 2026 held-out GroqCloud run used `openai/gpt-oss-120b`, with one batch per scenario. The harness passed prelabelled pairs directly to the actual audit stage so extraction variance did not confound the audit score. The local API smoke suite exercises extraction and clarification separately.

| Expected / predicted | Supported | Partial | Unsupported | Not verified |
| --- | ---: | ---: | ---: | ---: |
| Supported | 11 | 0 | 0 | 0 |
| Partial | 1 | 5 | 1 | 0 |
| Unsupported | 0 | 0 | 13 | 0 |

- Unsupported detection was **13/13 (100%)** and supported retention was **11/11 (100%)**, both above the respective 90% thresholds on this dataset.
- Partial recall was **5/7 (71.4%)**. A partial prediction does not satisfy either primary target, and unavailable outputs remain in their labelled denominator.
- The two errors involved added scope attached to supported wording. The model missed an invented monochrome palette on a calm-style claim and labelled an extra newsletter photo requirement Unsupported instead of Partial. The strict Unsupported class had one false positive and zero false negatives. The Supported class had one false positive and zero false negatives.
- Three provider calls took 3,100 ms, 3,289 ms and 2,868 ms. This is a small sequential benchmark and establishes no hosted latency or concurrency guarantee.

| Claim | Associated source | Live verdict |
| --- | --- | --- |
| Website build must cost no more than INR 40000 | “Cap the website build at ₹40,000.” | Supported |
| Collect subscriber phone numbers for delivery | “Do not collect subscribers’ phone numbers.” | Unsupported, negation |
| Use a calm visual style with a monochrome palette | “The portal should look calm.” | Supported, expected Partial |

Fixtures check schema enforcement, stable matching, unavailable states, scope filtering and UI behavior. Their scripted verdicts do not measure semantic accuracy. The small English-language dataset and a single reported run limit generalization. The auditor may miss unsupported qualifiers, and it cannot discover requirements omitted at extraction unless existing deterministic coverage recovers them. Master Prompt 6.1 recognizes common explicit project budget ceilings independently of fixed prices. Unrecognized or context-dependent budget wording can still require human review.

## Reproduce

Run using Node.js 22 and the existing server-side provider configuration. The optional report paths capture fictional verdict results for local inspection.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
git diff --check

BRIEFREADY_AUDIT_EVAL=held-out BRIEFREADY_AUDIT_REPORT=/tmp/briefready-held-out.json \
  node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/audit-evaluation.live.test.ts

BRIEFREADY_ROUND3_SMOKE=basic node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/round3-smoke.live.test.ts
BRIEFREADY_ROUND3_SMOKE=dispute node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/round3-smoke.live.test.ts
```

Use `BRIEFREADY_AUDIT_EVAL=development` to inspect the separate development split. Space live smoke runs according to the provider's quota window.

## Workspace review

Evidence audit shows grounded claims and verdict counts and can filter by each verdict, including Not verified. Open a quotation to see its exact source span or use the requirement action to inspect its separate certainty classification. Historical roles appear alongside relevant commitment evidence. [Frontend redesign](FRONTEND_REDESIGN.md)

## Compound coverage and unavailable verdicts

Coverage recovery runs before the existing audit call, so a recognized tracking or notification action can be audited even if extraction omitted it. Sharing a source span does not make two actions duplicates. Exact source offsets remain available independently of the action label. The deterministic role check rejects a claim that exceeds an explicit restriction in a recognized compound statement. Other permission wording continues through extraction and semantic review.

A Not verified result remains available for review and receives no confirmed readiness credit or mandatory checklist entry. The system still uses one extraction and at most one audit call in the normal path. Recovered claims compete within the existing 24-claim and 24,000-character audit limits. Coverage is bounded to the recognized wording and the model output.
