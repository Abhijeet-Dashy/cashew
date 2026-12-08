/**
 * Pure helpers behind the Activity tab's monthly pager: month bucketing, the cash-flow summary
 * bar, per-day net totals and the filter chips. No React, no database. Amounts are integer paise.
 *
 * Months and days are LOCAL calendar months/days (the same convention as `dayKey`), computed
 * from `Date` getters, so 23:59:59 on the last day and 00:00:00 on the 1st never bleed across.
 *
 * Cash basis — what moves money in or out of the user's own accounts:
 *  - income                       → inflow  (+amount)
 *  - expense paid from an account → outflow (+amount); a "borrowed" expense (no account, a friend
 *                                   paid) moves no cash yet, so it counts for nothing
 *  - settlement                   → direction and size come from the account balance snapshot:
 *                                   up = inflow, down = outflow, unchanged = "ledger only" → nothing
 *  - transfer (account→account or category→category) → nothing, so shuffling your own money
 *                                   never inflates a month.
 * Because net is computed as `inflow − outflow` (gross cash in vs gross cash out, nothing netted),
 * the three figures on the summary bar always reconcile exactly.
 */

export type ActivityTx = {
  type: 'expense' | 'income' | 'transfer' | 'settlement';
  amount: number;
  accountId: number | null;
  timestamp: number;
  accountBalanceBefore: number | null;
  accountBalanceAfter: number | null;
};

export type CashFlow = { inflow: number; outflow: number };

const ZERO: CashFlow = { inflow: 0, outflow: 0 };

/** The real cash this transaction moved in/out of the user's accounts (zeros if none). */
export function cashFlowOf(t: ActivityTx): CashFlow {
  switch (t.type) {
    case 'income':
      return t.accountId === null ? ZERO : { inflow: t.amount, outflow: 0 };
    case 'expense':
      return t.accountId === null ? ZERO : { inflow: 0, outflow: t.amount };
    case 'settlement': {
      if (t.accountBalanceBefore === null || t.accountBalanceAfter === null) return ZERO;
      const change = t.accountBalanceAfter - t.accountBalanceBefore;
      if (change > 0) return { inflow: change, outflow: 0 };
      if (change < 0) return { inflow: 0, outflow: -change };
      return ZERO; // ledger only: entries cancelled each other, no cash moved
    }
    case 'transfer':
      return ZERO;
  }
}

export type MonthSummary = { inflow: number; outflow: number; net: number };

/** The summary bar's three figures. `inflow − outflow === net` by construction. */
export function summarize(txs: readonly ActivityTx[]): MonthSummary {
  let inflow = 0;
  let outflow = 0;
  for (const t of txs) {
    const f = cashFlowOf(t);
    inflow += f.inflow;
    outflow += f.outflow;
  }
  return { inflow, outflow, net: inflow - outflow };
}

// ---------------------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------------------

/** A calendar month as one integer: year × 12 + month0 (Jan = 0). Consecutive months differ by 1. */
export type MonthId = number;

export const monthIdOf = (year: number, month0: number): MonthId => year * 12 + month0;
export const monthIdFromTs = (ts: number): MonthId => {
  const d = new Date(ts);
  return monthIdOf(d.getFullYear(), d.getMonth());
};
export const yearOfMonth = (id: MonthId): number => Math.floor(id / 12);
export const month0OfMonth = (id: MonthId): number => id - yearOfMonth(id) * 12;

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const monthName = (id: MonthId): string => MONTH_NAMES[month0OfMonth(id)] ?? '';

/** First millisecond of the month (local). */
export const monthStart = (id: MonthId): number => new Date(yearOfMonth(id), month0OfMonth(id), 1).getTime();
/** First millisecond of the NEXT month (exclusive upper bound). */
export const monthEnd = (id: MonthId): number => monthStart(id + 1);

/**
 * The scrollable month range, oldest → newest: from the earliest transaction's month (or 12
 * months back when there are no transactions) through 2 months ahead of `now` (or the latest
 * transaction's month, if that is later). Always contains the current month.
 */
export function monthRange(txs: readonly Pick<ActivityTx, 'timestamp'>[], now: Date): MonthId[] {
  const current = monthIdOf(now.getFullYear(), now.getMonth());
  let first = txs.length === 0 ? current - 12 : current;
  let last = current + 2;
  for (const t of txs) {
    const id = monthIdFromTs(t.timestamp);
    if (id < first) first = id;
    if (id > last) last = id;
  }
  const out: MonthId[] = [];
  for (let id = first; id <= last; id++) out.push(id);
  return out;
}

/** Groups transactions by month. Within a month the input order is preserved. */
export function bucketByMonth<T extends Pick<ActivityTx, 'timestamp'>>(txs: readonly T[]): Map<MonthId, T[]> {
  const out = new Map<MonthId, T[]>();
  for (const t of txs) {
    const id = monthIdFromTs(t.timestamp);
    const list = out.get(id);
    if (list) list.push(t);
    else out.set(id, [t]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------

export type ActivityFilter = 'all' | 'expense' | 'income' | 'transfer' | 'settlement';

export function applyFilter<T extends Pick<ActivityTx, 'type'>>(txs: readonly T[], filter: ActivityFilter): T[] {
  return filter === 'all' ? [...txs] : txs.filter((t) => t.type === filter);
}

// ---------------------------------------------------------------------------------------
// Day groups
// ---------------------------------------------------------------------------------------

/** "Monday 7 December" */
export function formatDayHeader(ts: number): string {
  const d = new Date(ts);
  return `${WEEKDAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
}

const startOfLocalDay = (ts: number): number => {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export type DaySection<T> = {
  /** Local midnight of the day. */
  key: number;
  title: string;
  /** Net cash of the day's transactions (transfers and ledger-only offsets contribute 0). */
  net: number;
  /** False when nothing that day moved cash, so the header should not show a net at all. */
  hasCash: boolean;
  data: T[];
};

/** Groups a month's transactions by local day, newest day first, newest transaction first. */
export function groupByDay<T extends ActivityTx>(txs: readonly T[]): DaySection<T>[] {
  const sorted = [...txs].sort((a, b) => b.timestamp - a.timestamp);
  const out: DaySection<T>[] = [];
  for (const t of sorted) {
    const key = startOfLocalDay(t.timestamp);
    let section = out[out.length - 1];
    if (!section || section.key !== key) {
      section = { key, title: formatDayHeader(t.timestamp), net: 0, hasCash: false, data: [] };
      out.push(section);
    }
    const f = cashFlowOf(t);
    section.net += f.inflow - f.outflow;
    if (f.inflow !== 0 || f.outflow !== 0) section.hasCash = true;
    section.data.push(t);
  }
  return out;
}
