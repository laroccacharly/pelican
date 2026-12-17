import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { ConfigProvider, Effect } from "effect";
import type { Sorting } from "#shared/schema";
import { gallery } from "../worker/evals";
import { database, migrate } from "./database";

// name, created, cost, elapsed, thinking, output, released. Rows without metrics failed before OpenRouter answered,
// and rows without a release date are of models OpenRouter no longer lists.
const rows = [
  ["a", 1, 0.5, 900, 10, 300, 30],
  ["b", 2, 0.01, 100, 500, 100, null],
  ["c", 3, null, 50, null, null, 10],
  ["d", 4, 0.2, 400, 200, 200, 20],
  ["e", 5, 0.2, 400, 200, 200, 20],
] as const;

const seeded = async () => {
  const db = new Database(":memory:");
  for (const name of ["0001_evals", "0002_counted", "0003_generation_state", "0004_stable_ids", "0005_released"]) await migrate(db, name);
  for (const [name, created, cost, elapsed, thinking, output, released] of rows)
    db.run(
      `INSERT INTO evals (created,model,name,config,cost,elapsed,thinking,output,released,state) VALUES (?,?,?,'{}',?,?,?,?,?,'done')`,
      [created, name, name, cost, elapsed, thinking, output, released],
    );
  return db;
};

const names = (db: Database, sorting: Sorting) =>
  gallery(1, sorting).pipe(
    Effect.map(({ rows }) => rows.map((row) => row.name).join("")),
    Effect.provide([database(db), ConfigProvider.layer(ConfigProvider.fromUnknown({ TURNSTILE_SITE_KEY: "test" }))]),
    Effect.runPromise,
  );

test("the gallery sorts by each metric, both ways, with missing metrics last", async () => {
  using db = await seeded();
  expect(await names(db, { sort: "created", order: "desc" })).toBe("edcba");
  expect(await names(db, { sort: "created", order: "asc" })).toBe("abcde");
  expect(await names(db, { sort: "cost", order: "asc" })).toBe("bdeac");
  expect(await names(db, { sort: "cost", order: "desc" })).toBe("aedbc");
  expect(await names(db, { sort: "elapsed", order: "asc" })).toBe("cbdea");
  expect(await names(db, { sort: "elapsed", order: "desc" })).toBe("aedbc");
  expect(await names(db, { sort: "thinking", order: "desc" })).toBe("bedac");
  expect(await names(db, { sort: "output", order: "asc" })).toBe("bdeac");
  expect(await names(db, { sort: "released", order: "desc" })).toBe("aedcb");
  expect(await names(db, { sort: "released", order: "asc" })).toBe("cdeab");
});

test("the migration dates existing rows from OpenRouter's listing, and leaves unknown models empty", async () => {
  using db = new Database(":memory:");
  for (const name of ["0001_evals", "0002_counted", "0003_generation_state", "0004_stable_ids"]) await migrate(db, name);
  db.exec(`INSERT INTO evals (created,model,name,config) VALUES (0,'openai/gpt-4o','GPT-4o','{}'), (0,'gone/model','Gone','{}')`);
  await migrate(db, "0005_released");
  expect(db.query("SELECT model, released FROM evals ORDER BY id").values()).toEqual([
    ["openai/gpt-4o", 1715558400000],
    ["gone/model", null],
  ]);
});
