import { Clock, Duration, Effect, Schedule, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { siteKey } from "turnstile/server";
import { dailyLimit, pageSize } from "#shared/constants";
import type { Drawing, Evaluation, Model, Progress, Sorting } from "#shared/schema";
import { day, generationTimeout, stallGrace, retries, retryDelay } from "./constants";
import { interrupted, invalidSvg, timedOut } from "./errors";
import { OpenRouter, parameters, type Completion, Parameters } from "./provider";
import { extract } from "./svg";

export const quota = Effect.fn("quota")(function* (now: number) {
  const sql = yield* SqlClient.SqlClient;
  const [stats] = yield* sql<{ total: number; used: number; oldest: number | null }>`
    SELECT (SELECT COUNT(*) FROM evals) AS total, COUNT(*) AS used, MIN(created) AS oldest
    FROM evals WHERE created > ${now - day} AND counted = 1`;
  return {
    total: stats.total,
    limit: dailyLimit,
    used: stats.used,
    remaining: Math.max(0, dailyLimit - stats.used),
    next: stats.oldest === null ? null : stats.oldest + day,
  };
});

export const pageCount = (total: number) => Math.max(1, Math.ceil(total / pageSize));

// Abandoned jobs never finish on their own, so a gallery read fails them. Only unstarted jobs get a refund.
const failStalled = Effect.fn("failStalled")(function* (now: number) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`UPDATE evals SET state='failed', error=${interrupted},
    counted=CASE WHEN state='queued' THEN 0 ELSE counted END
    WHERE (state='queued' AND created < ${now - stallGrace})
      OR (state='running' AND started < ${now - generationTimeout - stallGrace})`;
});

// Rows without the sorted metric go last either way, and ties follow the id in the same direction,
// so ascending is exactly descending reversed.
const orderBy = (sql: SqlClient.SqlClient, { sort, order }: Sorting) => {
  const direction = sql.literal(order === "asc" ? "ASC" : "DESC");
  return sql`${sql(sort)} IS NULL, ${sql(sort)} ${direction}, id ${direction}`;
};

// One page of finished evals in the asked order. A page past the end shows the last one.
export const gallery = Effect.fn("gallery")(function* (requested: number, sorting: Sorting) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  yield* failStalled(now);
  const finished = sql`state IN ('done','failed')`;
  const [{ total }] = yield* sql<{ total: number }>`SELECT COUNT(*) AS total FROM evals WHERE ${finished}`;
  const pages = pageCount(total);
  const page = Math.min(requested, pages);
  const rows = yield* sql<Evaluation>`
    SELECT id, created, model, name, svg, error, thinking, output, cost, elapsed, released
    FROM evals WHERE ${finished} ORDER BY ${orderBy(sql, sorting)} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  const { remaining, next } = yield* quota(now);
  return { rows, page, pages, total, remaining, next, asOf: now, siteKey: yield* siteKey };
});

const drawn = (sql: SqlClient.SqlClient) => sql`state='done' AND svg IS NOT NULL`;

// Every drawing, without its SVG, so the compare dialog can search them all at once.
export const drawings = Effect.fn("drawings")(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql<Drawing>`SELECT id, created, model, name FROM evals WHERE ${drawn(sql)} ORDER BY id DESC`;
});

export const drawing = Effect.fn("drawing")(function* (id: number) {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<Evaluation>`
    SELECT id, created, model, name, svg, error, thinking, output, cost, elapsed, released
    FROM evals WHERE id=${id} AND ${drawn(sql)}`;
  return row;
});

export const reserve = Effect.fn("reserve")(function* (model: Model) {
  const input = parameters(model);
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  // A single D1 write checks and reserves a slot before any paid request starts.
  const [row] = yield* sql<{ id: number }>`INSERT INTO evals (created,model,name,config,released)
 SELECT ${now},${model.value},${model.label},${JSON.stringify(input)},${model.released}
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

type Notify = (progress: Progress) => Effect.Effect<void>;

export const run = Effect.fn("run")(function* (id: number, notify?: Notify) {
  const router = yield* OpenRouter;
  const sql = yield* SqlClient.SqlClient;
  const start = yield* Clock.currentTimeMillis;
  // Alarms may fire more than once. Only the first claim can start a paid request.
  const [job] = yield* sql<{ config: string; model: string; name: string }>`UPDATE evals
    SET state='running', started=${start} WHERE id=${id} AND state='queued' RETURNING config, model, name`;
  if (!job) return;
  const report = (estimate: number) =>
    notify?.({ id, model: job.model, name: job.name, started: start, estimate }) ?? Effect.void;
  yield* report(0);
  const result = yield* decode(job.config).pipe(
    Effect.flatMap((input) => router.generate(input, report)),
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
