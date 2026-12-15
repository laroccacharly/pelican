import * as Cloudflare from "@alchemy.run/cloudflare";
import { Layer } from "effect";
import { app, settings } from "../worker/app";
import { challenge, fake } from "./fake";

export default class TestWorker extends Cloudflare.Worker<TestWorker>()(
  "TestWorker",
  {
    ...settings,
    name: "pelican-test",
    main: import.meta.url,
    dev: { port: 3148, strictPort: true },
    env: { TURNSTILE_SITE_KEY: "test-site-key", DEPLOY_VERSION: "test-version" },
  },
  app(Layer.merge(fake, challenge)),
) {}
