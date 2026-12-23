CREATE TABLE IF NOT EXISTS bookmarks (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watches (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  card_id TEXT,
  tokens TEXT NOT NULL,
  created_at TEXT NOT NULL
);
