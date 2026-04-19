CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS upstream_tokens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_ciphertext TEXT NOT NULL,
  token_preview TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 100,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_used_at INTEGER,
  last_error_at INTEGER,
  last_error_text TEXT,
  total_requests INTEGER NOT NULL DEFAULT 0,
  total_failures INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_upstream_tokens_priority
ON upstream_tokens (enabled, priority, created_at);

ALTER TABLE api_keys ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE api_keys ADD COLUMN daily_request_limit INTEGER;
ALTER TABLE api_keys ADD COLUMN total_request_limit INTEGER;
