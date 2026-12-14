import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { supportedText } from "../lib/analysis";
import { isExplicitPermissionConstraint } from "../lib/permission-coverage";
import { planningTopics } from "../lib/planning-coverage";
import { analysisSchema } from "../lib/models";
import { createApi } from "../lib/server/api";
import { configuredProvider } from "../lib/server/provider";
import { coverageCases } from "./coverage-cases";
import { inventoryRequest } from "./inventory-coverage-fixture";

const selection = process.env.BRIEFREADY_COVERAGE_LIVE;
it.runIf(Boolean(selection))("measures live extraction and final classifications for fictional requests", async () => {
  if (selection === "inventory-102") {
    await verifyInventory();
    return;
  }
  const scenario = coverageCases.find(({ id }) => id === selection);
  if (!scenario) throw new Error("Choose a labelled coverage scenario.");
  let calls = 0;
  const upstreamStatuses: number[] = [];
  const live = configuredProvider({ ...process.env, LLM_PROVIDER: "groq" }, async (...args) => {
    calls++;
    const response = await fetch(...args);
    upstreamStatuses.push(response.status);
    return response;
  });
  let extracted: { status: string; intent: string; quote: string }[] = [];
  const api = createApi({
    secret: () => "synthetic-coverage-smoke", guard: () => {}, provider: () => ({
      ...live,
      extract: async (...args) => {
        const output = await live.extract(...args);
        extracted = output.decisions.flatMap(({ status, intent, evidence }) => evidence.map(({ quote }) => ({ status, intent, quote })));
        return output;
      },
    }),
  });
  const start = performance.now();
  const response = await api.analyse(new Request("http://localhost/api/analyse", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: scenario.raw }),
  }));
  const payload: unknown = await response.json();
  const parsed = analysisSchema.safeParse(payload);
  const report = {
    id: scenario.id, http: response.status, calls, elapsedMs: Math.round(performance.now() - start),
    upstreamStatuses, extracted,
    ...(parsed.success ? {
      readiness: parsed.data.readiness, coverage: scenario.statements.map(([quote, expectedIntent]) => ({
        quote, expectedIntent,
        rows: parsed.data.requirements.filter(({ evidence }) => evidence.some((span) =>
          span.quote.toLowerCase().includes(quote.toLowerCase()))).map(({ status, intent, semanticAudit, scopeQualifier }) =>
          ({ status, intent, verdict: semanticAudit?.verdict, qualifier: scopeQualifier })),
      })),
      checklist: parsed.data.deliverables.map(({ description }) => description),
      questions: parsed.data.questions.map(({ text, status }) => ({ text, status })),
      brief: parsed.data.brief.markdown,
    } : { failure: payload }),
  };
  if (process.env.BRIEFREADY_COVERAGE_REPORT) writeFileSync(process.env.BRIEFREADY_COVERAGE_REPORT, JSON.stringify(report, null, 2));
  console.info(JSON.stringify(report, null, 2));
  expect(parsed.success).toBe(true);
  for (const { quote, expectedIntent, rows } of ("coverage" in report ? report.coverage : [])) {
    expect(rows, quote).toContainEqual(expect.objectContaining({
      status: "confirmed", intent: expectedIntent, verdict: "supported",
    }));
  }
}, 60_000);


