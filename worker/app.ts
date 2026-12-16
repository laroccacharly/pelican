import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { Clock, Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter, HttpServerRequest, type HttpClient } from "effect/http";
import * as Turnstile from "turnstile/server";
import { publishTimeout } from "./constants";
import { turnstileRejected, turnstileUnavailable } from "./errors";
import type { OpenRouter } from "./provider";
import type { Progress } from "#shared/schema";
import { Updates } from "./updates";
import { adminRoutes } from "./admin";
import { run } from "./evals";
import { routes, problem } from "./routes";

export const Database = Cloudflare.D1.Database("Database", {
  name: "pelican-db",
  migrations: "migrations",
});

export const app = (openRouter: Layer.Layer<OpenRouter, never, HttpClient.HttpClient>) =>
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.QueryDatabase(yield* Database);
    const updates = yield* Updates;
    const hub = () => updates.getByName("gallery");
    const services = Layer.merge(SQL.D1Layer(db), openRouter.pipe(Layer.provide(FetchHttpClient.layer)));
    const processJob = Effect.fnUntraced(function* (id: number) {
      const runtime = yield* RuntimeContext;
      const publish = (progress: Progress | null) =>
        Effect.suspend(() => hub().publish(id, progress)).pipe(
          Effect.provideService(RuntimeContext, runtime),
          Effect.timeout(publishTimeout),
          Effect.ignoreCause,
        );
      yield* run(id, publish).pipe(Effect.provide(services));
      yield* publish(null);
    });

    // A DO has only one alarm. Independent objects let slow drawings run concurrently.
    class Generation extends Cloudflare.DurableObject<Generation>()(
      "Generation",
      Effect.gen(function* () {
        const state = yield* Cloudflare.DurableObjectState;
        return Effect.succeed({
          schedule: () => Effect.flatMap(Clock.currentTimeMillis, (now) => state.storage.setAlarm(now)),
          alarm: () => processJob(Number(state.id.name)).pipe(Effect.orDie),
        });
      }),
    ) {}
    const jobs = yield* Generation;
    const dispatch = (id: number) => Effect.suspend(() => jobs.getByName(String(id)).schedule());

    const live = HttpRouter.add("GET", "/api/live", Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (request.headers.upgrade?.toLowerCase() !== "websocket")
        return yield* problem(426, "WebSocket required.");
      return yield* hub().fetch(request);
    }));
    const refresh = Effect.suspend(() => hub().refresh()).pipe(Effect.timeout(publishTimeout), Effect.ignoreCause);
    const handle = yield* HttpRouter.toHttpEffect(Layer.mergeAll(routes(dispatch), adminRoutes(refresh), live));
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
  }).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseBinding));

export const settings = {
  compatibility: { date: "2026-09-01" },
  assets: { directory: "dist", runWorkerFirst: ["/api/*", "/health"] },
};
