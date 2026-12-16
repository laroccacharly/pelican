/** How long the widget may take to load Cloudflare's challenge frame. */
export const widgetTimeout = 15_000;

/**
 * How long a person has to solve the check and press Generate in the headful run, from another machine if need be, and
 * the Worker has to draw.
 */
export const manualTimeout = 900_000;

/** A model no catalog has, which the API smoke tests send with tokens the Worker refuses first. */
export const smokeModel = "smoke/no-such-model";

/** The Playwright projects: headless, or in a window for a person. */
export const projects = ["widget", "manual"] as const;

/** Where `run.ts` hands Playwright what it found, since Playwright runs in Node, which can't load effect-lib. */
export const playwrightEnv = {
  url: "SMOKE_URL",
  hostRules: "SMOKE_HOST_RULES",
} as const;

export const playwrightConfig = "tests/smoke/playwright.config.ts";
