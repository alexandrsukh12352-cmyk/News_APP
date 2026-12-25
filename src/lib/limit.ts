import { sql } from "@/lib/sql";
import { hashId } from "./text";

let tableReady: Promise<void> | null = null;

async function ensureTable() {
  tableReady ??= sql(
    `create table if not exists rate_hits (
      id text primary key,
      name text not null,
      hit_at bigint not null
    )`,
  ).then(() => undefined);
  await tableReady;
}

export async function takeLimit(name: string, max: number, windowMs: number): Promise<boolean> {
  await ensureTable();
  const now = Date.now();
  const cutoff = now - windowMs;
  await sql("delete from rate_hits where name = $1 and hit_at < $2", [name, cutoff]);
  const rows = await sql<{ n: string }>(
    "select count(*)::text as n from rate_hits where name = $1 and hit_at >= $2",
    [name, cutoff],
  );
  if (Number(rows[0]?.n || 0) >= max) return false;
  await sql("insert into rate_hits (id, name, hit_at) values ($1, $2, $3)", [
    hashId(`${name}-${now}-${Math.random()}`),
    name,
    now,
  ]);
  return true;
}

export function limitResponse(message: string): Response {
  return Response.json({ error: message }, { status: 429 });
}
