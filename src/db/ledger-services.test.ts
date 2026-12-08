/**
 * End-to-end tests for splits, lent/borrowed and settlements, replaying the spec's
 * scenarios against the REAL services + Drizzle + migration SQL (see test/register.mjs).
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';

import {
  createInitialSetup,
  findOrCreatePerson,
  recordBorrowedExpense,
  recordExpense,
  recordSplitExpense,
  settleLedger,
  settleNet,
} from './services';
import { personBalances } from '../lib/ledger.ts';
import { useBudgetStore } from '@/store/budget-store';

type Raw = {
  prepare(sql: string): { all(): Record<string, unknown>[]; get(): Record<string, unknown> | undefined };
  exec(sql: string): void;
};
const raw = () => (globalThis as unknown as { __testDb: Raw }).__testDb;
const r = (n: number) => n * 100;

const rows = (sql: string) => raw().prepare(sql).all().map((x) => ({ ...x }));
const one = (sql: string) => rows(sql)[0];
const balanceOf = (id: number) => Number(one(`SELECT balance FROM accounts WHERE id=${id}`)?.balance);
const spentOf = (id: number) => Number(one(`SELECT current_spent AS s FROM categories WHERE id=${id}`)?.s);
const entry = (id: number) => one(`SELECT remaining_amount AS rem, original_amount AS orig, status, direction, origin_category_id AS category FROM ledger_entries WHERE id=${id}`);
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

describe('splits, lent & borrowed', () => {
  // accounts: UPI=1 ₹12,400 · Cash=2 ₹500   categories: Food=1 ₹5,000 · Travel=2 ₹2,000
  let a: number; // Friend A
  let b: number; // Friend B

  beforeEach(() => {
    reset();
    createInitialSetup({
      accounts: [
        { name: 'UPI', type: 'bank', balance: r(12400) },
        { name: 'Cash', type: 'cash', balance: r(500) },
      ],
      categories: [
        { name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3' },
        { name: 'Travel', monthlyLimit: r(2000), color: '#B3A7D6' },
      ],
    });
    a = findOrCreatePerson('Asha').id;
    b = findOrCreatePerson('Bilal').id;
  });

  test('people are de-duplicated case-insensitively and names are tidied', () => {
    assert.equal(findOrCreatePerson('  asha ').id, a);
    assert.equal(findOrCreatePerson('ASHA').id, a);
    assert.equal(findOrCreatePerson('Mary   Jane').name, 'Mary Jane');
    assert.equal(count('people'), 3);
    assert.throws(() => findOrCreatePerson('   '), /name/);
  });

  test('SPEC: ₹2,000 dinner — account AND category drop by the full amount, friends owe their shares', () => {
    const t = recordSplitExpense({
      amount: r(2000),
      title: 'Dinner',
      accountId: 1,
      categoryId: 1,
      shares: [{ personId: a, amount: r(750) }, { personId: b, amount: r(750) }],
    });

    assert.equal(balanceOf(1), r(10400)); // UPI full ₹2,000 out
    assert.equal(spentOf(1), r(2000)); // Food full ₹2,000, not just the user's ₹500
    assert.equal(t.isSplit, true);
    assert.equal(t.amount, r(2000));
    assert.equal(t.userShareAmount, r(500));
    assert.equal(t.accountBalanceBefore, r(12400));
    assert.equal(t.accountBalanceAfter, r(10400));
    assert.equal(t.categoryRemainingBefore, r(5000));
    assert.equal(t.categoryRemainingAfter, r(3000));

    const ledger = rows('SELECT * FROM ledger_entries ORDER BY id');
    assert.equal(ledger.length, 2);
    for (const e of ledger) {
      assert.equal(e.direction, 'lent');
      assert.equal(e.original_amount, r(750));
      assert.equal(e.remaining_amount, r(750));
      assert.equal(e.status, 'pending');
      assert.equal(e.origin_category_id, 1); // linked to Food for the later credit-back
      assert.equal(e.transaction_id, t.id);
    }
  });

  test('SPEC: Friend A repays ₹300 of ₹750 — owed drops to ₹450, UPI +₹300, Food credited back', () => {
    recordSplitExpense({
      amount: r(2000), title: 'Dinner', accountId: 1, categoryId: 1,
      shares: [{ personId: a, amount: r(750) }, { personId: b, amount: r(750) }],
    });

    const s = settleLedger({ personId: a, direction: 'lent', amount: r(300), accountId: 1 });

    assert.deepEqual(entry(1), { rem: r(450), orig: r(750), status: 'partial', direction: 'lent', category: 1 });
    assert.equal(entry(2)?.rem, r(750)); // Friend B untouched
    assert.equal(balanceOf(1), r(10700));
    assert.equal(spentOf(1), r(1700)); // restored remaining: ₹3,000 → ₹3,300 left

    assert.equal(s.type, 'settlement');
    assert.equal(s.title, 'Asha paid you back');
    assert.equal(s.accountBalanceBefore, r(10400));
    assert.equal(s.accountBalanceAfter, r(10700));
    assert.equal(s.categoryId, 1);
    assert.equal(s.categoryRemainingBefore, r(3000));
    assert.equal(s.categoryRemainingAfter, r(3300));

    const st = rows('SELECT * FROM settlements');
    assert.equal(st.length, 1);
    assert.equal(st[0]?.amount, r(300));
    assert.equal(st[0]?.category_id, 1);
    assert.equal(st[0]?.account_balance_after, r(10700));
  });

  test('settling the remainder marks the entry settled; over-paying is refused and writes nothing', () => {
    recordSplitExpense({ amount: r(2000), title: 'Dinner', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(750) }] });
    settleLedger({ personId: a, direction: 'lent', amount: r(300), accountId: 1 });

    const before = { bal: balanceOf(1), spent: spentOf(1), settlements: count('settlements'), txs: count('transactions') };
    assert.throws(() => settleLedger({ personId: a, direction: 'lent', amount: r(451), accountId: 1 }), /more than what’s owed/);
    assert.deepEqual({ bal: balanceOf(1), spent: spentOf(1), settlements: count('settlements'), txs: count('transactions') }, before);

    settleLedger({ personId: a, direction: 'lent', amount: r(450), accountId: 1 });
    assert.equal(entry(1)?.status, 'settled');
    assert.equal(entry(1)?.rem, 0);
    assert.throws(() => settleLedger({ personId: a, direction: 'lent', amount: 100, accountId: 1 }), /Nothing is owed/);
  });

  test('repayment can credit a different category and a different account', () => {
    recordSplitExpense({ amount: r(1000), title: 'Cab + dinner', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(400) }] });
    settleLedger({ personId: a, direction: 'lent', amount: r(400), accountId: 2, categoryOverrideId: 2 });

    assert.equal(balanceOf(2), r(900)); // cash received
    assert.equal(balanceOf(1), r(11400)); // UPI unchanged by the repayment
    assert.equal(spentOf(1), r(1000)); // origin Food NOT credited
    assert.equal(spentOf(2), -r(400)); // Travel credited
  });

  test('CASH BASIS: borrowing ₹400 moves NOTHING — only a borrowed entry is logged, remembering the category', () => {
    const t = recordBorrowedExpense({ amount: r(400), title: 'Lunch (Bilal paid)', categoryId: 1, personId: b });

    assert.equal(balanceOf(1), r(12400));
    assert.equal(balanceOf(2), r(500));
    assert.equal(spentOf(1), 0); // the category is untouched too
    assert.equal(t.accountId, null);
    assert.equal(t.accountBalanceBefore, null);
    assert.equal(t.categoryRemainingBefore, null); // nothing changed, so no Before → After
    assert.equal(t.categoryRemainingAfter, null);
    assert.deepEqual(entry(1), { rem: r(400), orig: r(400), status: 'pending', direction: 'borrowed', category: 1 });
  });

  test('CASH BASIS: repaying a borrowed ₹400 deducts the account AND the category together, snapshotting both', () => {
    recordBorrowedExpense({ amount: r(400), title: 'Lunch', categoryId: 1, personId: b });

    const s = settleLedger({ personId: b, direction: 'borrowed', amount: r(400), accountId: 1 });

    assert.equal(balanceOf(1), r(12000));
    assert.equal(spentOf(1), r(400)); // Food is charged now, at repayment
    assert.equal(entry(1)?.status, 'settled');
    assert.equal(s.title, 'Paid Bilal back');
    assert.deepEqual(
      [s.accountBalanceBefore, s.accountBalanceAfter, s.categoryId, s.categoryRemainingBefore, s.categoryRemainingAfter],
      [r(12400), r(12000), 1, r(5000), r(4600)],
    );
    assert.equal(one('SELECT category_id AS b FROM settlements')?.b, 1);
  });

  test('a borrowed repayment can be charged to a different category', () => {
    recordBorrowedExpense({ amount: r(400), title: 'Lunch', categoryId: 1, personId: b });
    settleLedger({ personId: b, direction: 'borrowed', amount: r(400), accountId: 1, categoryOverrideId: 2 });
    assert.deepEqual([spentOf(1), spentOf(2)], [0, r(400)]);
  });

  test('a partial repayment is spread across entries oldest-first', () => {
    recordSplitExpense({ amount: r(1000), title: 'One', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(300) }] });
    recordSplitExpense({ amount: r(1000), title: 'Two', accountId: 1, categoryId: 2, shares: [{ personId: a, amount: r(300) }] });

    const s = settleLedger({ personId: a, direction: 'lent', amount: r(450), accountId: 1 });

    assert.deepEqual([entry(1)?.rem, entry(1)?.status], [0, 'settled']);
    assert.deepEqual([entry(2)?.rem, entry(2)?.status], [r(150), 'partial']);
    assert.equal(count('settlements'), 2); // one row per entry touched…
    assert.equal(count('transactions'), 3); // …but a single settlement transaction (2 splits + 1)
    assert.equal(spentOf(1), r(700)); // Food credited ₹300
    assert.equal(spentOf(2), r(850)); // Travel credited ₹150
    assert.equal(s.categoryId, null, 'two origin categories → no single category in the summary');
    assert.equal(s.accountBalanceBefore, r(10400));
    assert.equal(s.accountBalanceAfter, r(10850));
  });

  test('entry-level settle only touches that entry', () => {
    recordSplitExpense({ amount: r(1000), title: 'One', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(300) }] });
    recordSplitExpense({ amount: r(1000), title: 'Two', accountId: 1, categoryId: 2, shares: [{ personId: a, amount: r(300) }] });
    settleLedger({ personId: a, direction: 'lent', amount: r(100), accountId: 1, entryId: 2 });
    assert.equal(entry(1)?.rem, r(300));
    assert.equal(entry(2)?.rem, r(200));
  });

  test('lent and borrowed with the same person are settled independently', () => {
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(400) }] });
    recordBorrowedExpense({ amount: r(150), title: 'Chai', categoryId: 1, personId: a });
    assert.throws(() => settleLedger({ personId: a, direction: 'borrowed', amount: r(200), accountId: 1 }), /more than what’s owed/);
    settleLedger({ personId: a, direction: 'borrowed', amount: r(150), accountId: 1 });
    assert.equal(entry(1)?.rem, r(400)); // the lent entry is untouched
    assert.equal(entry(2)?.status, 'settled');
  });

  test('settlement is atomic: a failure on the LAST write rolls back ledger, settlements, account and category', () => {
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(400) }] });
    const snapshot = () => ({ bal: balanceOf(1), spent: spentOf(1), rem: entry(1)?.rem, status: entry(1)?.status, settlements: count('settlements'), txs: count('transactions') });
    const before = snapshot();

    // The settlement transaction row is inserted last, after the ledger entry, the settlements
    // row, the account balance and the category have all been written. Make that insert abort.
    raw().exec("CREATE TRIGGER fail_settlement BEFORE INSERT ON transactions WHEN NEW.type = 'settlement' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    assert.throws(() => settleLedger({ personId: a, direction: 'lent', amount: r(100), accountId: 1 }), /boom/);
    assert.deepEqual(snapshot(), before);

    // and the same call succeeds once the fault is gone, proving the rollback left a clean state
    raw().exec('DROP TRIGGER fail_settlement');
    settleLedger({ personId: a, direction: 'lent', amount: r(100), accountId: 1 });
    assert.equal(entry(1)?.rem, r(300));
  });

  test('unknown account on settle is a clean error and writes nothing', () => {
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(400) }] });
    assert.throws(() => settleLedger({ personId: a, direction: 'lent', amount: r(100), accountId: 99 }), /account no longer exists/);
    assert.equal(count('settlements'), 0);
    assert.equal(entry(1)?.rem, r(400));
  });
  test('split validation: shares above the bill, unknown people and unknown categories write nothing', () => {
    const before = { txs: count('transactions'), ledger: count('ledger_entries'), bal: balanceOf(1), spent: spentOf(1) };
    assert.throws(() => recordSplitExpense({ amount: r(100), title: 'x', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(101) }] }), /more than the total/);
    assert.throws(() => recordSplitExpense({ amount: r(100), title: 'x', accountId: 1, categoryId: 1, shares: [{ personId: 999, amount: r(10) }] }), /person no longer exists/);
    assert.throws(() => recordSplitExpense({ amount: r(100), title: 'x', accountId: 1, categoryId: 99, shares: [{ personId: a, amount: r(10) }] }), /category no longer exists/);
    assert.deepEqual({ txs: count('transactions'), ledger: count('ledger_entries'), bal: balanceOf(1), spent: spentOf(1) }, before);
  });

  test('a split where the user fully lends (their share is 0) is allowed', () => {
    const t = recordSplitExpense({ amount: r(600), title: 'Treat', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(300) }, { personId: b, amount: r(300) }] });
    assert.equal(t.userShareAmount, 0);
    assert.equal(spentOf(1), r(600));
  });

  test('a late failure inside a split rolls back the account, category and transaction', () => {
    // Make the ledger INSERT fail after the account, category and transaction rows were written.
    raw().exec('PRAGMA foreign_keys = OFF');
    raw().exec('DROP TABLE ledger_entries');
    raw().exec('PRAGMA foreign_keys = ON');
    const before = { bal: balanceOf(1), spent: spentOf(1), txs: count('transactions') };
    assert.throws(() => recordSplitExpense({ amount: r(500), title: 'x', accountId: 1, categoryId: 1, shares: [{ personId: a, amount: r(200) }] }));
    assert.deepEqual({ bal: balanceOf(1), spent: spentOf(1), txs: count('transactions') }, before);
  });

  test('a plain expense is unaffected by the ledger (no entries, isSplit false)', () => {
    const t = recordExpense({ amount: r(100), title: 'Chai', accountId: 1, categoryId: 1 });
    assert.equal(t.isSplit, false);
    assert.equal(t.userShareAmount, null);
    assert.equal(count('ledger_entries'), 0);
  });
});

describe('net settlement with cross lent/borrowed entries (pure cash basis)', () => {
  // UPI ₹100 · Food ₹100 limit, one friend A
  let a: number;
  const UPI = 1;
  const FOOD = 1;
  const remainingOf = (categoryId: number) => r(100) - spentOf(categoryId);
  const openByDirection = (direction: string) =>
    Number(one(`SELECT COALESCE(SUM(remaining_amount),0) AS n FROM ledger_entries WHERE person_id=${a} AND direction='${direction}'`)?.n);
  const lend = (amount: number) =>
    recordSplitExpense({ amount, title: 'Lent', accountId: UPI, categoryId: FOOD, shares: [{ personId: a, amount }] });
  const borrow = (amount: number) => recordBorrowedExpense({ amount, title: 'Borrowed', categoryId: FOOD, personId: a });

  /** Reads through the Zustand store after a refresh, exactly like the UI does after a write. */
  const viaStore = () => {
    useBudgetStore.getState().refresh();
    const s = useBudgetStore.getState();
    const food = s.categories.find((x) => x.id === FOOD);
    return {
      upi: s.accounts.find((x) => x.id === UPI)?.balance,
      foodSpent: food?.currentSpent,
      foodLeft: (food?.monthlyLimit ?? 0) - (food?.currentSpent ?? 0),
    };
  };
  const assertCleared = () => {
    const entries = useBudgetStore.getState().ledgerEntries;
    assert.deepEqual(personBalances(entries).get(a), { owesYou: 0, youOwe: 0, net: 0 });
    assert.equal(entries.filter((e) => e.remainingAmount > 0).length, 0);
    assert.ok(entries.every((e) => e.status === 'settled'));
  };

  beforeEach(() => {
    reset();
    createInitialSetup({
      accounts: [{ name: 'UPI', type: 'bank', balance: r(100) }],
      categories: [{ name: 'Food', monthlyLimit: r(100), color: '#9DB8A3' }],
    });
    a = findOrCreatePerson('A').id;
  });

  test('SEQUENCE A: lend ₹5 → borrow ₹10 → settle net ₹5 to A  ⇒  UPI ₹90, Food ₹90 left, A net 0', () => {
    lend(r(5));
    assert.deepEqual(viaStore(), { upi: r(95), foodSpent: r(5), foodLeft: r(95) });
    assert.equal(useBudgetStore.getState().ledgerEntries.find((e) => e.direction === 'lent')?.originCategoryId, FOOD);

    borrow(r(10)); // nothing moves
    assert.deepEqual(viaStore(), { upi: r(95), foodSpent: r(5), foodLeft: r(95) });
    assert.equal(useBudgetStore.getState().ledgerEntries.find((e) => e.direction === 'borrowed')?.originCategoryId, FOOD);
    assert.equal(openByDirection('lent') - openByDirection('borrowed'), -r(5)); // I owe A ₹5

    const t = settleNet({ personId: a, amount: r(5), accountId: UPI });
    assert.deepEqual(viaStore(), { upi: r(90), foodSpent: r(10), foodLeft: r(90) });
    assertCleared();

    // Impact Toast snapshot: UPI ₹95 → ₹90 and Food ₹95 → ₹90 left (account and category together)
    assert.equal(t.title, 'Paid A back · ₹5 evened out');
    assert.deepEqual(
      [t.amount, t.accountBalanceBefore, t.accountBalanceAfter, t.categoryId, t.categoryRemainingBefore, t.categoryRemainingAfter],
      [r(5), r(95), r(90), FOOD, r(95), r(90)],
    );
    assert.equal(count('transactions'), 3); // lent expense + borrowed entry + one settlement
  });

  test('SEQUENCE B: lend ₹20 → borrow ₹10 → receive net ₹10 from A  ⇒  UPI ₹90, Food ₹90 left, A net 0', () => {
    lend(r(20));
    assert.deepEqual(viaStore(), { upi: r(80), foodSpent: r(20), foodLeft: r(80) });
    borrow(r(10));
    assert.deepEqual(viaStore(), { upi: r(80), foodSpent: r(20), foodLeft: r(80) });
    assert.equal(openByDirection('lent') - openByDirection('borrowed'), r(10)); // A owes me ₹10

    const t = settleNet({ personId: a, amount: r(10), accountId: UPI });
    assert.deepEqual(viaStore(), { upi: r(90), foodSpent: r(10), foodLeft: r(90) });
    assertCleared();
    assert.deepEqual(
      [t.title, t.accountBalanceBefore, t.accountBalanceAfter, t.categoryRemainingBefore, t.categoryRemainingAfter],
      ['A paid you back · ₹10 evened out', r(80), r(90), r(80), r(90)],
    );
  });

  test('the cross-offset step is ledger-only: the settlement rows show no cash and no category for it', () => {
    lend(r(5));
    borrow(r(10));
    settleNet({ personId: a, amount: r(5), accountId: UPI });

    const rowsOut = rows('SELECT ledger_entry_id AS e, amount, category_id AS category, account_balance_before AS b, account_balance_after AS af FROM settlements ORDER BY id');
    assert.deepEqual(rowsOut, [
      { e: 1, amount: r(5), category: null, b: r(95), af: r(95) }, // lent side of the offset
      { e: 2, amount: r(5), category: null, b: r(95), af: r(95) }, // borrowed side of the offset
      { e: 2, amount: r(5), category: 1, b: r(95), af: r(90) }, // the cash repayment: account AND Food
    ]);
    assert.equal(Number(one('SELECT SUM(amount) AS n FROM settlements WHERE ledger_entry_id=2')?.n), r(10));
  });

  test('entries that cancel exactly are cleared with NO account change and NO category change', () => {
    lend(r(5));
    borrow(r(5));
    const before = { upi: balanceOf(UPI), food: spentOf(FOOD) };

    const t = settleNet({ personId: a, amount: 0, accountId: UPI });
    assert.deepEqual({ upi: balanceOf(UPI), food: spentOf(FOOD) }, before);
    viaStore();
    assertCleared();
    assert.equal(t.title, 'Evened out with A');
    assert.equal(t.amount, r(5));
    assert.equal(t.accountBalanceBefore, t.accountBalanceAfter);
    assert.equal(t.categoryId, null);
  });

  test('a partial net payment leaves only the remainder open and charges just the cash paid', () => {
    lend(r(5));
    borrow(r(10));
    settleNet({ personId: a, amount: r(2), accountId: UPI });
    assert.equal(openByDirection('lent'), 0);
    assert.equal(openByDirection('borrowed'), r(3)); // owe ₹5 → paid ₹2 → ₹3 left
    assert.equal(entry(2)?.status, 'partial');
    assert.deepEqual([balanceOf(UPI), remainingOf(FOOD)], [r(93), r(93)]); // 95 − 2 on both
  });

  test('settling one person leaves everyone else alone', () => {
    const c = findOrCreatePerson('C').id;
    lend(r(5));
    borrow(r(10));
    recordBorrowedExpense({ amount: r(7), title: 'Tea', categoryId: FOOD, personId: c });
    settleNet({ personId: a, amount: r(5), accountId: UPI });
    assert.deepEqual([balanceOf(UPI), spentOf(FOOD)], [r(90), r(10)]);
    assert.equal(Number(one(`SELECT remaining_amount AS n FROM ledger_entries WHERE person_id=${c}`)?.n), r(7));
  });

  test('order does not matter: borrowed first, identical timestamps — still UPI ₹90, Food ₹90', () => {
    borrow(r(10));
    lend(r(5));
    raw().exec('UPDATE ledger_entries SET created_at = 1000');
    settleNet({ personId: a, amount: r(5), accountId: UPI });
    assert.deepEqual([balanceOf(UPI), remainingOf(FOOD)], [r(90), r(90)]);
  });

  test('over-paying the net rolls back with nothing written', () => {
    lend(r(5));
    borrow(r(10));
    assert.throws(() => settleNet({ personId: a, amount: r(6), accountId: UPI }), /more than what’s owed/);
    assert.deepEqual([balanceOf(UPI), remainingOf(FOOD), entry(1)?.rem, entry(2)?.rem, count('settlements')], [r(95), r(95), r(5), r(10), 0]);
  });

  test('a late failure rolls back the offset, entries, account and category together', () => {
    lend(r(5));
    borrow(r(10));
    raw().exec("CREATE TRIGGER fail_settlement BEFORE INSERT ON transactions WHEN NEW.type = 'settlement' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    assert.throws(() => settleNet({ personId: a, amount: r(5), accountId: UPI }), /boom/);
    assert.deepEqual([balanceOf(UPI), remainingOf(FOOD), entry(1)?.rem, entry(2)?.rem, count('settlements')], [r(95), r(95), r(5), r(10), 0]);
    raw().exec('DROP TRIGGER fail_settlement');
    settleNet({ personId: a, amount: r(5), accountId: UPI });
    assert.deepEqual([balanceOf(UPI), remainingOf(FOOD)], [r(90), r(90)]);
  });
});
