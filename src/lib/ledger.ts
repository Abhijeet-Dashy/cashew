/**
 * Pure rules for splits, lent/borrowed ledger entries and settlements.
 * No database access: the DB layer feeds in current state and applies the result atomically.
 * All amounts are integer paise.
 */
import { FinanceError, assertAmount } from './accounting';

// ---------------------------------------------------------------------------------------
// Splitting
// ---------------------------------------------------------------------------------------

export type LentShare = { personId: number; amount: number };

/**
 * Splits `total` into `count` parts that sum EXACTLY to total. Leftover paise go to the
 * earliest parts one each (callers put the user first, so rounding never overcharges a friend).
 */
export function splitEqual(total: number, count: number): number[] {
  assertAmount(total);
  if (!Number.isInteger(count) || count < 1) throw new FinanceError('Pick at least one person.');
  const base = Math.floor(total / count);
  const extra = total - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Checks friends' shares against the bill and returns what's left as the user's own share.
 * The user's share can be 0 (they fully lent the money) but never negative.
 */
export function validateShares(total: number, shares: readonly LentShare[]): number {
  assertAmount(total);
  if (shares.length === 0) throw new FinanceError('Pick at least one person to split with.');
  const seen = new Set<number>();
  let sum = 0;
  for (const s of shares) {
    if (seen.has(s.personId)) throw new FinanceError('Each person can only appear once.');
    seen.add(s.personId);
    if (!Number.isInteger(s.amount) || s.amount <= 0) throw new FinanceError('Everyone needs an amount above zero.');
    sum += s.amount;
  }
  if (sum > total) throw new FinanceError('The shares add up to more than the total.');
  return total - sum;
}

/** What the split editor stores; amounts are derived from the live total when needed. */
export type LentConfig = {
  personIds: number[];
  /** Equal mode only: whether the user takes a share too. Off = the user fully lent it. */
  includeMe: boolean;
  /** Custom mode: exact amount per person (paise). Null = equal split. */
  custom: Record<number, number> | null;
};

export function resolveLentShares(total: number, cfg: LentConfig): { shares: LentShare[]; userShare: number } {
  if (cfg.personIds.length === 0) throw new FinanceError('Pick at least one person to split with.');

  if (cfg.custom) {
    const shares = cfg.personIds.map((personId) => ({ personId, amount: cfg.custom?.[personId] ?? 0 }));
    return { shares, userShare: validateShares(total, shares) };
  }

  const parts = splitEqual(total, cfg.personIds.length + (cfg.includeMe ? 1 : 0));
  // The user's part comes first (so they absorb rounding paise); friends take the rest.
  // The user's own share is then simply total − friends' shares, computed by validateShares.
  if (cfg.includeMe) parts.shift();
  const shares = cfg.personIds.map((personId, i) => ({ personId, amount: parts[i] ?? 0 }));
  return { shares, userShare: validateShares(total, shares) };
}

// ---------------------------------------------------------------------------------------
// Ledger status & balances
// ---------------------------------------------------------------------------------------

export type LedgerStatus = 'pending' | 'partial' | 'settled';

export function ledgerStatus(original: number, remaining: number): LedgerStatus {
  if (remaining <= 0) return 'settled';
  return remaining >= original ? 'pending' : 'partial';
}

type BalanceEntry = { personId: number; direction: 'lent' | 'borrowed'; remainingAmount: number };

export type PersonBalance = {
  /** Paise they still owe you. */
  owesYou: number;
  /** Paise you still owe them. */
  youOwe: number;
  /** owesYou − youOwe: positive = they owe you. */
  net: number;
};

export function personBalances(entries: readonly BalanceEntry[]): Map<number, PersonBalance> {
  const out = new Map<number, PersonBalance>();
  for (const e of entries) {
    const b = out.get(e.personId) ?? { owesYou: 0, youOwe: 0, net: 0 };
    if (e.direction === 'lent') b.owesYou += e.remainingAmount;
    else b.youOwe += e.remainingAmount;
    b.net = b.owesYou - b.youOwe;
    out.set(e.personId, b);
  }
  return out;
}

/**
 * Headline totals use each person's NET balance: if Asha owes you ₹5 and you owe her ₹10,
 * that is ₹5 you owe — not ₹5 owed to you plus ₹10 you owe.
 */
export function totals(balances: Iterable<PersonBalance>): { owedToYou: number; youOwe: number } {
  let owedToYou = 0;
  let youOwe = 0;
  for (const b of balances) {
    if (b.net > 0) owedToYou += b.net;
    else youOwe -= b.net;
  }
  return { owedToYou, youOwe };
}

// ---------------------------------------------------------------------------------------
// Settlement planning
// ---------------------------------------------------------------------------------------

export type SettleEntry = { id: number; remaining: number; originCategoryId: number | null };
/** `monthlyLimit` null = an unlimited category: spending is tracked but there is no "left". */
export type CategoryLedgerState = { monthlyLimit: number | null; currentSpent: number };

export type SettlementAllocation = {
  entryId: number;
  amount: number;
  newRemaining: number;
  accountBefore: number;
  accountAfter: number;
  /** Category credited (lent) or charged (borrowed); null when there is no category movement. */
  categoryId: number | null;
  categoryRemainingBefore: number | null;
  categoryRemainingAfter: number | null;
};

export type SettlementPlan = {
  allocations: SettlementAllocation[];
  finalAccountBalance: number;
  /** New `current_spent` for every category that was credited or charged. */
  finalCategorySpent: Map<number, number>;
};

/**
 * Applies a (full or partial) repayment across entries, oldest first. Real accounts and
 * virtual categories always move together (pure cash basis):
 *
 * - `lent` (a friend pays you back): account +amount AND the category is credited the same
 *   amount — the entry's ORIGIN category, or `categoryOverrideId` if the user redirected it.
 * - `borrowed` (you pay a friend back): account −amount AND the category is charged the same
 *   amount — pre-selected to the entry's origin category, or `categoryOverrideId`. A borrowed
 *   entry charges nothing when it is logged; the money moves only now.
 */
export function planSettlement(input: {
  direction: 'lent' | 'borrowed';
  entries: readonly SettleEntry[];
  amount: number;
  accountBalance: number;
  categories: ReadonlyMap<number, CategoryLedgerState>;
  categoryOverrideId?: number | null;
}): SettlementPlan {
  assertAmount(input.amount);
  const open = input.entries.filter((e) => e.remaining > 0);
  const owed = open.reduce((sum, e) => sum + e.remaining, 0);
  if (open.length === 0) throw new FinanceError('Nothing is owed here.');
  if (input.amount > owed) throw new FinanceError('That’s more than what’s owed.');

  const spent = new Map<number, number>();
  const limit = new Map<number, number | null>();
  for (const [id, b] of input.categories) {
    spent.set(id, b.currentSpent);
    limit.set(id, b.monthlyLimit);
  }
  const touched = new Set<number>();

  let left = input.amount;
  let balance = input.accountBalance;
  const allocations: SettlementAllocation[] = [];

  for (const entry of open) {
    if (left === 0) break;
    const take = Math.min(entry.remaining, left);
    left -= take;

    const accountBefore = balance;
    balance += input.direction === 'lent' ? take : -take;

    let categoryId: number | null = null;
    let before: number | null = null;
    let after: number | null = null;
    categoryId = input.categoryOverrideId ?? entry.originCategoryId;
    if (categoryId !== null) {
      const currentSpent = spent.get(categoryId);
      const categoryLimit = limit.get(categoryId);
      if (currentSpent === undefined || categoryLimit === undefined) {
        throw new FinanceError('That category no longer exists.');
      }
      // lent: they pay you, spending is credited back. borrowed: you pay, spending is charged.
      const newSpent = input.direction === 'lent' ? currentSpent - take : currentSpent + take;
      before = categoryLimit === null ? null : categoryLimit - currentSpent;
      spent.set(categoryId, newSpent);
      after = categoryLimit === null ? null : categoryLimit - newSpent;
      touched.add(categoryId);
    }

    allocations.push({
      entryId: entry.id,
      amount: take,
      newRemaining: entry.remaining - take,
      accountBefore,
      accountAfter: balance,
      categoryId,
      categoryRemainingBefore: before,
      categoryRemainingAfter: after,
    });
  }

  const finalCategorySpent = new Map<number, number>();
  for (const id of touched) finalCategorySpent.set(id, spent.get(id) as number);
  return { allocations, finalAccountBalance: balance, finalCategorySpent };
}

/**
 * Collapses per-entry allocations into the single Before → After snapshot stored on the
 * settlement transaction. The category part is only meaningful when ONE category was credited.
 */
export function summarizeSettlement(plan: SettlementPlan): {
  accountBalanceBefore: number;
  accountBalanceAfter: number;
  categoryId: number | null;
  categoryRemainingBefore: number | null;
  categoryRemainingAfter: number | null;
} {
  const first = plan.allocations[0];
  const last = plan.allocations[plan.allocations.length - 1];
  if (!first || !last) throw new FinanceError('Nothing to settle.');

  // Allocations without a category (e.g. the cash leg of a borrowed repayment) don't count.
  const withCategory = plan.allocations.filter((a) => a.categoryId !== null);
  const categoryIds = new Set(withCategory.map((a) => a.categoryId));
  const firstB = withCategory[0];
  const lastB = withCategory[withCategory.length - 1];
  const single = categoryIds.size === 1 && firstB && lastB ? { first: firstB, last: lastB } : null;

  return {
    accountBalanceBefore: first.accountBefore,
    accountBalanceAfter: last.accountAfter,
    categoryId: single ? single.first.categoryId : null,
    categoryRemainingBefore: single ? single.first.categoryRemainingBefore : null,
    categoryRemainingAfter: single ? single.last.categoryRemainingAfter : null,
  };
}

// ---------------------------------------------------------------------------------------
// Net settlement (auto-offset of opposing lent/borrowed entries)
// ---------------------------------------------------------------------------------------

export type NetEntry = {
  id: number;
  direction: 'lent' | 'borrowed';
  remaining: number;
  originCategoryId: number | null;
  /** Epoch ms; entries are consumed oldest first (id breaks ties). */
  createdAt: number;
};

/** One chunk of a lent entry cancelled against one borrowed entry. Ledger-only. */
export type OffsetPair = {
  lentEntryId: number;
  borrowedEntryId: number;
  amount: number;
};

export type NetSettlementPlan = {
  /** Who pays whom in cash after the offset; null when the two sides cancel exactly. */
  cashDirection: 'lent' | 'borrowed' | null;
  /** Total cancelled against each other — no cash and no category moves for this part. */
  offsetTotal: number;
  offsets: OffsetPair[];
  cash: SettlementPlan | null;
  /** Final `remaining` for every entry that changed. */
  finalRemaining: Map<number, number>;
  /** Offset legs (nothing moves) followed by cash legs — what the snapshot is built from. */
  allocations: SettlementAllocation[];
  finalAccountBalance: number;
  finalCategorySpent: Map<number, number>;
};

export const byAge = (a: { createdAt: number; id: number }, b: { createdAt: number; id: number }) =>
  a.createdAt - b.createdAt || a.id - b.id;

/** Net balance of a set of entries: positive = they owe you. */
export function netOf(entries: readonly Pick<NetEntry, 'direction' | 'remaining'>[]): {
  lent: number;
  borrowed: number;
  net: number;
} {
  let lent = 0;
  let borrowed = 0;
  for (const e of entries) {
    if (e.remaining <= 0) continue;
    if (e.direction === 'lent') lent += e.remaining;
    else borrowed += e.remaining;
  }
  return { lent, borrowed, net: lent - borrowed };
}

/**
 * Settles a person against their NET balance, on a pure cash basis.
 *
 * 1. Opposing open entries cancel first, oldest first, by min(totalLent, totalBorrowed).
 *    This only updates the ledger: no account and no category moves, because a borrowed entry
 *    charged nothing when it was logged and the lent side is simply being paid in kind.
 * 2. `amount` of real cash then settles what is left on the remaining side, and the account
 *    and a category always move together: a friend paying you credits both, paying a friend
 *    debits both (category = `categoryOverrideId` ?? the entry's origin category).
 *
 * `amount` may be 0 only to clear entries that cancel exactly (net = 0).
 */
export function planNetSettlement(input: {
  entries: readonly NetEntry[];
  amount: number;
  accountBalance: number;
  categories: ReadonlyMap<number, CategoryLedgerState>;
  /** The category the cash credits (lent) or charges (borrowed) instead of each entry's origin. */
  categoryOverrideId?: number | null;
}): NetSettlementPlan {
  if (!Number.isInteger(input.amount) || input.amount < 0) {
    throw new FinanceError('Amount must be a whole number of paise.');
  }
  const open = input.entries.filter((e) => e.remaining > 0).sort(byAge);
  if (open.length === 0) throw new FinanceError('Nothing is owed here.');

  const lent = open.filter((e) => e.direction === 'lent');
  const borrowed = open.filter((e) => e.direction === 'borrowed');
  const { lent: totalLent, borrowed: totalBorrowed, net } = netOf(open);
  const owed = Math.abs(net);
  if (input.amount > owed) throw new FinanceError('That’s more than what’s owed.');
  const offsetTotal = Math.min(totalLent, totalBorrowed);
  if (input.amount === 0 && offsetTotal === 0) throw new FinanceError('Enter an amount.');

  const remaining = new Map(open.map((e) => [e.id, e.remaining]));

  // 1. cross-offset, FIFO on both sides (ledger only)
  const offsets: OffsetPair[] = [];
  const allocations: SettlementAllocation[] = [];
  let left = offsetTotal;
  let li = 0;
  let bi = 0;
  while (left > 0) {
    const l = lent[li];
    const b = borrowed[bi];
    if (!l || !b) break; // unreachable: offsetTotal ≤ both totals
    const lRem = remaining.get(l.id) as number;
    const bRem = remaining.get(b.id) as number;
    const take = Math.min(lRem, bRem, left);

    remaining.set(l.id, lRem - take);
    remaining.set(b.id, bRem - take);
    left -= take;
    if (lRem - take === 0) li++;
    if (bRem - take === 0) bi++;

    offsets.push({ lentEntryId: l.id, borrowedEntryId: b.id, amount: take });
    allocations.push({
      entryId: l.id,
      amount: take,
      newRemaining: lRem - take,
      accountBefore: input.accountBalance,
      accountAfter: input.accountBalance, // an offset moves no cash
      categoryId: null,
      categoryRemainingBefore: null,
      categoryRemainingAfter: null,
    });
  }

  // 2. real cash against whichever side is left
  const cashDirection: 'lent' | 'borrowed' | null = net > 0 ? 'lent' : net < 0 ? 'borrowed' : null;
  let cash: SettlementPlan | null = null;
  if (input.amount > 0 && cashDirection) {
    cash = planSettlement({
      direction: cashDirection,
      entries: (cashDirection === 'lent' ? lent : borrowed).map((e) => ({
        id: e.id,
        remaining: remaining.get(e.id) as number,
        originCategoryId: e.originCategoryId,
      })),
      amount: input.amount,
      accountBalance: input.accountBalance,
      categories: input.categories,
      categoryOverrideId: input.categoryOverrideId ?? null,
    });
    for (const a of cash.allocations) remaining.set(a.entryId, a.newRemaining);
    allocations.push(...cash.allocations);
  }

  const finalRemaining = new Map<number, number>();
  for (const e of open) {
    if (remaining.get(e.id) !== e.remaining) finalRemaining.set(e.id, remaining.get(e.id) as number);
  }

  return {
    cashDirection,
    offsetTotal,
    offsets,
    cash,
    finalRemaining,
    allocations,
    finalAccountBalance: cash ? cash.finalAccountBalance : input.accountBalance,
    finalCategorySpent: cash ? cash.finalCategorySpent : new Map(),
  };
}

/** Whether a settlement moved cash into an account, out of one, or only evened out entries. */
export function settlementFlow(before: number | null, after: number | null): 'in' | 'out' | 'even' {
  if (before === null || after === null || before === after) return 'even';
  return after > before ? 'in' : 'out';
}
