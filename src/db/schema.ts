import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Storage conventions
 * - Every money column is an INTEGER number of paise (₹1 = 100). Integers can't drift the
 *   way floats do, which is the whole point of the two-layer accounting model.
 * - Every timestamp is epoch milliseconds.
 */

export const ACCOUNT_TYPES = ['bank', 'cash', 'savings'] as const;
export const TRANSACTION_TYPES = ['expense', 'income', 'transfer', 'settlement'] as const;
export const LEDGER_DIRECTIONS = ['lent', 'borrowed'] as const;
export const LEDGER_STATUSES = ['pending', 'partial', 'settled'] as const;

const now = sql`(unixepoch() * 1000)`;

/** Real accounts — where money actually lives. */
export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type', { enum: ACCOUNT_TYPES }).notNull(),
  balance: integer('balance').notNull().default(0),
  icon: text('icon').notNull().default('wallet'),
  createdAt: integer('created_at').notNull().default(now),
});

/** Virtual buckets — what money is allocated for. */
export const buckets = sqliteTable('buckets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  monthlyLimit: integer('monthly_limit').notNull().default(0),
  currentSpent: integer('current_spent').notNull().default(0),
  /** Day of month (1–28) the cycle resets on. */
  resetDay: integer('reset_day').notNull().default(1),
  /** Start (epoch ms) of the budget cycle `current_spent` belongs to. Null until first rolled. */
  cycleStartedAt: integer('cycle_started_at'),
  color: text('color').notNull(),
  icon: text('icon').notNull().default('tag'),
});

export const people = sqliteTable('people', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  note: text('note'),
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
    bucketId: integer('bucket_id').references(() => buckets.id),
    toBucketId: integer('to_bucket_id').references(() => buckets.id),
    // Before → After snapshot, persisted so the detail view can always replay the impact.
    accountBalanceBefore: integer('account_balance_before'),
    accountBalanceAfter: integer('account_balance_after'),
    bucketRemainingBefore: integer('bucket_remaining_before'),
    bucketRemainingAfter: integer('bucket_remaining_after'),
    timestamp: integer('timestamp').notNull().default(now),
    isSplit: integer('is_split', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('transactions_timestamp_idx').on(t.timestamp),
    index('transactions_account_idx').on(t.accountId),
    index('transactions_bucket_idx').on(t.bucketId),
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
    /** Bucket that absorbed the original spend — repayments credit back here by default. */
    originBucketId: integer('origin_bucket_id').references(() => buckets.id),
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
    /** Bucket credited back. Null when repaying a borrowed entry (no second bucket hit). */
    bucketId: integer('bucket_id').references(() => buckets.id),
    accountBalanceBefore: integer('account_balance_before').notNull(),
    accountBalanceAfter: integer('account_balance_after').notNull(),
    bucketRemainingBefore: integer('bucket_remaining_before'),
    bucketRemainingAfter: integer('bucket_remaining_after'),
    timestamp: integer('timestamp').notNull().default(now),
  },
  (t) => [index('settlements_entry_idx').on(t.ledgerEntryId)],
);

export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
export type Bucket = typeof buckets.$inferSelect;
export type NewBucket = typeof buckets.$inferInsert;
export type Person = typeof people.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type Settlement = typeof settlements.$inferSelect;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type TransactionType = (typeof TRANSACTION_TYPES)[number];
