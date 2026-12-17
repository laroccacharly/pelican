import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { ConfigProvider, Effect } from "effect";
import type { Sorting } from "#shared/schema";
import { gallery } from "../worker/evals";
import { database, migrate } from "./database";

// name, created, cost, elapsed, thinking, output. Rows without metrics failed before OpenRouter answered.
const rows = [
  ["a", 1, 0.5, 900, 10, 300],
  ["b", 2, 0.01, 100, 500, 100],
  ["c", 3, null, 50, null, null],
  ["d", 4, 0.2, 400, 200, 200],
  ["e", 5, 0.2, 400, 200, 200],
] as const;

const seeded = async () => {
  const db = new Database(":memory:");
  for (const name of ["0001_evals", "0002_counted", "0003_generation_state", "0004_stable_ids"]) await migrate(db, name);
  for (const [name, created, cost, elapsed, thinking, output] of rows)
    db.run(
      `INSERT INTO evals (created,model,name,config,cost,elapsed,thinking,output,state) VALUES (?,?,?,'{}',?,?,?,?,'done')`,
      [created, name, name, cost, elapsed, thinking, output],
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
});
