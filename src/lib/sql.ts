import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";

const cache = globalThis as unknown as {
  dbPool?: pg.Pool;
  dbLocal?: Promise<PGlite>;
};

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await cache.dbPool.query(text, params)).rows as T[];
  }
  const building =
    process.env.npm_lifecycle_event === "build" ||
    process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("База данных приложения не подключена");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, params)).rows;
}

/** The server database writes by itself; the phone build replaces this file. */
export async function flush() {}

async function startLocal(): Promise<PGlite> {
  const dataDir =
    process.env.NEWS_DATA_DIR ||
    (process.env.NODE_ENV === "production" && process.env.NEWS_DESKTOP === "1"
      ? path.join(process.cwd(), "data")
      : ".pglite");
  // PGlite creates only the last folder of the path.
  await mkdir(/*turbopackIgnore: true*/ path.dirname(path.resolve(/*turbopackIgnore: true*/ dataDir)), { recursive: true });
  const db = new PGlite(
    process.env.NODE_ENV === "production" && process.env.NEWS_DESKTOP !== "1"
      ? undefined
      : dataDir,
  );
  try {
    await db.exec(
      "create table if not exists schema_migrations (name text primary key)",
    );
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map(
        (row) => row.name,
      ),
    );
    const files = (await readdir("migrations").catch(() => []))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const file of files.filter((name) => !done.has(name))) {
      await db.transaction(async (tx) => {
        await tx.exec(await readFile(`migrations/${file}`, "utf8"));
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
