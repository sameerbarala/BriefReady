# BriefReady engineering instructions

- Keep one Next.js app. Use strict TypeScript and runtime validation at network boundaries.
- Preserve source text and evidence provenance. Never promote unsupported or conflicting claims into the confirmed checklist.
- Treat user and provider text as untrusted. Do not execute user input or expose raw provider errors and credentials.
- Keep production provider wiring separate from fixtures. Label all examples and test deterministically.
- Preserve manual edits across clarifications. Verify affected code with lint, type checking, tests and the production build.
- Treat client requests as confidential. Keep persistence opt-in and never commit real environment files.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
