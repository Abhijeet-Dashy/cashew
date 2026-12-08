/**
 * Atomic financial writes. Every function runs inside a single `db.transaction`, so a
 * failure part-way (including a thrown FinanceError) rolls back all balance, category and
 * transaction-row changes together — balances can never drift from the transaction log.
 *
 * Note: Drizzle's expo-sqlite driver is synchronous, so transaction callbacks are sync
 * and use `.get()` / `.run()` rather than `await`.
 */
import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm';

import { DEFAULT_CATEGORIES, categoryNameKey, type DefaultCategory } from '@/constants/default-categories';
import {
  FinanceError,
  planAccountTransfer,
  assertAmount,
  planCategoryTransfer,
  planExpense,
  planIncome,
} from '@/lib/accounting';
import {
  ledgerStatus,
  planNetSettlement,
  planSettlement,
  summarizeSettlement,
  validateShares,
  type CategoryLedgerState,
  type LentShare,
} from '@/lib/ledger';
import { cycleInfo, cycleStart } from '@/lib/cycle';
import { accountSpendEvents } from '@/lib/analytics';
import type { CardKind } from '@/lib/card-style';
import { isHex } from '@/lib/color';
import { planStreamReceived, planStreamTransfer, startOfDay, validateStream, type StreamRecurrence } from '@/lib/streams';
import { formatINR } from '@/lib/money';
import { DEFAULT_SETTINGS, sanitizeSettings, validateSettingsPatch, type AppSettings } from '@/lib/settings';
import type { BackupData } from '@/lib/backup';

import { db, type Db } from './client';
import {
  accounts,
  CARD_FINISHES,
  appSettings,
  categories,
  ledgerEntries,
  people,
  settlements,
  streams,
  transactions,
  type Account,
  type AccountType,
  type CardFinish,
  type Category,
  type Person,
  type Stream,
  type Transaction,
} from './schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

function getAccount(tx: Tx, id: number): Account {
  const row = tx.select().from(accounts).where(eq(accounts.id, id)).get();
  if (!row) throw new FinanceError('That account no longer exists.');
  return row;
}

function getStream(tx: Tx, id: number): Stream {
  const row = tx.select().from(streams).where(eq(streams.id, id)).get();
  if (!row) throw new FinanceError('That stream no longer exists.');
  return row;
}

function getCategory(tx: Tx, id: number): Category {
  const row = tx.select().from(categories).where(eq(categories.id, id)).get();
  if (!row) throw new FinanceError('That category no longer exists.');
  return row;
}

/**
 * A subcategory's spend ALSO counts toward its parent (so a limit on "Food" sees what was spent
 * on "Lunch"). The transaction stores the subcategory; only the running totals roll up.
 */
function bumpParentSpent(tx: Tx, category: Pick<Category, 'parentCategoryId'>, delta: number) {
  if (category.parentCategoryId === null || delta === 0) return;
  tx.update(categories)
    .set({ currentSpent: sql`${categories.currentSpent} + ${delta}` })
    .where(eq(categories.id, category.parentCategoryId))
    .run();
}

/** After settlement writes absolute category totals, carry each change up to the parents. */
function rollUpSettlement(tx: Tx, finalSpent: ReadonlyMap<number, number>, before: ReadonlyMap<number, CategoryLedgerState>) {
  for (const [id, spent] of finalSpent) {
    bumpParentSpent(tx, getCategory(tx, id), spent - (before.get(id)?.currentSpent ?? spent));
  }
}

/** One level only: a parent must be top-level, can't be the category itself, and a category with children can't become a child. */
function assertValidParent(tx: Tx, id: number | null, parentId: number | null) {
  if (parentId === null) return;
  if (id !== null && parentId === id) throw new FinanceError('A category can’t be its own parent.');
  const parent = getCategory(tx, parentId);
  if (parent.parentCategoryId !== null) throw new FinanceError('Sub-categories can only go one level deep.');
  if (id !== null && tx.select().from(categories).where(eq(categories.parentCategoryId, id)).get()) {
    throw new FinanceError('This category has sub-categories, so it can’t be nested under another one.');
  }
}

/** Local midnight of the day containing `ts` (stream windows are whole days). */
const dayStartOf = (ts: number | null | undefined) => (ts == null ? null : startOfDay(ts));

// ---------------------------------------------------------------------------------------
// App settings
// ---------------------------------------------------------------------------------------

/** The single settings row, created with defaults if it is somehow missing. Never throws on bad data. */
function readSettings(tx: Tx | Db): AppSettings {
  tx.insert(appSettings).values({ id: 1 }).onConflictDoNothing().run();
  return sanitizeSettings(tx.select().from(appSettings).where(eq(appSettings.id, 1)).get());
}

export function loadSettings(): AppSettings {
  return readSettings(db);
}

/**
 * Validates and saves a settings change, returning the full settings. Nothing is written if any
 * field is invalid. Changing the reset day re-anchors every category and account cycle in the same
 * transaction, without clearing what has been spent so far.
 */
export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const clean = validateSettingsPatch(patch);
  return db.transaction((tx) => {
    const before = readSettings(tx);
    if (clean.defaultAccountMode !== undefined && clean.defaultAccountMode !== 'last_used') {
      getAccount(tx, Number(clean.defaultAccountMode));
    }
    tx.update(appSettings).set(clean).where(eq(appSettings.id, 1)).run();
    if (clean.cycleResetDay !== undefined && clean.cycleResetDay !== before.cycleResetDay) {
      applyCycleResetDay(tx, clean.cycleResetDay, new Date());
    }
    return readSettings(tx);
  });
}

/** Points every category at the new reset day and rebuilds each account's cycle-to-date spend for it. */
function applyCycleResetDay(tx: Tx, day: number, now: Date) {
  const start = cycleStart(day, now).getTime();
  tx.update(categories).set({ resetDay: day, cycleStartedAt: start }).run();
  tx.update(accounts).set({ cycleStartedAt: null }).run(); // rebuilt from the log below
  rollCyclesIn(tx, now, day);
}

