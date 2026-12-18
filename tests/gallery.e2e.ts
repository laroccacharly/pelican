import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { fakeToken, fakeWidget, routeTurnstile, testKeys, testTokens } from "turnstile/playwright";

// A fresh token for each submission: the fake siteverify, like Cloudflare, spends each one once.
const validToken = () => fakeToken({ hostname: "localhost", action: "generate" });

const modelSearch = (page: Page) => page.getByRole("combobox", { name: "Model" });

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
  await modelSearch(page).fill("bird");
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
  await modelSearch(page).fill("bird");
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
  await modelSearch(page).fill("bird");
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

const submission = (page: Page) =>
  page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/evals"));

const firstPage = async (request: APIRequestContext) => (await request.get("/api/evals")).json();
const latest = async (request: APIRequestContext) => (await firstPage(request)).rows[0];
const finished = async (request: APIRequestContext) => (await firstPage(request)).total;

test("a drawing survives closing the submitting context", async ({ browser, page, request }) => {
  await routeTurnstile(page);
  const visitor = await browser.newPage();
  await routeTurnstile(visitor);
  // Force a transport loss without unmounting the app or replacing the real socket.
  await visitor.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        window.addEventListener("drop-socket", () => this.close(), { once: true });
      }
    };
  });
  const frames: string[] = [];
  visitor.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => frames.push(String(payload))));
  await visitor.goto("/");
  await expect.poll(() => frames.length).toBeGreaterThan(0);
  await page.goto("/");
  await expect(page.getByText("Choose a model to draw the first pelican.")).toBeVisible();
  await modelSearch(page).fill("slow");
  await page.getByRole("option", { name: /Slow/ }).click();
  const accepted = submission(page);
  await page.getByRole("button", { name: "Generate" }).click();
  expect((await accepted).status()).toBe(202);
  await page.context().close();

  const pending = visitor.locator(".current article");
  await expect(pending).toContainText("Drawing…");
  await expect(pending).toContainText("Est. tokens36");
  await expect(pending).toContainText(/Time[1-9]\.\d s/);
  await visitor.reload();
  await expect(pending).toContainText(/Est. tokens(36|56)/);
  const reconnect = visitor.waitForEvent("websocket", { timeout: 5000 });
  await visitor.evaluate(() => window.dispatchEvent(new Event("drop-socket")));
  await reconnect;
  await expect(pending).toContainText(/Est. tokens(56|71)/);
  expect(frames.join("")).not.toContain("private");
  expect(frames.join("")).not.toContain("svg");
  await expect(visitor.getByRole("img", { name: "Pelican by Test: Slow" })).toBeVisible({ timeout: 7000 });
  expect(await latest(request)).toMatchObject({ model: "test/slow", svg: expect.stringContaining("<svg") });
  await expect(pending).toHaveCount(0);
  await expect(visitor.locator(".grid article").first()).toContainText("Output tokens345");
  await visitor.close();
});

