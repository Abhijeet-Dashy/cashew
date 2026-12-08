import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  buildSpendTree,
  dayLabel,
  donutSlices,
  filterRows,
  groupByDay,
  percentOf,
  rollUpTotals,
  spendItems,
  streamRepayments,
  streamRows,
  type CategoryNode,
  type SpendItem,
} from './stream-detail.ts';
import { inWindow, streamProgress, streamWindow, timeline, validateStream, type StreamWindow } from './streams.ts';

const r = (n: number) => n * 100;
const at = (y: number, m1: number, d: number, h = 12, min = 0, s = 0) => new Date(y, m1 - 1, d, h, min, s);
const cat = (id: number, name: string, parentCategoryId: number | null = null): CategoryNode => ({ id, name, icon: 'tag', color: '#9DB8A3', parentCategoryId });

// Travel(1) → Internship auto(2), Train(3).   Food(4) → Lunch(5), Snacks(6).   Misc(7)
const CATS = [cat(1, 'Travel'), cat(2, 'Internship auto', 1), cat(3, 'Train', 1), cat(4, 'Food'), cat(5, 'Lunch', 4), cat(6, 'Snacks', 4), cat(7, 'Misc')];
const spend = (categoryId: number | null, amount: number, ts = at(2026, 12, 5).getTime()): SpendItem => ({ ts, categoryId, delta: amount, credit: false });
const credit = (categoryId: number | null, amount: number, ts = at(2026, 12, 6).getTime()): SpendItem => ({ ts, categoryId, delta: -amount, credit: true });

describe('category & subcategory tree', () => {
  // Travel: ₹500 directly + Internship auto ₹4,861 (27 trips) + Train ₹1,343 (5 trips)  → ₹6,704
  const items: SpendItem[] = [
    spend(1, r(300)), spend(1, r(200)),
    ...Array.from({ length: 26 }, () => spend(2, r(180))), spend(2, r(181)),
    ...Array.from({ length: 4 }, () => spend(3, r(300))), spend(3, r(143)),
    spend(5, r(300)), spend(6, r(200)),
  ];
  const tree = buildSpendTree(items, CATS);
  const byName = (n: string) => tree.parents.find((p) => p.category.name === n);

  test('a parent total is its own spend plus its children; nothing is counted twice', () => {
    const travel = byName('Travel');
    assert.deepEqual([travel?.direct, travel?.total], [r(500), r(6704)]);
    assert.deepEqual(travel?.children.map((c) => [c.category.name, c.total, c.count]), [['Internship auto', r(4861), 27], ['Train', r(1343), 5]]);
    assert.equal(travel?.count, 2 + 27 + 5);
    const food = byName('Food');
    assert.deepEqual([food?.direct, food?.total, food?.count], [0, r(500), 2]);
  });

  test('the stream total is the sum of the parent totals, which is the sum of every item', () => {
    assert.equal(tree.total, r(6704) + r(500));
    assert.equal(tree.total, tree.parents.reduce((s, p) => s + p.total, 0));
    assert.equal(tree.total, items.reduce((s, i) => s + i.delta, 0));
    for (const p of tree.parents) assert.equal(p.total, p.direct + p.children.reduce((s, c) => s + c.total, 0), p.category.name);
  });

  test('sorted by spend, largest first; subcategories too', () => {
    assert.deepEqual(tree.parents.map((p) => p.category.name), ['Travel', 'Food']);
    assert.deepEqual(byName('Food')?.children.map((c) => c.category.name), ['Lunch', 'Snacks']);
  });

  test('percentages: % of spending for parents, % of category for children', () => {
    assert.equal(byName('Travel')?.percentOfSpending, 93); // 6,704 / 7,204
    assert.equal(byName('Food')?.percentOfSpending, 7);
    const kids = byName('Travel')?.children;
    assert.equal(kids?.[0]?.percentOfCategory, 73); // 4,861 / 6,704 — the "73% of category" example
    assert.equal(kids?.[1]?.percentOfCategory, 20);
  });

  test('spend with no category (or a deleted one) is grouped as "Other" instead of vanishing', () => {
    const t = buildSpendTree([spend(null, r(50)), spend(999, r(25)), spend(7, r(10))], CATS);
    assert.equal(t.total, r(85));
    assert.deepEqual(t.parents.map((p) => [p.category.name, p.total]), [['Other', r(75)], ['Misc', r(10)]]);
  });
});

