/**
 * Atomic financial writes. Every function runs inside a single `db.transaction`, so a
 * failure part-way (including a thrown FinanceError) rolls back all balance, bucket and
 * transaction-row changes together — balances can never drift from the transaction log.
 *
 * Note: Drizzle's expo-sqlite driver is synchronous, so transaction callbacks are sync
 * and use `.get()` / `.run()` rather than `await`.
 */
import { and, asc, eq, gt, sql } from 'drizzle-orm';

import {
  FinanceError,
  planAccountTransfer,
  assertAmount,
  planBucketTransfer,
  planExpense,
  planIncome,
} from '@/lib/accounting';
import {
  ledgerStatus,
  planNetSettlement,
  planSettlement,
  summarizeSettlement,
  validateShares,
  type BucketLedgerState,
  type LentShare,
} from '@/lib/ledger';
import { cycleStart } from '@/lib/cycle';
import { formatINR } from '@/lib/money';
import type { BackupData } from '@/lib/backup';

import { db, type Db } from './client';
import {
  accounts,
  buckets,
  ledgerEntries,
  people,
  settlements,
  transactions,
  type Account,
  type AccountType,
  type Bucket,
  type Person,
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
          cycleStartedAt: cycleStart(b.resetDay ?? 1, new Date()).getTime(),
        })
        .run();
    }
  });
}

/** New account with an opening balance. The opening balance is not an expense or income. */
export function createAccount(input: NewAccountInput): Account {
  const name = input.name.trim();
  if (!name) throw new FinanceError('Give the account a name.');
  return db
    .insert(accounts)
    .values({ name, type: input.type, balance: input.balance, icon: input.icon })
    .returning()
    .get();
}

/**
 * Edits identity only. Balances are never edited directly — they move through
 * transactions, so the history always explains the number.
 */
export function updateAccount(id: number, patch: { name: string; type: AccountType; icon?: string }) {
  const name = patch.name.trim();
  if (!name) throw new FinanceError('Give the account a name.');
  db.update(accounts).set({ name, type: patch.type, icon: patch.icon }).where(eq(accounts.id, id)).run();
}

export function createBucket(input: NewBucketInput): Bucket {
  const name = input.name.trim();
  if (!name) throw new FinanceError('Give the bucket a name.');
  if (!Number.isInteger(input.monthlyLimit) || input.monthlyLimit < 0) {
    throw new FinanceError('Monthly limit must be zero or more.');
  }
  return db
    .insert(buckets)
    .values({
      name,
      monthlyLimit: input.monthlyLimit,
      color: input.color,
      icon: input.icon,
      resetDay: input.resetDay,
      cycleStartedAt: cycleStart(input.resetDay ?? 1, new Date()).getTime(),
    })
    .returning()
    .get();
}

export function updateBucket(
  id: number,
  patch: { name: string; monthlyLimit: number; color: string; icon?: string; resetDay?: number },
) {
  const name = patch.name.trim();
  if (!name) throw new FinanceError('Give the bucket a name.');
  if (!Number.isInteger(patch.monthlyLimit) || patch.monthlyLimit < 0) {
    throw new FinanceError('Monthly limit must be zero or more.');
  }
  const existing = db.select().from(buckets).where(eq(buckets.id, id)).get();
  // Moving the reset day re-anchors the cycle WITHOUT clearing what's been spent so far.
  const reanchor =
    patch.resetDay !== undefined && existing && patch.resetDay !== existing.resetDay
      ? { cycleStartedAt: cycleStart(patch.resetDay, new Date()).getTime() }
      : {};
  db.update(buckets)
    .set({
      name,
      monthlyLimit: patch.monthlyLimit,
      color: patch.color,
      icon: patch.icon,
      resetDay: patch.resetDay,
      ...reanchor,
    })
    .where(eq(buckets.id, id))
    .run();
}

