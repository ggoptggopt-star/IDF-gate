import { createClient, type Client, type InValue } from '@libsql/client';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let localDbInstance: DatabaseSync | null = null;
let tursoClient: Client | null = null;
let tursoInitPromise: Promise<void> | null = null;

export function isTursoEnabled(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_DATABASE_URL.trim().length > 0);
}

function getTursoClient(): Client {
  if (!tursoClient) {
    tursoClient = createClient({
      url: process.env.TURSO_DATABASE_URL!.trim(),
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    });
  }
  return tursoClient;
}

async function ensureTursoInitialized(): Promise<Client> {
  const client = getTursoClient();
  if (!tursoInitPromise) {
    tursoInitPromise = (async () => {
      try {
        const schemaPath = path.join(process.cwd(), 'src', 'lib', 'schema.sql');
        if (fs.existsSync(schemaPath)) {
          const schemaSql = fs.readFileSync(schemaPath, 'utf8');
          await client.executeMultiple(schemaSql);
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
          `CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);`,
          `CREATE TABLE IF NOT EXISTS chat_histories (
            user_id TEXT PRIMARY KEY,
            messages_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );`,
          `CREATE TABLE IF NOT EXISTS gate_commands (
            id TEXT PRIMARY KEY,
            gate_id TEXT NOT NULL DEFAULT 'gate1',
            command TEXT NOT NULL,
            payload_json TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            created_at INTEGER NOT NULL,
            consumed_at INTEGER
          );`,
          `CREATE INDEX IF NOT EXISTS idx_gate_cmd_lookup ON gate_commands(gate_id, status, created_at);`,
          `CREATE TABLE IF NOT EXISTS gate_devices (
            gate_id TEXT PRIMARY KEY,
            ip TEXT,
            distance_cm REAL,
            is_open INTEGER DEFAULT 0,
            last_seen_at INTEGER NOT NULL
          );`,
        ];
        for (const sql of safeMigrations) {
          try {
            await client.execute(sql);
          } catch {
            // Column or table already exists
          }
        }
      } catch (err) {
        console.warn('Turso schema init warning:', err);
      }
    })();
  }
  await tursoInitPromise;
  return client;
}

