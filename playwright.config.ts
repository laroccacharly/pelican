import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const testPort = 3148;
const stubPort = 3149;
const baseURL = `http://localhost:${testPort}`;

export default defineConfig({
  testDir: "tests",
  testMatch: "*.e2e.ts",
  workers: 1,
  use: {
    baseURL,
    launchOptions: existsSync("/usr/bin/chromium") ? { executablePath: "/usr/bin/chromium" } : {},
  },
  webServer: [
    {
      // turnstile/testing's fake siteverify, so no test reaches Cloudflare.
      command: "bunx turnstile-siteverify",
      env: { TURNSTILE_STUB_PORT: String(stubPort) },
      url: `http://127.0.0.1:${stubPort}/health`,
    },
    {
      command: `bun run build && bunx alchemy dev tests/alchemy.run.ts --no-input --stage e2e-${Date.now()}`,
      env: { TURNSTILE_SITEVERIFY_URL: `http://127.0.0.1:${stubPort}/turnstile/v0/siteverify` },
      url: `${baseURL}/api/evals`,
      timeout: 60_000,
    },
  ],
});
