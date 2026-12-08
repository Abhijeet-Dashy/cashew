/**
 * Exact-number tests for the Activity tab's monthly helpers: month bucketing, the summary bar,
 * daily net totals and filter × month. All amounts are paise; every timestamp is built from LOCAL
 * calendar parts (like the app), so the assertions hold in any timezone.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type ActivityTx,
  applyFilter,
  bucketByMonth,
  cashFlowOf,
  formatDayHeader,
  groupByDay,
  monthEnd,
  monthIdFromTs,
  monthIdOf,
  monthName,
  monthRange,
  monthStart,
  summarize,
  yearOfMonth,
} from './activity-months.ts';
import { formatINR } from './money.ts';

const rs = (rupees: number) => rupees * 100;
const at = (y: number, m0: number, d: number, h = 12, mi = 0, s = 0, ms = 0) => new Date(y, m0, d, h, mi, s, ms).getTime();

let nextId = 1;
type T = ActivityTx & { id: number };
const base = { accountId: 1, accountBalanceBefore: null, accountBalanceAfter: null } as const;
const expense = (rupees: number, ts: number, over: Partial<T> = {}): T => ({ id: nextId++, type: 'expense', amount: rs(rupees), timestamp: ts, ...base, ...over });
const income = (rupees: number, ts: number): T => ({ id: nextId++, type: 'income', amount: rs(rupees), timestamp: ts, ...base });
const transfer = (rupees: number, ts: number, over: Partial<T> = {}): T => ({ id: nextId++, type: 'transfer', amount: rs(rupees), timestamp: ts, ...base, ...over });
/** A settlement moves cash by the account snapshot: up = a friend paid you, down = you paid, equal = ledger only. */
const settlement = (rupees: number, ts: number, before: number, after: number): T => ({
  id: nextId++, type: 'settlement', amount: rs(rupees), timestamp: ts, accountId: 1, accountBalanceBefore: rs(before), accountBalanceAfter: rs(after),
});

const DEC = monthIdOf(2026, 11);

describe('month bucketing & boundaries', () => {
  test('the last second of a month and the first instant of the next land in the right months', () => {
    assert.equal(monthIdFromTs(at(2026, 10, 30, 23, 59, 59, 999)), monthIdOf(2026, 10)); // Nov 30 23:59:59.999
    assert.equal(monthIdFromTs(at(2026, 11, 1, 0, 0, 0, 0)), DEC); // Dec 1 00:00:00.000
    assert.equal(monthIdFromTs(at(2026, 11, 31, 23, 59, 59, 999)), DEC);
    assert.equal(monthIdFromTs(at(2027, 0, 1, 0, 0, 0, 0)), monthIdOf(2027, 0)); // year rollover
    assert.equal(monthIdFromTs(at(2028, 1, 29, 23, 59, 59)), monthIdOf(2028, 1)); // leap day stays in Feb
    assert.equal(monthIdFromTs(at(2028, 2, 1, 0, 0, 0)), monthIdOf(2028, 2));
  });

  test('monthStart / monthEnd are exact, gap-free half-open bounds', () => {
    for (const id of [monthIdOf(2026, 0), monthIdOf(2026, 2), monthIdOf(2026, 9), DEC, monthIdOf(2028, 1)]) {
      assert.equal(monthIdFromTs(monthStart(id)), id);
      assert.equal(monthIdFromTs(monthEnd(id) - 1), id);
      assert.equal(monthIdFromTs(monthEnd(id)), id + 1);
      assert.equal(monthEnd(id), monthStart(id + 1));
    }
  });

  test('month ids are consecutive across a year boundary and decode back', () => {
    assert.equal(monthIdOf(2027, 0), monthIdOf(2026, 11) + 1);
    assert.equal(yearOfMonth(monthIdOf(2027, 0)), 2027);
    assert.equal(monthName(monthIdOf(2027, 0)), 'January');
    assert.equal(monthName(DEC), 'December');
  });

  test('bucketByMonth puts boundary transactions in exactly one month and loses nothing', () => {
    const novLast = expense(10, at(2026, 10, 30, 23, 59, 59));
    const decFirst = expense(20, at(2026, 11, 1, 0, 0, 0));
    const decLast = expense(30, at(2026, 11, 31, 23, 59, 59));
    const janFirst = income(40, at(2027, 0, 1, 0, 0, 0));
    const buckets = bucketByMonth([janFirst, decLast, decFirst, novLast]);
    assert.deepEqual(buckets.get(monthIdOf(2026, 10)), [novLast]);
    assert.deepEqual(buckets.get(DEC), [decLast, decFirst]); // input order kept
    assert.deepEqual(buckets.get(monthIdOf(2027, 0)), [janFirst]);
    assert.equal([...buckets.values()].reduce((n, l) => n + l.length, 0), 4);
  });

  test('monthRange: earliest transaction month → 2 months ahead, always containing today', () => {
    const now = new Date(2026, 11, 7);
    assert.deepEqual(monthRange([], now), Array.from({ length: 15 }, (_, i) => DEC - 12 + i)); // 12 back … +2
    const withOld = monthRange([{ timestamp: at(2026, 8, 15) }], now);
    assert.equal(withOld[0], monthIdOf(2026, 8)); // September
    assert.equal(withOld[withOld.length - 1], monthIdOf(2027, 1)); // February 2027 (= +2)
    assert.equal(withOld.length, 6);
    assert.ok(withOld.includes(DEC));
    // only recent transactions: the range starts at the current month, no empty history
    assert.equal(monthRange([{ timestamp: at(2026, 11, 2) }], now)[0], DEC);
    // a future-dated transaction stretches the end
    assert.equal(monthRange([{ timestamp: at(2027, 5, 1) }], now).at(-1), monthIdOf(2027, 5));
  });
});

