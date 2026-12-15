import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter, type HttpClient } from "effect/http";
import type { OpenRouter } from "./provider";
import type { Turnstile } from "./turnstile";
import { routes, problem } from "./routes";

export const Database = Cloudflare.D1.Database("Database", {
  name: "pelican-db",
  migrations: "migrations",
});

export const app = (services: Layer.Layer<OpenRouter | Turnstile, never, HttpClient.HttpClient>) =>
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.QueryDatabase(yield* Database);
    const handle = yield* HttpRouter.toHttpEffect(routes);
    return {
      fetch: handle.pipe(
        Effect.provide(
          Layer.merge(SQL.D1Layer(db), services.pipe(Layer.provide(FetchHttpClient.layer))),
        ),
        Effect.catchTags({
          SchemaError: () => problem(400, "Invalid submission."),
          ProviderError: () => problem(502, "OpenRouter unavailable."),
          SqlError: () => problem(500, "Database unavailable."),
          HttpServerError: (e) =>
            e.reason._tag === "RouteNotFound"
              ? problem(404, "Not found.")
              : problem(400, "Bad request."),
        }),
        Effect.orDie,
      ),
    };
  }).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseBinding));

export const settings = {
  compatibility: { date: "2026-09-01" },
  assets: { directory: "dist", runWorkerFirst: ["/api/*", "/health"] },
};
