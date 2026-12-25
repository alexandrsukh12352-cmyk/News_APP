import { buildMuteModel, tiredWords } from "./mute";
import { DEFAULT_SOURCES } from "./sources";
import { hiddenStories } from "./taste";
import { isSealed, openSecret, sealSecret } from "./secret";
import { sql } from "@/lib/sql";
import type {
  AiButtonAction,
  ArticleRecord,
  BookmarkRecord,
  ChatMessage,
  ChatThread,
  ProviderId,
  PublicSettings,
  SourceDef,
  TokenUsage,
  WatchKind,
  WatchRecord,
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
  } else {
    const rows = await sql<{ id: string; json: string }>("select id, json from sources");
    const existing = new Map(rows.map((row) => [row.id, JSON.parse(row.json) as SourceDef]));
    for (const source of DEFAULT_SOURCES) {
      const current = existing.get(source.id);
      if (!current) {
        await sql("insert into sources (id, json) values ($1, $2) on conflict (id) do nothing", [
          source.id,
          JSON.stringify(source),
        ]);
        continue;
      }
      if (!current.builtin) continue;
      await sql("update sources set json = $2 where id = $1", [
        source.id,
        JSON.stringify({ ...source, enabled: current.enabled }),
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
    learnHidden: "1",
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
      "insert into threads (id, parent_id, title, mode, created_at, updated_at) values ($1, $2, $3, $4, $5, $6)",
      ["main", null, "Основной чат", "chat", new Date().toISOString(), new Date().toISOString()],
    );
  }
  await dataKey();
}

async function deriveDataKey(material: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`svodka-data-key:${material}`),
  );
  let text = "";
  for (const byte of new Uint8Array(digest)) text += String.fromCharCode(byte);
  return btoa(text);
}

async function externalDataKey(): Promise<string> {
  const databaseUrl = typeof process !== "undefined" ? process.env.DATABASE_URL?.trim() || "" : "";
  if (databaseUrl) return deriveDataKey(databaseUrl);
  if (typeof window !== "undefined") {
    const { readOrCreateFileKey } = await import("@/lib/data-key-browser");
    return readOrCreateFileKey();
  }
  const { readOrCreateFileKey } = await import("@/lib/data-key-node");
  return readOrCreateFileKey();
}

async function dataKey(): Promise<string> {
  const key = await externalDataKey();
  const legacy = await sql<{ value: string }>("select value from settings where key = $1", ["dataKey"]);
  const legacyKey = legacy[0]?.value || "";
  if (!legacyKey) return key;

  const stored = await sql<{ value: string }>("select value from settings where key = $1", ["apiKey"]);
  const current = stored[0]?.value || "";
  if (current) {
    try {
      const plain = await openSecret(current, legacyKey);
      if (!plain) return legacyKey;
      const sealed = await sealSecret(plain, key);
      await sql("update settings set value = $1 where key = $2", [sealed, "apiKey"]);
    } catch {
      return legacyKey;
    }
  }
  await sql("delete from settings where key = $1", ["dataKey"]);
  return key;
}