// ---------------------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------------------

export type NewAccountInput = {
  name: string;
  type: AccountType;
  /** Opening balance in paise. */
  balance: number;
  icon?: string;
  /** Optional monthly spending cap for the account, in paise. Null/omitted = none. */
  monthlySpendingLimit?: number | null;
};

/** A limit is optional: null means none; otherwise it must be a positive whole number of paise. */
function cleanLimit(limit: number | null | undefined, what: string): number | null {
  if (limit === null || limit === undefined) return null;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new FinanceError(`${what} must be above zero, or left empty for no limit.`);
  }
  return limit;
}

export type NewCategoryInput = {
  name: string;
  /** Optional monthly limit in paise. Null = just track spending. */
  monthlyLimit: number | null;
  color: string;
  icon?: string;
  resetDay?: number;
  /** Nest under this top-level category (e.g. Travel → Train). Null/omitted = top-level. */
  parentCategoryId?: number | null;
};

/** Creates the first accounts and categories in one atomic step (onboarding). */
export function createInitialSetup(input: { accounts: NewAccountInput[]; categories: NewCategoryInput[] }) {
  if (input.accounts.length === 0) throw new FinanceError('Add at least one account.');
  db.transaction((tx) => {
    const day = readSettings(tx).cycleResetDay;
    for (const a of input.accounts) {
      tx.insert(accounts)
        .values({
          name: a.name.trim(),
          type: a.type,
          balance: a.balance,
          icon: a.icon,
          monthlySpendingLimit: cleanLimit(a.monthlySpendingLimit, 'Monthly limit'),
          cycleStartedAt: cycleStart(day, new Date()).getTime(),
        })
        .run();
    }
    for (const b of input.categories) {
      tx.insert(categories)
        .values({
          name: b.name.trim(),
          monthlyLimit: cleanLimit(b.monthlyLimit, 'Monthly limit'),
          color: b.color,
          icon: b.icon,
          resetDay: b.resetDay ?? day,
          cycleStartedAt: cycleStart(b.resetDay ?? day, new Date()).getTime(),
        })
        .run();
    }
  });
}

/** New account with an opening balance. The opening balance is not an expense or income. */
export function createAccount(input: NewAccountInput): Account {
  const name = input.name.trim();
  if (!name) throw new FinanceError('Give the account a name.');
  return db.transaction((tx) =>
    tx
      .insert(accounts)
      .values({
        name,
        type: input.type,
        balance: input.balance,
        icon: input.icon,
        monthlySpendingLimit: cleanLimit(input.monthlySpendingLimit, 'Monthly limit'),
        cycleStartedAt: cycleStart(readSettings(tx).cycleResetDay, new Date()).getTime(),
      })
      .returning()
      .get(),
  );
}

/**
 * Edits identity only. Balances are never edited directly — they move through
 * transactions, so the history always explains the number.
 */
export function updateAccount(
  id: number,
  patch: { name: string; type: AccountType; icon?: string; monthlySpendingLimit?: number | null },
) {
  const name = patch.name.trim();
  if (!name) throw new FinanceError('Give the account a name.');
  db.update(accounts)
    .set({
      name,
      type: patch.type,
      icon: patch.icon,
      // `undefined` leaves the limit alone; `null` removes it.
      ...(patch.monthlySpendingLimit === undefined
        ? {}
        : { monthlySpendingLimit: cleanLimit(patch.monthlySpendingLimit, 'Monthly limit') }),
    })
    .where(eq(accounts.id, id))
    .run();
}

export function createCategory(input: NewCategoryInput): Category {
  const name = input.name.trim();
  if (!name) throw new FinanceError('Give the category a name.');
  const monthlyLimit = cleanLimit(input.monthlyLimit, 'Monthly limit');
  return db.transaction((tx) => {
    const parentCategoryId = input.parentCategoryId ?? null;
    assertValidParent(tx, null, parentCategoryId);
    const resetDay = input.resetDay ?? readSettings(tx).cycleResetDay;
    return tx
      .insert(categories)
      .values({
        name,
        monthlyLimit,
        color: input.color,
        icon: input.icon,
        resetDay,
        parentCategoryId,
        cycleStartedAt: cycleStart(resetDay, new Date()).getTime(),
      })
      .returning()
      .get();
  });
}

/**
 * Makes sure every default category exists, matching names case-insensitively among the
 * top-level categories. Existing rows are never touched (id, spend, limit, icon and colour all
 * stay), so it is safe to run on every launch or twice in a row. Returns the rows it inserted.
 */
export function ensureDefaultCategories(defaults: readonly DefaultCategory[] = DEFAULT_CATEGORIES): Category[] {
  return db.transaction((tx) => {
    const have = new Set(
      tx.select().from(categories).where(isNull(categories.parentCategoryId)).all().map((c) => categoryNameKey(c.name)),
    );
    const added: Category[] = [];
    const resetDay = readSettings(tx).cycleResetDay;
    for (const d of defaults) {
      const key = categoryNameKey(d.name);
      if (have.has(key)) continue;
      have.add(key);
      added.push(
        tx
          .insert(categories)
          .values({
            name: d.name,
            monthlyLimit: null,
            color: d.color,
            icon: d.icon,
            resetDay,
            cycleStartedAt: cycleStart(resetDay, new Date()).getTime(),
          })
          .returning()
          .get(),
      );
    }
    return added;
  });
}

/**
 * Deletes a category without touching history: every transaction, settlement and ledger entry that
 * pointed at it is kept and simply becomes uncategorised (`category_id = null`), and its
 * sub-categories become top-level. Balances and amounts are never modified.
 */
