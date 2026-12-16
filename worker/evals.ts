import { Clock, Duration, Effect } from "effect";
import { SqlClient } from "effect/sql";
import { siteKey } from "turnstile/server";
import { dailyLimit, pageSize } from "#shared/constants";
import type { Evaluation, Model } from "#shared/schema";
import { day, generationTimeout } from "./constants";
import { interrupted, invalidSvg, timedOut } from "./errors";
import { OpenRouter, parameters, type Completion, type Parameters } from "./provider";
import { extract } from "./svg";

export const gallery = Effect.fn("gallery")(function* (before: number) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  const results =
    yield* sql<Evaluation>`SELECT id, created, model, name, svg, error, thinking, output, cost, elapsed
 FROM evals WHERE id < ${before} ORDER BY id DESC LIMIT ${pageSize + 1}`;
  const [stats] = yield* sql<{ total: number; used: number; oldest: number | null }>`
 SELECT (SELECT COUNT(*) FROM evals) AS total, COUNT(*) AS used, MIN(created) AS oldest
 FROM evals WHERE created > ${now - day} AND counted = 1`;
  const rows = results
    .slice(0, pageSize)
    .map((row) =>
      row.elapsed === null && now - row.created > generationTimeout
        ? { ...row, error: interrupted }
        : row,
    );
  return {
    rows,
    more: results.length > pageSize,
    total: stats.total,
    remaining: Math.max(0, dailyLimit - stats.used),
    next: stats.oldest === null ? null : stats.oldest + day,
    siteKey: yield* siteKey,
  };
});

const reserve = Effect.fn("reserve")(function* (model: Model, input: Parameters) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  // A single D1 write checks and reserves a slot before any paid request starts.
  const [row] = yield* sql<{ id: number }>`INSERT INTO evals (created,model,name,config)
 SELECT ${now},${model.value},${model.label},${JSON.stringify(input)}
 WHERE (SELECT COUNT(*) FROM evals WHERE created > ${now - day} AND counted = 1) < ${dailyLimit}
 RETURNING id`;
  return row?.id;
});

// OpenRouter failed to answer, so nothing was drawn: the slot goes back. A timeout or an invalid SVG still counts.
export const usesSlot = (result: Completion) => result.error === null || result.error === timedOut;

const failure = (error: string): Completion => ({
  error,
  text: "",
  thinking: null,
  output: null,
  cost: null,
});

export const run = Effect.fn("run")(function* (model: Model) {
  const input = parameters(model);
  const id = yield* reserve(model, input);
  if (id === undefined) return false;
  const router = yield* OpenRouter;
  const sql = yield* SqlClient.SqlClient;
  const start = yield* Clock.currentTimeMillis;
  const result = yield* router.generate(input).pipe(
    Effect.catch((error) => Effect.succeed(failure(error.message))),
    Effect.timeoutOrElse({
      duration: Duration.millis(generationTimeout),
      orElse: () => Effect.succeed(failure(timedOut)),
    }),
  );
  const elapsed = (yield* Clock.currentTimeMillis) - start;
  const svg = result.error ? null : extract(result.text);
  const error = result.error ?? (svg === null ? invalidSvg : null);
  yield* sql`UPDATE evals SET svg=${svg},error=${error},thinking=${result.thinking},
 output=${result.output},cost=${result.cost},elapsed=${elapsed},counted=${Number(usesSlot(result))} WHERE id=${id}`;
  return true;
});
