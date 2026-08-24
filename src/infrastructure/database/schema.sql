-- MiaoMiao Agent Platform Schema (v2)
-- SQLite-compatible; PostgreSQL migration path preserved via standard SQL

PRAGMA foreign_keys = ON;

-- ============================================================
-- Channels & Accounts
-- ============================================================

CREATE TABLE IF NOT EXISTS channels (
  id            TEXT PRIMARY KEY,           -- wechat, web, qq
  display_name  TEXT NOT NULL,
  enabled       INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_accounts (
  account_id      TEXT PRIMARY KEY,
  channel         TEXT NOT NULL REFERENCES channels(id),
  display_name    TEXT NOT NULL,
  bot_id          TEXT,
  bot_token_enc   TEXT,                     -- encrypted at rest
  base_url        TEXT,
  owner_user_id   TEXT,
  status          TEXT NOT NULL DEFAULT 'disconnected',  -- connected|disconnected|connecting|error
  connected_at    INTEGER,
  last_sync_at    INTEGER,
  message_count   INTEGER NOT NULL DEFAULT 0,
  metadata_json   TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_channel_accounts_channel ON channel_accounts(channel);
CREATE INDEX IF NOT EXISTS idx_channel_accounts_status ON channel_accounts(status);

-- Per-account iLink poll cursor & login session
CREATE TABLE IF NOT EXISTS channel_account_cursors (
  account_id    TEXT PRIMARY KEY REFERENCES channel_accounts(account_id) ON DELETE CASCADE,
  cursor_value  TEXT NOT NULL DEFAULT '',
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_login_sessions (
  session_id    TEXT PRIMARY KEY,
  account_id    TEXT REFERENCES channel_accounts(account_id) ON DELETE SET NULL,
  channel       TEXT NOT NULL,
  qr_ticket     TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending|scanned|confirmed|expired|failed
  expires_at    INTEGER,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- Allowed users per channel account (WeChat whitelist)
CREATE TABLE IF NOT EXISTS channel_allowed_users (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES channel_accounts(account_id) ON DELETE CASCADE,
  channel_user_id TEXT NOT NULL,
  nickname        TEXT,
  enabled         INTEGER NOT NULL DEFAULT 1,
  created_at      INTEGER NOT NULL,
  last_seen_at    INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_allowed_users_unique
  ON channel_allowed_users(account_id, channel_user_id);

-- ============================================================
-- Users & Identity
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  user_id       TEXT PRIMARY KEY,
  display_name  TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_identities (
  identity_id     TEXT PRIMARY KEY,
  channel         TEXT NOT NULL,
  account_id      TEXT NOT NULL REFERENCES channel_accounts(account_id) ON DELETE CASCADE,
  channel_user_id TEXT NOT NULL,
  user_id         TEXT NOT NULL REFERENCES users(user_id),
  nickname        TEXT,
  created_at      INTEGER NOT NULL,
  last_seen_at    INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_identities_unique
  ON channel_identities(channel, account_id, channel_user_id);

-- ============================================================
-- Agents & Bindings
-- ============================================================

CREATE TABLE IF NOT EXISTS agents (
  agent_id          TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  avatar_url        TEXT,
  description       TEXT,
  system_prompt     TEXT NOT NULL,
  default_model     TEXT NOT NULL DEFAULT 'deepseek/default',
  temperature       REAL NOT NULL DEFAULT 0.7,
  max_tokens        INTEGER NOT NULL DEFAULT 900,
  max_agent_steps   INTEGER NOT NULL DEFAULT 8,
  agent_timeout_ms  INTEGER NOT NULL DEFAULT 60000,
  memory_policy_json TEXT,
  tools_policy_json  TEXT,
  enabled           INTEGER NOT NULL DEFAULT 1,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_channel_bindings (
  binding_id    TEXT PRIMARY KEY,
  agent_id      TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  account_id    TEXT NOT NULL REFERENCES channel_accounts(account_id) ON DELETE CASCADE,
  enabled       INTEGER NOT NULL DEFAULT 1,
  priority      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_binding_unique
  ON agent_channel_bindings(agent_id, account_id);

-- ============================================================
-- Sessions & Messages
-- ============================================================

CREATE TABLE IF NOT EXISTS sessions (
  session_id          TEXT PRIMARY KEY,
  channel             TEXT NOT NULL,
  account_id          TEXT NOT NULL REFERENCES channel_accounts(account_id),
  channel_user_id     TEXT NOT NULL,
  user_id             TEXT REFERENCES users(user_id),
  agent_id            TEXT REFERENCES agents(agent_id),
  status              TEXT NOT NULL DEFAULT 'active',
  last_message_at     INTEGER,
  message_count       INTEGER NOT NULL DEFAULT 0,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_lookup
  ON sessions(channel, account_id, channel_user_id);

CREATE TABLE IF NOT EXISTS messages (
  message_id      TEXT PRIMARY KEY,
  session_id      TEXT REFERENCES sessions(session_id),
  account_id      TEXT NOT NULL,
  channel         TEXT NOT NULL,
  direction       TEXT NOT NULL,            -- inbound|outbound
  message_type    TEXT NOT NULL DEFAULT 'text',
  content_text    TEXT,
  channel_user_id TEXT,
  status          TEXT NOT NULL DEFAULT 'processed',
  metadata_json   TEXT,
  created_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_messages (
  message_id    TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL,
  processed_at  INTEGER NOT NULL
);

-- ============================================================
-- Memory
-- ============================================================

CREATE TABLE IF NOT EXISTS memories (
  memory_id     TEXT PRIMARY KEY,
  scope         TEXT NOT NULL,              -- user|agent|session|system
  owner_id      TEXT NOT NULL,              -- user_id / agent_id / session_id / 'system'
  content       TEXT NOT NULL,
  metadata_json TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memories_scope_owner ON memories(scope, owner_id);

-- ============================================================
-- Model Providers
-- ============================================================

CREATE TABLE IF NOT EXISTS model_providers (
  provider_id   TEXT PRIMARY KEY,           -- deepseek, openai, qwen
  display_name  TEXT NOT NULL,
  base_url      TEXT NOT NULL,
  api_key_enc   TEXT,
  default_model TEXT,
  enabled       INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS model_usage (
  id            TEXT PRIMARY KEY,
  session_id    TEXT,
  agent_id      TEXT,
  provider_id   TEXT,
  model         TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens  INTEGER,
  duration_ms   INTEGER,
  created_at    INTEGER NOT NULL
);

-- ============================================================
-- Tools
-- ============================================================

CREATE TABLE IF NOT EXISTS tools (
  tool_id       TEXT PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  description   TEXT,
  schema_json   TEXT NOT NULL,
  enabled       INTEGER NOT NULL DEFAULT 1,
  timeout_ms    INTEGER NOT NULL DEFAULT 30000,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_tool_permissions (
  agent_id      TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  tool_id       TEXT NOT NULL REFERENCES tools(tool_id) ON DELETE CASCADE,
  enabled       INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (agent_id, tool_id)
);

CREATE TABLE IF NOT EXISTS tool_calls (
  call_id       TEXT PRIMARY KEY,
  agent_run_id  TEXT,
  tool_id       TEXT NOT NULL,
  input_json    TEXT,
  output_json   TEXT,
  status        TEXT NOT NULL,
  error         TEXT,
  duration_ms   INTEGER,
  created_at    INTEGER NOT NULL
);

-- ============================================================
-- Agent Runs & System Events
-- ============================================================

CREATE TABLE IF NOT EXISTS agent_runs (
  run_id        TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL,
  agent_id      TEXT NOT NULL,
  status        TEXT NOT NULL,
  steps         INTEGER NOT NULL DEFAULT 0,
  error         TEXT,
  started_at    INTEGER NOT NULL,
  finished_at   INTEGER
);

CREATE TABLE IF NOT EXISTS system_events (
  event_id      TEXT PRIMARY KEY,
  level         TEXT NOT NULL,
  service       TEXT NOT NULL,
  event         TEXT NOT NULL,
  request_id    TEXT,
  session_id    TEXT,
  account_id    TEXT,
  metadata_json TEXT,
  created_at    INTEGER NOT NULL
);

-- ============================================================
-- Seed defaults
-- ============================================================

INSERT OR IGNORE INTO channels (id, display_name, enabled, created_at, updated_at)
VALUES ('wechat', '微信', 1, strftime('%s','now')*1000, strftime('%s','now')*1000);

INSERT OR IGNORE INTO channels (id, display_name, enabled, created_at, updated_at)
VALUES ('web', 'Web Console', 1, strftime('%s','now')*1000, strftime('%s','now')*1000);
