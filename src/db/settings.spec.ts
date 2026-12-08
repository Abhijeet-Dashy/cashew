/**
 * Settings persistence, the cycle-day rule, account management, and backup/restore of settings —
 * against the REAL services and the migrated SQLite schema (foreign keys ON), run with Vitest.
 */
import { beforeEach, describe, expect, test } from 'vitest';

import { FinanceError } from '@/lib/accounting';
import { BACKUP_VERSION, buildBackup, parseBackup } from '@/lib/backup';
import { DEFAULT_SETTINGS } from '@/lib/settings';
import { useSettingsStore } from '@/store/settings';

import {
  correctAccountBalance,
  createAccount,
  createCategory,
  createInitialSetup,
  createStream,
  deleteAccount,
  loadSettings,
  readAllData,
  recordExpense,
  recordIncome,
  resetAllData,
  restoreBackup,
  rollCycles,
  updateSettings,
} from './services';
import { count, one, r, resetDb, rows } from './test-db';

const balanceOf = (id: number) => Number(one(`SELECT balance FROM accounts WHERE id=${id}`)?.balance);
const settingsRow = () => one('SELECT * FROM app_settings');
const SBI = 1;
const HDFC = 2;

function seed() {
  createInitialSetup({
    accounts: [{ name: 'SBI', type: 'bank', balance: r(10000) }, { name: 'HDFC', type: 'bank', balance: r(500) }],
    categories: [{ name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3' }, { name: 'Misc', monthlyLimit: null, color: '#D6C2A0' }],
  });
}

describe('settings persistence', () => {
  beforeEach(() => {
    resetDb();
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, loaded: false });
  });

  test('a fresh database loads the safe defaults, with exactly one row', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(count('app_settings')).toBe(1);
  });

  test('a missing row is recreated with defaults instead of failing', () => {
    (globalThis as unknown as { __testDb: { exec(s: string): void } }).__testDb.exec('DELETE FROM app_settings');
    expect(count('app_settings')).toBe(0);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(count('app_settings')).toBe(1);
  });

  test('updates persist across a reload: name, reset day, surface, haptics, stack order (and the rest)', () => {
    const saved = updateSettings({
      displayName: '  Asha ', cycleResetDay: 15, surfaceTheme: 'charcoal', hapticsEnabled: false,
      stackFrontOrder: 'last', showImpactToast: false, accentColor: '#9db8a3',
    });
    const expected = {
      ...DEFAULT_SETTINGS, displayName: 'Asha', cycleResetDay: 15, surfaceTheme: 'charcoal', hapticsEnabled: false,
      stackFrontOrder: 'last', showImpactToast: false, accentColor: '#9DB8A3',
    };
    expect(saved).toEqual(expected);
    expect(loadSettings()).toEqual(expected); // re-read from SQLite
    expect(settingsRow()).toMatchObject({
      id: 1, display_name: 'Asha', cycle_reset_day: 15, surface_theme: 'charcoal', haptics_enabled: 0,
      stack_front_order: 'last', show_impact_toast: 0, accent_color: '#9DB8A3',
    });
  });

  test('a partial update leaves every other setting alone', () => {
    updateSettings({ displayName: 'Asha', surfaceTheme: 'charcoal' });
    updateSettings({ hapticsEnabled: false });
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, displayName: 'Asha', surfaceTheme: 'charcoal', hapticsEnabled: false });
  });

  test('cycleResetDay bounds: 1 and 28 are saved; 0, 29, 1.5 are rejected and nothing changes', () => {
    for (const ok of [1, 28]) expect(updateSettings({ cycleResetDay: ok }).cycleResetDay).toBe(ok);
    updateSettings({ cycleResetDay: 10 });
    for (const bad of [0, 29, 31, -3, 1.5]) {
      expect(() => updateSettings({ cycleResetDay: bad }), String(bad)).toThrow(FinanceError);
    }
    expect(loadSettings().cycleResetDay).toBe(10);
    expect(settingsRow()?.cycle_reset_day).toBe(10);
  });

  test('the database itself refuses an out-of-range day or a second row (CHECK constraints)', () => {
    const exec = (s: string) => (globalThis as unknown as { __testDb: { exec(s: string): void } }).__testDb.exec(s);
    expect(() => exec('UPDATE app_settings SET cycle_reset_day = 29')).toThrow();
    expect(() => exec('UPDATE app_settings SET cycle_reset_day = 0')).toThrow();
    expect(() => exec('INSERT INTO app_settings (id) VALUES (2)')).toThrow();
  });

  test('an invalid patch is all-or-nothing: a valid field beside a bad one is NOT saved', () => {
    expect(() => updateSettings({ displayName: 'Asha', cycleResetDay: 99 })).toThrow(FinanceError);
    expect(loadSettings().displayName).toBe(DEFAULT_SETTINGS.displayName);
  });

  test('the Zustand store writes through to SQLite, and a rejected edit changes neither', () => {
    const store = useSettingsStore.getState();
    store.load();
    expect(useSettingsStore.getState().loaded).toBe(true);
    expect(useSettingsStore.getState().settings).toEqual(DEFAULT_SETTINGS);

    useSettingsStore.getState().update({ displayName: 'Asha', stackFrontOrder: 'last' });
    expect(useSettingsStore.getState().settings).toMatchObject({ displayName: 'Asha', stackFrontOrder: 'last' });
    expect(loadSettings()).toMatchObject({ displayName: 'Asha', stackFrontOrder: 'last' });

    expect(() => useSettingsStore.getState().update({ cycleResetDay: 40 })).toThrow(FinanceError);
    expect(useSettingsStore.getState().settings.cycleResetDay).toBe(1);
    expect(loadSettings().cycleResetDay).toBe(1);

    // a restart: a brand-new read gets what was saved
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, loaded: false });
    useSettingsStore.getState().load();
    expect(useSettingsStore.getState().settings.displayName).toBe('Asha');
  });
});

