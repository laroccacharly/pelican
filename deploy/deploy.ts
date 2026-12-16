// `bun run deploy`: lints and tests, builds the UI, deploys the Worker on the host of PELICAN_URL with this checkout's
// commit as DEPLOY_VERSION, then waits for PELICAN_URL/health to answer it. Secrets come from the vault, then the OS
// keyring, where `bun run deploy login` keeps them. The Cloudflare token needs Turnstile Sites Write too: ccf's
// `worker` token has it.

import * as Credentials from "effect-lib/credentials";
import * as Deploy from "effect-lib/deploy";

/** The OpenRouter key the Worker draws the pelicans with. */
const OpenRouterApiKey = Credentials.secret("OPENROUTER_API_KEY", { label: "OpenRouter API key" });

const AdminApiKey = Credentials.secret("PELICAN_ADMIN_API_KEY", { label: "Pelican admin API key", optional: true });

Deploy.run(
  {
    app: "pelican",
    secrets: [...Deploy.Cloudflare.deploySecrets(), OpenRouterApiKey, AdminApiKey],
    verification: Deploy.Cloudflare.workerHealth("PELICAN_URL"),
    preflight: [
      ["bun", "run", "typecheck"],
      ["bun", "run", "lint"],
      ["bun", "run", "test"],
    ],
    build: ["bun", "run", "build"],
  },
  { version: "0.1.0" },
);
