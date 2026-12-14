# BriefReady frontend redesign

## Starting point

The repository started clean on `main`, tracking `origin/main`, at `0d31fafa9e1c4b39be58ee32e0b43c57e752c8e6`. The local baseline passed lint, TypeScript and the production build on Node.js 22.24.0. Vitest passed 258 tests with five opt-in skips. Playwright passed 34 tests with two opt-in skips using installed Chrome and desktop and Pixel 7 profiles.

In the baseline browser captures, the mobile recovery controls, full readiness card and wrapped tabs pushed requirements below the first viewport. The source panel was always present, including when nobody was reviewing a quotation. The landing preview used a dark surround that visually outweighed the path into the workspace.

## Information architecture and design system

The landing uses a compact message, a labelled fictional analysis preview, four workflow steps, and links to the workspace, GitHub and privacy information. The example action loads an editable request and requires an explicit submission to the live provider.

The project toolbar brings together the project context, evidence, request editing and Markdown download. The sidebar groups Workspace, Analysis and Project brief tools. Overview is the first sidebar item. Requirements remains the entry point after an analysis or recovery so the user can inspect the returned evidence immediately.

A light slate and white palette, indigo controls, state colours with text labels, visible focus and a system sans-serif run through the interface. CSS custom properties align shared colours, spacing, type, radii and control sizes. Document preview and print use serif typography, and the Markdown editor uses a system monospace.

## Feature changes

| View | Changes |
| --- | --- |
| Request intake | Fictional examples include business sites, an online store, inventory, mobile and conflicting commitments. The editor retains input on failure and keeps analysis status and cancellation visible. |
| Overview | Shows requirement clarity, client questions, conflicts, dependency planning status, checklist progress and version. The next step uses actual conflicts and open questions. |
| Requirements | Adds search, categories, classification counts and per-decision details. Active commitments and historical evidence keep their source-backed roles. |
| Evidence inspector | Opens the request or matching client answer at the selected exact span. It shows the selected quote and any recorded evidence role, supports source switching, and can return focus to the calling control or linked requirement. A resolved answer opens its source for review. |
| Scope risks | Orders current risks by impact and links to the affected requirement and open question when one exists. |
| Client questions | Sorts open items and priority, adds status filters and dependency impact, and retains the recorded answer trail. Non-resolving answers get a review-state notice. |
| Deliverables | Shows completion alongside scope decisions and exact evidence. Leading fragments get action-oriented display labels. Stored IDs and authoritative checklist membership remain the same. |
| Evidence audit | Shows verdict counts, verdict filters and visible review status. Not verified remains distinct. |
| Dependencies | Shows a focused prerequisite-to-dependent neighborhood, a decision/activity legend, node picker, reasons and an accessible list. Both modes use the same inspected graph. |
| Conflicts | Presents client evidence side by side, links unsupported choices to clarification where available and shows the difference for comparable budget proposals. The original explicit choice and confirmation still use signed state. |
| Version history | Places the latest snapshot first, shows event and comparison context, links exact historical quotations, and stacks paired values on phones. |
| Editable brief | Separates editing and document preview, retains manual draft and regeneration review, and keeps copy, Markdown, print/PDF, reset and history export. |

## Responsive and accessibility checks

The inspector occupies a third column on wide screens. It moves inline at intermediate and phone widths, leaving more space for the main view. The narrow workspace provides a grouped select and a horizontally scrollable tab strip. Keyboard arrows, Home and End navigate tabs. Evidence selection focuses the inspector, Escape restores the triggering control, and a linked quote can return to its requirement. The interface uses visible focus and honours reduced motion.

Desktop Chrome and Pixel 7 emulation exercised the key views and workflows. Playwright checked page overflow at 320, 375, 390, 768, 1024, 1280, 1440 and 1680 CSS pixels, with long request text and a long requirement title. Visual inspection included both layouts, both dependency modes, evidence, conflict outcomes, version comparisons, the editor and the preview. Chrome printed the two-page travel fixture. Both pages were rendered and read back to check text, heading placement and exclusion of workspace controls.

## Verification

See [TESTING.md](TESTING.md) for results, provider checks, timings, the regression map and release commands. The deterministic regression tests exercise the original evidence, clarification, dependency, history, recovery and export contracts. The visual captures use fictional quotes and actual fixture pipeline output.

## Remaining limits

The graph shows a selected neighborhood and list. It has no global canvas or pan and zoom. The document preview supports the generated brief’s headings, paragraphs and bullets, and the Markdown export retains the complete editable input. Browser checks used local Chrome and device emulation. Physical devices, other browser engines and screen readers have yet to be checked. The local provider runs use a small fictional sample. They do not establish accuracy across arbitrary projects.

## Master Prompt 9.1 corrections

The travel request exposed a mismatch between scope intent and certainty. The older fallback recognized a narrow subset of deferred wording, so an explicitly later feature could remain Unclear after a Supported audit. Exact clause and context now establish future or optional intent. Current readiness, questions, risks and gaps use current scope, while an actual contradiction remains open. A later explicit instruction can promote the same feature and retain its original source as history.

The checklist previously admitted deliverable categories only. It now lists required acceptance checks separately, including an explicitly stated mobile responsiveness requirement. Optional and future scope, exclusions, and open decisions have their own sections. Checklist IDs still come from the same decision keys and progress reconciles against the same underlying description. Opting into recovery writes the first checkpoint immediately so a refresh following the click can recover it.

History now explains why comparison is unavailable for the first snapshot. When the second arrives, the selectors use distinct chronological versions. Requirement rows disclose details only when there is evidence or an explanation. Requirement titles and checklist and draft labels share source-preserving wording rules, and the semantic audit sees the display wording. The dependency view retains the BR-028 status guidance and shows the actual chain behind an indirect blocker. [Verification and reproduction](TESTING.md)
