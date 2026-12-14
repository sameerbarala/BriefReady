# BriefReady production runbook

[Production website](https://briefready-beta.vercel.app) · [Public source repository](https://github.com/sameerbarala/BriefReady)

## Current state

On 14 December 2026 (IST), anonymous GETs for `/`, `/workspace` and `/api/health` returned HTTP 200. Health reported `{"status":"ok","provider":"groq","analysisConfigured":true}`. GitHub `main` pointed to `0d31fafa9e1c4b39be58ee32e0b43c57e752c8e6`. That public commit includes earlier Round 3 work. The final candidate also includes working-tree follow-ups, including Gemini and contextual clarifications, and needs its own deployment. The deployed Git SHA, dashboard environment, firewall and access settings require owner verification in Vercel. The health probes used no provider quota.

The repository root uses Vercel's **Next.js** preset, Node.js **22.x**, `npm ci`, `npm run build` with Webpack, and the default Next.js output. The two AI handlers use the Node.js runtime with a 60-second maximum, a combined upstream time budget of 49 seconds, and a 55-second browser limit. [Vercel project settings](https://vercel.com/docs/project-configuration/project-settings) · [Function limits](https://vercel.com/docs/functions/limitations)

## Edge throttling

The owner previously configured and checked a Vercel firewall rule for both AI routes.

| Field | Existing rule |
| --- | --- |
| Method | POST |
| Path | Regex `^/api/(analyse\|clarify)/?$` |
| Algorithm | Fixed window |
| Window | 60 seconds |
| Limit | Three requests per IP |
| On excess | HTTP 429 |

The dashboard expression is `^/api/(analyse|clarify)/?$`. Confirm the rule is active under **Firewall → Configure** and covers both POST endpoints. The Vercel rule complements process-local limits and provider admission. Users behind a shared IP can share the allowance, and usage across Vercel instances still counts against the provider quota. [WAF rules](https://vercel.com/docs/vercel-firewall/vercel-waf/rule-configuration) · [Rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

## Production environment

In the existing Vercel project, open **Settings → Environment Variables** and select the **Production** scope. Apply the Gemini settings only after clearing the access and live verification checks below. Keep **Preview** variables separately scoped. [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)

| Variable | Candidate Gemini Production value |
| --- | --- |
| `LLM_PROVIDER` | `gemini` |
| `GEMINI_API_KEY` | Existing eligible Gemini project key, stored as a sensitive server variable |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_ELIGIBILITY_CONFIRMED` | `true` only after operator eligibility and enforcement checks |
| `BRIEFREADY_STATE_SECRET` | Preserve the existing sensitive value. Production requires 64 hex characters and a value distinct from provider keys. |
| `LLM_FALLBACK_ENABLED` | `false`, matching the local release configuration |
| `LLM_FALLBACK_PROVIDER` | `groq` is the optional target and has no effect with fallback off. |
| `GROQ_FALLBACK_MODEL` | Leave unset. |
| Gemini quota overrides | Optional. Set according to the actual project's available limits. Local defaults only govern admission. See `.env.example`. |

Keep credentials masked and outside `NEXT_PUBLIC_*`, Git, build commands and shared screenshots. Preserve the signing secret during deployment and rollback to keep existing valid tokens usable. The signed state is readable, authenticated and time-limited.

Keep the current anonymous Groq site in place until the release is authorized. For restricted Gemini use, confirm the adult professional audience, supported regions, and exclusion of the EEA, Switzerland and UK for unpaid access. Use the eligible AI Studio project and retain billing and fallback settings. Confirm an existing authorized access control covers all hosted Gemini URLs and both POST endpoints, and confirm intended judges can use it. The in-app flag records operator confirmation. Vercel Standard Protection leaves production domains publicly accessible. If the required production controls or judge access are unavailable, keep Gemini confined to loopback or an eligible protected Preview and pause a Gemini Production rollout. [Gemini terms](https://aistudio.google.com/docs/terms) · [Available regions](https://ai.google.dev/gemini-api/docs/available-regions) · [Deployment Protection](https://vercel.com/docs/deployment-protection)

## Release checks after authorization

1. Review the exact Git allowlist and the staged diff. Keep local environment files, the private proposal, submission drafts and generated output outside the public repository. In **Settings → Git**, confirm the connected repository and Production branch. A Git push to that branch can deploy automatically.
2. Verify a candidate Preview built from the intended Git SHA. For an eligible Gemini Preview or loopback, first check that the health response reports the candidate provider. With separate live-test authorization and available quota, complete the bounded synthetic extraction and semantic audit described in [Testing](TESTING.md). Then check clarification, exact evidence, independent conflicts, dependencies and history on the intended judge path.
3. After owner approval, use one rollout path. For a Git-connected project, publish the approved revision to the configured Production branch and inspect the resulting **Deployments** entry. If updating environment settings on an already-approved deployed revision, use **Deployments → selected revision → Redeploy**, targeting Production. Environment changes affect new builds only.
4. In Vercel confirm the deployed commit SHA and check the domain, access controls, firewall and `GET /api/health`. Repeat a live provider smoke only with separate authorization. If needed, roll back to the last known deployment from **Deployments** and confirm its environment and access settings. Preserve the signing secret. [Vercel Git deployments](https://vercel.com/docs/git/vercel-for-github) · [Vercel rollback](https://vercel.com/docs/instant-rollback)

Configured Gemini health is HTTP 200 with `Cache-Control: no-store` and `{"status":"ok","provider":"gemini","analysisConfigured":true}`. With missing credentials, an invalid model name, an unconfirmed eligibility flag or an invalid production signing secret, health remains HTTP 200 and reports `analysisConfigured:false`. Provider-backed POST stages reject incomplete runtime configuration with a redacted response. Health checks configuration without calling Gemini and cannot establish model access, quota or response quality.

The public repository uses GitHub's noreply commit identity. The existing private Round 1 proposal and older recovery backup stay outside the release.
