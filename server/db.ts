import fs from "node:fs";
import path from "node:path";

type Param = string | number | null;
export interface Db {
  kind: "postgres" | "sqlite";
  all<T = Record<string, any>>(sql: string, params?: Param[]): Promise<T[]>;
  run(sql: string, params?: Param[]): Promise<number>;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    workspace TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    status TEXT NOT NULL,
    source TEXT NOT NULL,
    input TEXT NOT NULL,
    url TEXT,
    mode TEXT,
    total_ms DOUBLE PRECISION,
    task_count INTEGER NOT NULL DEFAULT 0,
    error_code TEXT,
    error_message TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS runs_ws_idx ON runs (workspace, created_at)`,
  `CREATE TABLE IF NOT EXISTS run_events (
    run_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    step TEXT NOT NULL,
    kind TEXT NOT NULL,
    at_ms DOUBLE PRECISION NOT NULL,
    duration_ms DOUBLE PRECISION,
    attempt INTEGER,
    fatal INTEGER,
    detail TEXT NOT NULL,
    data_in TEXT,
    data_out TEXT,
    PRIMARY KEY (run_id, seq)
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    workspace TEXT NOT NULL,
    run_id TEXT NOT NULL,
    title TEXT NOT NULL,
    norm_title TEXT NOT NULL,
    priority INTEGER NOT NULL,
    score INTEGER NOT NULL,
    due_hint TEXT,
    tags TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS tasks_ws_idx ON tasks (workspace, done, priority)`,
  `CREATE TABLE IF NOT EXISTS workspace_seeds (
    workspace TEXT PRIMARY KEY,
    seeded_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS drafts (
    workspace TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    url TEXT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
];

async function openPostgres(url: string): Promise<Db> {
  const pg = await import("pg");
  const Pool = (pg as any).Pool ?? (pg as any).default.Pool;
  const types = (pg as any).types ?? (pg as any).default.types;
  types.setTypeParser(20, (v: string) => Number(v)); // BIGINT -> number
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const pool = new Pool({
    connectionString: url,
    max: Number(process.env.PG_POOL_MAX || 3),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    ssl: local ? undefined : { rejectUnauthorized: false },
  });
  pool.on("error", () => {});
  const toPg = (sql: string) => {
    let i = 0;
    return sql.replace(/\?/g, () => "$" + ++i);
  };
  return {
    kind: "postgres",
    async all(sql, params = []) {
      const r = await pool.query(toPg(sql), params);
      return r.rows;
    },
    async run(sql, params = []) {
      const r = await pool.query(toPg(sql), params);
      return r.rowCount ?? 0;
    },
  };
}

async function openSqlite(file: string): Promise<Db> {
  // Variable specifier: keeps the native module out of the serverless bundle; it is only used for local runs.
  const sqliteModule = "better-sqlite3";
  const mod: any = await import(sqliteModule);
  const Database = mod.default ?? mod;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  return {
    kind: "sqlite",
    async all(sql, params = []) {
      const st = db.prepare(sql);
      return (st.reader ? st.all(...params) : (st.run(...params), [])) as any[];
    },
    async run(sql, params = []) {
      return db.prepare(sql).run(...params).changes;
    },
  };
}

let dbPromise: Promise<Db> | null = null;

export function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING || undefined;
}

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const url = databaseUrl();
      let db: Db;
      if (url) db = await openPostgres(url);
      else if (process.env.VERCEL) {
        throw new Error("DATABASE_URL is not set. Add a Neon / Vercel Postgres connection string in the Vercel project settings.");
      } else db = await openSqlite(process.env.DATABASE_PATH || path.resolve(process.cwd(), "data", "notes.db"));
      for (const stmt of SCHEMA) await db.run(stmt);
      return db;
    })();
    dbPromise.catch(() => { dbPromise = null; }); // retry on the next request
  }
  return dbPromise;
}
