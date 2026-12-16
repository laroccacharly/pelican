import { Clock, Duration, Effect, Schedule, Schema, Struct } from "effect";
import { SqlClient } from "effect/sql";
import { siteKey } from "turnstile/server";
import { dailyLimit, pageSize } from "#shared/constants";
import type { Evaluation, Model } from "#shared/schema";
import { day, generationTimeout, queueTimeout, retries, retryDelay } from "./constants";
import { interrupted, invalidSvg, timedOut } from "./errors";
import { OpenRouter, parameters, type Completion, Parameters } from "./provider";
import { extract } from "./svg";

export const gallery = Effect.fn("gallery")(function* (before: number) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  const stalled = sql`(state='queued' AND created < ${now - queueTimeout})
    OR (state='running' AND started < ${now - generationTimeout - queueTimeout})`;
  const list = sql<Evaluation & { stalled: number }>`
    SELECT id, created, model, name, svg, error, thinking, output, cost, elapsed, (${stalled}) AS stalled
    FROM evals WHERE id < ${before} ORDER BY id DESC LIMIT ${pageSize + 1}`;
  let results = yield* list;
  // No scheduler: the next gallery read settles abandoned jobs. Only unstarted jobs get a refund.
  if (results.some((row) => row.stalled)) {
    yield* sql`UPDATE evals SET state='failed', error=${interrupted},
      counted=CASE WHEN state='queued' THEN 0 ELSE counted END WHERE ${stalled}`;
    results = yield* list;
  }
  const [stats] = yield* sql<{ total: number; used: number; oldest: number | null }>`
 SELECT (SELECT COUNT(*) FROM evals) AS total, COUNT(*) AS used, MIN(created) AS oldest
 FROM evals WHERE created > ${now - day} AND counted = 1`;
  const rows = results.slice(0, pageSize).map(Struct.omit(["stalled"]));
  return {
    rows,
    more: results.length > pageSize,
    total: stats.total,
    remaining: Math.max(0, dailyLimit - stats.used),
    next: stats.oldest === null ? null : stats.oldest + day,
    siteKey: yield* siteKey,
  };
});

export const reserve = Effect.fn("reserve")(function* (model: Model) {
  const input = parameters(model);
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

export const dispatchFailed = Effect.fn("dispatchFailed")(function* (id: number) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`UPDATE evals SET state='failed', error=${interrupted}, counted=0
    WHERE id=${id} AND state='queued'`;
});

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Parameters));

export const run = Effect.fn("run")(function* (id: number) {
  const router = yield* OpenRouter;
  const sql = yield* SqlClient.SqlClient;
  const start = yield* Clock.currentTimeMillis;
  // Queue deliveries may repeat. Only the first claim can start a paid request.
  const [job] = yield* sql<{ config: string }>`UPDATE evals SET state='running', started=${start}
    WHERE id=${id} AND state='queued' RETURNING config`;
  if (!job) return;
  const result = yield* decode(job.config).pipe(
    Effect.flatMap(router.generate),
    Effect.catchTags({
      SchemaError: () => Effect.succeed(failure(interrupted)),
      ProviderError: (error) => Effect.succeed(failure(error.message)),
    }),
    Effect.timeoutOrElse({
      duration: Duration.millis(generationTimeout),
      orElse: () => Effect.succeed(failure(timedOut)),
    }),
  );
  const elapsed = (yield* Clock.currentTimeMillis) - start;
  const svg = result.error ? null : extract(result.text);
  const error = result.error ?? (svg === null ? invalidSvg : null);
  yield* sql`UPDATE evals SET state=${error === null ? "done" : "failed"},svg=${svg},error=${error},thinking=${result.thinking},
 output=${result.output},cost=${result.cost},elapsed=${elapsed},counted=${Number(usesSlot(result))} WHERE id=${id} AND state='running'`
    .pipe(Effect.retry({ times: retries, schedule: Schedule.exponential(retryDelay) }));
});
