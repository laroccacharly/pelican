import type { Queues } from "@alchemy.run/cloudflare";
import { Config, Effect, Layer, Schedule } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { verifyRequest } from "turnstile/server";
import { turnstileAction } from "#shared/constants";
import { Submission } from "#shared/schema";
import { dispatchFailed, gallery, reserve } from "./evals";
import { OpenRouter } from "./provider";

const json = (body: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } });
export const problem = (status: number, error: string) => Effect.succeed(json({ error }, status));

// The deployed version, which `bun run deploy` waits for.
const health = Effect.map(Effect.orDie(Config.String("DEPLOY_VERSION")), (version) =>
  json({ status: "ok", version }),
);

const list = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const cursor = new URL(request.url, "https://pelican.local").searchParams.get("before");
  const before = cursor === null ? Number.MAX_SAFE_INTEGER : Number(cursor);
  if (!Number.isSafeInteger(before) || before <= 0) return yield* problem(400, "Invalid cursor.");
  return json(yield* gallery(before));
});

const generate = (queue: Queues.WriteQueueClient) => Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(Submission);
  yield* verifyRequest(body.token, turnstileAction);
  const catalog = yield* (yield* OpenRouter).catalog;
  const model = catalog.find((entry) => entry.value === body.model);
  if (!model) return yield* problem(400, "Select an available model.");
  const id = yield* reserve(model);
  if (id === undefined)
    return yield* problem(429, "All five generations have been used in the last 24 hours.");
  yield* queue.send({ id }).pipe(
    Effect.timeout("3 seconds"),
    Effect.retry({ times: 2, schedule: Schedule.exponential("250 millis") }),
    Effect.catch(() => dispatchFailed(id)),
  );
  return json({ ...(yield* gallery(Number.MAX_SAFE_INTEGER)), id }, 202);
});

export const routes = (queue: Queues.WriteQueueClient) => Layer.mergeAll(
  HttpRouter.add("GET", "/health", health),
  HttpRouter.add("GET", "/api/evals", list),
  HttpRouter.add("POST", "/api/evals", generate(queue)),
  HttpRouter.add(
    "GET",
    "/api/models",
    OpenRouter.use((router) => Effect.map(router.catalog, (models) => json(models))),
  ),
);
