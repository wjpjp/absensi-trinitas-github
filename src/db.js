import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

const db = new DatabaseSync(config.databasePath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
`);

const currentVersion = Number(db.prepare('PRAGMA user_version').get()?.user_version || 0);

if (currentVersion < 1) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      school_name TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      radius_m INTEGER NOT NULL DEFAULT 150,
      start_time TEXT NOT NULL DEFAULT '06:45',
      max_accuracy_m INTEGER NOT NULL DEFAULT 120,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('siswa','ortu','guru','wali','bk','admin')),
      nis TEXT COLLATE NOCASE,
      kelas TEXT,
      child_nis TEXT COLLATE NOCASE,
      phone TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      token_version INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_nis ON users(nis) WHERE nis IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
    CREATE INDEX IF NOT EXISTS idx_users_kelas ON users(kelas);
    CREATE INDEX IF NOT EXISTS idx_users_child_nis ON users(child_nis);

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      time TEXT,
      status TEXT NOT NULL CHECK (status IN ('hadir','terlambat','izin','sakit','alpa')),
      lat REAL,
      lng REAL,
      distance REAL,
      accuracy REAL,
      method TEXT NOT NULL DEFAULT 'gps' CHECK (method IN ('gps','manual')),
      note TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);
    CREATE INDEX IF NOT EXISTS idx_attendance_status ON attendance(status);
    CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON attendance(user_id, date);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);

    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      detail TEXT,
      ip TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at);

    PRAGMA user_version = 1;
  `);
}

if (currentVersion < 2) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS absence_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('izin','sakit')),
      note TEXT NOT NULL,
      lat REAL,
      lng REAL,
      distance REAL,
      accuracy REAL,
      state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','confirmed','rejected')),
      handled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      handled_at TEXT,
      decision_note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_absence_requests_state ON absence_requests(state, date);
    CREATE INDEX IF NOT EXISTS idx_absence_requests_user ON absence_requests(user_id, date);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_absence_requests_pending
      ON absence_requests(user_id, date) WHERE state = 'pending';

    PRAGMA user_version = 2;
  `);
}

const now = new Date().toISOString();
db.prepare(`
  INSERT OR IGNORE INTO settings
    (id, school_name, address, latitude, longitude, radius_m, start_time, max_accuracy_m, updated_at)
  VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
`).run(
  config.schoolDefaults.name,
  config.schoolDefaults.address,
  config.schoolDefaults.latitude,
  config.schoolDefaults.longitude,
  config.schoolDefaults.radiusM,
  config.schoolDefaults.startTime,
  config.schoolDefaults.maxAccuracyM,
  now
);

export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // abaikan rollback yang gagal
    }
    throw error;
  }
}

export function getMeta(key, fallback = null) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setMeta(key, value) {
  db.prepare(`
    INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value));
}

export { db };
export default db;
