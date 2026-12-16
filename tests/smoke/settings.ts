import { Context, Effect, Layer, Redacted } from "effect";
import { defaultKeyring, layer as credentialsLayer } from "effect-lib/credentials";
import * as Deploy from "effect-lib/deploy";

// The name `bun run deploy` stores it under, so a smoke run checks the app the last deploy made.
const pelicanUrl = Deploy.Cloudflare.workerUrl("PELICAN_URL");

/** Where the app is deployed: PELICAN_URL from the env, else the vault, else the OS keyring. */
export class SmokeSettings extends Context.Service<SmokeSettings, { readonly url: URL }>()(
  "pelican/tests/smoke/settings/SmokeSettings",
) {
  static readonly layer = Layer.effect(
    SmokeSettings,
    pelicanUrl.resolve.pipe(Effect.map((url) => SmokeSettings.of({ url: new URL(Redacted.value(url)) }))),
  ).pipe(Layer.provide(credentialsLayer(defaultKeyring())));
}
