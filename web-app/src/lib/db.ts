import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  const isVercel = process.env.VERCEL === '1';
  const dataDir = isVercel ? '/tmp/data' : path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const dbPath = path.join(dataDir, 'smart_gate.db');
  if (isVercel && !fs.existsSync(dbPath)) {
    const seedDbPath = path.join(process.cwd(), 'data', 'smart_gate.db');
    if (fs.existsSync(seedDbPath)) {
      try {
        fs.copyFileSync(seedDbPath, dbPath);
      } catch {}
    }
  }

  dbInstance = new DatabaseSync(dbPath);

  // Enable WAL mode & foreign keys for performance and data integrity
  dbInstance.exec('PRAGMA journal_mode = WAL;');
  dbInstance.exec('PRAGMA foreign_keys = ON;');

  // Initialize schema if not present
  const schemaPath = path.join(process.cwd(), 'src', 'lib', 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    dbInstance.exec(schemaSql);
  }

  // Safe migrations for newly added columns if table already exists
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN is_return_required INTEGER NOT NULL DEFAULT 1;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN trip_stage TEXT DEFAULT 'not_started';`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN dest_arrived_at TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN return_arrived_at TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN current_lat REAL;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN current_lng REAL;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN dest_checkin_photo_path TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN return_checkin_photo_path TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE users ADD COLUMN home_lat REAL;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE users ADD COLUMN home_lng REAL;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE users ADD COLUMN home_address TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE users ADD COLUMN is_face_enrolled INTEGER DEFAULT 0;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE users ADD COLUMN face_enrolled_at TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE leave_requests ADD COLUMN late_notified_at TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE face_embeddings ADD COLUMN snapshot_straight TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE face_embeddings ADD COLUMN snapshot_left TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE face_embeddings ADD COLUMN snapshot_right TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE face_embeddings ADD COLUMN snapshot_smile TEXT;`);
  } catch {}
  try {
    dbInstance.exec(`ALTER TABLE face_embeddings ADD COLUMN liveness_score REAL DEFAULT 0.985;`);
  } catch {}
  try {
    dbInstance.exec(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );
    `);
    dbInstance.exec(`CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);`);
  } catch {}

  // Safe migration: allow 'cancelled' in leave_requests.overall_status CHECK constraint
  try {
    const tbl = dbInstance.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='leave_requests'`).get() as { sql?: string } | undefined;
    if (tbl?.sql && !tbl.sql.includes("'cancelled'")) {
      const updatedSql = tbl.sql
        .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?leave_requests["`]?/i, 'CREATE TABLE leave_requests_new')
        .replace(
          /CHECK\s*\(\s*overall_status\s+IN\s*\(([^)]+)\)\s*\)/i,
          "CHECK(overall_status IN ('pending', 'approved', 'rejected', 'completed_exit', 'returned', 'expired', 'cancelled'))"
        );
      dbInstance.exec('PRAGMA foreign_keys = OFF;');
      dbInstance.exec('BEGIN TRANSACTION;');
      try {
        dbInstance.exec(updatedSql);
        dbInstance.exec('INSERT INTO leave_requests_new SELECT * FROM leave_requests;');
        dbInstance.exec('DROP TABLE leave_requests;');
        dbInstance.exec('ALTER TABLE leave_requests_new RENAME TO leave_requests;');
        dbInstance.exec('CREATE INDEX IF NOT EXISTS idx_requests_student ON leave_requests(student_id);');
        dbInstance.exec('CREATE INDEX IF NOT EXISTS idx_requests_status ON leave_requests(overall_status);');
        dbInstance.exec('COMMIT;');
      } catch (migErr) {
        dbInstance.exec('ROLLBACK;');
        console.error('Migration for cancelled status failed:', migErr);
      } finally {
        dbInstance.exec('PRAGMA foreign_keys = ON;');
      }
    }
  } catch {}

  return dbInstance;
}

export function query<T = any>(sql: string, ...params: any[]): T[] {
  const db = getDb();
  const stmt = db.prepare(sql);
  const actualParams = Array.isArray(params[0]) && params.length === 1 ? params[0] : params;
  return stmt.all(...actualParams) as T[];
}

export function queryOne<T = any>(sql: string, ...params: any[]): T | undefined {
  const db = getDb();
  const stmt = db.prepare(sql);
  const actualParams = Array.isArray(params[0]) && params.length === 1 ? params[0] : params;
  return (stmt.get(...actualParams) as T) || undefined;
}

export function execute(sql: string, ...params: any[]): { changes: number; lastInsertRowid: number | bigint } {
  const db = getDb();
  const stmt = db.prepare(sql);
  const actualParams = Array.isArray(params[0]) && params.length === 1 ? params[0] : params;
  const result = stmt.run(...actualParams);
  return {
    changes: Number(result.changes),
    lastInsertRowid: result.lastInsertRowid,
  };
}
