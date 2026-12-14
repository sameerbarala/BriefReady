import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { verifyEvidence } from "../lib/evidence";
import type { Requirement, Source } from "../lib/models";
import { configuredProvider } from "../lib/server/provider";
import { auditSnapshot } from "../lib/server/semantic-audit";
import { auditCases } from "./audit-cases";

const selection = process.env.BRIEFREADY_AUDIT_EVAL;
it.runIf(selection === "held-out" || selection === "development")("evaluates frozen semantic labels against the configured provider", async () => {
  expect(process.env.GROQ_API_KEY).toBeTruthy();
  let calls = 0;
  let quotaHit = false;
  const batches: { id: string; latencyMs: number }[] = [];
  const provider = configuredProvider({ ...process.env, LLM_PROVIDER: "groq" }, async (...args) => {
    if (quotaHit || calls >= 12) throw new Error("Live verification request budget exhausted.");
    calls++;
    const response = await fetch(...args);
    quotaHit = response.status === 429;
    return response;
  });
  const actual: { id: string; expected: string; verdict: string; reason?: string }[] = [];
  for (const group of auditCases.filter(({ split }) => split === selection)) {
    const source: Source = { id: "request", kind: "request", text: group.source, questionId: null };
    const requirements = group.pairs.map(([quote, description], index): Requirement => ({
      id: `${group.id}-${index + 1}`, key: `${group.id}-${index + 1}`, description,
      category: "features", status: "confirmed", intent: "undecided", question: "", explanation: "",
      needsReview: false, reviewReason: null,
      evidence: (typeof quote === "string" ? [quote] : quote).map((text) => {
        const evidence = verifyEvidence({ quote: text, sourceId: source.id, occurrence: null }, [source]);
        if (!evidence) throw new Error("Invalid fixture evidence");
        return evidence;
      }),
    }));
    const start = performance.now();
    const result = await auditSnapshot({ title: group.id, summary: "", sources: [source], requirements,
      conflicts: [], clarifications: [], resolved: [] }, provider, new AbortController().signal);
    if (quotaHit) throw new Error("Live verification stopped at the first provider 429.");
    batches.push({ id: group.id, latencyMs: Math.round(performance.now() - start) });
    result.requirements.forEach(({ id, semanticAudit }, index) => actual.push({
      id, expected: group.pairs[index][2], verdict: semanticAudit?.verdict ?? "not_verified", reason: semanticAudit?.explanation,
    }));
  }
  const verdicts = ["supported", "partial", "unsupported", "not_verified"];
  const confusion = verdicts.slice(0, 3).map((expected) => ({
    expected, ...Object.fromEntries(verdicts.map((verdict) => [verdict, actual.filter((row) =>
      row.expected === expected && row.verdict === verdict).length])),
  }));
  const rate = (label: string) => actual.filter(({ expected, verdict }) => expected === label && verdict === label).length /
    actual.filter(({ expected }) => expected === label).length;
  const report = JSON.stringify({ selection, pairs: actual.length, confusion, unsupportedDetection: rate("unsupported"),
    supportedRetention: rate("supported"), partialRecall: rate("partial"), calls, batches,
    errors: actual.filter(({ expected, verdict }) => expected !== verdict),
    examples: actual.filter(({ id }) => ["studio-1", "cafe-7", "library-6"].includes(id)) }, null, 2);
  if (process.env.BRIEFREADY_AUDIT_REPORT) writeFileSync(process.env.BRIEFREADY_AUDIT_REPORT, report);
  console.info(report);
  expect(actual.length).toBeGreaterThan(0);
}, 60_000);
