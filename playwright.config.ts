import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:3148";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.e2e.ts",
  workers: 1,
  use: {
    baseURL,
    launchOptions: existsSync("/usr/bin/chromium") ? { executablePath: "/usr/bin/chromium" } : {},
  },
  webServer: {
    command:
      "bun run build && bunx alchemy dev tests/alchemy.run.ts --no-input --stage e2e-" + Date.now(),
    url: baseURL + "/api/evals",
    timeout: 30000,
  },
});
