/**
 * Integration tests for the atomic financial helpers. These run the REAL services and
 * Drizzle query builder against a real SQLite engine (see test/register.mjs for how
 * `expo-sqlite` is swapped for a Node-backed shim). Run via `npm test`.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';

import {
  createAccount,
  createCategory,
  createInitialSetup,
  recordExpense,
  recordIncome,
  transferBetweenAccounts,
  transferBetweenCategories,
  updateCategory,
} from './services';

type Raw = {
  prepare(sql: string): { all(): Record<string, unknown>[]; get(): Record<string, unknown> | undefined };
  exec(sql: string): void;
};
const raw = () => (globalThis as unknown as { __testDb: Raw }).__testDb;

const rupees = (n: number) => n * 100;
// node:sqlite rows have a null prototype; spread into a plain object so deepEqual works.
const one = (sql: string) => {
  const row = raw().prepare(sql).get();
  return row ? { ...row } : undefined;
};
const balanceOf = (id: number) => Number(one(`SELECT balance FROM accounts WHERE id=${id}`)?.balance);
const categoryRow = (id: number) => one(`SELECT monthly_limit AS lim, current_spent AS spent FROM categories WHERE id=${id}`) as { lim: number; spent: number };
const txCount = () => Number(one('SELECT COUNT(*) AS n FROM transactions')?.n);

// db/client.ts opened the shim on import; apply the real migration to it, fresh each test.
const migrationsDir = new URL('../../drizzle/', import.meta.url);
function applyMigrations() {
  const db = raw();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  db.exec('PRAGMA foreign_keys = OFF'); // so parents can be dropped before children
  for (const t of tables) db.exec(`DROP TABLE IF EXISTS \`${t.name}\``);
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    for (const stmt of readFileSync(new URL(file, migrationsDir), 'utf8').split('--> statement-breakpoint')) db.exec(stmt);
  }
}

describe('financial services', () => {
  // ids: accounts UPI=1, Cash=2 · categories Food=1 (₹5,000), Travel=2 (₹2,000)
  beforeEach(() => {
    applyMigrations();
    createInitialSetup({
      accounts: [
        { name: 'UPI', type: 'bank', balance: rupees(12400) },
        { name: 'Cash', type: 'cash', balance: rupees(500) },
      ],
      categories: [
        { name: 'Food', monthlyLimit: rupees(5000), color: '#9DB8A3' },
        { name: 'Travel', monthlyLimit: rupees(2000), color: '#B3A7D6' },
      ],
    });
  });

  test('expense hits account AND category, and persists the Before → After snapshot', () => {
    const tx = recordExpense({ amount: rupees(2000), title: ' Dinner ', accountId: 1, categoryId: 1 });

    assert.equal(balanceOf(1), rupees(10400));
    assert.deepEqual(categoryRow(1), { lim: rupees(5000), spent: rupees(2000) });
    assert.equal(balanceOf(2), rupees(500)); // other account untouched

    assert.equal(tx.type, 'expense');
    assert.equal(tx.title, 'Dinner');
    assert.equal(tx.accountBalanceBefore, rupees(12400));
    assert.equal(tx.accountBalanceAfter, rupees(10400));
    assert.equal(tx.categoryRemainingBefore, rupees(5000));
    assert.equal(tx.categoryRemainingAfter, rupees(3000));
    assert.equal(tx.isSplit, false);
    assert.ok(Math.abs(tx.timestamp - Date.now()) < 5000, 'timestamp defaults to now');
  });

  test('back-dated expenses keep the chosen timestamp', () => {
    const when = new Date(2026, 0, 15, 9, 30).getTime();
    const tx = recordExpense({ amount: 100, title: 'Chai', accountId: 1, categoryId: 1, timestamp: when });
    assert.equal(tx.timestamp, when);
  });

  test('a failure mid-write rolls back the account and category updates', () => {
    // title undefined → throws AFTER the account/category UPDATEs but before the INSERT.
    assert.throws(() =>
      recordExpense({ amount: rupees(300), title: undefined as unknown as string, accountId: 1, categoryId: 1 }),
    );
    assert.equal(balanceOf(1), rupees(12400));
    assert.deepEqual(categoryRow(1), { lim: rupees(5000), spent: 0 });
    assert.equal(txCount(), 0);
  });

  test('unknown account or category is a clean FinanceError, nothing written', () => {
    assert.throws(() => recordExpense({ amount: 100, title: 'x', accountId: 99, categoryId: 1 }), /account no longer exists/);
    assert.throws(() => recordExpense({ amount: 100, title: 'x', accountId: 1, categoryId: 99 }), /category no longer exists/);
    assert.equal(txCount(), 0);
  });

  test('income credits only the account', () => {
    const tx = recordIncome({ amount: rupees(25000), title: 'Salary', accountId: 1 });
    assert.equal(balanceOf(1), rupees(37400));
    assert.equal(tx.type, 'income');
    assert.equal(tx.categoryId, null);
    assert.equal(tx.accountBalanceBefore, rupees(12400));
    assert.equal(tx.accountBalanceAfter, rupees(37400));
    assert.deepEqual(categoryRow(1), { lim: rupees(5000), spent: 0 });
  });

  test('account → account transfer moves balances only and conserves the total', () => {
    const tx = transferBetweenAccounts({ amount: rupees(2000), fromAccountId: 1, toAccountId: 2 });
    assert.equal(balanceOf(1), rupees(10400));
    assert.equal(balanceOf(2), rupees(2500));
    assert.equal(balanceOf(1) + balanceOf(2), rupees(12900));

    assert.equal(tx.type, 'transfer');
    assert.equal(tx.title, 'UPI → Cash');
    assert.equal(tx.toAccountId, 2);
    assert.equal(tx.categoryId, null);
    // categories are not touched — a transfer is never spending
    assert.deepEqual(categoryRow(1), { lim: rupees(5000), spent: 0 });
    assert.deepEqual(categoryRow(2), { lim: rupees(2000), spent: 0 });
  });

  test('account transfer to the same account is rejected', () => {
    assert.throws(() => transferBetweenAccounts({ amount: 100, fromAccountId: 1, toAccountId: 1 }), /two different accounts/);
    assert.equal(txCount(), 0);
  });

  test('category → category transfer moves limits only, never spending or balances', () => {
    recordExpense({ amount: rupees(500), title: 'Bus', accountId: 1, categoryId: 2 });
    const before = { upi: balanceOf(1), cash: balanceOf(2) };

    const tx = transferBetweenCategories({ amount: rupees(500), fromCategoryId: 2, toCategoryId: 1 });

    assert.deepEqual(categoryRow(2), { lim: rupees(1500), spent: rupees(500) });
    assert.deepEqual(categoryRow(1), { lim: rupees(5500), spent: 0 });
    assert.equal(categoryRow(1).lim + categoryRow(2).lim, rupees(7000)); // total allocation conserved
    assert.equal(balanceOf(1), before.upi);
    assert.equal(balanceOf(2), before.cash);

    assert.equal(tx.type, 'transfer');
    assert.equal(tx.toCategoryId, 1);
    assert.equal(tx.accountId, null);
    assert.equal(tx.categoryRemainingBefore, rupees(1500));
    assert.equal(tx.categoryRemainingAfter, rupees(1000));
  });

  test('category transfer cannot move budget that is already spent, and writes nothing', () => {
    recordExpense({ amount: rupees(1800), title: 'Flight', accountId: 1, categoryId: 2 });
    const countBefore = txCount();
    assert.throws(() => transferBetweenCategories({ amount: rupees(300), fromCategoryId: 2, toCategoryId: 1 }), /unspent/);
    assert.deepEqual(categoryRow(2), { lim: rupees(2000), spent: rupees(1800) });
    assert.deepEqual(categoryRow(1), { lim: rupees(5000), spent: 0 });
    assert.equal(txCount(), countBefore);
  });

  test('account/category creation and editing', () => {
    const acct = createAccount({ name: ' Savings ', type: 'savings', balance: rupees(100) });
    assert.equal(acct.name, 'Savings');
    assert.equal(acct.balance, rupees(100));
    assert.equal(txCount(), 0, 'an opening balance is not a transaction');

    const category = createCategory({ name: 'Gym', monthlyLimit: rupees(1000), color: '#D6C2A0' });
    updateCategory(category.id, { name: 'Fitness', monthlyLimit: rupees(1500), color: '#D6C2A0', resetDay: 5 });
    assert.deepEqual(one(`SELECT name, monthly_limit AS lim, reset_day AS day FROM categories WHERE id=${category.id}`), {
      name: 'Fitness',
      lim: rupees(1500),
      day: 5,
    });

    assert.throws(() => createAccount({ name: '  ', type: 'cash', balance: 0 }), /name/);
    assert.throws(() => createCategory({ name: 'X', monthlyLimit: -1, color: '#000' }), /limit/);
  });

  test('onboarding setup is atomic: one bad row leaves nothing behind', () => {
    applyMigrations();
    assert.throws(() =>
      createInitialSetup({
        accounts: [{ name: 'Bank', type: 'bank', balance: 0 }],
        // type 'bad' violates nothing at SQL level, so force a NOT NULL failure via missing color
        categories: [{ name: 'Food', monthlyLimit: 100, color: undefined as unknown as string }],
      }),
    );
    assert.equal(Number(one('SELECT COUNT(*) AS n FROM accounts')?.n), 0);
  });
});
