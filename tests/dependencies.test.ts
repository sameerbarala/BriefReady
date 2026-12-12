import { describe, expect, it } from "vitest";
import { dependencyGraphSchema, graphLimits, inspectDependencies, type DependencyGraph } from "../lib/dependency-graph";
import { buildDependencyGraph } from "../lib/dependency-profiles";
import { dependencyDevelopment, dependencyHeldOut, reviewedCase, supportedAudit } from "./dependency-cases";

const decision = { id: "decision:fields", type: "decision", label: "Fields", requirementId: "fields", resolution: "unresolved" } as const;
const activity = (id: string) => ({ id, type: "activity", label: id, purpose: `Implement ${id}` } as const);
const edge = (from: string, to: string) => ({ from, to, reason: "Test dependency", origin: "explicit" } as const);
const diamond: DependencyGraph = {
  nodes: [decision, ...["interface", "submission", "test", "gallery"].map(activity)],
  edges: [edge(decision.id, "interface"), edge(decision.id, "submission"), edge("interface", "test"), edge("submission", "test")],
};

describe("dependency graph contracts and traversal", () => {
  it.each([
    { ...diamond, nodes: [...diamond.nodes, decision] },
    { ...diamond, edges: [...diamond.edges, diamond.edges[0]] },
    { ...diamond, edges: [edge("invented", "test")] },
    { ...diamond, edges: [edge("test", "test")] },
    { ...diamond, nodes: [{ ...decision, type: "invented" }] },
    { ...diamond, edges: [{ ...diamond.edges[0], reason: "" }] },
    { ...diamond, edges: [{ ...diamond.edges[0], origin: "model" }] },
    { ...diamond, edges: Array.from({ length: graphLimits.edges + 1 }, () => diamond.edges[0]) },
    { ...diamond, nodes: Array.from({ length: graphLimits.nodes + 1 }, (_, i) => activity(`item-${i}`)) },
  ])("rejects invalid graph %# and returns a recoverable empty result", (graph) => {
    expect(dependencyGraphSchema.safeParse(graph).success).toBe(false);
    expect(inspectDependencies(graph)).toBeNull();
  });

  it("orders a disconnected diamond and counts shared effects only once", () => {
    const report = inspectDependencies(diamond)!;
    expect(report.incoming.get("test")?.map(({ from }) => from)).toEqual(["interface", "submission"]);
    expect(report.ancestors.get("test")).toEqual(new Set(["interface", "submission", decision.id]));
    expect(report.order.indexOf("submission")).toBeLessThan(report.order.indexOf("test"));
    expect(report.activities.map(({ node, status }) => [node.id, status])).toEqual([
      ["interface", "blocked"], ["submission", "blocked"], ["test", "blocked"], ["gallery", "ready"],
    ]);
    expect(report.impacts).toEqual([{ id: decision.id, direct: 2, indirect: 1, total: 3 }]);
    const shortcut = inspectDependencies({ ...diamond, edges: [...diamond.edges, edge(decision.id, "test")] })!;
    expect(shortcut.impacts).toEqual([{ id: decision.id, direct: 3, indirect: 0, total: 3 }]);
  });

  it("identifies cycle members and downstream conflicts while ordering independent activities", () => {
    const report = inspectDependencies({ ...diamond, edges: [...diamond.edges, edge("submission", "interface"), edge("interface", "submission")] })!;
    expect(report.cycleMembers).toEqual(["interface", "submission"]);
    expect(report.order).toEqual([decision.id, "gallery"]);
    expect(report.activities.map(({ status }) => status)).toEqual(["conflict", "conflict", "conflict", "ready"]);
    expect(report.activities.find(({ node }) => node.id === "test")?.cycleDependencies).toEqual(report.cycleMembers);
  });

  it("handles empty graphs and bounded deep paths iteratively", () => {
    expect(inspectDependencies({ nodes: [], edges: [] })?.activities).toEqual([]);
    const nodes = Array.from({ length: graphLimits.nodes }, (_, index) => activity(`item-${index}`));
    const report = inspectDependencies({ nodes, edges: nodes.slice(1).map(({ id }, index) => edge(nodes[index].id, id)) })!;
    expect(report.order).toHaveLength(graphLimits.nodes);
    expect(report.ancestors.get(nodes.at(-1)!.id)?.size).toBe(graphLimits.nodes - 1);
  });
});

const evaluate = (cases: typeof dependencyHeldOut) => {
  const started = performance.now();
  const expected = new Set<string>();
  const predicted = new Set<string>();
  for (const item of cases) {
    for (const relation of item.expected) expected.add(`${item.name}: ${relation}`);
    const report = inspectDependencies(buildDependencyGraph(reviewedCase(item)))!;
    for (const { node, direct, indirect } of report.activities) {
      for (const [distance, blockers] of [["direct", direct], ["indirect", indirect]] as const) {
        for (const blocker of blockers) {
          predicted.add(`${item.name}: ${blocker.requirementId.slice("decision-".length)}>${node.id.slice("activity:".length)}>${distance}`);
        }
      }
    }
  }
  const missed = [...expected].filter((item) => !predicted.has(item));
  const extra = [...predicted].filter((item) => !expected.has(item));
  const correct = expected.size - missed.length;
  return { briefs: cases.length, expected: expected.size, predicted: predicted.size, correct, missed, extra,
    recall: correct / expected.size, precision: correct / predicted.size, milliseconds: performance.now() - started };
};

describe("grounded construction from reviewed inputs", () => {
  it("runs the development and held-out sets separately and reports every mismatch", () => {
    const development = evaluate(dependencyDevelopment);
    const heldOut = evaluate(dependencyHeldOut);
    console.info("Dependency evaluation", JSON.stringify({ development, heldOut }));
    expect(heldOut.briefs).toBeGreaterThanOrEqual(10);
    expect(heldOut.recall).toBeGreaterThanOrEqual(0.9);
    expect(heldOut.precision).toBeGreaterThanOrEqual(0.9);
  });

  it("keeps legitimate disputed prerequisites under review and ignores unsupported scope", () => {
    const rows = reviewedCase(dependencyDevelopment[0]);
    const scope = rows.find(({ key }) => key === "form")!;
    const fields = rows.find(({ key }) => key === "form-fields")!;
    const recipient = rows.find(({ key }) => key === "destination")!;
    const audit = { ...supportedAudit, verdict: "unsupported", issue: "assumption" } as const;
    Object.assign(fields, { status: "unclear", semanticAudit: audit, evidence: [
      { sourceId: "request", quote: "Booking form fields", occurrence: null, start: 96, end: 115 },
    ] });
    Object.assign(recipient, { status: "confirmed", semanticAudit: undefined, evidence: [
      { sourceId: "request", quote: "submission destination", occurrence: null, start: 115, end: 137 },
    ] });
    const report = () => inspectDependencies(buildDependencyGraph(rows))!;
    expect(report().activities.find(({ node }) => node.id === "activity:form-submission")).toMatchObject({
      status: "review", direct: [{ resolution: "review" }, { resolution: "review" }],
    });
    scope.semanticAudit = audit;
    expect(report().activities.some(({ node }) => node.id === "activity:form-submission")).toBe(false);
  });
});
