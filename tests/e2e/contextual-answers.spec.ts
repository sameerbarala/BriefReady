import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { auditSupported } from "../dependency-fixtures";
import { inventory107, inventory107Extraction } from "../inventory107-fixture";

test("records short answers, displays exact evidence and exports the interpreted brief", async ({ page }) => {
  let extractions = 0;
  let audits = 0;
  const api = createApi({ guard() {}, secret: () => "contextual-browser-fixture", provider: () => ({
    extract: async () => { extractions++; return inventory107Extraction; },
    audit: async (messages) => { audits++; return auditSupported(messages); },
  }) });
  for (const operation of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${operation}`, async (route) => {
      const response = await api[operation](new Request(route.request().url(), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: route.request().postData(),
      }));
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
  }
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const answer = async (pattern: RegExp, raw: string) => {
    const card = page.locator("article.question").filter({ has: page.getByRole("heading", { name: pattern }) });
    await card.getByRole("button", { name: "Add client answer" }).click();
    const textbox = card.getByRole("textbox", { name: "Client answer" });
    await expect(textbox).toHaveAccessibleDescription(/Short answers are fine/);
    await textbox.fill(raw);
    await card.getByRole("button", { name: "Update brief" }).click();
    await expect(page.locator(".workspace-feedback[tabindex='-1']")).toContainText("Decision resolved");
    await expect(page.locator(".recorded-answers p").last()).toHaveText(raw);
  };
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(inventory107);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab("Checklist").click();
  const add = page.getByRole("checkbox", { name: /staff.*(?:can|to) add products/i });
  await add.check();
  await tab("Edit brief").click();
  const draft = page.getByRole("textbox", { name: "Brief Markdown" });
  await draft.fill("# User edits remain intact");
  await tab("Questions").click();
  await answer(/allowed to delete products/i, "Only admin");
  const budgetQuestion = page.locator("article.question").filter({ has: page.getByRole("heading", { name: /project budget/i }) });
  await budgetQuestion.getByRole("button", { name: "Add client answer" }).click();
  await budgetQuestion.getByRole("textbox", { name: "Client answer" }).fill("Maybe");
  await budgetQuestion.getByRole("button", { name: "Update brief" }).click();
  await expect(page.locator(".recorded-answers")).toContainText("What exact amount and currency should we record for this budget?");
  await answer(/project budget/i, "80000");
  await answer(/stock level/i, "Below 10 units");
  expect([extractions, audits]).toEqual([1, 2]);

  await tab("Requirements").click();
  await page.getByRole("button", { name: /80000.*Client answer/ }).click();
  await expect(page.locator("#source-pane mark")).toHaveText("80000");
  await page.getByRole("button", { name: "Close evidence inspector" }).click();
  await tab("Conflicts").click();
  await expect(page.locator("article.conflict-review")).toHaveCount(1);
  await expect(page.locator("article.conflict-review")).toContainText("10 March 2027");
  await tab("Checklist").click();
  await expect(add).toBeChecked();
  await tab("History").click();
  await expect(page.locator(".revision-list li")).toHaveCount(4);
  await tab("Edit brief").click();
  await expect(draft).toHaveValue("# User edits remain intact");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  const markdownExport = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  const markdown = await readFile((await (await markdownExport).path())!, "utf8");
  expect(markdown).toContain("₹80,000");
  expect(markdown).toContain("Trigger below 10 units");
  expect(markdown).toContain("Only Admin users can delete products");
  await page.getByRole("button", { name: "Document preview" }).click();
  await expect(page.getByRole("article", { name: "Project brief" })).toContainText("Trigger below 10 units");
  await page.emulateMedia({ media: "print" });
  expect((await page.pdf()).subarray(0, 4).toString()).toBe("%PDF");
});
