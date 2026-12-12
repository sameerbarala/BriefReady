# BriefReady production runbook

[Production website](https://briefready-beta.vercel.app) · [Public source repository](https://github.com/sameerbarala/BriefReady)

## Production baseline

The public Vercel site runs one Next.js App Router application. GitHub `main` contains the Round 2 release and conflict patch `70f704e`. The repository uses Node.js 22.x, `npm ci`, `npm run build` with Webpack and the default Next.js output from the repository root. The two AI handlers run in the Node.js runtime with a 60-second maximum. Provider attempts are bounded to 22 and 15 seconds, and the browser timeout is 45 seconds. [Vercel project settings](https://vercel.com/docs/project-configuration/project-settings) · [Function limits](https://vercel.com/docs/functions/limitations)

On 6 December 2026, anonymous GETs for `/`, `/workspace` and `/api/health` returned HTTP 200. Health reported GroqCloud configured. One live travel-agency analysis returned HTTP 200 in 3.258 s, kept both disputes open with exact source evidence and preserved four unrelated confirmations. The owner's screenshots separately show the contradiction warnings in the interface. See the verification report for the distinction between hosted and localhost cases. [Test evidence](TESTING.md)

## Edge throttling

The owner configured this Vercel firewall rule before enabling AI credentials:

| Field | Production rule |
| --- | --- |
| Method | POST |
| Path expression | `^/api/(analyse\|clarify)/?$` |
| Algorithm | Fixed window |
| Window | 60 seconds |
| Limit | Three requests per IP |
| On excess | HTTP 429 |

The unescaped dashboard expression is `^/api/(analyse|clarify)/?$`. The owner manually observed **503, 503, 503, 429** before enabling AI credentials. Production AI analysis then succeeded. The condition leaves ordinary page and health GETs outside the throttle. For a future rebuild of the rule, use **Firewall → Configure → New Rule**, join the method and path conditions with **AND**, select the fixed window and IP key, then save, review and publish. Verify against a credential-free deployment before enabling provider traffic. [WAF rule reference](https://vercel.com/docs/vercel-firewall/vercel-waf/rule-configuration) · [Rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

The application also uses per-instance counters. The browser gives recovery instructions for an edge 429. The Round 3 checkout adds a single audit call after up to two extraction attempts. Its browser cap is 55 seconds and its combined upstream wait budget is 49 seconds. Multiple users behind a shared NAT IP share the edge allowance, fixed-window boundaries can permit short bursts, and traffic from different IPs can still exhaust GroqCloud's shared request or token quota. Check account-specific limits when diagnosing throttling. [Groq rate limits](https://console.groq.com/docs/rate-limits)

## Production configuration

Use **Vercel → Project Settings → Environment Variables**. Apply the following variables to **Production** and redeploy when they change. Store both sensitive values as secrets.

| Variable | Setting |
| --- | --- |
| `LLM_PROVIDER` | `groq` |
| `GROQ_API_KEY` | Server-side GroqCloud key with quota |
| `GROQ_MODEL` | `openai/gpt-oss-120b` |
| `BRIEFREADY_STATE_SECRET` | Dedicated value from `openssl rand -hex 32`, generated privately |

Keep actual values out of Git, client bundles, shell history and evidence. Without a valid production configuration, health reports `analysisConfigured: false` and the POST routes return a redacted 503 before calling the provider. Rotating the signing secret invalidates existing clarification tokens. [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)

## Verify future releases

1. Review the staged diff and confirm only intended files will be published. The private proposal directory, local environment files, generated assets and browser artifacts stay outside Git. The empty-value `.env.example` documents configuration.
2. Verify the Vercel deployment shows the intended GitHub commit and the public domain opens anonymously. Check the landing, workspace and health routes.
3. Use one synthetic request to check live analysis, source highlighting, and the budget and deadline conflict case. Record HTTP outcomes and distinguish hosted from local measurements.
4. When verifying the complete journey, edit a brief, check off a deliverable, add an answer and confirm that evidence, questions, risks, edits and checklist progress behave as expected. Check clipboard, Markdown, print/PDF and mobile operation separately.
5. For sustained abuse, inspect firewall traffic and provider quota. If necessary, disable live calls at the edge or revoke the public provider key.

## Git history privacy

Before publication, the owner authorised a privacy-only rewrite of the first local commit. It replaced private email metadata with the owner's GitHub noreply identity and made the historical setup path portable. Names, timestamps, commit message and application files were preserved. The restricted recovery backup is outside the public repository.
