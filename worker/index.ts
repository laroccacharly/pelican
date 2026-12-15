import * as Cloudflare from "@alchemy.run/cloudflare";
import { Config, Effect, Layer, Option } from "effect";
import * as Deploy from "effect-lib/deploy";
import { app, settings } from "./app";
import { live } from "./openrouter";
import { siteUrl } from "./site";
import { verification } from "./turnstile";
import { turnstileEnv } from "./widget";

export default class Worker extends Cloudflare.Worker<Worker>()(
  "Worker",
  Effect.gen(function* () {
    const url = yield* siteUrl;
    const hostname = Option.map(url, (site) => site.hostname);
    return {
      ...settings,
      name: "pelican",
      main: import.meta.url,
      ...Option.match(hostname, { onNone: () => ({}), onSome: (domain) => ({ domain }) }),
      dev: { port: 3147, strictPort: true },
      env: {
        ...Option.match(url, { onNone: () => ({}), onSome: (site) => ({ PELICAN_URL: site.origin }) }),
        HOSTNAME_EXPECTED: Option.getOrElse(hostname, () => "localhost"),
        // The commit deployed, read again when the Worker runs; this checkout's under `alchemy dev`.
        DEPLOY_VERSION: yield* Deploy.workerVersion(import.meta.dir),
        OPENROUTER_API_KEY: yield* Config.Redacted("OPENROUTER_API_KEY"),
        ...(yield* turnstileEnv(hostname)),
      },
    };
  }),
  app(Layer.merge(live, verification)),
) {}