async function verifyInventory() {
  if (!process.env.GROQ_API_KEY?.trim() || process.env.GROQ_FALLBACK_MODEL?.trim() ||
      (process.env.LLM_PROVIDER?.trim() || "groq") !== "groq" ||
      (process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b") !== "openai/gpt-oss-120b") {
    throw new Error("This live check needs Groq GPT-OSS 120B with the optional fallback disabled.");
  }
  const upstreamStatuses: number[] = [];
  let calls = 0;
  let quotaHit = false;
  const live = configuredProvider(process.env, async (...args) => {
    if (quotaHit || calls === 3) throw new Error("Live verification call budget exhausted.");
    calls++;
    const response = await fetch(...args);
    upstreamStatuses.push(response.status);
    quotaHit = response.status === 429;
    return response;
  });
  const api = createApi({ provider: () => live, secret: () => "synthetic-inventory-validation", guard() {} });
  const response = await api.analyse(new Request("http://localhost/api/analyse", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: inventoryRequest }),
  }));
  const body: unknown = await response.json();
  const parsed = analysisSchema.safeParse(body);
  const transport = { http: response.status, calls, upstreamStatuses, quotaHit };
  if (!parsed.success) {
    const code = body && typeof body === "object" && "error" in body &&
      body.error && typeof body.error === "object" && "code" in body.error ? body.error.code : undefined;
    console.info(JSON.stringify({ ...transport, error: code }));
    expect(response.ok).toBe(true);
    throw new Error("The application response did not validate.");
  }

  const result = parsed.data;
  const mandatory = result.deliverables.map(({ description }) => description);
  const currentBrief = result.brief.markdown.split("## Deliverables\n")[1]?.split(/^## /m)[0] ?? "";
  const allEvidence = [...result.requirements, ...result.conflicts].flatMap(({ evidence }) => evidence);
  const conflictCategories = result.conflicts.map(({ requirementIds }) =>
    [...new Set(result.requirements.filter(({ id }) => requirementIds.includes(id)).map(({ category }) => category))]);
  const staffActions = mandatory.filter((label) => /\bstaff\b/i.test(label));
  const add = staffActions.filter((label) => /\b(?:add|creat)\w*\b/i.test(label));
  const update = staffActions.filter((label) => /\b(?:updat|edit)\w*\b/i.test(label));
  const constraints = result.brief.markdown.split("## Constraints\n")[1]?.split(/^## /m)[0] ?? "";
  const acceptance = result.brief.markdown.split("## Acceptance criteria\n")[1]?.split(/^## /m)[0] ?? "";
  const verifiedRestriction = result.requirements.filter((row) =>
    row.status === "confirmed" && row.intent === "required" && row.semanticAudit?.verdict === "supported" &&
    row.evidence.some(({ quote }) => /only admin users can delete products/i.test(quote)) &&
    row.evidence.some(({ quote }) => /staff to add, update and delete products/i.test(quote)) &&
    /\badmin\w*\b/i.test(supportedText(row)) && /\b(?:only|restrict)\w*\b/i.test(supportedText(row)) &&
    /\b(?:delet|remov)\w*\b/i.test(supportedText(row)) && !/\bstaff\b/i.test(supportedText(row)));
  const openTopics = result.questions.filter(({ status }) => status === "open").flatMap(({ text }) => planningTopics(text));
  const planning = {
    productFields: openTopics.includes("product-fields"),
    threshold: openTopics.includes("stock-threshold"),
    recipients: openTopics.includes("alert-recipients"),
    channel: openTopics.includes("alert-channel"),
  };
  const shownAsConstraint = verifiedRestriction.some((row) => isExplicitPermissionConstraint(row) &&
    constraints.includes(supportedText(row)));
  const shownAsWork = verifiedRestriction.some((row) =>
    result.deliverables.some(({ requirementId, description, qualityCheck }) => requirementId === row.id &&
      (qualityCheck ? acceptance : currentBrief).includes(description)));
  const checks = {
    staffAddition: add.some((label) => !update.includes(label)),
    staffUpdating: update.some((label) => !add.includes(label)),
    adminOnlyDeletion: shownAsConstraint || shownAsWork,
    noStaffDeletion: [...mandatory, ...result.requirements.filter(({ status, intent }) => status === "confirmed" && intent === "required")
      .map(supportedText)].every((label) => !(/\bstaff\b/i.test(label) && /\b(?:delet|remov)\w*\b/i.test(label))),
    supportedAlerts: result.requirements.some(({ description, semanticAudit }) =>
      /low[- ]stock alerts?/i.test(description) && semanticAudit?.verdict === "supported"),
    materialQuestions: Object.values(planning).every(Boolean),
    independentConflicts: conflictCategories.some((categories) => categories.join() === "budget") &&
      conflictCategories.some((categories) => categories.join() === "timeline"),
    dependencies: result.dependencies?.nodes.some(({ type }) => type === "activity") === true &&
      result.dependencies.edges.some(({ origin }) => origin === "inferred"),
    optionalAndFuture: result.requirements.some(({ description, intent }) => intent === "optional" && /barcode/i.test(description)) &&
      result.requirements.some(({ description, intent }) => intent === "future" && /supplier/i.test(description)) &&
      mandatory.every((label) => !/barcode|supplier/i.test(label)),
    briefAndChecklist: mandatory.filter((label) => /\b(?:staff|admin|low[- ]stock)\b/i.test(label))
      .every((label) => currentBrief.includes(label) || currentBrief.toLowerCase().includes(label.toLowerCase())),
    exactEvidence: allEvidence.length > 0 && allEvidence.every(({ sourceId, start, end, quote }) =>
      result.sources.find(({ id }) => id === sourceId)?.text.slice(start, end) === quote),
  };
  const auditDetails = (rows: typeof result.requirements) => rows.map(({ category, status, semanticAudit }) => ({
    category, status, verdict: semanticAudit?.verdict, issue: semanticAudit?.issue,
  }));
  console.info(JSON.stringify({ ...transport, readiness: result.readiness.percentage, checks, planning,
    audit: {
      restrictions: auditDetails(result.requirements.filter(({ evidence }) =>
        evidence.some(({ quote }) => /only admin users can delete products/i.test(quote)))),
      alerts: auditDetails(result.requirements.filter(({ description }) => /low[- ]stock alerts?/i.test(description))),
    },
    permission: { shownAsConstraint, shownAsWork, verifiedRestrictions: verifiedRestriction.length,
      openPermissionQuestion: result.questions.some(({ text, status, priority }) =>
        status === "open" && priority === "high" && /who should be allowed/i.test(text)) },
  }));
  expect(quotaHit).toBe(false);
  expect(Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name)).toEqual([]);
}