describe('zero and negative spend never produce NaN', () => {
  test('percentOf is 0 (not NaN, not negative) whenever the whole or the part is not positive', () => {
    for (const [part, whole] of [[0, 0], [5, 0], [0, 5], [-5, 100], [5, -100], [0, -1]] as const) {
      assert.equal(percentOf(part, whole), 0, `${part}/${whole}`);
    }
    assert.equal(percentOf(1, 3), 33);
    assert.equal(percentOf(2, 3), 67);
    assert.equal(percentOf(500, 100), 100); // never above 100
  });

  test('an empty stream has an empty tree, no slices, and zero totals', () => {
    const t = buildSpendTree([], CATS);
    assert.deepEqual([t.total, t.parents.length, donutSlices(t).length], [0, 0, 0]);
  });

  test('a parent fully repaid is ₹0 with 0% everywhere', () => {
    const t = buildSpendTree([spend(5, r(1000)), credit(5, r(1000))], CATS);
    const food = t.parents[0];
    assert.deepEqual([t.total, food?.total, food?.percentOfSpending, food?.children[0]?.total, food?.children[0]?.percentOfCategory], [0, 0, 0, 0, 0]);
    assert.deepEqual(donutSlices(t), []);
    for (const n of [food?.percentOfSpending, food?.children[0]?.percentOfCategory]) assert.ok(Number.isFinite(n));
  });

  test('a category repaid more than it spent is negative, shows 0%, and stays out of the donut', () => {
    const t = buildSpendTree([spend(1, r(100)), spend(4, r(100)), credit(4, r(150))], CATS);
    const food = t.parents.find((p) => p.category.name === 'Food');
    assert.deepEqual([food?.total, food?.percentOfSpending], [-r(50), 0]);
    assert.equal(t.total, r(50));
    assert.deepEqual(donutSlices(t).map((s) => s.category.name), ['Travel']);
  });

  test('donut fractions add up to 1', () => {
    const t = buildSpendTree([spend(1, r(30)), spend(4, r(10)), spend(7, r(60))], CATS);
    const slices = donutSlices(t);
    assert.deepEqual(slices.map((s) => s.category.name), ['Misc', 'Travel', 'Food']);
    assert.ok(Math.abs(slices.reduce((s, x) => s + x.fraction, 0) - 1) < 1e-12);
  });
});

