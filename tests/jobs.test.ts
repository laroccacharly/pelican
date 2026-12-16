import { Database, type SQLQueryBindings } from "bun:sqlite";
import { expect, test } from "bun:test";
import { ConfigProvider, Effect, Layer } from "effect";
import { D1Client } from "@effect/sql-d1";
import { gallery, run } from "../worker/evals";
import { OpenRouter } from "../worker/provider";
import { fake } from "./fake";

// Exercise the real claim and expiry SQL against local SQLite without waiting for the timeouts.
const database = (db: Database) => D1Client.layer({
  db: {
    prepare: (sql: string) => ({
      bind: (...params: SQLQueryBindings[]) => ({
        all: async () => ({ results: db.query(sql).all(...params) }),
      }),
    }),
  } as D1Client.D1ClientConfig["db"],
});

test("migration, duplicate delivery and abandoned jobs preserve the daily count", async () => {
  using db = new Database(":memory:");
  const migrate = async (name: string) =>
    db.exec(await Bun.file(new URL(`../migrations/${name}.sql`, import.meta.url)).text());
  await migrate("0001_evals");
  await migrate("0002_counted");
  db.exec(`INSERT INTO evals (created,model,name,config,elapsed,svg,error,counted) VALUES
    (0,'old','old','{}',123,'<svg/>',NULL,1),
    (0,'old','old','{}',456,NULL,'Provider offline.',0),
    (0,'old','old','{}',NULL,NULL,NULL,1)`);
  await migrate("0003_generation_state");
  expect(db.query("SELECT state,counted FROM evals ORDER BY id").values()).toEqual([
    ["done", 1], ["failed", 0], ["failed", 1],
  ]);

  const config = JSON.stringify({
    model: "test/bird", messages: [], max_tokens: 10, stream: true, stream_options: { include_usage: true },
  });
  db.run(`INSERT INTO evals (created,model,name,config,state,started) VALUES
    (0,'bird','bird',?,'queued',NULL),
    (0,'bird','bird',?,'queued',NULL),
    (0,'bird','bird',?,'running',0)`, [config, config, config]);

  let calls = 0;
  const provider = Layer.effect(OpenRouter, OpenRouter.useSync((router) => ({
    ...router,
    generate: (input) => {
      calls++;
      return router.generate(input);
    },
  }))).pipe(Layer.provide(fake));
  await Effect.gen(function* () {
    yield* Effect.all([run(4), run(4)], { concurrency: 2 });
    yield* gallery(10);
    yield* run(5);
    yield* run(6);
  }).pipe(
    Effect.provide([
      database(db),
      provider,
      ConfigProvider.layer(ConfigProvider.fromUnknown({ TURNSTILE_SITE_KEY: "test" })),
    ]),
    Effect.runPromise,
  );
  expect(calls).toBe(1);
  expect(db.query("SELECT state,counted FROM evals WHERE id > 3 ORDER BY id").values()).toEqual([
    ["done", 1], ["failed", 0], ["failed", 1],
  ]);
});
