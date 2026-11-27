import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

declare global {
  // eslint-disable-next-line no-var
  var __mlxDb: Database.Database | undefined;
}

export function dbPath() {
  return path.resolve(process.cwd(), process.env.DATABASE_PATH || './data/medicolex.db');
}

function open(): Database.Database {
  const p = dbPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const db = new Database(p);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const schema = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/schema.sql'), 'utf8');
  db.exec(schema);
  return db;
}

export function db(): Database.Database {
  if (!global.__mlxDb) global.__mlxDb = open();
  return global.__mlxDb;
}

export function resetDbHandle() {
  if (global.__mlxDb) { global.__mlxDb.close(); global.__mlxDb = undefined; }
}

type P = unknown[] | Record<string, unknown>;
const norm = (p?: P) => (p === undefined ? [] : Array.isArray(p) ? p : [p]);

export function all<T = any>(sql: string, params?: P): T[] {
  return db().prepare(sql).all(...(norm(params) as any[])) as T[];
}
export function get<T = any>(sql: string, params?: P): T | undefined {
  return db().prepare(sql).get(...(norm(params) as any[])) as T | undefined;
}
export function run(sql: string, params?: P) {
  return db().prepare(sql).run(...(norm(params) as any[]));
}
export function insert(sql: string, params?: P): number {
  return Number(run(sql, params).lastInsertRowid);
}
export function tx<T>(fn: () => T): T {
  return db().transaction(fn)();
}
