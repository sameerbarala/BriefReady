import { z } from "zod";

export const graphLimits = { nodes: 160, edges: 640 };
const id = z.string().regex(/^[a-z0-9][a-z0-9:-]*$/).max(100);
const label = z.string().trim().min(1).max(300);
const nodeFields = { id, label };
const nodeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...nodeFields, type: z.literal("decision"), requirementId: id,
    resolution: z.enum(["satisfied", "unresolved", "review"]),
  }),
  z.strictObject({ ...nodeFields, type: z.literal("activity"), purpose: label }),
]);
const edgeSchema = z.strictObject({
  from: id, to: id, reason: label, origin: z.enum(["explicit", "inferred"]),
});
const boundedGraphSchema = z.strictObject({
  nodes: z.array(nodeSchema).max(graphLimits.nodes),
  edges: z.array(edgeSchema).max(graphLimits.edges),
}).superRefine(({ nodes, edges }, ctx) => {
  const ids = new Set(nodes.map((node) => node.id));
  const seen = new Set<string>();
  if (ids.size !== nodes.length) ctx.addIssue({ code: "custom", path: ["nodes"], message: "Duplicate node ID" });
  edges.forEach(({ from, to }, index) => {
    const pair = JSON.stringify([from, to]);
    if (!ids.has(from) || !ids.has(to) || from === to || seen.has(pair)) {
      ctx.addIssue({ code: "custom", path: ["edges", index], message: "Invalid or duplicate dependency" });
    }
    seen.add(pair);
  });
});

export const dependencyGraphSchema = z.preprocess((input) => {
  if (!input || typeof input !== "object") return input;
  const { nodes, edges } = input as { nodes?: unknown; edges?: unknown };
  if ((Array.isArray(nodes) && nodes.length > graphLimits.nodes) ||
      (Array.isArray(edges) && edges.length > graphLimits.edges)) return undefined;
  return input;
}, boundedGraphSchema);

export type DependencyGraph = z.infer<typeof dependencyGraphSchema>;
export type DependencyNode = z.infer<typeof nodeSchema>;
export type DependencyEdge = z.infer<typeof edgeSchema>;
export const activityStatuses = ["ready", "blocked", "review", "conflict"] as const;
export type ActivityStatus = typeof activityStatuses[number];
export const activityStatusLabels: Record<ActivityStatus, string> = {
  ready: "Ready", blocked: "Blocked", review: "Needs review", conflict: "Dependency conflict",
};

function reachable(start: string, links: ReadonlyMap<string, DependencyEdge[]>, next: "from" | "to") {
  const seen = new Set<string>();
  const queue = [start];
  for (let index = 0; index < queue.length; index += 1) {
    for (const edge of links.get(queue[index]) ?? []) {
      const neighbor = edge[next];
      if (seen.has(neighbor)) continue;
      seen.add(neighbor);
      queue.push(neighbor);
    }
  }
  return seen;
}

export function inspectDependencies(input: unknown) {
  const parsed = dependencyGraphSchema.safeParse(input);
  if (!parsed.success) return null;
  const graph = parsed.data;
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const incoming = new Map(graph.nodes.map(({ id }) => [id, [] as DependencyEdge[]]));
  const outgoing = new Map(graph.nodes.map(({ id }) => [id, [] as DependencyEdge[]]));
  for (const edge of graph.edges) {
    incoming.get(edge.to)!.push(edge);
    outgoing.get(edge.from)!.push(edge);
  }

  const indegree = new Map([...incoming].map(([id, edges]) => [id, edges.length]));
  const order = graph.nodes.filter(({ id }) => indegree.get(id) === 0).map(({ id }) => id);
  for (let index = 0; index < order.length; index += 1) {
    for (const { to } of outgoing.get(order[index])!) {
      const remaining = indegree.get(to)! - 1;
      indegree.set(to, remaining);
      if (remaining === 0) order.push(to);
    }
  }

  const ancestors = new Map(graph.nodes.map(({ id }) => [id, reachable(id, incoming, "from")]));
  const cycleMembers = graph.nodes.filter(({ id }) => ancestors.get(id)!.has(id)).map(({ id }) => id);
  const activities = graph.nodes.flatMap((node) => {
    if (node.type !== "activity") return [];
    const upstream = ancestors.get(node.id)!;
    const immediate = new Set(incoming.get(node.id)!.map(({ from }) => from));
    const blockers = [...upstream].flatMap((id) => {
      const prerequisite = nodes.get(id)!;
      return prerequisite.type === "decision" && prerequisite.resolution !== "satisfied" ? [prerequisite] : [];
    });
    const status: ActivityStatus = indegree.get(node.id)! > 0 ? "conflict"
      : blockers.some(({ resolution }) => resolution === "unresolved") ? "blocked"
      : blockers.length ? "review" : "ready";
    return [{ node, status, direct: blockers.filter(({ id }) => immediate.has(id)),
      indirect: blockers.filter(({ id }) => !immediate.has(id)),
      cycleDependencies: cycleMembers.filter((id) => upstream.has(id)) }];
  });
  const impact = new Map<string, { id: string; direct: number; indirect: number }>();
  for (const { direct, indirect } of activities) {
    for (const [key, blockers] of [["direct", direct], ["indirect", indirect]] as const) {
      for (const { id } of blockers) {
        const count = impact.get(id) ?? { id, direct: 0, indirect: 0 };
        count[key] += 1;
        impact.set(id, count);
      }
    }
  }
  return { graph, nodes, incoming, order, cycleMembers, activities, ancestors,
    impacts: [...impact.values()].map((item) => ({ ...item, total: item.direct + item.indirect }))
      .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id)) };
}

export type DependencyReport = NonNullable<ReturnType<typeof inspectDependencies>>;
