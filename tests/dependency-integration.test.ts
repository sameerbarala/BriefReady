import { expect, it } from "vitest";
import { deriveAnalysis } from "../lib/analysis";
import { inspectDependencies } from "../lib/dependency-graph";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { createApi } from "../lib/server/api";
import { openState } from "../lib/server/state";
import {
  auditSupported, contradictoryAnswer, contradictoryExtraction, dependencyInitial, dependencyRequest, fieldsAnswer, fieldsExtraction,
} from "./dependency-fixtures";

import { decision, extraction } from "./fixtures";

const secret = "fictional-dependency-test";
const incoming = (body: object) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const parse = async (res: Response) => {
  const body = await res.json();
  expect(res.status, JSON.stringify(body.error)).toBe(200);
  return analysisSchema.parse(body);
};
const inspect = (result: AnalysisResult) => inspectDependencies(result.dependencies)!;
const getActivity = (result: AnalysisResult, key: string) => inspect(result).activities.find(({ node }) => node.id === `activity:${key}`)!;

it("derives planning readiness from audited signed state and recalculates after clarification and contradiction", async () => {
  const outputs = [dependencyInitial, fieldsExtraction, contradictoryExtraction];
  const api = createApi({ secret: () => secret, guard: () => {},
    provider: () => ({ extract: async () => outputs.shift()!, audit: auditSupported }) });
  const initial = await parse(await api.analyse(incoming({ request: dependencyRequest })));
  expect(getActivity(initial, "form-interface")).toMatchObject({ status: "blocked", direct: [{ requirementId: "decision-form-fields" }] });
  expect(getActivity(initial, "form-submission")).toMatchObject({ status: "blocked", direct: expect.arrayContaining([
    expect.objectContaining({ requirementId: "decision-form-fields" }), expect.objectContaining({ requirementId: "decision-form-recipient" }),
  ]) });
  expect(getActivity(initial, "form-integration-test").indirect).toHaveLength(2);
  expect(getActivity(initial, "gallery-layout").status).toBe("ready");
  expect(initial.brief.markdown).toContain("## Dependency summary");
  expect(initial.brief.markdown).toContain("Build form interface · Blocked");

  const signed = openState(initial.state, secret);
  expect(signed).not.toHaveProperty("dependencies");
  expect(deriveAnalysis(signed).readiness).toEqual(initial.readiness);
  const invalid = analysisSchema.parse({ ...initial, dependencies: { nodes: [], edges: [{ from: "x", to: "y", reason: "Invalid", origin: "inferred" }] } });
  expect(invalid.dependencies).toBeNull();
  expect(invalid.readiness).toEqual(initial.readiness);

  const fields = initial.questions.find(({ requirementId }) => requirementId === "decision-form-fields")!;
  const next = await parse(await api.clarify(incoming({ state: initial.state, questionId: fields.id, answer: fieldsAnswer })));
  expect(getActivity(next, "form-interface").status).toBe("ready");
  expect(getActivity(next, "form-submission")).toMatchObject({ status: "blocked", direct: [{ requirementId: "decision-form-recipient" }] });
  expect(getActivity(next, "form-integration-test").indirect.map(({ requirementId }) => requirementId)).toEqual(["decision-form-recipient"]);
  expect(getActivity(next, "gallery-layout")).toEqual(getActivity(initial, "gallery-layout"));
  expect(next.requirements.find(({ id }) => id === fields.requirementId)?.evidence.map(({ sourceId }) => sourceId)).toEqual(["answer-1", "request"]);
  expect(next.brief.markdown).toContain("Build form interface · Ready");
  expect(inspect(next).impacts.some(({ id }) => id.endsWith("form-fields"))).toBe(false);

  const destination = next.questions.find(({ requirementId }) => requirementId === "decision-form-recipient")!;
  const reopened = await parse(await api.clarify(incoming({ state: next.state, questionId: destination.id, answer: contradictoryAnswer })));
  expect(reopened.clarifications.at(-1)?.outcome).toBe("conflict");
  expect(getActivity(reopened, "form-interface").status).toBe("blocked");
  expect(getActivity(reopened, "form-integration-test").indirect.map(({ requirementId }) => requirementId)).toEqual(["decision-form-fields"]);
  expect(getActivity(reopened, "gallery-layout").status).toBe("ready");
  expect(reopened.conflicts.some(({ requirementIds }) => requirementIds.includes(fields.requirementId))).toBe(true);
});

it("preserves both explicitly open shipping decisions when extraction returns only delivery charges", async () => {
  const request = "Build an online clothing store. Shipping zones and delivery charges are undecided.";
  const output = extraction([
    decision("store", "deliverables", "Online clothing store", "Build an online clothing store"),
    decision("charges", "integrations", "Delivery charges", "Shipping zones and delivery charges are undecided",
      { status: "unclear", intent: "undecided", question: "What are the delivery charges?" }),
  ]);
  const api = createApi({ secret: () => secret, guard: () => {},
    provider: () => ({ extract: async () => output, audit: auditSupported }) });
  const result = await parse(await api.analyse(incoming({ request })));
  expect(getActivity(result, "shipping-rules").direct.map(({ label }) => label)).toEqual(["Shipping zones", "Delivery charges"]);
  expect(getActivity(result, "shipping-test").indirect.map(({ label }) => label)).toEqual(["Shipping zones", "Delivery charges"]);
  expect(getActivity(result, "catalogue").status).toBe("ready");
});
