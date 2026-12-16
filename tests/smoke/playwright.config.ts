import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { manualTimeout, playwrightEnv } from "./constants";
import { missingPlaywrightEnv } from "./errors";

// Set by run.ts: the deployed app, and Cloudflare's DNS answer for its host.
const baseURL = process.env[playwrightEnv.url];
if (baseURL === undefined) throw new Error(missingPlaywrightEnv);
const hostRules = process.env[playwrightEnv.hostRules] ?? "";

const executablePath = existsSync("/usr/bin/chromium") ? { executablePath: "/usr/bin/chromium" } : {};
const args = hostRules === "" ? [] : [`--host-resolver-rules=${hostRules}`];

export default defineConfig({
  testDir: ".",
  workers: 1,
  use: { baseURL, launchOptions: { ...executablePath, args } },
  projects: [
    // Headless, so it runs anywhere: what a bot gets.
    { name: "widget", testMatch: "*.smoke.ts", retries: 1 },
    // In a window, where a person solves the real check. Turnstile fails every check in a browser that says it is
    // automated, so this one doesn't.
    {
      name: "manual",
      testMatch: "*.manual.ts",
      timeout: manualTimeout,
      use: {
        headless: false,
        // The page takes the window's size, which a screen relay may make smaller than Playwright's default viewport.
        viewport: null,
        launchOptions: {
          ...executablePath,
          args: [...args, "--disable-blink-features=AutomationControlled"],
          ignoreDefaultArgs: ["--enable-automation"],
        },
      },
    },
  ],
});
