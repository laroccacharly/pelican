import { ProviderMode } from "alchemy";
import { Config, Effect, Option } from "effect";

const isLocal = Effect.map(ProviderMode.defaultProviderMode, (mode) => mode === "local");

/**
 * Where the Worker is reached, e.g. https://pelican.laroccadev.com: PELICAN_URL, which `bun run deploy` passes and the
 * Worker keeps in its env to read again when it runs. None under `alchemy dev`, which serves localhost.
 */
export const siteUrl = Effect.gen(function* () {
  if (yield* isLocal) return Option.none<URL>();
  return Option.some(new URL(yield* Config.String("PELICAN_URL")));
});
