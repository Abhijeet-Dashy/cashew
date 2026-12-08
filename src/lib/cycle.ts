/**
 * Budget cycles. A category's cycle starts on its `resetDay` (1–28, local time) and runs until
 * the same day next month. Pure date math; "today" counts as a day of the cycle.
 */

export type CycleInfo = {
  /** Local midnight the current cycle began. */
  start: Date;
  /** Local midnight the next cycle begins (exclusive end of this one). */
  next: Date;
  daysInCycle: number;
  /** 1 on the first day of the cycle … daysInCycle on the last. */
  dayOfCycle: number;
  /** Days still available including today: daysInCycle on day 1, 1 on the last day. Never 0. */
  daysLeft: number;
};

/** Whole calendar days since an arbitrary epoch, immune to DST shifts. */
const dayIndex = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);

export const clampResetDay = (day: number) => Math.min(28, Math.max(1, Math.trunc(day) || 1));

/** The most recent `resetDay` at local midnight that is not after `now`. */
export function cycleStart(resetDay: number, now: Date): Date {
  const day = clampResetDay(resetDay);
  let start = new Date(now.getFullYear(), now.getMonth(), day);
  if (start.getTime() > now.getTime()) start = new Date(now.getFullYear(), now.getMonth() - 1, day);
  return start;
}

export function cycleInfo(resetDay: number, now: Date): CycleInfo {
  const day = clampResetDay(resetDay);
  const start = cycleStart(day, now);
  const next = new Date(start.getFullYear(), start.getMonth() + 1, day);
  const daysInCycle = dayIndex(next) - dayIndex(start);
  const dayOfCycle = dayIndex(now) - dayIndex(start) + 1;
  return { start, next, daysInCycle, dayOfCycle, daysLeft: daysInCycle - dayOfCycle + 1 };
}

/** Calendar-month bounds [start, end) in epoch ms, for Insights. `month0` is 0–11. */
export function monthRange(year: number, month0: number): { start: number; end: number; days: number } {
  const start = new Date(year, month0, 1);
  const end = new Date(year, month0 + 1, 1);
  return { start: start.getTime(), end: end.getTime(), days: dayIndex(end) - dayIndex(start) };
}
