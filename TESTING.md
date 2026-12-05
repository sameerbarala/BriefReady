# Verification report

## Observed results

| Check | Result | Coverage |
| --- | --- | --- |
| Dependency installation | Passed | npm installed the lockfile-backed project dependencies |
| Lint | Passed, 0 warnings | ESLint with `--max-warnings=0` |
| Type checking | Passed | `tsc --noEmit` in strict mode |
| Vitest unit tests | 18 passed | Validation, exact spans, deduplication, score, risks, brief and domain updates |
| Vitest integration tests | 19 passed | HTTP handlers and OpenAI transport contract with controlled fixtures |
| Playwright | 8 passed | Four workflows each in Chrome desktop and a mobile viewport |
| Production build | Passed | Turbopack compiled both pages, the favicon and all three API routes |
| Production route smoke | Passed | Landing and workspace returned 200, health returned 200, missing provider returned 503 and invalid clarification returned 400 |
| npm advisory audit | 0 reported vulnerabilities | npm registry advisory snapshot at time of review |
| Client bundle review | Passed | No OpenAI endpoint, key variable or signing-secret variable found in generated browser assets |

Browser checks ran against the local production Next.js build and invoked the actual analysis handlers with a fixture provider. They exercised landing navigation, sample entry, validation, classification, highlighting, risks, checklist state, clipboard permissions, Markdown download, print view, manual edits, clarification and error recovery. The landing and intake screenshots were inspected at 1440px desktop and 390px mobile widths. No horizontal page overflow was observed at either width. Browser emulation covered layout, with a physical-device check left to the release checklist.

The deterministic scenario set includes ambiguous and detailed websites, commerce and payments, mobile and graphic design work, exact and loose budgets and deadlines, contradictory dates, exclusions, optional and future scope, embedded instructions, invalid and unrelated inputs, resolving and contradictory answers, invented quotations, provider failures and manual edits. Fixture success measures domain and application behaviour, while the live model’s extraction quality remains unmeasured.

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

## Release checks that require credentials

- Configure a real OpenAI key and confirm health reports `analysisConfigured: true`.
- Analyse a new, non-confidential request. Verify exact quotes, an unresolved decision, excluded scope and an appropriate client question.
- Edit the draft and submit a client answer. Check that readiness and evidence update, the original source stays visible and the manual edit remains.
- Submit a contradictory answer in a separate session. Verify both quotations remain visible for review.
- Copy the brief, questions and checklist, download Markdown, and save a PDF from print preview.
- Use the public Vercel production URL in a private window and on a physical phone. Verify the entire flow works without signing in.

A credential-backed provider smoke test, physical-device test, GitHub publication and public Vercel verification were not executed. No provider credentials or deployment authorisation were available.
