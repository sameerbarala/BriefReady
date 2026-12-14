# BriefReady

**SoloByte · CodeAstra India 2026 · Round 3**

BriefReady helps freelancers and small teams turn a vague client message into a reviewable project brief. It makes incomplete requirements, conflicting commitments and blocked work visible before a team agrees to scope, cost or delivery.

[Open BriefReady](https://briefready-beta.vercel.app) · [View source on GitHub](https://github.com/sameerbarala/BriefReady)

## How it works

1. Paste a fictional or redacted client request, or load the travel example, and choose **Analyse Request**.
2. In **Overview**, review readiness, risks and checklist progress. Filter **Requirements** by classification or category, inspect the **Evidence audit**, and select a quote to open the original wording.
3. In **Dependencies**, switch between the graph and list to see which decisions block work. Use **Questions** to record plain-language answers and **Conflicts** to resolve competing commitments. Answers stay available as separate sources.
4. Compare versions in **History**, use **Edit brief**, and update the deliverables checklist. Copy the brief, questions or checklist, download Markdown or JSON project history, or use the browser's print dialog to save the brief as PDF.
5. Enable **Save this project in this tab** for refresh recovery. Export before closing the tab or clearing saved work.

## The three Round 3 improvements

| Improvement | What it does |
| --- | --- |
| [Semantic Evidence Auditor](SEMANTIC_AUDITOR.md) | Assesses whether exact source wording supports a claim's full meaning. Supported, partially supported, unsupported and unverified findings remain inspectable. Failed verification preserves the extraction and can be retried separately. |
| [Requirement Dependency Engine](DEPENDENCY_ENGINE.md) | Uses a validated directed graph to show ready, blocked and review activities, including indirect blockers. Links questions to affected work and recomputes readiness as decisions resolve. |
| [Versioned Brief History and Conflict Resolution](VERSION_HISTORY.md) | Records reviewed snapshots, compares decisions, keeps earlier evidence accessible and supports signed choices for competing budgets and dates. Permission corrections retain the history of the earlier wording. |

## Architecture

One Next.js App Router application uses React, TypeScript, Tailwind CSS and Lucide. Node.js route handlers call the configured AI provider. Zod validates structured responses, and the server checks exact source spans and derives readiness, risks, questions, dependencies and confirmed deliverables from the reviewed state. Signed state supports follow-up requests without a database. [Architecture](ARCHITECTURE.md)

## Run locally

Use Node.js **22.x** and the committed lockfile.

```sh
npm ci
test -e .env.local || cp .env.example .env.local
npm run dev
```

Configure the desired provider in `.env.local`, restart the server and open `http://localhost:3000/workspace`. The release checkout is configured locally for Google Gemini. The application default when `LLM_PROVIDER` is omitted is GroqCloud, which the existing public deployment reported at the last health check.

| Variable | Setting |
| --- | --- |
| `LLM_PROVIDER` | Set `gemini` for the release configuration. The app also supports explicit `groq` and `openai`. |
| `GEMINI_API_KEY` | Server-only key from the operator's Gemini Developer API project. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite`. |
| `GEMINI_ELIGIBILITY_CONFIRMED` | Set `true` only after checking operator, audience, access and region requirements. Keep local Gemini evaluation bound to loopback. |
| `BRIEFREADY_STATE_SECRET` | Required in production, including `npm run start`. Preserve an existing 64-hex-character secret, distinct from provider keys. |
| `LLM_FALLBACK_ENABLED`, `LLM_FALLBACK_PROVIDER` | The current setting is `false`. Optional, separately approved fallback uses `groq` and requires `GROQ_API_KEY`. |

See the credential-free [.env.example](.env.example) for quota settings and other provider variables. Keep credentials server-side. `GET /api/health` reports configuration status without contacting the provider. [Vercel configuration and release procedure](DEPLOYMENT.md)

## Verify

```sh
npm test
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e -- --workers=2
git diff --check
```

Vitest covers domain logic and mocked provider failures. Playwright runs the production build in desktop Chromium and Pixel 7 emulation with fixture-backed API responses. Live provider tests are opt-in and require explicit authorization. See [testing results](TESTING.md) and the [AI reliability runbook](AI_RELIABILITY.md).

## Privacy and limits

The configured provider receives the project or answer text needed for extraction and verification. If fallback is enabled, an eligible failure can send the relevant stage input to GroqCloud. Use fictional or redacted, non-sensitive business material. Google's unpaid Gemini service can use submitted content and generated responses for product improvement and human review. Hosted Gemini requires controls for the eligible audience and regions. [Gemini terms](https://aistudio.google.com/docs/terms) · [Deployment](DEPLOYMENT.md)

BriefReady keeps project content in the browser and optional session storage. The server handles requests and returns signed state, which is readable by its holder. History exports include source text and answers. Only share exports with the intended recipients. Diagnostics omit request text, raw provider errors and credentials.

Readiness is a heuristic. AI can miss requirements or misinterpret real evidence, and rule-based checks cover common English wording. A session supports up to eight client answers. Provider availability and free-tier quotas are external, and rate limits can affect shared networks. The public link is the existing deployment, with candidate rollout and independently verified live Gemini acceptance pending.

The solo participant led product and engineering work with substantial OpenAI Codex assistance. [AI disclosure](AI_DISCLOSURE.md) · [Round 3 progress](ROUND3_PROGRESS.md)