test("Turnstile, gallery, repeat runs and the global five-attempt window", async ({
  page,
  request,
}) => {
  await routeTurnstile(page);
  await page.goto("/");
  const widget = fakeWidget(page);
  await expect.poll(async () => (await widget.renders()).length).toBe(1);
  expect((await widget.renders())[0]).toMatchObject({
    sitekey: testKeys.siteKey.passes,
    action: "generate",
    theme: "light",
  });
  const prior = await page.locator("article").count();
  const generate = page.getByRole("button", { name: "Generate" });
  await expect(generate).toBeDisabled();
  const search = modelSearch(page);
  await search.fill("bird");
  await page.getByRole("option", { name: /Bird/ }).click();
  await generate.click();
  await expect.poll(() => latest(request)).toMatchObject({ model: "test/bird", cost: 0.0123 });
  await page.reload();
  await pickModel(page);
  const card = page.locator("article").first();
  await expect(card).toContainText("$0.0123");
  await expect(card).toContainText("120");
  await expect(card).toContainText("345");
  await card.getByRole("img").click();
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const submitted = submission(page);
  await generate.click();
  expect((await submitted).status()).toBe(202);
  await submit(request, "test/broken");
  await submit(request, "test/error");
  await expect.poll(() => finished(request)).toBe(prior + 4);
  await page.reload();
  await expect(page.getByRole("img", { name: "Pelican by Test: Bird" })).toHaveCount(2);

  await expect(card).toContainText("Provider offline.");
  await expect(page.locator("article").nth(1)).toContainText("No valid SVG");
  // Only the two Birds and the broken SVG count here, even when this test runs alone.
  const remaining = 2 - prior;
  await expect(page.getByText(`${remaining} of 5 generations left`)).toBeVisible();
  // The last job runs with no gallery sockets at all.
  await page.goto("about:blank");
  const attempts = Array.from({ length: remaining + 1 }, () => submit(request, "test/bird"));
  const responses = await Promise.all(attempts);
  expect(responses.filter((r) => r.status() === 202)).toHaveLength(remaining);
  expect(responses.filter((r) => r.status() === 429)).toHaveLength(1);
  await expect.poll(() => finished(request)).toBe(6);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  await expect(page.locator("article")).toHaveCount(6);
  await expect(page.getByText(/Daily limit reached/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  const headers = { authorization: "Bearer test-secret" };
  const inspection = await request.get("/api/admin/evals", { headers });
  expect(inspection.status()).toBe(200);
  const broken = (await inspection.json()).rows.find((row: { model: string }) => row.model === "test/broken");
  const path = `/api/admin/evals/${broken.id}`;
  expect((await request.post(`${path}/refund`, { headers })).status()).toBe(200);
  await expect(page.getByText("1 of 5 generations left")).toBeVisible();
  expect((await request.delete(path, { headers })).status()).toBe(200);
  await expect(page.locator("article")).toHaveCount(5);
  await expect(page.getByText(/No valid SVG/)).toHaveCount(0);
  expect((await request.post("/api/admin/quota/reset", { headers })).status()).toBe(200);
  await expect(page.getByText("5 of 5 generations left")).toBeVisible();
});

const cards = (page: Page) => page.locator(".grid article");
const names = (page: Page) => cards(page).locator("h3").allTextContents();

// What each card shows for a metric, as a number, or null for "—".
const shown = (page: Page, label: string) =>
  cards(page).evaluateAll(
    (articles, label) =>
      articles.map((article) => {
        const text = [...article.querySelectorAll("dl div")]
          .find((pair) => pair.querySelector("dt")?.textContent === label)
          ?.querySelector("dd")?.textContent ?? "—";
        return text === "—" ? null : Number(text.replace(/[$,s ]/g, ""));
      }),
    label,
  );

// Missing values go last, whatever the direction.
const isSorted = (values: ReadonlyArray<number | null>, order: "asc" | "desc") => {
  const present = values.filter((value) => value !== null);
  const nullsLast = values.slice(present.length).every((value) => value === null);
  const ordered = present.every((value, i) => i === 0 || (order === "asc" ? present[i - 1] <= value : present[i - 1] >= value));
  return nullsLast && ordered;
};

const sortBy = async (page: Page, label: string) => {
  await page.getByRole("combobox", { name: "Sort by" }).click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveText(new RegExp(label));
};

test("the gallery sorts by created, cost, time and tokens, both ways", async ({ page, request }) => {
  const headers = { authorization: "Bearer test-secret" };
  expect((await request.post("/api/admin/quota/reset", { headers })).status()).toBe(200);
  expect((await request.get("/api/evals?sort=name")).status()).toBe(400);
  expect((await request.get("/api/evals?order=up")).status()).toBe(400);
  const prior = await finished(request);
  for (const model of ["test/pricey", "test/bird", "test/error"]) expect((await submit(request, model)).status()).toBe(202);
  await expect.poll(() => finished(request)).toBe(prior + 3);

  await page.goto("/");
  await expect(cards(page)).toHaveCount(prior + 3);
  const ascending = page.getByRole("button", { name: "Ascending" });
  await expect(ascending).toHaveAttribute("aria-pressed", "false");
  const newestFirst = await names(page);
  expect(newestFirst[0]).toBe("Test: Error");

  await ascending.click();
  await expect(ascending).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => names(page)).toEqual(newestFirst.toReversed());

  await sortBy(page, "Cost");
  await expect.poll(async () => isSorted(await shown(page, "Cost"), "asc")).toBe(true);
  await expect(cards(page).first()).not.toContainText("Test: Pricey");
  await expect(cards(page).last()).toContainText("Test: Error");
  await ascending.click();
  await expect.poll(async () => isSorted(await shown(page, "Cost"), "desc")).toBe(true);
  await expect(cards(page).first()).toContainText("Test: Pricey");
  await expect(cards(page).last()).toContainText("Test: Error");

  await sortBy(page, "Thinking tokens");
  await expect.poll(async () => isSorted(await shown(page, "Thinking tokens"), "desc")).toBe(true);
  await expect(cards(page).first()).toContainText("Test: Pricey");

  await sortBy(page, "Time");
  await expect.poll(async () => isSorted(await shown(page, "Time"), "desc")).toBe(true);

  await sortBy(page, "Released");
  await expect(cards(page).first()).toContainText("Test: Pricey");
  await expect(cards(page).first()).toContainText("ReleasedJun 1, 2026");
  await expect(cards(page).last()).toContainText("ReleasedJan 15, 2024");

  await sortBy(page, "Output tokens");
  await ascending.click();
  await expect.poll(async () => isSorted(await shown(page, "Output tokens"), "asc")).toBe(true);
  await expect(cards(page).first()).toContainText("Test: Pricey");
  await expect(cards(page).last()).toContainText("Test: Error");
  await page.screenshot({ path: join(screenshots, "sorted.png") });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: join(screenshots, "sorted-phone.png") });
});

