// The one check no automated test can make: a person solves a real challenge and presses Generate, and the deployed
// Worker draws a real pelican with OpenRouter. It spends one of the day's generations and real credit, and the drawing
// stays in the public gallery. The same token sent again is then refused as spent. Every check reads the rendered page,
// and only the browser talks to the app, so the host resolver rules reach every request.

import { expect, test, type Page, type Request } from "@playwright/test";
import { pageText } from "./errors";

interface Submission {
  readonly model: string;
  readonly token: string;
}

const isSubmission = (request: Request) =>
  request.method() === "POST" && new URL(request.url()).pathname === "/api/evals";

// The finished count in the gallery heading, e.g. "4 generations".
const finishedCount = async (page: Page) => {
  const text = await page.locator(".heading .title span").textContent();
  return Number(text?.match(/^(\d+) generations?$/)?.[1] ?? Number.NaN);
};

// Sent from the page, so it goes where the page's requests go.
const resubmit = (submission: Submission) =>
  `fetch("/api/evals", { method: "POST", body: ${JSON.stringify(JSON.stringify(submission))} })
    .then(async (response) => ({ status: response.status, ...(await response.json()) }))`;

test("a real drawing survives closing the submitting tab", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByText(/generations? left|Daily limit reached/)).toBeVisible();
  test.skip(await page.getByText(pageText.limitReached).isVisible(), "the daily limit is reached, so no widget shows");
  await expect.poll(() => finishedCount(page)).not.toBeNaN();
  const before = await finishedCount(page);

  // oxlint-disable-next-line effecttsgo/global-console -- tells the person at the terminal what to do
  console.log("In the browser window: pick a model, solve the check if one shows, then press Generate.");
  const submission = (await page.waitForRequest(isSubmission, { timeout: 0 })).postDataJSON() as Submission;
  // The submission is accepted once the button stops saying "Drawing…" and no error shows.
  await expect(page.getByRole("button", { name: "Drawing…" })).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  const visitor = await context.newPage();
  await page.close();

  await visitor.goto("/");
  await expect.poll(() => finishedCount(visitor), { timeout: 0 }).toBe(before + 1);
  const drawing = visitor.locator(".grid article").first();
  await expect(drawing.getByRole("img", { name: /^Pelican by / })).toBeVisible();
  expect(await visitor.evaluate(resubmit(submission))).toEqual({
    status: 403,
    error: expect.stringContaining(pageText.verificationFailed),
  });
});
