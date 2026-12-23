import { DEFAULT_SOURCES } from "./sources";
import { freshDataKey, isSealed, openSecret, sealSecret } from "./secret";
import { sql } from "@/lib/sql";
import type {
  AiButtonAction,
  ArticleRecord,
  ChatMessage,
  ChatThread,
  ProviderId,
  PublicSettings,
  SourceDef,
} from "./types";

let ready: Promise<void> | null = null;

async function ensureReady() {
  ready ??= seed().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  await ready;
}

async function seed() {
  const sources = await sql<{ n: string }>("select count(*)::text as n from sources");
  if (Number(sources[0]?.n || 0) === 0) {
    for (const source of DEFAULT_SOURCES) {
      await sql("insert into sources (id, json) values ($1, $2) on conflict (id) do nothing", [
        source.id,
        JSON.stringify(source),
      ]);
    }
  }
  const defaults: Record<string, string> = {
    provider: "openai",
    baseUrl: "",
    model: "gpt-4.1-mini",
    apiKey: "",
    aiButton: "important",
    refreshMinutes: "20",
    attentionEnabled: "1",
  };
  for (const [key, value] of Object.entries(defaults)) {
    await sql("insert into settings (key, value) values ($1, $2) on conflict (key) do nothing", [
      key,
      value,
    ]);
  }
  const threads = await sql<{ n: string }>("select count(*)::text as n from threads");
  if (Number(threads[0]?.n || 0) === 0) {
    await sql(
      "insert into threads (id, parent_id, title, mode, created_at) values ($1, $2, $3, $4, $5)",
      ["main", null, "Основной чат", "chat", new Date().toISOString()],
    );
  }
}

async function dataKey(): Promise<string> {
  const rows = await sql<{ value: string }>("select value from settings where key = $1", ["dataKey"]);
  if (rows[0]?.value) return rows[0].value;
  const created = freshDataKey();
  await sql("insert into settings (key, value) values ($1, $2) on conflict (key) do nothing", [
    "dataKey",
    created,
  ]);
  const stored = await sql<{ value: string }>("select value from settings where key = $1", ["dataKey"]);
  return stored[0]?.value || created;
}

export async function getSetting(key: string): Promise<string> {
  await ensureReady();
  const rows = await sql<{ value: string }>("select value from settings where key = $1", [key]);
  const value = rows[0]?.value ?? "";
  if (key !== "apiKey" || !value) return value;
  const plain = await openSecret(value, await dataKey());
  if (!isSealed(value) && plain) await setSetting("apiKey", plain);
  return plain;
}

export async function setSetting(key: string, value: string) {
  await ensureReady();
  const stored = key === "apiKey" && value ? await sealSecret(value, await dataKey()) : value;
  await sql(
    "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
    [key, stored],
  );
}

export async function listSources(): Promise<SourceDef[]> {
  await ensureReady();
  const rows = await sql<{ json: string }>("select json from sources");
  return rows.map((row) => JSON.parse(row.json) as SourceDef);
}

export async function saveSource(source: SourceDef) {
  await ensureReady();
  await sql(
    "insert into sources (id, json) values ($1, $2) on conflict (id) do update set json = excluded.json",
    [source.id, JSON.stringify(source)],
  );
}

export async function deleteSource(id: string) {
  await ensureReady();
  await sql("delete from sources where id = $1", [id]);
}

export async function upsertArticle(article: ArticleRecord) {
  await ensureReady();
  await sql(
    `insert into articles (id, source_id, url, published_at, cluster_id, viewed, json)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (id) do update set
       source_id = excluded.source_id,
       url = excluded.url,
       published_at = excluded.published_at,
       cluster_id = excluded.cluster_id,
       viewed = excluded.viewed,
       json = excluded.json`,
    [
      article.id,
      article.sourceId,
      article.url,
      article.publishedAt,
      article.clusterId,
      article.viewed ? 1 : 0,
      JSON.stringify(article),
    ],
  );
}

export async function getArticle(id: string): Promise<ArticleRecord | null> {
  await ensureReady();
  const rows = await sql<{ json: string }>("select json from articles where id = $1", [id]);
  return rows[0] ? (JSON.parse(rows[0].json) as ArticleRecord) : null;
}

export async function listArticles(): Promise<ArticleRecord[]> {
  await ensureReady();
  const rows = await sql<{ json: string }>("select json from articles order by published_at desc");
  return rows.map((row) => JSON.parse(row.json) as ArticleRecord);
}

export async function markViewed(ids: string[]) {
  for (const id of ids) {
    const article = await getArticle(id);
    if (!article) continue;
    article.viewed = true;
    await upsertArticle(article);
  }
}

export async function publicSettings(): Promise<PublicSettings> {
  const key = (await getSetting("apiKey")) || envValue("NEWS_AI_API_KEY");
  return {
    provider: ((await getSetting("provider")) || "openai") as ProviderId,
    baseUrl: (await getSetting("baseUrl")) || envValue("NEWS_AI_BASE_URL"),
    model: (await getSetting("model")) || "gpt-4.1-mini",
    hasKey: key.length > 0,
    keyHint: key ? `••••${key.slice(-4)}` : "",
    aiButton: ((await getSetting("aiButton")) || "important") as AiButtonAction,
    refreshMinutes: Number((await getSetting("refreshMinutes")) || "20"),
    attentionEnabled: (await getSetting("attentionEnabled")) !== "0",
    sources: await listSources(),
  };
}

export async function secretKey(): Promise<string> {
  return (await getSetting("apiKey")) || envValue("NEWS_AI_API_KEY");
}

function envValue(name: string): string {
  if (typeof process === "undefined") return "";
  return process.env[name] || "";
}

export async function listThreads(): Promise<ChatThread[]> {
  await ensureReady();
  return sql<ChatThread>(
    "select id, parent_id as \"parentId\", title, mode, created_at as \"createdAt\" from threads order by created_at asc",
  );
}

export async function createThread(thread: ChatThread) {
  await ensureReady();
  await sql(
    "insert into threads (id, parent_id, title, mode, created_at) values ($1, $2, $3, $4, $5)",
    [thread.id, thread.parentId, thread.title, thread.mode, thread.createdAt],
  );
}

export async function listMessages(threadId: string): Promise<ChatMessage[]> {
  await ensureReady();
  return sql<ChatMessage>(
    "select id, role, content, created_at as \"createdAt\" from messages where thread_id = $1 order by created_at asc",
    [threadId],
  );
}

export async function addMessage(threadId: string, message: ChatMessage) {
  await ensureReady();
  await sql(
    "insert into messages (id, thread_id, role, content, created_at) values ($1, $2, $3, $4, $5)",
    [message.id, threadId, message.role, message.content, message.createdAt],
  );
}