export function deleteCategory(id: number): void {
  db.transaction((tx) => {
    getCategory(tx, id);
    tx.update(transactions).set({ categoryId: null }).where(eq(transactions.categoryId, id)).run();
    tx.update(transactions).set({ toCategoryId: null }).where(eq(transactions.toCategoryId, id)).run();
    tx.update(ledgerEntries).set({ originCategoryId: null }).where(eq(ledgerEntries.originCategoryId, id)).run();
    tx.update(settlements).set({ categoryId: null }).where(eq(settlements.categoryId, id)).run();
    tx.update(categories).set({ parentCategoryId: null }).where(eq(categories.parentCategoryId, id)).run();
    tx.delete(categories).where(eq(categories.id, id)).run();
  });
}

export function updateCategory(
  id: number,
  patch: {
    name: string;
    monthlyLimit: number | null;
    color: string;
    icon?: string;
    resetDay?: number;
    /** `undefined` leaves the parent alone; `null` makes it top-level. */
    parentCategoryId?: number | null;
  },
) {
  const name = patch.name.trim();
  if (!name) throw new FinanceError('Give the category a name.');
  const monthlyLimit = cleanLimit(patch.monthlyLimit, 'Monthly limit');
  db.transaction((tx) => {
    const existing = getCategory(tx, id);
    // Moving the reset day re-anchors the cycle WITHOUT clearing what's been spent so far.
    const reanchor =
      patch.resetDay !== undefined && patch.resetDay !== existing.resetDay
        ? { cycleStartedAt: cycleStart(patch.resetDay, new Date()).getTime() }
        : {};

    let reparent = {};
    if (patch.parentCategoryId !== undefined && patch.parentCategoryId !== existing.parentCategoryId) {
      assertValidParent(tx, id, patch.parentCategoryId);
      // what this category already rolled into its old parent moves with it
      bumpParentSpent(tx, existing, -existing.currentSpent);
      if (patch.parentCategoryId !== null) bumpParentSpent(tx, { parentCategoryId: patch.parentCategoryId }, existing.currentSpent);
      reparent = { parentCategoryId: patch.parentCategoryId };
    }

    tx.update(categories)
      .set({ name, monthlyLimit, color: patch.color, icon: patch.icon, resetDay: patch.resetDay, ...reanchor, ...reparent })
      .where(eq(categories.id, id))
      .run();
  });
}

/**
 * Starts a fresh cycle wherever one has rolled over: a category's `current_spent` (on its
 * reset day) and an account's `current_month_spent` (on the 1st) go back to 0 and the new cycle
 * start is recorded. History is untouched — Insights reads the transaction log. An item that
 * has never been rolled records its current cycle; an account's month-to-date spend is
 * rebuilt from the log the first time, so existing data starts with the right number.
 * Returns how many items were reset.
 */
export function rollCycles(now: Date = new Date()): number {
  return db.transaction((tx) => rollCyclesIn(tx, now, readSettings(tx).cycleResetDay));
}

/** `accountDay` is the app-wide reset day (a Settings value); categories keep their own `resetDay`. */
function rollCyclesIn(tx: Tx, now: Date, accountDay: number): number {
  let reset = 0;
  for (const c of tx.select().from(categories).all()) {
    const start = cycleStart(c.resetDay, now).getTime();
    if (c.cycleStartedAt === null) {
      tx.update(categories).set({ cycleStartedAt: start }).where(eq(categories.id, c.id)).run();
    } else if (start > c.cycleStartedAt) {
      tx.update(categories).set({ currentSpent: 0, cycleStartedAt: start }).where(eq(categories.id, c.id)).run();
      reset++;
    }
  }

  const info = cycleInfo(accountDay, now);
  const accountStart = info.start.getTime();
  let logged: ReturnType<typeof accountSpendEvents> | null = null;
  for (const a of tx.select().from(accounts).all()) {
    if (a.cycleStartedAt === null) {
      logged ??= accountSpendEvents(tx.select().from(transactions).all(), tx.select().from(settlements).all());
      const spent = logged
        .filter((e) => e.accountId === a.id && e.ts >= accountStart && e.ts < info.next.getTime())
        .reduce((sum, e) => sum + e.delta, 0);
      tx.update(accounts).set({ currentMonthSpent: spent, cycleStartedAt: accountStart }).where(eq(accounts.id, a.id)).run();
    } else if (accountStart > a.cycleStartedAt) {
      tx.update(accounts).set({ currentMonthSpent: 0, cycleStartedAt: accountStart }).where(eq(accounts.id, a.id)).run();
      reset++;
    }
  }
  return reset;
}

// ---------------------------------------------------------------------------------------
// Streams (income sources)
// ---------------------------------------------------------------------------------------

export type StreamInput = {
  name: string;
  /** Expected amount per receipt, in paise. */
  amount: number;
  targetAccountId: number;
  recurrence: StreamRecurrence;
  /** Recurring only: usual day of the month (1–31). */
  expectedDay?: number | null;
  /** Optional custom window: first and last day (any time that day; stored as the day). */
  startDate?: number | null;
  endDate?: number | null;
  color: string;
  icon?: string;
  /** Card colour. Omitted = keep what's there (new streams get an automatic one). */
  cardColor?: string | null;
};

export function createStream(input: StreamInput): Stream {
  const expectedDay = validateStream(input);
  return db.transaction((tx) => {
    getAccount(tx, input.targetAccountId);
    return tx
      .insert(streams)
      .values({
        name: input.name.trim(),
        amount: input.amount,
        targetAccountId: input.targetAccountId,
        recurrence: input.recurrence,
        expectedDay,
        startDate: dayStartOf(input.startDate),
        endDate: dayStartOf(input.endDate),
        color: input.color,
        icon: input.icon,
        cardColor: input.cardColor,
      })
      .returning()
      .get();
  });
}

