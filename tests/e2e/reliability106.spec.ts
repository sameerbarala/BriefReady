import { expect, test } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { AppError } from "../../lib/server/errors";
import { auditSupported } from "../dependency-fixtures";
import { demoRequest, websiteExtraction } from "../fixtures";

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
