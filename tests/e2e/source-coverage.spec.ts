import { expect, test } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { auditSupported } from "../dependency-fixtures";
import { decision } from "../fixtures";
import { inventoryExtraction, inventoryRequest, thresholdAnswer, thresholdExtraction } from "../inventory-coverage-fixture";

test("reviews compound inventory scope across checklist, questions, dependencies and history", async ({ page }, info) => {
  const withConstraint = { ...inventoryExtraction, decisions: inventoryExtraction.decisions.map((row) =>
    row.key === "admin-delete" ? { ...row, category: "constraints" as const, description: "Admin-only product deletion" } : row) };
  const api = createApi({
    secret: () => "fictional-inventory-browser",
    guard: () => {},
    provider: () => ({
      extract: async (messages) => messages[0].content.includes("newest clarification") ? thresholdExtraction : {
        ...withConstraint, decisions: [...withConstraint.decisions, decision("compound-staff", "features",
          "Allow staff to add and update products", inventoryExtraction.decisions[0].evidence[0].quote,
          { status: "unclear", needsReview: true })],
      },
      audit: async (messages) => {
        const result = await auditSupported(messages);
        return { decisions: result.decisions.map((row) => row.id === "decision-compound-staff"
          ? { ...row, verdict: "partial", issue: "permission", explanation: "The rendered wording incorrectly includes delete." }
          : row) };
      },
    }),
  });
  for (const operation of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${operation}`, async (route) => {
      const response = await api[operation](new Request(route.request().url(), {
        method: "POST", body: route.request().postData(), headers: { "Content-Type": "application/json" },
      }));
      await route.fulfill({ status: response.status, json: await response.json() });
    });
  }
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(inventoryRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab("Checklist").click();
  const mandatory = page.getByRole("region", { name: "Mandatory deliverables" });
  await expect(mandatory.getByRole("checkbox", { name: "staff can add products", exact: false })).toBeVisible();
  const restrictionEvidence = page.getByRole("button", { name: /only admin users can delete products.*original request/i });
  const restriction = page.getByRole("tabpanel").locator("li").filter({ has: restrictionEvidence });
  await expect(restriction).toContainText(/^Only Admin users can delete products/);
  await expect(restriction.getByRole("button", { name: /allow staff to add, update and delete products/i })).toBeVisible();
  await expect(mandatory.getByRole("checkbox", { name: /only admin users can delete products/i })).toHaveCount(0);
  await expect(mandatory.getByRole("checkbox", { name: /staff can delete products/i })).toHaveCount(0);
  await expect(mandatory.getByRole("checkbox", { name: /receive low-stock alerts/i })).toBeVisible();
  await expect(mandatory.getByRole("checkbox", { name: /track stock levels/i })).toBeVisible();
  await expect(page.getByRole("region", { name: "Required quality checks" }).getByRole("checkbox", { name: /mobile responsive/i })).toBeVisible();
  const capture = process.env.BRIEFREADY_101_VISUAL_DIR;
  if (capture) await page.screenshot({ path: `${capture}/inventory-${info.project.name}.png`, fullPage: true });
  await tab("Evidence audit").click();
  const auditPanel = page.getByRole("tabpanel");
  await expect(auditPanel.getByRole("heading", { name: "Allow staff to add and update products", exact: true })).toHaveCount(0);
  await expect(auditPanel.getByText("The rendered wording incorrectly includes delete.", { exact: true })).toHaveCount(0);
  const limitAudit = auditPanel.locator("article").filter({ has: page.getByRole("heading", { name: "Only Admin users can delete products" }) });
  await expect(limitAudit.getByRole("button", { name: /only admin users can delete products.*specific restriction/i })).toBeVisible();
  await expect(limitAudit.getByRole("button", { name: /allow staff to add, update and delete products.*broader conflicting wording/i })).toBeVisible();
  await tab("Dependencies").click();
  await expect(page.getByRole("tabpanel").getByText("Implement stock alert", { exact: true }).first()).toBeVisible();
  await tab("Questions").click();
  await expect(page.getByRole("heading", { name: "Which fields are required on each product record?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Which users should receive low-stock alerts?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How should low-stock alerts be delivered?" })).toBeVisible();
  const threshold = page.locator("article").filter({ hasText: "At what stock level should an alert trigger?" });
  await expect(threshold).toHaveCount(1);
  await threshold.getByRole("button", { name: "Add client answer" }).click();
  await threshold.getByRole("textbox").fill(thresholdAnswer);
  await threshold.getByRole("button", { name: "Update brief" }).click();
  await tab("Conflicts").click();
  await expect(page.locator("article.conflict-review")).toHaveCount(2);
  await tab("History").click();
  await expect(page.getByRole("table", { name: "Decision changes from version 1 to version 2" })).toBeVisible();
});
