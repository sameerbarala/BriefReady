import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { analysisSchema } from "../lib/models";
import { shopRequest } from "./clarification-fixtures";
import { samples } from "../lib/samples";
import { createApi } from "../lib/server/api";
import { configuredProvider } from "../lib/server/provider";

it.runIf(["basic", "dispute"].includes(process.env.BRIEFREADY_ROUND3_SMOKE ?? ""))("runs both local API handlers with live Groq", async () => {
  let calls = 0;
  let quotaHit = false;
  const provider = configuredProvider({ ...process.env, LLM_PROVIDER: "groq" }, async (...args) => {
    if (quotaHit || calls >= 6) throw new Error("Live verification request budget exhausted.");
    calls++;
    const response = await fetch(...args);
    quotaHit = response.status === 429;
    return response;
  });
  const api = createApi({ provider: () => provider, guard: () => {}, secret: () => "fictional-smoke-fixture" });
  const report: unknown[] = [];
  async function submit(id: string, route: "analyse" | "clarify", body: unknown) {
    const start = performance.now();
    const before = calls;
    const response = await api[route](new Request(`http://localhost/api/${route}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }));
    const data: unknown = await response.json();
    const parsed = analysisSchema.safeParse(data);
    report.push({ id, status: response.status, calls: calls - before, ms: Math.round(performance.now() - start),
      ...(parsed.success ? {
        readiness: parsed.data.readiness.percentage, conflicts: parsed.data.conflicts.length,
        claims: parsed.data.requirements.filter(({ semanticAudit }) => semanticAudit).map(({ key, status, semanticAudit }) =>
          ({ key, status, verdict: semanticAudit?.verdict, availability: semanticAudit?.availability, issue: semanticAudit?.issue })),
        clarification: parsed.data.clarifications.at(-1)?.outcome,
      } : { failure: data }),
    });
    if (quotaHit) throw new Error("Live verification stopped at the first provider 429.");
    return parsed.success ? parsed.data : null;
  }
  const basic = process.env.BRIEFREADY_ROUND3_SMOKE === "basic";
  try {
    if (basic) {
      const simple = await submit("straightforward", "analyse", {
        request: "Build a public one-page coffee shop website. Include the store address and opening hours. The shop owner will supply a logo.",
      });
      const inventory = await submit("inventory", "analyse", { request: samples[0].request });
      expect(simple?.requirements.some(({ semanticAudit }) => semanticAudit?.verdict === "supported")).toBe(true);
      expect(inventory).toBeTruthy();
    } else {
      const dispute = await submit("budget-dispute", "analyse", {
        request: shopRequest,
      });
      const question = dispute?.questions.find(({ status, text }) => status === "open" && /budget|85,000|60,000/i.test(text));
      const revised = question && dispute ? await submit("budget-clarification", "clarify", {
        state: dispute.state, questionId: question.id, answer: "Use ₹60,000 as the total budget. This replaces the ₹85,000 budget.",
      }) : null;
      expect(dispute?.conflicts.length ?? 0).toBeGreaterThan(0);
      expect(revised?.clarifications[0].outcome).toBe("resolved");
    }
  } finally {
    if (process.env.BRIEFREADY_SMOKE_REPORT) writeFileSync(process.env.BRIEFREADY_SMOKE_REPORT, JSON.stringify(report, null, 2));
    console.info(JSON.stringify(report, null, 2));
  }
}, 120_000);
