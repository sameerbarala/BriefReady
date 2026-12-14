import { expect, test } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { AppError } from "../../lib/server/errors";
import { auditSupported } from "../dependency-fixtures";
import { decision, demoRequest, extraction, websiteExtraction } from "../fixtures";
import { inventory107, inventory107Extraction } from "../inventory107-fixture";

test("recovers initial verification after refresh without extracting again", async ({ page }) => {
  let extractions = 0;
  let audits = 0;
  const api = createApi({ guard() {}, secret: () => "fictional-106-browser", provider: () => ({
    extract: async () => { extractions++; return websiteExtraction; },
    audit: async (messages) => {
      if (++audits === 1) throw new AppError("provider_rate_limit", 429, "Provider limit.", true);
      return auditSupported(messages);
    },
  }) });
  for (const endpoint of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${endpoint}`, async (route) => {
      const request = route.request();
      const response = await api[endpoint](new Request(request.url(), {
        method: "POST", headers: request.headers(), body: request.postData(),
      }));
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
  }
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(demoRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  const retry = page.getByRole("button", { name: "Retry request verification" });
  await expect(retry).toBeEnabled();
  await expect(page.getByText(/Requirements were extracted and are saved/)).toBeVisible();
  await page.getByRole("tab", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("progressbar", { name: "Provisional project readiness" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);
  await page.getByLabel("Save this project in this tab").check();
  await page.reload();
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(page.getByText("Request verification finished. Check Evidence audit for the results.")).toBeVisible();
  await expect(retry).toHaveCount(0);
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /five-page website/i })).toBeVisible();
  await page.getByRole("tab", { name: "History", exact: true }).click();
  await expect(page.locator(".revision-list li").first()).toContainText("Request verification");
  expect([extractions, audits]).toEqual([1, 2]);
});

test("recovers a pending answer and rejects a stale verification response after refresh", async ({ page }) => {
  let extractions = 0;
  let audits = 0;
  const freeFormRecipient = "Route low-stock notices to the primary store ops team.";
  let stale: { status: number; headers: Record<string, string>; body: string } | undefined;
  const api = createApi({ guard() {}, secret: () => "inventory-recovery-fixture", provider: () => ({
    extract: async (_messages, _signal, operation) => {
      extractions++;
      if (operation === "clarify") {
        return extraction([decision("coverage-alert-recipients", "features", "Low-stock alert recipients: primary store ops team", freeFormRecipient, {
          status: "confirmed", intent: "required", evidence: [{ sourceId: "answer-2", quote: freeFormRecipient, occurrence: null }],
        })]);
      }
      return inventory107Extraction;
    },
    audit: async (messages) => {
      if (++audits === 2) throw new AppError("provider_overload", 503, "Fictional outage.");
      return auditSupported(messages);
    },
  }) });
  for (const endpoint of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${endpoint}`, async (route) => {
      const request = route.request();
      const submission = request.postDataJSON();
      if (endpoint === "clarify" && submission.answer === "email" && stale) {
        const old = stale;
        stale = undefined;
        await route.fulfill(old);
        return;
      }
      const response = await api[endpoint](new Request(request.url(), {
        method: "POST", headers: request.headers(), body: request.postData(),
      }));
      const reply = { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
      if (submission.answer === freeFormRecipient) stale = reply;
      await route.fulfill(reply);
    });
  }
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const answer = async (pattern: RegExp, text: string) => {
    const card = page.locator("article.question").filter({ has: page.getByRole("heading", { name: pattern }) });
    await card.getByRole("button", { name: "Add client answer" }).click();
    await card.getByRole("textbox", { name: "Client answer" }).fill(text);
    await card.getByRole("button", { name: "Update brief" }).click();
  };
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(inventory107);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab("Questions").click();
  await page.getByLabel("Save this project in this tab").check();
  await answer(/fields are required/i, "Name, SKU, price, quantity, category");
  await expect(page.getByText(/Decision resolved/)).toBeVisible();
  await answer(/receive low-stock/i, freeFormRecipient);
  const retry = page.locator(".recorded-answers").getByRole("button", { name: "Retry verification", exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry request verification" })).toHaveCount(0);
  await page.reload();
  await tab("Questions").click();
  await retry.click();
  await expect(page.getByText("Verification complete. The recorded answer has been applied.")).toBeVisible();
  await page.reload();
  await tab("Questions").click();
  await expect(retry).toHaveCount(0);
  const recipient = page.locator(".recorded-answers li").filter({ hasText: freeFormRecipient });
  await expect(recipient).toContainText("Resolved");
  await answer(/alerts be delivered/i, "email");
  await expect(page.getByText(/response for an older project revision was ignored/i)).toBeVisible();
  await expect(recipient).toContainText("Resolved");
  await expect(retry).toHaveCount(0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator(".recorded-answers li").last()).toContainText("email");
  await expect(page.locator(".recorded-answers li").last()).toContainText("Resolved");
  expect([extractions, audits]).toEqual([2, 3]);
});