describe('the reset day drives the monthly cycles', () => {
  const today = new Date();
  const day = Math.min(today.getDate(), 28); // a cycle starting on this day began no later than now

  beforeEach(() => {
    resetDb();
    seed();
  });

  test('new categories and accounts start on the configured day', () => {
    updateSettings({ cycleResetDay: 12 });
    const c = createCategory({ name: 'Pets', monthlyLimit: null, color: '#111111' });
    expect(c.resetDay).toBe(12);
    const a = createAccount({ name: 'Wallet', type: 'cash', balance: 0 });
    const start = new Date(Number(a.cycleStartedAt));
    expect(start.getDate()).toBe(12);
  });

  test('changing the day moves every category onto it WITHOUT clearing what was spent', () => {
    recordExpense({ amount: r(700), title: 'Lunch', accountId: SBI, categoryId: 1 });
    updateSettings({ cycleResetDay: day });
    expect(rows('SELECT reset_day AS d FROM categories').every((x) => x.d === day)).toBe(true);
    expect(one('SELECT current_spent AS s FROM categories WHERE id=1')?.s).toBe(r(700));
  });

  test('account cycle-to-date spend is rebuilt from the log for the new cycle', () => {
    const DAY = 86_400_000;
    recordExpense({ amount: r(300), title: 'Old', accountId: SBI, categoryId: 1, timestamp: Date.now() - 40 * DAY }); // outside any cycle
    recordExpense({ amount: r(200), title: 'Today', accountId: SBI, categoryId: 1 });
    updateSettings({ cycleResetDay: day });
    expect(one('SELECT current_month_spent AS s FROM accounts WHERE id=1')?.s).toBe(r(200)); // only this cycle's spend
    expect(one('SELECT current_month_spent AS s FROM accounts WHERE id=2')?.s).toBe(0);
  });

  test('rolling cycles reads the saved day: a cycle that started today does not reset until the next one', () => {
    updateSettings({ cycleResetDay: day });
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: 1 });
    expect(rollCycles()).toBe(0);
    expect(one('SELECT current_month_spent AS s FROM accounts WHERE id=1')?.s).toBe(r(100));
    // …but a month later it does reset
    const later = new Date(today.getFullYear(), today.getMonth() + 1, day, 12);
    expect(rollCycles(later)).toBeGreaterThan(0);
    expect(one('SELECT current_month_spent AS s FROM accounts WHERE id=1')?.s).toBe(0);
  });

  test('account cycles follow the SAVED day: the 14th is still the old cycle, the 15th starts the new one', () => {
    const y = today.getFullYear();
    const m = today.getMonth();
    const exec = (sql: string) => (globalThis as unknown as { __testDb: { exec(s: string): void } }).__testDb.exec(sql);
    exec(`UPDATE app_settings SET cycle_reset_day = 15`);
    exec(`UPDATE accounts SET cycle_started_at = ${new Date(y, m, 15).getTime()}, current_month_spent = ${r(500)}`);

    rollCycles(new Date(y, m + 1, 14, 12)); // the cycle that began on the 15th runs through the 14th
    expect(rows('SELECT current_month_spent AS s FROM accounts ORDER BY id').map((x) => x.s)).toEqual([r(500), r(500)]);

    rollCycles(new Date(y, m + 1, 15, 12)); // …and a new one starts on the 15th
    expect(rows('SELECT current_month_spent AS s FROM accounts ORDER BY id').map((x) => x.s)).toEqual([0, 0]);
    expect(Number(one('SELECT cycle_started_at AS c FROM accounts WHERE id=1')?.c)).toBe(new Date(y, m + 1, 15).getTime());
  });

  test('re-saving the same day changes nothing', () => {
    recordExpense({ amount: r(50), title: 'x', accountId: SBI, categoryId: 1 });
    updateSettings({ cycleResetDay: 1 });
    expect(one('SELECT current_spent AS s FROM categories WHERE id=1')?.s).toBe(r(50));
  });
});