export function updateStream(id: number, input: StreamInput): void {
  const expectedDay = validateStream(input);
  db.transaction((tx) => {
    getAccount(tx, input.targetAccountId);
    const existing = tx.select().from(streams).where(eq(streams.id, id)).get();
    if (!existing) throw new FinanceError('That stream no longer exists.');
    tx.update(streams)
      .set({
        name: input.name.trim(),
        amount: input.amount,
        targetAccountId: input.targetAccountId,
        recurrence: input.recurrence,
        expectedDay,
        startDate: dayStartOf(input.startDate),
        endDate: dayStartOf(input.endDate),
        color: input.color,
        icon: input.icon,
        ...(input.cardColor === undefined ? {} : { cardColor: input.cardColor }),
        // Turning a finished one-time stream back into a recurring one reopens it.
        ...(input.recurrence === 'recurring' ? { isCompleted: false } : {}),
      })
      .where(eq(streams.id, id))
      .run();
  });
}

/** Deleting a stream keeps every income it already produced (their stream link is cleared). */
export function deleteStream(id: number): void {
  db.delete(streams).where(eq(streams.id, id)).run();
}

/**
 * 1-tap "Received": credits the stream's amount to its target account, logs an income
 * transaction (with the Before → After snapshot and a link to the stream), stamps
 * `last_received_at`, and completes a one-time stream — all atomically.
 */
export function receiveStream(id: number, now: Date = new Date()): Transaction {
  return db.transaction((tx) => {
    const stream = tx.select().from(streams).where(eq(streams.id, id)).get();
    if (!stream) throw new FinanceError('That stream no longer exists.');
    const account = getAccount(tx, stream.targetAccountId);
    const plan = planStreamReceived(stream, account, now);

    tx.update(accounts).set({ balance: plan.newBalance }).where(eq(accounts.id, account.id)).run();
    tx.update(streams)
      .set({ lastReceivedAt: plan.lastReceivedAt, isCompleted: plan.isCompleted })
      .where(eq(streams.id, stream.id))
      .run();

    return tx
      .insert(transactions)
      .values({
        type: 'income',
        amount: stream.amount,
        title: stream.name,
        accountId: account.id,
        streamId: stream.id,
        timestamp: now.getTime(),
        ...plan.snapshot,
      })
      .returning()
      .get();
  });
}

// ---------------------------------------------------------------------------------------
// Card appearance (looks only — never touches money)
// ---------------------------------------------------------------------------------------

export function setCardStyle(kind: CardKind, id: number, style: { color: string; finish: CardFinish }): void {
  if (!isHex(style.color)) throw new FinanceError('That isn’t a valid colour.');
  if (!(CARD_FINISHES as readonly string[]).includes(style.finish)) throw new FinanceError('Unknown card finish.');
  const table = kind === 'stream' ? streams : accounts;
  db.transaction((tx) => {
    if (!tx.select({ id: table.id }).from(table).where(eq(table.id, id)).get()) {
      throw new FinanceError('That card no longer exists.');
    }
    tx.update(table)
      .set({ cardColor: style.color.toUpperCase(), cardFinish: style.finish })
      .where(eq(table.id, id))
      .run();
  });
}

// ---------------------------------------------------------------------------------------
// Backup & restore
// ---------------------------------------------------------------------------------------

/** Every table, exactly as stored, for the JSON backup. */
export function readAllData(): BackupData {
  return {
    accounts: db.select().from(accounts).orderBy(accounts.id).all(),
    categories: db.select().from(categories).orderBy(categories.id).all(),
    people: db.select().from(people).orderBy(people.id).all(),
    streams: db.select().from(streams).orderBy(streams.id).all(),
    transactions: db.select().from(transactions).orderBy(transactions.id).all(),
    ledgerEntries: db.select().from(ledgerEntries).orderBy(ledgerEntries.id).all(),
    settlements: db.select().from(settlements).orderBy(settlements.id).all(),
    appSettings: loadSettings(),
  };
}

const CHUNK = 40; // keeps each INSERT under SQLite's bound-parameter limit

function insertAll<T extends Record<string, unknown>>(rows: T[], insert: (chunk: T[]) => void) {
  for (let i = 0; i < rows.length; i += CHUNK) insert(rows.slice(i, i + CHUNK));
}

/**
 * Replaces ALL data with an already-validated backup (see `parseBackup`), atomically: if any
 * row fails, everything the app had before is still there.
 */
export function restoreBackup(data: BackupData): void {
  db.transaction((tx) => {
    // children first, so foreign keys never dangle
    tx.delete(settlements).run();
    tx.delete(ledgerEntries).run();
    tx.delete(transactions).run();
    tx.delete(streams).run();
    tx.delete(people).run();
    tx.delete(categories).run();
    tx.delete(accounts).run();

    insertAll(data.accounts, (c) => tx.insert(accounts).values(c as (typeof accounts.$inferInsert)[]).run());
    // Parents before their sub-categories, so the self-referencing foreign key never dangles.
    const top = data.categories.filter((c) => c.parentCategoryId === null || c.parentCategoryId === undefined);
    const nested = data.categories.filter((c) => c.parentCategoryId !== null && c.parentCategoryId !== undefined);
    insertAll(top, (c) => tx.insert(categories).values(c as (typeof categories.$inferInsert)[]).run());
    insertAll(nested, (c) => tx.insert(categories).values(c as (typeof categories.$inferInsert)[]).run());
    insertAll(data.people, (c) => tx.insert(people).values(c as (typeof people.$inferInsert)[]).run());
    insertAll(data.streams, (c) => tx.insert(streams).values(c as (typeof streams.$inferInsert)[]).run());
    insertAll(data.transactions, (c) => tx.insert(transactions).values(c as (typeof transactions.$inferInsert)[]).run());
    insertAll(data.ledgerEntries, (c) => tx.insert(ledgerEntries).values(c as (typeof ledgerEntries.$inferInsert)[]).run());
    insertAll(data.settlements, (c) => tx.insert(settlements).values(c as (typeof settlements.$inferInsert)[]).run());

    // Settings come back with the data. An older backup has none, so it restores to the defaults.
    // A pinned default account that isn't in the file falls back to "last used".
    const restored = sanitizeSettings(data.appSettings);
    const pinned = restored.defaultAccountMode !== 'last_used' && !data.accounts.some((a) => String(a.id) === restored.defaultAccountMode);
    tx.delete(appSettings).run();
    tx.insert(appSettings)
      .values({ id: 1, ...restored, ...(pinned ? { defaultAccountMode: 'last_used' } : {}) })
      .run();
  });
}

