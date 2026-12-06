/**
 * Pure accounting rules for the two-layer model (real accounts + virtual buckets).
 * No database access here: every function takes current state and returns the next state
 * plus the Before → After snapshot to persist. The DB layer applies the result atomically.
 * All amounts are integer paise.
 */

export class FinanceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FinanceError';
  }
}

export type AccountState = { balance: number };
export type BucketState = { monthlyLimit: number; currentSpent: number };

export const bucketRemaining = (b: BucketState): number => b.monthlyLimit - b.currentSpent;

export function assertAmount(amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new FinanceError('Amount must be a positive whole number of paise.');
  }
}

export type ExpensePlan = {
  newBalance: number;
  newSpent: number;
  snapshot: {
    accountBalanceBefore: number;
    accountBalanceAfter: number;
    bucketRemainingBefore: number;
    bucketRemainingAfter: number;
  };
};

/** Spending deducts from BOTH the chosen real account and the chosen bucket. */
export function planExpense(account: AccountState, bucket: BucketState, amount: number): ExpensePlan {
  assertAmount(amount);
  const newBalance = account.balance - amount;
  const newSpent = bucket.currentSpent + amount;
  return {
    newBalance,
    newSpent,
    snapshot: {
      accountBalanceBefore: account.balance,
      accountBalanceAfter: newBalance,
      bucketRemainingBefore: bucketRemaining(bucket),
      bucketRemainingAfter: bucket.monthlyLimit - newSpent,
    },
  };
}

export type IncomePlan = {
  newBalance: number;
  snapshot: { accountBalanceBefore: number; accountBalanceAfter: number };
};

/** Income only touches the real account; buckets are spending limits, not savings. */
export function planIncome(account: AccountState, amount: number): IncomePlan {
  assertAmount(amount);
  const newBalance = account.balance + amount;
  return {
    newBalance,
    snapshot: { accountBalanceBefore: account.balance, accountBalanceAfter: newBalance },
  };
}

export type AccountTransferPlan = {
  newFromBalance: number;
  newToBalance: number;
  snapshot: { accountBalanceBefore: number; accountBalanceAfter: number };
};

/** Account → Account (e.g. ATM withdrawal). Balances only — never an expense. */
export function planAccountTransfer(
  from: AccountState,
  to: AccountState,
  amount: number,
): AccountTransferPlan {
  assertAmount(amount);
  const newFromBalance = from.balance - amount;
  return {
    newFromBalance,
    newToBalance: to.balance + amount,
    snapshot: { accountBalanceBefore: from.balance, accountBalanceAfter: newFromBalance },
  };
}

export type BucketTransferPlan = {
  newFromLimit: number;
  newToLimit: number;
  snapshot: { bucketRemainingBefore: number; bucketRemainingAfter: number };
};

/**
 * Bucket → Bucket: moves allocation (limit), never spending. You can only move budget that
 * hasn't been spent yet, so the source can't drop below what it already spent.
 */
export function planBucketTransfer(
  from: BucketState,
  to: BucketState,
  amount: number,
): BucketTransferPlan {
  assertAmount(amount);
  if (amount > bucketRemaining(from)) {
    throw new FinanceError('You can only move budget that is still unspent.');
  }
  const newFromLimit = from.monthlyLimit - amount;
  return {
    newFromLimit,
    newToLimit: to.monthlyLimit + amount,
    snapshot: {
      bucketRemainingBefore: bucketRemaining(from),
      bucketRemainingAfter: newFromLimit - from.currentSpent,
    },
  };
}
