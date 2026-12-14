import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { auditSupported } from "../dependency-fixtures";
import { decision, extraction } from "../fixtures";
import { inventory107, inventory107Extraction } from "../inventory107-fixture";

test("completes inventory107 with 7 natural answers, zero duplicate or optional confirmations, refresh recovery, and exports", async ({ page }) => {
  let extractions = 0;
  let audits = 0;
  const api = createApi({
    guard() {},
    secret: () => "round3-hotfix-e2e",
    provider: () => ({
      extract: async (_messages, _signal, operation) => {
        if (operation === "clarify") return { ...extraction([]), isProjectRequest: false };
        extractions++;
        return inventory107Extraction;
      },
      audit: async (messages) => {
        audits++;
        // Simulate Gemini returning not_verified on the 1-word "admin" recipient audit
        const payload = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
        const base = await auditSupported(messages);
        return {
          decisions: base.decisions.map((item) => {
            const match = payload.decisions.find(({ id }) => id === item.id);
            return match && item.id.includes("alert-recipients")
              ? { ...item, verdict: "not_verified" as const, issue: "insufficient_evidence" as const, explanation: "Single-word answer." }
              : item;
          }),
        };
      },
    }),
  });

  for (const endpoint of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${endpoint}`, async (route) => {
      const request = route.request();
      const response = await api[endpoint](new Request(request.url(), {
        method: "POST",
        headers: request.headers(),
        body: request.postData(),
      }));
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      });
    });
  }

  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const answer = async (pattern: RegExp, text: string) => {
    const card = page.locator("article.question").filter({ has: page.getByRole("heading", { name: pattern }) });
    await expect(card).toHaveCount(1);
    await card.getByRole("button", { name: "Add client answer" }).click();
    await card.getByRole("textbox", { name: "Client answer" }).fill(text);
    await card.getByRole("button", { name: "Update brief" }).click();
    await expect(page.locator(".workspace-feedback[tabindex='-1']")).toContainText("Decision resolved");
  };

  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(inventory107);
  await page.getByRole("button", { name: "Analyse Request" }).click();

  await page.getByLabel("Save this project in this tab").check();
  await tab("Questions").click();

  // Verify no optional-feature or future-scope confirmation questions exist
  await expect(page.locator("article.question")).not.toContainText([/barcode/i]);
  await expect(page.locator("article.question")).not.toContainText([/supplier/i]);

  await answer(/allowed to delete products/i, "admin");
  await answer(/project budget/i, "80000");
  await answer(/delivery date/i, "10 march");
  await answer(/stock level/i, "below 10");
  await answer(/fields are required/i, "Name, SKU, price, quantity, category");
  await answer(/receive low-stock alerts/i, "admin");
  await answer(/low-stock alerts be delivered/i, "email");

  // No open questions, no duplicate "Could you confirm" question
  await expect(page.locator("article.question").filter({ hasText: "Open" })).toHaveCount(0);
  await expect(page.getByText(/Could you confirm this project detail/i)).toHaveCount(0);
  await expect(page.locator(".recorded-answers li")).toHaveCount(7);
  await expect(page.locator(".sidebar-summary strong")).toHaveText("100%");

  // Reload and confirm browser tab recovery preserves everything
  await page.reload();
  await expect(page.locator(".sidebar-summary strong")).toHaveText("100%");
  await tab("Questions").click();
  await expect(page.locator(".recorded-answers li")).toHaveCount(7);
  await expect(page.locator("article.question").filter({ hasText: "Open" })).toHaveCount(0);

  // Check Dependencies, Conflicts, Checklist, History
  await tab("Conflicts").click();
  await expect(page.getByText("No open conflicts.")).toBeVisible();

  await tab("Dependencies").click();
  await expect(page.getByText(/blocked/i)).not.toContainText(["1 blocked"]);

  await tab("Checklist").click();
  await expect(page.getByLabel("Optional features")).toContainText(/Barcode scanning/i);
  await expect(page.getByLabel("Future considerations")).toContainText(/supplier management/i);
  await expect(page.getByLabel("Mandatory deliverables")).not.toContainText(/barcode|supplier|online payments/i);

  await tab("History").click();
  await expect(page.locator(".revision-list li")).toHaveCount(8);

  // Markdown download, preview, and PDF export
  await tab("Edit brief").click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  const markdown = await readFile((await (await downloadPromise).path())!, "utf8");
  expect(markdown).toContain("₹80,000");
  expect(markdown).toContain("10 March 2027");
  expect(markdown).toContain("Only Admin users can delete products");
  expect(markdown).toContain("Low-stock threshold: Trigger below 10.");
  expect(markdown).toContain("Recipients for low-stock alerts: Admin");
  expect(markdown).toContain("Delivery channels for low-stock alerts: Email");
  expect(markdown).toContain("## Optional features");
  expect(markdown).toContain("## Future scope");

  await page.getByRole("button", { name: "Document preview" }).click();
  await expect(page.getByRole("article", { name: "Project brief" })).toContainText("Recipients for low-stock alerts: Admin");
  await page.emulateMedia({ media: "print" });
  expect((await page.pdf()).subarray(0, 4).toString()).toBe("%PDF");

  expect([extractions, audits]).toEqual([1, 1]);
});

test("decomposes grouped compound inventory extraction into all 7 questions and resolves cleanly in UI", async ({ page }) => {
  const compound = "The application must allow staff to add, update and delete products, track stock levels and send low-stock alerts";
  const restriction = "Only Admin users can delete products";
  const groupedExtraction = extraction([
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
  const api = createApi({
    guard() {},
    secret: () => "round3-grouped-e2e",
    provider: () => ({
      extract: async (_messages, _signal, operation) =>
        operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : groupedExtraction,
      audit: auditSupported,
    }),
  });
  for (const endpoint of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${endpoint}`, async (route) => {
      const request = route.request();
      const response = await api[endpoint](new Request(request.url(), {
        method: "POST", headers: request.headers(), body: request.postData(),
      }));
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
  }
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(inventory107);
  await page.getByRole("button", { name: "Analyse Request" }).click();

  await tab("Questions").click();
  await expect(page.locator("article.question").filter({ hasText: "Open" })).toHaveCount(7);
  await tab("Checklist").click();
  await expect(page.getByLabel("Mandatory deliverables")).toContainText(/track stock levels/i);
  await expect(page.getByLabel("Mandatory deliverables")).toContainText(/send low-stock alerts/i);
});
