# AI disclosure

OpenAI Codex generated and iterated on substantial parts of the application, including the software architecture, interface, Next.js handlers, AI extraction prompts, evidence/risk logic, tests and technical documentation. The participant supplied the hackathon requirements. Test results in this repository come from commands executed during development.

The deployed application, once configured, calls the OpenAI Chat Completions API with a project-selected compatible model. It sends users’ project requests, client answers and the analysis context necessary to process clarifications. It requests structured JSON and validates the result independently. The model does not have tools. Users can revise the resulting brief and should validate its contents against the client’s request.

Deterministic test fixtures are used by the automated suite. The landing-page example is labelled, and sample input in the live workspace uses the same provider-backed analysis path as user input.
