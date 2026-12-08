/** Shared helpers for the Vitest DB suites: raw access to the shim's in-memory SQLite, and a clean migrated schema. */
import { readdirSync, readFileSync } from 'node:fs';

export type Raw = { prepare(sql: string): { all(): Record<string, unknown>[] }; exec(sql: string): void };
export const raw = () => (globalThis as unknown as { __testDb: Raw }).__testDb;
export const r = (n: number) => n * 100;
export const rows = (sql: string) => raw().prepare(sql).all().map((x) => ({ ...x }));
export const one = (sql: string) => rows(sql)[0];
export const count = (table: string) => Number(one(`SELECT COUNT(*) AS n FROM ${table}`)?.n);

const migrationsDir = new URL('../../drizzle/', import.meta.url);

/** Drops every table and re-applies the real migration files, foreign keys ON. */
export function resetDb() {
  const db = raw();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  db.exec('PRAGMA foreign_keys = OFF');
  for (const t of tables) db.exec(`DROP TABLE IF EXISTS \`${t.name}\``);
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    for (const stmt of readFileSync(new URL(file, migrationsDir), 'utf8').split('--> statement-breakpoint')) db.exec(stmt);
  }
}
