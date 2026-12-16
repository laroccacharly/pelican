// The one check no automated test can make: a person solves a real challenge and presses Generate, and the deployed
// Worker draws a real pelican with OpenRouter. It spends one of the day's generations and real credit, and the drawing
// stays in the public gallery. The same token sent again is then refused as spent. Only the browser talks to the app,
// so the host resolver rules reach every request.

import { expect, test, type Response } from "@playwright/test";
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

test("a real drawing survives closing the submitting tab", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByText(/generations? left|Daily limit reached/)).toBeVisible();
  test.skip(await page.getByText(pageText.limitReached).isVisible(), "the daily limit is reached, so no widget shows");

  // oxlint-disable-next-line effecttsgo/global-console -- tells the person at the terminal what to do
  console.log("In the browser window: pick a model, solve the check if one shows, then press Generate.");
  const accepted = await page.waitForResponse(isGallery("POST"), { timeout: 0 });
  const submission = accepted.request().postDataJSON() as Submission;
  expect(accepted.status()).toBe(202);
  const { id } = (await accepted.json()) as { id: number };
  expect(id).toEqual(expect.any(Number));
  const visitor = await context.newPage();
  await page.close();
  const finished = visitor.waitForResponse(async (response) => {
    if (!isGallery("GET")(response) || !response.ok()) return false;
    const gallery = (await response.json()) as Gallery;
    const row = gallery.rows.find((entry) => entry.id === id);
    return !!(row?.svg || row?.error);
  }, { timeout: 0 });
  await visitor.goto("/");
  const gallery = (await (await finished).json()) as Gallery;
  const row = gallery.rows.find((entry) => entry.id === id);
  expect(row).toMatchObject({ error: null, svg: expect.stringContaining("<svg") });
  await expect(visitor.getByRole("img", { name: `Pelican by ${row?.name}` }).first()).toBeVisible();
  expect(await visitor.evaluate(resubmit(submission))).toEqual({
    status: 403,
    error: expect.stringContaining(pageText.verificationFailed),
  });
});
