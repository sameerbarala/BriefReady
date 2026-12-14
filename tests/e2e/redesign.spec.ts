import { expect, test, type Page } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { STORAGE_KEY } from "../../lib/history";
import { samples } from "../../lib/samples";
import { auditSupported } from "../dependency-fixtures";
import { demoRequest, websiteExtraction } from "../fixtures";

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const requestField = (page: Page) => page.getByLabel("Client request", { exact: true });
const longTitle = `Requirement ${"detail".repeat(32)}`;
const analyse = (page: Page) => page.getByRole("button", { name: "Analyse Request", exact: true });

async function fixtureAnalysis(page: Page, withLongTitle = false) {
  const api = createApi({
    secret: () => "fixture-redesign", guard: () => {},
    provider: () => ({ extract: async () => websiteExtraction, audit: auditSupported }),
  });
  await page.route("**/api/analyse", async (route) => {
    const response = await api.analyse(new Request(route.request().url(), {
      method: "POST", body: route.request().postData(), headers: { "Content-Type": "application/json" },
    }));
    const json = await response.json();
    if (withLongTitle && response.ok) json.requirements[0].description = longTitle;
    await route.fulfill({ status: response.status, json });
  });
}

test("sample intake leads to real submission and overview uses the returned project", async ({ page }) => {
  await fixtureAnalysis(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Try an example" }).click();
  await expect(requestField(page)).toHaveValue(samples[0].request);
  await expect(tab(page, "Overview")).toHaveCount(0);
  await requestField(page).fill(demoRequest);
  const posted = page.waitForRequest((request) => request.url().endsWith("/api/analyse"));
  await analyse(page).click();
  expect((await posted).postDataJSON()).toEqual({ request: demoRequest });
  await tab(page, "Overview").click();
  await expect(page.getByRole("heading", { name: "Workspace overview" })).toBeVisible();
  await expect(page.getByRole("button", { name: /current brief version 1/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /deliverables completed 0/i })).toBeVisible();
  await page.getByRole("button", { name: "Review open client questions" }).click();
  await expect(tab(page, "Questions")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Client questions", exact: true })).toBeVisible();
});

test("requirement search, evidence focus and dismissal work on desktop and mobile", async ({ page }) => {
  await fixtureAnalysis(page);
  await page.goto("/workspace");
  await requestField(page).fill(demoRequest);
  await analyse(page).click();
  const search = page.getByRole("searchbox", { name: "Search requirements" });
  await search.fill("five-page");
  await expect(page.getByRole("tabpanel").getByRole("status")).toHaveText(/1 of \d+ decisions/);
  await expect(page.getByRole("heading", { name: "Contact form", exact: true })).toHaveCount(0);
  const row = page.locator("article.decision").filter({ hasText: /five-page website/i });
  await row.getByRole("button", { name: "Hide details" }).click();
  await expect(row.getByRole("button", { name: /five-page website.*Original request/i })).toBeHidden();
  await row.getByRole("button", { name: "Show details" }).click();
  const quote = row.getByRole("button", { name: /five-page website.*Original request/i });
  await quote.click();
  const inspector = page.getByRole("complementary", { name: "Evidence inspector" });
  await expect(inspector).toBeFocused();
  await expect(inspector.getByRole("combobox", { name: "Source" })).toHaveValue("request");
  await expect(inspector.locator("mark")).toHaveText("five-page website");
  await expect(inspector.getByLabel("Source content")).toHaveText(demoRequest);
  await page.keyboard.press("Escape");
  await expect(inspector).toBeHidden();
  await expect(quote).toBeFocused();
  await quote.click();
  await inspector.getByRole("button", { name: "Return to requirement" }).click();
  await expect(row).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("malformed and rate-limited responses keep the intake available for retry", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/analyse", (route) => route.fulfill({ status: 429, json: {} }), { times: 1 });
  await page.goto("/workspace");
  await requestField(page).fill(demoRequest);
  await analyse(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Too many requests");
  await expect(page.getByRole("timer")).toHaveCount(0);
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeEnabled();
  await expect(requestField(page)).toHaveValue(demoRequest);
  await page.route("**/api/analyse", (route) => route.fulfill({
    status: 429, headers: { "Retry-After": "60" }, json: {},
  }), { times: 1 });
  await retry.click();
  await expect(page.getByRole("timer")).toHaveText("Try again in 1m.");
  await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeDisabled();
  await page.clock.fastForward(60_000);
  await expect(requestField(page)).toHaveValue(demoRequest);
  await page.route("**/api/analyse", (route) => route.fulfill({ json: { unexpected: true } }), { times: 1 });
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("incomplete result");
  await expect(requestField(page)).toHaveValue(demoRequest);
  await fixtureAnalysis(page);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(tab(page, "Requirements")).toBeVisible();
});

test("expired clarification keeps a recovered draft accessible and disabling recovery clears storage", async ({ page }) => {
  await fixtureAnalysis(page);
  await page.route("**/api/clarify", async (route) => {
    const received = route.request().postDataJSON();
    expect(typeof received.state).toBe("string");
    await route.fulfill({ status: 400, json: { error: { message: "This session has expired. Analyse the request again to continue." } } });
  });
  await page.goto("/workspace");
  await requestField(page).fill(demoRequest);
  await analyse(page).click();
  const recovery = page.getByRole("checkbox", { name: "Save this project in this tab" });
  await recovery.check();
  await tab(page, "Edit brief").click();
  const draft = "# Client work\n\nManual note to preserve";
  await page.getByRole("textbox", { name: "Brief Markdown" }).fill(draft);
  await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toContain("Manual note to preserve");
  await page.reload();
  await tab(page, "Questions").click();
  const question = page.locator("article.question").filter({ hasText: "What date should the website launch?" });
  await question.getByRole("button", { name: "Add client answer" }).click();
  await page.getByLabel("Client answer", { exact: true }).fill("Please launch on 15 January 2027.");
  await question.getByRole("button", { name: "Update brief" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("session has expired");
  await tab(page, "Edit brief").click();
  await expect(page.getByRole("textbox", { name: "Brief Markdown" })).toHaveValue(draft);
  await recovery.uncheck();
  await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
  await page.reload();
  await expect(requestField(page)).toBeVisible();
  await expect(tab(page, "Edit brief")).toHaveCount(0);
});

test("all workspace views fit supported widths with long source text and titles", async ({ page }) => {
  await fixtureAnalysis(page, true);
  await page.goto("/workspace");
  const raw = demoRequest + "\n" + "context".repeat(180);
  await requestField(page).fill(raw);
  await analyse(page).click();
  await expect(tab(page, "Requirements")).toBeVisible();
  await expect(page.getByRole("heading", { name: longTitle, exact: true })).toBeVisible();
  const labels = ["Overview", "Requirements", "Scope risks", "Checklist", "Questions", "Evidence audit", "Dependencies", "Conflicts", "Edit brief", "History"];
  for (const width of [320, 375, 390, 768, 1024, 1280, 1440, 1680]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of labels) {
      await tab(page, name).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px ${name}`).toBeLessThanOrEqual(width);
    }
    if (width <= 768) {
      await page.getByRole("combobox", { name: "View", exact: true }).selectOption("requirements");
      await expect(tab(page, "Requirements")).toHaveAttribute("aria-selected", "true");
    }
  }
  await tab(page, "Requirements").click();
  await page.getByRole("button", { name: /five-page website.*Original request/i }).first().click();
  const source = page.getByLabel("Source content");
  await expect(source).toContainText("context".repeat(180));
  expect(await source.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(await source.evaluate((element) => element.clientWidth));
});