describe('cash-basis flow per transaction', () => {
  test('income in, account expense out, borrowed expense / transfers / ledger-only settlement = nothing', () => {
    assert.deepEqual(cashFlowOf(income(500, 0)), { inflow: rs(500), outflow: 0 });
    assert.deepEqual(cashFlowOf(expense(120, 0)), { inflow: 0, outflow: rs(120) });
    assert.deepEqual(cashFlowOf(expense(400, 0, { accountId: null })), { inflow: 0, outflow: 0 }); // a friend paid: no cash left
    assert.deepEqual(cashFlowOf(transfer(900, 0, { toAccountId: 2 } as Partial<T>)), { inflow: 0, outflow: 0 });
    assert.deepEqual(cashFlowOf(settlement(750, 0, 1000, 1000)), { inflow: 0, outflow: 0 }); // ledger only
  });

  test('settlements follow the account snapshot, not the headline amount', () => {
    assert.deepEqual(cashFlowOf(settlement(750, 0, 1000, 1750)), { inflow: rs(750), outflow: 0 }); // they paid you
    assert.deepEqual(cashFlowOf(settlement(400, 0, 1750, 1350)), { inflow: 0, outflow: rs(400) }); // you repaid
    // a net settlement: ₹1,000 entries offset leaving ₹300 of real cash
    assert.deepEqual(cashFlowOf(settlement(1000, 0, 5000, 5300)), { inflow: rs(300), outflow: 0 });
    assert.deepEqual(cashFlowOf({ ...settlement(1, 0, 0, 0), accountBalanceBefore: null, accountBalanceAfter: null }), { inflow: 0, outflow: 0 });
  });
});

