# Round 2 feature completion

## Implemented

| Requirement | Delivered behaviour |
| --- | --- |
| Anonymous workspace | Landing page, example preview, sample inputs and direct workspace entry |
| Real AI integration | Server-side GroqCloud and OpenAI adapters, strict structured output, Zod validation, bounded retry and readable errors |
| Fact grounding | Confirmed, unclear and missing classifications, exact source offsets, provenance and review flags |
| Risk and readiness | Category-weighted, deterministic scoring and prioritised, linked scope risks |
| Questions and clarifications | Individual or all-question copy, optional client answers, resolution status, preserved answer history, contradiction review and regenerated outputs |
| Deliverables and brief | Confirmed-only checklist, completion state, editable brief, protected manual edits, copy, Markdown and print-to-PDF |
| Deployment and documentation | GitHub CI workflow, Vercel-compatible routes, environment template, release instructions and QA documentation |

## Partial or awaiting external setup

- Live provider configuration and smoke testing require a valid API key with quota and compatible model access.
- Public Vercel hosting, GitHub publication and judge URL verification require an authorised account and deployment.
- Semantic evidence checking is conservative. The validator establishes exact location; extraction relevance and contradiction discovery still rely partly on the model and human review.
- Conflict review shows both source wordings and removes disputed commitments from the confirmed checklist. The app does not include an in-app adjudication history with version diffs.
- The workspace holds drafts in page memory. Browser persistence is optional in the specification and was omitted.

## Changes from Round 1

No Round 1 proposal was supplied. A comparative assessment needs that proposal. This implementation follows the provided Round 2 specification.

## Proposed Round 3 work

1. Add a separate semantic evidence audit with sentence-level support verdicts and an evaluation set of subtle entailment failures.
2. Extend scope-risk rules to track dependencies across decisions and show why one unresolved decision blocks another.
3. Add explicit conflict adjudication and versioned brief snapshots with a side-by-side change view.
