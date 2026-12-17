import { Config, Effect, Layer, Option, Schedule, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { verifyRequest } from "turnstile/server";
import { defaultSorting, turnstileAction } from "#shared/constants";
import { Sorting, Submission } from "#shared/schema";
import { dispatchFailed, gallery, reserve } from "./evals";
import { OpenRouter } from "./provider";
import { invalidPage, invalidSorting } from "./errors";

export const json = (body: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } });
export const problem = (status: number, error: string) => Effect.succeed(json({ error }, status));

// The deployed version, which `bun run deploy` waits for.
const health = Effect.map(Effect.orDie(Config.String("DEPLOY_VERSION")), (version) =>
  json({ status: "ok", version }),
);

const searchParams = Effect.map(
  HttpServerRequest.HttpServerRequest,
  (request) => new URL(request.url, "https://pelican.local").searchParams,
);
const parsePage = (raw: string | null) => (raw === null ? 1 : Number(raw));
const decodeSorting = Schema.decodeUnknownOption(Sorting);
const parseSorting = (params: URLSearchParams) =>
  decodeSorting({
    sort: params.get("sort") ?? defaultSorting.sort,
    order: params.get("order") ?? defaultSorting.order,
  });

// Serves `?page=N`, 1 when omitted.
export const paged = <E, R>(load: (page: number) => Effect.Effect<unknown, E, R>) => Effect.gen(function* () {
  const page = parsePage((yield* searchParams).get("page"));
  if (!Number.isSafeInteger(page) || page < 1) return yield* problem(400, invalidPage);
  return json(yield* load(page));
});

// Serves `?sort=K&order=asc|desc` on top of `?page=N`, newest first when omitted.
const sortedGallery = Effect.gen(function* () {
  const sorting = parseSorting(yield* searchParams);
  if (Option.isNone(sorting)) return yield* problem(400, invalidSorting);
  return yield* paged((page) => gallery(page, sorting.value));
});

type Dispatch<R> = (id: number) => Effect.Effect<void, unknown, R>;

const generate = <R>(dispatch: Dispatch<R>) => Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(Submission);
  yield* verifyRequest(body.token, turnstileAction);
  const catalog = yield* (yield* OpenRouter).catalog;
  const model = catalog.find((entry) => entry.value === body.model);
  if (!model) return yield* problem(400, "Select an available model.");
  const id = yield* reserve(model);
  if (id === undefined)
    return yield* problem(429, "All five generations have been used in the last 24 hours.");
  yield* dispatch(id).pipe(
    Effect.timeout("3 seconds"),
    Effect.sandbox,
    Effect.retry({ times: 2, schedule: Schedule.exponential("250 millis") }),
    Effect.catch(() => dispatchFailed(id)),
  );
  return json({ id }, 202);
});

export const routes = <R>(dispatch: Dispatch<R>) => Layer.mergeAll(
  HttpRouter.add("GET", "/health", health),
  HttpRouter.add("GET", "/api/evals", sortedGallery),
  HttpRouter.add("POST", "/api/evals", generate(dispatch)),
  HttpRouter.add(
    "GET",
    "/api/models",
    OpenRouter.use((router) => Effect.map(router.catalog, (models) => json(models))),
  ),
);