describe('summary bar invariant', () => {
  // The example from the design: ▾ ₹10,620  ▴ ₹5,320  = -₹5,300
  const month: T[] = [
    expense(2800, at(2026, 11, 7, 9)), //  out 2,800
    expense(5820, at(2026, 11, 3, 18)), // out 5,820
    settlement(2000, at(2026, 11, 4, 11), 9000, 7000), // you repaid a friend: out 2,000
    income(3000, at(2026, 11, 6, 10)), //  in 3,000
    settlement(2320, at(2026, 11, 5, 15), 4000, 6320), // a friend paid you: in 2,320
    // none of these may move any figure:
    transfer(9999, at(2026, 11, 2, 8), { toAccountId: 2 } as Partial<T>), // account → account
    transfer(777, at(2026, 11, 2, 9), { accountId: null }), //        category → category
    settlement(1500, at(2026, 11, 8, 8), 6320, 6320), //             ledger only
    expense(400, at(2026, 11, 9, 8), { accountId: null }), //        borrowed: a friend paid
  ];

  test('exact figures, and inflow − outflow === net', () => {
    const s = summarize(month);
    assert.equal(s.outflow, rs(10620));
    assert.equal(s.inflow, rs(5320));
    assert.equal(s.net, -rs(5300));
    assert.equal(s.inflow - s.outflow, s.net);
    assert.equal(formatINR(s.outflow), '₹10,620');
    assert.equal(formatINR(s.inflow), '₹5,320');
    assert.equal(formatINR(s.net, { sign: true }), '-₹5,300');
  });

  test('transfers and ledger-only offsets contribute 0 to all three figures', () => {
    const noise = month.filter((t) => t.type === 'transfer' || (t.type === 'settlement' && t.accountBalanceBefore === t.accountBalanceAfter) || t.accountId === null);
    assert.equal(noise.length, 4);
    assert.deepEqual(summarize(noise), { inflow: 0, outflow: 0, net: 0 });
    assert.deepEqual(summarize(month), summarize(month.filter((t) => !noise.includes(t))));
  });

  test('a positive month reads +₹X, an empty month is all zeros', () => {
    const s = summarize([income(1000, 0), expense(250, 0)]);
    assert.equal(formatINR(s.net, { sign: true }), '+₹750');
    assert.deepEqual(summarize([]), { inflow: 0, outflow: 0, net: 0 });
  });

  test('over hundreds of mixed transactions: always exact, and the months add up to the whole', () => {
    // deterministic LCG so a failure is reproducible
    let seed = 20261207;
    const rand = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % n;
    };
    const all: T[] = [];
    for (let i = 0; i < 600; i++) {
      const ts = at(2026, rand(12), 1 + rand(28), rand(24), rand(60), rand(60));
      const paise = 1 + rand(500_000); // odd paise on purpose
      const kind = rand(6);
      const before = rand(1_000_000);
      all.push(
        kind === 0 ? { ...income(0, ts), amount: paise }
        : kind === 1 ? { ...transfer(0, ts), amount: paise }
        : kind === 2 ? { ...settlement(0, ts, 0, 0), amount: paise, accountBalanceBefore: before, accountBalanceAfter: before + paise }
        : kind === 3 ? { ...settlement(0, ts, 0, 0), amount: paise, accountBalanceBefore: before, accountBalanceAfter: before } // ledger only
        : { ...expense(0, ts), amount: paise, accountId: rand(5) === 0 ? null : 1 },
      );
    }
    const whole = summarize(all);
    assert.equal(whole.inflow - whole.outflow, whole.net);
    let inflow = 0;
    let outflow = 0;
    for (const list of bucketByMonth(all).values()) {
      const s = summarize(list);
      assert.equal(s.inflow - s.outflow, s.net);
      inflow += s.inflow;
      outflow += s.outflow;
    }
    assert.equal(inflow, whole.inflow);
    assert.equal(outflow, whole.outflow);
    // per-day nets add up to the same net as the bar
    for (const list of bucketByMonth(all).values()) {
      assert.equal(groupByDay(list).reduce((n, d) => n + d.net, 0), summarize(list).net);
    }
  });
});

describe('daily net totals', () => {
  const mon7 = [
    expense(1800, at(2026, 11, 7, 9, 30)),
    expense(1000, at(2026, 11, 7, 20, 15)),
    transfer(5000, at(2026, 11, 7, 12), { toAccountId: 2 } as Partial<T>), // never counts
    settlement(600, at(2026, 11, 7, 14), 3000, 3000), // ledger only: never counts
  ];
  const sun6 = [income(3000, at(2026, 11, 6, 10))];
  const sat5 = [transfer(250, at(2026, 11, 5, 23, 59, 59), { toAccountId: 2 } as Partial<T>)]; // a day with nothing but a transfer
  const fri4 = [expense(100, at(2026, 11, 4, 0, 0, 0)), settlement(70, at(2026, 11, 4, 8), 100, 170)]; // −100 + 70

  test('each header net is the exact sum of that day’s cash-moving rows; headers read like "Monday 7 December"', () => {
    const days = groupByDay([...sat5, ...mon7, ...fri4, ...sun6]);
    assert.deepEqual(days.map((d) => d.title), ['Monday 7 December', 'Sunday 6 December', 'Saturday 5 December', 'Friday 4 December']);
    assert.deepEqual(days.map((d) => d.net), [-rs(2800), rs(3000), 0, -rs(30)]);
    assert.equal(formatINR(days[0]!.net, { sign: true }), '-₹2,800');
    assert.equal(formatINR(days[1]!.net, { sign: true }), '+₹3,000');
    assert.equal(formatINR(days[3]!.net, { sign: true }), '-₹30');
  });

  test('a transfers-only day has no cash, so no net is shown; the other days do', () => {
    const days = groupByDay([...mon7, ...sat5, ...sun6]);
    assert.deepEqual(days.map((d) => d.hasCash), [true, true, false]);
  });

  test('every transaction appears once, newest first within the day and across days', () => {
    const all = [...fri4, ...sun6, ...mon7, ...sat5]; // deliberately shuffled
    const days = groupByDay(all);
    assert.equal(days.reduce((n, d) => n + d.data.length, 0), all.length);
    const flat = days.flatMap((d) => d.data.map((t) => t.timestamp));
    assert.deepEqual(flat, [...flat].sort((a, b) => b - a));
    assert.equal(days[0]!.data.length, 4);
  });

  test('23:59:59 and 00:00:00 are different days', () => {
    const days = groupByDay([expense(5, at(2026, 11, 7, 23, 59, 59)), expense(7, at(2026, 11, 8, 0, 0, 0))]);
    assert.deepEqual(days.map((d) => [d.title, d.net]), [['Tuesday 8 December', -rs(7)], ['Monday 7 December', -rs(5)]]);
  });

  test('formatDayHeader', () => {
    assert.equal(formatDayHeader(at(2026, 11, 6, 3)), 'Sunday 6 December');
    assert.equal(formatDayHeader(at(2027, 0, 1, 0)), 'Friday 1 January');
  });
});

