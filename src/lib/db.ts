import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_SOURCES } from "./sources";
import type {
  AiButtonAction,
  ArticleRecord,
  ChatMessage,
  ChatThread,
  ProviderId,
  PublicSettings,
  SourceDef,
} from "./types";

const globalStore = globalThis as typeof globalThis & {
  __newsDb?: DatabaseSync;
};

function dataDir() {
  return process.env.NEWS_DATA_DIR || path.join(process.cwd(), "data");
}

export function getDb(): DatabaseSync {
  if (globalStore.__newsDb) return globalStore.__newsDb;
  mkdirSync(dataDir(), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir(), "news.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS articles (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      url TEXT NOT NULL,
      published_at TEXT NOT NULL,
      cluster_id TEXT NOT NULL,
      viewed INTEGER NOT NULL DEFAULT 0,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS threads (
      id TEXT PRIMARY KEY,
      parent_id TEXT,
      title TEXT NOT NULL,
      mode TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at);
    CREATE INDEX IF NOT EXISTS idx_articles_cluster ON articles(cluster_id);
    CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id);
  `);
  seed(db);
  globalStore.__newsDb = db;
  return db;
}

function seed(db: DatabaseSync) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM sources").get() as {
    n: number;
  };
  if (count.n === 0) {
    const insert = db.prepare("INSERT INTO sources (id, json) VALUES (?, ?)");
    for (const source of DEFAULT_SOURCES) {
      insert.run(source.id, JSON.stringify(source));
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
  const insert = db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
  );
  for (const [key, value] of Object.entries(defaults)) insert.run(key, value);

  const threads = db.prepare("SELECT COUNT(*) AS n FROM threads").get() as {
    n: number;
  };
  if (threads.n === 0) {
    db.prepare(
      "INSERT INTO threads (id, parent_id, title, mode, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run("main", null, "Основной чат", "chat", new Date().toISOString());
  }
}

export function getSetting(key: string): string {
  const row = getDb()
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row?.value ?? "";
}

export function setSetting(key: string, value: string) {
  getDb()
    .prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, value);
}

export function listSources(): SourceDef[] {
  const rows = getDb().prepare("SELECT json FROM sources").all() as {
    json: string;
  }[];
  return rows.map((row) => JSON.parse(row.json) as SourceDef);
}

export function saveSource(source: SourceDef) {
  getDb()
    .prepare(
      "INSERT INTO sources (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json",
    )
    .run(source.id, JSON.stringify(source));
}

export function deleteSource(id: string) {
  getDb().prepare("DELETE FROM sources WHERE id = ?").run(id);
}

export function upsertArticle(article: ArticleRecord) {
  getDb()
    .prepare(
      `INSERT INTO articles (id, source_id, url, published_at, cluster_id, viewed, json)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         source_id = excluded.source_id,
         url = excluded.url,
         published_at = excluded.published_at,
         cluster_id = excluded.cluster_id,
         viewed = excluded.viewed,
         json = excluded.json`,
    )
    .run(
      article.id,
      article.sourceId,
      article.url,
      article.publishedAt,
      article.clusterId,
      article.viewed ? 1 : 0,
      JSON.stringify(article),
    );
}

export function getArticle(id: string): ArticleRecord | null {
  const row = getDb()
    .prepare("SELECT json FROM articles WHERE id = ?")
    .get(id) as { json: string } | undefined;
  return row ? (JSON.parse(row.json) as ArticleRecord) : null;
}

export function listArticles(): ArticleRecord[] {
  const rows = getDb()
    .prepare("SELECT json FROM articles ORDER BY published_at DESC")
    .all() as { json: string }[];
  return rows.map((row) => JSON.parse(row.json) as ArticleRecord);
}

export function markViewed(ids: string[]) {
  const db = getDb();
  const update = db.prepare(
    "UPDATE articles SET viewed = 1, json = ? WHERE id = ?",
  );
  for (const id of ids) {
    const article = getArticle(id);
    if (!article) continue;
    article.viewed = true;
    update.run(JSON.stringify(article), id);
  }
}

export function publicSettings(): PublicSettings {
  const key = getSetting("apiKey") || process.env.NEWS_AI_API_KEY || "";
  return {
    provider: (getSetting("provider") || "openai") as ProviderId,
    baseUrl: getSetting("baseUrl") || process.env.NEWS_AI_BASE_URL || "",
    model: getSetting("model") || "gpt-4.1-mini",
    hasKey: key.length > 0,
    keyHint: key ? `••••${key.slice(-4)}` : "",
    aiButton: (getSetting("aiButton") || "important") as AiButtonAction,
    refreshMinutes: Number(getSetting("refreshMinutes") || "20"),
    attentionEnabled: getSetting("attentionEnabled") !== "0",
    sources: listSources(),
  };
}

export function secretKey(): string {
  return getSetting("apiKey") || process.env.NEWS_AI_API_KEY || "";
}

export function listThreads(): ChatThread[] {
  return getDb()
    .prepare(
      "SELECT id, parent_id AS parentId, title, mode, created_at AS createdAt FROM threads ORDER BY created_at ASC",
    )
    .all() as unknown as ChatThread[];
}

export function createThread(thread: ChatThread) {
  getDb()
    .prepare(
      "INSERT INTO threads (id, parent_id, title, mode, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      thread.id,
      thread.parentId,
      thread.title,
      thread.mode,
      thread.createdAt,
    );
}

export function listMessages(threadId: string): ChatMessage[] {
  return getDb()
    .prepare(
      "SELECT id, role, content, created_at AS createdAt FROM messages WHERE thread_id = ? ORDER BY created_at ASC",
    )
    .all(threadId) as unknown as ChatMessage[];
}

export function addMessage(threadId: string, message: ChatMessage) {
  getDb()
    .prepare(
      "INSERT INTO messages (id, thread_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(message.id, threadId, message.role, message.content, message.createdAt);
}
