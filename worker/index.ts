import * as Cloudflare from "@alchemy.run/cloudflare";
import { ProviderMode } from "alchemy";
import { Config, Effect, Layer } from "effect";
import { app, settings } from "./app";
import { domain } from "./constants";
import { live } from "./openrouter";
import { verification } from "./turnstile";
import { turnstileEnv } from "./widget";

export default class Worker extends Cloudflare.Worker<Worker>()(
  "Worker",
  Effect.gen(function* () {
    const local = (yield* ProviderMode.defaultProviderMode) === "local";
    return {
      ...settings,
      name: "pelican",
      main: import.meta.url,
      domain,
      dev: { port: 3147, strictPort: true },
      env: {
        HOSTNAME_EXPECTED: local ? "localhost" : domain,
        OPENROUTER_API_KEY: yield* Config.Redacted("OPENROUTER_API_KEY"),
        ...(yield* turnstileEnv),
      },
    };
  }),
  app(Layer.merge(live, verification)),
) {}
