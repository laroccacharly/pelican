import { Clock, Config, Effect, Layer, Option, Redacted } from "effect";
import { Mac } from "effect/crypto";
import { HttpRouter, HttpServerRequest } from "effect/http";
import { SqlClient } from "effect/sql";
import { pageSize } from "#shared/constants";
import { day } from "./constants";
import { activeEval, invalidId, missingEval, unauthorized } from "./errors";
import { pageCount, quota } from "./evals";
import { json, paged, problem } from "./routes";

interface Change {
  readonly action: string;
  readonly affected: number;
  readonly body: object;
}

const adminKey = Config.option(Config.Redacted("PELICAN_ADMIN_API_KEY")).pipe(Effect.orDie);
const encoder = new TextEncoder();
const bearerToken = (authorization: string | undefined) => authorization?.match(/^Bearer (\S+)$/i)?.[1];
const sameSecret = (a: string, b: string) => Mac.timingSafeEqual(encoder.encode(a), encoder.encode(b));
const parseId = (raw: string | undefined) =>
  raw !== undefined && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : undefined;
const usesQuota = (sql: SqlClient.SqlClient, now: number) => sql`counted=1 AND created > ${now - day}`;

// Without a configured key, every admin request is refused.
const authenticated = <A, E, R>(handler: Effect.Effect<A, E, R>) => Effect.gen(function* () {
  const key = yield* adminKey;
  const token = bearerToken((yield* HttpServerRequest.HttpServerRequest).headers.authorization);
  if (Option.isNone(key) || token === undefined || !sameSecret(token, Redacted.value(key.value)))
    return yield* problem(401, unauthorized);
  return yield* handler;
});

const listEvals = Effect.fn("listEvals")(function* (page: number) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  const rows = yield* sql<{ created: number; counted: number }>`
    SELECT id, created, started, model, name, state, error, counted, cost, elapsed
    FROM evals ORDER BY id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  const { total, ...usage } = yield* quota(now);
  return {
    total,
    page,
    pages: pageCount(total),
    quota: usage,
    rows: rows.map((row) => ({
      ...row,
      counted: row.counted === 1,
      usesCurrentQuota: row.counted === 1 && row.created > now - day,
    })),
  };
});

const refund = Effect.fn("refund")(function* (id: number) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  const rows = yield* sql`UPDATE evals SET counted=0 WHERE id=${id} AND ${usesQuota(sql, now)} RETURNING id`;
  return { action: "refund", affected: rows.length, body: { id, refunded: rows.length > 0 } };
});

const remove = Effect.fn("remove")(function* (id: number) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql`DELETE FROM evals WHERE id=${id} RETURNING id`;
  return { action: "delete", affected: rows.length, body: { id, deleted: rows.length > 0 } };
});

// Refunds every finished eval in the window. Queued and running ones keep their slot until they finish.
const resetQuota = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* Clock.currentTimeMillis;
  const rows = yield* sql`UPDATE evals SET counted=0
    WHERE state IN ('done','failed') AND ${usesQuota(sql, now)} RETURNING id`;
  return { action: "reset", affected: rows.length, body: { refunded: rows.length } };
});

export const adminRoutes = <R>(refresh: Effect.Effect<void, never, R>) => {
  const respond = Effect.fnUntraced(function* ({ action, affected, body }: Change) {
    yield* Effect.logInfo({ action, ...body, affected });
    if (affected > 0) yield* refresh;
    const { remaining } = yield* quota(yield* Clock.currentTimeMillis);
    return json({ ...body, remaining });
  });

  // A queued or running eval still has a generation that writes to it.
  const changeFinishedEval = <E, R2>(change: (id: number) => Effect.Effect<Change, E, R2>) =>
    authenticated(Effect.gen(function* () {
      const id = parseId((yield* HttpRouter.params).id);
      if (id === undefined) return yield* problem(400, invalidId);
      const sql = yield* SqlClient.SqlClient;
      const [row] = yield* sql<{ state: string }>`SELECT state FROM evals WHERE id=${id}`;
      if (!row) return yield* problem(404, missingEval);
      if (row.state !== "done" && row.state !== "failed") return yield* problem(409, activeEval);
      return yield* respond(yield* change(id));
    }));

  return Layer.mergeAll(
    HttpRouter.add("GET", "/api/admin/evals", authenticated(paged(listEvals))),
    HttpRouter.add("POST", "/api/admin/evals/:id/refund", changeFinishedEval(refund)),
    HttpRouter.add("DELETE", "/api/admin/evals/:id", changeFinishedEval(remove)),
    HttpRouter.add("POST", "/api/admin/quota/reset", authenticated(Effect.flatMap(resetQuota, respond))),
  );
};
