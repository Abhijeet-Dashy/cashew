/**
 * Safe-to-Spend and burn-rate alerts. Pure functions over integer paise.
 *
 * Safe-to-spend = what is still unspent in each bucket, spread evenly over the days left in
 * THAT bucket's cycle. Overspent buckets contribute 0 (they never eat into other buckets'
 * room). Every figure is rounded DOWN to the paisa so the app never overstates what is safe.
 */
import { cycleInfo } from './cycle';
import { formatINR } from './money';

export type BucketBudget = {
  id: number;
  name: string;
  monthlyLimit: number;
  currentSpent: number;
  resetDay: number;
};

export type SafeToSpend = {
  /** Safe to spend per day across all buckets. */
  daily: number;
  /** Safe to spend over the next 7 days (or the rest of each bucket's cycle if shorter). */
  week: number;
  /** True when the real accounts hold less than the buckets would allow. */
  limitedByCash: boolean;
  /** Unspent budget that is not safe to treat as spendable, e.g. overspent amount. */
  overspent: number;
};

export function safeToSpend(buckets: readonly BucketBudget[], totalCash: number, now: Date): SafeToSpend {
  let daily = 0;
  let week = 0;
  let overspent = 0;
  for (const b of buckets) {
    const left = b.monthlyLimit - b.currentSpent;
    if (left <= 0) {
      overspent += -left;
      continue;
    }
    const days = Math.max(1, cycleInfo(b.resetDay, now).daysLeft);
    daily += Math.floor(left / days);
    week += Math.floor((left * Math.min(7, days)) / days);
  }
  const cash = Math.max(0, totalCash);
  const limitedByCash = daily > cash || week > cash;
  return { daily: Math.min(daily, cash), week: Math.min(week, cash), limitedByCash, overspent };
}

// ---------------------------------------------------------------------------------------
// Burn rate
// ---------------------------------------------------------------------------------------

/** Spending must lead the calendar by this many percentage points to raise a warning… */
export const BURN_MARGIN_PCT = 15;
/** …and at least a quarter of the bucket must be used, so one early purchase isn't alarming. */
export const BURN_MIN_USED_PCT = 25;

export type BurnAlert = {
  bucketId: number;
  name: string;
  level: 'over' | 'warn';
  /** Whole percent of the limit used (rounded down). */
  percentUsed: number;
  daysLeft: number;
  message: string;
};

const plural = (n: number) => (n === 1 ? '1 day' : `${n} days`);

/** Null when the bucket is on track. All comparisons are exact integer math. */
export function burnAlert(b: BucketBudget, now: Date): BurnAlert | null {
  const { daysInCycle, dayOfCycle, daysLeft } = cycleInfo(b.resetDay, now);
  const { monthlyLimit: limit, currentSpent: spent } = b;

  if (spent > limit) {
    const over = spent - limit;
    return {
      bucketId: b.id,
      name: b.name,
      level: 'over',
      percentUsed: limit > 0 ? Math.floor((spent * 100) / limit) : 100,
      daysLeft,
      message: `${b.name} is ${formatINR(over)} over budget with ${plural(daysLeft)} left`,
    };
  }
  if (limit <= 0 || spent <= 0) return null;

  // spent/limit − day/total ≥ 15%   ⇔   100·(spent·total − day·limit) ≥ 15·limit·total
  const outpaces = 100 * (spent * daysInCycle - dayOfCycle * limit) >= BURN_MARGIN_PCT * limit * daysInCycle;
  const usedEnough = spent * 100 >= BURN_MIN_USED_PCT * limit;
  if (!outpaces || !usedEnough) return null;

  const percentUsed = Math.floor((spent * 100) / limit);
  return {
    bucketId: b.id,
    name: b.name,
    level: 'warn',
    percentUsed,
    daysLeft,
    message: `${b.name} is ${percentUsed}% used with ${plural(daysLeft)} left`,
  };
}

/** Every alert, overspent buckets first, then by how far spending is ahead of the calendar. */
export function burnAlerts(buckets: readonly BucketBudget[], now: Date): BurnAlert[] {
  return buckets
    .map((b) => burnAlert(b, now))
    .filter((a): a is BurnAlert => a !== null)
    .sort((x, y) => (x.level === y.level ? y.percentUsed - x.percentUsed : x.level === 'over' ? -1 : 1));
}
