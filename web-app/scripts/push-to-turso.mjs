import { createClient } from '@libsql/client';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// Load .env.local if present
const envLocalPath = path.join(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  const lines = fs.readFileSync(envLocalPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

const TURSO_URL = process.env.TURSO_DATABASE_URL?.trim();
const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN?.trim();

if (!TURSO_URL) {
  console.error('❌ Missing TURSO_DATABASE_URL in .env.local or environment variables.');
  console.error('Example:');
  console.error('  TURSO_DATABASE_URL=libsql://your-db-yourorg.turso.io');
  console.error('  TURSO_AUTH_TOKEN=eyJhbGc...');
  process.exit(1);
}

const localDbPath = path.join(process.cwd(), 'data', 'smart_gate.db');
if (!fs.existsSync(localDbPath)) {
  console.error('❌ Local SQLite file not found at:', localDbPath);
  process.exit(1);
}

const localDb = new DatabaseSync(localDbPath);
const turso = createClient({ url: TURSO_URL, authToken: TURSO_TOKEN || undefined });

const TABLES_IN_ORDER = [
  'departments',
  'class_groups',
  'users',
  'courses_schedule',
  'face_embeddings',
  'leave_requests',
  'gate_exit_logs',
  'live_locations',
  'push_subscriptions',
];

async function main() {
  console.log('🚀 Connecting to Turso:', TURSO_URL);

  // 1. Apply schema.sql + safe column migrations on Turso
  const schemaPath = path.join(process.cwd(), 'src', 'lib', 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await turso.executeMultiple(schemaSql);
    console.log('✅ Applied schema.sql to Turso');
  }

  const safeMigrations = [
    `ALTER TABLE leave_requests ADD COLUMN is_return_required INTEGER NOT NULL DEFAULT 1;`,
    `ALTER TABLE leave_requests ADD COLUMN trip_stage TEXT DEFAULT 'not_started';`,
    `ALTER TABLE leave_requests ADD COLUMN dest_arrived_at TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN return_arrived_at TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN current_lat REAL;`,
    `ALTER TABLE leave_requests ADD COLUMN current_lng REAL;`,
    `ALTER TABLE leave_requests ADD COLUMN dest_checkin_photo_path TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN return_checkin_photo_path TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN late_notified_at TEXT;`,
    `ALTER TABLE users ADD COLUMN home_lat REAL;`,
    `ALTER TABLE users ADD COLUMN home_lng REAL;`,
    `ALTER TABLE users ADD COLUMN home_address TEXT;`,
    `ALTER TABLE users ADD COLUMN is_face_enrolled INTEGER DEFAULT 0;`,
    `ALTER TABLE users ADD COLUMN face_enrolled_at TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_straight TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_left TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_right TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_smile TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN liveness_score REAL DEFAULT 0.985;`,
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );`,
  ];

  for (const sql of safeMigrations) {
    try {
      await turso.execute(sql);
    } catch {
      // Already exists
    }
  }

  // Temporarily disable FK checks during bulk copy
  await turso.execute('PRAGMA foreign_keys = OFF;');

  for (const table of TABLES_IN_ORDER) {
    let rows = [];
    try {
      rows = localDb.prepare(`SELECT * FROM ${table}`).all();
    } catch {
      console.log(`⏭️  Skipping missing local table: ${table}`);
      continue;
    }

    if (rows.length === 0) {
      console.log(`ℹ️  ${table}: 0 rows`);
      continue;
    }

    const cols = Object.keys(rows[0]);
    const placeholders = cols.map(() => '?').join(', ');
    const insertSql = `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;

    let okCount = 0;
    for (const row of rows) {
      const args = cols.map((c) => (row[c] === undefined ? null : row[c]));
      await turso.execute({ sql: insertSql, args });
      okCount++;
    }
    console.log(`✅ Synced ${table}: ${okCount} rows`);
  }

  await turso.execute('PRAGMA foreign_keys = ON;');
  console.log('\n🎉 All local SQLite data has been synced to Turso Cloud successfully!');
}

main().catch((err) => {
  console.error('❌ Migration failed:', err);
  process.exit(1);
});
