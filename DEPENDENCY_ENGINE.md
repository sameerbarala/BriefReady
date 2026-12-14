# Requirement Dependency Engine

BriefReady maps open decisions to suggested implementation activities. The Dependencies view shows planning readiness, how activities depend on each other, and which client answers would affect the most work.

## Data and processing

`deriveAnalysis` uses the final, reconciled requirement classifications and semantic verdicts. It builds and validates a graph on the server after each successful analysis or clarification. The API returns the graph under `dependencies` and uses the same graph to generate a brief section. The client validates graph structure and requirement references, then uses the shared graph processor to render the result. Malformed dependency data gets a local error in the Dependencies view. Responses from older versions without the graph continue to load.

| Record | Fields and purpose |
| --- | --- |
| Decision | Stable graph ID derived from the requirement ID, label, requirement reference and prerequisite resolution. Evidence lives on the requirement, with the existing exact offsets, source IDs and semantic explanation. |
| Activity | Stable profile concept ID, label and purpose. Each activity is an implementation suggestion. |
| Edge | Prerequisite ID, dependent ID, origin and a human-readable reason. The arrow always points from prerequisite to dependent. |
| Derived report | Incoming edges, topological order, cycle members, activity statuses, direct and indirect blockers, and unique downstream impact counts. |

The schema reserves separate origins for explicit and inferred links. Current generation emits inferred links from the profiles. Client-stated scope and conditions remain explicit source evidence on decision nodes. General natural-language precedence extraction is outside the current profile coverage. No model creates edges or gains a new provider call.

## Generation and planning readiness

English-language profiles cover site structure, forms, galleries, storefront browsing, payments, shipping, offline sync, conditional stock alerts, brand handoff and editorial work. A profile needs exact current evidence for relevant required scope. Its rules attach recognized decision slots and connect related activities. Coverage placeholders for a slot yield to specific reviewed decisions for that slot. A bounded coverage rule preserves both decisions when a client explicitly leaves shipping zones and delivery charges open in the same clause. Required conditional scope retains the stated trigger. Optional, future and excluded decisions stay outside mandatory prerequisite resolution.

- **Ready** — known linked decision prerequisites are verified. Upstream work can still be required before execution.
- **Blocked** — a known prerequisite is missing, unclear or disputed. Additional review flags remain visible.
- **Needs review** — the known prerequisites include inconclusive, partial, unsupported or unavailable evidence. A rejected scope claim cannot create an activity on its own. A rejected claim about a slot already established by grounded scope can still require evidence review when the slot is independently identifiable.
- **Dependency conflict** — an activity lies in a cycle or depends on a cyclic component.

The existing readiness score and client-question priority formula are separate from this graph. Checklist completion never satisfies a graph prerequisite.

## Traversal and bounds

The processor builds incoming and outgoing adjacency lists. Kahn's algorithm produces a valid order for nodes that can be safely sequenced. Iterative reverse breadth-first walks compute ancestors and identify exact cycle members by self-reachability. Nodes downstream of a cycle stay outside the ordering and inherit conflict status. Cycle-independent components retain their normal status.

A blocker with a direct edge counts once as direct, even if a longer path also reaches that activity. Other reachable blockers count once as indirect. Per-decision impact sums those disjoint counts. The interface links impact results to existing open questions and shows the dependency reason.

Adjacency and ordering take O(V + E) time and space. Across all targets, iterative reachability takes O(V(V + E)) time and O(V² + E) working space, including stored ancestor sets. Graphs are capped at 160 nodes and 640 edges. The schema rejects duplicates, dangling references, self-loops, unknown types and oversized collections. Origin values and text lengths are bounded. Invalid graphs do not interrupt the analysis workflow.

## Clarification, evidence and export

The HMAC token continues to sign sources, reviewed decisions, conflicts and answer history. Graphs are derived from that data and do not enter the token. Updated decisions retain their existing identity. Active answer evidence precedes superseded quotations, which remain accessible alongside the original sources. A contradiction can reopen a previously satisfied blocker. Dependency data does not alter checklist progress or the working manual draft.

The graph view shows the selected node and its immediate neighbours. The jump control reaches disconnected nodes and the list provides an accessible alternative. Selection exposes statuses, prerequisites, reasons, downstream activities and linked decisions or questions. On narrow screens the graph columns stack. A generated Markdown summary includes review flags and sequencing, and is available through existing preview, clipboard, download and print flows. A manually edited draft keeps its text and can compare against the updated generated draft.

