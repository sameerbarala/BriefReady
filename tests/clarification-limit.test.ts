import { describe, expect, it, vi } from "vitest";
import { inspectDependencies } from "../lib/dependency-graph";
import { recordRevision, restoreProject, saveProject } from "../lib/history";
import { analysisSchema, MAX_CLARIFICATIONS, type AnalysisResult } from "../lib/models";
import { createApi } from "../lib/server/api";
import { AppError } from "../lib/server/errors";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction } from "./fixtures";
import { inventory107, inventory107Extraction } from "./inventory107-fixture";

const post = (data: unknown) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
const parse = async (response: Response) => {
  expect(response.status).toBe(200);
  return analysisSchema.parse(await response.json());
};
const openQuestion = (result: AnalysisResult, pattern: RegExp) => {
  const found = result.questions.find(({ text, status }) => status === "open" && pattern.test(text));
  expect(found, `Open question matching ${pattern}`).toBeDefined();
  return found!;
};

describe("Session clarification limit & failed-retry allowance", () => {
  it("allows legitimate sessions exceeding 8 recorded answers including follow-ups, restatements, and tab recovery", async () => {
    const extract = vi.fn(async (_m: unknown, _s: unknown, op?: string) =>
      op === "clarify" ? { ...extraction([]), isProjectRequest: false } : inventory107Extraction);
    const api = createApi({ guard() {}, secret: () => "clarification-limit-over-8", provider: () => ({ extract, audit: auditSupported }) });

    let current = await parse(await api.analyse(post({ request: inventory107 })));
    let history = recordRevision(null, current, "Initial analysis", null, []);

    const submit = async (questionId: string, answer: string, expectedOutcome = "resolved") => {
      current = await parse(await api.clarify(post({
        state: current.state, projectId: current.projectId, revisionId: current.revisionId,
        questionId, answer,
      })));
      const latest = current.clarifications.at(-1)!;
      expect(latest.outcome).toBe(expectedOutcome);
      history = recordRevision(history, current, "Client clarification", null, [], latest.id);
    };

    // Unrelated failed request (422) does NOT consume clarification allowance.
    const channelQ = openQuestion(current, /low-stock alerts be delivered/i);
    const badRes = await api.clarify(post({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: channelQ.id, answer: "The weather is sunny today.",
    }));
    expect(badRes.status).toBe(422);
    expect(current.clarifications).toHaveLength(0);

    // Ambiguous / open attempts + restatements + all 7 questions (> 8 recorded clarifications!)
    const budgetQ = openQuestion(current, /budget/i);
    await submit(budgetQ.id, "maybe", "open");
    await submit(budgetQ.id, "80000", "resolved");

    const dateQ = openQuestion(current, /delivery date/i);
    await submit(dateQ.id, "soon", "open");
    await submit(dateQ.id, "10 march", "resolved");

    const deleteQ = openQuestion(current, /allowed to delete/i);
    await submit(deleteQ.id, "admin", "resolved");

    const fieldsQ = openQuestion(current, /fields are required/i);
    await submit(fieldsQ.id, "Name, SKU, price, quantity, category", "resolved");

    const thresholdQ = openQuestion(current, /stock level/i);
    await submit(thresholdQ.id, "10", "open");
    const thresholdFollowUp = openQuestion(current, /below 10, or at or below/i);
    await submit(thresholdFollowUp.id, "below", "resolved");
    // 8 clarification entries recorded so far; answering recipient + channel exceeds 8!

    const recipientQ = openQuestion(current, /receive low-stock alerts/i);
    await submit(recipientQ.id, "admin", "resolved");

    await submit(channelQ.id, "email", "resolved");

    // 10 recorded clarifications total, 100% readiness, all dependencies ready, sessionStorage persistence passes!
    expect(current.clarifications.length).toBe(10);
    expect(current.sources).toHaveLength(11);
    expect(current.readiness).toMatchObject({ percentage: 100, unclear: 0, missing: 0 });
    expect(inspectDependencies(current.dependencies)?.activities.every(({ status }) => status === "ready")).toBe(true);
    expect(current.state.length).toBeLessThan(320_000);

    let stored: string | null = null;
    const storage = { getItem: () => stored, setItem: (_k: string, v: string) => { stored = v; } };
    saveProject(storage, history, current, null, null, []);
    const restored = restoreProject(storage)!;
    expect(restored.result.clarifications).toHaveLength(10);
    expect(restored.history.sources).toHaveLength(11);
  });

  it("raises allowance to 30, keeps failed verification retries outside the limit, and caps at 30", async () => {
    expect(MAX_CLARIFICATIONS).toBe(30);
    const request = "Build a booking portal. Roles: Staff and Guests.";
    let failAudit = false;
    let clarifyPatchText = "";
    const extract = vi.fn(async (messages: readonly { content: string }[]) => JSON.parse(messages[1].content).clarificationContext
      ? extraction([decision("q1", "features", `Extra note: ${clarifyPatchText}`, null, {
        status: "confirmed", intent: "required",
        evidence: [{ sourceId: `answer-${MAX_CLARIFICATIONS}`, quote: clarifyPatchText, occurrence: null }],
      })])
      : extraction([
        decision("portal", "scope", "Build a booking portal", "Build a booking portal"),
        decision("roles", "constraints", "Staff and Guests", "Roles: Staff and Guests"),
        decision("q1", "features", "Extra note", null, { status: "missing", intent: "undecided", question: "What extra workflow note applies?" }),
        decision("q2", "features", "Alert delivery", null, { status: "missing", intent: "undecided", question: "How should booking alerts be delivered?" }),
      ]));
    const audit = vi.fn(async (messages: Parameters<typeof auditSupported>[0]) => {
      if (failAudit) throw new AppError("provider_overload", 503, "Temporary outage.");
      return auditSupported(messages);
    });
    const api = createApi({ guard() {}, secret: () => "limit-30-cap", provider: () => ({ extract, audit }) });

    let current = await parse(await api.analyse(post({ request })));
    const q1 = openQuestion(current, /extra workflow note/i);

    // Record 29 open attempts on q1, then on the 30th record a free-form answer whose initial audit fails (503).
    for (let i = 1; i <= 29; i++) {
      current = await parse(await api.clarify(post({
        state: current.state, projectId: current.projectId, revisionId: current.revisionId,
        questionId: q1.id, answer: i % 2 === 0 ? "maybe" : "not sure",
      })));
      expect(current.clarifications).toHaveLength(i);
    }

    failAudit = true;
    clarifyPatchText = "Send printed passes at desk 30";
    current = await parse(await api.clarify(post({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: q1.id, answer: clarifyPatchText,
    })));
    expect(current.clarifications).toHaveLength(30);
    const answer30Id = current.clarifications.at(-1)!.id;
    expect(current.clarifications.at(-1)?.outcome).toBe("pending_verification");

    // Retrying verification (including a failed retry + final succeeding retry) at 30/30 consumes 0 allowance and succeeds!
    const failedVerify = await parse(await api.clarify(post({
      action: "verify", state: current.state, projectId: current.projectId,
      revisionId: current.revisionId, answerId: answer30Id,
    })));
    expect(failedVerify.clarifications).toHaveLength(30);
    expect(failedVerify.clarifications.at(-1)?.outcome).toBe("pending_verification");

    failAudit = false;
    current = await parse(await api.clarify(post({
      action: "verify", state: failedVerify.state, projectId: failedVerify.projectId,
      revisionId: failedVerify.revisionId, answerId: answer30Id,
    })));
    expect(current.clarifications).toHaveLength(30);
    expect(current.clarifications.at(-1)?.outcome).toBe("resolved");

    // Persistence works at the full 30-clarification cap (31 sources).
    const history = recordRevision(null, current, "Initial analysis", null, []);
    let stored: string | null = null;
    const storage = { getItem: () => stored, setItem: (_k: string, v: string) => { stored = v; } };
    saveProject(storage, history, current, null, null, []);
    expect(restoreProject(storage)?.result.clarifications).toHaveLength(30);

    // A 31st distinct clarification is cleanly bounded by clarification_limit (422) without losing prior state.
    const q2 = openQuestion(current, /booking alerts be delivered/i);
    const overLimit = await api.clarify(post({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: q2.id, answer: "email",
    }));
    expect(overLimit.status).toBe(422);
    expect((await overLimit.json()).error.code).toBe("clarification_limit");
  });
});