/** Wipes every table and puts the settings back to their defaults. The caller must confirm first. */
export function resetAllData(): void {
  restoreBackup({
    accounts: [], categories: [], people: [], streams: [], transactions: [], ledgerEntries: [], settlements: [],
    appSettings: { ...DEFAULT_SETTINGS },
  });
}

// ---------------------------------------------------------------------------------------
// Account management
// ---------------------------------------------------------------------------------------

/**
 * Deletes an account that has no history. An account that any transaction, settlement or income
 * stream refers to can't go: removing it would orphan that history or silently change totals.
 * If it was the pinned default account, Quick Add falls back to "last used".
 */
export function deleteAccount(id: number): void {
  db.transaction((tx) => {
    const account = getAccount(tx, id);
    const used =
      tx.select().from(transactions).where(or(eq(transactions.accountId, id), eq(transactions.toAccountId, id))).get() ??
      tx.select().from(settlements).where(eq(settlements.accountId, id)).get();
    if (used) throw new FinanceError(`${account.name} has transactions, so it can’t be deleted. Rename it instead.`);
    if (tx.select().from(streams).where(eq(streams.targetAccountId, id)).get()) {
      throw new FinanceError(`An income stream pays into ${account.name}. Delete or move that stream first.`);
    }
    if (readSettings(tx).defaultAccountMode === String(id)) {
      tx.update(appSettings).set({ defaultAccountMode: 'last_used' }).where(eq(appSettings.id, 1)).run();
    }
    tx.delete(accounts).where(eq(accounts.id, id)).run();
  });
}

const CORRECTION_TITLE = 'Balance correction';
const CORRECTION_CATEGORY = DEFAULT_CATEGORIES.find((c) => c.name === 'Balance Correction') as DefaultCategory;

/**
 * Sets an account's balance to what it really is, as a recorded transaction so history still adds
 * up: a higher balance is logged as income, a lower one as an expense in "Balance Correction"
 * (created if missing). Returns the transaction, or null when the balance already matches.
 */
export function correctAccountBalance(accountId: number, newBalance: number): Transaction | null {
  if (!Number.isSafeInteger(newBalance)) throw new FinanceError('Enter a valid balance.');
  const account = db.transaction((tx) => getAccount(tx, accountId));
  const diff = newBalance - account.balance;
  if (diff === 0) return null;
  if (diff > 0) return recordIncome({ amount: diff, title: CORRECTION_TITLE, accountId });

  const have = db.select().from(categories).where(isNull(categories.parentCategoryId)).all().find(
    (c) => categoryNameKey(c.name) === categoryNameKey(CORRECTION_CATEGORY.name),
  );
  const category = have ?? createCategory({ name: CORRECTION_CATEGORY.name, monthlyLimit: null, color: CORRECTION_CATEGORY.color, icon: CORRECTION_CATEGORY.icon });
  return recordExpense({ amount: -diff, title: CORRECTION_TITLE, accountId, categoryId: category.id });
}

// ---------------------------------------------------------------------------------------
// Money movements
// ---------------------------------------------------------------------------------------

export type ExpenseInput = {
  amount: number;
  title: string;
  accountId: number;
  categoryId: number;
  /** Optional income stream this is paid out of. It tags the spend; no extra money moves. */
  streamId?: number | null;
  timestamp?: number;
};

/** Expense: deducts from the real account AND the category, persisting the snapshot. */
export function recordExpense(input: ExpenseInput): Transaction {
  return db.transaction((tx) => {
    const account = getAccount(tx, input.accountId);
    const category = getCategory(tx, input.categoryId);
    if (input.streamId != null && !tx.select().from(streams).where(eq(streams.id, input.streamId)).get()) {
      throw new FinanceError('That stream no longer exists.');
    }
    const plan = planExpense(account, category, input.amount);

    tx.update(accounts)
      .set({ balance: plan.newBalance, currentMonthSpent: plan.newMonthSpent })
      .where(eq(accounts.id, account.id))
      .run();
    tx.update(categories).set({ currentSpent: plan.newSpent }).where(eq(categories.id, category.id)).run();
    bumpParentSpent(tx, category, input.amount);

    return tx
      .insert(transactions)
      .values({
        type: 'expense',
        amount: input.amount,
        title: input.title.trim(),
        accountId: account.id,
        categoryId: category.id,
        streamId: input.streamId ?? null,
        timestamp: input.timestamp,
        ...plan.snapshot,
      })
      .returning()
      .get();
  });
}

export type IncomeInput = {
  amount: number;
  title: string;
  accountId: number;
  timestamp?: number;
};

export function recordIncome(input: IncomeInput): Transaction {
  return db.transaction((tx) => {
    const account = getAccount(tx, input.accountId);
    const plan = planIncome(account, input.amount);

    tx.update(accounts).set({ balance: plan.newBalance }).where(eq(accounts.id, account.id)).run();

    return tx
      .insert(transactions)
      .values({
        type: 'income',
        amount: input.amount,
        title: input.title.trim(),
        accountId: account.id,
        timestamp: input.timestamp,
        ...plan.snapshot,
      })
      .returning()
      .get();
  });
}

export type AccountTransferInput = {
  amount: number;
  fromAccountId: number;
  toAccountId: number;
  title?: string;
  timestamp?: number;
};