/**
 * Starts a fresh budget cycle for every bucket whose cycle has rolled over: `current_spent`
 * goes back to 0 and the cycle start is recorded. History is untouched — Insights reads the
 * transaction log. A bucket that has never been rolled just records its current cycle start.
 * Returns how many buckets were reset.
 */
export function rollBucketCycles(now: Date = new Date()): number {
  return db.transaction((tx) => {
    let reset = 0;
    for (const b of tx.select().from(buckets).all()) {
      const start = cycleStart(b.resetDay, now).getTime();
      if (b.cycleStartedAt === null) {
        tx.update(buckets).set({ cycleStartedAt: start }).where(eq(buckets.id, b.id)).run();
      } else if (start > b.cycleStartedAt) {
        tx.update(buckets).set({ currentSpent: 0, cycleStartedAt: start }).where(eq(buckets.id, b.id)).run();
        reset++;
      }
    }
    return reset;
  });
}

// ---------------------------------------------------------------------------------------
// Backup & restore
// ---------------------------------------------------------------------------------------

/** Every table, exactly as stored, for the JSON backup. */
export function readAllData(): BackupData {
  return {
    accounts: db.select().from(accounts).orderBy(accounts.id).all(),
    buckets: db.select().from(buckets).orderBy(buckets.id).all(),
    people: db.select().from(people).orderBy(people.id).all(),
    transactions: db.select().from(transactions).orderBy(transactions.id).all(),
    ledgerEntries: db.select().from(ledgerEntries).orderBy(ledgerEntries.id).all(),
    settlements: db.select().from(settlements).orderBy(settlements.id).all(),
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
    tx.delete(people).run();
    tx.delete(buckets).run();
    tx.delete(accounts).run();

    insertAll(data.accounts, (c) => tx.insert(accounts).values(c as (typeof accounts.$inferInsert)[]).run());
    insertAll(data.buckets, (c) => tx.insert(buckets).values(c as (typeof buckets.$inferInsert)[]).run());
    insertAll(data.people, (c) => tx.insert(people).values(c as (typeof people.$inferInsert)[]).run());
    insertAll(data.transactions, (c) => tx.insert(transactions).values(c as (typeof transactions.$inferInsert)[]).run());
    insertAll(data.ledgerEntries, (c) => tx.insert(ledgerEntries).values(c as (typeof ledgerEntries.$inferInsert)[]).run());
    insertAll(data.settlements, (c) => tx.insert(settlements).values(c as (typeof settlements.$inferInsert)[]).run());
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
  bucketId: number;
  /** Friends' shares. The user's own share is whatever is left of `amount`. */
  shares: LentShare[];
  timestamp?: number;
};

/**
 * User pays for a split (cash-first): the account AND the bucket both drop by the FULL
 * amount right away so the budget feels the real impact, and a "lent" ledger entry is
 * created per friend, linked to the originating bucket for the later credit-back.
 */
export function recordSplitExpense(input: SplitExpenseInput): Transaction {
  const userShare = validateShares(input.amount, input.shares);
  return db.transaction((tx) => {
    const account = getAccount(tx, input.accountId);
    const bucket = getBucket(tx, input.bucketId);
    for (const s of input.shares) getPerson(tx, s.personId);
    const plan = planExpense(account, bucket, input.amount);

    tx.update(accounts).set({ balance: plan.newBalance }).where(eq(accounts.id, account.id)).run();
    tx.update(buckets).set({ currentSpent: plan.newSpent }).where(eq(buckets.id, bucket.id)).run();

    const row = tx
      .insert(transactions)
      .values({
        type: 'expense',
        amount: input.amount,
        userShareAmount: userShare,
        title: input.title.trim(),
        accountId: account.id,
        bucketId: bucket.id,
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
          originBucketId: bucket.id,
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
  bucketId: number;
  personId: number;
  timestamp?: number;
};

/**
 * A friend paid the user's share. Pure cash basis: NOTHING moves now — no account and no
 * bucket. Only a `borrowed` ledger entry is created, remembering the bucket so the repayment
 * can pre-select it. The account AND that bucket are charged together when the user pays back.
 *
 * The transaction row exists to anchor the ledger entry and show up in Activity; it carries
 * no Before → After snapshot because nothing changed.
 */
export function recordBorrowedExpense(input: BorrowedExpenseInput): Transaction {
  assertAmount(input.amount);
  return db.transaction((tx) => {
    const bucket = getBucket(tx, input.bucketId);
    const person = getPerson(tx, input.personId);

    const row = tx
      .insert(transactions)
      .values({
        type: 'expense',
        amount: input.amount,
        userShareAmount: input.amount,
        title: input.title.trim(),
        accountId: null,
        bucketId: bucket.id,
        timestamp: input.timestamp,
        isSplit: true,
      })
      .returning()
      .get();

    tx.insert(ledgerEntries)
      .values({
        transactionId: row.id,
        personId: person.id,
        originBucketId: bucket.id,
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
  /** Credit (lent) or charge (borrowed) this bucket instead of each entry's original bucket. */
  bucketOverrideId?: number | null;
  /** Settle just this entry; omit to settle across the person's open entries, oldest first. */
  entryId?: number;
  timestamp?: number;
};

/**
 * Logs a full/partial settlement atomically: ledger entries, account, bucket credit-back,
 * one `settlements` row per entry touched, and one `settlement` transaction so it shows up
 * in Activity with its Before → After snapshot.
 */
export function settleLedger(input: SettleInput): Transaction {
  return db.transaction((tx) => {
    const person = getPerson(tx, input.personId);
    const account = getAccount(tx, input.accountId);
    if (input.bucketOverrideId != null) getBucket(tx, input.bucketOverrideId);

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

    const bucketIds = new Set<number>();
    for (const e of open) if (e.originBucketId !== null) bucketIds.add(e.originBucketId);
    if (input.bucketOverrideId != null) bucketIds.add(input.bucketOverrideId);
    const bucketState = new Map<number, BucketLedgerState>();
    for (const id of bucketIds) {
      const b = getBucket(tx, id);
      bucketState.set(id, { monthlyLimit: b.monthlyLimit, currentSpent: b.currentSpent });
    }

    const plan = planSettlement({
      direction: input.direction,
      entries: open.map((e) => ({ id: e.id, remaining: e.remainingAmount, originBucketId: e.originBucketId })),
      amount: input.amount,
      accountBalance: account.balance,
      buckets: bucketState,
      bucketOverrideId: input.bucketOverrideId ?? null,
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
          bucketId: a.bucketId,
          accountBalanceBefore: a.accountBefore,
          accountBalanceAfter: a.accountAfter,
          bucketRemainingBefore: a.bucketRemainingBefore,
          bucketRemainingAfter: a.bucketRemainingAfter,
          timestamp,
        })
        .run();
    }

    tx.update(accounts).set({ balance: plan.finalAccountBalance }).where(eq(accounts.id, account.id)).run();
    for (const [bucketId, spent] of plan.finalBucketSpent) {
      tx.update(buckets).set({ currentSpent: spent }).where(eq(buckets.id, bucketId)).run();
    }

    const snap = summarizeSettlement(plan);
    return tx
      .insert(transactions)
      .values({
        type: 'settlement',
        amount: input.amount,
        title: input.direction === 'lent' ? `${person.name} paid you back` : `Paid ${person.name} back`,
        accountId: account.id,
        bucketId: snap.bucketId,
        accountBalanceBefore: snap.accountBalanceBefore,
        accountBalanceAfter: snap.accountBalanceAfter,
        bucketRemainingBefore: snap.bucketRemainingBefore,
        bucketRemainingAfter: snap.bucketRemainingAfter,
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
  /** The cash credits (they paid you) or charges (you paid) this bucket instead of each entry's origin. */
  bucketOverrideId?: number | null;
  timestamp?: number;
};

/**
 * Settles a person against their NET balance, atomically, on a pure cash basis.
 *
 * Opposing open `lent` / `borrowed` entries are cancelled first (oldest first) — a
 * ledger-only step that never touches an account or a bucket. Then `amount` of real cash
 * settles what is left, moving the account and a bucket together: credited when they pay
 * you, charged when you pay them. Every cleared entry ends at remaining 0 / `settled`.
 */
export function settleNet(input: SettleNetInput): Transaction {
  return db.transaction((tx) => {
    const person = getPerson(tx, input.personId);
    const account = getAccount(tx, input.accountId);
    if (input.bucketOverrideId != null) getBucket(tx, input.bucketOverrideId);

    const open = tx
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.personId, person.id), gt(ledgerEntries.remainingAmount, 0)))
      .orderBy(asc(ledgerEntries.createdAt), asc(ledgerEntries.id))
      .all();
    const byId = new Map(open.map((e) => [e.id, e]));

    const bucketIds = new Set<number>();
    for (const e of open) if (e.originBucketId !== null) bucketIds.add(e.originBucketId);
    if (input.bucketOverrideId != null) bucketIds.add(input.bucketOverrideId);
    const bucketState = new Map<number, BucketLedgerState>();
    for (const id of bucketIds) {
      const b = getBucket(tx, id);
      bucketState.set(id, { monthlyLimit: b.monthlyLimit, currentSpent: b.currentSpent });
    }

    const plan = planNetSettlement({
      entries: open.map((e) => ({
        id: e.id,
        direction: e.direction,
        remaining: e.remainingAmount,
        originBucketId: e.originBucketId,
        createdAt: e.createdAt,
      })),
      amount: input.amount,
      accountBalance: account.balance,
      buckets: bucketState,
      bucketOverrideId: input.bucketOverrideId ?? null,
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
    // Account before === after and no bucket mark them as "nothing moved".
    for (const o of plan.offsets) {
      const common = {
        personId: person.id,
        amount: o.amount,
        accountId: account.id,
        bucketId: null,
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
          bucketId: a.bucketId,
          accountBalanceBefore: a.accountBefore,
          accountBalanceAfter: a.accountAfter,
          bucketRemainingBefore: a.bucketRemainingBefore,
          bucketRemainingAfter: a.bucketRemainingAfter,
          timestamp,
        })
        .run();
    }

    if (plan.finalAccountBalance !== account.balance) {
      tx.update(accounts).set({ balance: plan.finalAccountBalance }).where(eq(accounts.id, account.id)).run();
    }
    for (const [bucketId, spent] of plan.finalBucketSpent) {
      tx.update(buckets).set({ currentSpent: spent }).where(eq(buckets.id, bucketId)).run();
      // Read it back: if a bucket move ever fails to land, roll everything back loudly
      // instead of leaving the ledger cleared while the bucket is out of step.
      if (getBucket(tx, bucketId).currentSpent !== spent) {
        throw new FinanceError('Couldn’t update the bucket, so nothing was saved.');
      }
    }

    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.log(
        '[settleNet]',
        JSON.stringify({
          entries: open.map((e) => ({ id: e.id, dir: e.direction, remaining: e.remainingAmount, originBucketId: e.originBucketId })),
          offsets: plan.offsets,
          cashDirection: plan.cashDirection,
          bucketsBefore: [...bucketState].map(([id, b]) => ({ id, spent: b.currentSpent })),
          bucketsAfter: [...plan.finalBucketSpent].map(([id, spent]) => ({ id, spent })),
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
        bucketId: snap.bucketId,
        accountBalanceBefore: snap.accountBalanceBefore,
        accountBalanceAfter: snap.accountBalanceAfter,
        bucketRemainingBefore: snap.bucketRemainingBefore,
        bucketRemainingAfter: snap.bucketRemainingAfter,
        timestamp,
      })
      .returning()
      .get();
  });
}
