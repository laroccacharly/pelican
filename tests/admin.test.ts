import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { adminRoutes } from "../worker/admin";
import { database, migrate } from "./database";

const api = (db: Database, key?: string) => {
  let refreshes = 0;
  const refresh = Effect.sync(() => { refreshes++; });
  const config = ConfigProvider.fromUnknown({ PELICAN_ADMIN_API_KEY: key });
  const app = HttpRouter.toWebHandler(adminRoutes(refresh).pipe(
    Layer.provideMerge(database(db)),
    Layer.provideMerge(ConfigProvider.layer(config)),
  ), { disableLogger: true });
  return {
    request: (method: string, path: string, authorization = "Bearer test-secret") =>
      app.handler(new Request(`https://pelican.local/api/admin/${path}`, { method, headers: { authorization } })),
    refreshes: () => refreshes,
    [Symbol.asyncDispose]: app.dispose,
  };
};

test("admin access fails closed before touching the database", async () => {
  using db = new Database(":memory:");
  await using disabled = api(db);
  expect((await disabled.request("GET", "evals")).status).toBe(401);
  await using admin = api(db, "test-secret");
  expect((await admin.request("GET", "evals", "")).status).toBe(401);
  expect((await admin.request("DELETE", "evals/1", "Bearer test-secreT")).status).toBe(401);
  expect((await admin.request("POST", "quota/reset", "Basic test-secret")).status).toBe(401);
  expect((await admin.request("POST", "evals/1/refund", "")).status).toBe(401);
});

test("admin changes only finished evals, preserves history and never recycles deleted IDs", async () => {
  using db = new Database(":memory:");
  for (const name of ["0001_evals", "0002_counted", "0003_generation_state", "0004_stable_ids"]) await migrate(db, name);
  const insert = db.prepare("INSERT INTO evals(created,model,name,config,state) VALUES (?, 'bird','bird','{}',?)");
  insert.run(0, "done");
  for (const state of ["queued", "running", "done", "failed", "done"]) insert.run(Date.now(), state);
  await using admin = api(db, "test-secret");
  const { request } = admin;
  const page = await (await request("GET", "evals?page=1")).json();
  expect(page).toMatchObject({ page: 1, pages: 1, total: 6, quota: { remaining: 0, used: 5 } });
  expect(page.rows.slice(-2)).toMatchObject([
    { id: 2, counted: true, usesCurrentQuota: true }, { id: 1, counted: true, usesCurrentQuota: false },
  ]);
  expect((await request("GET", "evals?page=0")).status).toBe(400);
  expect((await request("DELETE", "evals/1e0")).status).toBe(400);
  expect((await request("DELETE", "evals/2")).status).toBe(409);
  expect((await request("POST", "evals/3/refund")).status).toBe(409);
  expect(await (await request("POST", "evals/5/refund")).json()).toEqual({ id: 5, refunded: true, remaining: 1 });
  expect(await (await request("POST", "evals/5/refund")).json()).toEqual({ id: 5, refunded: false, remaining: 1 });
  expect(await (await request("DELETE", "evals/6")).json()).toEqual({ id: 6, deleted: true, remaining: 2 });
  expect(await (await request("POST", "quota/reset")).json()).toEqual({ refunded: 1, remaining: 3 });
  expect(await (await request("POST", "quota/reset")).json()).toEqual({ refunded: 0, remaining: 3 });
  expect(db.query("SELECT id,counted FROM evals ORDER BY id").values()).toEqual([[1,1],[2,1],[3,1],[4,0],[5,0]]);
  expect(insert.run(Date.now(), "done").lastInsertRowid).toBe(7);
  expect((await request("DELETE", "evals/6")).status).toBe(404);
  expect(admin.refreshes()).toBe(3);
});
