import * as Cloudflare from "@alchemy.run/cloudflare";
import { Effect } from "effect";
import { turnstileEnv } from "turnstile/alchemy";
import { app, settings } from "../worker/app";
import { fake } from "./fake";

// Pelican with a fake OpenRouter and the real Turnstile verifier, which gets Cloudflare's test keys under `alchemy dev`
// and asks the fake siteverify at TURNSTILE_SITEVERIFY_URL.
export default class TestWorker extends Cloudflare.Worker<TestWorker>()(
  "TestWorker",
  Effect.gen(function* () {
    return {
      ...settings,
      name: "pelican-test",
      main: import.meta.url,
      dev: { port: 3148, strictPort: true },
      env: {
        DEPLOY_VERSION: "test-version",
        PELICAN_ADMIN_API_KEY: "test-secret",
        ...(yield* turnstileEnv({ name: "pelican-test", domains: ["localhost"] })),
      },
    };
  }),
  app(fake),
) {}
