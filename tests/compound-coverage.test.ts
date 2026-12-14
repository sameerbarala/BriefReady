import { describe, expect, it, vi } from "vitest";
import { inspectDependencies } from "../lib/dependency-graph";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { planningDecisionTopics, type PlanningTopic } from "../lib/planning-coverage";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
import { inventory107 } from "./inventory107-fixture";

const body = (data: unknown) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
const parse = async (response: Response) => {
  expect(response.status).toBe(200);
  return analysisSchema.parse(await response.json());
};

const compound = "The application must allow staff to add, update and delete products, track stock levels and send low-stock alerts";
const restriction = "Only Admin users can delete products";

const groupedInventoryExtraction = extraction([
  decision("inventory-system", "scope", "Build an inventory management system for a small retail business",
    "Build an inventory management system for a small retail business"),
  decision("roles", "constraints", "Admin and Staff roles", "The system must support two user roles: Admin and Staff"),
  decision("staff-actions", "features",
    "Allow staff to add, update and delete products, track stock levels and send low-stock alerts", compound),
  decision("admin-delete", "constraints", restriction, restriction),
  decision("barcode", "features", "Barcode scanning is optional", "Barcode scanning is optional"),
  decision("supplier", "features", "Supplier management module may be added next year", "a supplier management module may be added next year"),
  decision("payments", "features", "Do not include online payments", "Do not include online payments", { intent: "excluded" }),
  decision("product-data", "responsibilities", "Client will provide all existing product data",
    "The client will provide all existing product data"),
  decision("responsive", "acceptance", "Mobile responsiveness", "The application must be mobile responsive"),
]);

