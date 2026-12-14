import { describe, expect, it } from "vitest";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { highlightSegments, verifyEvidence } from "../lib/evidence";
import { MAX_REQUEST, extractionSchema, projectRequestSchema, type Source } from "../lib/models";
import { decision, demoRequest, extraction, launchExtraction, quote, websiteExtraction } from "./fixtures";

const source = (text: string): Source => ({ id: "request", kind: "request", text, questionId: null });
const build = (text: string, proposed: ReturnType<typeof extraction>) => deriveAnalysis(initialSnapshot(proposed, source(text)));

describe("source and input validation", () => {
  it.each(["", " \n\t ", "a".repeat(MAX_REQUEST + 1)])("rejects invalid request text", (request) => {
    expect(projectRequestSchema.safeParse({ request }).success).toBe(false);
  });

  it("preserves all whitespace in accepted requests", () => {
    const request = "\n\tBuild an app.\n ";
    expect(projectRequestSchema.parse({ request }).request).toBe(request);
  });

  it("rejects rows with missing fields and invalid statuses", () => {
    expect(extractionSchema.safeParse({ ...websiteExtraction, decisions: [{ key: "test", status: "certain" }] }).success).toBe(false);
  });

  it("proves repeated, overlapping, Unicode and multiline spans", () => {
    const text = "🎨 logo\nlogo and icon";
    const spans = [verifyEvidence(quote("logo", "request", 1), [source(text)]),
      verifyEvidence(quote("logo and", "request"), [source(text)]), verifyEvidence(quote("🎨 logo\n", "request"), [source(text)])];
    expect(spans.map((span) => [span?.start, span?.end])).toEqual([[8, 12], [8, 16], [0, 8]]);
    const segments = highlightSegments(text, spans.filter((span) => span !== null));
    expect(segments.filter(({ marked }) => marked).map(({ text }) => text)).toEqual(["🎨 logo\n", "logo and"]);
    expect(segments.map((span) => span.text).join("")).toBe(text);
    expect(verifyEvidence(quote("logo"), [source(text)])).toBeNull();
    expect(verifyEvidence(quote("logo", "wrong"), [source(text)])).toBeNull();
    expect(verifyEvidence(quote("logo", "request", 2), [source(text)])).toBeNull();
    expect(verifyEvidence(quote("\uD83C"), [source(text)])).toBeNull();
  });
});

