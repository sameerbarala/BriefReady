import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createApi } from "../../lib/server/api";
import { AppError } from "../../lib/server/errors";
import { auditSupported } from "../dependency-fixtures";
import { decision, extraction, quote } from "../fixtures";
import { emptyPatch, versionInitial, versionRequest } from "../version-fixtures";

const request = versionRequest.replace("provide destination", "provide all destination");
const proposal = "The proposed new total project budget is ₹55,000.";
const fields = "The booking enquiry form must collect the customer's name and email.";
const recipient = "All booking enquiries must be sent to enquiries@example.com.";

async function fixture(page: Page) {
  let failures = 0;
  let resolutionRequests = 0;
  const api = createApi({ secret: () => "commitment-browser-test", guard: () => {}, provider: () => ({
    audit: auditSupported,
    extract: async (messages) => {
      const { clarificationContext, sources } = JSON.parse(messages[1].content);
      if (!clarificationContext) return versionInitial;
      const latest = sources.at(-1);
      if (latest.text === fields && failures < 2) {
        failures++;
        throw new AppError("provider_failure", 502, "The analysis provider is temporarily unavailable.", true);
      }
      if (latest.text === fields || latest.text === recipient) return extraction([
        decision(clarificationContext.targetKey, latest.text === fields ? "features" : "integrations",
          latest.text === fields ? "Booking enquiry form fields" : "Booking form submission destination", null,
          { status: "confirmed", intent: "required", evidence: [quote(latest.text, latest.id)] }),
      ]);
      if (latest.text === proposal) return {
        ...emptyPatch,
        conflicts: [{ keys: [clarificationContext.targetKey, "proposed-budget"], explanation: "Conflicting earlier budgets.",
          evidence: [quote("₹25,000"), quote("₹40,000"), quote("₹55,000", latest.id)] }],
      };
      return emptyPatch;
    },
  }) });
  for (const endpoint of ["analyse", "clarify"] as const) await page.route(`**/api/${endpoint}`, async (route) => {
    if (route.request().postDataJSON()?.action) resolutionRequests++;
    const response = await api[endpoint](new Request(route.request().url(), {
      method: "POST", body: route.request().postData(), headers: { "Content-Type": "application/json" },
    }));
    await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
  });
  return () => resolutionRequests;
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

async function choose(page: Page, value: string, label: string) {
  const row = page.locator(".conflict-review li").filter({ hasText: value });
  await row.getByRole("button", { name: label }).click();
  await page.getByRole("button", { name: "Confirm choice" }).dblclick();
  await expect(page.getByRole("button", { name: "Confirm choice" })).toHaveCount(0);
}

test("accepts and rejects sequential proposals and preserves evidence, dependencies and exports", async ({ page }) => {
  const resolutionRequests = await fixture(page);
  await page.goto("/workspace");
  await page.getByLabel("Client request", { exact: true }).fill(request);
  await page.getByRole("button", { name: "Analyse Request" }).click();
  await tab(page, "Checklist").click();
  const checked = page.getByRole("checkbox", { name: "six-page travel agency website" });
  await checked.check();
  await page.getByLabel("Save this project in this tab").check();
  await tab(page, "Edit brief").click();
  const editor = page.getByRole("textbox", { name: "Brief Markdown" });
  await editor.fill("# Manual checkpoint");
  await tab(page, "Conflicts").click();
  await choose(page, "₹40,000", "Select this commitment");
  await expect(page.locator(".conflict-review article, article.conflict-review")).toHaveCount(1);
  await tab(page, "Requirements").click();
  const current = page.locator("#analysis-view article.decision").filter({ hasText: "Active commitment · The final project budget is ₹40,000" });
  await expect(current).toBeVisible();
  await expect(current.getByRole("button", { name: /₹25,000/ })).toBeHidden();
  await current.getByText("Historical evidence", { exact: true }).click();
  await expect(current.getByRole("button", { name: /₹25,000.*Unselected original alternative/ })).toBeVisible();
  await tab(page, "Evidence audit").click();
  await expect(page.getByText(/active commitment comes from the reviewer/i)).toBeVisible();
  await tab(page, "Conflicts").click();

  const form = page.locator("form.conflict-review");
  const submit = async (text: string) => {
    await form.getByLabel("Confirmed commitment").selectOption({ label: "Project budget" });
    await form.getByLabel("Client’s proposed wording").fill(text);
    await form.getByRole("button", { name: "Review proposed change" }).click();
  };
  await submit("final budget is 40000");
  await expect(page.getByText("That matches the existing commitment. The project is unchanged.")).toBeVisible();
  await choose(page, "25 January 2027", "Select this commitment");
  await submit(proposal);
  const dispute = page.locator("article.conflict-review");
  await expect(dispute).toHaveCount(1);
  await expect(dispute).toContainText("Pending proposal");
  await expect(dispute.getByText("The source contains a potential contradiction. Confirm which commitment applies.", { exact: true })).toHaveCount(1);
  await expect(dispute).not.toContainText("₹25,000");
  await choose(page, "₹55,000", "Accept proposed commitment");
  await submit("The proposed new total project budget is ₹30,000.");
  await expect(dispute).not.toContainText(/₹25,000|₹40,000/);
  await choose(page, "₹55,000", "Keep existing commitment");
  expect(resolutionRequests()).toBe(4);

  await tab(page, "Questions").click();
  await expect(page.getByText("Rejected proposal", { exact: true })).toBeVisible();
  const answer = async (subject: RegExp, wording: string) => {
    const card = page.locator("article.question").filter({ has: page.getByRole("heading", { name: subject }) });
    await card.getByRole("button", { name: "Add client answer" }).click();
    await page.getByLabel("Client answer", { exact: true }).fill(wording);
    await page.getByRole("button", { name: "Update brief" }).click();
  };
  await answer(/what.*(?:fields|collect|information)/i, fields);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("temporarily unavailable");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  const questionPanel = page.getByRole("tabpanel", { name: "Questions" });
  await expect(questionPanel.getByText(fields, { exact: true })).toBeVisible();
  await answer(/where.*(?:sent|submit|send|go)/i, recipient);
  await expect(questionPanel.getByText(recipient, { exact: true })).toBeVisible();
  await tab(page, "Dependencies").click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByRole("button", { name: /Build form submission.*Ready/i })).toBeVisible();
  await tab(page, "History").click();
  await expect(page.locator(".revision-list li")).toHaveCount(9);
  const comparison = page.getByRole("table", { name: "Decision changes from version 1 to version 9" });
  await expect(comparison).toContainText("₹55,000");
  await expect(comparison).toContainText("25 January 2027");

  await page.reload();
  await tab(page, "Checklist").click();
  await expect(checked).toBeChecked();
  await tab(page, "Edit brief").click();
  await expect(editor).toHaveValue("# Manual checkpoint");
  const historyDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export project history" }).click();
  const archive = JSON.parse(await readFile((await (await historyDownload).path())!, "utf8"));
  expect(archive.history.revisions).toHaveLength(9);
  expect(archive.history.sources[0].text).toBe(request);
  expect(archive.draft).toBe("# Manual checkpoint");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset to generated draft" }).click();
  const markdownDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  const markdown = await readFile((await (await markdownDownload).path())!, "utf8");
  expect(markdown).toContain("₹55,000");
  expect(markdown).not.toMatch(/₹25,000|₹30,000|₹40,000/);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-brief")).toContainText("₹55,000");
  const pdf = await page.pdf();
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
});
