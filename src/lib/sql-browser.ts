import { PGlite } from "@electric-sql/pglite";
import { SCHEMA_SQL } from "./schema";

const cache = globalThis as unknown as {
  dbBrowser?: Promise<PGlite>;
};

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  cache.dbBrowser ??= startBrowser().catch((error: unknown) => {
    cache.dbBrowser = undefined;
    throw error;
  });
  return (await (await cache.dbBrowser).query<T>(text, params)).rows;
}

async function startBrowser(): Promise<PGlite> {
  const db = new PGlite("idb://svodka");
  await db.exec(SCHEMA_SQL);
  return db;
}
