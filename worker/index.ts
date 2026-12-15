import * as Cloudflare from "@alchemy.run/cloudflare";
import { ProviderMode } from "alchemy";
import { Config, Effect, Layer, Redacted } from "effect";
import { app, settings } from "./app";
import { domain } from "./constants";
import { live } from "./openrouter";
import { verification } from "./turnstile";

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
        TURNSTILE_SITE_KEY: local
          ? "1x00000000000000000000AA"
          : yield* Config.NonEmptyString("TURNSTILE_SITE_KEY"),
        TURNSTILE_SECRET_KEY: local
          ? Redacted.make("1x0000000000000000000000000000000AA")
          : yield* Config.Redacted("TURNSTILE_SECRET_KEY"),
      },
    };
  }),
  app(Layer.merge(live, verification)),
) {}
