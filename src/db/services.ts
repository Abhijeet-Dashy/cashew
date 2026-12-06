/**
 * Atomic financial writes. Every function runs inside a single `db.transaction`, so a
 * failure part-way (including a thrown FinanceError) rolls back all balance, bucket and
 * transaction-row changes together — balances can never drift from the transaction log.
 *
 * Note: Drizzle's expo-sqlite driver is synchronous, so transaction callbacks are sync
 * and use `.get()` / `.run()` rather than `await`.
 */
import { eq } from 'drizzle-orm';

import {
  FinanceError,
  planAccountTransfer,
  planBucketTransfer,
  planExpense,
  planIncome,
} from '@/lib/accounting';

import { db, type Db } from './client';
import {
  accounts,
  buckets,
  transactions,
  type Account,
  type AccountType,
  type Bucket,
  type Transaction,
} from './schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

function getAccount(tx: Tx, id: number): Account {
  const row = tx.select().from(accounts).where(eq(accounts.id, id)).get();
  if (!row) throw new FinanceError('That account no longer exists.');
  return row;
}

function getBucket(tx: Tx, id: number): Bucket {
  const row = tx.select().from(buckets).where(eq(buckets.id, id)).get();
  if (!row) throw new FinanceError('That bucket no longer exists.');
  return row;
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
};

export type NewBucketInput = {
  name: string;
  /** Monthly limit in paise. */
  monthlyLimit: number;
  color: string;
  icon?: string;
  resetDay?: number;
};

/** Creates the first accounts and buckets in one atomic step (onboarding). */
export function createInitialSetup(input: { accounts: NewAccountInput[]; buckets: NewBucketInput[] }) {
  if (input.accounts.length === 0) throw new FinanceError('Add at least one account.');
  db.transaction((tx) => {
    for (const a of input.accounts) {
      tx.insert(accounts).values({ name: a.name.trim(), type: a.type, balance: a.balance, icon: a.icon }).run();
    }
    for (const b of input.buckets) {
      tx.insert(buckets)
        .values({
          name: b.name.trim(),
          monthlyLimit: b.monthlyLimit,
          color: b.color,
          icon: b.icon,
          resetDay: b.resetDay,
        })
        .run();
    }
  });
}

// ---------------------------------------------------------------------------------------
// Money movements
// ---------------------------------------------------------------------------------------

export type ExpenseInput = {
  amount: number;
  title: string;
  accountId: number;
  bucketId: number;
  timestamp?: number;
};

/** Expense: deducts from the real account AND the bucket, persisting the snapshot. */
export function recordExpense(input: ExpenseInput): Transaction {
  return db.transaction((tx) => {
    const account = getAccount(tx, input.accountId);
    const bucket = getBucket(tx, input.bucketId);
    const plan = planExpense(account, bucket, input.amount);

    tx.update(accounts).set({ balance: plan.newBalance }).where(eq(accounts.id, account.id)).run();
    tx.update(buckets).set({ currentSpent: plan.newSpent }).where(eq(buckets.id, bucket.id)).run();

    return tx
      .insert(transactions)
      .values({
        type: 'expense',
        amount: input.amount,
        title: input.title.trim(),
        accountId: account.id,
        bucketId: bucket.id,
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

export type BucketTransferInput = {
  amount: number;
  fromBucketId: number;
  toBucketId: number;
  title?: string;
  timestamp?: number;
};

/** Bucket → Bucket. Moves allocation only; never counted as an expense. */
export function transferBetweenBuckets(input: BucketTransferInput): Transaction {
  if (input.fromBucketId === input.toBucketId) {
    throw new FinanceError('Pick two different buckets.');
  }
  return db.transaction((tx) => {
    const from = getBucket(tx, input.fromBucketId);
    const to = getBucket(tx, input.toBucketId);
    const plan = planBucketTransfer(from, to, input.amount);

    tx.update(buckets).set({ monthlyLimit: plan.newFromLimit }).where(eq(buckets.id, from.id)).run();
    tx.update(buckets).set({ monthlyLimit: plan.newToLimit }).where(eq(buckets.id, to.id)).run();

    return tx
      .insert(transactions)
      .values({
        type: 'transfer',
        amount: input.amount,
        title: input.title?.trim() || `${from.name} → ${to.name}`,
        bucketId: from.id,
        toBucketId: to.id,
        timestamp: input.timestamp,
        ...plan.snapshot,
      })
      .returning()
      .get();
  });
}