describe('stream window and the "Today" marker', () => {
  // 5 Nov 2026 – 31 Jan 2027, both days included
  const custom = { recurrence: 'recurring' as const, startDate: at(2026, 11, 5).getTime(), endDate: at(2027, 1, 31).getTime() };
  const win = streamWindow(custom, at(2026, 12, 6));

  test('a custom window runs from the start day to the END of the end day', () => {
    assert.equal(win.start, at(2026, 11, 5, 0).getTime());
    assert.equal(win.end, at(2027, 2, 1, 0).getTime());
    assert.equal(win.custom, true);
    assert.equal(inWindow(at(2027, 1, 31, 23, 59, 59).getTime(), win), true);
    assert.equal(inWindow(at(2027, 2, 1, 0, 0, 0).getTime(), win), false);
    assert.equal(inWindow(at(2026, 11, 4, 23, 59, 59).getTime(), win), false);
    assert.equal(inWindow(at(2026, 11, 5, 0, 0, 0).getTime(), win), true);
  });

  test('the marker clamps to 0–1 before the start, mid-window and after the end', () => {
    assert.equal(timeline(win, at(2026, 10, 1))?.fraction, 0);
    assert.equal(timeline(win, at(2026, 11, 5, 0))?.fraction, 0);
    const mid = timeline(win, at(2026, 12, 6, 12));
    assert.ok(mid && Math.abs(mid.fraction - 31.5 / 88) < 0.001, `mid ${mid?.fraction}`);
    assert.equal(timeline(win, at(2027, 2, 1, 0))?.fraction, 1);
    assert.equal(timeline(win, at(2027, 3, 1))?.fraction, 1);
    for (const d of [at(2026, 1, 1), at(2026, 12, 6), at(2030, 1, 1)]) {
      const f = timeline(win, d)?.fraction as number;
      assert.ok(f >= 0 && f <= 1 && Number.isFinite(f));
    }
  });

  test('days left counts up to the end of the last day: 56 on 7 Dec at noon (the 5 Nov – 31 Jan example), never negative', () => {
    assert.equal(timeline(win, at(2026, 12, 7, 12))?.daysLeft, 56); // 0.5 + 24 + 31 = 55.5 → 56
    assert.equal(timeline(win, at(2026, 12, 6, 12))?.daysLeft, 57);
    assert.equal(timeline(win, at(2027, 1, 31, 12))?.daysLeft, 1);
    assert.equal(timeline(win, at(2027, 2, 1, 0))?.daysLeft, 0);
    assert.equal(timeline(win, at(2027, 3, 1))?.daysLeft, 0);
    assert.equal(timeline(win, at(2026, 10, 1, 0))?.daysLeft, 123); // before the start: the whole span plus the gap
  });

  test('a recurring stream with no custom dates covers the calendar month; Dec 16 noon is about halfway', () => {
    const w = streamWindow({ recurrence: 'recurring', startDate: null, endDate: null }, at(2026, 12, 16));
    assert.deepEqual([w.start, w.end, w.custom], [at(2026, 12, 1, 0).getTime(), at(2027, 1, 1, 0).getTime(), false]);
    const t = timeline(w, at(2026, 12, 16, 12));
    assert.ok(t && Math.abs(t.fraction - 15.5 / 31) < 0.001);
  });

  test('a one-time stream with no dates is open-ended, so there is no marker to draw', () => {
    const w = streamWindow({ recurrence: 'one_time', startDate: null, endDate: null }, at(2026, 12, 16));
    assert.deepEqual([w.start, w.end], [-Infinity, null]);
    assert.equal(timeline(w, at(2026, 12, 16)), null);
    assert.equal(inWindow(0, w), true);
  });

  test('a degenerate window never divides by zero', () => {
    const flat: StreamWindow = { start: 1000, end: 1000, custom: true };
    assert.equal(timeline(flat, new Date(999))?.fraction, 0);
    assert.equal(timeline(flat, new Date(1000))?.fraction, 1);
    const backwards: StreamWindow = { start: 2000, end: 1000, custom: true };
    assert.ok(Number.isFinite(timeline(backwards, new Date(1500))?.fraction));
  });

  test('an end date before the start date is rejected', () => {
    const base = { name: 'x', amount: r(1), recurrence: 'recurring' as const };
    assert.throws(() => validateStream({ ...base, startDate: at(2026, 12, 5).getTime(), endDate: at(2026, 12, 4).getTime() }), /before the start/);
    assert.doesNotThrow(() => validateStream({ ...base, startDate: at(2026, 12, 5).getTime(), endDate: at(2026, 12, 5).getTime() })); // a single day is fine
    assert.doesNotThrow(() => validateStream({ ...base, startDate: at(2026, 12, 5).getTime() })); // either end may be open
  });

  test('home-card progress uses the window and subtracts repayments', () => {
    const stream = { id: 1, amount: r(12000), recurrence: 'recurring' as const, expectedDay: null, lastReceivedAt: null, isCompleted: false, startDate: custom.startDate, endDate: custom.endDate };
    const txs = [
      { type: 'income', amount: r(12000), streamId: 1, timestamp: at(2026, 11, 6).getTime() },
      { type: 'expense', amount: r(13253), streamId: 1, timestamp: at(2026, 12, 1).getTime() },
      { type: 'expense', amount: r(999), streamId: 1, timestamp: at(2026, 10, 1).getTime() }, // before the window
    ];
    const p = streamProgress(stream, txs, at(2026, 12, 6), [{ amount: r(1000), timestamp: at(2026, 12, 3).getTime() }]);
    assert.deepEqual([p.spent, p.total, p.over, p.fraction], [r(12253), r(12000), true, 1]);
    assert.deepEqual([p.endDate?.getFullYear(), p.endDate?.getMonth(), p.endDate?.getDate()], [2027, 0, 31]);
  });
});

