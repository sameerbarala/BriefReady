import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { analysisSchema, type AnalysisResult } from "../../lib/models";
import { decisionTopic } from "../../lib/decisions";
import { bakeryAnswer, bakeryRequest, judgeCases } from "../judge-cases";
import { evaluateJudgeCase } from "../judge-eval";
import { demoRequest, websiteExtraction } from "../fixtures";

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const editor = (page: Page) => page.getByRole("textbox", { name: "Brief Markdown" });
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
const auditReport = process.env.BRIEFREADY_JUDGE_BROWSER_REPORT;
const axePath = process.env.BRIEFREADY_AXE_PATH;
type AxeWindow = Window & { axe: { run(): Promise<{ violations: { id: string; nodes: unknown[] }[] }> } };

test("paste, no-overflow at six widths, keyboard, privacy and reduced motion", async ({ page, context }, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Privacy" })).toBeVisible();
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByText(/doesn’t save drafts/)).toBeVisible();
  const audit = async (state: string) => {
    if (!axePath) return;
    await page.addScriptTag({ path: axePath });
    const violations = await page.evaluate(async () => (await (window as unknown as AxeWindow).axe.run()).violations
      .map(({ id, nodes }) => ({ id, affected: nodes.length })));
    await info.attach(state + " axe", { body: JSON.stringify(violations), contentType: "application/json" });
    expect.soft(violations, state).toEqual([]);
  };
  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await audit("landing at 320px");
  await page.locator("#privacy").getByRole("link", { name: "Open workspace" }).click();
  await audit("intake at 320px");
  await page.evaluate((text) => navigator.clipboard.writeText(text), demoRequest);
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await expect(page.getByLabel("Client request", { exact: true })).toHaveValue(demoRequest);
  await expect(page.getByLabel("Client request", { exact: true })).toBeFocused();

  const api = createApi({ guard: () => {}, secret: () => "browser-audit", provider: () => ({ extract: async () => websiteExtraction }) });
  await page.route("**/api/analyse", async (route) => {
    const response = await api.analyse(new Request(route.request().url(), {
      method: "POST", body: route.request().postData(), headers: { "Content-Type": "application/json" },
    }));
    await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
  });
  await page.getByRole("button", { name: "Analyse Request" }).focus();
  await page.keyboard.press("Enter");
  await expect(tab(page, "Requirements")).toBeVisible();
  await audit("requirements at 320px");
  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const label of ["Requirements", "Scope risks", "Checklist", "Questions", "Edit brief"]) {
      await tab(page, label).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px ${label}`).toBeLessThanOrEqual(width);
    }
  }
  await tab(page, "Requirements").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "Scope risks")).toBeFocused();
  const outline = await tab(page, "Scope risks").evaluate((node) => ({
    width: parseFloat(getComputedStyle(node).outlineWidth), style: getComputedStyle(node).outlineStyle,
  }));
  expect(outline.width).toBeGreaterThan(0);
  expect(outline.style).not.toBe("none");
  await tab(page, "Questions").click();
  await audit("questions at 320px");
  await tab(page, "Edit brief").click();
  await audit("editor at 320px");
});

test("cancel and clarification failures keep existing analysis and prevent duplicate submissions", async ({ page }) => {
  const api = createApi({ guard: () => {}, secret: () => "browser-audit", provider: () => ({ extract: async () => websiteExtraction }) });
  await page.route("**/api/analyse", async (route) => {
    const response = await api.analyse(new Request(route.request().url(), { method: "POST", body: route.request().postData(),
      headers: { "Content-Type": "application/json" } }));
    await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
  });
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(demoRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab(page, "Edit brief").click();
  await editor(page).fill("# Keep this edit");
  await tab(page, "Checklist").click();
  await page.getByRole("checkbox", { name: "five-page website" }).check();
  await tab(page, "Questions").click();
  const question = page.locator("article.question").filter({ hasText: "What date should the website launch?" });
  await question.getByRole("button", { name: "Add client answer" }).click();
  const answer = page.getByLabel("Client answer", { exact: true });
  await answer.fill("Please launch in January.");
  let attempts = 0;
  let release!: () => void;
  const providerDelay = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/clarify", async (route) => {
    attempts++;
    await providerDelay;
    await route.fulfill({ status: 503, json: { error: { message: "Temporarily unavailable." } } }).catch(() => undefined);
  });
  const update = page.getByRole("button", { name: "Update brief" });
  await update.click();
  await expect(update).toBeDisabled();
  await expect.poll(() => attempts).toBe(1);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("cancelled");
  await expect(answer).toHaveValue("Please launch in January.");
  release();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Temporarily unavailable.");
  await expect(answer).toHaveValue("Please launch in January.");
  expect(attempts).toBe(2);
  await tab(page, "Checklist").click();
  await expect(page.getByRole("checkbox", { name: "five-page website" })).toBeChecked();
  await tab(page, "Edit brief").click();
  await expect(editor(page)).toHaveValue("# Keep this edit");
});

test("live bakery judge workflow and updated clipboard, Markdown and PDF", async ({ page, context }, info) => {
  test.skip(!auditReport || info.project.name !== "desktop", "Opt-in only, with production GroqCloud server configured.");
  test.setTimeout(110_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const events: object[] = [];
  const record = async (operation: string, started: number, response: Awaited<ReturnType<Page["waitForResponse"]>>) => {
    const json = await response.json();
    const { state, ...result } = json;
    void state;
    events.push({ operation, code: response.status(), ms: Date.now() - started, result });
    await writeFile(auditReport!, JSON.stringify(events, null, 2));
    expect(response.ok(), JSON.stringify(json.error ?? {})).toBe(true);
    return analysisSchema.parse(json);
  };
  await page.goto("/");
  await page.getByRole("link", { name: "Analyse a Request" }).click();
  await expect(page.getByText(/sends requests and answers to GroqCloud/)).toBeVisible();
  await page.evaluate((text) => navigator.clipboard.writeText(text), bakeryRequest);
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  const analyseResponse = page.waitForResponse((response) => response.url().endsWith("/api/analyse"), { timeout: 46_000 });
  let started = Date.now();
  await page.getByRole("button", { name: "Analyse Request" }).click();
  const before = await record("analyse", started, await analyseResponse);
  const delivery = (result: AnalysisResult) => result.requirements.filter((row) => decisionTopic(row)?.id === "delivery");
  const scenario = judgeCases.find(({ id }) => id === "bakery-acceptance")!;
  const metrics = evaluateJudgeCase(scenario, before);
  events.push({ metrics });
  await writeFile(auditReport!, JSON.stringify(events, null, 2));
  expect.soft(metrics.missedFacts).toEqual([]);
  expect.soft(metrics.missedMissing).toEqual([]);
  expect.soft(before.requirements.filter(({ category, evidence }) => category === "design" &&
    evidence.some(({ quote }) => /modern|premium/i.test(quote)))).toHaveLength(1);
  expect.soft(delivery(before)).toHaveLength(1);
  const ids = new Set(delivery(before).map(({ id }) => id));
  expect.soft(before.risks.filter(({ requirementIds }) => requirementIds.some((id) => ids.has(id)))).toHaveLength(1);
  expect.soft(before.questions.filter(({ requirementId }) => ids.has(requirementId))).toHaveLength(1);
  await tab(page, "Requirements").click();
  await page.getByRole("button", { name: /5-page website.*Original request/ }).first().click();
  await expect(page.locator("#source-pane mark").first()).toContainText("5-page website");
  await expect(page.getByLabel("Source content")).toHaveText(bakeryRequest);
  await tab(page, "Scope risks").click();
  await expect(page.getByRole("heading", { name: /Timeline.*Delivery date/i })).toBeVisible();
  await tab(page, "Checklist").click();
  const item = page.getByRole("checkbox", { name: /5-page website/i }).first();
  await item.check();
  expect.soft(before.deliverables.some(({ description }) => /form/i.test(description))).toBe(true);
  expect.soft(before.deliverables.some(({ description }) => /gallery/i.test(description))).toBe(true);
  expect.soft(before.deliverables.some(({ description }) => /payment/i.test(description))).toBe(false);
  await tab(page, "Edit brief").click();
  await editor(page).fill("# Bakery working draft\n\nKeep the owner's editorial note.");
  await tab(page, "Questions").click();
  const dateQuestion = before.questions.find(({ status, requirementId }) => status === "open" && ids.has(requirementId))!;
  const question = page.locator("article.question").filter({ hasText: dateQuestion.text });
  await question.getByRole("button", { name: /^Copy question:/ }).click();
  expect(await clipboard(page)).toContain(dateQuestion.text);
  await question.getByRole("button", { name: "Add client answer" }).click();
  await page.getByLabel("Client answer", { exact: true }).fill(bakeryAnswer);
  const clarifyResponse = page.waitForResponse((response) => response.url().endsWith("/api/clarify"), { timeout: 46_000 });
  started = Date.now();
  await page.getByRole("button", { name: "Update brief" }).click();
  const after = await record("clarify", started, await clarifyResponse);
  expect.soft(after.clarifications.at(-1)?.outcome).toBe("resolved");
  expect.soft(delivery(after).map(({ status }) => status)).toEqual(["confirmed"]);
  expect.soft(after.questions.filter(({ status, requirementId }) => status === "open" && ids.has(requirementId))).toEqual([]);
  expect.soft(after.risks.filter(({ requirementIds }) => requirementIds.some((id) => ids.has(id)))).toEqual([]);
  const highImpact = ["scope", "deliverables", "timeline", "budget", "acceptance", "integrations"];
  const weight = ({ category }: AnalysisResult["requirements"][number]) => highImpact.includes(category) ? 3 : 2;
  const sum = (rows: AnalysisResult["requirements"]) => rows.reduce((total, row) => total + weight(row), 0);
  expect.soft(after.readiness.percentage).toBe(Math.round(100 * sum(after.requirements.filter(({ status }) => status === "confirmed")) / sum(after.requirements)));
  expect.soft(after.sources[0].text).toBe(bakeryRequest);
  expect.soft(after.sources.at(-1)?.text).toBe(bakeryAnswer);
  expect.soft(delivery(after)[0]?.evidence.map(({ sourceId }) => sourceId)).toEqual(expect.arrayContaining(["request", "answer-1"]));
  await tab(page, "Checklist").click();
  await expect(item).toBeChecked();
  await tab(page, "Edit brief").click();
  await expect(editor(page)).toHaveValue(/Keep the owner's editorial note/);
  await expect(page.getByText(/Updated draft available/)).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  await expect(editor(page)).toHaveValue(/20 December 2026/);
  await page.getByRole("button", { name: "Copy brief" }).click();
  expect(await clipboard(page)).toBe(after.brief.markdown);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  expect(await readFile((await (await download).path())!, "utf8")).toBe(after.brief.markdown);
  await page.getByRole("button", { name: "Document preview" }).click();
  await expect(page.getByRole("article", { name: "Project brief" }).first()).toContainText("20 December 2026");
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  events.push({ browserChecks: "Manual edits, checklist, copy, Markdown content, preview and Chromium PDF verified" });
  await writeFile(auditReport!, JSON.stringify(events, null, 2));
});
