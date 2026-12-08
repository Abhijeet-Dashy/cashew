/**
 * Streams, optional limits, account spend tracking and backups of the new data — against the
 * REAL services and the migrated SQLite schema.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';

import { accountSpendEvents, cashEvents, cashSummary, spendEvents, spendSummary } from '../lib/analytics.ts';
import { buildBackup, parseBackup } from '../lib/backup.ts';
import { monthRange } from '../lib/cycle.ts';
import { impactRows } from '../lib/impact.ts';
import { streamProgress, streamStatus } from '../lib/streams.ts';
import {
  createAccount,
  createCategory,
  createInitialSetup,
  createStream,
  deleteStream,
  findOrCreatePerson,
  readAllData,
  receiveStream,
  recordBorrowedExpense,
  recordExpense,
  recordIncome,
  recordSplitExpense,
  restoreBackup,
  rollCycles,
  settleNet,
  transferBetweenAccounts,
  transferBetweenCategories,
  updateAccount,
  updateCategory,
  updateStream,
} from './services';

type Raw = { prepare(sql: string): { all(): Record<string, unknown>[] }; exec(sql: string): void };
const raw = () => (globalThis as unknown as { __testDb: Raw }).__testDb;
const r = (n: number) => n * 100;
const rows = (sql: string) => raw().prepare(sql).all().map((x) => ({ ...x }));
const one = (sql: string) => rows(sql)[0];
const balanceOf = (id: number) => Number(one(`SELECT balance FROM accounts WHERE id=${id}`)?.balance);
const monthSpentOf = (id: number) => Number(one(`SELECT current_month_spent AS s FROM accounts WHERE id=${id}`)?.s);
const spentOf = (id: number) => Number(one(`SELECT current_spent AS s FROM categories WHERE id=${id}`)?.s);
const count = (table: string) => Number(one(`SELECT COUNT(*) AS n FROM ${table}`)?.n);
const at = (y: number, m1: number, d: number, h = 12) => new Date(y, m1 - 1, d, h);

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

const SBI = 1;
const HDFC = 2;
const FOOD = 1;

function setup() {
  reset();
  createInitialSetup({
    accounts: [
      { name: 'SBI', type: 'bank', balance: r(2000) },
      { name: 'HDFC', type: 'bank', balance: r(500) },
    ],
    categories: [
      { name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3' },
      { name: 'Misc', monthlyLimit: null, color: '#B3A7D6' }, // no limit
    ],
  });
}

describe('1-tap "Received"', () => {
  beforeEach(setup);
  const NOW = at(2026, 12, 7, 10);
  const internship = () => createStream({ name: 'Internship', amount: r(5000), targetAccountId: SBI, recurrence: 'recurring', expectedDay: 5, color: '#9DB8A3' });
  const freelance = () => createStream({ name: 'Freelance', amount: r(10000), targetAccountId: HDFC, recurrence: 'one_time', color: '#B3A7D6' });

  test('recurring: credits ONLY the target account with the exact amount, snapshot ₹2,000 → ₹7,000', () => {
    const s = internship();
    const tx = receiveStream(s.id, NOW);

    assert.equal(balanceOf(SBI), r(7000));
    assert.equal(balanceOf(HDFC), r(500)); // untouched
    assert.deepEqual(
      [tx.type, tx.amount, tx.title, tx.accountId, tx.streamId, tx.accountBalanceBefore, tx.accountBalanceAfter, tx.timestamp],
      ['income', r(5000), 'Internship', SBI, s.id, r(2000), r(7000), NOW.getTime()],
    );
    assert.equal(tx.categoryId, null); // income never touches a category
    assert.deepEqual([tx.categoryRemainingBefore, tx.categoryRemainingAfter], [null, null]);
    assert.deepEqual([spentOf(FOOD), spentOf(2)], [0, 0]);

    const after = one(`SELECT last_received_at AS l, is_completed AS c FROM streams WHERE id=${s.id}`);
    assert.deepEqual([after?.l, after?.c], [NOW.getTime(), 0]); // recurring never completes
    assert.equal(count('transactions'), 1);

    // the Impact Toast text: "SBI: ₹2,000 → ₹7,000"
    const rowsShown = impactRows(tx, { account: (id) => (id === SBI ? 'SBI' : 'HDFC'), category: () => undefined });
    assert.deepEqual(rowsShown, [{ kind: 'account', label: 'SBI', before: r(2000), after: r(7000), suffix: '' }]);
  });

  test('recurring: shows "received this month", can be paid twice, and resets next month', () => {
    const s = internship();
    const asStatus = (now: Date) => {
      const row = one(`SELECT recurrence, is_completed AS c, last_received_at AS l FROM streams WHERE id=${s.id}`);
      return streamStatus({ recurrence: row?.recurrence as 'recurring', isCompleted: !!row?.c, lastReceivedAt: row?.l as number | null }, now);
    };
    assert.equal(asStatus(NOW), 'due');
    receiveStream(s.id, NOW);
    assert.equal(asStatus(at(2026, 12, 31, 23)), 'received');

    receiveStream(s.id, at(2026, 12, 20)); // paid twice
    assert.equal(balanceOf(SBI), r(12000));
    assert.equal(count('transactions'), 2);

    assert.equal(asStatus(at(2027, 1, 1, 0)), 'due'); // a new month: due again, automatically
    receiveStream(s.id, at(2027, 1, 5));
    assert.equal(balanceOf(SBI), r(17000));
  });

  test('one-time: credits HDFC ₹500 → ₹10,500 once, completes, and a second tap changes nothing', () => {
    const s = freelance();
    const tx = receiveStream(s.id, NOW);
    assert.deepEqual([balanceOf(HDFC), balanceOf(SBI)], [r(10500), r(2000)]);
    assert.deepEqual([tx.accountBalanceBefore, tx.accountBalanceAfter, tx.accountId], [r(500), r(10500), HDFC]);
    assert.equal(one(`SELECT is_completed AS c FROM streams WHERE id=${s.id}`)?.c, 1);

    assert.throws(() => receiveStream(s.id, NOW), /already been received/);
    assert.deepEqual([balanceOf(HDFC), count('transactions')], [r(10500), 1]);
  });

  test('atomic: a failure on the last write rolls back the balance, the stream and the transaction', () => {
    const s = freelance();
    raw().exec("CREATE TRIGGER fail_income BEFORE INSERT ON transactions WHEN NEW.type = 'income' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    assert.throws(() => receiveStream(s.id, NOW), /boom/);
    assert.equal(balanceOf(HDFC), r(500));
    assert.deepEqual({ ...one(`SELECT last_received_at AS l, is_completed AS c FROM streams WHERE id=${s.id}`) }, { l: null, c: 0 });
    assert.equal(count('transactions'), 0);

    raw().exec('DROP TRIGGER fail_income');
    receiveStream(s.id, NOW); // and it works once the fault is gone
    assert.equal(balanceOf(HDFC), r(10500));
  });

  test('unknown stream is a clean error that writes nothing', () => {
    assert.throws(() => receiveStream(999, NOW), /no longer exists/);
    assert.equal(count('transactions'), 0);
  });

  test('editing the target account changes where the next receipt lands', () => {
    const s = internship();
    updateStream(s.id, { name: 'Internship', amount: r(6000), targetAccountId: HDFC, recurrence: 'recurring', expectedDay: 5, color: '#9DB8A3' });
    receiveStream(s.id, NOW);
    assert.deepEqual([balanceOf(SBI), balanceOf(HDFC)], [r(2000), r(6500)]);
  });

  test('turning a finished one-time stream into a recurring one reopens it', () => {
    const s = freelance();
    receiveStream(s.id, NOW);
    updateStream(s.id, { name: 'Freelance', amount: r(10000), targetAccountId: HDFC, recurrence: 'recurring', color: '#B3A7D6' });
    assert.equal(one(`SELECT is_completed AS c FROM streams WHERE id=${s.id}`)?.c, 0);
    assert.doesNotThrow(() => receiveStream(s.id, at(2027, 1, 3)));
  });

  test('deleting a stream keeps the income it produced', () => {
    const s = internship();
    receiveStream(s.id, NOW);
    deleteStream(s.id);
    assert.equal(count('streams'), 0);
    assert.deepEqual({ ...one('SELECT stream_id AS s, amount FROM transactions') }, { s: null, amount: r(5000) });
    assert.equal(balanceOf(SBI), r(7000));
  });

  test('stream input is validated, and the target account must exist', () => {
    const ok = { name: 'Pay', amount: r(100), targetAccountId: SBI, recurrence: 'recurring' as const, color: '#fff' };
    assert.throws(() => createStream({ ...ok, amount: 0 }), /positive/);
    assert.throws(() => createStream({ ...ok, name: ' ' }), /name/);
    assert.throws(() => createStream({ ...ok, expectedDay: 40 }), /1 and 31/);
    assert.throws(() => createStream({ ...ok, targetAccountId: 99 }), /account no longer exists/);
    assert.equal(count('streams'), 0);
  });

  test('stream income is cashflow income — never spending', () => {
    const s = internship();
    receiveStream(s.id, NOW);
    const d = readAllData();
    const range = monthRange(2026, 11);
    const cash = cashSummary(cashEvents(d.transactions as never, d.settlements as never), range);
    assert.deepEqual([cash.income, cash.moneyIn, cash.moneyOut], [r(5000), r(5000), 0]);
    assert.equal(spendSummary(spendEvents(d.transactions as never, d.settlements as never), range).net, 0);
  });
});

describe('optional limits end to end', () => {
  beforeEach(setup);

  test('spending on an unlimited category is tracked, snapshots have no "left", and nothing is NaN', () => {
    const t = recordExpense({ amount: r(250), title: 'Misc stuff', accountId: SBI, categoryId: 2 });
    assert.equal(spentOf(2), r(250));
    assert.deepEqual([t.categoryRemainingBefore, t.categoryRemainingAfter], [null, null]);
    assert.deepEqual([t.accountBalanceBefore, t.accountBalanceAfter], [r(2000), r(1750)]);
    // analytics still count it
    const d = readAllData();
    const s = spendSummary(spendEvents(d.transactions as never, d.settlements as never), { start: 0, end: Date.now() + 1e9 });
    assert.equal(s.byCategory.get(2), r(250));
    assert.equal(rows('SELECT monthly_limit AS l FROM categories WHERE id=2')[0]?.l, null);
  });

  test('a lent split on an unlimited category: repayment credits spend and cash, analytics stay exact', () => {
    const a = findOrCreatePerson('A').id;
    recordSplitExpense({ amount: r(100), title: 'Dinner', accountId: SBI, categoryId: 2, shares: [{ personId: a, amount: r(60) }] });
    assert.deepEqual([balanceOf(SBI), spentOf(2)], [r(1900), r(100)]);
    const t = settleNet({ personId: a, amount: r(60), accountId: SBI });
    assert.deepEqual([balanceOf(SBI), spentOf(2)], [r(1960), r(40)]);
    assert.deepEqual([t.categoryId, t.categoryRemainingBefore, t.categoryRemainingAfter], [2, null, null]);
    const d = readAllData();
    const s = spendSummary(spendEvents(d.transactions as never, d.settlements as never), { start: 0, end: Date.now() + 1e9 });
    assert.equal(s.net, spentOf(2)); // analytics == the category even with no limit
  });

  test('category limits can be set, removed and validated', () => {
    updateCategory(2, { name: 'Misc', monthlyLimit: r(800), color: '#B3A7D6' });
    assert.equal(one('SELECT monthly_limit AS l FROM categories WHERE id=2')?.l, r(800));
    updateCategory(2, { name: 'Misc', monthlyLimit: null, color: '#B3A7D6' });
    assert.equal(one('SELECT monthly_limit AS l FROM categories WHERE id=2')?.l, null);
    assert.throws(() => updateCategory(2, { name: 'Misc', monthlyLimit: 0, color: '#fff' }), /above zero/);
    assert.throws(() => updateCategory(2, { name: 'Misc', monthlyLimit: -5, color: '#fff' }), /above zero/);
    assert.throws(() => createCategory({ name: 'X', monthlyLimit: 1.5, color: '#fff' }), /above zero/);
    assert.equal(createCategory({ name: 'Y', monthlyLimit: null, color: '#fff' }).monthlyLimit, null);
  });

  test('moving budget needs limits on both categories, and writes nothing otherwise', () => {
    assert.throws(() => transferBetweenCategories({ amount: r(10), fromCategoryId: FOOD, toCategoryId: 2 }), /monthly limit/);
    assert.throws(() => transferBetweenCategories({ amount: r(10), fromCategoryId: 2, toCategoryId: FOOD }), /monthly limit/);
    assert.equal(count('transactions'), 0);
    assert.equal(one('SELECT monthly_limit AS l FROM categories WHERE id=1')?.l, r(5000));
  });

  test('account limits: set at creation, edited, removed; invalid ones rejected', () => {
    const a = createAccount({ name: 'Wallet', type: 'cash', balance: r(100), monthlySpendingLimit: r(3000) });
    assert.equal(a.monthlySpendingLimit, r(3000));
    updateAccount(a.id, { name: 'Wallet', type: 'cash', monthlySpendingLimit: r(2000) });
    assert.equal(one(`SELECT monthly_spending_limit AS l FROM accounts WHERE id=${a.id}`)?.l, r(2000));
    updateAccount(a.id, { name: 'Wallet 2', type: 'cash' }); // omitted = unchanged
    assert.equal(one(`SELECT monthly_spending_limit AS l FROM accounts WHERE id=${a.id}`)?.l, r(2000));
    updateAccount(a.id, { name: 'Wallet 2', type: 'cash', monthlySpendingLimit: null });
    assert.equal(one(`SELECT monthly_spending_limit AS l FROM accounts WHERE id=${a.id}`)?.l, null);
    assert.throws(() => updateAccount(a.id, { name: 'W', type: 'cash', monthlySpendingLimit: 0 }), /above zero/);
    assert.throws(() => createAccount({ name: 'Bad', type: 'cash', balance: 0, monthlySpendingLimit: -1 }), /above zero/);
  });
});

describe('account monthly spend (current_month_spent)', () => {
  beforeEach(setup);

  test('expenses add; income and transfers do not; repayments you pay add, ones you receive reduce', () => {
    const a = findOrCreatePerson('A').id;
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: FOOD });
    assert.equal(monthSpentOf(SBI), r(100));

    recordIncome({ amount: r(900), title: 'pay', accountId: SBI });
    transferBetweenAccounts({ amount: r(300), fromAccountId: SBI, toAccountId: HDFC });
    assert.deepEqual([monthSpentOf(SBI), monthSpentOf(HDFC)], [r(100), 0]); // neither counts as spending

    recordSplitExpense({ amount: r(200), title: 'Dinner', accountId: SBI, categoryId: FOOD, shares: [{ personId: a, amount: r(120) }] });
    assert.equal(monthSpentOf(SBI), r(300)); // the full ₹200 left the account
    settleNet({ personId: a, amount: r(50), accountId: SBI }); // A pays back ₹50
    assert.equal(monthSpentOf(SBI), r(250));

    recordBorrowedExpense({ amount: r(40), title: 'Cab', categoryId: FOOD, personId: a }); // nothing moved yet
    assert.equal(monthSpentOf(SBI), r(250));
    // A still owes ₹70 and you owe ₹40: net ₹30 comes to you, settling cancels ₹40 first
    settleNet({ personId: a, amount: r(30), accountId: HDFC });
    assert.equal(monthSpentOf(HDFC), -r(30)); // received into HDFC
    assert.equal(monthSpentOf(SBI), r(250));
  });

  test('the stored counter always equals what the log says for the month', () => {
    const a = findOrCreatePerson('A').id;
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: FOOD });
    recordSplitExpense({ amount: r(200), title: 'D', accountId: HDFC, categoryId: 2, shares: [{ personId: a, amount: r(100) }] });
    settleNet({ personId: a, amount: r(60), accountId: SBI });
    recordBorrowedExpense({ amount: r(20), title: 'c', categoryId: FOOD, personId: a });
    settleNet({ personId: a, amount: r(20), accountId: HDFC });

    const d = readAllData();
    const events = accountSpendEvents(d.transactions as never, d.settlements as never);
    for (const id of [SBI, HDFC]) {
      assert.equal(monthSpentOf(id), events.filter((e) => e.accountId === id).reduce((s, e) => s + e.delta, 0), `account ${id}`);
    }
  });

  test('rolls over on the 1st; and an account that was never rolled rebuilds this month from the log', () => {
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: FOOD });
    const nowCycle = Number(one('SELECT cycle_started_at AS c FROM accounts WHERE id=1')?.c);
    assert.ok(nowCycle > 0);

    // a later month resets it, history untouched
    const nextMonth = new Date(new Date(nowCycle).getFullYear(), new Date(nowCycle).getMonth() + 1, 2, 9);
    assert.ok(rollCycles(nextMonth) >= 2); // both accounts (and Food's cycle) rolled
    assert.deepEqual([monthSpentOf(SBI), count('transactions')], [0, 1]);

    // an upgraded database: counter 0, cycle null → rebuilt from the log for the current month
    raw().exec('UPDATE accounts SET cycle_started_at = NULL, current_month_spent = 0');
    rollCycles(new Date());
    assert.equal(monthSpentOf(SBI), r(100));
    assert.equal(monthSpentOf(HDFC), 0);
  });
});

describe('backup & restore with streams, categories and account limits', () => {
  beforeEach(setup);

  const populate = () => {
    const a = findOrCreatePerson('Asha').id;
    updateAccount(SBI, { name: 'SBI', type: 'bank', monthlySpendingLimit: r(4000) });
    const s1 = createStream({ name: 'Internship', amount: r(5000), targetAccountId: SBI, recurrence: 'recurring', expectedDay: 5, color: '#9DB8A3' });
    createStream({ name: 'Freelance', amount: r(10000), targetAccountId: HDFC, recurrence: 'one_time', color: '#B3A7D6' });
    receiveStream(s1.id, at(2026, 12, 7));
    recordExpense({ amount: r(70), title: 'Misc, "stuff"', accountId: SBI, categoryId: 2 });
    recordSplitExpense({ amount: r(100), title: 'Dinner', accountId: SBI, categoryId: FOOD, shares: [{ personId: a, amount: r(50) }] });
  };

  test('round trip reproduces every table exactly, including streams and the income→stream link', () => {
    populate();
    const snapshot = readAllData();
    assert.equal(snapshot.streams.length, 2);
    const text = JSON.stringify(buildBackup(snapshot));
    recordExpense({ amount: r(1), title: 'later', accountId: SBI, categoryId: FOOD });
    restoreBackup(parseBackup(text).data);
    assert.deepEqual(readAllData(), snapshot);
    assert.equal(Number(one("SELECT COUNT(*) AS n FROM transactions WHERE stream_id IS NOT NULL")?.n), 1);
  });

  test('restoring into a fresh install keeps receiving streams and spending working', () => {
    populate();
    const text = JSON.stringify(buildBackup(readAllData()));
    reset();
    restoreBackup(parseBackup(text).data);
    receiveStream(1, at(2027, 1, 5));
    assert.equal(balanceOf(SBI), r(2000) + r(5000) - r(70) - r(100) + r(5000));
  });

  test('a version-1 backup (buckets, no streams) still restores into the new shape', () => {
    // exactly what the previous release exported
    const v1 = {
      app: 'budget-tracker',
      version: 1,
      exportedAt: '2026-12-06T10:00:00.000Z',
      data: {
        accounts: [{ id: 1, name: 'UPI', type: 'bank', balance: r(1040), icon: 'bank', createdAt: 1 }],
        buckets: [
          { id: 1, name: 'Food', monthlyLimit: r(500), currentSpent: r(200), resetDay: 1, cycleStartedAt: 5, color: '#9DB8A3', icon: 'utensils' },
          { id: 2, name: 'Misc', monthlyLimit: 0, currentSpent: 0, resetDay: 1, cycleStartedAt: null, color: '#B3A7D6', icon: 'tag' },
        ],
        people: [{ id: 1, name: 'Asha', note: null }],
        transactions: [
          { id: 1, type: 'expense', amount: r(200), userShareAmount: r(125), title: 'Dinner', accountId: 1, toAccountId: null, bucketId: 1, toBucketId: null,
            accountBalanceBefore: r(1240), accountBalanceAfter: r(1040), bucketRemainingBefore: r(500), bucketRemainingAfter: r(300), timestamp: 10, isSplit: true },
        ],
        ledgerEntries: [{ id: 1, transactionId: 1, personId: 1, originBucketId: 1, direction: 'lent', originalAmount: r(75), remainingAmount: r(45), status: 'partial', createdAt: 11 }],
        settlements: [{ id: 1, ledgerEntryId: 1, personId: 1, amount: r(30), accountId: 1, bucketId: 1, accountBalanceBefore: r(1040), accountBalanceAfter: r(1070),
          bucketRemainingBefore: r(300), bucketRemainingAfter: r(330), timestamp: 12 }],
      },
    };
    const parsed = parseBackup(JSON.stringify(v1));
    restoreBackup(parsed.data);

    assert.equal(balanceOf(1), r(1040));
    assert.equal(spentOf(1), r(200));
    assert.equal(one('SELECT monthly_limit AS l FROM categories WHERE id=2')?.l, null); // 0 meant "no limit"
    assert.deepEqual({ ...one('SELECT category_id AS c, category_remaining_before AS rb, category_remaining_after AS ra, stream_id AS s FROM transactions') }, { c: 1, rb: r(500), ra: r(300), s: null });
    assert.equal(one('SELECT origin_category_id AS c FROM ledger_entries')?.c, 1);
    assert.deepEqual({ ...one('SELECT category_id AS c, amount FROM settlements') }, { c: 1, amount: r(30) });
    assert.equal(count('streams'), 0);
    assert.deepEqual({ ...one('SELECT monthly_spending_limit AS l, current_month_spent AS s FROM accounts') }, { l: null, s: 0 });
    // and the restored ledger still settles
    settleNet({ personId: 1, amount: r(45), accountId: 1 });
    assert.equal(balanceOf(1), r(1085));
  });

  test('stream rows are validated: bad target account, bad recurrence, bad day, dangling stream link', () => {
    populate();
    const good = JSON.parse(JSON.stringify(buildBackup(readAllData())));
    const bad = (mutate: (j: any) => void, message: RegExp) => {
      const j = structuredClone(good);
      mutate(j);
      assert.throws(() => parseBackup(JSON.stringify(j)), message);
    };
    bad((j) => (j.data.streams[0].targetAccountId = 99), /targetAccountId points at/);
    bad((j) => (j.data.streams[0].recurrence = 'weekly'), /unknown value/);
    bad((j) => (j.data.streams[0].expectedDay = 40), /1–31/);
    bad((j) => (j.data.streams[0].amount = 0), /below 1/);
    bad((j) => (j.data.transactions.find((t: any) => t.streamId !== null).streamId = 99), /streamId points at/);
    bad((j) => delete j.data.streams, /streams is missing/);
    bad((j) => (j.data.accounts[0].monthlySpendingLimit = 0), /below 1/);
  });
});

describe('spending from a stream', () => {
  beforeEach(setup);
  const NOW = at(2026, 12, 7, 10);
  const mk = () => createStream({ name: 'Internship', amount: r(5000), targetAccountId: SBI, recurrence: 'recurring', expectedDay: 5, color: '#9DB8A3' });
  const progress = (id: number, now: Date) => {
    const d = readAllData();
    const stream = d.streams.find((s) => s.id === id) as never as Parameters<typeof streamProgress>[0];
    return streamProgress(stream, d.transactions as never, now);
  };

  test('tagging an expense moves the account and category exactly like any expense; only the stream link is new', () => {
    const s = mk();
    receiveStream(s.id, NOW); // SBI ₹7,000
    const plain = recordExpense({ amount: r(1200), title: 'Plain', accountId: SBI, categoryId: FOOD, timestamp: at(2026, 12, 8).getTime() });
    const tagged = recordExpense({ amount: r(1200), title: 'Tagged', accountId: SBI, categoryId: FOOD, streamId: s.id, timestamp: at(2026, 12, 9).getTime() });

    assert.equal(plain.streamId, null);
    assert.equal(tagged.streamId, s.id);
    assert.equal(balanceOf(SBI), r(7000) - 2 * r(1200)); // two ordinary deductions, no extra from tagging
    assert.equal(spentOf(FOOD), 2 * r(1200));
    assert.equal(monthSpentOf(SBI), 2 * r(1200));
    assert.deepEqual([tagged.accountBalanceBefore, tagged.accountBalanceAfter], [r(5800), r(4600)]);
  });

  test('progress reflects the spend: ₹1,200 of ₹5,000, received 7 Dec, ends 5 Jan', () => {
    const s = mk();
    receiveStream(s.id, NOW);
    recordExpense({ amount: r(1200), title: 'Books', accountId: SBI, categoryId: FOOD, streamId: s.id, timestamp: at(2026, 12, 9).getTime() });
    recordExpense({ amount: r(300), title: 'Not from the stream', accountId: SBI, categoryId: FOOD, timestamp: at(2026, 12, 9).getTime() });

    const p = progress(s.id, at(2026, 12, 10));
    assert.deepEqual([p.spent, p.total, p.fraction, p.over], [r(1200), r(5000), 0.24, false]);
    assert.equal(p.receivedAt, NOW.getTime());
    assert.deepEqual([p.endDate?.getFullYear(), p.endDate?.getMonth(), p.endDate?.getDate()], [2027, 0, 5]);

    // next month the bar starts again
    assert.equal(progress(s.id, at(2027, 1, 2)).spent, 0);
  });

  test('income and expenses tied to a stream never mix: only expenses are "spent"', () => {
    const s = mk();
    receiveStream(s.id, NOW);
    receiveStream(s.id, at(2026, 12, 20)); // paid again
    const p = progress(s.id, at(2026, 12, 21));
    assert.deepEqual([p.spent, p.total], [0, r(10000)]);
  });

  test('an unknown stream is rejected and nothing is written', () => {
    assert.throws(() => recordExpense({ amount: r(10), title: 'x', accountId: SBI, categoryId: FOOD, streamId: 99 }), /stream no longer exists/);
    assert.deepEqual([balanceOf(SBI), spentOf(FOOD), count('transactions')], [r(2000), 0, 0]);
  });

  test('deleting the stream keeps the expense, with its link cleared', () => {
    const s = mk();
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: FOOD, streamId: s.id });
    deleteStream(s.id);
    assert.deepEqual({ ...one('SELECT stream_id AS s, amount FROM transactions') }, { s: null, amount: r(100) });
    assert.equal(balanceOf(SBI), r(1900));
  });

  test('tagging does not change analytics: the spend still lands in its category and account', () => {
    const s = mk();
    recordExpense({ amount: r(1200), title: 'Books', accountId: SBI, categoryId: FOOD, streamId: s.id, timestamp: at(2026, 12, 9).getTime() });
    const d = readAllData();
    const range = monthRange(2026, 11);
    const sp = spendSummary(spendEvents(d.transactions as never, d.settlements as never), range);
    assert.equal(sp.byCategory.get(FOOD), r(1200));
    assert.equal(sp.net, spentOf(FOOD));
  });

  test('a stream-tagged expense survives a backup round trip', () => {
    const s = mk();
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: FOOD, streamId: s.id });
    const snapshot = readAllData();
    const text = JSON.stringify(buildBackup(snapshot));
    reset();
    restoreBackup(parseBackup(text).data);
    assert.deepEqual(readAllData(), snapshot);
    assert.equal(Number(one('SELECT COUNT(*) AS n FROM transactions WHERE stream_id IS NOT NULL')?.n), 1);
  });
});
