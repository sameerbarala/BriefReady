import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import type { AuditMessages } from "../../lib/server/semantic-audit";
import { AppError } from "../../lib/server/errors";
import { shopAnswers, shopDeadline, shopExtraction, shopRequest } from "../clarification-fixtures";
import { inventoryFixture } from "../coverage-cases";
import { auditSupported, dependencyInitial, dependencyRequest, fieldsAnswer, fieldsExtraction } from "../dependency-fixtures";
import { decision, demoRequest, extraction, launchAnswer, launchExtraction, websiteExtraction } from "../fixtures";

import { travelExtraction, travelFieldPatch, travelFields, travelRequest, travelRouting, travelRoutingPatch } from "../reconciliation-fixtures";

async function fixtureProvider(page: Page, failFirst = false, initial = websiteExtraction, clarification: typeof launchExtraction | ((key: string) => typeof launchExtraction) = launchExtraction,
  audit?: (messages: AuditMessages, signal: AbortSignal) => Promise<unknown>) {
  let calls = 0;
  const api = createApi({
    secret: () => "playwright-test-secret",
    guard: () => {},
    provider: () => ({ audit, extract: async (messages) => {
      calls += 1;
      if (failFirst && calls <= 2) throw new AppError("provider_failure", 502, "The analysis provider is temporarily unavailable.", true);
      const targetKey = JSON.parse(messages[1].content).clarificationContext?.targetKey;
      return targetKey ? typeof clarification === "function" ? clarification(targetKey) : clarification : initial;
    } }),
  });
  for (const endpoint of ["analyse", "clarify"] as const) {
    await page.route(`**/api/${endpoint}`, async (route) => {
      const browserRequest = route.request();
      const response = await api[endpoint](new Request(browserRequest.url(), {
        method: "POST", body: browserRequest.postData(), headers: { "Content-Type": "application/json" },
      }));
      await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
    });
  }
}

