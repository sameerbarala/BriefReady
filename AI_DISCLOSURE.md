# AI disclosure

OpenAI Codex generated and iterated on substantial parts of the application, including the software architecture, interface, Next.js handlers, AI extraction prompts, evidence/risk logic, tests and technical documentation. The participant supplied the hackathon requirements. Test results in this repository come from commands executed during development.

By default, the configured application calls the GroqCloud Chat Completions API with `openai/gpt-oss-120b` hosted by GroqCloud. The OpenAI API is a separate, explicitly selected option. It may send project requests, client answers and relevant context during both extraction and a separate semantic verification operation. It requests strict structured JSON, validates the result independently and verifies evidence against source text. The model does not have tools. Users can revise the resulting brief and should validate its contents against the client’s request.

Deterministic test fixtures are used by the automated suite. The landing-page example is labelled, and sample input in the live workspace uses the same provider-backed analysis path as user input.
