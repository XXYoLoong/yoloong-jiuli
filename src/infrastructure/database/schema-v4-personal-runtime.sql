-- PersonalWeChat V2 runtime desired/observed state (additive migration)

CREATE TABLE IF NOT EXISTS wechat_personal_runtime_state (
  account_id          TEXT PRIMARY KEY
                      REFERENCES wechat_personal_accounts(id) ON DELETE CASCADE,
  desired_state       TEXT NOT NULL DEFAULT 'stopped'
                      CHECK (desired_state IN ('stopped', 'running')),
  runtime_state       TEXT NOT NULL DEFAULT 'unknown'
                      CHECK (runtime_state IN ('unknown', 'starting', 'running', 'stopping', 'stopped', 'failed')),
  wechat_state        TEXT NOT NULL DEFAULT 'unknown'
                      CHECK (wechat_state IN ('unknown', 'login_required', 'authenticated', 'logged_out', 'error')),
  bridge_state        TEXT NOT NULL DEFAULT 'unknown'
                      CHECK (bridge_state IN ('unknown', 'starting', 'healthy', 'stale', 'stopped', 'failed')),
  remote_view_state   TEXT NOT NULL DEFAULT 'detached'
                      CHECK (remote_view_state IN ('detached', 'attaching', 'attached', 'error')),
  display_id          INTEGER,
  remote_transport    TEXT
                      CHECK (remote_transport IS NULL OR remote_transport IN ('novnc', 'xpra')),
  remote_port         INTEGER
                      CHECK (remote_port IS NULL OR remote_port BETWEEN 1 AND 65535),
  last_heartbeat_at   INTEGER,
  last_error          TEXT,
  runtime_generation  INTEGER NOT NULL DEFAULT 0 CHECK (runtime_generation >= 0),
  updated_at          INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_personal_runtime_display
  ON wechat_personal_runtime_state(display_id)
  WHERE display_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_personal_runtime_port
  ON wechat_personal_runtime_state(remote_port)
  WHERE remote_port IS NOT NULL;

INSERT OR IGNORE INTO wechat_personal_runtime_state (
  account_id, desired_state, updated_at
)
SELECT id, 'stopped', strftime('%s','now') * 1000
FROM wechat_personal_accounts;