/** Account → Account. Updates balances only; never counted as an expense. */
export function transferBetweenAccounts(input: AccountTransferInput): Transaction {
  if (input.fromAccountId === input.toAccountId) {
    throw new FinanceError('Pick two different accounts.');
  }
  return db.transaction((tx) => {
    const from = getAccount(tx, input.fromAccountId);
    const to = getAccount(tx, input.toAccountId);
    const plan = planAccountTransfer(from, to, input.amount);

    tx.update(accounts).set({ balance: plan.newFromBalance }).where(eq(accounts.id, from.id)).run();
    tx.update(accounts).set({ balance: plan.newToBalance }).where(eq(accounts.id, to.id)).run();

    return tx
      .insert(transactions)
      .values({
        type: 'transfer',
        amount: input.amount,
        title: input.title?.trim() || `${from.name} → ${to.name}`,
        accountId: from.id,
        toAccountId: to.id,
        timestamp: input.timestamp,
        ...plan.snapshot,
      })
      .returning()
      .get();
  });
}

export type CategoryTransferInput = {
  amount: number;
  fromCategoryId: number;
  toCategoryId: number;
  title?: string;
  timestamp?: number;
};

/** Category → Category. Moves allocation only; never counted as an expense. */
export function transferBetweenCategories(input: CategoryTransferInput): Transaction {
  if (input.fromCategoryId === input.toCategoryId) {
    throw new FinanceError('Pick two different categories.');
  }
  return db.transaction((tx) => {
    const from = getCategory(tx, input.fromCategoryId);
    const to = getCategory(tx, input.toCategoryId);
    const plan = planCategoryTransfer(from, to, input.amount);

    tx.update(categories).set({ monthlyLimit: plan.newFromLimit }).where(eq(categories.id, from.id)).run();
    tx.update(categories).set({ monthlyLimit: plan.newToLimit }).where(eq(categories.id, to.id)).run();

    return tx
      .insert(transactions)
      .values({
        type: 'transfer',
        amount: input.amount,
        title: input.title?.trim() || `${from.name} → ${to.name}`,
        categoryId: from.id,
        toCategoryId: to.id,
        timestamp: input.timestamp,
        ...plan.snapshot,
      })
      .returning()
      .get();
  });
}

export type StreamTransferInput = {
  amount: number;
  fromStreamId: number;
  toStreamId: number;
  timestamp?: number;
};

/**
 * Source → Source. Moves allocation between two streams and logs it, atomically. No account or
 * category is touched, so it never counts as money in or out.
 */
export function transferBetweenStreams(input: StreamTransferInput): Transaction {
  return db.transaction((tx) => {
    const from = getStream(tx, input.fromStreamId);
    const to = getStream(tx, input.toStreamId);
    const plan = planStreamTransfer(from, to, input.amount);

    tx.update(streams).set({ amount: plan.newFromAmount }).where(eq(streams.id, from.id)).run();
    tx.update(streams).set({ amount: plan.newToAmount }).where(eq(streams.id, to.id)).run();

    return tx
      .insert(transactions)
      .values({
        type: 'transfer',
        amount: input.amount,
        title: `${from.name} → ${to.name}`,
        fromStreamId: from.id,
        toStreamId: to.id,
        timestamp: input.timestamp,
        ...plan.snapshot,
      })
      .returning()
      .get();
  });
}

// ---------------------------------------------------------------------------------------
// People, splits, lent & borrowed
// ---------------------------------------------------------------------------------------

function getPerson(tx: Tx, id: number): Person {
  const row = tx.select().from(people).where(eq(people.id, id)).get();
  if (!row) throw new FinanceError('That person no longer exists.');
  return row;
}

/**
 * Saves a person by name, reusing an existing one (case-insensitive) so frequent friends
 * never get duplicated by typing "priya" after "Priya".
 */
export function findOrCreatePerson(name: string): Person {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new FinanceError('Enter a name.');
  return db.transaction((tx) => {
    const existing = tx.select().from(people).where(sql`lower(${people.name}) = lower(${clean})`).get();
    if (existing) return existing;
    return tx.insert(people).values({ name: clean }).returning().get();
  });
}

export type SplitExpenseInput = {
  /** The FULL amount the user paid, in paise. */
  amount: number;
  title: string;
  accountId: number;
  categoryId: number;
  /** Friends' shares. The user's own share is whatever is left of `amount`. */
  shares: LentShare[];
  /** Optional stream this is paid out of; friends' repayments later reduce its net spend. */
  streamId?: number | null;
  timestamp?: number;
};

/**
 * User pays for a split (cash-first): the account AND the category both drop by the FULL
 * amount right away so the budget feels the real impact, and a "lent" ledger entry is
 * created per friend, linked to the originating category for the later credit-back.
 */
export function recordSplitExpense(input: SplitExpenseInput): Transaction {
  const userShare = validateShares(input.amount, input.shares);
  return db.transaction((tx) => {
    const account = getAccount(tx, input.accountId);
    const category = getCategory(tx, input.categoryId);
    for (const s of input.shares) getPerson(tx, s.personId);
    if (input.streamId != null && !tx.select().from(streams).where(eq(streams.id, input.streamId)).get()) {
      throw new FinanceError('That stream no longer exists.');
    }
    const plan = planExpense(account, category, input.amount);

    tx.update(accounts)
      .set({ balance: plan.newBalance, currentMonthSpent: plan.newMonthSpent })
      .where(eq(accounts.id, account.id))
      .run();
    tx.update(categories).set({ currentSpent: plan.newSpent }).where(eq(categories.id, category.id)).run();
    bumpParentSpent(tx, category, input.amount);

    const row = tx
      .insert(transactions)
      .values({
        type: 'expense',
        amount: input.amount,
        userShareAmount: userShare,
        title: input.title.trim(),
        accountId: account.id,
        categoryId: category.id,
        streamId: input.streamId ?? null,
        timestamp: input.timestamp,
        isSplit: true,
        ...plan.snapshot,
      })
      .returning()
      .get();

    for (const s of input.shares) {
      tx.insert(ledgerEntries)
        .values({
          transactionId: row.id,
          personId: s.personId,
          originCategoryId: category.id,
          direction: 'lent',
          originalAmount: s.amount,
          remainingAmount: s.amount,
          status: 'pending',
        })
        .run();
    }
    return row;
  });
}

