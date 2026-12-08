/**
 * Everything the Stream Detail screen shows, as pure functions over integer paise.
 *
 * Cash basis: a stream's NET spend is its tagged expenses minus the repayments friends made
 * on its tagged splits. Transfers are never part of it. A subcategory's spend rolls up into
 * its parent exactly once, so a parent's total is (its own spend + its children's) and the
 * stream total is the sum of the parents' totals — nothing is counted twice.
 */
import { inWindow, type StreamWindow } from './streams';

export type CategoryNode = {
  id: number;
  name: string;
  icon: string;
  color: string;
  parentCategoryId: number | null;
};

type TxLike = {
  id: number;
  type: string;
  amount: number;
  title: string;
  accountId: number | null;
  categoryId: number | null;
  streamId: number | null;
  timestamp: number;
};
type EntryLike = { id: number; transactionId: number; direction: string };
type SettlementLike = {
  id: number;
  ledgerEntryId: number;
  personId: number;
  amount: number;
  accountId: number;
  categoryId: number | null;
  accountBalanceBefore: number;
  accountBalanceAfter: number;
  timestamp: number;
};

/** A friend paying back part of a stream-tagged split. */
export type Repayment = {
  id: number;
  amount: number;
  timestamp: number;
  personId: number;
  accountId: number;
  /** The category the money was credited to (the split's category, unless redirected). */
  categoryId: number | null;
};

/**
 * Repayments received against splits that were tagged to this stream. Only real cash counts:
 * an entry offset (account unchanged) is ledger-only and never reduces spend.
 */
export function streamRepayments(
  streamId: number,
  txs: readonly TxLike[],
  entries: readonly EntryLike[],
  settlements: readonly SettlementLike[],
): Repayment[] {
  const taggedTx = new Set(txs.filter((t) => t.type === 'expense' && t.streamId === streamId).map((t) => t.id));
  const lentFromTagged = new Set(entries.filter((e) => e.direction === 'lent' && taggedTx.has(e.transactionId)).map((e) => e.id));
  return settlements
    .filter((s) => lentFromTagged.has(s.ledgerEntryId) && s.accountBalanceAfter > s.accountBalanceBefore)
    .map((s) => ({ id: s.id, amount: s.amount, timestamp: s.timestamp, personId: s.personId, accountId: s.accountId, categoryId: s.categoryId }));
}

// ---------------------------------------------------------------------------------------
// Spend items → category tree
// ---------------------------------------------------------------------------------------

export type SpendItem = { ts: number; categoryId: number | null; /** + spend, − repayment */ delta: number; credit: boolean };

export function spendItems(
  streamId: number,
  txs: readonly TxLike[],
  repayments: readonly Repayment[],
  window: StreamWindow,
): SpendItem[] {
  const out: SpendItem[] = [];
  for (const t of txs) {
    if (t.type === 'expense' && t.streamId === streamId && inWindow(t.timestamp, window)) {
      out.push({ ts: t.timestamp, categoryId: t.categoryId, delta: t.amount, credit: false });
    }
  }
  for (const r of repayments) {
    if (inWindow(r.timestamp, window)) out.push({ ts: r.timestamp, categoryId: r.categoryId, delta: -r.amount, credit: true });
  }
  return out;
}

export type TreeChild = {
  category: CategoryNode;
  total: number;
  /** Expense transactions (repayments aren't counted as transactions). */
  count: number;
  /** Share of its parent's total, 0–100; 0 when the parent has no positive total. */
  percentOfCategory: number;
};

export type TreeParent = {
  category: CategoryNode;
  /** Spend recorded directly on the parent itself. */
  direct: number;
  /** direct + every child's total. */
  total: number;
  count: number;
  /** Share of the stream's total, 0–100; 0 when there is no positive spend. */
  percentOfSpending: number;
  children: TreeChild[];
};

export type SpendTree = { total: number; parents: TreeParent[] };

/** For spend that has no (or a deleted) category. */
export const OTHER_CATEGORY: CategoryNode = { id: 0, name: 'Other', icon: 'tag', color: '#8A8A8E', parentCategoryId: null };

/** Whole percent of `part` in `whole`, clamped to 0–100; 0 (never NaN) when `whole` isn't positive. */
export function percentOf(part: number, whole: number): number {
  if (!(whole > 0) || !(part > 0)) return 0;
  return Math.min(100, Math.round((part * 100) / whole));
}

export function buildSpendTree(items: readonly SpendItem[], categories: readonly CategoryNode[]): SpendTree {
  const byId = new Map(categories.map((c) => [c.id, c]));
  type Acc = { direct: number; directCount: number; children: Map<number, { total: number; count: number }> };
  const accs = new Map<number, Acc>();

  for (const item of items) {
    const cat = item.categoryId !== null ? byId.get(item.categoryId) : undefined;
    const parentId = cat && cat.parentCategoryId !== null && byId.has(cat.parentCategoryId) ? cat.parentCategoryId : null;
    const topId = cat ? (parentId ?? cat.id) : OTHER_CATEGORY.id;
    const acc = accs.get(topId) ?? { direct: 0, directCount: 0, children: new Map() };
    accs.set(topId, acc);
    if (cat && parentId !== null) {
      const child = acc.children.get(cat.id) ?? { total: 0, count: 0 };
      child.total += item.delta;
      if (!item.credit) child.count++;
      acc.children.set(cat.id, child);
    } else {
      acc.direct += item.delta;
      if (!item.credit) acc.directCount++;
    }
  }

  const parents: TreeParent[] = [...accs].map(([topId, acc]) => {
    const kids = [...acc.children];
    const total = acc.direct + kids.reduce((sum, [, k]) => sum + k.total, 0);
    return {
      category: byId.get(topId) ?? OTHER_CATEGORY,
      direct: acc.direct,
      total,
      count: acc.directCount + kids.reduce((sum, [, k]) => sum + k.count, 0),
      percentOfSpending: 0, // filled below, once the stream total is known
      children: kids
        .map(([id, k]) => ({
          category: byId.get(id) as CategoryNode,
          total: k.total,
          count: k.count,
          percentOfCategory: percentOf(k.total, total),
        }))
        .sort((a, b) => b.total - a.total || a.category.name.localeCompare(b.category.name)),
    };
  });

  const total = parents.reduce((sum, p) => sum + p.total, 0);
  for (const p of parents) p.percentOfSpending = percentOf(p.total, total);
  parents.sort((a, b) => b.total - a.total || a.category.name.localeCompare(b.category.name));
  return { total, parents };
}

