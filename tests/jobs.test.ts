import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { ConfigProvider, Effect, Layer } from "effect";
import { database, migrate } from "./database";
import { gallery, run } from "../worker/evals";
import { OpenRouter } from "../worker/provider";
import { fake } from "./fake";
import { defaultSorting } from "#shared/constants";

test("migration, duplicate delivery and abandoned jobs preserve the daily count", async () => {
  using db = new Database(":memory:");
  await migrate(db, "0001_evals");
  await migrate(db, "0002_counted");
  db.exec(`INSERT INTO evals (created,model,name,config,elapsed,svg,error,counted) VALUES
    (0,'old','old','{}',123,'<svg/>',NULL,1),
    (0,'old','old','{}',456,NULL,'Provider offline.',0),
    (0,'old','old','{}',NULL,NULL,NULL,1)`);
  await migrate(db, "0003_generation_state");
  const previous = db.query("SELECT * FROM evals").all();
  await migrate(db, "0004_stable_ids");
  expect(db.query("SELECT * FROM evals").all()).toEqual(previous);
  await migrate(db, "0005_released");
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
    yield* gallery(1, defaultSorting);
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
