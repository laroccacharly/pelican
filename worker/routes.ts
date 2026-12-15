import { Config, Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Submission } from "#shared/schema";
import { gallery, run } from "./evals";
import { OpenRouter } from "./provider";
import { Turnstile } from "./turnstile";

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

const generate = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const body = yield* HttpServerRequest.schemaBodyJson(Submission);
  const verified = yield* (yield* Turnstile).verify(
    body.token,
    request.headers["cf-connecting-ip"],
  );
  if (!verified) return yield* problem(403, "Verification failed. Try again.");
  const catalog = yield* (yield* OpenRouter).catalog;
  const model = catalog.find((entry) => entry.value === body.model);
  if (!model) return yield* problem(400, "Select an available model.");
  if (!(yield* run(model)))
    return yield* problem(429, "All five generations have been used in the last 24 hours.");
  return json(yield* gallery(Number.MAX_SAFE_INTEGER));
});

export const routes = Layer.mergeAll(
  HttpRouter.add("GET", "/health", health),
  HttpRouter.add("GET", "/api/evals", list),
  HttpRouter.add("POST", "/api/evals", generate),
  HttpRouter.add(
    "GET",
    "/api/models",
    OpenRouter.use((router) => Effect.map(router.catalog, (models) => json(models))),
  ),
);