export async function getSetting(key: string): Promise<string> {
  await ensureReady();
  const rows = await sql<{ value: string }>("select value from settings where key = $1", [key]);
  const value = rows[0]?.value ?? "";
  if (key !== "apiKey" || !value) return value;
  try {
    const plain = await openSecret(value, await dataKey());
    if (!isSealed(value) && plain) await setSetting("apiKey", plain);
    return plain;
  } catch {
    return "";
  }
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

/** Every request reads the whole table, so old stories go. Bookmarked ones stay. */
export async function pruneArticles(days: number) {
  await ensureReady();
  await sql(
    `delete from articles where published_at < $1
       and id not in (select card_id from bookmarks) and cluster_id not in (select card_id from bookmarks)`,
    [new Date(Date.now() - days * 86_400_000).toISOString()],
  );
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
  const stories = await hiddenStories();
  const provider = ((await getSetting("provider")) || "deepseek") as ProviderId;
  const storedModel = (await getSetting("model")) || "deepseek-flash";
  const model =
    provider === "deepseek" &&
    (storedModel === "deepseek-chat" || storedModel === "deepseek-reasoner" || storedModel.startsWith("gpt-"))
      ? "deepseek-flash"
      : storedModel;
  return {
    provider,
    baseUrl: "",
    model,
    hasKey: key.length > 0,
    keyHint: key ? `••••${key.slice(-4)}` : "",
    aiButton: ((await getSetting("aiButton")) || "important") as AiButtonAction,
    refreshMinutes: Number((await getSetting("refreshMinutes")) || "20"),
    attentionEnabled: (await getSetting("attentionEnabled")) !== "0",
    learnHidden: (await getSetting("learnHidden")) !== "0",
    hidden: stories.slice(-30).reverse().map(({ id, title }) => ({ id, title })),
    tiredWords: tiredWords(buildMuteModel(stories)),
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
    `select id, parent_id as "parentId", title, mode, created_at as "createdAt",
            coalesce(updated_at, created_at) as "updatedAt"
     from threads order by coalesce(updated_at, created_at) desc`,
  );
}

export async function createThread(thread: ChatThread) {
  await ensureReady();
  await sql(
    "insert into threads (id, parent_id, title, mode, created_at, updated_at) values ($1, $2, $3, $4, $5, $6)",
    [thread.id, thread.parentId, thread.title, thread.mode, thread.createdAt, thread.updatedAt || thread.createdAt],
  );
}

export async function touchThread(id: string, title?: string) {
  await ensureReady();
  const now = new Date().toISOString();
  if (title) {
    await sql("update threads set updated_at = $2, title = $3 where id = $1", [id, now, title.slice(0, 72)]);
    return;
  }
  await sql("update threads set updated_at = $2 where id = $1", [id, now]);
}

export async function deleteThread(id: string) {
  await ensureReady();
  await sql("delete from messages where thread_id = $1", [id]);
  await sql("delete from threads where id = $1", [id]);
}

export async function listMessages(threadId: string): Promise<ChatMessage[]> {
  await ensureReady();
  return sql<ChatMessage>(
    `select id, role, content, created_at as "createdAt",
            prompt_tokens as "promptTokens", completion_tokens as "completionTokens"
     from messages where thread_id = $1 order by created_at asc`,
    [threadId],
  );
}

export async function addMessage(threadId: string, message: ChatMessage) {
  await ensureReady();
  await sql(
    `insert into messages (id, thread_id, role, content, created_at, prompt_tokens, completion_tokens)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      message.id,
      threadId,
      message.role,
      message.content,
      message.createdAt,
      message.promptTokens ?? null,
      message.completionTokens ?? null,
    ],
  );
  await touchThread(threadId);
}

export async function listBookmarks(): Promise<BookmarkRecord[]> {
  await ensureReady();
  return sql<BookmarkRecord>(
    `select id, card_id as "cardId", title, created_at as "createdAt"
     from bookmarks order by created_at desc`,
  );
}

export async function saveBookmark(bookmark: BookmarkRecord) {
  await ensureReady();
  await sql(
    `insert into bookmarks (id, card_id, title, created_at) values ($1, $2, $3, $4)
     on conflict (id) do update set title = excluded.title`,
    [bookmark.id, bookmark.cardId, bookmark.title, bookmark.createdAt],
  );
}

export async function deleteBookmark(cardId: string) {
  await ensureReady();
  await sql("delete from bookmarks where card_id = $1 or id = $1", [cardId]);
}

export async function listWatches(): Promise<WatchRecord[]> {
  await ensureReady();
  const rows = await sql<{
    id: string;
    kind: WatchKind;
    title: string;
    cardId: string | null;
    tokens: string;
    createdAt: string;
  }>(
    `select id, kind, title, card_id as "cardId", tokens, created_at as "createdAt"
     from watches order by created_at desc`,
  );
  return rows.map((row) => ({ ...row, tokens: JSON.parse(row.tokens) as string[] }));
}

export async function saveWatch(watch: WatchRecord) {
  await ensureReady();
  await sql(
    `insert into watches (id, kind, title, card_id, tokens, created_at)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (id) do update set title = excluded.title, tokens = excluded.tokens`,
    [watch.id, watch.kind, watch.title, watch.cardId, JSON.stringify(watch.tokens), watch.createdAt],
  );
}

export async function deleteWatch(id: string) {
  await ensureReady();
  await sql("delete from watches where id = $1", [id]);
}

export async function threadUsage(threadId: string): Promise<TokenUsage> {
  const messages = await listMessages(threadId);
  return messages.reduce(
    (sum, message) => {
      const prompt = message.promptTokens || 0;
      const completion = message.completionTokens || 0;
      return {
        prompt: sum.prompt + prompt,
        completion: sum.completion + completion,
        total: sum.total + prompt + completion,
      };
    },
    { prompt: 0, completion: 0, total: 0 },
  );
}