describe('default Quick Add account', () => {
  beforeEach(() => {
    resetDb();
    seed();
  });

  test('can pin an existing account; pinning one that does not exist is rejected', () => {
    expect(updateSettings({ defaultAccountMode: String(HDFC) }).defaultAccountMode).toBe('2');
    expect(() => updateSettings({ defaultAccountMode: '99' })).toThrow(/no longer exists/);
    expect(loadSettings().defaultAccountMode).toBe('2');
    expect(updateSettings({ defaultAccountMode: 'last_used' }).defaultAccountMode).toBe('last_used');
  });

  test('deleting the pinned account (when allowed) puts the setting back to "last used"', () => {
    const wallet = createAccount({ name: 'Wallet', type: 'cash', balance: 0 });
    updateSettings({ defaultAccountMode: String(wallet.id) });
    deleteAccount(wallet.id);
    expect(loadSettings().defaultAccountMode).toBe('last_used');
  });
});

describe('account management', () => {
  beforeEach(() => {
    resetDb();
    seed();
  });

  test('an account with no history can be deleted', () => {
    const wallet = createAccount({ name: 'Wallet', type: 'cash', balance: r(40) });
    deleteAccount(wallet.id);
    expect(count('accounts')).toBe(2);
  });

  test('an account with transactions can NOT be deleted, with a clear message and nothing removed', () => {
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: 1 });
    expect(() => deleteAccount(SBI)).toThrow(/has transactions/);
    expect(count('accounts')).toBe(2);
    expect(count('transactions')).toBe(1);
    expect(balanceOf(SBI)).toBe(r(9900));
  });

  test('an account an income stream pays into can not be deleted either', () => {
    createStream({ name: 'Stipend', amount: r(1000), targetAccountId: HDFC, recurrence: 'recurring', expectedDay: 5, color: '#9DB8A3' });
    expect(() => deleteAccount(HDFC)).toThrow(/stream/);
    expect(count('accounts')).toBe(2);
  });

  test('deleting an unknown account is a clean error', () => {
    expect(() => deleteAccount(99)).toThrow(/no longer exists/);
  });

  test('raising a balance logs INCOME for exactly the difference', () => {
    const tx = correctAccountBalance(HDFC, r(800));
    expect(tx).toMatchObject({ type: 'income', amount: r(300), title: 'Balance correction', accountId: HDFC });
    expect([tx?.accountBalanceBefore, tx?.accountBalanceAfter]).toEqual([r(500), r(800)]);
    expect(balanceOf(HDFC)).toBe(r(800));
  });

  test('lowering a balance logs an EXPENSE in "Balance Correction" (created once, reused after)', () => {
    const a = correctAccountBalance(SBI, r(9000));
    expect(a).toMatchObject({ type: 'expense', amount: r(1000), title: 'Balance correction' });
    expect(balanceOf(SBI)).toBe(r(9000));
    const cat = one("SELECT id, icon, color, monthly_limit AS l FROM categories WHERE name='Balance Correction'");
    expect(cat).toMatchObject({ icon: 'scale-balance', color: '#78909C', l: null });
    expect(a?.categoryId).toBe(cat?.id);

    correctAccountBalance(SBI, r(8950));
    expect(count('categories')).toBe(3); // Food, Misc, Balance Correction — no duplicate
    expect(balanceOf(SBI)).toBe(r(8950));
  });

  test('a matching balance does nothing; the history always adds up to the balance', () => {
    expect(correctAccountBalance(SBI, r(10000))).toBeNull();
    expect(count('transactions')).toBe(0);
    recordIncome({ amount: r(250), title: 'Gift', accountId: SBI });
    correctAccountBalance(SBI, r(10100)); // −150
    correctAccountBalance(SBI, r(10600)); // +500
    const net = Number(one("SELECT SUM(CASE type WHEN 'income' THEN amount ELSE -amount END) AS n FROM transactions WHERE account_id=1")?.n);
    expect(r(10000) + net).toBe(balanceOf(SBI));
    expect(balanceOf(SBI)).toBe(r(10600));
  });

  test('an invalid balance is rejected without writing anything', () => {
    expect(() => correctAccountBalance(SBI, Number.NaN)).toThrow(FinanceError);
    expect(() => correctAccountBalance(99, r(1))).toThrow(/no longer exists/);
    expect(count('transactions')).toBe(0);
  });
});