export type BorrowedExpenseInput = {
  /** The user's own share that a friend paid, in paise. */
  amount: number;
  title: string;
  categoryId: number;
  personId: number;
  timestamp?: number;
};

/**
 * A friend paid the user's share. Pure cash basis: NOTHING moves now — no account and no
 * category. Only a `borrowed` ledger entry is created, remembering the category so the repayment
 * can pre-select it. The account AND that category are charged together when the user pays back.
 *
 * The transaction row exists to anchor the ledger entry and show up in Activity; it carries
 * no Before → After snapshot because nothing changed.
 */
export function recordBorrowedExpense(input: BorrowedExpenseInput): Transaction {
  assertAmount(input.amount);
  return db.transaction((tx) => {
    const category = getCategory(tx, input.categoryId);
    const person = getPerson(tx, input.personId);

    const row = tx
      .insert(transactions)
      .values({
        type: 'expense',
        amount: input.amount,
        userShareAmount: input.amount,
        title: input.title.trim(),
        accountId: null,
        categoryId: category.id,
        timestamp: input.timestamp,
        isSplit: true,
      })
      .returning()
      .get();

    tx.insert(ledgerEntries)
      .values({
        transactionId: row.id,
        personId: person.id,
        originCategoryId: category.id,
        direction: 'borrowed',
        originalAmount: input.amount,
        remainingAmount: input.amount,
        status: 'pending',
      })
      .run();
    return row;
  });
}

export type SettleInput = {
  personId: number;
  /** `lent`: they pay you back. `borrowed`: you pay them back. */
  direction: 'lent' | 'borrowed';
  /** Full or partial repayment, in paise. */
  amount: number;
  /** Account that receives (lent) or pays (borrowed) the money. */
  accountId: number;
  /** Credit (lent) or charge (borrowed) this category instead of each entry's original category. */
  categoryOverrideId?: number | null;
  /** Settle just this entry; omit to settle across the person's open entries, oldest first. */
  entryId?: number;
  timestamp?: number;
};

/**
 * Logs a full/partial settlement atomically: ledger entries, account, category credit-back,
 * one `settlements` row per entry touched, and one `settlement` transaction so it shows up
 * in Activity with its Before → After snapshot.
 */
export function settleLedger(input: SettleInput): Transaction {
  return db.transaction((tx) => {
    const person = getPerson(tx, input.personId);
    const account = getAccount(tx, input.accountId);
    if (input.categoryOverrideId != null) getCategory(tx, input.categoryOverrideId);

    const open = tx
      .select()
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.personId, person.id),
          eq(ledgerEntries.direction, input.direction),
          gt(ledgerEntries.remainingAmount, 0),
          input.entryId !== undefined ? eq(ledgerEntries.id, input.entryId) : undefined,
        ),
      )
      .orderBy(asc(ledgerEntries.id))
      .all();

    const categoryIds = new Set<number>();
    for (const e of open) if (e.originCategoryId !== null) categoryIds.add(e.originCategoryId);
    if (input.categoryOverrideId != null) categoryIds.add(input.categoryOverrideId);
    const categoryState = new Map<number, CategoryLedgerState>();
    for (const id of categoryIds) {
      const b = getCategory(tx, id);
      categoryState.set(id, { monthlyLimit: b.monthlyLimit, currentSpent: b.currentSpent });
    }

    const plan = planSettlement({
      direction: input.direction,
      entries: open.map((e) => ({ id: e.id, remaining: e.remainingAmount, originCategoryId: e.originCategoryId })),
      amount: input.amount,
      accountBalance: account.balance,
      categories: categoryState,
      categoryOverrideId: input.categoryOverrideId ?? null,
    });

    const timestamp = input.timestamp;
    for (const a of plan.allocations) {
      const entry = open.find((e) => e.id === a.entryId);
      if (!entry) continue;
      tx.update(ledgerEntries)
        .set({ remainingAmount: a.newRemaining, status: ledgerStatus(entry.originalAmount, a.newRemaining) })
        .where(eq(ledgerEntries.id, entry.id))
        .run();
      tx.insert(settlements)
        .values({
          ledgerEntryId: entry.id,
          personId: person.id,
          amount: a.amount,
          accountId: account.id,
          categoryId: a.categoryId,
          accountBalanceBefore: a.accountBefore,
          accountBalanceAfter: a.accountAfter,
          categoryRemainingBefore: a.categoryRemainingBefore,
          categoryRemainingAfter: a.categoryRemainingAfter,
          timestamp,
        })
        .run();
    }

    // Net spend from this account: paying a friend back adds to it, a friend paying you back reduces it.
    const monthDelta = input.direction === 'lent' ? -input.amount : input.amount;
    tx.update(accounts)
      .set({ balance: plan.finalAccountBalance, currentMonthSpent: account.currentMonthSpent + monthDelta })
      .where(eq(accounts.id, account.id))
      .run();
    for (const [categoryId, spent] of plan.finalCategorySpent) {
      tx.update(categories).set({ currentSpent: spent }).where(eq(categories.id, categoryId)).run();
    }
    rollUpSettlement(tx, plan.finalCategorySpent, categoryState);

    const snap = summarizeSettlement(plan);
    return tx
      .insert(transactions)
      .values({
        type: 'settlement',
        amount: input.amount,
        title: input.direction === 'lent' ? `${person.name} paid you back` : `Paid ${person.name} back`,
        accountId: account.id,
        categoryId: snap.categoryId,
        accountBalanceBefore: snap.accountBalanceBefore,
        accountBalanceAfter: snap.accountBalanceAfter,
        categoryRemainingBefore: snap.categoryRemainingBefore,
        categoryRemainingAfter: snap.categoryRemainingAfter,
        timestamp,
      })
      .returning()
      .get();
  });
}

export type SettleNetInput = {
  personId: number;
  /**
   * Real cash changing hands, in paise. Direction follows the net balance (they owe you →
   * account +, you owe them → account −). May be 0 only when the two sides cancel exactly.
   */
  amount: number;
  /** Account that receives/pays the cash. Not touched when `amount` is 0. */
  accountId: number;
  /** The cash credits (they paid you) or charges (you paid) this category instead of each entry's origin. */
  categoryOverrideId?: number | null;
  timestamp?: number;
};

