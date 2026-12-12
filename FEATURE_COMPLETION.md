# Round 2 feature completion

## Implemented

| Requirement | Delivered behaviour |
| --- | --- |
| Anonymous workspace | Landing page, example preview, sample inputs and direct workspace entry |
| Real AI integration | Server-side GroqCloud and OpenAI adapters, strict structured output, Zod validation, bounded retry and readable errors |
| Fact grounding | Confirmed, unclear and missing classifications, exact source offsets, provenance and review flags |
| Risk and readiness | Category-weighted, deterministic scoring and prioritised, linked scope risks |
| Questions and clarifications | Individual or all-question copy, optional client answers, resolution status, preserved answer history, source-based reconciliation of contradictory totals and delivery dates, and regenerated outputs |
| Deliverables and brief | Confirmed-only checklist, completion state, editable brief, protected manual edits, copy, Markdown and print-to-PDF |
| Deployment and documentation | Public GitHub repository, public Vercel deployment, server-only credentials, signed clarification tokens, per-IP edge rate limiting and QA documentation |

## Remaining scope

- Semantic evidence checking is conservative. The validator establishes exact location; extraction relevance and contradiction discovery still rely partly on the model and human review.
- Conflict review shows both source wordings and removes disputed commitments from the confirmed checklist. Supported budget and milestone conflicts can be adjudicated in the workspace and compared in History. Other conflicts retain the client clarification workflow.
- Opt-in browser session storage preserves working state and history across refresh.

## Changes from Round 1

The original proposal was reviewed privately. The comparison covers the original workflow, provider choice, added safeguards and deployment. [Round 1 comparison](ROUND2_PROGRESS.md)

## Round 3 work

1. The Round 3 checkout includes a separate semantic evidence audit with claim-level verdicts, source navigation and a labelled provider evaluation. [Audit evidence and limitations](SEMANTIC_AUDITOR.md)
2. The Dependencies view shows inferred activities, verified decision prerequisites, transitive blockers and client-question impact. Clarifications regenerate the graph and the export summary. [Engine and evaluation](DEPENDENCY_ENGINE.md)
3. The History view compares reviewed snapshots. The Conflicts view records explicit choices for supported commitments. [Version history](VERSION_HISTORY.md)

[Production website](https://briefready-beta.vercel.app) · [Public source repository](https://github.com/sameerbarala/BriefReady) · [Deployment evidence](DEPLOYMENT.md)
