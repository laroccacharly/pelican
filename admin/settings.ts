import { Context, Effect, Layer, Redacted } from "effect";
import * as Credentials from "effect-lib/credentials";
import * as Deploy from "effect-lib/deploy";

const pelicanUrl = Deploy.Cloudflare.workerUrl("PELICAN_URL");
const adminApiKey = Credentials.secret("PELICAN_ADMIN_API_KEY", { label: "Pelican admin API key" });

/** The deployed app and its admin key: each from the env, else the vault, else the OS keyring. */
export class AdminSettings extends Context.Service<AdminSettings, {
  readonly url: URL;
  readonly key: Redacted.Redacted<string>;
}>()("pelican/admin/settings/AdminSettings") {
  static readonly layer = Layer.effect(
    AdminSettings,
    Effect.gen(function* () {
      const url = new URL(Redacted.value(yield* pelicanUrl.resolve));
      return AdminSettings.of({ url, key: yield* adminApiKey.resolve });
    }),
  ).pipe(Layer.provide(Credentials.layer(Credentials.defaultKeyring())));
}
