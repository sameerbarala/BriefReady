# AI disclosure

OpenAI Codex generated and iterated on substantial parts of the application, including the software architecture, interface, Next.js handlers, AI extraction prompts, evidence/risk logic, tests and technical documentation. The participant supplied the hackathon requirements. Test results in this repository come from commands executed during development.

The local release candidate selects Google Gemini Developer API with `gemini-3.5-flash-lite`. The application default and the existing public deployment use GroqCloud. OpenAI remains a separately configured alternative. Gemini can send a failed stage to GroqCloud when cross-provider fallback is separately enabled and the failure is eligible. Each attempted provider receives relevant project or answer text. Google may use free-tier inputs and outputs to improve its products, and human reviewers may process them. Submit only non-sensitive business information. [Gemini terms](https://ai.google.dev/gemini-api/terms) · [Operator eligibility checks](DEPLOYMENT.md)

BriefReady validates structured output with Zod, checks exact evidence, and derives the editable brief and planning state from reviewed decisions. The models have no tools. Review the resulting draft against the source. The final Gemini workflow was verified with deterministic fixtures in this release review. Independent live-provider acceptance remains pending.

Deterministic test fixtures are used by the automated suite. The landing-page example is labelled, and sample input in the live workspace uses the same provider-backed analysis path as user input.
