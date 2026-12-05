# BriefReady

**SoloByte · Sameer Barala · CodeAstra India 2026 · Round 2 — The Build**

Freelancers and small teams often begin work with an email or message that leaves project scope, timing, responsibilities or acceptance criteria open. BriefReady turns that request into an editable draft and shows which decisions need a follow-up.

- Use the workspace without an account. Paste a client request or try a labelled sample.
- Review confirmed, unclear and missing decisions. Select an evidence quote to see its exact location in the original request or a recorded client answer.
- Review scope risks and the readiness calculation, copy prioritised questions as a client message, and track confirmed deliverables.
- Record client answers, review potentially conflicting commitments and compare the updated draft with manual edits.
- Copy the brief or checklist, download Markdown, or use the browser’s print dialog to save a PDF.

Exact quote and character-offset verification run on the server. Confirmed output uses literal client wording. The application is a single Next.js App Router project with React, strict TypeScript, Tailwind CSS, Lucide and Zod. OpenAI is the first structured-output adapter behind a provider interface. Vitest and Playwright cover the domain, HTTP handlers and browser workflows.

## Run locally

Use Node.js 22 or newer and npm. Run these commands from the repository root.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Set an OpenAI API key and a compatible model in `.env.local`, then open `http://localhost:3000`. The workspace uses real analysis for live input and samples. The landing page includes a static example, and missing provider configuration produces a visible service error.

| Variable | Required | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | Yes | Server API key for a project with usable quota |
| `OPENAI_MODEL` | Yes | Model available to that API project with strict Chat Completions Structured Outputs support. The example uses `gpt-4o-mini` |
| `LLM_PROVIDER` | Optional | Defaults to `openai` |
| `BRIEFREADY_STATE_SECRET` | Optional | Random secret for signing clarification state. Defaults to the provider key if omitted. Set a dedicated value on production with `openssl rand -hex 32` |

Use server-only environment variables and keep real values out of version control. `GET /api/health` reports whether provider configuration is present. An actual analysis is required to check key validity, quota and model access.

## Development and verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run start
```

The Playwright suite starts the production build. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to an existing compatible Chrome executable if needed. [Test details and results](TESTING.md)

## Deploy on Vercel

1. Create an empty GitHub repository, then push the local Git repository. With GitHub CLI installed and authenticated, run `gh repo create briefready --private --source=. --remote=origin --push`. Use `--public` instead of `--private` only if you intend to publish the source.
2. In the Vercel dashboard choose **Add New → Project**. Import the GitHub repository, use its root directory and select the Next.js framework preset. Use the default build and install commands.
3. Under **Environment Variables**, add `LLM_PROVIDER=openai`, the real `OPENAI_API_KEY`, your selected `OPENAI_MODEL`, and a dedicated `BRIEFREADY_STATE_SECRET` for Production. Scope credentials to Preview only if you intend to enable live preview analysis.
4. Select **Deploy** and open the production domain in a private browser window. Confirm it opens without Vercel or GitHub sign-in. Review **Settings → Deployment Protection** if the production domain requires authentication.
5. Open `/api/health` and confirm `analysisConfigured` is true. Open `/workspace`, run a fresh non-confidential request, verify evidence, submit a client answer and export the edited brief. Recheck on a phone before sharing the production URL.
6. For public judge traffic, configure Vercel Firewall rate limits for `POST /api/analyse` and `POST /api/clarify` where available and use project-scoped provider spend controls. The included limiter is per process and resets as instances restart.

[Vercel environment variables](https://vercel.com/docs/environment-variables) · [Deployment Protection](https://vercel.com/docs/deployment-protection) · [Vercel Firewall](https://vercel.com/docs/vercel-firewall)

## Privacy, responsible AI and limitations

Live requests and clarifications are sent to the configured external AI provider. BriefReady suppresses raw provider errors and does not write client text to application logs or a database. Drafts remain in the browser tab’s memory until page reload or navigation. The provider’s data handling and retention terms apply. Remove unnecessary confidential content before submission.

Use the generated brief as a working draft. An exact match establishes quote location. Review whether the selected words support the intended meaning, whether all important decisions were extracted and whether each proposed risk applies. Contradiction detection uses model suggestions and a conservative same-decision safeguard. Paraphrases can trigger a review, and some conflicts can be missed. A session supports up to eight submitted client answers. Export important work before closing the tab.

[Architecture](ARCHITECTURE.md) · [Development progress](IMPLEMENTATION_PLAN.md) · [Feature audit](FEATURE_COMPLETION.md) · [AI disclosure](AI_DISCLOSURE.md)
