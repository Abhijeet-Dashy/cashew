import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

/**
 * Storage conventions
 * - Every money column is an INTEGER number of paise (₹1 = 100). Integers can't drift the
 *   way floats do, which is the whole point of the two-layer accounting model.
 * - Every timestamp is epoch milliseconds.
 */

export const ACCOUNT_TYPES = ['bank', 'cash', 'savings'] as const;
export const TRANSACTION_TYPES = ['expense', 'income', 'transfer', 'settlement'] as const;
export const STREAM_RECURRENCES = ['recurring', 'one_time'] as const;
export const LEDGER_DIRECTIONS = ['lent', 'borrowed'] as const;
export const LEDGER_STATUSES = ['pending', 'partial', 'settled'] as const;
export const SURFACE_THEMES = ['amoled', 'charcoal'] as const;
export const STACK_FRONT_ORDERS = ['first', 'last'] as const;
export const CARD_FINISHES = ['vibrant_matte', 'satin_gradient', 'obsidian_metallic', 'frosted_glass'] as const;

const now = sql`(unixepoch() * 1000)`;

/** Real accounts — where money actually lives. */
export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type', { enum: ACCOUNT_TYPES }).notNull(),
  balance: integer('balance').notNull().default(0),
  icon: text('icon').notNull().default('wallet'),
  /** Optional monthly spending cap for this account. Null = no cap. */
  monthlySpendingLimit: integer('monthly_spending_limit'),
  /** Net spent from this account in the current calendar month (expenses − repayments received). */
  currentMonthSpent: integer('current_month_spent').notNull().default(0),
  /** Start (epoch ms) of the month `current_month_spent` belongs to. Null until first rolled. */
  cycleStartedAt: integer('cycle_started_at'),
  /** Chosen card colour (`#RRGGBB`). Null = an automatic colour by id (see `card-style.ts`). */
  cardColor: text('card_color'),
  cardFinish: text('card_finish', { enum: CARD_FINISHES }).notNull().default('vibrant_matte'),
  createdAt: integer('created_at').notNull().default(now),
});

/** Spending categories (formerly buckets) with an optional monthly limit. */
export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  /** Optional monthly cap. Null = track spending only, no limit and no alerts. */
  monthlyLimit: integer('monthly_limit'),
  currentSpent: integer('current_spent').notNull().default(0),
  /** Day of month (1–28) the cycle resets on. */
  resetDay: integer('reset_day').notNull().default(1),
  /** Start (epoch ms) of the budget cycle `current_spent` belongs to. Null until first rolled. */
  cycleStartedAt: integer('cycle_started_at'),
  color: text('color').notNull(),
  icon: text('icon').notNull().default('tag'),
  /** Nests this category under another (one level deep): Travel → Train. Null = top-level. */
  parentCategoryId: integer('parent_category_id').references((): AnySQLiteColumn => categories.id, { onDelete: 'set null' }),
});

export const people = sqliteTable('people', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  note: text('note'),
});

/** Income sources: where incoming money is expected to land. */
export const streams = sqliteTable('streams', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  /** Expected amount per receipt, in paise. */
  amount: integer('amount').notNull(),
  targetAccountId: integer('target_account_id')
    .notNull()
    .references(() => accounts.id),
  recurrence: text('recurrence', { enum: STREAM_RECURRENCES }).notNull(),
  /** Day of month (1–31) a recurring stream usually pays. */
  expectedDay: integer('expected_day'),
  lastReceivedAt: integer('last_received_at'),
  /** Optional custom window (first day, last day — both local midnight, inclusive). Null = the default period. */
  startDate: integer('start_date'),
  endDate: integer('end_date'),
  isCompleted: integer('is_completed', { mode: 'boolean' }).notNull().default(false),
  color: text('color').notNull(),
  icon: text('icon').notNull().default('cash'),
  createdAt: integer('created_at').notNull().default(now),
  /** Chosen card colour (`#RRGGBB`). Null = an automatic colour by id (see `card-style.ts`). */
  cardColor: text('card_color'),
  cardFinish: text('card_finish', { enum: CARD_FINISHES }).notNull().default('vibrant_matte'),
});