/**
 * Settles a person against their NET balance, atomically, on a pure cash basis.
 *
 * Opposing open `lent` / `borrowed` entries are cancelled first (oldest first) — a
 * ledger-only step that never touches an account or a category. Then `amount` of real cash
 * settles what is left, moving the account and a category together: credited when they pay
 * you, charged when you pay them. Every cleared entry ends at remaining 0 / `settled`.
 */
export function settleNet(input: SettleNetInput): Transaction {
  return db.transaction((tx) => {
    const person = getPerson(tx, input.personId);
    const account = getAccount(tx, input.accountId);
    if (input.categoryOverrideId != null) getCategory(tx, input.categoryOverrideId);

    const open = tx
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.personId, person.id), gt(ledgerEntries.remainingAmount, 0)))
      .orderBy(asc(ledgerEntries.createdAt), asc(ledgerEntries.id))
      .all();
    const byId = new Map(open.map((e) => [e.id, e]));

    const categoryIds = new Set<number>();
    for (const e of open) if (e.originCategoryId !== null) categoryIds.add(e.originCategoryId);
    if (input.categoryOverrideId != null) categoryIds.add(input.categoryOverrideId);
    const categoryState = new Map<number, CategoryLedgerState>();
    for (const id of categoryIds) {
      const b = getCategory(tx, id);
      categoryState.set(id, { monthlyLimit: b.monthlyLimit, currentSpent: b.currentSpent });
    }

    const plan = planNetSettlement({
      entries: open.map((e) => ({
        id: e.id,
        direction: e.direction,
        remaining: e.remainingAmount,
        originCategoryId: e.originCategoryId,
        createdAt: e.createdAt,
      })),
      amount: input.amount,
      accountBalance: account.balance,
      categories: categoryState,
      categoryOverrideId: input.categoryOverrideId ?? null,
    });

    for (const [entryId, remaining] of plan.finalRemaining) {
      const entry = byId.get(entryId);
      if (!entry) continue;
      tx.update(ledgerEntries)
        .set({ remainingAmount: remaining, status: ledgerStatus(entry.originalAmount, remaining) })
        .where(eq(ledgerEntries.id, entryId))
        .run();
    }

    const timestamp = input.timestamp;
    // Offsets: a row on BOTH entries so each entry's paid-down amount is fully explained.
    // Account before === after and no category mark them as "nothing moved".
    for (const o of plan.offsets) {
      const common = {
        personId: person.id,
        amount: o.amount,
        accountId: account.id,
        categoryId: null,
        accountBalanceBefore: account.balance,
        accountBalanceAfter: account.balance,
        timestamp,
      };
      tx.insert(settlements).values({ ...common, ledgerEntryId: o.lentEntryId }).run();
      tx.insert(settlements).values({ ...common, ledgerEntryId: o.borrowedEntryId }).run();
    }
    for (const a of plan.cash?.allocations ?? []) {
      tx.insert(settlements)
        .values({
          ledgerEntryId: a.entryId,
          personId: person.id,
          amount: a.amount,
          accountId: account.id,
          categoryId: a.categoryId,
          accountBalanceBefore: a.accountBefore,
          accountBalanceAfter: a.accountAfter,
          categoryRemainingBefore: a.categoryRemainingBefore,
          categoryRemainingAfter: a.categoryRemainingAfter,
          timestamp,
        })
        .run();
    }

    if (plan.finalAccountBalance !== account.balance) {
      const monthDelta = plan.cashDirection === 'lent' ? -input.amount : input.amount;
      tx.update(accounts)
        .set({ balance: plan.finalAccountBalance, currentMonthSpent: account.currentMonthSpent + monthDelta })
        .where(eq(accounts.id, account.id))
        .run();
    }
    for (const [categoryId, spent] of plan.finalCategorySpent) {
      tx.update(categories).set({ currentSpent: spent }).where(eq(categories.id, categoryId)).run();
      // Read it back: if a category move ever fails to land, roll everything back loudly
      // instead of leaving the ledger cleared while the category is out of step.
      if (getCategory(tx, categoryId).currentSpent !== spent) {
        throw new FinanceError('Couldn’t update the category, so nothing was saved.');
      }
    }
    rollUpSettlement(tx, plan.finalCategorySpent, categoryState);

    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.log(
        '[settleNet]',
        JSON.stringify({
          entries: open.map((e) => ({ id: e.id, dir: e.direction, remaining: e.remainingAmount, originCategoryId: e.originCategoryId })),
          offsets: plan.offsets,
          cashDirection: plan.cashDirection,
          categoriesBefore: [...categoryState].map(([id, b]) => ({ id, spent: b.currentSpent })),
          categoriesAfter: [...plan.finalCategorySpent].map(([id, spent]) => ({ id, spent })),
          account: { before: account.balance, after: plan.finalAccountBalance },
        }),
      );
    }

    const snap = summarizeSettlement(plan);
    const title =
      input.amount === 0
        ? `Evened out with ${person.name}`
        : plan.cashDirection === 'lent'
          ? `${person.name} paid you back`
          : `Paid ${person.name} back`;
    return tx
      .insert(transactions)
      .values({
        type: 'settlement',
        amount: input.amount > 0 ? input.amount : plan.offsetTotal,
        title: input.amount > 0 && plan.offsetTotal > 0 ? `${title} · ${formatINR(plan.offsetTotal)} evened out` : title,
        accountId: account.id,
        categoryId: snap.categoryId,
        accountBalanceBefore: snap.accountBalanceBefore,
        accountBalanceAfter: snap.accountBalanceAfter,
        categoryRemainingBefore: snap.categoryRemainingBefore,
        categoryRemainingAfter: snap.categoryRemainingAfter,
        timestamp,
      })
      .returning()
      .get();
  });
}