describe("classification and brief", () => {
  it("identifies uncertainty in a modern website ASAP", () => {
    const result = build("Build a modern website ASAP.", extraction([
      decision("website", "scope", "Website", "website"),
      decision("design", "constraints", "Modern design", "modern", { status: "unclear" }),
      decision("timeline", "timeline", "Exact launch date", "ASAP"),
    ]));
    expect(result.requirements.filter(({ status }) => status !== "missing").map(({ status }) => status))
      .toEqual(["confirmed", "unclear", "unclear"]);
    expect(result.deliverables).toHaveLength(1);
    expect(result.risks[0].severity).toBe("high");
  });

  it("creates sourced deliverables and scores missing website decisions", () => {
    const result = build(demoRequest, websiteExtraction);
    expect(result.deliverables.map(({ description }) => description)).toEqual(["five-page website", "a contact form"]);
    expect(result.readiness).toMatchObject({ confirmed: 2, unclear: 1, missing: 7, percentage: 20 });
    expect(result.requirements.find(({ status }) => status === "missing")?.evidence).toEqual([]);
    expect(result.brief.markdown).toContain("## Acceptance criteria\n\nTo be confirmed.");
    expect(result.brief.markdown).toContain("- [ ] five-page website");
  });

  it("grounds ecommerce payments as confirmed with an unresolved method", () => {
    const result = build("Build an online store with online payments. We might use Razorpay.", extraction([
      decision("payments", "integrations", "Online payments", "online payments"),
      decision("payment-method", "integrations", "Payment provider", "We might use Razorpay", { status: "unclear" }),
    ]));
    expect(result.deliverables.map(({ description }) => description)).toEqual(["online payments"]);
    expect(result.risks[0].title).toContain("Payment provider");
  });

  it("retains explicit mobile requirements and exclusions", () => {
    const result = build("Build an Android app with offline logging. Do not add login.", extraction([
      decision("offline", "features", "Offline logging", "offline logging"),
      decision("login", "constraints", "No login", "Do not add login", { intent: "excluded" }),
    ]));
    expect(result.deliverables).toHaveLength(1);
    expect(result.brief.markdown).toContain("Do not add login");
    expect(result.readiness.percentage).toBeLessThan(100);
    expect(result.requirements).toContainEqual(expect.objectContaining({ category: "hosting", status: "missing" }));
  });

  it("supports logo deliverables and pastes the explicit budget and date", () => {
    const result = build("Design a logo. Budget is ₹20,000. Final files by 15 January 2027.", extraction([
      decision("logo", "deliverables", "Logo", "Design a logo"),
      decision("budget", "budget", "Budget", "Budget is ₹20,000"),
      decision("due", "timeline", "Final deadline", "Final files by 15 January 2027"),
    ]));
    expect(result.deliverables).toHaveLength(1);
    expect(result.questions.map(({ text }) => text).join(" ")).toMatch(/formats.*revision/i);
    expect(result.brief.markdown).toContain("₹20,000");
    expect(result.brief.markdown).toContain("15 January 2027");
    expect(result.requirements.some(({ category }) => category === "hosting")).toBe(false);
  });

  it("leaves an affordable budget unclear even when the model overstates confidence", () => {
    const result = build("Design a poster at an affordable price.", extraction([
      decision("budget", "budget", "Budget range", "an affordable price"),
    ]));
    expect(result.readiness.unclear).toBe(1);
    expect(result.brief.markdown).toContain("To be confirmed · Budget range");
  });

  it("keeps optional and hypothetical future items outside the checklist", () => {
    const result = build("Build a dashboard. Export is optional. We might add notifications in the future.", extraction([
      decision("dashboard", "deliverables", "Dashboard", "Build a dashboard"),
      decision("export", "features", "Export", "Export is optional", { intent: "optional" }),
      decision("notifications", "features", "Notifications", "We might add notifications in the future", { intent: "future" }),
    ]));
    expect(result.deliverables.map(({ description }) => description)).toEqual(["Build a dashboard"]);
    expect(result.requirements.find(({ key }) => key === "export")).toMatchObject({ status: "confirmed", intent: "optional" });
    expect(result.requirements.find(({ key }) => key === "notifications")).toMatchObject({ status: "confirmed", intent: "future" });
  });

  it("strips invented quotes and all evidence attached to missing decisions", () => {
    const result = build("Build a dashboard.", extraction([
      decision("maps", "features", "Maps", "with live maps"),
      decision("budget", "budget", "Budget", "dashboard", { status: "missing" }),
    ]));
    expect(result.requirements.find(({ key }) => key === "maps")).toBeUndefined();
    expect(result.requirements.filter(({ status }) => status === "missing").every(({ evidence }) => evidence.length === 0)).toBe(true);
    expect(result.deliverables.map(({ description }) => description)).toEqual(["Build a dashboard"]);
  });

  it("deduplicates decisions, checklist entries and repeated questions", () => {
    const result = build(demoRequest, extraction([
      websiteExtraction.decisions[0],
      { ...websiteExtraction.decisions[0], key: "alternate-page-count" },
      decision("launch", "timeline", "Launch", null, { question: "What is the deadline?" }),
      decision("delivery", "timeline", "Hand-off", null, { question: "What is the deadline?" }),
    ]));
    expect(result.readiness.confirmed).toBe(1);
    expect(result.deliverables).toHaveLength(1);
    expect(result.questions.filter(({ text }) => text === "What is the deadline?")).toHaveLength(1);
  });

  it("preserves distinct decision categories even when they cite the same clause", () => {
    const text = "Build the dashboard so managers can monitor inventory";
    const result = build(text, extraction([
      decision("dashboard", "deliverables", "Dashboard", text),
      decision("inventory-visibility", "objective", "Inventory visibility", text),
    ]));
    expect(result.requirements.filter(({ status }) => status === "confirmed").map(({ key }) => key))
      .toEqual(["dashboard", "inventory-visibility"]);
    expect(result.deliverables).toHaveLength(1);
  });

  it("keeps independent features when the model quotes one clause for both", () => {
    const quote = "record inspections offline and sync on Wi-Fi";
    const result = build(`Build an Android app. It must ${quote}.`, extraction([
      decision("offline-recording", "features", "Offline recording", quote),
      decision("wifi-sync", "features", "Wi-Fi sync", quote),
    ]));
    expect(result.requirements.filter(({ status }) => status === "confirmed").map(({ key }) => key))
      .toEqual(["offline-recording", "wifi-sync", "coverage-explicit-clause"]);
    expect(result.deliverables.map(({ description }) => description)).toEqual([quote, "Build an Android app"]);
  });

  it("keeps contradictory deadlines visible and unresolved", () => {
    const result = build("Deliver by Friday. Deliver by Wednesday.", extraction([
      decision("deadline", "timeline", "Delivery date", "Deliver by Friday"),
    ], { conflicts: [{ keys: ["deadline"], explanation: "The deadlines differ.", evidence: [quote("Deliver by Friday"), quote("Deliver by Wednesday")] }] }));
    expect(result.requirements[0].status).toBe("unclear");
    expect(result.risks[0].severity).toBe("high");
    expect(result.conflicts[0].evidence).toHaveLength(2);
    expect(result.brief.markdown).toContain("Deliver by Friday / Deliver by Wednesday");
  });

  it("retains verified conflict evidence when the provider originally classified a decision as missing", () => {
    const result = build("Deliver by Friday. Deliver by Wednesday.", extraction([
      decision("deadline", "timeline", "Final deadline", null),
    ], { conflicts: [{ keys: ["deadline"], explanation: "The dates disagree.",
      evidence: [quote("Deliver by Friday"), quote("Deliver by Wednesday")] }] }));
    expect(result.requirements.find(({ key }) => key === "deadline")).toMatchObject({
      status: "unclear", evidence: [expect.objectContaining({ quote: "Deliver by Friday" }), expect.objectContaining({ quote: "Deliver by Wednesday" })],
    });
    expect(result.questions[0].text).toContain("Which commitment applies");
  });

  it("does not turn an excluded item into scope under a new decision key", () => {
    const before = initialSnapshot(extraction([
      decision("site", "deliverables", "Website", "Build a website"),
      decision("no-export", "constraints", "No PDF export", "Do not include PDF export", { intent: "excluded" }),
    ]), source("Build a website. Do not include PDF export."));
    const question = deriveAnalysis(before).questions.find(({ text }) => text.includes("budget"))!;
    const answer: Source = { id: "answer-1", text: "Add PDF export.", kind: "clarification", questionId: question.id };
    const result = deriveAnalysis(applyClarification(before, extraction([
      decision("export-feature", "features", "PDF export", null, { status: "confirmed", intent: "required",
        evidence: [quote("Add PDF export", answer.id)] }),
    ]), answer, question));
    expect(result.clarifications[0].outcome).toBe("conflict");
    expect(result.conflicts[0].evidence.map(({ quote }) => quote)).toEqual(["Do not include PDF export", "Add PDF export"]);
    expect(result.deliverables.map(({ description }) => description)).toEqual(["Build a website"]);
  });

  it("flags quotes cut from larger numbers, while retaining exact highlight spans", () => {
    const result = build("Design a poster. Budget is ₹1,500.", extraction([
      decision("poster", "deliverables", "Poster", "Design a poster"),
      decision("budget", "budget", "Budget", "Budget is ₹1"),
    ]));
    const budget = result.requirements.find(({ key }) => key === "budget")!;
    expect(budget.status).toBe("unclear");
    expect(result.sources[0].text.slice(budget.evidence[0].start, budget.evidence[0].end)).toBe("Budget is ₹1");
    expect(result.brief.markdown).toContain("## Budget\n\nTo be confirmed.");
  });

  it("updates readiness from a sourced client answer while preserving the original", () => {
    const before = initialSnapshot(websiteExtraction, source(demoRequest));
    const question = deriveAnalysis(before).questions[0];
    const answer: Source = { id: "answer-1", text: "Please launch on 15 January 2027.", kind: "clarification", questionId: question.id };
    const after = deriveAnalysis(applyClarification(before, launchExtraction, answer, question));
    expect(after.readiness.percentage).toBeGreaterThan(deriveAnalysis(before).readiness.percentage);
    expect(after.questions.find(({ id }) => id === question.id)?.status).toBe("resolved");
    expect(after.sources[0].text).toBe(demoRequest);
    expect(after.requirements.find(({ key }) => key === "deadline-date")?.evidence[0].sourceId).toBe("answer-1");
  });

  it("can resolve an unclear decision without removing other decisions", () => {
    const before = initialSnapshot(websiteExtraction, source(demoRequest));
    const question = deriveAnalysis(before).questions.find(({ id }) => id === "question-visual-style")!;
    const answer: Source = { id: "answer-1", text: "Use the typography and layout in our existing brand guide.", kind: "clarification", questionId: question.id };
    const output = extraction([decision("visual-style", "constraints", "Design direction", null, {
      status: "confirmed", intent: "required", evidence: [quote("Use the typography and layout in our existing brand guide.", answer.id)],
    })]);
    const after = deriveAnalysis(applyClarification(before, output, answer, question));
    expect(after.questions.find(({ id }) => id === question.id)?.status).toBe("resolved");
    expect(after.deliverables).toHaveLength(2);
  });
});