export const transactions = sqliteTable(
  'transactions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
    amount: integer('amount').notNull(),
    /** The user's own share when `isSplit`; otherwise null. */
    userShareAmount: integer('user_share_amount'),
    title: text('title').notNull(),
    /** Source account. Null for "borrowed" spends, where no cash left the user's accounts. */
    accountId: integer('account_id').references(() => accounts.id),
    toAccountId: integer('to_account_id').references(() => accounts.id),
    categoryId: integer('category_id').references(() => categories.id),
    toCategoryId: integer('to_category_id').references(() => categories.id),
    // Before → After snapshot, persisted so the detail view can always replay the impact.
    accountBalanceBefore: integer('account_balance_before'),
    accountBalanceAfter: integer('account_balance_after'),
    categoryRemainingBefore: integer('category_remaining_before'),
    categoryRemainingAfter: integer('category_remaining_after'),
    timestamp: integer('timestamp').notNull().default(now),
    isSplit: integer('is_split', { mode: 'boolean' }).notNull().default(false),
    /** The income stream this receipt came from, if any. Deleting a stream keeps the history. */
    streamId: integer('stream_id').references(() => streams.id, { onDelete: 'set null' }),
    /** Source → Source transfers only: the streams the allocation moved between. */
    fromStreamId: integer('from_stream_id').references(() => streams.id, { onDelete: 'set null' }),
    toStreamId: integer('to_stream_id').references(() => streams.id, { onDelete: 'set null' }),
    // …and their Before → After allocation snapshot.
    fromStreamAmountBefore: integer('from_stream_amount_before'),
    fromStreamAmountAfter: integer('from_stream_amount_after'),
    toStreamAmountBefore: integer('to_stream_amount_before'),
    toStreamAmountAfter: integer('to_stream_amount_after'),
  },
  (t) => [
    index('transactions_timestamp_idx').on(t.timestamp),
    index('transactions_account_idx').on(t.accountId),
    index('transactions_category_idx').on(t.categoryId),
  ],
);

export const ledgerEntries = sqliteTable(
  'ledger_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transactionId: integer('transaction_id')
      .notNull()
      .references(() => transactions.id),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id),
    /** Category that absorbed the original spend — repayments credit back here by default. */
    originCategoryId: integer('origin_category_id').references(() => categories.id),
    direction: text('direction', { enum: LEDGER_DIRECTIONS }).notNull(),
    originalAmount: integer('original_amount').notNull(),
    remainingAmount: integer('remaining_amount').notNull(),
    status: text('status', { enum: LEDGER_STATUSES }).notNull().default('pending'),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [index('ledger_person_idx').on(t.personId), index('ledger_status_idx').on(t.status)],
);

export const settlements = sqliteTable(
  'settlements',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ledgerEntryId: integer('ledger_entry_id')
      .notNull()
      .references(() => ledgerEntries.id),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id),
    amount: integer('amount').notNull(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id),
    /** Category credited back. Null when repaying a borrowed entry (no second category hit). */
    categoryId: integer('category_id').references(() => categories.id),
    accountBalanceBefore: integer('account_balance_before').notNull(),
    accountBalanceAfter: integer('account_balance_after').notNull(),
    categoryRemainingBefore: integer('category_remaining_before'),
    categoryRemainingAfter: integer('category_remaining_after'),
    timestamp: integer('timestamp').notNull().default(now),
  },
  (t) => [index('settlements_entry_idx').on(t.ledgerEntryId)],
);

/**
 * App preferences: exactly one row (`id = 1`, enforced by a CHECK). Typed columns instead of a
 * key/value table, so every setting has a type, a default and a constraint in one place.
 */
export const appSettings = sqliteTable(
  'app_settings',
  {
    id: integer('id').primaryKey(),
    displayName: text('display_name').notNull().default('Abhijeet'),
    /** Day of month (1–28) the monthly budget cycle resets on. */
    cycleResetDay: integer('cycle_reset_day').notNull().default(1),
    surfaceTheme: text('surface_theme', { enum: SURFACE_THEMES }).notNull().default('amoled'),
    accentColor: text('accent_color').notNull().default('#F5F5F5'),
    hapticsEnabled: integer('haptics_enabled', { mode: 'boolean' }).notNull().default(true),
    showImpactToast: integer('show_impact_toast', { mode: 'boolean' }).notNull().default(true),
    stackFrontOrder: text('stack_front_order', { enum: STACK_FRONT_ORDERS }).notNull().default('first'),
    /** `'last_used'`, or the id of a pinned default account as text (e.g. `'3'`). */
    defaultAccountMode: text('default_account_mode').notNull().default('last_used'),
    /** Masks the total Accounts balance on Home. */
    hideAccountTotal: integer('hide_account_total', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    check('app_settings_single_row', sql`${t.id} = 1`),
    check('app_settings_reset_day', sql`${t.cycleResetDay} BETWEEN 1 AND 28`),
  ],
);

export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
export type AppSettingsRow = typeof appSettings.$inferSelect;
export type SurfaceTheme = (typeof SURFACE_THEMES)[number];
export type StackFrontOrder = (typeof STACK_FRONT_ORDERS)[number];
export type CardFinish = (typeof CARD_FINISHES)[number];
export type Person = typeof people.$inferSelect;
export type Stream = typeof streams.$inferSelect;
export type StreamRecurrence = (typeof STREAM_RECURRENCES)[number];
export type Transaction = typeof transactions.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type Settlement = typeof settlements.$inferSelect;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type TransactionType = (typeof TRANSACTION_TYPES)[number];
