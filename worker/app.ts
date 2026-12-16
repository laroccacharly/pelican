import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import { Effect, Layer, Schema, Stream } from "effect";
import { FetchHttpClient, HttpRouter, type HttpClient } from "effect/http";
import * as Turnstile from "turnstile/server";
import { turnstileRejected, turnstileUnavailable } from "./errors";
import type { OpenRouter } from "./provider";
import { run } from "./evals";
import { routes, problem } from "./routes";

export const Database = Cloudflare.D1.Database("Database", {
  name: "pelican-db",
  migrations: "migrations",
});

const Generations = Cloudflare.Queues.Queue("Generations", { name: "pelican-generations" });
const message = Schema.decodeUnknownEffect(Schema.Struct({ id: Schema.Int }));

export const app = (openRouter: Layer.Layer<OpenRouter, never, HttpClient.HttpClient>) =>
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.QueryDatabase(yield* Database);
    const queue = yield* Generations;
    const producer = yield* Cloudflare.Queues.WriteQueue(queue);
    const services = Layer.merge(SQL.D1Layer(db), openRouter.pipe(Layer.provide(FetchHttpClient.layer)));
    yield* Cloudflare.Queues.consumeQueueMessages(queue, { batchSize: 1, maxRetries: 3 }, (messages) =>
      Stream.runForEach(messages, (item) =>
        message(item.body).pipe(Effect.flatMap(({ id }) => run(id))),
      ).pipe(Effect.provide(services)),
    );
    const handle = yield* HttpRouter.toHttpEffect(routes(producer));
    return {
      fetch: handle.pipe(
        Effect.provide(
          Layer.merge(
            services,
            // Turnstile reads its keys from the env when it verifies, not when it is built.
            Turnstile.layer.pipe(Layer.provide(FetchHttpClient.layer)),
          ),
        ),
        Effect.catchTags({
          SchemaError: () => problem(400, "Invalid submission."),
          TurnstileRejected: () => problem(403, turnstileRejected),
          TurnstileUnavailable: () => problem(503, turnstileUnavailable),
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
  }).pipe(
    Effect.provide(Layer.mergeAll(
      Cloudflare.D1.QueryDatabaseBinding,
      Cloudflare.Queues.WriteQueueBinding,
      Cloudflare.Queues.EventSourceLive,
    )),
  );

export const settings = {
  compatibility: { date: "2026-09-01" },
  assets: { directory: "dist", runWorkerFirst: ["/api/*", "/health"] },
};
