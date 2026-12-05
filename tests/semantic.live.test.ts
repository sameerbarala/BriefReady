import { describe, expect, it } from "vitest";
import { analysisSchema } from "../lib/models";
import { createApi } from "../lib/server/api";
import { configuredProvider } from "../lib/server/provider";
import { cases, semanticFailures } from "./semantic-cases";

const requested = (process.env.BRIEFREADY_LIVE_CASES ?? "").split(",").filter(Boolean);
const scenarios = cases.filter(({ id }) => requested.includes(id));
const message = (path: string, body: unknown) => new Request(`http://localhost/api/${path}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe.runIf(requested.length > 0)("live Groq semantic evaluation (opt-in)", () => {
  it("uses a valid case selection and has Groq credentials", () => {
    expect(scenarios.map(({ id }) => id).sort()).toEqual([...new Set(requested)].sort());
    expect(Boolean(process.env.GROQ_API_KEY?.trim())).toBe(true);
  });

  it.each(scenarios)("$id", async (test) => {
    const provider = configuredProvider({ ...process.env, LLM_PROVIDER: "groq", GROQ_MODEL: "openai/gpt-oss-120b" });
    const api = createApi({
      guard: () => {}, secret: () => "synthetic-live-evaluation",
      provider: () => ({ extract: async (...args) => {
        const output = await provider.extract(...args);
        console.info(test.id, "raw", output.decisions.map(({ key, category, status, intent, evidence }) => [key, category, status, intent, evidence.length]));
        return output;
      } }),
    });
    let response = await api.analyse(message("analyse", { request: test.request }));
    let payload = await response.json();
    expect(payload.error?.code, `analysis HTTP ${response.status}`).toBeUndefined();
    let result = analysisSchema.parse(payload);
    if (test.reply) {
      const question = result.questions.find(({ text, status }) => status === "open" && test.reply!.question.test(text));
      expect(question?.id, "relevant clarification question").toBeDefined();
      response = await api.clarify(message("clarify", { state: result.state, questionId: question!.id, answer: test.reply.text }));
      payload = await response.json();
      expect(payload.error?.code, `clarification HTTP ${response.status}`).toBeUndefined();
      result = analysisSchema.parse(payload);
    }
    console.info(test.id, "processed", result.readiness.percentage, result.requirements.map(({ key, status, intent, reviewReason }) =>
      [key, status, intent, reviewReason]));
    expect(semanticFailures(test, result)).toEqual([]);
  }, 85_000);
});
