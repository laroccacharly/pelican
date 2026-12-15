import * as Cloudflare from "@alchemy.run/cloudflare";
import { ALCHEMY_PHASE } from "alchemy/Phase";
import { Config, Effect, Option, Redacted } from "effect";
import { testSecretKey, testSiteKey } from "./constants";

// The Worker evaluates its props again when it runs, where the keys are already in its env.
const isRuntime = Effect.map(ALCHEMY_PHASE, (phase) => phase === "runtime");

const testKeys = {
  TURNSTILE_SITE_KEY: testSiteKey,
  TURNSTILE_SECRET_KEY: Redacted.make(testSecretKey),
};

const runtimeKeys = Effect.gen(function* () {
  return {
    TURNSTILE_SITE_KEY: yield* Config.NonEmptyString("TURNSTILE_SITE_KEY"),
    TURNSTILE_SECRET_KEY: yield* Config.Redacted("TURNSTILE_SECRET_KEY"),
  };
});

// Named explicitly, so `alchemy deploy --adopt` finds it.
const deployedKeys = (hostname: string) =>
  Effect.gen(function* () {
    const widget = yield* Cloudflare.Turnstile.Widget("Turnstile", {
      name: "pelican",
      domains: [hostname],
      mode: "managed",
    });
    return { TURNSTILE_SITE_KEY: widget.sitekey, TURNSTILE_SECRET_KEY: widget.secret };
  });

/** Turnstile's keys for the Worker's env: Cloudflare's test keys locally, an Alchemy-managed widget for `hostname` on deploy. */
export const turnstileEnv = (hostname: Option.Option<string>) =>
  Effect.gen(function* () {
    if (Option.isNone(hostname)) return testKeys;
    if (yield* isRuntime) return yield* runtimeKeys;
    return yield* deployedKeys(hostname.value);
  });
