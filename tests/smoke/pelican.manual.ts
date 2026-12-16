// The one check no automated test can make: a person solves a real challenge and presses Generate, and the deployed
// Worker draws a real pelican with OpenRouter. It spends one of the day's generations and real credit, and the drawing
// stays in the public gallery. The same token sent again is then refused as spent. Only the browser talks to the app,
// so the host resolver rules reach every request.

import { expect, test, type Page, type Response } from "@playwright/test";
import { pageText } from "./errors";

// The parts of the Worker's answers the test reads.
interface Row {
  readonly id: number;
  readonly name: string;
  readonly svg: string | null;
  readonly error: string | null;
}
interface Gallery {
  readonly rows: ReadonlyArray<Row>;
}
interface Submission {
  readonly model: string;
  readonly token: string;
}

const isGallery = (method: string) => (response: Response) =>
  response.request().method() === method && new URL(response.url()).pathname === "/api/evals";

// Sent from the page, so it goes where the page's requests go.
const resubmit = (submission: Submission) =>
  `fetch("/api/evals", { method: "POST", body: ${JSON.stringify(JSON.stringify(submission))} })
    .then(async (response) => ({ status: response.status, ...(await response.json()) }))`;

const newRow = (before: Gallery, after: Gallery) => {
  const seen = new Set(before.rows.map((row) => row.id));
  return after.rows.find((row) => !seen.has(row.id));
};

const loadGallery = async (page: Page) => {
  const response = page.waitForResponse(isGallery("GET"));
  await page.goto("/");
  return (await (await response).json()) as Gallery;
};

test("a person passes the real check, and the Worker draws a real pelican", async ({ page }) => {
  const before = await loadGallery(page);
  await expect(page.getByText(/generations? left|Daily limit reached/)).toBeVisible();
  test.skip(await page.getByText(pageText.limitReached).isVisible(), "the daily limit is reached, so no widget shows");

  // oxlint-disable-next-line effecttsgo/global-console -- tells the person at the terminal what to do
  console.log("In the browser window: pick a model, solve the check if one shows, then press Generate.");
  // The Worker answers once the drawing is done, which the test's own timeout bounds.
  const generated = await page.waitForResponse(isGallery("POST"), { timeout: 0 });
  const submission = generated.request().postDataJSON() as Submission;
  expect(generated.status()).toBe(200);

  const row = newRow(before, (await generated.json()) as Gallery);
  expect(row).toMatchObject({ error: null, svg: expect.stringContaining("<svg") });
  if (row === undefined) return;
  // oxlint-disable-next-line effecttsgo/global-console -- says what was drawn
  console.log(`Drew pelican #${row.id} with ${submission.model}.`);

  await page.reload();
  await expect(page.getByRole("img", { name: `Pelican by ${row.name}` }).first()).toBeVisible();
  expect(await page.evaluate(resubmit(submission))).toEqual({
    status: 403,
    error: expect.stringContaining(pageText.verificationFailed),
  });
});
