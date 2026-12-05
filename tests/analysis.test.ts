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
    expect(result.requirements.map(({ status }) => status)).toEqual(["confirmed", "unclear", "unclear"]);
    expect(result.deliverables).toHaveLength(1);
    expect(result.risks[0].severity).toBe("high");
  });

  it("creates sourced deliverables and scores a detailed five-page brief", () => {
    const result = build(demoRequest, websiteExtraction);
    expect(result.deliverables.map(({ description }) => description)).toEqual(["five-page website", "a contact form"]);
    expect(result.readiness).toMatchObject({ confirmed: 2, unclear: 1, missing: 1, percentage: 50 });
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
    expect(result.readiness.percentage).toBe(100);
  });

  it("supports logo deliverables and pastes the explicit budget and date", () => {
    const result = build("Design a logo. Budget is ₹20,000. Final files by 15 January 2027.", extraction([
      decision("logo", "deliverables", "Logo", "Design a logo"),
      decision("budget", "budget", "Budget", "Budget is ₹20,000"),
      decision("due", "timeline", "Final deadline", "Final files by 15 January 2027"),
    ]));
    expect(result.deliverables).toHaveLength(1);
    expect(result.questions).toHaveLength(0);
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
    expect(result.readiness.unclear).toBe(2);
  });

  it("strips invented quotes and all evidence attached to missing decisions", () => {
    const result = build("Build a dashboard.", extraction([
      decision("maps", "features", "Maps", "with live maps"),
      decision("budget", "budget", "Budget", "dashboard", { status: "missing" }),
    ]));
    expect(result.requirements.every(({ evidence }) => evidence.length === 0)).toBe(true);
    expect(result.requirements[0].status).toBe("unclear");
    expect(result.deliverables).toEqual([]);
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
    expect(result.questions).toHaveLength(1);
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
