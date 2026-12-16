import { Database, type SQLQueryBindings } from "bun:sqlite";
import { D1Client } from "@effect/sql-d1";

// Exercise the real claim and expiry SQL against local SQLite without waiting for the timeouts.
export const database = (db: Database) => D1Client.layer({
  db: {
    prepare: (sql: string) => ({
      bind: (...params: SQLQueryBindings[]) => ({
        all: async () => ({ results: db.query(sql).all(...params) }),
      }),
    }),
  } as D1Client.D1ClientConfig["db"],
});

export const migrate = async (db: Database, name: string) =>
  db.exec(await Bun.file(new URL(`../migrations/${name}.sql`, import.meta.url)).text());
