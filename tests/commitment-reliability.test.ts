import { expect, test } from "vitest";
import { budgetMeaning } from "../lib/budget-meaning";
import { commitmentEvidence, distinctExplanations } from "../lib/commitment-evidence";
import { compareSnapshots, recordRevision } from "../lib/history";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
import { emptyPatch, versionInitial, versionRequest } from "./version-fixtures";

const report = versionRequest.replace("provide destination", "provide all destination");
const exactProposal = "The proposed new total project budget is ₹55,000.";
const secondProposal = "The proposed new total project budget is ₹30,000.";
const post = (data: object) => new Request("http://localhost", {
  method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" },
});
async function parse(response: Response) {
  const data = await response.json();
  expect(response.status, JSON.stringify(data.error)).toBe(200);
  return analysisSchema.parse(data);
}

function fixture() {
  let calls = 0;
  const api = createApi({ secret: () => "commitment-reliability-test", guard: () => {}, provider: () => ({
    audit: auditSupported,
    extract: async (messages) => {
      calls++;
      const { clarificationContext, sources } = JSON.parse(messages[1].content);
      if (!clarificationContext) return versionInitial;
      if (sources.at(-1).text === exactProposal) return {
        ...emptyPatch,
        decisions: [decision("proposed-total-budget", "budget", "Proposed new total project budget ₹55,000", null,
          { status: "unclear", intent: "undecided", evidence: [quote(exactProposal.slice(0, -1), "answer-1")] })],
        conflicts: [{ keys: [clarificationContext.targetKey, "proposed-total-budget"], explanation: "Conflicting earlier budgets.",
          evidence: [quote("₹25,000"), quote("₹40,000"), quote("₹55,000", "answer-1")] }],
      };
      return emptyPatch;
    },
  }) });
  const start = async () => parse(await api.analyse(post({ request: report })));
  const choose = async (result: AnalysisResult, value: string) => {
    const action = result.conflictChoices?.find(({ conflictId, alternative }) =>
      result.conflicts.find(({ id }) => id === conflictId)?.evidence[alternative].quote.includes(value));
    expect(action, value).toBeDefined();
    return parse(await api.clarify(post({ ...action, projectId: result.projectId, revisionId: result.revisionId, state: result.state })));
  };
  const submit = (result: AnalysisResult, text: string, category: "budget" | "timeline" = "budget", revisionId = result.revisionId) => {
    const row = result.requirements.find((item) => item.category === category)!;
    return api.clarify(post({ state: result.state, projectId: result.projectId, revisionId, questionId: `revision-${row.id}`, answer: text }));
  };
  return { start, choose, submit, calls: () => calls };
}

const budget = (result: AnalysisResult) => result.requirements.filter(({ category }) => category === "budget");

test("reproduces the hosted proposal and keeps past alternatives out of two sequential active disputes", async () => {
  const { start, choose, submit } = fixture();
  const initial = await start();
  const approved = await choose(initial, "₹40,000");
  expect(approved.conflicts).toHaveLength(1);
  expect(approved.readiness.percentage).toBeGreaterThan(initial.readiness.percentage);
  const current = await choose(approved, "25 January 2027");
  const pending = await parse(await submit(current, exactProposal));
  expect(budget(pending)).toHaveLength(1);
  expect(pending.conflicts).toHaveLength(1);
  expect(pending.conflicts[0].evidence.map(({ quote }) => quote)).toEqual([
    "The final project budget is ₹40,000", exactProposal.slice(0, -1),
  ]);
  expect(pending.brief.markdown).toMatch(/Current approved commitment.*₹40,000/);
  expect(pending.brief.markdown).toMatch(/Pending proposal.*₹55,000/);
  const accepted = await choose(pending, "₹55,000");
  const directlyRejected = await choose(pending, "₹40,000");
  expect(directlyRejected.brief.markdown).toContain("₹40,000");
  expect(accepted.brief.markdown).toContain("₹55,000");
  const original = recordRevision(null, current, "Initial analysis", null, []);
  const history = recordRevision(original, accepted, "Conflict accepted", null, []);
  const differences = compareSnapshots(history.revisions[0].snapshot, history.revisions[1].snapshot);
  expect(differences.rows.find(({ after }) => after?.category === "budget")?.fields).not.toContain("Qualifier");
  const pendingAgain = await parse(await submit(accepted, secondProposal));
  expect(pendingAgain.conflicts).toHaveLength(1);
  expect(pendingAgain.conflicts[0].evidence.map(({ quote }) => quote).join()).not.toMatch(/₹25,000|₹40,000/);
  const rejected = await choose(pendingAgain, "₹55,000");
  expect(rejected.conflicts).toHaveLength(0);
  expect(rejected.brief.markdown).toContain("25 January 2027");
  expect(rejected.brief.markdown).not.toMatch(/₹30,000|₹25,000|₹40,000/);
  expect(commitmentEvidence(budget(rejected)[0], rejected)?.map(({ role }) => role)).toEqual([
    "Active commitment", "Previously approved commitment", "Unselected original alternative", "Rejected proposal",
  ]);
  const reopened = await parse(await submit(rejected, "The proposed new total project budget is ₹25,000."));
  expect(reopened.conflicts[0].evidence.map(({ sourceId }) => sourceId)).toEqual(["answer-1", "answer-3"]);
  expect(reopened.conflictChoices).toHaveLength(2);
  expect(initial.conflicts[0].evidence).toHaveLength(2);
});

