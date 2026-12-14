import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { AppError } from "../../lib/server/errors";
import { auditSupported } from "../dependency-fixtures";
import { extraction } from "../fixtures";
import {
  adminCorrection, channelCorrection, disputedExtraction, disputedInventory, planningPatch, thresholdCorrection,
} from "../clarification105-fixture";

test("applies isolated inventory corrections, retries verification, and restores verified exports", async ({ page }) => {
  test.setTimeout(60_000);
  let extracts = 0;
  let audits = 0;
  let thresholdAudits = 0;
  let recipientAttempts = 0;
  const recipientAnswer = "For low-stock alerts, route each notification to inventory managers.";
  const api = createApi({ guard() {}, secret: () => "fictional-inventory-105", provider: () => ({
    extract: async (messages, _signal, operation) => {
      extracts++;
      if (operation !== "clarify") return disputedExtraction;
      const { sources, clarificationContext } = JSON.parse(messages[1].content);
      const newest = sources.at(-1);
      if (newest.text === recipientAnswer && recipientAttempts++ === 0) {
        throw new AppError("provider_overload", 503, "Provider temporarily unavailable.", true, 1);
      }
      const labels: Record<string, string> = {
        [thresholdCorrection]: "Stock falls below 10 units",
        [recipientAnswer]: "Low-stock alert recipients",
        [channelCorrection]: "Low-stock alert delivery channel",
      };
      return extraction([planningPatch(clarificationContext.targetKey, labels[newest.text], newest.text,
        Number(newest.id.split("-")[1]))]);
    },
    audit: async (messages) => {
      audits++;
      const { decisions } = JSON.parse(messages[1].content);
      if (decisions.some(({ evidence }: { evidence: { quote: string }[] }) =>
        evidence.some(({ quote }) => quote === thresholdCorrection)) && thresholdAudits++ === 0) {
        throw new AppError("provider_rate_limit", 429, "Wait", true, 1);
      }
      return auditSupported(messages);
    },
  }) });
  for (const endpoint of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${endpoint}`, async (route) => {
      const response = await api[endpoint](new Request(route.request().url(), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: route.request().postData(),
      }));
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
  }
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const conflicts = page.locator("article.conflict-review");
  const openAnswer = async (subject: RegExp, text: string) => {
    const card = page.locator("article.question").filter({ has: page.getByRole("heading", { name: subject }) });
    await card.getByRole("button", { name: "Add client answer" }).click();
    await card.getByRole("textbox").fill(text);
    await card.getByRole("button", { name: "Update brief" }).click();
  };
  const choose = async (text: string) => {
    await page.locator("article.conflict-review li").filter({ hasText: text }).getByRole("button", { name: "Select this commitment" }).click();
    await page.getByRole("button", { name: "Confirm choice" }).click();
  };
  const stockStatus = async (status: string) => {
    await tab("Dependencies").click();
    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.getByRole("button", { name: new RegExp(`Implement stock alert.*${status}`, "i") })).toBeVisible();
  };

  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(disputedInventory);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab("Conflicts").click();
  await expect(conflicts).toHaveCount(3);
  await page.getByLabel("Save this project in this tab").check();
  await tab("Checklist").click();
  const addProducts = page.getByRole("checkbox", { name: "staff can add products" });
  await addProducts.check();
  await tab("Edit brief").click();
  const editor = page.getByRole("textbox", { name: "Brief Markdown" });
  await editor.fill("# Manual inventory checkpoint");

  await tab("Questions").click();
  await openAnswer(/Who should be allowed to delete products.*Admin users.*Staff/i, adminCorrection);
  await expect(page.locator(".workspace-feedback[tabindex='-1']")).toContainText("Decision resolved");
  expect([extracts, audits]).toEqual([1, 1]);
  await tab("Conflicts").click();
  await expect(conflicts).toHaveCount(2);
  await expect(conflicts).toContainText([/₹60,000/, /20 February 2027/]);
  await tab("Checklist").click();
  await expect(addProducts).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "staff can update products" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Staff can delete products/i })).toHaveCount(0);
  await tab("Requirements").click();
  const role = page.getByRole("tabpanel").locator("article.decision").filter({
    has: page.getByRole("heading", { name: /Only Admin users can delete products/ }),
  }).first();
  await role.getByText("Historical evidence", { exact: true }).click();
  await role.getByRole("button", { name: /Staff can delete products.*Historical evidence/i }).click();
  await expect(page.locator("#source-pane mark").filter({ hasText: "Staff can delete products" })).toBeVisible();
  await page.getByRole("button", { name: "Close evidence inspector" }).click();

  await tab("Questions").click();
  await openAnswer(/at what stock level/i, thresholdCorrection);
  await expect(page.locator(".workspace-feedback[tabindex='-1']")).toContainText("Verification is pending");
  await expect(page.getByText(thresholdCorrection, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry verification" }).click();
  await expect(page.locator(".workspace-feedback[tabindex='-1']")).toContainText("Verification complete");
  expect(extracts).toBe(1);
  await stockStatus("Blocked");
  await tab("Questions").click();
  await openAnswer(/Which users should receive/i, recipientAnswer);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("temporarily unavailable");
  await expect(page.getByRole("textbox", { name: "Client answer" })).toHaveValue(recipientAnswer);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator(".workspace-feedback[tabindex='-1']")).toContainText("Decision resolved");
  await stockStatus("Blocked");
  await tab("Questions").click();
  await openAnswer(/How should low-stock alerts/i, channelCorrection);
  await expect(page.locator(".workspace-feedback[tabindex='-1']")).toContainText("Decision resolved");
  await stockStatus("Ready");

  await tab("Conflicts").click();
  await choose("₹60,000");
  await expect(conflicts).toHaveCount(1);
  await expect(conflicts).toContainText("20 February 2027");
  await choose("20 February 2027");
  await expect(page.getByText("No open conflicts.")).toBeVisible();
  await tab("History").click();
  await expect(page.locator(".revision-list li")).toHaveCount(8);
  await expect(page.getByRole("table")).toContainText("Only Admin users can delete products");
  await expect(page.getByText(/^Answer verification ·/)).toBeVisible();
  await page.reload();
  await tab("Checklist").click();
  await expect(addProducts).toBeChecked();
  await tab("Edit brief").click();
  await expect(editor).toHaveValue("# Manual inventory checkpoint");
  const historyDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export project history" }).click();
  const archive = JSON.parse(await readFile((await (await historyDownload).path())!, "utf8"));
  expect(archive.history.revisions).toHaveLength(8);
  expect(archive.history.sources).toHaveLength(5);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  const markdownDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  const markdown = await readFile((await (await markdownDownload).path())!, "utf8");
  expect(markdown).toContain("Only Admin users can delete products");
  expect(markdown).toContain("₹60,000");
  expect(markdown).toContain("20 February 2027");
  expect(markdown).not.toMatch(/Staff can delete products|₹80,000|10 March 2027/);
  await page.getByRole("button", { name: "Document preview" }).click();
  await expect(page.getByRole("article", { name: "Project brief" })).toContainText("Only Admin users can delete products");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-brief")).toContainText("Only Admin users can delete products");
  expect((await page.pdf()).subarray(0, 4).toString()).toBe("%PDF");
});