describe("visual direction and feature decisions", () => {
  it("groups overall appearance references under Design and keeps their exact evidence", () => {
    const text = "Build a modern website with a contact form. The website should look premium and be easy to use.";
    const result = build(text, extraction([
      decision("site", "scope", "Website", "website", { evidence: [quote("website", "request", 0)] }),
      decision("appearance", "features", "Premium appearance", "look premium",
        { status: "unclear", question: "Which style references convey a premium look?" }),
    ]));
    const design = result.requirements.filter(({ category }) => category === "design");
    expect(design).toHaveLength(1);
    expect(design[0].evidence.map(({ quote }) => quote)).toEqual(["modern", "look premium"]);
    expect(result.questions.filter(({ requirementId }) => requirementId === design[0].id)).toHaveLength(1);
    expect(result.questions.some(({ text }) => /user tasks/i.test(text))).toBe(true);
  });

  it("keeps separate appearance decisions for distinct surfaces and premium access in features", () => {
    const result = build("Build a website with a modern homepage and a premium checkout. Premium access unlocks reports.", extraction([
      decision("home", "features", "Homepage style", "modern homepage", { status: "unclear", question: "Which visual references fit?" }),
      decision("checkout", "features", "Checkout appearance", "premium checkout", { status: "unclear", question: "Which visual references fit?" }),
      decision("reports", "features", "Premium access", "Premium access unlocks reports"),
    ]));
    expect(result.requirements.filter(({ category }) => category === "design")).toHaveLength(2);
    expect(result.questions.some(({ text }) => /checkout appearance/i.test(text))).toBe(true);
    expect(result.requirements.find(({ key }) => key === "reports")).toMatchObject({ category: "features", status: "confirmed" });
  });

  it("asks about distinct enquiry form decisions and gallery content ownership", () => {
    const result = build("The membership portal needs an enquiry form and a photo gallery.", extraction([
      decision("enquiry", "features", "Enquiry form", "an enquiry form"),
      decision("gallery", "features", "Photo gallery", "a photo gallery"),
    ]));
    expect(result.requirements.filter(({ key }) => /coverage-(?:enquiry-form|gallery-content)/.test(key))
      .map(({ key }) => key)).toEqual(["coverage-enquiry-form-fields", "coverage-enquiry-form-recipient", "coverage-gallery-content-ownership"]);
  });

  it("does not duplicate specified or already open decisions or ask about excluded galleries", () => {
    const text = "Add a contact form. The contact form must collect name and email. Do not add a gallery.";
    const result = build(text, extraction([
      decision("contact", "features", "Contact form", "Add a contact form"),
      decision("recipient", "features", "Contact form recipient", null, { question: "Who should receive contact form submissions?" }),
      decision("gallery", "features", "Gallery exclusion", "Do not add a gallery", { intent: "excluded" }),
    ]));
    expect(result.requirements.filter(({ key }) => /coverage-(?:enquiry-form|gallery-content)/.test(key))).toHaveLength(0);
    expect(result.questions.filter(({ text }) => /receive contact form/.test(text))).toHaveLength(1);
    const writing = build("Write an article about contact forms and image galleries.", extraction([
      decision("article", "deliverables", "Article", "Write an article about contact forms and image galleries"),
    ]));
    expect(writing.requirements.filter(({ key }) => /coverage-(?:enquiry-form|gallery-content)/.test(key))).toHaveLength(0);
  });
});
