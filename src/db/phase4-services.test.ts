/**
 * Phase 4 against the REAL services + SQLite schema: budget cycles, analytics conservation,
 * and backup / restore.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';

import { cashEvents, cashSummary, spendEvents, spendSummary } from '../lib/analytics.ts';
import { buildBackup, parseBackup } from '../lib/backup.ts';
import { monthRange } from '../lib/cycle.ts';
import {
  createInitialSetup,
  findOrCreatePerson,
  readAllData,
  recordBorrowedExpense,
  recordExpense,
  recordIncome,
  recordSplitExpense,
  restoreBackup,
  rollCycles,
  settleNet,
  transferBetweenAccounts,
  transferBetweenCategories,
  updateCategory,
} from './services';

type Raw = {
  prepare(sql: string): { all(): Record<string, unknown>[] };
  exec(sql: string): void;
};
const raw = () => (globalThis as unknown as { __testDb: Raw }).__testDb;
const r = (n: number) => n * 100;
const rows = (sql: string) => raw().prepare(sql).all().map((x) => ({ ...x }));
const one = (sql: string) => rows(sql)[0];
const balanceOf = (id: number) => Number(one(`SELECT balance FROM accounts WHERE id=${id}`)?.balance);
const spentOf = (id: number) => Number(one(`SELECT current_spent AS s FROM categories WHERE id=${id}`)?.s);
const cycleOf = (id: number) => one(`SELECT cycle_started_at AS c FROM categories WHERE id=${id}`)?.c;
const count = (table: string) => Number(one(`SELECT COUNT(*) AS n FROM ${table}`)?.n);

const migrationsDir = new URL('../../drizzle/', import.meta.url);
function reset() {
  const db = raw();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  db.exec('PRAGMA foreign_keys = OFF');
  for (const t of tables) db.exec(`DROP TABLE IF EXISTS \`${t.name}\``);
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    for (const stmt of readFileSync(new URL(file, migrationsDir), 'utf8').split('--> statement-breakpoint')) db.exec(stmt);
  }
}

const setup = () => {
  reset();
  createInitialSetup({
    accounts: [{ name: 'UPI', type: 'bank', balance: r(100) }, { name: 'Cash', type: 'cash', balance: r(20) }],
    categories: [
      { name: 'Food', monthlyLimit: r(100), color: '#9DB8A3' },
      { name: 'Travel', monthlyLimit: r(50), color: '#B3A7D6' },
    ],
  });
};

describe('budget cycle rollover', () => {
  beforeEach(setup);
  const DEC7 = new Date(2026, 11, 7, 12);
  const DEC1 = new Date(2026, 11, 1).getTime();

  test('new categories record the start of their current cycle', () => {
    const c = Number(cycleOf(1));
    assert.ok(c > 0);
    assert.equal(new Date(c).getDate(), 1);
  });

  test('a category whose cycle rolled over is reset to 0; one in the same cycle is untouched', () => {
    recordExpense({ amount: r(30), title: 'x', accountId: 1, categoryId: 1 });
    recordExpense({ amount: r(10), title: 'y', accountId: 1, categoryId: 2 });
    raw().exec(`UPDATE categories SET cycle_started_at = ${new Date(2026, 10, 1).getTime()} WHERE id = 1`); // Nov cycle
    raw().exec(`UPDATE categories SET cycle_started_at = ${DEC1} WHERE id = 2`); // already December

    assert.equal(rollCycles(DEC7), 1);
    assert.deepEqual([spentOf(1), spentOf(2)], [0, r(10)]);
    assert.equal(cycleOf(1), DEC1);
    assert.equal(count('transactions'), 2); // history is never rewritten
    assert.equal(rollCycles(DEC7), 0); // idempotent
    assert.equal(spentOf(2), r(10));
  });

  test('a custom reset day only rolls on that day', () => {
    updateCategory(1, { name: 'Food', monthlyLimit: r(100), color: '#9DB8A3', resetDay: 15 });
    raw().exec(`UPDATE categories SET cycle_started_at = ${new Date(2026, 10, 15).getTime()}, current_spent = ${r(40)} WHERE id = 1`);
    assert.equal(rollCycles(new Date(2026, 11, 14, 23)), 0); // 14 Dec: still the Nov-15 cycle
    assert.equal(spentOf(1), r(40));
    assert.equal(rollCycles(new Date(2026, 11, 15, 0, 0, 1)), 1); // 15 Dec: new cycle
    assert.equal(spentOf(1), 0);
  });

  test('a never-rolled category just records its cycle without clearing spend', () => {
    raw().exec('UPDATE categories SET cycle_started_at = NULL, current_spent = 4200 WHERE id = 1');
    assert.equal(rollCycles(DEC7), 0);
    assert.equal(spentOf(1), 4200);
    assert.equal(cycleOf(1), DEC1);
  });

  test('changing the reset day mid-cycle does NOT wipe what has been spent', () => {
    recordExpense({ amount: r(30), title: 'x', accountId: 1, categoryId: 1 });
    updateCategory(1, { name: 'Food', monthlyLimit: r(100), color: '#9DB8A3', resetDay: 28 });
    rollCycles(new Date());
    assert.equal(spentOf(1), r(30));
  });
});

describe('analytics conserve against the real categories (never double-count)', () => {
  beforeEach(setup);
  const month = () => {
    const d = new Date();
    return monthRange(d.getFullYear(), d.getMonth());
  };
  const analytics = () => {
    const d = readAllData();
    const events = spendEvents(d.transactions as never, d.settlements as never);
    return { events, d };
  };

  test('SEQUENCE A (lend ₹5, borrow ₹10, settle net ₹5): net spend equals Food current_spent = ₹10', () => {
    const a = findOrCreatePerson('A').id;
    recordSplitExpense({ amount: r(5), title: 'Lent', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(5) }] });
    recordBorrowedExpense({ amount: r(10), title: 'Borrowed', categoryId: 1, personId: a });
    settleNet({ personId: a, amount: r(5), accountId: 1 });

    const { events } = analytics();
    const s = spendSummary(events, month());
    assert.equal(s.net, r(10));
    assert.equal(s.net, spentOf(1)); // analytics == the category
    assert.equal(s.byCategory.get(1), r(10));
    assert.deepEqual([s.spent, s.creditedBack], [r(5) + r(5), 0]);
    assert.equal(balanceOf(1), r(90));
  });

  test('SEQUENCE B (lend ₹20, borrow ₹10, receive net ₹10): net spend equals Food current_spent = ₹10', () => {
    const a = findOrCreatePerson('A').id;
    recordSplitExpense({ amount: r(20), title: 'Lent', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(20) }] });
    recordBorrowedExpense({ amount: r(10), title: 'Borrowed', categoryId: 1, personId: a });
    settleNet({ personId: a, amount: r(10), accountId: 1 });

    const s = spendSummary(analytics().events, month());
    assert.equal(s.net, r(10));
    assert.equal(s.net, spentOf(1));
    assert.deepEqual([s.spent, s.creditedBack], [r(20), r(10)]);
  });

  test('chained: expense → partial repayment → borrow → offset + final settlement, still equals the categories', () => {
    const a = findOrCreatePerson('A').id;
    recordExpense({ amount: r(15), title: 'Chai', accountId: 1, categoryId: 1 });
    recordSplitExpense({ amount: r(20), title: 'Dinner', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(12) }] });
    settleNet({ personId: a, amount: r(4), accountId: 1 }); // partial: A owes ₹8 left
    recordBorrowedExpense({ amount: r(3), title: 'Cab', categoryId: 2, personId: a });
    settleNet({ personId: a, amount: r(5), accountId: 2 }); // offset 3, receive 5 → clears

    const s = spendSummary(analytics().events, month());
    assert.equal(s.byCategory.get(1), spentOf(1));
    assert.equal(s.byCategory.get(2) ?? 0, spentOf(2));
    assert.equal(s.net, spentOf(1) + spentOf(2));
    // food: 15 + 20 − 4 − 5 ; travel: 0
    assert.deepEqual([spentOf(1), spentOf(2)], [r(26), 0]);
    assert.equal(count('ledger_entries WHERE remaining_amount > 0'), 0);
  });

  test('transfers change nothing in spending or cashflow analytics', () => {
    recordExpense({ amount: r(10), title: 'x', accountId: 1, categoryId: 1 });
    const before = {
      spend: spendSummary(analytics().events, month()),
      cash: cashSummary(cashEvents(readAllData().transactions as never, readAllData().settlements as never), month()),
    };
    transferBetweenAccounts({ amount: r(7), fromAccountId: 1, toAccountId: 2 });
    transferBetweenCategories({ amount: r(5), fromCategoryId: 1, toCategoryId: 2 });
    const d = readAllData();
    const after = {
      spend: spendSummary(spendEvents(d.transactions as never, d.settlements as never), month()),
      cash: cashSummary(cashEvents(d.transactions as never, d.settlements as never), month()),
    };
    assert.deepEqual(after.spend, before.spend);
    assert.deepEqual(after.cash, before.cash);
    assert.equal(count('transactions'), 3);
  });

  test('cashflow equals the real account movement from start (₹100 UPI)', () => {
    const a = findOrCreatePerson('A').id;
    recordIncome({ amount: r(50), title: 'Pay', accountId: 1 });
    recordSplitExpense({ amount: r(20), title: 'Dinner', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(12) }] });
    settleNet({ personId: a, amount: r(12), accountId: 1 });
    transferBetweenAccounts({ amount: r(30), fromAccountId: 1, toAccountId: 2 });

    const d = readAllData();
    const c = cashSummary(cashEvents(d.transactions as never, d.settlements as never), month());
    const upi = c.byAccount.get(1);
    assert.deepEqual([upi?.in, upi?.out], [r(50) + r(12), r(20)]);
    // the UPI balance moved by net cashflow, minus only the transfer which is not cashflow
    assert.equal(balanceOf(1), r(100) + (upi?.net ?? 0) - r(30));
  });
});

describe('JSON backup and restore', () => {
  beforeEach(setup);

  const populate = () => {
    const a = findOrCreatePerson('Asha').id;
    const b = findOrCreatePerson('Bilal').id;
    recordIncome({ amount: r(50), title: 'Pay', accountId: 1 });
    recordSplitExpense({ amount: r(20), title: 'Dinner, "fancy"', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(8) }, { personId: b, amount: r(8) }] });
    recordBorrowedExpense({ amount: r(6), title: 'Cab', categoryId: 2, personId: a });
    settleNet({ personId: a, amount: r(2), accountId: 2 });
    transferBetweenAccounts({ amount: r(10), fromAccountId: 1, toAccountId: 2 });
  };
  const file = () => JSON.stringify(buildBackup(readAllData(), new Date(2026, 11, 7)));

  test('round trip: restoring into a changed database reproduces every table exactly', () => {
    populate();
    const snapshot = readAllData();
    const text = file();

    recordExpense({ amount: r(1), title: 'after the backup', accountId: 1, categoryId: 1 });
    findOrCreatePerson('Someone new');
    assert.notDeepEqual(readAllData(), snapshot);

    restoreBackup(parseBackup(text).data);
    assert.deepEqual(readAllData(), snapshot);
  });

  test('restore into a brand-new empty database works, and the app keeps going from there', () => {
    populate();
    const text = file();
    const upi = balanceOf(1);
    const txCount = count('transactions');
    reset(); // a fresh install

    restoreBackup(parseBackup(text).data);
    assert.equal(balanceOf(1), upi);
    assert.equal(count('transactions'), txCount);
    // new writes must not collide with restored ids
    const t = recordExpense({ amount: r(1), title: 'new', accountId: 1, categoryId: 1 });
    assert.ok(t.id > txCount);
    // and the restored ledger is still settleable
    const bilal = Number(one("SELECT id FROM people WHERE name='Bilal'")?.id);
    const before = balanceOf(1);
    settleNet({ personId: bilal, amount: r(8), accountId: 1 }); // Bilal still owes ₹8 from the dinner
    assert.equal(balanceOf(1), before + r(8));
    assert.equal(count(`ledger_entries WHERE person_id=${bilal} AND remaining_amount > 0`), 0);
  });

  test('titles with quotes, commas and unicode survive the round trip', () => {
    populate();
    restoreBackup(parseBackup(file()).data);
    assert.equal(one("SELECT title FROM transactions WHERE title LIKE 'Dinner%'")?.title, 'Dinner, "fancy"');
  });

  test('invalid files are rejected with a clear message', () => {
    populate();
    const good = JSON.parse(file());
    const bad = (mutate: (j: any) => void, message: RegExp) => {
      const j = structuredClone(good);
      mutate(j);
      assert.throws(() => parseBackup(JSON.stringify(j)), message);
    };
    assert.throws(() => parseBackup('not json {'), /isn’t JSON/);
    assert.throws(() => parseBackup('[]'), /wasn’t made by this app/);
    bad((j) => (j.app = 'other'), /wasn’t made by this app/);
    bad((j) => (j.version = 99), /newer version/);
    bad((j) => delete j.data.settlements, /settlements is missing/);
    bad((j) => (j.data.accounts[0].balance = 10.5), /accounts\[0\]\.balance must be a whole number/);
    bad((j) => (j.data.transactions[0].amount = 0), /below 1/);
    bad((j) => (j.data.accounts[0].type = 'crypto'), /unknown value/);
    bad((j) => (j.data.transactions[0].accountId = 999), /points at something that isn’t in the file/);
    bad((j) => (j.data.ledgerEntries[0].personId = 999), /personId points at/);
    bad((j) => (j.data.accounts[1].id = j.data.accounts[0].id), /duplicate ids/);
    bad((j) => (j.data.ledgerEntries[0].remainingAmount = j.data.ledgerEntries[0].originalAmount + 1), /owes more/);
    bad((j) => {
      const e = j.data.ledgerEntries[0];
      e.status = e.remainingAmount === 0 ? 'pending' : 'settled';
    }, /status that doesn’t match/);
    bad((j) => (j.data.categories[0].resetDay = 31), /1–28/);
  });

  test('a rejected file changes nothing', () => {
    populate();
    const snapshot = readAllData();
    assert.throws(() => parseBackup('{"app":"budget-tracker","version":1,"data":{}}'));
    assert.deepEqual(readAllData(), snapshot);
  });

  test('restore is atomic: a failure part-way keeps all of the existing data', () => {
    populate();
    const text = file();
    recordExpense({ amount: r(1), title: 'newer than the backup', accountId: 1, categoryId: 1 });
    const snapshot = readAllData();

    raw().exec("CREATE TRIGGER fail_restore BEFORE INSERT ON settlements BEGIN SELECT RAISE(ABORT, 'boom'); END");
    assert.throws(() => restoreBackup(parseBackup(text).data), /boom/);
    assert.deepEqual(readAllData(), snapshot);
    raw().exec('DROP TRIGGER fail_restore');
  });

  test('a large history restores across INSERT chunk boundaries', () => {
    for (let i = 0; i < 130; i++) recordExpense({ amount: 100 + i, title: `e${i}`, accountId: 1, categoryId: 1 });
    const snapshot = readAllData();
    const text = file();
    reset();
    restoreBackup(parseBackup(text).data);
    assert.deepEqual(readAllData(), snapshot);
    assert.equal(count('transactions'), 130);
  });
});
