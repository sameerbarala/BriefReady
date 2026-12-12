import { expect, test, type Page } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { STORAGE_KEY } from "../../lib/history";
import { auditSupported } from "../dependency-fixtures";
import { emptyPatch, proposal, versionInitial, versionRequest } from "../version-fixtures";

async function wireApi(page: Page) {
  const api = createApi({ secret: () => "browser-history-fixture", guard: () => {}, provider: () => ({
    extract: async (messages) => JSON.parse(messages[1].content).clarificationContext ? emptyPatch : versionInitial,
    audit: auditSupported,
  }) });
  for (const endpoint of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${endpoint}`, async (route) => {
      const response = await api[endpoint](new Request(route.request().url(), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: route.request().postData(),
      }));
      await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
    });
  }
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

async function choose(page: Page, text: string, action: string) {
  const alternative = page.locator(".conflict-review li").filter({ hasText: text });
  await alternative.getByRole("button", { name: action }).click();
  await page.getByRole("button", { name: "Confirm choice" }).dblclick();
  await expect(page.getByRole("button", { name: "Confirm choice" })).toHaveCount(0);
}

test("signed conflict history, comparison and refresh recovery", async ({ page }, testInfo) => {
  const accept = testInfo.project.name === "desktop";
  await wireApi(page);
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(versionRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await expect(tab(page, "History")).toBeVisible();
  await page.getByLabel("Save this project in this tab").check();
  await tab(page, "Checklist").click();
  const checklist = page.getByRole("checkbox", { name: "six-page travel agency website" });
  await checklist.check();
  await tab(page, "Edit brief").click();
  await page.getByRole("textbox", { name: "Brief Markdown" }).fill("# Human checkpoint");
  await tab(page, "Conflicts").click();
  await choose(page, "₹40,000", "Select this commitment");
  await choose(page, "25 January 2027", "Select this commitment");
  await expect(page.getByText("No open conflicts.")).toBeVisible();
  const form = page.locator("form.conflict-review");
  await form.getByLabel("Confirmed commitment").selectOption({ label: "Project budget" });
  await form.getByLabel("Client’s proposed wording").fill(proposal);
  await form.getByRole("button", { name: "Review proposed change" }).click();
  if (accept) await choose(page, "₹55,000", "Accept proposed commitment");
  else await choose(page, "₹40,000", "Keep existing commitment");
  await expect(page.getByText("No open conflicts.")).toBeVisible();
  await tab(page, "History").click();
  await expect(page.locator(".revision-list li")).toHaveCount(5);
  await expect(page.getByRole("table", { name: "Decision changes from version 1 to version 5" })).toBeVisible();
  await page.getByLabel("Comparison version").selectOption({ label: "Version 3" });
  const comparison = page.getByRole("table", { name: "Decision changes from version 1 to version 3" });
  await expect(comparison).toContainText("25 January 2027");
  const historical = comparison.getByRole("row").filter({ hasText: "₹25,000" }).locator("td").first();
  // Evidence can be collapsed by default, so locate the budget comparison using its active wording.
  await historical.getByText("Evidence", { exact: true }).click();
  await historical.getByRole("button", { name: /₹25,000/ }).click();
  await expect(page.locator("#source-pane mark").filter({ hasText: "₹25,000" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.reload();
  await tab(page, "History").click();
  await expect(page.locator(".revision-list li")).toHaveCount(5);
  await expect(page.getByRole("table")).toContainText(accept ? "₹55,000" : "₹40,000");
  await tab(page, "Checklist").click();
  await expect(checklist).toBeChecked();
  await tab(page, "Edit brief").click();
  await expect(page.getByRole("textbox", { name: "Brief Markdown" })).toHaveValue("# Human checkpoint");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear saved project" }).click();
  await page.reload();
  await expect(page.getByLabel("Client request", { exact: true })).toHaveValue("");
});

test("corrupt storage can be cleared and a new analysis starts a fresh history", async ({ page }) => {
  await wireApi(page);
  await page.goto("/workspace");
  await page.evaluate((key) => sessionStorage.setItem(key, "{"), STORAGE_KEY);
  await page.reload();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("could not be opened");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear saved project" }).click();
  await page.getByLabel("Client request", { exact: true }).fill(versionRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab(page, "Conflicts").click();
  await choose(page, "₹40,000", "Select this commitment");
  await page.getByRole("button", { name: "Edit request", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await expect(page.getByRole("heading", { name: "Brief workspace" })).toBeVisible();
  await tab(page, "History").click();
  await expect(page.locator(".revision-list li")).toHaveCount(1);
});
