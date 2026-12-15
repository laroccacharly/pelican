import * as Cloudflare from "@alchemy.run/cloudflare";
import { ProviderMode } from "alchemy";
import { ALCHEMY_PHASE } from "alchemy/Phase";
import { Config, Effect, Redacted } from "effect";
import { domain, testSecretKey, testSiteKey } from "./constants";

// The Worker evaluates its props again when it runs, where the keys are already in its env.
const isRuntime = Effect.map(ALCHEMY_PHASE, (phase) => phase === "runtime");

const isLocal = Effect.map(ProviderMode.defaultProviderMode, (mode) => mode === "local");

const runtimeKeys = Effect.gen(function* () {
  return {
    TURNSTILE_SITE_KEY: yield* Config.NonEmptyString("TURNSTILE_SITE_KEY"),
    TURNSTILE_SECRET_KEY: yield* Config.Redacted("TURNSTILE_SECRET_KEY"),
  };
});

// Named explicitly, so `alchemy deploy --adopt` finds it.
const deployedKeys = Effect.gen(function* () {
  const widget = yield* Cloudflare.Turnstile.Widget("Turnstile", {
    name: "pelican",
    domains: [domain],
    mode: "managed",
  });
  return { TURNSTILE_SITE_KEY: widget.sitekey, TURNSTILE_SECRET_KEY: widget.secret };
});

/** Turnstile's keys for the Worker's env: Cloudflare's test keys locally, an Alchemy-managed widget on deploy. */
export const turnstileEnv = Effect.gen(function* () {
  if (yield* isLocal) {
    return { TURNSTILE_SITE_KEY: testSiteKey, TURNSTILE_SECRET_KEY: Redacted.make(testSecretKey) };
  }
  if (yield* isRuntime) return yield* runtimeKeys;
  return yield* deployedKeys;
});
