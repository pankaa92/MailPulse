-- MailPulse Cloudflare D1 / SQLite Relational Schema
-- Migration 0001_init.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter', 'pro', 'team')),
  privacy_consent_accepted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('gmail', 'outlook', 'yahoo')),
  email_address TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (user_id, provider, email_address)
);

CREATE TABLE IF NOT EXISTS tracked_emails (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('gmail', 'outlook', 'yahoo')),
  subject TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  tracking_enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'Sent' CHECK (
    status IN (
      'Sent',
      'Open Signal Detected',
      'Link Clicked',
      'No Open Signal',
      'Tracking Unavailable',
      'Bounced'
    )
  ),
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS recipients (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  first_open_at TEXT,
  last_open_at TEXT,
  raw_image_requests INTEGER NOT NULL DEFAULT 0,
  automated_requests INTEGER NOT NULL DEFAULT 0,
  estimated_human_opens INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  read_receipt_confirmed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (email_id) REFERENCES tracked_emails(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tracking_tokens (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_type TEXT NOT NULL CHECK (token_type IN ('pixel', 'click')),
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY (email_id) REFERENCES tracked_emails(id) ON DELETE CASCADE,
  FOREIGN KEY (recipient_id) REFERENCES recipients(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tracking_links (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  original_url TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  click_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY (email_id) REFERENCES tracked_emails(id) ON DELETE CASCADE,
  FOREIGN KEY (recipient_id) REFERENCES recipients(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tracking_events (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  link_id TEXT,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('pixel_request', 'link_click', 'read_receipt', 'tracking_issue', 'bounce')
  ),
  event_timestamp TEXT NOT NULL,
  event_classification TEXT NOT NULL CHECK (
    event_classification IN (
      'estimated_human_signal',
      'possible_proxy_or_prefetch',
      'security_scanner_suspected',
      'explicit_read_receipt',
      'delivery_failure',
      'client_warning'
    )
  ),
  user_agent_family TEXT NOT NULL DEFAULT 'Unknown',
  proxy_provider TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (email_id) REFERENCES tracked_emails(id) ON DELETE CASCADE,
  FOREIGN KEY (recipient_id) REFERENCES recipients(id) ON DELETE CASCADE,
  FOREIGN KEY (link_id) REFERENCES tracking_links(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS notification_settings (
  user_id TEXT PRIMARY KEY,
  open_notifications INTEGER NOT NULL DEFAULT 1,
  click_notifications INTEGER NOT NULL DEFAULT 1,
  issue_notifications INTEGER NOT NULL DEFAULT 1,
  quiet_hours_enabled INTEGER NOT NULL DEFAULT 0,
  quiet_hours_start TEXT NOT NULL DEFAULT '22:00',
  quiet_hours_end TEXT NOT NULL DEFAULT '07:00',
  sound_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY,
  global_tracking_enabled INTEGER NOT NULL DEFAULT 1,
  default_compose_tracking INTEGER NOT NULL DEFAULT 0,
  gmail_enabled INTEGER NOT NULL DEFAULT 1,
  outlook_enabled INTEGER NOT NULL DEFAULT 1,
  yahoo_enabled INTEGER NOT NULL DEFAULT 1,
  track_links_by_default INTEGER NOT NULL DEFAULT 1,
  retention_days INTEGER NOT NULL DEFAULT 90,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email_id TEXT,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  dedupe_key TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (email_id) REFERENCES tracked_emails(id) ON DELETE CASCADE
);

-- Indexes for query performance and ownership scoping
CREATE INDEX IF NOT EXISTS idx_email_accounts_user ON email_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_tracked_emails_user_sent ON tracked_emails(user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracked_emails_user_provider ON tracked_emails(user_id, provider);
CREATE INDEX IF NOT EXISTS idx_recipients_email ON recipients(email_id);
CREATE INDEX IF NOT EXISTS idx_tracking_tokens_hash ON tracking_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_tracking_tokens_email ON tracking_tokens(email_id);
CREATE INDEX IF NOT EXISTS idx_tracking_links_hash ON tracking_links(token_hash);
CREATE INDEX IF NOT EXISTS idx_tracking_links_email ON tracking_links(email_id);
CREATE INDEX IF NOT EXISTS idx_tracking_events_email_ts ON tracking_events(email_id, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
