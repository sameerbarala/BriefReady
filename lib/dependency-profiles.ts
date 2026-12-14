import { isExplicitPermissionConstraint } from "./permission-coverage";
import { isProductRecordWork } from "./planning-coverage";
import { graphLimits, type DependencyEdge, type DependencyGraph, type DependencyNode } from "./dependency-graph";
import type { Requirement } from "./models";
import { decisionFacets } from "./reconciliation";

type Activity = { id: string; label: string; purpose: string; decisions?: readonly string[]; after?: readonly string[] };
type Profile = {
  scope: RegExp;
  categories: readonly Requirement["category"][];
  software?: boolean;
  excludedScope?: RegExp;
  slots: Readonly<Record<string, RegExp>>;
  activities: readonly Activity[];
};
const delivery = ["scope", "deliverables", "features"] as const;

// Profiles model implementation relationships. An exact current scope quote
// must activate a profile before any matching open decision can affect it.
const profiles: readonly Profile[] = [
  {
    scope: /\b(?:contact|booking|enquir(?:y|ies)|inquir(?:y|ies)|lead capture|quote request) forms?\b/i,
    software: true, categories: delivery,
    slots: {
      fields: /\b(?:(?:form|enquiry|inquiry|booking) fields?|fields? (?:for|should|must|to collect)|form collect)\b/i,
      destination: /\b(?:(?:form |submission )(?:recipients?|destination|routing)|where .{0,35}(?:submissions?|enquir(?:y|ies))|who .{0,30}receiv\w* .{0,20}submissions?)\b/i,
    },
    activities: [
      { id: "form-interface", label: "Build form interface", purpose: "Lay out the inputs and validation.", decisions: ["fields"] },
      { id: "form-submission", label: "Build form submission", purpose: "Process the chosen fields and send submissions to the designated destination.", decisions: ["fields", "destination"] },
      { id: "form-integration-test", label: "Test the enquiry workflow", purpose: "Exercise the form interface and submission together.", after: ["form-interface", "form-submission"] },
    ],
  },
  {
    scope: /\bgaller(?:y|ies)\b/i, software: true, categories: delivery,
    slots: { images: /\b(?:(?:gallery|destination) (?:content|photo(?:graph)?s?|images?)|gallery content ownership)\b/i },
    activities: [
      { id: "gallery-layout", label: "Build gallery layout", purpose: "Create the gallery structure and browsing interactions." },
      { id: "gallery-content", label: "Populate gallery", purpose: "Add the agreed images once content responsibility is clear.", decisions: ["images"], after: ["gallery-layout"] },
    ],
  },
  {
    scope: /\b(?:websites?|web sites?)\b/i, software: true, categories: ["scope", "deliverables"],
    slots: { pages: /\b(?:page names|page list|page structure|sitemap|which pages)\b/i },
    activities: [
      { id: "site-structure", label: "Plan website structure", purpose: "Organise the required pages into a site structure.", decisions: ["pages"] },
      { id: "site-navigation", label: "Build site navigation", purpose: "Connect the planned pages.", after: ["site-structure"] },
    ],
  },
  {
    scope: /\b(?:product catalog(?:ue)?|shopping cart|online (?:[a-z]+ ){0,2}store|e-commerce store)\b/i, categories: delivery,
    slots: {},
    activities: [{ id: "catalogue", label: "Build product browsing", purpose: "Provide a place to browse the products." }],
  },
  {
    scope: /\b(?:online payments?|pay online|accept card payments?)\b/i, categories: delivery,
    slots: { gateway: /\bpayment (?:gateway|processor|provider)\b/i },
    activities: [
      { id: "payment-integration", label: "Integrate online payments", purpose: "Connect checkout to the designated payment provider.", decisions: ["gateway"] },
      { id: "payment-test", label: "Test payment checkout", purpose: "Verify the integrated payment flow.", after: ["payment-integration"] },
    ],
  },
  {
    scope: /\b(?:online (?:[a-z]+ ){0,2}store|e-?commerce|shopping cart|ship(?:ping)? (?:orders|products)|delivery of orders)\b/i,
    software: true, categories: delivery, excludedScope: /\b(?:shipping|deliver(?:y|ies))\b/i,
    slots: { zones: /\b(?:shipping (?:zones?|regions?|areas?)|delivery regions?)\b/i, charges: /\b(?:shipping (?:fees?|charges?|rates?)|delivery (?:fees?|charges?|rates?))\b/i },
    activities: [
      { id: "shipping-rules", label: "Configure shipping rules", purpose: "Apply the chosen zones and delivery charges.", decisions: ["zones", "charges"] },
      { id: "shipping-test", label: "Test shipping totals", purpose: "Verify delivery eligibility and calculated charges.", after: ["shipping-rules"] },
    ],
  },
  {
    scope: /\b(?:sync\w* (?:entries|records|data)|offline sync)\b/i, categories: delivery,
    slots: { conflicts: /\b(?:sync conflicts?|conflicting (?:offline )?edits|sync conflict policy)\b/i },
    activities: [
      { id: "offline-sync", label: "Implement offline sync", purpose: "Synchronise saved entries under the agreed conflict policy.", decisions: ["conflicts"] },
      { id: "sync-test", label: "Test reconnect and sync", purpose: "Exercise the sync flow across a connection loss.", after: ["offline-sync"] },
    ],
  },
  {
    scope: /\b(?:stock|inventory|low[- ]stock)\b.{0,70}\b(?:notif\w*|alerts?)\b|\b(?:notif\w*|alerts?)\b.{0,70}\b(?:stock|inventory)\b/i,
    categories: [...delivery, "constraints"],
    slots: { trigger: /\b(?:stock falls below|stock threshold|low[- ]stock threshold)\b/i,
      recipients: /\b(?:alert|notification) recipients?\b/i,
      channel: /\b(?:alert|notification) (?:delivery )?channels?\b/i },
    activities: [
      { id: "stock-alert", label: "Implement stock alert", purpose: "Apply the stock condition and route alerts to the agreed recipients.", decisions: ["trigger", "recipients", "channel"] },
      { id: "stock-alert-test", label: "Test the alert threshold", purpose: "Verify behavior below and at the agreed boundary.", after: ["stock-alert"] },
    ],
  },
  {
    scope: /\b(?:design (?:a |the )?logo|brand (?:sheet|identity)|logo design)\b/i,
    categories: [...delivery, "design"],
    slots: { direction: /\b(?:visual direction|brand direction|brand style)\b/i, formats: /\b(?:file formats?|output formats?|\bSVG and PNG\b)\b/i },
    activities: [
      { id: "brand-concepts", label: "Develop brand concepts", purpose: "Explore concepts within the agreed brand direction.", decisions: ["direction"] },
      { id: "brand-handoff", label: "Prepare brand files", purpose: "Package the chosen design in the agreed formats.", decisions: ["formats"], after: ["brand-concepts"] },
    ],
  },
  {
    scope: /\b(?:newsletters?|newsletter issues?|write .{0,24}articles?|blog posts?)\b/i,
    categories: delivery,
    slots: { topics: /\b(?:(?:issue|article|newsletter) topics?|editorial topics?|content outline)\b/i },
    activities: [
      { id: "editorial-draft", label: "Draft editorial content", purpose: "Write the requested content around the agreed topics.", decisions: ["topics"] },
      { id: "editorial-review", label: "Review editorial draft", purpose: "Review the draft against the brief.", after: ["editorial-draft"] },
    ],
  },
];