test("the compare dialog searches every drawing and shows two side by side", async ({ page, request }) => {
  const index = await (await request.get("/api/evals/index")).json();
  expect(index.length).toBeGreaterThan(1);
  expect(JSON.stringify(index)).not.toContain("svg");
  expect(index.map((row: { model: string }) => row.model)).not.toContain("test/error");
  const pricey = index.find((row: { model: string }) => row.model === "test/pricey");
  expect(await (await request.get(`/api/evals/${pricey.id}`)).json()).toMatchObject({ id: pricey.id, svg: expect.stringContaining("<svg") });
  expect((await request.get("/api/evals/abc")).status()).toBe(400);
  expect((await request.get("/api/evals/999999")).status()).toBe(404);

  await page.goto("/");
  await page.getByRole("button", { name: "Compare" }).click();
  const dialog = page.getByRole("dialog", { name: "Compare side by side" });
  await expect(dialog.getByText("Pick a drawing below.")).toHaveCount(2);
  for (const [side, name] of [["Left", "Pricey"], ["Right", "Bird"]] as const) {
    await dialog.getByRole("combobox", { name: `${side} drawing` }).fill(name.toLowerCase());
    await page.getByRole("option", { name: new RegExp(name) }).first().click();
    await expect(dialog.getByRole("img", { name: `Pelican by Test: ${name}` })).toBeVisible();
  }
  const bird = dialog.locator("article").nth(1);
  await expect(bird).toContainText("Cost$0.0123");
  await expect(bird).toContainText("Output tokens345");
  await expect(bird).toContainText("Released");
  await page.screenshot({ path: join(screenshots, "compare.png") });
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(dialog.getByRole("img")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: join(screenshots, "compare-phone.png") });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});
