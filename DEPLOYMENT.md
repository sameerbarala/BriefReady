# BriefReady release runbook

The candidate is built as one Next.js project. GitHub publication, Vercel deployment, firewall enforcement, hosted behavior and production timings are pending.

## Git history privacy

Before publication, the owner authorised a privacy-only rewrite of the existing local development commit. The author and committer email fields now use the owner's GitHub-provided noreply address, and the original README setup instructions use the repository root. The author and committer names, original timestamps and time-zone offsets, commit message and application files were preserved. The commit ID changed because its content and identity metadata changed. A restricted backup remains outside the repository. It contains private data and is for local recovery.

## 1. Publish to GitHub

Create an empty public repository named **BriefReady** from a personal GitHub account that can be linked to a Vercel Hobby project. Leave README, ignore file and licence initialisation unchecked. Review the sanitised history and staged contents before publication. The repository's local Git email is configured to use the owner's GitHub-provided noreply address. Review the new commit identity before committing. [GitHub commit email settings](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address) · [Vercel Git limits](https://vercel.com/docs/limits)

From the existing BriefReady checkout, after the empty GitHub repository is authorised:

```sh
git status --short --branch
git remote -v
git diff --check
git check-ignore submission-private/ .env.local
git add -u
git add -- DEPLOYMENT.md JUDGE_AUDIT.md ROUND2_PROGRESS.md ROUND2_SUBMISSION.md vercel.json \
  lib/coverage.ts lib/decisions.ts lib/server/provider-config.ts \
  tests/api-boundaries.test.ts tests/client.test.ts tests/decision-audit.test.ts \
  tests/e2e/judge.spec.ts tests/groq.test.ts tests/judge-cases.ts tests/judge-eval.ts \
  tests/judge-fixture.test.ts tests/judge-live.test.ts tests/semantic-cases.ts \
  tests/semantic.live.test.ts tests/semantic.test.ts
git diff --cached --check
git diff --cached --name-status
```

Review every staged path and inspect the staged contents locally. Confirm the private directory, real environment files, generated assets, logs and browser artifacts are absent. The empty-value `.env.example` is expected. Run the publication commands only after those checks pass:

```sh
git commit -m "Prepare BriefReady Round 2 public release"
printf 'Paste the authorised empty GitHub repository clone URL: '
IFS= read -r BRIEFREADY_GITHUB_URL
git remote add origin "$BRIEFREADY_GITHUB_URL"
git push origin HEAD:refs/heads/main
```

The remote-add command is for the checkout as audited, which had no remotes. If an `origin` already exists at publication time, verify the URL and skip that command only if it already matches the approved repository. Open the repository anonymously and verify `main` shows the release and genuine development history. Keep permission to publish separate from choosing a software licence.

## 2. Import into Vercel Hobby with AI disabled

1. Select the personal **Hobby** scope. Open **Add New → Project**, connect GitHub and import **BriefReady**. Verify the production branch is `main`.
2. Select the **Next.js** framework and repository root (`.`). The install command is `npm ci`, the build command is `npm run build` and the output directory is the Next.js default. The repository pins Node.js **22.x** and the build script uses **Webpack**. Verify the same runtime in **Settings → Build and Deployment → Node.js Version** and the build log.
3. Keep **Fluid Compute** enabled. The two POST routes are Node.js functions with a 60-second maximum. Their provider attempts have 22- and 15-second budgets and the browser gives up after 45 seconds. The application starts without credentials so the site and health can be checked safely.
4. Deploy with no Groq key. In **Settings → Deployment Protection**, use **Standard Protection** if it leaves the stable production domain public and protects deployment-specific and preview URLs. In a signed-out window, verify the stable production URL under **Domains** opens without a prompt and that `/api/health` reports `analysisConfigured: false`.
5. Publish and validate the firewall rule below before adding any live credentials.

[Vercel Project Settings](https://vercel.com/docs/project-configuration/project-settings) · [Node.js runtimes](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) · [Function limits](https://vercel.com/docs/functions/limitations) · [Deployment Protection](https://vercel.com/docs/deployment-protection)

## 3. Configure one shared edge rule

In the Vercel project open **Firewall → Configure → + New Rule**. Use one condition group with both conditions joined by **AND**.

| Field | Setting |
| --- | --- |
| Name | BriefReady AI POST rate limit |
| If | **Method → Equals → POST** |
| And | **Request Path → Matches expression**. Copy the expression below |
| Then | **Rate Limit** |
| Algorithm | **Fixed Window** |
| Time Window | **60 seconds** |
| Request Limit | **3** |
| Counting key | **IP** only |
| Over-limit action | **Default (429)** |

Paste `^/api/(analyse|clarify)/?$` as the Request Path expression. Confirm the pricing dialog shows the rule fits the Hobby allowance. Select **Save Rule → Review Changes → Publish**. In the Firewall overview select the rule as the traffic grouping. Keep the rule applicable across deployment environments and hostnames so the project shares the same protection. Ordinary page and health GETs are outside the rule. [WAF configuration reference](https://vercel.com/docs/vercel-firewall/vercel-waf/rule-configuration) · [Rate-limit limits and pricing](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) · [Hobby plan](https://vercel.com/docs/plans/hobby)

With credentials still absent, from one address and in one window, send three valid synthetic JSON POSTs split between the routes, then a fourth to the other route. Use a fictional project in the analysis body and placeholder state, question ID and answer fields in the clarification body. The first three should reach the unconfigured application and return 503, and the fourth should return 429. Confirm the 429 in Firewall traffic, verify `/`, `/workspace` and `/api/health` remain accessible, and retry after a full window to confirm recovery. A wall-clock boundary can reset a fixed window partway through the check. No model calls are needed to validate the counter. The app shows a wait-and-retry message for an edge 429 and retains the provider's recovery message for application JSON responses.

Hobby documents one rate-limit rule per project and 1,000,000 included allowed requests. This threshold permits an initial analysis and two follow-ups per IP per window. One accepted POST can make up to two provider attempts, which is up to six attempts per IP in a steady window if every request retries. Fixed windows allow bursts across adjacent windows. Users behind a shared IP also share the allowance. Distributed requests can still exhaust the Groq organisation's quota. Groq publishes 30 requests/minute and 8,000 tokens/minute for this model on the Free Plan. Several long or concurrent requests can reach the token ceiling first. Confirm actual account limits. In-memory throttles operate within a single app instance. [Groq rate limits](https://console.groq.com/docs/rate-limits)

If the Hobby rule is unavailable or the dashboard requires paid usage, keep the public deployment unconfigured. Use a local demonstration for a zero-cost fallback while a compatible shared edge control is arranged. Treat live anonymous hosted judging as pending. If sustained abuse or unexpected usage occurs after rollout, disable live calls at the edge with a deny rule over the same methods and paths, or revoke the public deployment's Groq key as needed.

## 4. Add Production variables and redeploy

In **Settings → Environment Variables → Add New**, select **Production** for each variable. Select **Secret** for the two sensitive values. Leave Preview and Development out of the production credential scope.

| Name | Value |
| --- | --- |
| `LLM_PROVIDER` | `groq` |
| `GROQ_API_KEY` | A server-side GroqCloud key on the Free Plan |
| `GROQ_MODEL` | `openai/gpt-oss-120b` |
| `BRIEFREADY_STATE_SECRET` | Independently generated 64 hexadecimal characters. Generate privately with `openssl rand -hex 32` |

Keep the values out of commits, shell history, screenshots and submission material. New deployments pick up new settings. Redeploy the production commit from **Deployments**. If either credential is absent or the production signing secret is invalid, health reports `analysisConfigured: false` and valid AI POSTs fail safely with a redacted 503 before a provider call. Rotating the signing secret invalidates active clarification tokens. [Managing environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables) · [Config and Secret types](https://vercel.com/changelog/environment-variables-now-use-config-and-secret-types)

## 5. Verify the hosted judge workflow

- Open the stable production URL in a fresh anonymous browser. Verify the landing, workspace and health. Health should return `{"status":"ok","provider":"groq","analysisConfigured":true}`.
- Submit a new fictional brief containing confirmed features, a vague deadline, an exclusion and a relevant missing decision. Check exact evidence highlighting, the three classifications, risks, questions and the confirmed-only checklist.
- Check off an item, edit the brief and answer the deadline question with an exact date. Check source provenance, update of the related decision, removal of the resolved risk and open question, and survival of the manual edit and checked item.
- Copy and export the updated brief. Review print layout and mobile usability. Verify error handling with a controlled browser response or the credential-free deployment, and review served browser assets for configuration leakage. Use synthetic text only.
- Record the host, date, deployment commit, HTTP outcomes, observed analysis and clarification times and whether each workflow check passed. Compare hosted timings separately from localhost observations.
- Repeat anonymous access for the public GitHub page and stable Vercel domain. Add the two verified URLs to the README and submission. Submit by **8 December 2026, 10:00 AM IST**.