export function getDb(): DatabaseSync {
  if (localDbInstance) {
    return localDbInstance;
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

  localDbInstance = new DatabaseSync(dbPath);

  // Enable WAL mode & foreign keys for performance and data integrity
  localDbInstance.exec('PRAGMA journal_mode = WAL;');
  localDbInstance.exec('PRAGMA foreign_keys = ON;');

  // Initialize schema if not present
  const schemaPath = path.join(process.cwd(), 'src', 'lib', 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    localDbInstance.exec(schemaSql);
  }

  // Safe migrations for newly added columns if table already exists
  const safeAlters = [
    `ALTER TABLE leave_requests ADD COLUMN is_return_required INTEGER NOT NULL DEFAULT 1;`,
    `ALTER TABLE leave_requests ADD COLUMN trip_stage TEXT DEFAULT 'not_started';`,
    `ALTER TABLE leave_requests ADD COLUMN dest_arrived_at TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN return_arrived_at TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN current_lat REAL;`,
    `ALTER TABLE leave_requests ADD COLUMN current_lng REAL;`,
    `ALTER TABLE leave_requests ADD COLUMN dest_checkin_photo_path TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN return_checkin_photo_path TEXT;`,
    `ALTER TABLE users ADD COLUMN home_lat REAL;`,
    `ALTER TABLE users ADD COLUMN home_lng REAL;`,
    `ALTER TABLE users ADD COLUMN home_address TEXT;`,
    `ALTER TABLE users ADD COLUMN is_face_enrolled INTEGER DEFAULT 0;`,
    `ALTER TABLE users ADD COLUMN face_enrolled_at TEXT;`,
    `ALTER TABLE leave_requests ADD COLUMN late_notified_at TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_straight TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_left TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_right TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN snapshot_smile TEXT;`,
    `ALTER TABLE face_embeddings ADD COLUMN liveness_score REAL DEFAULT 0.985;`,
  ];
  for (const stmt of safeAlters) {
    try {
      localDbInstance.exec(stmt);
    } catch {}
  }

  try {
    localDbInstance.exec(`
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
    localDbInstance.exec(`CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);`);
    localDbInstance.exec(`
      CREATE TABLE IF NOT EXISTS chat_histories (
        user_id TEXT PRIMARY KEY,
        messages_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    localDbInstance.exec(`
      CREATE TABLE IF NOT EXISTS gate_commands (
        id TEXT PRIMARY KEY,
        gate_id TEXT NOT NULL DEFAULT 'gate1',
        command TEXT NOT NULL,
        payload_json TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        consumed_at INTEGER
      );
    `);
    localDbInstance.exec(`CREATE INDEX IF NOT EXISTS idx_gate_cmd_lookup ON gate_commands(gate_id, status, created_at);`);
    localDbInstance.exec(`
      CREATE TABLE IF NOT EXISTS gate_devices (
        gate_id TEXT PRIMARY KEY,
        ip TEXT,
        distance_cm REAL,
        is_open INTEGER DEFAULT 0,
        last_seen_at INTEGER NOT NULL
      );
    `);
  } catch {}

  // Safe migration: allow 'cancelled' in leave_requests.overall_status CHECK constraint
  try {
    const tbl = localDbInstance
      .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='leave_requests'`)
      .get() as { sql?: string } | undefined;
    if (tbl?.sql && !tbl.sql.includes("'cancelled'")) {
      const updatedSql = tbl.sql
        .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?leave_requests["`]?/i, 'CREATE TABLE leave_requests_new')
        .replace(
          /CHECK\s*\(\s*overall_status\s+IN\s*\(([^)]+)\)\s*\)/i,
          "CHECK(overall_status IN ('pending', 'approved', 'rejected', 'completed_exit', 'returned', 'expired', 'cancelled'))"
        );
      localDbInstance.exec('PRAGMA foreign_keys = OFF;');
      localDbInstance.exec('BEGIN TRANSACTION;');
      try {
        localDbInstance.exec(updatedSql);
        localDbInstance.exec('INSERT INTO leave_requests_new SELECT * FROM leave_requests;');
        localDbInstance.exec('DROP TABLE leave_requests;');
        localDbInstance.exec('ALTER TABLE leave_requests_new RENAME TO leave_requests;');
        localDbInstance.exec('CREATE INDEX IF NOT EXISTS idx_requests_student ON leave_requests(student_id);');
        localDbInstance.exec('CREATE INDEX IF NOT EXISTS idx_requests_status ON leave_requests(overall_status);');
        localDbInstance.exec('COMMIT;');
      } catch (migErr) {
        localDbInstance.exec('ROLLBACK;');
        console.error('Migration for cancelled status failed:', migErr);
      } finally {
        localDbInstance.exec('PRAGMA foreign_keys = ON;');
      }
    }
  } catch {}

  return localDbInstance;
}

function normalizeArgs(params: any[]): InValue[] {
  const actual = Array.isArray(params[0]) && params.length === 1 ? params[0] : params;
  return actual.map((v: any) => (v === undefined ? null : v)) as InValue[];
}

export async function query<T = any>(sql: string, ...params: any[]): Promise<T[]> {
  const args = normalizeArgs(params);
  if (isTursoEnabled()) {
    const client = await ensureTursoInitialized();
    const rs = await client.execute({ sql, args });
    return rs.rows.map((r) => ({ ...r })) as T[];
  }
  const db = getDb();
  const stmt = db.prepare(sql);
  return stmt.all(...(args as any[])) as T[];
}

export async function queryOne<T = any>(sql: string, ...params: any[]): Promise<T | undefined> {
  const args = normalizeArgs(params);
  if (isTursoEnabled()) {
    const client = await ensureTursoInitialized();
    const rs = await client.execute({ sql, args });
    const row = rs.rows[0];
    return row ? ({ ...row } as T) : undefined;
  }
  const db = getDb();
  const stmt = db.prepare(sql);
  return (stmt.get(...(args as any[])) as T) || undefined;
}

export async function execute(
  sql: string,
  ...params: any[]
): Promise<{ changes: number; lastInsertRowid: number | bigint }> {
  const args = normalizeArgs(params);
  if (isTursoEnabled()) {
    const client = await ensureTursoInitialized();
    const rs = await client.execute({ sql, args });
    return {
      changes: Number(rs.rowsAffected || 0),
      lastInsertRowid: rs.lastInsertRowid ?? 0,
    };
  }
  const db = getDb();
  const stmt = db.prepare(sql);
  const result = stmt.run(...(args as any[]));
  return {
    changes: Number(result.changes),
    lastInsertRowid: result.lastInsertRowid,
  };
}