describe('filter × month', () => {
  const novEdge = expense(11, at(2026, 10, 30, 23, 59, 59));
  const janEdge = income(99, at(2027, 0, 1, 0, 0, 0));
  const decExpense = expense(100, at(2026, 11, 2, 10));
  const decExpense2 = expense(200, at(2026, 11, 20, 10));
  const decIncome = income(5000, at(2026, 11, 1, 0, 0, 0));
  const decTransfer = transfer(300, at(2026, 11, 15, 10), { toAccountId: 2 } as Partial<T>);
  const decSettleIn = settlement(400, at(2026, 11, 10, 10), 100, 500);
  const decSettleLedger = settlement(50, at(2026, 11, 31, 23, 59, 59), 500, 500);
  const decAll = [decExpense, decExpense2, decIncome, decTransfer, decSettleIn, decSettleLedger];
  const everything = [janEdge, ...decAll, novEdge];
  const december = bucketByMonth(everything).get(DEC) ?? [];

  test('the month contains exactly December’s rows, none of the neighbouring edges', () => {
    assert.deepEqual(new Set(december), new Set(decAll));
    assert.ok(!december.includes(novEdge) && !december.includes(janEdge));
  });

  test('each chip keeps only that type, only within the active month', () => {
    assert.deepEqual(new Set(applyFilter(december, 'expense')), new Set([decExpense, decExpense2]));
    assert.deepEqual(applyFilter(december, 'income'), [decIncome]); // January's income is not here
    assert.deepEqual(applyFilter(december, 'transfer'), [decTransfer]);
    assert.deepEqual(new Set(applyFilter(december, 'settlement')), new Set([decSettleIn, decSettleLedger])); // ledger-only still listed
    assert.deepEqual(new Set(applyFilter(december, 'all')), new Set(decAll));
  });

  test('the type filters partition the month: nothing dropped, nothing duplicated', () => {
    const parts = (['expense', 'income', 'transfer', 'settlement'] as const).flatMap((f) => applyFilter(december, f));
    assert.equal(parts.length, december.length);
    assert.deepEqual(new Set(parts), new Set(december));
  });

  test('a filter with no matches in the month is empty (drives the empty state), and a quiet month is empty', () => {
    assert.deepEqual(applyFilter(bucketByMonth([decIncome]).get(DEC) ?? [], 'expense'), []);
    assert.equal(bucketByMonth(everything).get(monthIdOf(2026, 8)), undefined); // September: nothing logged
    assert.deepEqual(groupByDay([]), []);
  });

  test('day headers under a filter total only the rows shown', () => {
    const [firstDay] = groupByDay(applyFilter(december, 'transfer'));
    assert.equal(firstDay?.net, 0);
    assert.equal(firstDay?.hasCash, false);
    const settled = groupByDay(applyFilter(december, 'settlement'));
    assert.deepEqual(settled.map((d) => d.net), [0, rs(400)]); // Dec 31 ledger-only, Dec 10 +₹400
  });

  test('applyFilter returns a copy, never the caller’s array', () => {
    const all = applyFilter(december, 'all');
    assert.notEqual(all, december);
  });
});