describe('backup & restore carry the settings', () => {
  const custom = {
    displayName: 'Asha', cycleResetDay: 9, surfaceTheme: 'charcoal', accentColor: '#B3A7D6',
    hapticsEnabled: false, showImpactToast: false, stackFrontOrder: 'last', defaultAccountMode: '2',
    hideAccountTotal: true,
  } as const;

  beforeEach(() => {
    resetDb();
    seed();
    recordExpense({ amount: r(120), title: 'Tea', accountId: SBI, categoryId: 1 });
  });

  const roundTrip = () => parseBackup(JSON.stringify(buildBackup(readAllData())));

  test('a backup includes app_settings, alongside every other table', () => {
    updateSettings(custom);
    const file = buildBackup(readAllData());
    expect(file.version).toBe(BACKUP_VERSION);
    expect(file.data.appSettings).toEqual(custom);
    for (const t of ['accounts', 'categories', 'people', 'streams', 'transactions', 'ledgerEntries', 'settlements'] as const) {
      expect(Array.isArray(file.data[t]), t).toBe(true);
    }
  });

  test('full round trip: back up, wipe, restore → identical settings AND data', () => {
    updateSettings(custom);
    const before = readAllData();
    const parsed = roundTrip();

    resetAllData();
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(count('accounts')).toBe(0);

    restoreBackup(parsed.data);
    expect(loadSettings()).toEqual(custom);
    expect(readAllData()).toEqual(before);
    expect(balanceOf(SBI)).toBe(r(9880));
  });

  test('restore REPLACES the settings that were there', () => {
    updateSettings(custom);
    const parsed = roundTrip();
    updateSettings({ displayName: 'Someone else', cycleResetDay: 20, hapticsEnabled: true });
    restoreBackup(parsed.data);
    expect(loadSettings()).toEqual(custom);
  });

  test('an OLDER backup (no app_settings) restores cleanly, with default settings', () => {
    const file = JSON.parse(JSON.stringify(buildBackup(readAllData())));
    file.version = 3;
    delete file.data.appSettings;

    updateSettings(custom); // the phone currently has custom settings
    const parsed = parseBackup(JSON.stringify(file));
    expect(parsed.data.appSettings).toBeNull();
    expect(() => restoreBackup(parsed.data)).not.toThrow();

    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(count('accounts')).toBe(2); // …and the financial data came back intact
    expect(count('transactions')).toBe(1);
    expect(balanceOf(SBI)).toBe(r(9880));
    expect(count('app_settings')).toBe(1);
  });

  test('a version-1 (buckets-era) backup still parses and restores with default settings', () => {
    const d = readAllData();
    const v1 = {
      app: 'budget-tracker', version: 1, exportedAt: new Date().toISOString(),
      data: {
        accounts: d.accounts.map(({ monthlySpendingLimit, currentMonthSpent, cycleStartedAt, ...a }) => (void [monthlySpendingLimit, currentMonthSpent, cycleStartedAt], a)),
        buckets: d.categories.map(({ parentCategoryId, ...c }) => (void parentCategoryId, { ...c, monthlyLimit: c.monthlyLimit ?? 0 })),
        people: [],
        transactions: d.transactions.map(({ categoryId, toCategoryId, categoryRemainingBefore, categoryRemainingAfter, streamId, ...t }) => (void streamId, {
          ...t, bucketId: categoryId, toBucketId: toCategoryId, bucketRemainingBefore: categoryRemainingBefore, bucketRemainingAfter: categoryRemainingAfter,
        })),
        ledgerEntries: [], settlements: [],
      },
    };
    const parsed = parseBackup(JSON.stringify(v1));
    expect(parsed.data.appSettings).toBeNull();
    updateSettings(custom);
    restoreBackup(parsed.data);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(count('transactions')).toBe(1);
  });

  test('hand-edited or invalid settings never reject the whole file: bad fields fall back to defaults', () => {
    const file = JSON.parse(JSON.stringify(buildBackup(readAllData())));
    file.data.appSettings = { displayName: 'Asha', cycleResetDay: 99, surfaceTheme: 'neon', hapticsEnabled: 'maybe', accentColor: '#9DB8A3' };
    const parsed = parseBackup(JSON.stringify(file));
    restoreBackup(parsed.data);
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, displayName: 'Asha', accentColor: '#9DB8A3' });
  });

  test('a pinned default account that is not in the file falls back to "last used"', () => {
    const file = JSON.parse(JSON.stringify(buildBackup(readAllData())));
    file.data.appSettings = { ...custom, defaultAccountMode: '77' };
    restoreBackup(parseBackup(JSON.stringify(file)).data);
    expect(loadSettings()).toMatchObject({ displayName: 'Asha', defaultAccountMode: 'last_used' });
  });

  test('an invalid financial table still rejects the file, before anything is touched', () => {
    updateSettings(custom);
    const file = JSON.parse(JSON.stringify(buildBackup(readAllData())));
    file.data.transactions[0].amount = -5;
    expect(() => parseBackup(JSON.stringify(file))).toThrow(/valid backup/);
    expect(loadSettings()).toEqual(custom);
    expect(count('transactions')).toBe(1);
  });

  test('"Reset all data" empties every table and restores default settings', () => {
    updateSettings(custom);
    resetAllData();
    for (const t of ['accounts', 'categories', 'people', 'streams', 'transactions', 'ledger_entries', 'settlements']) expect(count(t), t).toBe(0);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(count('app_settings')).toBe(1);
  });
});
