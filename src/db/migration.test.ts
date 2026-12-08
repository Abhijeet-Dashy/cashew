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

test('migration creates all eight tables', () => {
  const db = freshDb();
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name)
    .sort();
  assert.deepEqual(names, ['accounts', 'app_settings', 'categories', 'ledger_entries', 'people', 'settlements', 'streams', 'transactions']);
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

// ---------------------------------------------------------------------------------------
// Upgrading a database that already holds real data (what happens on your phone)
// ---------------------------------------------------------------------------------------

function applyMigrations(db: DatabaseSync, only: (file: string) => boolean) {
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql') && only(f)).sort()) {
    for (const stmt of readFileSync(new URL(file, migrationsDir), 'utf8').split('--> statement-breakpoint')) db.exec(stmt);
  }
}

test('0002 upgrades a populated database: buckets become categories, every link and amount survives', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  applyMigrations(db, (f) => f < '0002'); // the schema the app had before this change

  // data written under the OLD schema (bucket_* names)
  db.exec(`
    INSERT INTO accounts (name, type, balance, icon) VALUES ('UPI','bank',1040000,'bank'), ('Cash','cash',50000,'cash');
    INSERT INTO buckets (name, monthly_limit, current_spent, reset_day, color, icon) VALUES
      ('Food', 500000, 200000, 1, '#9DB8A3', 'utensils'),
      ('Misc', 0, 7500, 5, '#B3A7D6', 'shapes');
    INSERT INTO people (name) VALUES ('Asha');
    INSERT INTO transactions (type, amount, title, account_id, bucket_id, account_balance_before, account_balance_after,
                              bucket_remaining_before, bucket_remaining_after, is_split)
      VALUES ('expense', 200000, 'Dinner', 1, 1, 1240000, 1040000, 500000, 300000, 1);
    INSERT INTO ledger_entries (transaction_id, person_id, origin_bucket_id, direction, original_amount, remaining_amount, status)
      VALUES (1, 1, 1, 'lent', 75000, 45000, 'partial');
    INSERT INTO settlements (ledger_entry_id, person_id, amount, account_id, bucket_id, account_balance_before,
                             account_balance_after, bucket_remaining_before, bucket_remaining_after)
      VALUES (1, 1, 30000, 1, 1, 1040000, 1070000, 300000, 330000);
  `);

  applyMigrations(db, (f) => f.startsWith('0002'));

  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name).sort();
  assert.deepEqual(names, ['accounts', 'categories', 'ledger_entries', 'people', 'settlements', 'streams', 'transactions']);

  const cats = db.prepare('SELECT id, name, monthly_limit, current_spent, reset_day FROM categories ORDER BY id').all().map((r) => ({ ...r }));
  assert.deepEqual(cats, [
    { id: 1, name: 'Food', monthly_limit: 500000, current_spent: 200000, reset_day: 1 },
    { id: 2, name: 'Misc', monthly_limit: null, current_spent: 7500, reset_day: 5 }, // a 0 limit meant "none"
  ]);

  const tx = { ...db.prepare('SELECT category_id, category_remaining_before AS rb, category_remaining_after AS ra, stream_id FROM transactions').get() };
  assert.deepEqual(tx, { category_id: 1, rb: 500000, ra: 300000, stream_id: null });
  assert.deepEqual({ ...db.prepare('SELECT origin_category_id AS c, remaining_amount AS r FROM ledger_entries').get() }, { c: 1, r: 45000 });
  assert.deepEqual(
    { ...db.prepare('SELECT category_id AS c, category_remaining_before AS rb, category_remaining_after AS ra FROM settlements').get() },
    { c: 1, rb: 300000, ra: 330000 },
  );

  // new account columns start sensibly; balances untouched
  assert.deepEqual(
    db.prepare('SELECT balance, monthly_spending_limit AS l, current_month_spent AS s, cycle_started_at AS c FROM accounts ORDER BY id').all().map((r) => ({ ...r })),
    [{ balance: 1040000, l: null, s: 0, c: null }, { balance: 50000, l: null, s: 0, c: null }],
  );

  // no dangling foreign keys anywhere, and the renamed links are still enforced
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  assert.throws(() => db.exec("INSERT INTO transactions (type, amount, title, category_id) VALUES ('expense', 1, 'x', 999)"), /FOREIGN KEY/);
  assert.doesNotThrow(() => db.exec("INSERT INTO transactions (type, amount, title, category_id) VALUES ('expense', 1, 'x', 2)"));

  // old names are really gone
  assert.throws(() => db.prepare('SELECT bucket_id FROM transactions').all(), /no such column/);
  assert.throws(() => db.prepare('SELECT * FROM buckets').all(), /no such table/);
});

