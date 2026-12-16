import * as Cloudflare from "@alchemy.run/cloudflare";
import { Config, Effect, Option } from "effect";
import * as Deploy from "effect-lib/deploy";
import { turnstileEnv } from "turnstile/alchemy";
import { app, settings } from "./app";
import { live } from "./openrouter";
import { siteUrl, widget } from "./site";

export default class Worker extends Cloudflare.Worker<Worker>()(
  "Worker",
  Effect.gen(function* () {
    const url = yield* siteUrl;
    const admin = yield* Config.option(Config.Redacted("PELICAN_ADMIN_API_KEY"));
    return {
      ...settings,
      name: "pelican",
      main: import.meta.url,
      ...Option.match(url, { onNone: () => ({}), onSome: (site) => ({ domain: site.hostname }) }),
      dev: { port: 3147, strictPort: true },
      env: {
        ...Option.match(url, { onNone: () => ({}), onSome: (site) => ({ PELICAN_URL: site.origin }) }),
        // The commit deployed, read again when the Worker runs; this checkout's under `alchemy dev`.
        DEPLOY_VERSION: yield* Deploy.workerVersion(import.meta.dir),
        OPENROUTER_API_KEY: yield* Config.Redacted("OPENROUTER_API_KEY"),
        ...Option.match(admin, { onNone: () => ({}), onSome: (key) => ({ PELICAN_ADMIN_API_KEY: key }) }),
        ...(yield* turnstileEnv(widget)),
      },
    };
  }),
  app(live),
) {}
