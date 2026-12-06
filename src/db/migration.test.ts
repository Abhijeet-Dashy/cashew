/**
 * Verifies the generated Drizzle migration SQL applies cleanly on a real SQLite engine
 * (Node's built-in node:sqlite) and that foreign keys are enforced.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const migrationsDir = new URL('../../drizzle/', import.meta.url);

function freshDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = readFileSync(new URL(file, migrationsDir), 'utf8');
    for (const stmt of sql.split('--> statement-breakpoint')) db.exec(stmt);
  }
  return db;
}

test('migration creates all six tables', () => {
  const db = freshDb();
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name)
    .sort();
  assert.deepEqual(names, ['accounts', 'buckets', 'ledger_entries', 'people', 'settlements', 'transactions']);
});

test('defaults: timestamps auto-fill in epoch millis, balances start at 0', () => {
  const db = freshDb();
  db.exec("INSERT INTO accounts (name, type) VALUES ('Cash', 'cash')");
  const row = db.prepare('SELECT balance, created_at FROM accounts').get();
  assert.ok(row);
  assert.equal(row.balance, 0);
  assert.ok(Math.abs(Number(row.created_at) - Date.now()) < 5000);
});

test('foreign keys are enforced', () => {
  const db = freshDb();
  assert.throws(() =>
    db.exec(
      "INSERT INTO transactions (type, amount, title, account_id) VALUES ('expense', 100, 'x', 999)",
    ),
  );
});