test("matching amounts and calendar dates bypass the provider, signed writes and history", async () => {
  const { start, choose, submit, calls } = fixture();
  const current = await choose(await choose(await start(), "₹40,000"), "25 January 2027");
  for (const text of ["final budget is 40000", "₹40,000", "INR 40000", "40k", "The total project budget remains ₹40,000."]) {
    const response = await submit(current, text);
    expect(await response.json(), text).toEqual({ unchangedCommitment: true });
  }
  const date = await submit(current, "January 25, 2027", "timeline");
  expect(await date.json()).toEqual({ unchangedCommitment: true });
  expect(calls()).toBe(1);
  expect((await submit(current, "₹40,000", "budget", "0".repeat(64))).status).toBe(409);
  for (const text of ["The maximum project budget is ₹40,000.", "The minimum budget is ₹40,000.", "Maybe ₹40,000 or ₹45,000."]) {
    const response = await submit(current, text);
    expect((await response.json()).unchangedCommitment, text).toBeUndefined();
  }
  const conditional = await parse(await submit(current, "The proposed new total project budget is ₹55,000 but only if hosting is included."));
  expect(conditional.conflictChoices).toHaveLength(0);
  const currencyChange = await parse(await submit(current, "The proposed new total project budget is USD 40000."));
  expect(currencyChange.conflicts).toHaveLength(1);
  const dateChange = await parse(await submit(current, "The proposed new delivery date is 29 January 2027.", "timeline"));
  expect(dateChange.conflictChoices).toHaveLength(2);
});

test("a model cannot render a stated total as a supported maximum even with a clipped quote", async () => {
  const request = "Build a website. The total project budget is ₹40,000.";
  const api = createApi({ secret: () => "budget-test", guard: () => {}, provider: () => ({
    extract: async () => extraction([decision("budget", "budget", "Maximum project budget ₹40,000", "₹40,000")]),
    audit: auditSupported,
  }) });
  const result = await parse(await api.analyse(post({ request })));
  const [row] = budget(result);
  expect(row.description).toBe("The total project budget is ₹40,000");
  expect(row.scopeQualifier).toBeUndefined();
  expect(row.evidence[0].quote).toBe(row.description);
  expect(result.brief.markdown).not.toContain("Maximum");
  expect(distinctExplanations(["Confirm the amount.", " confirm  the amount ", "Check the date."])).toEqual(["Confirm the amount.", "Check the date."]);
});

test.each([
  ["The maximum project budget is ₹40,000", "Maximum budget"],
  ["The minimum project budget is ₹40,000", "Minimum budget"],
  ["The estimated project budget is ₹40,000", "Estimated budget"],
  ["The project budget ranges between ₹40,000 and ₹50,000", "Budget range"],
  ["The hosting budget is ₹40,000", "Budget allocation"],
  ["The recurring monthly budget is ₹40,000", "Recurring charge"],
] as const)("keeps a clipped amount's source-backed meaning in the brief: %s", async (clause, label) => {
  const api = createApi({ secret: () => "budget-context-test", guard: () => {}, provider: () => ({
    extract: async () => extraction([decision("budget", "budget", "Project budget", "₹40,000")]),
    audit: auditSupported,
  }) });
  const result = await parse(await api.analyse(post({ request: `Build a website. ${clause}.` })));
  const [row] = budget(result);
  expect(row.evidence[0].quote).toBe(clause);
  expect(budgetMeaning(row.evidence[0].quote)).toBe(label);
  expect(result.brief.markdown).toContain(clause);
});