const current = ({ intent }: Requirement) => intent === "required" || intent === "undecided";
const currentQuotes = (row: Requirement) => row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length);
const resolution = (row: Requirement, pendingVerification: ReadonlySet<string>) => {
  if (pendingVerification.has(row.id)) return "review";
  if (row.semanticAudit?.issue === "conflict" || row.reviewReason?.includes("contradiction")) return "unresolved";
  if (row.semanticAudit?.verdict === "partial" || row.semanticAudit?.verdict === "unsupported" ||
      row.semanticAudit?.issue === "invalid_evidence") return "review";
  if (row.status !== "confirmed") return "unresolved";
  return row.semanticAudit?.verdict === "supported" && !row.semanticAudit.needsReview && !row.needsReview && currentQuotes(row).length
    ? "satisfied" : "review";
};

const contentReference = /\b(?:write|illustrate|article about|guide to|brochure about|poster about|newsletter about|training on)\b/i;

export function buildDependencyGraph(requirements: readonly Requirement[], pendingVerification: ReadonlySet<string> = new Set()): DependencyGraph {
  const nodes = new Map<string, DependencyNode>();
  const edges = new Map<string, DependencyEdge>();
  const link = (from: string, to: string, reason: string) => {
    const key = JSON.stringify([from, to]);
    if (!edges.has(key)) edges.set(key, { from, to, origin: "inferred", reason });
  };
  for (const profile of profiles) {
    const scopeRows = requirements.filter((row) => profile.categories.includes(row.category) &&
      profile.scope.test(row.description) && currentQuotes(row).some(({ quote }) => profile.scope.test(quote) &&
        !(profile.software && contentReference.test(quote))));
    const anchors = scopeRows.filter((row) => row.intent === "required" &&
      (row.semanticAudit?.verdict !== "unsupported" || row.semanticAudit.issue === "conflict"));
    const excluded = requirements.some((row) => row.intent === "excluded" && row.status === "confirmed" &&
      currentQuotes(row).some(({ quote }) => (profile.excludedScope ?? profile.scope).test(quote)));
    if (!anchors.length || excluded) continue;

    const slots = new Map(Object.entries(profile.slots).map(([slot, pattern]) => {
      const matches = requirements.filter((row) => {
        const topics = decisionFacets(row);
        if ((slot === "trigger" && topics.includes("stock-threshold")) ||
            (slot === "recipients" && topics.includes("alert-recipients")) ||
            (slot === "channel" && topics.includes("alert-channel"))) return true;
        if (slot === "images" && topics.length === 1 && topics[0] === "gallery-maintenance") return false;
        if ((slot === "fields" && topics.includes("form-fields")) || (slot === "destination" && topics.includes("form-routing"))) return true;
        return current(row) && pattern.test(`${row.key.replaceAll("-", " ")} ${row.description}`) &&
          (row.status === "missing" || currentQuotes(row).some(({ quote }) => pattern.test(quote)) ||
            // A targeted clarification can use different wording and retains the original decision ID.
            currentQuotes(row).some(({ sourceId }) => sourceId !== "request"));
      });
      const specific = matches.filter(({ key, status }) => status !== "missing" || !key.startsWith("coverage-"));
      return [slot, specific.length ? specific : matches] as const;
    }));
    const slotIds = new Set([...slots.values()].flat().map(({ id }) => id));
    const roots = anchors.filter(({ id }) => !slotIds.has(id));
    // A conditional requirement may itself be the only evidence for an activity.
    const activeRoots = roots.length ? roots : anchors;
    const requiredSlots = [...slots.values()].flat();
    if (profile.activities[0].id === "shipping-rules" && !requiredSlots.length &&
        !activeRoots.some(({ description }) => /\bship(?:ping)?\b|delivery of orders/i.test(description))) continue;

    for (const activity of profile.activities) {
      const id = `activity:${activity.id}`;
      nodes.set(id, { id, type: "activity", label: activity.label, purpose: activity.purpose });
      for (const predecessor of activity.after ?? []) {
        link(`activity:${predecessor}`, id, "This activity follows the upstream implementation during execution.");
      }
      const decisions = new Map<string, { row: Requirement; reason: string }>();
      if (!activity.after?.length) for (const row of activeRoots) {
        decisions.set(row.id, { row, reason: "This suggested activity follows from the reviewed scope decision." });
      }
      for (const slot of activity.decisions ?? []) for (const row of slots.get(slot) ?? []) {
        decisions.set(row.id, { row, reason: activity.purpose });
      }
      for (const { row, reason } of decisions.values()) {
        const from = `decision:${row.id}`;
        nodes.set(from, { id: from, type: "decision", label: row.description, requirementId: row.id, resolution: resolution(row, pendingVerification) });
        link(from, id, reason);
      }
    }
  }
  // Ground reusable activities in individual actions that the specialized profiles
  // did not consume. Every suggested activity retains its decision prerequisite.
  for (const row of requirements) {
    const from = `decision:${row.id}`;
    if (nodes.size + 3 > graphLimits.nodes || edges.size + 2 > graphLimits.edges || nodes.has(from) || row.intent !== "required" ||
        row.semanticAudit?.verdict === "unsupported" || row.semanticAudit?.verdict === "partial" ||
        !delivery.some((category) => category === row.category) || !currentQuotes(row).length) continue;
    const action = /\b(?:add|create|update|edit|delete|remove|cancel|approve|publish|track|monitor|schedule|reschedule|book|assign|archive)\b/i.exec(row.description)?.[0];
    if (!action || !currentQuotes(row).some(({ quote }) => !contentReference.test(quote) &&
        new RegExp(`\\b${action}\\b`, "i").test(quote))) continue;
    const plan = `activity:implement-${row.id}`;
    const verify = `activity:verify-${row.id}`;
    nodes.set(from, { id: from, type: "decision", label: row.description, requirementId: row.id, resolution: resolution(row, pendingVerification) });
    nodes.set(plan, { id: plan, type: "activity", label: `Plan and implement: ${row.description}`.slice(0, 300),
      purpose: "Implement the reviewed action with its stated constraints." });
    nodes.set(verify, { id: verify, type: "activity", label: `Verify: ${row.description}`.slice(0, 300),
      purpose: "Verify the action and any restrictions in its source decision." });
    link(from, plan, "The suggested activity depends on the reviewed scope decision.");
    if (isProductRecordWork(row.description)) {
      for (const fields of requirements.filter((decision) => current(decision) &&
          decisionFacets(decision).includes("product-fields"))) {
        const prerequisite = `decision:${fields.id}`;
        if (prerequisite === from || (!nodes.has(prerequisite) && nodes.size >= graphLimits.nodes) ||
            edges.size + 1 >= graphLimits.edges) continue;
        nodes.set(prerequisite, { id: prerequisite, type: "decision", label: fields.description,
          requirementId: fields.id, resolution: resolution(fields, pendingVerification) });
        link(prerequisite, plan, "Product entry and editing depend on the agreed product fields.");
      }
    }
    link(plan, verify, "Verification follows implementation of the reviewed action.");
  }
  for (const row of requirements) {
    if (row.intent !== "required" || !isExplicitPermissionConstraint(row) ||
        row.semanticAudit?.verdict === "unsupported" || row.semanticAudit?.verdict === "partial" ||
        nodes.size + 2 > graphLimits.nodes || edges.size >= graphLimits.edges) continue;
    const from = `decision:${row.id}`;
    const verify = `activity:verify-${row.id}`;
    nodes.set(from, { id: from, type: "decision", label: row.description, requirementId: row.id, resolution: resolution(row, pendingVerification) });
    nodes.set(verify, { id: verify, type: "activity", label: `Verify permission: ${row.description}`.slice(0, 300),
      purpose: "Verify that the action is restricted to the specified role." });
    link(from, verify, "Permission verification depends on the reviewed role constraint.");
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
