CREATE TABLE IF NOT EXISTS rate_hits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hit_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_hits_name ON rate_hits(name, hit_at);