## Evaluation

`tests/dependency-cases.ts` holds 14 fictional, manually labelled briefs, with two development cases and 12 held-out cases. Labels are decision key, activity concept and direct or indirect distance. They were written before running the harness. Cases cover websites, enquiry forms, gallery ownership, checkout, shipping, mobile sync, internal conditional alerts, design, editorial work, explicit exclusions, optional and future scope, and leaflets with no known dependencies.

| Split | Briefs | Expected | Correct | Missed / false negatives | Extra / false positives | Recall | Precision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 2 | 8 | 8 | 0 | 0 | 100% | 100% |
| Held out | 12 | 25 | 25 | 0 | 0 | 100% | 100% |

The held-out reviewed-input evaluation met the 90% recall target on these cases. It exercises actual graph construction and propagation from representative reviewed decisions. It does not measure end-to-end extraction recall or establish accuracy outside the selected English-language profiles. The team authored both implementation and evaluation. The cycle test identifies two cycle members, flags one downstream activity and leaves a disconnected activity Ready. The shared-field diamond counts three distinct activities across four paths. The multiple-prerequisite integration test preserves the destination blocker after the fields resolve, then reopens the fields blocker after a contradictory answer.

## Local verification

Run on Node.js 22. The default suites use fixtures. Browser checks use a local production build, desktop Chromium and Pixel 7 emulation. Two workers reproduced the browser run. The production smoke checks used a configured live provider on localhost and fictional input.

```sh
npm run lint
npm run typecheck
npm test
npm test -- tests/dependencies.test.ts --reporter=verbose
npm run build
npm run test:e2e -- --workers=2
git diff --check
```

See the [verification report](TESTING.md) for observed timings, exact counts and live-provider results. Hosted verification is outside this local phase.

## Limitations and version integration

Profile coverage and lexical matching are finite. Activities can group several requirements of the same capability into one implementation area. Rare wording or missed source decisions can leave relationships absent. The engine does not discover task dependencies outside the profiles or track completion. There is no additional external persistence or network traffic.

A future version history can snapshot the reviewed state and regenerate dependency status using the same stable requirement and activity IDs. Store a profile version with a historical snapshot if exact graph replay across revisions is required. Apply explicit conflict resolutions to reviewed requirements before regeneration.

## Performance observations

The targeted run took approximately 4.6 ms for two development fixtures and 8.5 ms for 12 held-out fixtures, including fixture materialization and graph processing. The bounded 160-node chain completed in the unit suite. Local production requests took 2.35–3.61 s for the reported successful checks and include extraction and audit provider latency. [Local verification results](TESTING.md)

## Clarification consistency

BR-017 reconciles verified decision aliases upstream of graph generation. Form fields and routing share the authoritative decision-facet matcher, so a stale cross-category alias cannot continue to block a verified prerequisite. Multiple distinct prerequisites retain their independent status. Exact source coverage also recovers a current gateway decision if the required online payment workflow has an explicitly undecided gateway and extraction labels the placeholder Future or Optional. BR-018 keeps gallery photo supply and post-launch maintenance separate. A known maintenance gap remains a client question while initial gallery population can be Ready with verified photo supply.

## Workspace graph and list

The focused graph distinguishes decision nodes and activity nodes with borders and a legend. Use the node picker, prerequisite and dependent columns, or the activity list to reach a node. On narrower screens the same neighborhood stacks vertically. The inspector continues to use validated nodes and edges for both modes. [Frontend redesign](FRONTEND_REDESIGN.md)

## Reading a dependency plan

Start with the readiness cards for what can be planned, then use the ranked client questions to see which answers affect the most activities. In the graph, **What comes first** and **What depends on this** frame the selected decision or activity. The activity list shows the actual decisions each item is waiting on. **Ready** describes decision readiness. Earlier activities may still need to finish.

A direct blocker has an edge to the selected activity. For an indirect blocker, the detail panel shows one shortest chain of actual links from the decision through earlier steps to the selected activity. It uses the validated graph and leaves the engine’s blocker and readiness calculations in place.

## Action-based planning

An eligible required decision with a grounded record, workflow or tracking action can produce inferred implementation and verification nodes when a specialized profile does not already link it. Action IDs derive from decision IDs. The implementation activity depends on the decision, and verification depends on implementation. Unverified decisions remain review prerequisites. Product-entry actions can depend on an open product-fields decision, and stock alerts use the existing threshold and recipient prerequisite slots.
