# Architecture

## Request lifecycle

The anonymous React workspace calls same-origin Next.js routes. `POST /api/analyse` accepts `{ request }`; `POST /api/clarify` accepts `{ state, questionId, answer }`. Both respond with a validated-compatible analysis object or `{ error: { code, message, retryable } }`. `GET /api/health` reports server and provider configuration presence. Responses are marked `no-store`.

The routes cap streamed UTF-8 bodies before parsing, validate inputs with Zod and preserve text exactly as submitted. The request cap is 12,000 UTF-16 code units and each answer is capped at 2,000. The configured provider receives source text in JSON inside the user message. The system message establishes a separate instruction boundary. The adapter has no tools and sends requests only to its configured OpenAI API endpoint.

The provider uses strict Chat Completions Structured Outputs with a Zod-derived JSON Schema. Zod independently validates the returned JSON after receipt. The server makes at most two attempts, with 22- and 15-second provider budgets. Transient errors and malformed output are eligible for retry. Provider rate limits, refusals and configuration failures are returned directly in redacted form. The UI has a 45-second request cap and can cancel its active request.

## Evidence and derived analysis

Every confirmed or unclear row starts as an extraction candidate. The server finds its exact quote in a known source and calculates UTF-16 offsets that align with JavaScript string slicing. Repeated phrases require a specific zero-based occurrence. The browser merges overlapping intervals to render the same original source text with marks. Missing rows carry no evidence. Invalid evidence and uncertain intent demote rows to review. Confirmed text in the brief and checklist comes from exact quotes, with exclusions, hypothetical and optional items withheld from the checklist.

Decision keys identify questions, risks and deliverables across updates. The server groups repeated keys and deduplicates matching normalised labels or identical source-span references. Each unresolved decision contributes a risk based on its category, with an impact explanation and suggested next action. Human-review conflicts rank high. Questions are normalised and deduplicated, ordered by priority and linked to decisions.

Readiness is a heuristic: round `100 × confirmed decision weight / total decision weight`, using weights 3, 2 and 1 for high-, medium- and low-impact categories. Unclear and missing decisions contribute to the denominator without contributing to the numerator. The UI shows counts, the formula, top open decisions and suggested actions.

## Clarification and editing

A signed state token includes the snapshot, original source, answer history and expiry. It is authenticated using HMAC-SHA-256 and has a 12-hour sliding lifetime. It is returned to the current tab for the next clarification call. It is encoded and signed for integrity, so transport relies on HTTPS for confidentiality. The backend does not store sessions.

The server checks the token, confirms the question is open, assigns a new source ID and asks for an evidence-backed patch. The original request remains unchanged. Existing decisions keep their IDs, and updated decisions must cite the new answer. Model-reported conflicts with valid quotes and unexpected changes to an existing confirmed key surface for review. Both source wordings are retained and disputed commitments leave the confirmed checklist. The browser keeps its editable Markdown and check state independently of the generated draft and prompts before replacement.

## Privacy and release safeguards

The application relies on React text rendering for user- and model-supplied content. Markdown download is plain text, and print renders the current editable text. Credentials are read in server routes. The OpenAI request has `store: false`; provider-level retention terms still apply. The service has local per-IP and per-process throttles, a bounded rate-limit map, cross-site browser request rejection and a content-type check. Non-Vercel deployments use a shared anonymous IP bucket. Enforcement on Vercel is instance-local, so firewall and provider-level budget controls are appropriate for public deployments.

The main runtime modules live in `app/`, `components/` and `lib/`. The `tests/` tree includes deterministic fixtures. Production routes have no fixture-provider switch.
