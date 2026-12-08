/**
 * Pre-release tweaks against the REAL services and migrated SQLite schema (foreign keys ON):
 * the "Hide account total" setting, Source → Source transfers, and the source shown on a transaction.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, test } from 'vitest';

import { FinanceError } from '@/lib/accounting';
import { applyFilter, summarize } from '@/lib/activity-months';
import { accountSpendEvents, cashEvents, spendEvents, spendSummary } from '@/lib/analytics';
import { buildBackup, parseBackup } from '@/lib/backup';
import { impactRows } from '@/lib/impact';
import { accountItems, allowanceItems, safeToSpend } from '@/lib/safe-to-spend';
import { DEFAULT_SETTINGS } from '@/lib/settings';
import { streamProgress } from '@/lib/streams';
import { findSource, streamTransferLabel, transferKind } from '@/lib/transfers';
import { useSettingsStore } from '@/store/settings';

import type { Account, Category, Transaction } from './schema';
import {
  createInitialSetup,
  createStream,
  deleteCategory,
  deleteStream,
  loadSettings,
  readAllData,
  receiveStream,
  recordExpense,
  recordIncome,
  resetAllData,
  restoreBackup,
  transferBetweenAccounts,
  transferBetweenCategories,
  transferBetweenStreams,
  updateSettings,
  updateStream,
} from './services';
import { count, one, r, raw, resetDb, rows } from './test-db';

const SBI = 1;
const CASH = 2;
const FOOD = 1;
const TRAVEL = 2;
const INTERNSHIP = 1;
const FREELANCE = 2;

const NOW = new Date(2026, 11, 8, 12, 0, 0);
const at = (day: number, month0 = 11) => new Date(2026, month0, day, 10).getTime();

const stream = (name: string, amount: number, targetAccountId: number) => ({
  name, amount, targetAccountId, recurrence: 'recurring' as const, expectedDay: 5, color: '#9DB8A3',
});

function seed() {
  createInitialSetup({
    accounts: [{ name: 'SBI', type: 'bank', balance: r(10000) }, { name: 'Cash', type: 'cash', balance: r(500) }],
    categories: [
      { name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3' },
      { name: 'Travel', monthlyLimit: r(2000), color: '#8DA8C7' },
    ],
  });
  createStream(stream('Internship', r(10000), SBI));
  createStream(stream('Freelance', r(4000), CASH));
}

const amounts = () => rows('SELECT amount FROM streams ORDER BY id').map((x) => x.amount);
const money = () => ({
  accounts: rows('SELECT balance, current_month_spent FROM accounts ORDER BY id'),
  categories: rows('SELECT monthly_limit, current_spent FROM categories ORDER BY id'),
});
const allTx = () => readAllData().transactions as unknown as Transaction[];
const streamRowsData = () => readAllData().streams as unknown as { id: number; name: string }[];
const nameOf = (id: number) => streamRowsData().find((s) => s.id === id)?.name;
const backupJson = () => JSON.parse(JSON.stringify(buildBackup(readAllData())));

const move = (amount: number, timestamp = at(7)) =>
  transferBetweenStreams({ amount, fromStreamId: INTERNSHIP, toStreamId: FREELANCE, timestamp });

describe('"Hide account total" setting', () => {
  beforeEach(() => {
    resetDb();
    seed();
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, loaded: false });
  });

  test('defaults to off, in code and in the migrated row', () => {
    expect(DEFAULT_SETTINGS.hideAccountTotal).toBe(false);
    expect(loadSettings().hideAccountTotal).toBe(false);
    expect(one('SELECT hide_account_total FROM app_settings')).toEqual({ hide_account_total: 0 });
  });

  test('persists on and off through the store, and survives a reload', () => {
    useSettingsStore.getState().update({ hideAccountTotal: true });
    expect(one('SELECT hide_account_total FROM app_settings')).toEqual({ hide_account_total: 1 });
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } });
    useSettingsStore.getState().reload();
    expect(useSettingsStore.getState().settings.hideAccountTotal).toBe(true);

    useSettingsStore.getState().update({ hideAccountTotal: false });
    expect(loadSettings().hideAccountTotal).toBe(false);
  });

  test('a non-boolean is rejected and nothing changes', () => {
    expect(() => updateSettings({ hideAccountTotal: 'yes' as never })).toThrow(FinanceError);
    expect(loadSettings().hideAccountTotal).toBe(false);
  });

  test('round-trips through JSON backup and restore', () => {
    updateSettings({ hideAccountTotal: true });
    const parsed = parseBackup(JSON.stringify(backupJson()));
    resetAllData();
    expect(loadSettings().hideAccountTotal).toBe(false);
    restoreBackup(parsed.data);
    expect(loadSettings().hideAccountTotal).toBe(true);
  });

  test('an older backup without the field restores as off, keeping its other settings', () => {
    updateSettings({ displayName: 'Asha', hideAccountTotal: true });
    const old = backupJson();
    old.version = 5;
    delete old.data.appSettings.hideAccountTotal;
    restoreBackup(parseBackup(JSON.stringify(old)).data);
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, displayName: 'Asha' });
  });
});

describe('Source → Source transfers', () => {
  beforeEach(() => {
    resetDb();
    seed();
  });

  test('moves the allocation and logs one transfer with both stream links and snapshots', () => {
    const tx = move(r(2500));
    expect(amounts()).toEqual([r(7500), r(6500)]);
    expect(count('transactions')).toBe(1);
    expect(tx).toMatchObject({
      type: 'transfer', amount: r(2500), title: 'Internship → Freelance', timestamp: at(7),
      fromStreamId: INTERNSHIP, toStreamId: FREELANCE,
      fromStreamAmountBefore: r(10000), fromStreamAmountAfter: r(7500),
      toStreamAmountBefore: r(4000), toStreamAmountAfter: r(6500),
      accountId: null, toAccountId: null, categoryId: null, toCategoryId: null, streamId: null,
      accountBalanceBefore: null, accountBalanceAfter: null,
    });
  });

  test('never touches an account balance, account month spend or category', () => {
    recordExpense({ amount: r(120), title: 'Tea', accountId: SBI, categoryId: FOOD, timestamp: at(6) });
    const before = money();
    move(r(2500));
    expect(money()).toEqual(before);
    expect(before.accounts).toEqual([
      { balance: r(9880), current_month_spent: r(120) },
      { balance: r(500), current_month_spent: 0 },
    ]);
  });

  test('rejects the same stream, bad amounts, draining the source and missing streams, writing nothing', () => {
    const same = () => transferBetweenStreams({ amount: r(1), fromStreamId: INTERNSHIP, toStreamId: INTERNSHIP });
    expect(same).toThrow(/two different sources/);
    for (const bad of [0, -r(5), 1.5]) expect(() => move(bad)).toThrow(FinanceError);
    // a stream must keep something: a ₹0 allocation can't be received, edited or restored from backup
    expect(() => move(r(10000))).toThrow(/less than/);
    expect(() => move(r(10001))).toThrow(/less than/);
    expect(() => transferBetweenStreams({ amount: r(1), fromStreamId: INTERNSHIP, toStreamId: 99 })).toThrow(/no longer exists/);
    expect(() => transferBetweenStreams({ amount: r(1), fromStreamId: 99, toStreamId: FREELANCE })).toThrow(/no longer exists/);
    expect(amounts()).toEqual([r(10000), r(4000)]);
    expect(count('transactions')).toBe(0);
  });

  test('all but one paisa can be moved, and the result still backs up and restores', () => {
    move(r(10000) - 1);
    expect(amounts()).toEqual([1, r(14000) - 1]);
    expect(() => parseBackup(JSON.stringify(backupJson()))).not.toThrow();
  });

  test('is atomic: if logging the transfer fails, neither stream changes', () => {
    raw().exec("CREATE TRIGGER boom BEFORE INSERT ON transactions BEGIN SELECT RAISE(ABORT, 'boom'); END");
    expect(() => move(r(2500))).toThrow();
    expect(amounts()).toEqual([r(10000), r(4000)]);
    expect(count('transactions')).toBe(0);
  });

  test('adds 0 to monthly inflow, outflow, net, category spend and Safe to Spend', () => {
    recordIncome({ amount: r(1000), title: 'Gift', accountId: SBI, timestamp: at(2) });
    recordExpense({ amount: r(300), title: 'Lunch', accountId: SBI, categoryId: FOOD, timestamp: at(3) });
    const month = { start: new Date(2026, 11, 1).getTime(), end: new Date(2027, 0, 1).getTime() };
    const figures = () => {
      const { accounts, categories } = readAllData() as unknown as { accounts: Account[]; categories: Category[] };
      return {
        summary: summarize(allTx()),
        spend: spendSummary(spendEvents(allTx(), []), month),
        cash: cashEvents(allTx(), []),
        accountSpend: accountSpendEvents(allTx(), []),
        safe: safeToSpend(allowanceItems(categories), accountItems(accounts, 1), accounts.reduce((sum, a) => sum + a.balance, 0), NOW),
      };
    };
    const before = figures();
    expect(before.summary).toEqual({ inflow: r(1000), outflow: r(300), net: r(700) });
    expect(before.spend.net).toBe(r(300));

    move(r(2500));
    expect(figures()).toEqual(before);
    expect(summarize(applyFilter(allTx(), 'transfer'))).toEqual({ inflow: 0, outflow: 0, net: 0 });
    expect(applyFilter(allTx(), 'transfer')).toHaveLength(1);
  });

  test('the saved Before → After rows replay both streams, even after later edits', () => {
    const tx = move(r(2500));
    updateStream(INTERNSHIP, stream('Stipend', r(20000), SBI));
    const names = { account: () => undefined, category: () => undefined, stream: nameOf };
    expect(impactRows(tx, names)).toEqual([
      { kind: 'stream', label: 'Stipend', before: r(10000), after: r(7500), suffix: '' },
      { kind: 'stream', label: 'Freelance', before: r(4000), after: r(6500), suffix: '' },
    ]);
  });

  test('chained transfers and receipts keep exact amounts and never create money', () => {
    move(r(2500));
    transferBetweenStreams({ amount: r(500), fromStreamId: FREELANCE, toStreamId: INTERNSHIP, timestamp: at(7) });
    expect(amounts()).toEqual([r(8000), r(6000)]);
    receiveStream(INTERNSHIP, NOW);
    expect(one('SELECT balance FROM accounts WHERE id=1')).toEqual({ balance: r(18000) });
    move(r(1000), at(9));
    expect(amounts()).toEqual([r(7000), r(7000)]);
    expect(Number(one('SELECT SUM(amount) AS n FROM streams')?.n)).toBe(r(14000));
    expect(one('SELECT balance FROM accounts WHERE id=2')).toEqual({ balance: r(500) });
  });
});

describe('Source transfers on the stream cards', () => {
  beforeEach(() => {
    resetDb();
    seed();
  });

  const progress = (id: number) => {
    const s = (readAllData().streams as unknown as Parameters<typeof streamProgress>[0][]).find((x) => x.id === id)!;
    return streamProgress(s, allTx(), NOW);
  };

  test('before the money arrives, the totals are the new allocations', () => {
    move(r(2500));
    expect(progress(INTERNSHIP).total).toBe(r(7500));
    expect(progress(FREELANCE).total).toBe(r(6500));
  });

  test('after the money arrives, a transfer still moves the totals', () => {
    receiveStream(INTERNSHIP, new Date(at(5)));
    recordExpense({ amount: r(1000), title: 'Rent', accountId: SBI, categoryId: FOOD, streamId: INTERNSHIP, timestamp: at(6) });
    move(r(2500));
    expect(progress(INTERNSHIP)).toMatchObject({ total: r(7500), spent: r(1000) });
    expect(progress(FREELANCE)).toMatchObject({ total: r(6500), spent: 0 });
  });

  test('a transfer made before the receipt is not counted twice', () => {
    move(r(2500), at(4));
    receiveStream(INTERNSHIP, new Date(at(5))); // credits the new ₹7,500
    expect(progress(INTERNSHIP).total).toBe(r(7500));
  });

  test("last month's transfer does not touch this month's received total", () => {
    move(r(2500), at(20, 10));
    receiveStream(INTERNSHIP, new Date(at(5)));
    expect(progress(INTERNSHIP).total).toBe(r(7500));
  });
});

describe('source names on a transaction', () => {
  beforeEach(() => {
    resetDb();
    seed();
  });

  test('follow a rename, for tagged income/expense and for source transfers', () => {
    const spend = recordExpense({ amount: r(50), title: 'Tea', accountId: SBI, categoryId: FOOD, streamId: INTERNSHIP });
    const transfer = move(r(100));
    updateStream(INTERNSHIP, stream('Stipend', r(9900), SBI));
    expect(findSource(streamRowsData(), spend.streamId)?.name).toBe('Stipend');
    expect(streamTransferLabel(transfer, nameOf)).toBe('Stipend → Freelance');
  });

  test('an untagged transaction has no source', () => {
    const tx = recordIncome({ amount: r(5), title: 'Gift', accountId: SBI });
    expect(findSource(streamRowsData(), tx.streamId)).toBeNull();
    expect(findSource(streamRowsData(), 99)).toBeNull();
  });

  test('deleting a stream clears the link, keeps the row readable as a source transfer', () => {
    move(r(100));
    deleteStream(INTERNSHIP);
    const [row] = allTx();
    expect(row).toMatchObject({ fromStreamId: null, toStreamId: FREELANCE, amount: r(100) });
    expect(transferKind(row!)).toBe('sources');
    expect(streamTransferLabel(row!, nameOf)).toBe('None → Freelance');
    deleteStream(FREELANCE);
    const [bare] = allTx();
    expect(transferKind(bare!)).toBe('sources');
    expect(streamTransferLabel(bare!, nameOf)).toBe('None → None');
  });

  test('account transfers and historical category transfers are still told apart', () => {
    const acct = transferBetweenAccounts({ amount: r(10), fromAccountId: SBI, toAccountId: CASH });
    const cat = transferBetweenCategories({ amount: r(10), fromCategoryId: FOOD, toCategoryId: TRAVEL });
    expect(transferKind(acct)).toBe('accounts');
    expect(transferKind(cat)).toBe('categories');
    deleteCategory(FOOD);
    deleteCategory(TRAVEL);
    const old = allTx()[1]!;
    expect(transferKind(old)).toBe('categories');
  });
});

describe('source transfers in JSON backup & restore', () => {
  beforeEach(() => {
    resetDb();
    seed();
    move(r(2500));
  });

  test('round trip keeps the stream links, snapshots and amounts', () => {
    const before = readAllData();
    const parsed = parseBackup(JSON.stringify(backupJson()));
    resetAllData();
    restoreBackup(parsed.data);
    expect(readAllData()).toEqual(before);
    expect(amounts()).toEqual([r(7500), r(6500)]);
  });

  test('an older backup without the new transaction fields restores with them empty', () => {
    const old = backupJson();
    old.version = 5;
    for (const t of old.data.transactions) {
      for (const k of ['fromStreamId', 'toStreamId', 'fromStreamAmountBefore', 'fromStreamAmountAfter', 'toStreamAmountBefore', 'toStreamAmountAfter']) delete t[k];
    }
    restoreBackup(parseBackup(JSON.stringify(old)).data);
    expect(one('SELECT from_stream_id, to_stream_id, amount FROM transactions')).toEqual({ from_stream_id: null, to_stream_id: null, amount: r(2500) });
  });

  test('a link to a stream that is not in the file is rejected', () => {
    for (const field of ['fromStreamId', 'toStreamId']) {
      const bad = backupJson();
      bad.data.transactions[0][field] = 99;
      expect(() => parseBackup(JSON.stringify(bad))).toThrow(/valid backup/);
    }
  });
});

describe('migration 0006 on a database that already holds data', () => {
  const dir = new URL('../../drizzle/', import.meta.url);
  const apply = (db: DatabaseSync, only: (f: string) => boolean) => {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql') && only(f)).sort()) {
      for (const stmt of readFileSync(new URL(file, dir), 'utf8').split('--> statement-breakpoint')) db.exec(stmt);
    }
  };

  test('adds the columns without changing anything, with ON DELETE SET NULL links', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    apply(db, (f) => f < '0006');
    db.exec(`
      UPDATE app_settings SET display_name = 'Asha', show_impact_toast = 0;
      INSERT INTO accounts (name, type, balance) VALUES ('SBI','bank',700000);
      INSERT INTO streams (name, amount, target_account_id, recurrence, color) VALUES ('A', 500000, 1, 'recurring', '#fff'), ('B', 100, 1, 'recurring', '#fff');
      INSERT INTO transactions (type, amount, title, account_id, stream_id) VALUES ('income', 500000, 'A', 1, 1);
    `);

    apply(db, (f) => f.startsWith('0006'));

    const get = (sql: string) => ({ ...db.prepare(sql).get() });
    expect(get('SELECT display_name, show_impact_toast, hide_account_total FROM app_settings')).toEqual({ display_name: 'Asha', show_impact_toast: 0, hide_account_total: 0 });
    expect(get('SELECT amount, account_id, stream_id, from_stream_id, to_stream_id, from_stream_amount_before FROM transactions')).toEqual({
      amount: 500000, account_id: 1, stream_id: 1, from_stream_id: null, to_stream_id: null, from_stream_amount_before: null,
    });
    expect(() => db.exec("INSERT INTO transactions (type, amount, title, from_stream_id) VALUES ('transfer', 1, 'x', 99)")).toThrow(/FOREIGN KEY/);
    db.exec("INSERT INTO transactions (type, amount, title, from_stream_id, to_stream_id) VALUES ('transfer', 1, 'x', 1, 2)");
    db.exec('DELETE FROM streams');
    expect(get("SELECT from_stream_id, to_stream_id, amount FROM transactions WHERE type = 'transfer'")).toEqual({ from_stream_id: null, to_stream_id: null, amount: 1 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
