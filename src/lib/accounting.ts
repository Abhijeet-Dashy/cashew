/**
 * Pure accounting rules for the two-layer model (real accounts + virtual categories).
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

export type AccountState = { balance: number; /** Net spent this month; counted from 0 when absent. */ currentMonthSpent?: number };
/** `monthlyLimit` is optional: null means "track spending only" (no limit, no "left"). */
export type CategoryState = { monthlyLimit: number | null; currentSpent: number };

/** What's left under the limit, or null when the category has no limit. */
export const categoryRemaining = (b: CategoryState): number | null =>
  b.monthlyLimit === null ? null : b.monthlyLimit - b.currentSpent;

/** `categoryRemaining` for a hypothetical new spent amount. */
export const remainingAfterSpent = (b: CategoryState, newSpent: number): number | null =>
  b.monthlyLimit === null ? null : b.monthlyLimit - newSpent;

export function assertAmount(amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new FinanceError('Amount must be a positive whole number of paise.');
  }
}

export type ExpensePlan = {
  newBalance: number;
  newSpent: number;
  /** The account's net spend this month after this expense. */
  newMonthSpent: number;
  snapshot: {
    accountBalanceBefore: number;
    accountBalanceAfter: number;
    /** Null when the category has no limit, so there is no "left" to show. */
    categoryRemainingBefore: number | null;
    categoryRemainingAfter: number | null;
  };
};

/** Spending deducts from BOTH the chosen real account and the chosen category. */
export function planExpense(account: AccountState, category: CategoryState, amount: number): ExpensePlan {
  assertAmount(amount);
  const newBalance = account.balance - amount;
  const newSpent = category.currentSpent + amount;
  return {
    newBalance,
    newSpent,
    newMonthSpent: (account.currentMonthSpent ?? 0) + amount,
    snapshot: {
      accountBalanceBefore: account.balance,
      accountBalanceAfter: newBalance,
      categoryRemainingBefore: categoryRemaining(category),
      categoryRemainingAfter: remainingAfterSpent(category, newSpent),
    },
  };
}

export type IncomePlan = {
  newBalance: number;
  snapshot: { accountBalanceBefore: number; accountBalanceAfter: number };
};

/** Income only touches the real account; categories are spending limits, not savings. */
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

export type CategoryTransferPlan = {
  newFromLimit: number;
  newToLimit: number;
  snapshot: { categoryRemainingBefore: number; categoryRemainingAfter: number };
};

/**
 * Category → Category: moves allocation (limit), never spending. You can only move budget that
 * hasn't been spent yet, so the source can't drop below what it already spent.
 */
export function planCategoryTransfer(
  from: CategoryState,
  to: CategoryState,
  amount: number,
): CategoryTransferPlan {
  assertAmount(amount);
  if (from.monthlyLimit === null || to.monthlyLimit === null) {
    throw new FinanceError('Both categories need a monthly limit before you can move budget between them.');
  }
  if (amount > from.monthlyLimit - from.currentSpent) {
    throw new FinanceError('You can only move budget that is still unspent.');
  }
  const newFromLimit = from.monthlyLimit - amount;
  return {
    newFromLimit,
    newToLimit: to.monthlyLimit + amount,
    snapshot: {
      categoryRemainingBefore: from.monthlyLimit - from.currentSpent,
      categoryRemainingAfter: newFromLimit - from.currentSpent,
    },
  };
}
