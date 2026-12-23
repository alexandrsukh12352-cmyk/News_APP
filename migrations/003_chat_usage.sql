ALTER TABLE threads ADD COLUMN IF NOT EXISTS updated_at TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS prompt_tokens INTEGER;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS completion_tokens INTEGER;
UPDATE threads SET updated_at = created_at WHERE updated_at IS NULL;
