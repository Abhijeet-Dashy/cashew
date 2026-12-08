/**
 * Safe-to-Spend and burn-rate alerts. Pure functions over integer paise.
 *
 * Only things WITH a monthly limit take part: a category or account whose limit is null is
 * tracked for Insights but never produces an allowance or an alert (and never a NaN).
 *
 * Allowance = what is still unspent under a limit, spread evenly over the days left in THAT
 * item's cycle. Overspent items contribute 0 (they never eat into another item's room). When
 * both category limits and account limits exist, you are only safe up to the smaller of the
 * two, and never beyond the money actually in your accounts. Every figure rounds DOWN to the
 * paisa so the app never overstates what is safe.
 */
import { cycleInfo } from './cycle';
import { formatINR } from './money';

export type LimitItem = {
  id: number;
  name: string;
  kind: 'category' | 'account';
  /** Null = no limit: ignored by Safe-to-Spend and burn-rate. */
  limit: number | null;
  /** Net spent this cycle. */
  spent: number;
  /** Day of month the cycle resets (accounts use 1: the calendar month). */
  resetDay: number;
};

type CategoryRow = { id: number; name: string; monthlyLimit: number | null; currentSpent: number; resetDay: number; parentCategoryId?: number | null };
type AccountRow = { id: number; name: string; monthlySpendingLimit: number | null; currentMonthSpent: number };

export const categoryItem = (c: CategoryRow): LimitItem => ({
  id: c.id, name: c.name, kind: 'category', limit: c.monthlyLimit, spent: c.currentSpent, resetDay: c.resetDay,
});
/**
 * Categories that set the Safe-to-Spend allowance, without counting any money twice. A parent's
 * spend already includes its sub-categories, so: a parent WITH a limit stands for its whole
 * family (its sub-category limits are inner caps and add nothing); a parent without a limit
 * hands over to whichever of its sub-categories do have one.
 */
export function allowanceItems(categories: readonly CategoryRow[]): LimitItem[] {
  const out: LimitItem[] = [];
  for (const c of categories) {
    if (c.parentCategoryId != null) continue;
    if (c.monthlyLimit !== null) {
      out.push(categoryItem(c));
      continue;
    }
    for (const child of categories) if (child.parentCategoryId === c.id && child.monthlyLimit !== null) out.push(categoryItem(child));
  }
  return out;
}

export const accountItem = (a: AccountRow): LimitItem => ({
  id: a.id, name: a.name, kind: 'account', limit: a.monthlySpendingLimit, spent: a.currentMonthSpent, resetDay: 1,
});

/** Account limits for a whole list, on the app-wide cycle (the Settings reset day). */
export const accountItems = (accts: readonly AccountRow[], resetDay: number): LimitItem[] =>
  accts.map((a) => ({ ...accountItem(a), resetDay }));

export type SafeToSpend = {
  /** Safe to spend per day. */
  daily: number;
  /** Safe to spend over the next 7 days (or the rest of each cycle if shorter). */
  week: number;
  /** False when nothing has a limit, so there is nothing to compute. */
  hasLimits: boolean;
  /** True when the real accounts hold less than the limits would allow. */
  limitedByCash: boolean;
  /** Total amount by which limited items are over their limit. */
  overspent: number;
};

type Allowance = { daily: number; week: number; overspent: number };

function allowance(items: readonly LimitItem[], now: Date): Allowance | null {
  const limited = items.filter((i) => i.limit !== null);
  if (limited.length === 0) return null;
  let daily = 0;
  let week = 0;
  let overspent = 0;
  for (const i of limited) {
    const left = (i.limit as number) - i.spent;
    if (left <= 0) {
      overspent += -left;
      continue;
    }
    const days = Math.max(1, cycleInfo(i.resetDay, now).daysLeft);
    daily += Math.floor(left / days);
    week += Math.floor((left * Math.min(7, days)) / days);
  }
  return { daily, week, overspent };
}

export function safeToSpend(
  categories: readonly LimitItem[],
  accounts: readonly LimitItem[],
  totalCash: number,
  now: Date,
): SafeToSpend {
  const parts = [allowance(categories, now), allowance(accounts, now)].filter((a): a is Allowance => a !== null);
  if (parts.length === 0) return { daily: 0, week: 0, hasLimits: false, limitedByCash: false, overspent: 0 };

  const daily = Math.min(...parts.map((p) => p.daily));
  const week = Math.min(...parts.map((p) => p.week));
  const cash = Math.max(0, totalCash);
  return {
    daily: Math.min(daily, cash),
    week: Math.min(week, cash),
    hasLimits: true,
    limitedByCash: daily > cash || week > cash,
    overspent: parts.reduce((sum, p) => sum + p.overspent, 0),
  };
}

// ---------------------------------------------------------------------------------------
// Burn rate
// ---------------------------------------------------------------------------------------

/** Spending must lead the calendar by this many percentage points to raise a warning… */
export const BURN_MARGIN_PCT = 15;
/** …and at least a quarter of the limit must be used, so one early purchase isn't alarming. */
export const BURN_MIN_USED_PCT = 25;

export type BurnAlert = {
  id: number;
  kind: 'category' | 'account';
  name: string;
  level: 'over' | 'warn';
  /** Whole percent of the limit used (rounded down). */
  percentUsed: number;
  daysLeft: number;
  message: string;
};

const plural = (n: number) => (n === 1 ? '1 day' : `${n} days`);

/** Null when on track — and always null for an item with no limit. Exact integer math. */
export function burnAlert(item: LimitItem, now: Date): BurnAlert | null {
  if (item.limit === null) return null;
  const { limit, spent } = { limit: item.limit, spent: item.spent };
  const { daysInCycle, dayOfCycle, daysLeft } = cycleInfo(item.resetDay, now);
  const base = { id: item.id, kind: item.kind, name: item.name, daysLeft } as const;

  if (spent > limit) {
    return {
      ...base,
      level: 'over',
      percentUsed: limit > 0 ? Math.floor((spent * 100) / limit) : 100,
      message: `${item.name} is ${formatINR(spent - limit)} over its limit with ${plural(daysLeft)} left`,
    };
  }
  if (limit <= 0 || spent <= 0) return null;

  // spent/limit − day/total ≥ 15%   ⇔   100·(spent·total − day·limit) ≥ 15·limit·total
  const outpaces = 100 * (spent * daysInCycle - dayOfCycle * limit) >= BURN_MARGIN_PCT * limit * daysInCycle;
  const usedEnough = spent * 100 >= BURN_MIN_USED_PCT * limit;
  if (!outpaces || !usedEnough) return null;

  const percentUsed = Math.floor((spent * 100) / limit);
  return { ...base, level: 'warn', percentUsed, message: `${item.name} is ${percentUsed}% used with ${plural(daysLeft)} left` };
}

/** Every alert, overspent first, then by how much of the limit is used. Unlimited items never appear. */
export function burnAlerts(items: readonly LimitItem[], now: Date): BurnAlert[] {
  return items
    .map((i) => burnAlert(i, now))
    .filter((a): a is BurnAlert => a !== null)
    .sort((x, y) => (x.level === y.level ? y.percentUsed - x.percentUsed : x.level === 'over' ? -1 : 1));
}
