import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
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

// Where the screenshots go, to look at by hand.
const screenshots = join(tmpdir(), "pelican-screenshots");
mkdirSync(screenshots, { recursive: true });

// Playwright's default, the manual smoke run's window behind the screen relay, a narrow laptop and a phone.
const viewports = [
  { name: "desktop", width: 1280, height: 720 },
  { name: "relay-window", width: 1256, height: 741 },
  { name: "laptop", width: 1000, height: 800 },
  { name: "phone", width: 375, height: 800 },
] as const;

const pickModel = async (page: Page) => {
  await page.getByRole("combobox").fill("bird");
  await page.getByRole("option", { name: /Bird/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
};

const fitsAcross = async (page: Page, name: string, width: number) => {
  const box = await page.getByRole("button", { name }).boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
};

// Runs before the gallery test, which uses up the daily window and hides the widget.
for (const viewport of viewports) {
  test(`the header fits a ${viewport.name} viewport, ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await routeTurnstile(page);
    await page.goto("/");
    await pickModel(page);
    await expect(page.getByRole("button", { name: "Generate" })).toBeEnabled();
    await page.screenshot({ path: join(screenshots, `${viewport.name}.png`) });
    await fitsAcross(page, "Generate", viewport.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  });
}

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
  // OpenRouter's failure gave its slot back: three of five are used, so two of three more fit.
  await expect(page.getByText("2 of 5 generations left")).toBeVisible();
  const responses = await Promise.all([submit(request, "test/bird"), submit(request, "test/bird"), submit(request, "test/bird")]);
  expect(responses.map((r) => r.status()).sort((a, b) => a - b)).toEqual([200, 200, 429]);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.reload();
  await expect(page.locator("article")).toHaveCount(6);
  await expect(page.getByText(/Daily limit reached/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
