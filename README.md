# BriefReady

**SoloByte · CodeAstra India 2026 · Round 3**

BriefReady helps freelancers and small teams turn a vague client message into an editable project brief. It surfaces open decisions about scope, deadlines, ownership and acceptance before they turn into development assumptions. Clients get focused questions they can answer in plain language.

- Paste a request without signing in and analyse it with GroqCloud. Review Confirmed, Unclear and Missing decisions alongside the original text.
- **Evidence verification.** Select a quote to highlight its exact place in the request or a recorded answer. The Evidence audit tab checks whether those words support the full decision and links back to the original text.
- **Scope-risk prioritisation.** Use the readiness score and ranked risks to see which open decisions could affect scope, schedule or sign-off. Copy prioritised questions and track confirmed deliverables.
- **Clarification with new evidence.** Review contradictory project budgets or delivery dates side by side. Record a client answer and keep the original evidence, manual edits and checklist state.
- Copy the editable brief or checklist, download Markdown or print to PDF.

[Open BriefReady](https://briefready-beta.vercel.app) · [View source on GitHub](https://github.com/sameerbarala/BriefReady) · [Production verification and rate limiting](DEPLOYMENT.md)

## Architecture

The React workspace sends same-origin requests to a Next.js API. The Node.js server calls GroqCloud using structured outputs, validates the response with Zod, checks quotes against the source and derives the risks, questions, checklist and draft. Signed state travels back to the browser for subsequent clarifications. The app uses strict TypeScript, Tailwind CSS and Lucide. There is no database or account requirement. [Architecture](ARCHITECTURE.md)

## Run locally

Use Node.js **22.x** and npm from the repository root.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Set a GroqCloud API key in `.env.local`, then open `http://localhost:3000/workspace`. Restart the dev server after changing the local environment. The landing example is illustrative. Workspace samples use the live provider.

| Variable | Purpose |
| --- | --- |
| `LLM_PROVIDER` | Defaults to `groq`. `openai` is an explicit alternative |
| `GROQ_API_KEY` | Required for live GroqCloud analysis |
| `GROQ_MODEL` | Defaults to `openai/gpt-oss-120b` |
| `BRIEFREADY_STATE_SECRET` | Required in production, including `npm run start`. Generate a dedicated value privately with `openssl rand -hex 32` |
| `OPENAI_API_KEY` and `OPENAI_MODEL` | Only for the explicitly selected OpenAI provider |

Use the included `.env.example`. Keep keys and the signing secret server-side. `GET /api/health` reports whether the provider and production signing are configured. Actual model access and available quota require a live request. [GroqCloud API keys](https://console.groq.com/keys) · [GroqCloud rate limits](https://console.groq.com/docs/rate-limits)

## Verify the release

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The production build uses Webpack. Playwright starts the compiled app and exercises desktop Chromium and Pixel 7 emulation. The Master Prompt 5.2 clarification patch passed ESLint, TypeScript, the production build and 204 automated tests (188 Vitest and 16 Playwright). Each default suite skipped two opt-in tests. The deployed 5.1 analysis and local 5.2 clarification were verified with distinct synthetic checks. [Verification](TESTING.md) · [Independent judge audit](JUDGE_AUDIT.md)

## Responsible AI and privacy

The configured provider may receive the request and clarification history during extraction and semantic verification. GroqCloud is the default and its data terms apply. Remove unnecessary confidential details before submitting. BriefReady does not log client text or save it to a database. Select **Save this project in this tab** to retain the working draft, source text, answers, version history and checklist after refresh. Data stays in browser session storage and usually clears when the tab closes. It is never synchronised. Clear saved projects before leaving a shared device.

Use the brief as a working draft. Exact quotes can still have the wrong interpretation, relevant decisions can be missed and readiness is a weighted heuristic. Conflict and coverage checks recognise common English wording and date and currency formats. A session accepts up to eight client answers. The public AI endpoints share a per-IP Vercel rate limit, and the provider free-tier quota is shared across the deployment.

The solo participant led product and engineering work with substantial OpenAI Codex assistance. [Development and AI disclosure](AI_DISCLOSURE.md) · [Round 1 comparison](ROUND2_PROGRESS.md)

## Round 3

1. **Semantic Evidence Auditor** is implemented in the Round 3 checkout. [Design, limitations and measured evaluation](SEMANTIC_AUDITOR.md)
2. **Requirement Dependency Engine** shows suggested activities, direct and indirect blockers, and the questions that affect the most work. [Dependency engine](DEPENDENCY_ENGINE.md)
3. **Versioned Brief History and Conflict Resolution** compares reviewed snapshots and records explicit choices against signed budget and milestone alternatives. [History and storage](VERSION_HISTORY.md)

[Submission and acceptance criteria](ROUND2_SUBMISSION.md)
