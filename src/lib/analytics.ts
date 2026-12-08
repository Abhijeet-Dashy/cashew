/**
 * Insights math, derived from the transaction log (never from the running `current_spent`,
 * so a budget-cycle reset can't rewrite history). All amounts are integer paise.
 *
 * What counts as spending (pure cash basis, matching how categories move):
 *  - an expense paid from an account: +amount to its category
 *  - a lent repayment credited back to a category: −amount (reduces net spend)
 *  - a borrowed repayment charged to a category: +amount
 *  - a borrowed entry just logged, entry offsets, and TRANSFERS: nothing.
 * Settlements are read from the per-entry `settlements` rows, which carry exact category and
 * account snapshots even when one payment spans several categories.
 *
 * Deleting a category nulls `category_id` on its history. That spend must not vanish from the
 * totals, so a null-category expense or cash settlement still counts — it is just "uncategorised".
 */

export type TxLike = {
  type: 'expense' | 'income' | 'transfer' | 'settlement';
  amount: number;
  accountId: number | null;
  categoryId: number | null;
  timestamp: number;
};

export type SettlementLike = {
  amount: number;
  accountId: number;
  categoryId: number | null;
  accountBalanceBefore: number;
  accountBalanceAfter: number;
  timestamp: number;
};

/** `categoryId` is null for spend whose category was deleted: it counts in totals but has no category row. */
export type SpendEvent = { ts: number; categoryId: number | null; /** change in `current_spent` */ delta: number };
export type CashEvent = { ts: number; accountId: number; kind: 'income' | 'expense' | 'settleIn' | 'settleOut'; amount: number };

export function spendEvents(txs: readonly TxLike[], settlements: readonly SettlementLike[]): SpendEvent[] {
  const out: SpendEvent[] = [];
  for (const t of txs) {
    if (t.type === 'expense' && t.accountId !== null) {
      out.push({ ts: t.timestamp, categoryId: t.categoryId, delta: t.amount });
    }
  }
  for (const s of settlements) {
    // A lent repayment (account went up) credits the category; a borrowed repayment charges it.
    // Direction comes from the cash movement, so it works for categories with no limit too.
    // Offsets move no cash (change 0) and are skipped; a null category here means it was deleted.
    const change = s.accountBalanceAfter - s.accountBalanceBefore;
    if (change > 0) out.push({ ts: s.timestamp, categoryId: s.categoryId, delta: -s.amount });
    else if (change < 0) out.push({ ts: s.timestamp, categoryId: s.categoryId, delta: s.amount });
  }
  return out;
}

export function cashEvents(txs: readonly TxLike[], settlements: readonly SettlementLike[]): CashEvent[] {
  const out: CashEvent[] = [];
  for (const t of txs) {
    if (t.accountId === null) continue;
    if (t.type === 'income') out.push({ ts: t.timestamp, accountId: t.accountId, kind: 'income', amount: t.amount });
    else if (t.type === 'expense') out.push({ ts: t.timestamp, accountId: t.accountId, kind: 'expense', amount: t.amount });
  }
  for (const s of settlements) {
    const change = s.accountBalanceAfter - s.accountBalanceBefore;
    if (change > 0) out.push({ ts: s.timestamp, accountId: s.accountId, kind: 'settleIn', amount: change });
    else if (change < 0) out.push({ ts: s.timestamp, accountId: s.accountId, kind: 'settleOut', amount: -change });
  }
  return out;
}

export type AccountSpendEvent = { ts: number; accountId: number; /** change in the account's net monthly spend */ delta: number };

/**
 * Net spend per ACCOUNT: expenses and repayments you pay out add to it, repayments you
 * receive reduce it. Income and transfers are not spending.
 */
export function accountSpendEvents(txs: readonly TxLike[], settlements: readonly SettlementLike[]): AccountSpendEvent[] {
  const out: AccountSpendEvent[] = [];
  for (const t of txs) {
    if (t.type === 'expense' && t.accountId !== null) out.push({ ts: t.timestamp, accountId: t.accountId, delta: t.amount });
  }
  for (const s of settlements) {
    const change = s.accountBalanceAfter - s.accountBalanceBefore;
    if (change !== 0) out.push({ ts: s.timestamp, accountId: s.accountId, delta: -change });
  }
  return out;
}

type Range = { start: number; end: number };
const within = (ts: number, r: Range) => ts >= r.start && ts < r.end;

export type SpendSummary = {
  /** Money spent: expenses plus borrowed repayments. */
  spent: number;
  /** Repayments credited back to categories. */
  creditedBack: number;
  /** spent − creditedBack. */
  net: number;
  byCategory: Map<number, number>;
  /** Net spend whose category was deleted (already included in spent / creditedBack / net). */
  uncategorized: number;
};

export function spendSummary(events: readonly SpendEvent[], range: Range): SpendSummary {
  let spent = 0;
  let creditedBack = 0;
  let uncategorized = 0;
  const byCategory = new Map<number, number>();
  for (const e of events) {
    if (!within(e.ts, range)) continue;
    if (e.delta > 0) spent += e.delta;
    else creditedBack += -e.delta;
    if (e.categoryId === null) uncategorized += e.delta;
    else byCategory.set(e.categoryId, (byCategory.get(e.categoryId) ?? 0) + e.delta);
  }
  return { spent, creditedBack, net: spent - creditedBack, byCategory, uncategorized };
}

/** Cumulative net spend at the end of each day of the month, up to `throughDay` (1-based). */
export function dailyCumulativeNet(events: readonly SpendEvent[], range: Range, days: number, throughDay: number): number[] {
  const perDay = new Array<number>(days).fill(0);
  for (const e of events) {
    if (!within(e.ts, range)) continue;
    const day = new Date(e.ts).getDate() - 1;
    perDay[day] = (perDay[day] ?? 0) + e.delta;
  }
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < Math.min(days, throughDay); i++) {
    run += perDay[i] ?? 0;
    out.push(run);
  }
  return out;
}

export type CashSummary = {
  moneyIn: number;
  moneyOut: number;
  net: number;
  income: number;
  byAccount: Map<number, { in: number; out: number; net: number }>;
};

/** Account cashflow. Transfers are not events, so they can never appear here. */
export function cashSummary(events: readonly CashEvent[], range: Range): CashSummary {
  let moneyIn = 0;
  let moneyOut = 0;
  let income = 0;
  const byAccount = new Map<number, { in: number; out: number; net: number }>();
  for (const e of events) {
    if (!within(e.ts, range)) continue;
    const row = byAccount.get(e.accountId) ?? { in: 0, out: 0, net: 0 };
    if (e.kind === 'income' || e.kind === 'settleIn') {
      moneyIn += e.amount;
      row.in += e.amount;
      if (e.kind === 'income') income += e.amount;
    } else {
      moneyOut += e.amount;
      row.out += e.amount;
    }
    row.net = row.in - row.out;
    byAccount.set(e.accountId, row);
  }
  return { moneyIn, moneyOut, net: moneyIn - moneyOut, income, byAccount };
}

/** Net spend for each of the last `count` calendar months ending at (year, month0), oldest first. */
export function monthlyNetTrend(events: readonly SpendEvent[], year: number, month0: number, count: number) {
  const out: { year: number; month0: number; net: number }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(year, month0 - i, 1);
    const start = d.getTime();
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
    out.push({ year: d.getFullYear(), month0: d.getMonth(), net: spendSummary(events, { start, end }).net });
  }
  return out;
}
