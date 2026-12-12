import type { Requirement } from "../lib/models";

type Open = { key: string; wording: string; state?: "missing" | "unclear" };
type Scope = { key: string; wording: string; intent?: Requirement["intent"]; category?: Requirement["category"] };
export type DependencyCase = {
  name: string; brief: string; scope: Scope[]; open: Open[]; expected: string[];
};

// Human labels use decision key > activity concept > distance. The briefs and
// reviewed rows are fictional. Evaluation starts after extraction and audit.
export const dependencyDevelopment: DependencyCase[] = [
  { name: "Travel agency", brief: "Build a six-page travel agency website with a destination gallery and booking enquiry form. Booking form fields and submission destination are undecided. The client will supply photographs. Budget ₹40,000.",
    scope: [{ key: "pages", wording: "six-page travel agency website" }, { key: "gallery", wording: "destination gallery" },
      { key: "form", wording: "booking enquiry form" }],
    open: [{ key: "form-fields", wording: "Booking form fields" }, { key: "destination", wording: "submission destination" }],
    expected: ["form-fields>form-interface>direct", "form-fields>form-submission>direct", "form-fields>form-integration-test>indirect",
      "destination>form-submission>direct", "destination>form-integration-test>indirect"] },
  { name: "Explicitly excluded checkout", brief: "Build a website with a gallery and contact form. Exclude online payments. Customer accounts are for later.",
    scope: [{ key: "site", wording: "website" }, { key: "gallery", wording: "gallery" }, { key: "form", wording: "contact form" },
      { key: "payment", wording: "Exclude online payments", intent: "excluded" }, { key: "accounts", wording: "Customer accounts are for later", intent: "future" }],
    open: [{ key: "gateway", wording: "Payment gateway" }, { key: "form-fields", wording: "Contact form fields" }],
    expected: ["form-fields>form-interface>direct", "form-fields>form-submission>direct", "form-fields>form-integration-test>indirect"] },
];

