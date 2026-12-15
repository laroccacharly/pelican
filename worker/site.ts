import { ProviderMode } from "alchemy";
import { Config, Effect, Option } from "effect";
import type { WidgetOptions } from "turnstile/alchemy";

const siteUrlKey = "PELICAN_URL";

const isLocal = Effect.map(ProviderMode.defaultProviderMode, (mode) => mode === "local");

/**
 * Where the Worker is reached, e.g. https://pelican.laroccadev.com: PELICAN_URL, which `bun run deploy` passes and the
 * Worker keeps in its env to read again when it runs. None under `alchemy dev`, which serves localhost.
 */
export const siteUrl = Effect.gen(function* () {
  if (yield* isLocal) return Option.none<URL>();
  return Option.some(yield* Config.URL(siteUrlKey));
});

/** The Turnstile widget for PELICAN_URL's host, named "pelican" so `alchemy deploy --adopt` finds the existing one. */
export const widget = Config.URL(siteUrlKey).pipe(
  Effect.map((url): WidgetOptions => ({ name: "pelican", domains: [url.hostname] })),
);