test('streams: FK to accounts is enforced, and deleting a stream keeps its income (stream link cleared)', () => {
  const db = freshDb();
  db.exec("INSERT INTO accounts (name, type, balance) VALUES ('SBI','bank',200000)");
  assert.throws(() => db.exec("INSERT INTO streams (name, amount, target_account_id, recurrence, color) VALUES ('X', 1, 99, 'recurring', '#fff')"), /FOREIGN KEY/);
  db.exec("INSERT INTO streams (name, amount, target_account_id, recurrence, color) VALUES ('Internship', 500000, 1, 'recurring', '#fff')");
  db.exec("INSERT INTO transactions (type, amount, title, account_id, stream_id) VALUES ('income', 500000, 'Internship', 1, 1)");
  db.exec('DELETE FROM streams WHERE id = 1');
  assert.deepEqual({ ...db.prepare('SELECT stream_id, amount FROM transactions').get() }, { stream_id: null, amount: 500000 });
});

test('0003 upgrades a populated database: sub-categories and stream windows are optional, nothing existing changes', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  applyMigrations(db, (f) => f < '0003'); // the schema the app had before sub-categories

  db.exec(`
    INSERT INTO accounts (name, type, balance) VALUES ('SBI','bank',700000);
    INSERT INTO categories (name, monthly_limit, current_spent, color) VALUES ('Food', 500000, 120000, '#9DB8A3'), ('Misc', NULL, 5000, '#B3A7D6');
    INSERT INTO streams (name, amount, target_account_id, recurrence, expected_day, color)
      VALUES ('Internship', 500000, 1, 'recurring', 5, '#9DB8A3');
    INSERT INTO transactions (type, amount, title, account_id, category_id, stream_id) VALUES ('expense', 120000, 'Books', 1, 1, 1);
  `);

  applyMigrations(db, (f) => f.startsWith('0003'));

  assert.deepEqual(
    db.prepare('SELECT id, name, monthly_limit, current_spent, parent_category_id FROM categories ORDER BY id').all().map((r) => ({ ...r })),
    [
      { id: 1, name: 'Food', monthly_limit: 500000, current_spent: 120000, parent_category_id: null },
      { id: 2, name: 'Misc', monthly_limit: null, current_spent: 5000, parent_category_id: null },
    ],
  );
  assert.deepEqual({ ...db.prepare('SELECT name, amount, expected_day, start_date, end_date FROM streams').get() }, {
    name: 'Internship', amount: 500000, expected_day: 5, start_date: null, end_date: null,
  });
  assert.deepEqual({ ...db.prepare('SELECT category_id, stream_id, amount FROM transactions').get() }, { category_id: 1, stream_id: 1, amount: 120000 });
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);

  // the self-reference works, is enforced, and clears (not blocks) when a parent is deleted
  db.exec("INSERT INTO categories (name, color, parent_category_id) VALUES ('Lunch', '#fff', 1)");
  assert.throws(() => db.exec("INSERT INTO categories (name, color, parent_category_id) VALUES ('Bad', '#fff', 99)"), /FOREIGN KEY/);
  db.exec("INSERT INTO categories (name, color) VALUES ('Travel', '#fff'); INSERT INTO categories (name, color, parent_category_id) VALUES ('Train', '#fff', 4)");
  db.exec('DELETE FROM categories WHERE id = 4');
  assert.equal(db.prepare("SELECT parent_category_id AS p FROM categories WHERE name = 'Train'").get()?.p, null);
});