describe('repayments on stream-tagged splits', () => {
  const tx = (id: number, streamId: number | null, amount = r(1000), categoryId: number | null = 5) => ({
    id, type: 'expense', amount, title: `Dinner ${id}`, accountId: 1, categoryId, streamId, timestamp: at(2026, 12, 5).getTime(),
  });
  const entry = (id: number, transactionId: number, direction = 'lent') => ({ id, transactionId, direction });
  const settle = (id: number, ledgerEntryId: number, amount: number, moved = true, categoryId: number | null = 5) => ({
    id, ledgerEntryId, personId: 1, amount, accountId: 1, categoryId,
    accountBalanceBefore: r(100), accountBalanceAfter: moved ? r(100) + amount : r(100), timestamp: at(2026, 12, 8).getTime(),
  });

  test('only real cash received against a lent entry of a tagged split counts', () => {
    const txs = [tx(1, 1), tx(2, null), tx(3, 2)];
    const entries = [entry(10, 1), entry(11, 2), entry(12, 3), entry(13, 1, 'borrowed')];
    const settlements = [settle(1, 10, r(400)), settle(2, 11, r(999)), settle(3, 12, r(5)), settle(4, 13, r(7)), settle(5, 10, r(60), false)];
    const reps = streamRepayments(1, txs, entries, settlements);
    assert.deepEqual(reps.map((x) => [x.id, x.amount]), [[1, r(400)]]); // not the untagged split, other stream, borrowed entry, or the offset
  });

  test('₹1,000 on Lunch with ₹400 paid back: net spend ₹600 in the stream, Lunch and Food', () => {
    const txs = [tx(1, 1)];
    const reps = streamRepayments(1, txs, [entry(10, 1)], [settle(1, 10, r(400))]);
    const window = streamWindow({ recurrence: 'recurring', startDate: null, endDate: null }, at(2026, 12, 10));
    const items = spendItems(1, txs, reps, window);
    const tree = buildSpendTree(items, CATS);
    assert.equal(tree.total, r(600));
    const food = tree.parents[0];
    assert.deepEqual([food?.category.name, food?.total, food?.children[0]?.category.name, food?.children[0]?.total], ['Food', r(600), 'Lunch', r(600)]);
    assert.equal(food?.count, 1); // a repayment is not a transaction
  });

  test('a repayment credited to a different category reduces THAT category, and the stream total still adds up', () => {
    const txs = [tx(1, 1, r(1000), 5)];
    const reps = streamRepayments(1, txs, [entry(10, 1)], [settle(1, 10, r(400), true, 7)]); // redirected to Misc
    const window = streamWindow({ recurrence: 'recurring', startDate: null, endDate: null }, at(2026, 12, 10));
    const tree = buildSpendTree(spendItems(1, txs, reps, window), CATS);
    assert.equal(tree.total, r(600));
    assert.deepEqual(tree.parents.map((p) => [p.category.name, p.total]), [['Food', r(1000)], ['Misc', -r(400)]]);
    assert.equal(tree.total, tree.parents.reduce((s, p) => s + p.total, 0));
  });

  test('repayments made outside the window do not count', () => {
    const txs = [tx(1, 1)];
    const reps = streamRepayments(1, txs, [entry(10, 1)], [settle(1, 10, r(400))]);
    const january = streamWindow({ recurrence: 'recurring', startDate: null, endDate: null }, at(2027, 1, 10));
    assert.deepEqual(spendItems(1, txs, reps, january), []);
  });
});

