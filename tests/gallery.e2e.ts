import { test, expect, type APIRequestContext } from "@playwright/test";
import { fakeToken, fakeWidget, routeTurnstile, testKeys, testTokens } from "turnstile/playwright";

// A fresh token for each submission: the fake siteverify, like Cloudflare, spends each one once.
const validToken = () => fakeToken({ hostname: "localhost", action: "generate" });

const submit = (request: APIRequestContext, model: string, token = validToken()) =>
  request.post("/api/evals", { data: { model, token } });

test("/health answers the deployed version", async ({ request }) => {
  const response = await request.get("/health");
  expect(await response.json()).toEqual({ status: "ok", version: "test-version" });
});

test("the Worker refuses tokens for another action, spent tokens, and says when Cloudflare is down", async ({
  request,
}) => {
  expect((await submit(request, "unknown", testTokens.invalid)).status()).toBe(403);
  expect((await submit(request, "unknown", fakeToken({ hostname: "localhost", action: "other" }))).status()).toBe(403);
  const token = validToken();
  expect((await submit(request, "unknown", token)).status()).toBe(400);
  expect((await submit(request, "unknown", token)).status()).toBe(403);
  const outage = await submit(request, "unknown", testTokens.outage);
  expect(outage.status()).toBe(503);
  expect(await outage.json()).toEqual({ error: expect.stringContaining("unavailable") });
});

// Runs before the gallery test: that test uses up the shared daily window, which hides the widget.
test("a failed Turnstile load offers a retry that loads it again", async ({ page }) => {
  await routeTurnstile(page, { failedLoads: 1 });
  await page.goto("/");
  await page.getByRole("combobox").fill("bird");
  await page.getByRole("option", { name: /Bird/ }).click();
  const retry = page.getByRole("button", { name: "Retry verification" });
  await expect(retry).toBeVisible();
  const generate = page.getByRole("button", { name: "Generate" });
  await expect(generate).toBeDisabled();
  await retry.click();
  await expect(generate).toBeEnabled();
});

test("an expired token disables Generate until the widget solves again", async ({ page }) => {
  await routeTurnstile(page, { autoSolve: false });
  await page.goto("/");
  await page.getByRole("combobox").fill("bird");
  await page.getByRole("option", { name: /Bird/ }).click();
  const widget = fakeWidget(page);
  const generate = page.getByRole("button", { name: "Generate" });
  await expect.poll(async () => (await widget.live()).length).toBe(1);
  await expect(generate).toBeDisabled();
  await widget.solve();
  await expect(generate).toBeEnabled();
  await widget.expire();
  await expect(generate).toBeDisabled();
});

test("Turnstile, gallery, repeat runs and the global five-attempt window", async ({
  page,
  request,
}) => {
  await routeTurnstile(page);
  await page.goto("/");
  await expect(page.getByText("Choose a model to draw the first pelican.")).toBeVisible();
  const widget = fakeWidget(page);
  await expect.poll(async () => (await widget.renders()).length).toBe(1);
  expect((await widget.renders())[0]).toMatchObject({
    sitekey: testKeys.siteKey.passes,
    action: "generate",
    theme: "light",
  });
  const generate = page.getByRole("button", { name: "Generate" });
  await expect(generate).toBeDisabled();
  const search = page.getByRole("combobox");
  await search.fill("bird");
  await page.getByRole("option", { name: /Bird/ }).click();
  await generate.click();
  const card = page.locator("article").first();
  await expect(card).toContainText("$0.0123");
  await expect(card).toContainText("120");
  await expect(card).toContainText("345");
  await card.getByRole("img").click();
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await generate.click();
  await expect(page.locator("article img")).toHaveCount(2);
  await submit(request, "test/broken");
  await submit(request, "test/error");
  await page.reload();
  await expect(card).toContainText("Provider offline.");
  await expect(page.locator("article").nth(1)).toContainText("No valid SVG");
  const responses = await Promise.all([submit(request, "test/bird"), submit(request, "test/bird")]);
  expect(responses.map((r) => r.status()).sort((a, b) => a - b)).toEqual([200, 429]);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.reload();
  await expect(page.locator("article")).toHaveCount(5);
  await expect(page.getByText(/Daily limit reached/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
