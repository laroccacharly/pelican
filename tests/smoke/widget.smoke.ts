// Cloudflare takes a headless browser for a bot, so this stops at what a bot gets: a real widget to solve.

import { expect, test } from "@playwright/test";
import { Array, Schema, String } from "effect";
import { challengeOrigin } from "turnstile/playwright";
import { widgetTimeout } from "./constants";
import { pageText } from "./errors";

// Check the wire format independently of the UI and its Turnstile dependency.
const Snapshot = Schema.Struct({ refresh: Schema.Boolean, active: Schema.Array(Schema.Unknown) });

const hasChallengeFrame = (frames: ReadonlyArray<{ url: () => string }>) =>
  Array.some(frames, (frame) => String.startsWith(challengeOrigin)(frame.url()));

test("the gallery receives a live snapshot", async ({ page }) => {
  const frame = page.waitForEvent("websocket", (ws) => new URL(ws.url()).pathname === "/api/live")
    .then((ws) => ws.waitForEvent("framereceived", ({ payload }) => payload !== "pong"));
  await page.goto("/");
  const snapshot = Schema.decodeUnknownSync(Schema.fromJsonString(Snapshot))((await frame).payload);
  expect(snapshot.refresh).toBe(true);
});

test("the page loads Cloudflare's widget", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Gallery" })).toBeVisible();
  await expect(page.getByText(/generations? left|Daily limit reached/)).toBeVisible();
  // The widget is gone while the daily window is full.
  test.skip(await page.getByText(pageText.limitReached).isVisible(), "the daily limit is reached, so no widget shows");
  await expect.poll(() => hasChallengeFrame(page.frames()), { timeout: widgetTimeout }).toBe(true);
  await expect(page.getByRole("button", { name: "Retry verification" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Generate" })).toBeDisabled();
});