describe('transaction rows, filters and daily totals', () => {
  const exp = (id: number, amount: number, ts: Date, categoryId = 5) => ({
    id, type: 'expense', amount, title: `e${id}`, accountId: 1, categoryId, streamId: 1, timestamp: ts.getTime(),
  });
  const inc = (id: number, amount: number, ts: Date) => ({ ...exp(id, amount, ts), type: 'income', categoryId: null as number | null });
  const window = streamWindow({ recurrence: 'recurring', startDate: null, endDate: null }, at(2026, 11, 30));
  const rep = { id: 1, amount: r(300), timestamp: at(2026, 11, 30, 15).getTime(), personId: 1, accountId: 1, categoryId: 5 };

  const rows = streamRows(
    1,
    [
      exp(1, r(40), at(2026, 11, 30, 9)),
      exp(2, r(60), at(2026, 11, 30, 23, 59, 59)),
      inc(3, r(5000), at(2026, 11, 29, 10)),
      exp(4, r(20), at(2026, 11, 29, 0, 0, 0)),
      { ...exp(5, r(999), at(2026, 11, 30)), type: 'transfer' }, // never part of a stream
      { ...exp(6, r(7), at(2026, 11, 30)), streamId: 2 }, // another stream
    ],
    [rep],
    window,
  );

  test('only this stream\'s expenses, income and repayments, newest first; transfers are excluded', () => {
    assert.deepEqual(rows.map((x) => [x.key, x.kind]), [['t2', 'expense'], ['r1', 'repayment'], ['t1', 'expense'], ['t3', 'income'], ['t4', 'expense']]);
  });

  test('signs: expenses negative, income and repayments positive', () => {
    assert.deepEqual(rows.map((x) => x.amount), [-r(60), r(300), -r(40), r(5000), -r(20)]);
  });

  test('daily totals equal the sum of that day\'s rows, and midnight splits the days', () => {
    const groups = groupByDay(rows);
    assert.deepEqual(groups.map((g) => [g.key, g.total, g.rows.length]), [['2026-11-30', -r(60) + r(300) - r(40), 3], ['2026-11-29', r(5000) - r(20), 2]]);
    for (const g of groups) assert.equal(g.total, g.rows.reduce((s, x) => s + x.amount, 0));
    assert.equal(groups.reduce((s, g) => s + g.total, 0), rows.reduce((s, x) => s + x.amount, 0));
    assert.equal(groups[0]?.dayStart, at(2026, 11, 30, 0).getTime());
  });

  test('day headers read like "Monday 30 November"', () => {
    assert.equal(dayLabel(at(2026, 11, 30, 0).getTime()), 'Monday 30 November');
    assert.equal(dayLabel(at(2027, 1, 1, 0).getTime()), 'Friday 1 January');
  });

  test('filtering by a parent includes its subcategories; by a child, only that child; income drops out', () => {
    const mixed = streamRows(1, [exp(1, r(10), at(2026, 11, 30), 5), exp(2, r(20), at(2026, 11, 30), 4), exp(3, r(30), at(2026, 11, 30), 7), inc(4, r(500), at(2026, 11, 30))], [], window);
    assert.deepEqual(filterRows(mixed, { kind: 'parent', id: 4 }, CATS).map((x) => x.key).sort(), ['t1', 't2']);
    assert.deepEqual(filterRows(mixed, { kind: 'child', id: 5 }, CATS).map((x) => x.key), ['t1']);
    assert.deepEqual(filterRows(mixed, { kind: 'parent', id: 7 }, CATS).map((x) => x.key), ['t3']);
    assert.equal(filterRows(mixed, null, CATS).length, 4);
    // the filtered day total still equals the sum of what is shown
    const shown = groupByDay(filterRows(mixed, { kind: 'parent', id: 4 }, CATS));
    assert.equal(shown[0]?.total, -r(30));
  });

  test('no rows means no groups', () => {
    assert.deepEqual(groupByDay([]), []);
  });
});

describe('insights roll-up of subcategories', () => {
  test('children add into their parent exactly once', () => {
    const rolled = rollUpTotals(new Map([[1, r(500)], [2, r(4861)], [3, r(1343)], [5, r(300)], [7, r(10)], [999, r(5)]]), CATS);
    assert.deepEqual(rolled.map((n) => [n.category.name, n.total]), [['Travel', r(6704)], ['Food', r(300)], ['Misc', r(10)]]);
    assert.deepEqual(rolled[0]?.children.map((c) => [c.category.name, c.total]), [['Internship auto', r(4861)], ['Train', r(1343)]]);
    assert.equal(rolled.reduce((s, n) => s + n.total, 0), r(500) + r(4861) + r(1343) + r(300) + r(10)); // the unknown id is ignored, nothing doubled
  });
});