describe("Compound requirement decomposition & source coverage consistency", () => {
  it("preserves stock tracking and low-stock alerts and detects all 4 planning gaps when extraction groups compound actions", async () => {
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : groupedInventoryExtraction);
    const audit = vi.fn(auditSupported);
    const api = createApi({ guard() {}, secret: () => "compound-repro", provider: () => ({ extract, audit }) });

    let current = await parse(await api.analyse(body({ request: inventory107 })));

    expect(current.conflicts).toHaveLength(3);
    expect(current.requirements.some(({ status, description }) =>
      status === "confirmed" && /track stock levels/i.test(description))).toBe(true);
    expect(current.requirements.some(({ status, description }) =>
      status === "confirmed" && /send low-stock alerts/i.test(description))).toBe(true);
    expect(current.requirements.some(({ status, description }) =>
      status === "confirmed" && /staff.*(?:to |can )add products/i.test(description))).toBe(true);
    expect(current.requirements.some(({ status, description }) =>
      status === "confirmed" && /staff.*(?:to |can )update products/i.test(description))).toBe(true);

    const forTopic = (topic: PlanningTopic) =>
      current.requirements.find((row) => planningDecisionTopics(row).includes(topic));
    for (const topic of ["product-fields", "stock-threshold", "alert-recipients", "alert-channel"] as const) {
      expect(forTopic(topic)?.status, topic).toBe("missing");
    }
    expect(current.questions.filter(({ status }) => status === "open")).toHaveLength(7);

    // Non-current & excluded scope remain accurate
    expect(current.requirements.find(({ description }) => /barcode/i.test(description))).toMatchObject({ status: "confirmed", intent: "optional" });
    expect(current.requirements.find(({ description }) => /supplier/i.test(description))).toMatchObject({ status: "confirmed", intent: "future" });
    expect(current.requirements.find(({ description }) => /online payments/i.test(description))).toMatchObject({ status: "confirmed", intent: "excluded" });

    const stockAlert = inspectDependencies(current.dependencies)?.activities.find(({ node }) => node.id === "activity:stock-alert");
    expect(stockAlert?.status).toBe("blocked");

    const answer = async (pattern: RegExp, raw: string) => {
      const q = current.questions.find(({ status, text }) => status === "open" && pattern.test(text));
      expect(q, String(pattern)).toBeDefined();
      current = await parse(await api.clarify(body({
        state: current.state, projectId: current.projectId, revisionId: current.revisionId,
        questionId: q!.id, answer: raw,
      })));
      expect(current.clarifications.at(-1)?.outcome).toBe("resolved");
      return q!;
    };

    // Resolving deletion permission keeps budget & date conflicts, unrelated requirements, and historical evidence intact.
    const permQ = await answer(/allowed to delete products/i, "admin");
    expect(current.conflicts).toHaveLength(2);
    const permRow = current.requirements.find(({ id }) => id === permQ.requirementId)!;
    expect(permRow.evidence.some(({ sourceId, quote: q }) => sourceId === "request" && q.includes("add, update and delete products"))).toBe(true);
    expect(current.requirements.some(({ status, description }) => status === "confirmed" && /track stock levels/i.test(description))).toBe(true);
    expect(current.requirements.some(({ status, description }) => status === "confirmed" && /send low-stock alerts/i.test(description))).toBe(true);
    expect(inspectDependencies(current.dependencies)?.activities.find(({ node }) => node.id === "activity:stock-alert")?.status).toBe("blocked");

    await answer(/budget/i, "80000");
    await answer(/delivery date/i, "10 march");
    await answer(/stock level/i, "below 10");
    await answer(/fields are required/i, "Name, SKU, price, quantity, category");
    await answer(/receive low-stock alerts/i, "admin");
    await answer(/low-stock alerts be delivered/i, "email");

    expect(current.conflicts).toEqual([]);
    expect(current.questions.filter(({ status }) => status === "open")).toEqual([]);
    expect(current.readiness).toMatchObject({ unclear: 0, missing: 0, percentage: 100 });
    expect(inspectDependencies(current.dependencies)?.activities.every(({ status }) => status === "ready")).toBe(true);
    expect(current.requirements.some(({ description }) => /track stock levels/i.test(description))).toBe(true);
    expect(current.requirements.some(({ description }) => /send low-stock alerts/i.test(description))).toBe(true);
    expect(current.brief.markdown).toContain("track stock levels");
    expect(current.brief.markdown).toContain("send low-stock alerts");
    expect(current.brief.markdown).toContain("Only Admin users can delete products");
  });

  it("handles omitted actions and overbroad model conflicts without losing stock tracking or alerts", async () => {
    const omittedAndConflicted = {
      ...extraction([
        ...groupedInventoryExtraction.decisions.filter(({ key }) => key !== "staff-actions"),
        decision("staff-actions", "features",
          "Allow staff to add, update and delete products, track stock levels and send low-stock alerts", compound),
      ]),
      conflicts: [{
        keys: ["staff-actions", "admin-delete"],
        explanation: "Staff deletion conflicts with Admin restriction.",
        evidence: [quote(compound), quote(restriction)],
      }],
    };
    const api = createApi({ guard() {}, secret: () => "overbroad-conflict", provider: () => ({
      extract: async () => omittedAndConflicted, audit: auditSupported,
    }) });

    const result = await parse(await api.analyse(body({ request: inventory107 })));
    expect(result.conflicts).toHaveLength(3);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /track stock levels/i.test(description))).toBe(true);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /send low-stock alerts/i.test(description))).toBe(true);
    expect(result.questions.filter(({ status }) => status === "open")).toHaveLength(7);
  });

  it("recovers omitted actions even when extraction returns zero feature rows for the compound sentence", async () => {
    const emptyFeatureExtraction = extraction(
      groupedInventoryExtraction.decisions.filter(({ key }) => key !== "staff-actions" && key !== "admin-delete"),
    );
    const api = createApi({ guard() {}, secret: () => "omitted-features", provider: () => ({
      extract: async () => emptyFeatureExtraction, audit: auditSupported,
    }) });

    const result = await parse(await api.analyse(body({ request: inventory107 })));
    expect(result.conflicts).toHaveLength(3);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /staff can add products/i.test(description))).toBe(true);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /staff can update products/i.test(description))).toBe(true);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /track stock levels/i.test(description))).toBe(true);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /send low-stock alerts/i.test(description))).toBe(true);
    expect(result.questions.filter(({ status }) => status === "open")).toHaveLength(7);
  });

  it("decomposes non-permission grouped actions (stock tracking + low-stock alerts) into independent confirmed requirements", async () => {
    const groupedTrackingAlerts = extraction([
      ...groupedInventoryExtraction.decisions.filter(({ key }) => key !== "staff-actions"),
      decision("staff-add", "features", "Staff can add products", compound),
      decision("staff-update", "features", "Staff can update products", compound),
      decision("staff-delete", "features", "Staff can delete products", compound),
      decision("tracking-and-alerts", "features", "Track stock levels and send low-stock alerts", compound),
    ]);
    const api = createApi({ guard() {}, secret: () => "grouped-non-perm", provider: () => ({
      extract: async () => groupedTrackingAlerts, audit: auditSupported,
    }) });

    const result: AnalysisResult = await parse(await api.analyse(body({ request: inventory107 })));
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /^track stock levels$/i.test(description))).toBe(true);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && /^send low-stock alerts$/i.test(description))).toBe(true);
    expect(result.requirements.some(({ key }) => key === "tracking-and-alerts")).toBe(false);
    expect(result.questions.filter(({ status }) => status === "open")).toHaveLength(7);
  });

  it.each([
    {
      domain: "booking systems",
      clause: "The portal should allow coordinators to create, edit and cancel bookings, track room availability and send booking notifications",
      limit: "Only managers can cancel bookings",
      keptPermissions: ["coordinators can create bookings", "coordinators can edit bookings"],
      restrictedAction: "cancel bookings",
      tracking: "track room availability",
      alerts: "send booking notifications",
    },
    {
      domain: "e-commerce",
      clause: "The store must allow staff to add, edit and remove product listings, track shipment status and issue delay alerts",
      limit: "Only administrators are permitted to remove product listings",
      keptPermissions: ["staff can add product listings", "staff can edit product listings"],
      restrictedAction: "remove product listings",
      tracking: "track shipment status",
      alerts: "issue delay alerts",
    },
    {
      domain: "employee management",
      clause: "The system must allow HR staff to create, update and approve leave requests, track attendance records and send overdue notifications",
      limit: "Only directors can approve leave requests",
      keptPermissions: ["HR staff can create leave requests", "HR staff can update leave requests"],
      restrictedAction: "approve leave requests",
      tracking: "track attendance records",
      alerts: "send overdue notifications",
    },
    {
      domain: "healthcare scheduling",
      clause: "The platform must allow receptionists to schedule, reschedule and cancel appointments, track appointment status and send appointment reminders",
      limit: "Only senior clinicians may cancel appointments",
      keptPermissions: ["receptionists can schedule appointments", "receptionists can reschedule appointments"],
      restrictedAction: "cancel appointments",
      tracking: "track appointment status",
      alerts: "send appointment reminders",
    },
  ])("decomposes compound permissions and non-conflicting actions in $domain", async ({
    domain, clause, limit, keptPermissions, restrictedAction, tracking, alerts,
  }) => {
    const request = `Build a ${domain} solution. ${clause}. ${limit}.`;
    const grouped = extraction([
      decision("scope", "scope", `Build a ${domain} solution`, `Build a ${domain} solution`),
      decision("compound-actions", "features", clause, clause),
      decision("limit", "constraints", limit, limit),
    ]);
    const api = createApi({ guard() {}, secret: () => `compound-${domain}`, provider: () => ({
      extract: async () => grouped, audit: auditSupported,
    }) });

    const result = await parse(await api.analyse(body({ request })));
    expect(result.conflicts.some(({ id }) => id.startsWith("conflict-request-permission-"))).toBe(true);
    for (const action of keptPermissions) {
      expect(result.deliverables.some(({ description }) => description.toLowerCase() === action.toLowerCase()), `${domain}:${action}`).toBe(true);
    }
    expect(result.deliverables.some(({ description }) => description.toLowerCase().includes(restrictedAction) &&
      !/^only /i.test(description))).toBe(false);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && description.toLowerCase() === tracking.toLowerCase())).toBe(true);
    expect(result.requirements.some(({ status, description }) =>
      status === "confirmed" && description.toLowerCase() === alerts.toLowerCase())).toBe(true);
    expect(result.deliverables.some(({ description }) => description.toLowerCase() === tracking.toLowerCase())).toBe(true);
    expect(result.deliverables.some(({ description }) => description.toLowerCase() === alerts.toLowerCase())).toBe(true);
    expect(result.dependencies?.nodes.some(({ label }) => label.toLowerCase().includes(tracking.toLowerCase()))).toBe(true);
  });
});
