import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dbPath = process.env.MAILPULSE_DB_PATH
  ? path.resolve(process.cwd(), process.env.MAILPULSE_DB_PATH)
  : path.resolve(process.cwd(), 'data', 'mailpulse.db');

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  const migrationPath = path.resolve(process.cwd(), 'workers', 'migrations', '0001_init.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');
  db.exec(sql);
}

export function ensureUserRecord(params: {
  uid: string;
  email: string;
  displayName?: string;
}): void {
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(params.uid) as { id: string } | undefined;

  if (!existing) {
    // Also clean up any stale email conflict only if same email has no active data, or update safely
    const byEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(params.email) as { id: string } | undefined;
    if (byEmail && byEmail.id !== params.uid) {
      db.prepare('UPDATE users SET email = ? WHERE id = ?').run(`${byEmail.id}@migrated.invalid`, byEmail.id);
    }

    db.prepare(`
      INSERT INTO users (id, email, display_name, plan, privacy_consent_accepted, created_at, updated_at)
      VALUES (?, ?, ?, 'starter', 1, ?, ?)
    `).run(params.uid, params.email, params.displayName || params.email.split('@')[0], now, now);
  } else {
    db.prepare(`
      UPDATE users
      SET email = ?, display_name = COALESCE(NULLIF(?, ''), display_name), updated_at = ?
      WHERE id = ?
    `).run(params.email, params.displayName || '', now, params.uid);
  }

  db.prepare(`
    INSERT OR IGNORE INTO user_preferences (
      user_id, global_tracking_enabled, default_compose_tracking,
      gmail_enabled, outlook_enabled, yahoo_enabled,
      track_links_by_default, retention_days, updated_at
    ) VALUES (?, 1, 0, 1, 1, 1, 1, 90, ?)
  `).run(params.uid, now);

  db.prepare(`
    INSERT OR IGNORE INTO notification_settings (
      user_id, open_notifications, click_notifications, issue_notifications,
      quiet_hours_enabled, quiet_hours_start, quiet_hours_end, sound_enabled, updated_at
    ) VALUES (?, 1, 1, 1, 0, '22:00', '07:00', 1, ?)
  `).run(params.uid, now);
}
