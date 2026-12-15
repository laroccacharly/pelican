import { test, expect } from "@playwright/test";

test("/health answers the deployed version", async ({ request }) => {
  const response = await request.get("/health");
  expect(await response.json()).toEqual({ status: "ok", version: "test-version" });
});

// Runs before the gallery test: that test uses up the shared daily window, which hides the widget.
test("a failed Turnstile load offers a retry that loads it again", async ({ page }) => {
  let loads = 0;
  await page.route("https://challenges.cloudflare.com/**", (route) => {
    loads += 1;
    if (loads === 1) return route.abort();
    return route.fulfill({
      contentType: "application/javascript",
      body: `window.turnstile={render(el,options){options.callback("test-token");return "widget"},remove(){}}`,
    });
  });
  await page.goto("/");
  await page.getByRole("combobox").fill("bird");
  await page.getByRole("option", { name: /Bird/ }).click();
  const retry = page.getByRole("button", { name: "Retry verification" });
  await expect(retry).toBeVisible();
  const generate = page.getByRole("button", { name: "Generate" });
  await expect(generate).toBeDisabled();
  await retry.click();
  await expect(generate).toBeEnabled();
  expect(loads).toBe(2);
});

test("Turnstile, gallery, repeat runs and the global five-attempt window", async ({
  page,
  request,
}) => {
  const submit = (model: string, token = "test-token") =>
    request.post("/api/evals", { data: { model, token } });
  expect((await submit("test/bird", "bad")).status()).toBe(403);
  expect((await submit("unknown")).status()).toBe(400);
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.turnstile={render(el,options){
 if(options.sitekey!=="test-site-key" || options.action!=="generate") throw Error("bad widget configuration")
 options.callback("test-token");return "widget"},remove(){}}`,
    }),
  );
  await page.goto("/");
  await expect(page.getByText("Choose a model to draw the first pelican.")).toBeVisible();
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
  await submit("test/broken");
  await submit("test/error");
  await page.reload();
  await expect(card).toContainText("Provider offline.");
  await expect(page.locator("article").nth(1)).toContainText("No valid SVG");
  const responses = await Promise.all([submit("test/bird"), submit("test/bird")]);
  expect(responses.map((r) => r.status()).sort((a, b) => a - b)).toEqual([200, 429]);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.reload();
  await expect(page.locator("article")).toHaveCount(5);
  await expect(page.getByText(/Daily limit reached/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
