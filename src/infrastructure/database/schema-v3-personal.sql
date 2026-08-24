-- MiaoMiao v3 extensions: PersonalWeChat + conversation bindings + agent versions

CREATE TABLE IF NOT EXISTS conversation_agent_bindings (
  binding_id        TEXT PRIMARY KEY,
  account_id        TEXT NOT NULL,
  conversation_id   TEXT NOT NULL,
  conversation_name TEXT,
  agent_id          TEXT NOT NULL,
  enabled           INTEGER NOT NULL DEFAULT 1,
  priority          INTEGER NOT NULL DEFAULT 0,
  rules_json        TEXT,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_conv_agent_binding_unique
  ON conversation_agent_bindings(account_id, conversation_id);

CREATE TABLE IF NOT EXISTS agent_versions (
  version_id    TEXT PRIMARY KEY,
  agent_id      TEXT NOT NULL,
  version       INTEGER NOT NULL,
  config_json   TEXT NOT NULL,
  is_current    INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_versions_agent
  ON agent_versions(agent_id, version);

CREATE TABLE IF NOT EXISTS desktop_instances (
  instance_id       TEXT PRIMARY KEY,
  profile_id        TEXT NOT NULL,
  profile_path      TEXT,
  mode              TEXT NOT NULL DEFAULT 'mock',
  status            TEXT NOT NULL DEFAULT 'stopped',
  wechat_status     TEXT,
  vnc_port          INTEGER,
  viewer_token      TEXT,
  display_name      TEXT,
  metadata_json     TEXT,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wechat_personal_accounts (
  id                  TEXT PRIMARY KEY,
  profile_id          TEXT NOT NULL,
  display_name        TEXT NOT NULL,
  detected_identity   TEXT,
  desktop_instance_id TEXT NOT NULL REFERENCES desktop_instances(instance_id),
  login_status        TEXT NOT NULL DEFAULT 'login_required',
  agent_id            TEXT,
  mode                TEXT NOT NULL DEFAULT 'AGENT',
  reply_rules_json    TEXT,
  created_at          INTEGER NOT NULL,
  last_login_at       INTEGER,
  last_seen_at        INTEGER,
  updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS observer_events (
  event_id          TEXT PRIMARY KEY,
  account_id        TEXT NOT NULL,
  instance_id       TEXT,
  type              TEXT NOT NULL DEFAULT 'message',
  conversation_type TEXT,
  conversation_id   TEXT,
  sender_id         TEXT,
  sender_name       TEXT,
  text              TEXT,
  mentioned         INTEGER NOT NULL DEFAULT 0,
  message_id          TEXT,
  metadata_json       TEXT,
  created_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_observer_events_account
  ON observer_events(account_id, created_at);

INSERT OR IGNORE INTO channels (id, display_name, enabled, created_at, updated_at)
VALUES ('wechat_personal', 'PersonalWeChat', 1, strftime('%s','now')*1000, strftime('%s','now')*1000);
