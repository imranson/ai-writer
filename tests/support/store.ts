import { PGlite } from "@electric-sql/pglite";
import { initialize, type Database } from "../../src/database.ts";
import { Store } from "../../src/store.ts";

export async function testStore(path?: string) {
  const pg = new PGlite(path);
  const db: Database = {
    query: (sql, params) => pg.query(sql, params),
    transaction: (fn) => pg.transaction((tx) => fn(tx)),
    close: () => pg.close(),
  };
  await initialize(db);
  return new Store(db);
}
