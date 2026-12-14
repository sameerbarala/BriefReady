import { expect, test, type Page } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { auditSupported } from "../dependency-fixtures";
import { travel91, travel91Extraction } from "../master91-fixture";

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

async function capture(page: Page, name: string) {
  const output = process.env.BRIEFREADY_91_VISUAL_DIR;
  if (!output) return;
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
}

async function analyseTravel(page: Page) {
  const api = createApi({ secret: () => "fictional-91-browser", guard: () => {},
    provider: () => ({ extract: async () => travel91Extraction, audit: auditSupported }) });
  for (const route of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${route}`, async (r) => {
      const response = await api[route](new Request(r.request().url(), {
        method: "POST", body: r.request().postData(), headers: { "Content-Type": "application/json" },
      }));
      await r.fulfill({ status: response.status, json: await response.json() });
    });
  }
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(travel91);
  await page.getByRole("button", { name: "Analyse Request" }).click();
}

test("separates quality, future and optional scope and opens exact evidence", async ({ page }, info) => {
  await analyseTravel(page);
  await tab(page, "Checklist").click();
  const mandatory = page.getByRole("region", { name: "Mandatory deliverables" });
  await expect(mandatory.getByRole("checkbox")).toHaveCount(3);
  await expect(mandatory.getByRole("checkbox", { name: "Implement destination gallery" })).toBeVisible();
  const quality = page.getByRole("region", { name: "Required quality checks" });
  const responsive = quality.getByRole("checkbox", { name: /website must be mobile responsive/i });
  await responsive.check();
  const future = page.getByRole("region", { name: "Future considerations" });
  await expect(future.getByText(/customer loyalty programme/i).first()).toBeVisible();
  await expect(future.getByRole("checkbox")).toHaveCount(0);
  const optional = page.getByRole("region", { name: "Optional features" });
  await expect(optional.getByText(/multilingual interface/i).first()).toBeVisible();
  await expect(optional.getByRole("checkbox")).toHaveCount(0);
  await capture(page, `${info.project.name}-checklist`);
  await quality.getByRole("button", { name: /mobile responsive.*Original request/i }).click();
  const inspector = page.getByRole("complementary", { name: "Evidence inspector" });
  await expect(inspector.locator("mark")).toHaveText("The website must be mobile responsive");
  await inspector.getByRole("button", { name: "Close evidence inspector" }).click();
  await page.getByRole("checkbox", { name: "Save this project in this tab" }).check();
  await page.reload();
  await tab(page, "Checklist").click();
  await expect(responsive).toBeChecked();
  await tab(page, "Questions").click();
  await expect(page.getByRole("tabpanel").getByText(/loyalty/i)).toHaveCount(0);
  await tab(page, "Scope risks").click();
  await expect(page.getByRole("tabpanel").getByText(/loyalty/i)).toHaveCount(0);
  await tab(page, "Requirements").click();
  const empty = page.getByRole("region", { name: "missing requirements" }).locator("article").filter({ hasText: "Page names and structure" });
  await expect(empty).toHaveCount(1);
  await expect(empty.getByRole("button", { name: "Hide details" })).toHaveCount(0);
});

test("enables version comparison after one independently resolved conflict", async ({ page }, info) => {
  await analyseTravel(page);
  await tab(page, "History").click();
  await expect(page.getByRole("heading", { name: "Only one version so far" })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await capture(page, `${info.project.name}-history-single`);
  await tab(page, "Conflicts").click();
  const unresolved = page.locator("article.conflict-review");
  await expect(unresolved).toHaveCount(2);
  const budget = unresolved.filter({ hasText: "₹40,000" });
  const alternative = budget.locator("li").filter({ hasText: "₹40,000" });
  await alternative.getByRole("button", { name: "Select this commitment" }).click();
  await budget.getByRole("button", { name: "Confirm choice" }).click();
  await expect(unresolved).toHaveCount(1);
  await expect(unresolved.first()).toContainText("15 February 2027");
  await tab(page, "History").click();
  await expect(page.getByRole("table", { name: "Decision changes from version 1 to version 2" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("₹40,000");
  await capture(page, `${info.project.name}-history-comparison`);
});