export type DonutSlice = { category: CategoryNode; value: number; fraction: number };

/** One slice per parent with positive spend; empty when there is nothing to draw. */
export function donutSlices(tree: SpendTree): DonutSlice[] {
  const positive = tree.parents.filter((p) => p.total > 0);
  const sum = positive.reduce((s, p) => s + p.total, 0);
  return sum > 0 ? positive.map((p) => ({ category: p.category, value: p.total, fraction: p.total / sum })) : [];
}

export type CategoryTotal = { category: CategoryNode; total: number; children: { category: CategoryNode; total: number }[] };

/**
 * Rolls per-category net totals up into parents (for Insights): a child's total is added to its
 * parent's, once. Parents and children are sorted by total, largest first.
 */
export function rollUpTotals(byCategory: ReadonlyMap<number, number>, categories: readonly CategoryNode[]): CategoryTotal[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const out = new Map<number, CategoryTotal>();
  for (const [id, amount] of byCategory) {
    const cat = byId.get(id);
    if (!cat) continue;
    const parent = cat.parentCategoryId !== null ? byId.get(cat.parentCategoryId) : undefined;
    const top = parent ?? cat;
    const node = out.get(top.id) ?? { category: top, total: 0, children: [] };
    node.total += amount;
    if (parent) node.children.push({ category: cat, total: amount });
    out.set(top.id, node);
  }
  const list = [...out.values()];
  for (const n of list) n.children.sort((a, b) => b.total - a.total);
  return list.sort((a, b) => b.total - a.total || a.category.name.localeCompare(b.category.name));
}

// ---------------------------------------------------------------------------------------
// Rows & date grouping
// ---------------------------------------------------------------------------------------

export type StreamRow = {
  key: string;
  kind: 'expense' | 'income' | 'repayment';
  ts: number;
  /** Signed cash effect on the stream: expenses negative, income and repayments positive. */
  amount: number;
  title: string;
  accountId: number | null;
  categoryId: number | null;
  txId: number | null;
  personId: number | null;
};

/** Every transaction belonging to the stream inside its window, newest first. */
export function streamRows(
  streamId: number,
  txs: readonly TxLike[],
  repayments: readonly Repayment[],
  window: StreamWindow,
): StreamRow[] {
  const rows: StreamRow[] = [];
  for (const t of txs) {
    if (t.streamId !== streamId || !inWindow(t.timestamp, window)) continue;
    if (t.type !== 'expense' && t.type !== 'income') continue; // transfers never belong to a stream
    rows.push({
      key: `t${t.id}`,
      kind: t.type,
      ts: t.timestamp,
      amount: t.type === 'expense' ? -t.amount : t.amount,
      title: t.title,
      accountId: t.accountId,
      categoryId: t.categoryId,
      txId: t.id,
      personId: null,
    });
  }
  for (const r of repayments) {
    if (!inWindow(r.timestamp, window)) continue;
    rows.push({
      key: `r${r.id}`, kind: 'repayment', ts: r.timestamp, amount: r.amount, title: 'Paid you back',
      accountId: r.accountId, categoryId: r.categoryId, txId: null, personId: r.personId,
    });
  }
  return rows.sort((a, b) => b.ts - a.ts || (a.key < b.key ? 1 : -1));
}

export type CategoryFilter = { kind: 'parent' | 'child'; id: number } | null;

/** Keeps rows in the chosen category (a parent filter includes its subcategories). Income rows have no category, so they drop out. */
export function filterRows(rows: readonly StreamRow[], filter: CategoryFilter, categories: readonly CategoryNode[]): StreamRow[] {
  if (!filter) return [...rows];
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows.filter((r) => {
    if (r.categoryId === null) return filter.kind === 'parent' && filter.id === OTHER_CATEGORY.id && r.kind !== 'income';
    const cat = byId.get(r.categoryId);
    if (!cat) return filter.kind === 'parent' && filter.id === OTHER_CATEGORY.id;
    return filter.kind === 'child' ? cat.id === filter.id : cat.id === filter.id || cat.parentCategoryId === filter.id;
  });
}

export type DayGroup = { key: string; dayStart: number; /** sum of the day's signed amounts */ total: number; rows: StreamRow[] };

const pad = (n: number) => String(n).padStart(2, '0');

export function groupByDay(rows: readonly StreamRow[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const row of rows) {
    const d = new Date(row.ts);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const g = groups.get(key) ?? { key, dayStart: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), total: 0, rows: [] };
    g.total += row.amount;
    g.rows.push(row);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.dayStart - a.dayStart);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Monday 30 November". */
export function dayLabel(dayStart: number): string {
  const d = new Date(dayStart);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