async function analyse(page: Page) {
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(demoRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await expect(page.getByRole("heading", { name: "Requirements", exact: true })).toBeVisible();
}

test("landing, intake, classifications, highlighting and checklist", async ({ page }) => {
  await fixtureProvider(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Turn vague requests into clear project briefs." })).toBeVisible();
  await expect(page.getByText("EXAMPLE ANALYSIS")).toBeVisible();
  await page.getByRole("link", { name: "Analyse a Request" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.getByRole("button", { name: "Graphic design" }).click();
  await expect(page.getByLabel("Client request", { exact: true })).toHaveValue(/brand sheet/);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Enter a client request");
  await analyse(page);
  for (const status of ["confirmed", "unclear", "missing"]) {
    await expect(page.getByRole("region", { name: `${status} requirements` })).toBeVisible();
  }
  await page.getByRole("button", { name: /five-page website.*Original request/ }).click();
  await expect(page.locator("#source-pane mark")).toHaveText("five-page website");
  await expect(page.getByLabel("Source content")).toHaveText(demoRequest);
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  const checkbox = page.getByRole("checkbox", { name: "five-page website" });
  await checkbox.check();
  await page.getByRole("tab", { name: "Scope risks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Timeline · Launch deadline" })).toBeVisible();
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  await expect(checkbox).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("clarification preserves manual edits, updates source and exports a brief", async ({ page }) => {
  await fixtureProvider(page);
  await analyse(page);
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "20");
  await page.getByRole("tab", { name: "Edit brief" }).click();
  const editor = page.getByRole("textbox", { name: "Brief Markdown" });
  await editor.fill("# My working brief");
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  const deadline = page.locator("article.question").filter({ hasText: "What date should the website launch?" });
  await deadline.getByRole("button", { name: "Add client answer" }).click();
  await page.getByLabel("Client answer", { exact: true }).fill(launchAnswer);
  await page.getByRole("button", { name: "Update brief" }).click();
  await expect(deadline.getByText("Resolved", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "32");
  await page.getByRole("tab", { name: "Requirements", exact: true }).click();
  await page.getByRole("button", { name: /launch on 15 January 2027.*Client answer 1/ }).click();
  await expect(page.locator("#source-pane mark")).toHaveText("launch on 15 January 2027");
  await expect(page.getByRole("combobox", { name: "Source" })).toHaveValue("answer-1");
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await expect(editor).toHaveValue("# My working brief");
  await expect(page.getByText(/Updated draft available/)).toBeVisible();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  await expect(editor).toHaveValue("# My working brief");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  await expect(editor).toHaveValue(/15 January 2027/);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  expect((await downloaded).suggestedFilename()).toBe("briefready-project-brief.md");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-brief")).toBeVisible();
  await expect(page.locator(".print-brief")).toContainText("15 January 2027");
  await expect(page.getByLabel("Client request", { exact: true })).toBeHidden();
});

test("recovers from a provider error without losing the input", async ({ page }) => {
  await fixtureProvider(page, true);
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(demoRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("temporarily unavailable");
  await expect(page.getByLabel("Client request", { exact: true })).toHaveValue(demoRequest);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Requirements", exact: true })).toBeVisible();
});

test("copies brief, checklist and client questions with clipboard permission", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await fixtureProvider(page);
  await analyse(page);
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await page.getByRole("button", { name: "Copy brief" }).click();
  await expect(page.getByRole("status")).toContainText("Brief copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("## Project overview");
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  await page.getByRole("button", { name: "Copy open questions" }).click();
  await expect(page.getByRole("status")).toContainText("Client message copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("What date should the website launch?");
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  await page.getByRole("checkbox", { name: "five-page website" }).check();
  await page.getByRole("button", { name: "Copy checklist" }).click();
  await expect(page.getByRole("status")).toContainText("Checklist copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("- [x] five-page website");
});

test("filters decisions and supports keyboard navigation across responsive layouts", async ({ page }) => {
  await fixtureProvider(page);
  await analyse(page);
  await page.getByRole("button", { name: /^missing /i }).click();
  await expect(page.getByRole("region", { name: "confirmed requirements" })).toBeHidden();
  await expect(page.getByRole("region", { name: "missing requirements" })).toBeVisible();
  const requirements = page.getByRole("tab", { name: "Requirements" });
  await requirements.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Scope risks" })).toBeFocused();
  await page.getByRole("button", { name: "Review decision" }).first().click();
  await expect(page.locator(".decision-selected")).toBeFocused();
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await page.getByRole("button", { name: "Document preview" }).click();
  await expect(page.getByRole("heading", { name: "Project overview" })).toBeVisible();
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.getByRole("tab", { name: "Edit brief" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download Markdown" })).toBeVisible();
  }
});

test("resolves the budget and deadline separately without losing the edited draft or checklist", async ({ page }) => {
  await fixtureProvider(page, false, shopExtraction, extraction([]));
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(shopRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await expect(page.getByRole("heading", { name: "Requirements", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  const item = page.getByRole("checkbox", { name: "e-commerce website" });
  await item.check();
  await page.getByRole("tab", { name: "Edit brief", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Brief Markdown" });
  await editor.fill("# Keep my working brief");
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  const budget = page.locator("article.question").filter({ hasText: /₹60,000.*₹85,000/ });
  const deadline = page.locator("article.question").filter({ hasText: /15 February 2027.*28 February 2027/ });
  await budget.getByRole("button", { name: "Add client answer" }).click();
  await page.getByLabel("Client answer", { exact: true }).fill(shopAnswers[0]);
  await page.getByRole("button", { name: "Update brief" }).click();
  await expect(budget.getByText("Resolved", { exact: true })).toBeVisible();
  await expect(deadline.getByRole("button", { name: "Add client answer" })).toBeVisible();
  await deadline.getByRole("button", { name: "Add client answer" }).click();
  await page.getByLabel("Client answer", { exact: true }).fill(shopDeadline);
  await page.getByRole("button", { name: "Update brief" }).click();
  await expect(deadline.getByText("Resolved", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Requirements", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Source" })).toHaveValue("answer-2");
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  await expect(item).toBeChecked();
  await page.getByRole("tab", { name: "Edit brief", exact: true }).click();
  await expect(editor).toHaveValue("# Keep my working brief");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  await expect(editor).toHaveValue(/₹60,000[\s\S]*28 February 2027/);
  await expect(editor).not.toHaveValue(/₹85,000|15 February 2027/);
});

test("reviews audited scope and updates it after a client answer", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await fixtureProvider(page, false, websiteExtraction, launchExtraction, async (messages) => {
    const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
    return { decisions: decisions.map(({ id }) => id === "decision-contact-form"
      ? { id, verdict: "unsupported", issue: "unrelated_evidence", explanation: "This candidate requires manual review.", evidence: [0] }
      : { id, verdict: "supported", issue: "none", explanation: "The source supports the claim.", evidence: [0] }) };
  });
  await analyse(page);
  await page.getByRole("tab", { name: "Evidence audit" }).click();
  await page.getByRole("button", { name: /^Unsupported 1$/ }).click();
  await expect(page.getByText("This candidate requires manual review.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /contact form.*Original request/ }).click();
  await expect(page.locator("#source-pane mark")).toHaveText("a contact form");
  await page.getByRole("button", { name: "Review requirement" }).click();
  await expect(page.locator("#decision-contact-form")).toBeFocused();
  await page.getByRole("tab", { name: "Checklist" }).click();
  await expect(page.getByRole("checkbox", { name: /contact form/i })).toHaveCount(0);
  const pageCount = page.getByRole("checkbox", { name: "five-page website" });
  await pageCount.check();
  await page.getByRole("tab", { name: "Edit brief" }).click();
  const editor = page.getByRole("textbox", { name: "Brief Markdown" });
  const generated = await editor.inputValue();
  expect(generated).toContain("Extraction needs review");
  expect(generated).not.toContain("a contact form");
  await page.getByRole("button", { name: "Copy brief" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(generated);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  expect((await download).suggestedFilename()).toBe("briefready-project-brief.md");
  await editor.fill("# Manual scope notes");
  await page.getByRole("tab", { name: "Questions" }).click();
  const deadline = page.locator("article.question").filter({ hasText: "What date should the website launch?" });
  await deadline.getByRole("button", { name: "Add client answer" }).click();
  await page.getByLabel("Client answer", { exact: true }).fill(launchAnswer);
  await page.getByRole("button", { name: "Update brief" }).click();
  await expect(page.getByText(/Decision resolved/)).toBeVisible();
  await page.getByRole("tab", { name: "Evidence audit" }).click();
  await expect(page.getByRole("button", { name: /launch on 15 January 2027.*Client answer 1/ })).toBeVisible();
  await page.getByRole("tab", { name: "Checklist" }).click();
  await expect(pageCount).toBeChecked();
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await expect(editor).toHaveValue("# Manual scope notes");
});

test("keeps the workspace usable when semantic verification fails", async ({ page }) => {
  await fixtureProvider(page, false, websiteExtraction, launchExtraction, async () => {
    throw new AppError("provider_timeout", 504, "Synthetic provider timeout");
  });
  await analyse(page);
  await page.getByRole("tab", { name: "Evidence audit" }).click();
  await page.getByRole("button", { name: /^Not verified / }).click();
  await expect(page.getByText("Semantic verification is pending. The extracted requirements have been retained.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry request verification" })).toBeEnabled();
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await expect(page.getByLabel("Brief Markdown")).toHaveValue(/could not be semantically verified/i);
});

test("shows recovered inventory clauses consistently across the workspace", async ({ page }) => {
  await fixtureProvider(page, false, inventoryFixture, launchExtraction, async (messages) => {
    const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
    return { decisions: decisions.map(({ id }) => ({ id, verdict: "supported", issue: "none",
      explanation: "Grounded inventory fixture.", evidence: [0] })) };
  });
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Inventory audit (fictional)" }).click();
  await page.getByRole("button", { name: "Analyse Request" }).click();
  const confirmed = page.getByRole("region", { name: "confirmed requirements", exact: true });
  await expect(confirmed.getByRole("heading", { name: "Notify the manager only when stock falls below 10 units" })).toBeVisible();
  await expect(confirmed.getByText(/Maximum budget/)).toBeVisible();
  await page.getByRole("tab", { name: "Evidence audit" }).click();
  await expect(page.getByRole("button", { name: "Supported 8", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Notify the manager only when stock falls below 10 units.*Original request/i }).click();
  await expect(page.locator("#source-pane mark")).toHaveText("Notify the manager only when stock falls below 10 units");
  await page.getByRole("tab", { name: "Checklist" }).click();
  await expect(page.getByRole("tabpanel").getByRole("checkbox")).toHaveCount(4);
  await expect(page.getByRole("checkbox", { name: /barcode|payments|budget|colour-coded/i })).toHaveCount(0);
  await page.getByRole("tab", { name: "Questions" }).click();
  await expect(page.getByRole("tabpanel").getByText("When should the final work be delivered?", { exact: true })).toBeVisible();
  await expect(page.getByRole("tabpanel").getByText(/barcode|colour-coded/i)).toHaveCount(0);
  await page.getByRole("tab", { name: "Edit brief" }).click();
  const brief = page.getByRole("textbox", { name: "Brief Markdown" });
  await expect(brief).toHaveValue(/## Optional features[\s\S]*## Future scope[\s\S]*## Explicit exclusions[\s\S]*## Budget[\s\S]*₹40,000/);
});

test("inspects graph nodes and answers a dependency question without losing workspace edits", async ({ page }) => {
  await fixtureProvider(page, false, dependencyInitial, fieldsExtraction, auditSupported);
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(dependencyRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await page.getByRole("tab", { name: "Checklist" }).click();
  const item = page.getByRole("checkbox", { name: "a gallery", exact: true });
  await item.check();
  await page.getByRole("tab", { name: "Edit brief" }).click();
  const editor = page.getByRole("textbox", { name: "Brief Markdown" });
  await expect(editor).toHaveValue(/Dependency summary[\s\S]*Build form interface · Blocked/);
  await editor.fill("# Manual delivery notes");
  await page.getByRole("tab", { name: "Dependencies" }).click();
  const priorities = page.getByRole("region", { name: "Start with these client questions" });
  const fieldsQuestion = priorities.getByText(/which form fields|what information should the form collect/i);
  await expect(fieldsQuestion).toBeVisible();
  await expect(priorities.getByText(/activities depend on this answer/).first()).toBeVisible();
  await expect(page.getByText("Known decisions are settled. Earlier work may still need to finish.").first()).toBeVisible();
  await page.getByLabel("Jump to a node").selectOption("activity:form-integration-test");
  const detail = page.getByRole("region", { name: "Selected node details" });
  await expect(detail.getByRole("heading", { name: "Indirect blockers" })).toBeVisible();
  await expect(detail.locator(".dependency-path").filter({ hasText: /Form fields.*Build form interface.*Test the enquiry workflow/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What comes first" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What depends on this" })).toBeVisible();
  await expect(detail.getByText(/Inferred · This activity follows/).first()).toBeVisible();
  await page.getByRole("button", { name: "List", exact: true }).click();
  const activities = page.getByRole("list", { name: "Activities" });
  await activities.getByRole("button", { name: /Build form interface/ }).click();
  await expect(detail.getByRole("heading", { name: "Direct blockers" })).toBeVisible();
  await detail.getByRole("button", { name: "Answer question about Form fields" }).click();
  const answer = page.getByRole("textbox", { name: "Client answer" });
  await expect(answer).toBeFocused();
  await answer.fill(fieldsAnswer);
  await page.getByRole("button", { name: "Update brief" }).click();
  await expect(page.getByText(/Decision resolved/)).toBeVisible();
  await page.getByRole("tab", { name: "Dependencies" }).click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(activities.getByRole("button", { name: /Build form interface Ready/ })).toBeVisible();
  await expect(fieldsQuestion).toHaveCount(0);
  await expect(activities.getByRole("button", { name: /Build form submission Blocked/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.getByRole("tab", { name: "Evidence audit" }).click();
  await expect(page.getByRole("button", { name: /form fields are name and email.*Client answer 1/i })).toBeVisible();
  await page.getByRole("tab", { name: "Checklist" }).click();
  await expect(item).toBeChecked();
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await expect(editor).toHaveValue("# Manual delivery notes");
});

test("keeps other views available with empty or malformed dependency data", async ({ page }) => {
  let malformed = false;
  const request = "Typeset a print leaflet.";
  const api = createApi({ secret: () => "empty-dependency-test", guard: () => {},
    provider: () => ({ extract: async () => extraction([decision("leaflet", "deliverables", "Print leaflet", "print leaflet")]) }) });
  await page.route("**/api/analyse", async (route) => {
    const response = await api.analyse(new Request(route.request().url(), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: route.request().postData(),
    }));
    const result = await response.json();
    await route.fulfill({ json: malformed ? { ...result, dependencies: { nodes: [], edges: ["invalid"] } } : result });
  });
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(request);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await page.getByRole("tab", { name: "Dependencies" }).click();
  await expect(page.getByText(/too little reviewed scope/)).toBeVisible();
  malformed = true;
  await page.getByRole("button", { name: "Edit request" }).click();
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await page.getByRole("tab", { name: "Dependencies" }).click();
  await expect(page.getByText(/Dependency data could not be validated/)).toBeVisible();
  await page.getByRole("tab", { name: "Requirements" }).click();
  await expect(page.getByRole("heading", { name: "Print leaflet" })).toBeVisible();
});

test("retires the duplicate travel destination after two client answers", async ({ page }) => {
  await fixtureProvider(page, false, travelExtraction,
    (key) => key === "booking-form-fields" ? travelFieldPatch : travelRoutingPatch, auditSupported);
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const questions = page.locator("article.question");
  const destination = questions.filter({ hasText: "Who should receive enquiry form submissions" });
  const alias = questions.filter({ hasText: "Where should booking form submissions be sent?" });
  const graphStatus = async (label: string, status: string) => {
    const activities = page.getByRole("list", { name: "Activities" });
    await expect(activities.getByRole("button", { name: `${label} ${status}`, exact: true })).toBeVisible();
  };
  const answer = async (question: ReturnType<Page["locator"]>, text: string) => {
    await question.getByRole("button", { name: "Add client answer" }).click();
    await page.getByLabel("Client answer", { exact: true }).fill(text);
    await page.getByRole("button", { name: "Update brief" }).click();
    await expect(question.getByText("Resolved", { exact: true })).toBeVisible();
  };

  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(travelRequest);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab("Checklist").click();
  const item = page.getByRole("checkbox", { name: "six-page travel agency website", exact: true });
  await item.check();
  await tab("Edit brief").click();
  const editor = page.getByRole("textbox", { name: "Brief Markdown" });
  await editor.fill("# Preserve my travel notes");
  await tab("Questions").click();
  await expect(alias.getByText("Open", { exact: true })).toBeVisible();
  await expect(page.getByText("Who will maintain and update the gallery after launch?", { exact: true })).toBeVisible();
  await answer(questions.filter({ hasText: "What should the booking form collect?" }), travelFields);
  await tab("Dependencies").click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await graphStatus("Build form interface", "Ready");
  await graphStatus("Build form submission", "Blocked");
  await tab("Questions").click();
  await answer(destination, travelRouting);
  await expect(alias.getByText("Resolved", { exact: true })).toBeVisible();
  await expect(alias.getByRole("button", { name: "Add client answer" })).toHaveCount(0);
  await tab("Requirements").click();
  await expect(page.locator("#decision-booking-submission-destination")).toHaveCount(0);
  await expect(page.locator("#decision-coverage-enquiry-form-recipient")).toBeVisible();
  await tab("Scope risks").click();
  await expect(page.getByText("Where should booking form submissions be sent?", { exact: true })).toHaveCount(0);
  await tab("Evidence audit").click();
  await expect(page.getByRole("button", { name: /enquiries@example.com.*Client answer 2/i })).toBeVisible();
  await tab("Dependencies").click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await graphStatus("Build form submission", "Ready");
  await graphStatus("Test the enquiry workflow", "Ready");
  await graphStatus("Plan website structure", "Blocked");
  await tab("Checklist").click();
  await expect(item).toBeChecked();
  await tab("Edit brief").click();
  await expect(editor).toHaveValue("# Preserve my travel notes");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  const markdown = await readFile((await (await download).path())!, "utf8");
  expect(markdown).toContain("enquiries@example.com");
  expect(markdown).toContain("Test the enquiry workflow · Ready");
  expect(markdown).not.toContain("Destination for booking form submissions");
});

test("cooldown prevents duplicate submission and preserves the project after failed clarification", async ({ page }) => {
  await fixtureProvider(page);
  await analyse(page);
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await page.getByRole("textbox", { name: "Brief Markdown" }).fill("# Manual draft");
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  await page.getByRole("checkbox", { name: "five-page website" }).check();
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  await page.locator("article.question").filter({ hasText: "What date should the website launch?" })
    .getByRole("button", { name: "Add client answer" }).click();
  const answer = page.getByLabel("Client answer", { exact: true });
  await answer.fill(launchAnswer);
  let submissions = 0;
  await page.route("**/api/clarify", async (route) => {
    submissions++;
    if (submissions > 1) return route.fallback();
    await route.fulfill({ status: 429, headers: { "Retry-After": "529" }, json: {
      error: { code: "provider_rate_limit", message: "The analysis provider reached a usage limit.", retryable: true },
    } });
  });
  await page.clock.install();
  const update = page.getByRole("button", { name: "Update brief" });
  await update.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByRole("timer")).toHaveText("Try again in 8m 49s.");
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeDisabled();
  await expect(update).toBeDisabled();
  await expect(answer).toHaveValue(launchAnswer);
  expect(submissions).toBe(1);
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "five-page website" })).toBeChecked();
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText(/Only one version/i)).toBeVisible();
  await page.getByRole("tab", { name: "Edit brief" }).click();
  await expect(page.getByRole("textbox", { name: "Brief Markdown" })).toHaveValue("# Manual draft");
  await page.clock.fastForward(529_000);
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(page.getByRole("status").filter({ hasText: "Decision resolved" })).toBeVisible();
  expect(submissions).toBe(2);
});