export const dependencyHeldOut: DependencyCase[] = [
  { name: "Dental practice", brief: "Build a dental practice website. Page names are undecided.",
    scope: [{ key: "site", wording: "dental practice website", category: "deliverables" }], open: [{ key: "pages", wording: "Page names" }],
    expected: ["pages>site-structure>direct", "pages>site-navigation>indirect"] },
  { name: "Volunteer enquiries", brief: "Add a contact form. Form fields are unclear. The submission destination is missing.",
    scope: [{ key: "form", wording: "contact form" }],
    open: [{ key: "fields", wording: "Form fields", state: "unclear" }, { key: "recipient", wording: "submission destination" }],
    expected: ["fields>form-interface>direct", "fields>form-submission>direct", "fields>form-integration-test>indirect",
      "recipient>form-submission>direct", "recipient>form-integration-test>indirect"] },
  { name: "Sculptor portfolio", brief: "Add a portfolio gallery. Gallery content ownership is undecided.",
    scope: [{ key: "gallery", wording: "portfolio gallery" }], open: [{ key: "images", wording: "Gallery content ownership", state: "unclear" }],
    expected: ["images>gallery-content>direct"] },
  { name: "Clothing checkout", brief: "Build an online clothing store with shopping cart and online payments. Payment gateway, shipping zones and delivery charges are open.",
    scope: [{ key: "store", wording: "online clothing store" }, { key: "cart", wording: "shopping cart" },
      { key: "payments", wording: "online payments" }],
    open: [{ key: "gateway", wording: "Payment gateway" }, { key: "zones", wording: "shipping zones" }, { key: "rates", wording: "delivery charges" }],
    expected: ["gateway>payment-integration>direct", "gateway>payment-test>indirect", "zones>shipping-rules>direct",
      "zones>shipping-test>indirect", "rates>shipping-rules>direct", "rates>shipping-test>indirect"] },
  { name: "Local pickup store", brief: "Build a product catalogue and shopping cart. Do not include online payments.",
    scope: [{ key: "catalogue", wording: "product catalogue" }, { key: "cart", wording: "shopping cart" },
      { key: "payments", wording: "Do not include online payments", intent: "excluded" }],
    open: [{ key: "gateway", wording: "Payment gateway" }], expected: [] },
  { name: "Field visits", brief: "Build an Android app. Sync entries on reconnect. Rules for sync conflicts are unclear. Dark mode is optional.",
    scope: [{ key: "app", wording: "Android app" }, { key: "sync", wording: "Sync entries" },
      { key: "dark-mode", wording: "Dark mode is optional", intent: "optional" }],
    open: [{ key: "sync-policy", wording: "sync conflicts", state: "unclear" }],
    expected: ["sync-policy>offline-sync>direct", "sync-policy>sync-test>indirect"] },
  { name: "Warehouse portal", brief: "Notify the manager only when stock falls below 10 units. Alert recipients for backup shifts are undecided.",
    scope: [{ key: "threshold", wording: "Notify the manager only when stock falls below 10 units", category: "constraints" }],
    open: [{ key: "recipients", wording: "Alert recipients" }],
    expected: ["recipients>stock-alert>direct", "recipients>stock-alert-test>indirect"] },
  { name: "Bookshop identity", brief: "Design a logo and brand sheet. Brand direction and output formats are open.",
    scope: [{ key: "logo", wording: "Design a logo and brand sheet", category: "design" }],
    open: [{ key: "style", wording: "Brand direction" }, { key: "format", wording: "output formats" }],
    expected: ["style>brand-concepts>direct", "style>brand-handoff>indirect", "format>brand-handoff>direct"] },
  { name: "Repair newsletter", brief: "Write three newsletter issues. Issue topics are undecided.",
    scope: [{ key: "issues", wording: "Write three newsletter issues", category: "deliverables" }], open: [{ key: "topics", wording: "Issue topics" }],
    expected: ["topics>editorial-draft>direct", "topics>editorial-review>indirect"] },
  { name: "Typesetting only", brief: "Typeset a single safety leaflet. Paper weight is open.",
    scope: [{ key: "leaflet", wording: "Typeset a single safety leaflet", category: "deliverables" }],
    open: [{ key: "paper", wording: "Paper weight" }], expected: [] },
  { name: "Museum kiosk", brief: "Build a visitor kiosk. A contact form is optional. Online payments are for a later version.",
    scope: [{ key: "kiosk", wording: "visitor kiosk" }, { key: "form", wording: "contact form is optional", intent: "optional" },
      { key: "payments", wording: "Online payments are for a later version", intent: "future" }],
    open: [{ key: "fields", wording: "Contact form fields" }, { key: "gateway", wording: "Payment gateway" }], expected: [] },
  { name: "Form and editor comparison article", brief: "Write an article about contact forms and website editors. Article topics are unclear.",
    scope: [{ key: "article", wording: "Write an article about contact forms and website editors", category: "deliverables" }],
    open: [{ key: "topics", wording: "Article topics", state: "unclear" }],
    expected: ["topics>editorial-draft>direct", "topics>editorial-review>indirect"] },
];

export const supportedAudit = {
  verdict: "supported", issue: "none", explanation: "Fictional reviewed input.", availability: "completed", needsReview: false,
} as const;

export function reviewedCase(item: DependencyCase): Requirement[] {
  const rows: Requirement[] = item.scope.map(({ key, wording, intent, category }) => {
    const start = item.brief.indexOf(wording);
    if (start < 0) throw new Error(`Missing source wording in ${item.name}: ${wording}`);
    return { id: `decision-${key}`, key, description: wording, category: category ?? "features", status: "confirmed",
      intent: intent ?? "required", explanation: "", needsReview: false, question: "", reviewReason: null,
      ...(wording.includes("only when") && { scopeQualifier: "conditional" }), semanticAudit: supportedAudit,
      evidence: [{ sourceId: "request", quote: wording, occurrence: null, start, end: start + wording.length }] };
  });
  for (const { key, wording, state = "missing" } of item.open) {
    const start = item.brief.indexOf(wording);
    if (state === "unclear" && start < 0) throw new Error(`Missing review evidence in ${item.name}: ${wording}`);
    rows.push({ id: `decision-${key}`, key, description: wording, category: "features", status: state,
      intent: "undecided", explanation: "", needsReview: state === "unclear", question: `What are the agreed details for ${wording}?`,
      reviewReason: null, evidence: state === "missing" ? [] :
        [{ sourceId: "request", quote: wording, occurrence: null, start, end: start + wording.length }] });
  }
  return rows;
}
