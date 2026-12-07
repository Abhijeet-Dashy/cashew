import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  cashEvents,
  cashSummary,
  dailyCumulativeNet,
  monthlyNetTrend,
  spendEvents,
  spendSummary,
  type SettlementLike,
  type TxLike,
} from './analytics.ts';
import { cycleInfo, cycleStart, monthRange } from './cycle.ts';
import { csvCell, ledgerCsv, paiseToDecimal, transactionsCsv } from './export.ts';
import { burnAlert, burnAlerts, safeToSpend, type BucketBudget } from './safe-to-spend.ts';

const r = (n: number) => n * 100;
const at = (y: number, m1: number, d: number, h = 12) => new Date(y, m1 - 1, d, h);
const food = (spent: number, resetDay = 1, limit = r(5000)): BucketBudget => ({ id: 1, name: 'Food', monthlyLimit: limit, currentSpent: spent, resetDay });

describe('budget cycles', () => {
  test('day 1 of the month: full cycle ahead', () => {
    const c = cycleInfo(1, at(2026, 12, 1, 0));
    assert.deepEqual([c.daysInCycle, c.dayOfCycle, c.daysLeft], [31, 1, 31]);
    assert.equal(c.start.getDate(), 1);
  });

  test('last day of the month: one day left (today), never 0', () => {
    const c = cycleInfo(1, at(2026, 12, 31, 23));
    assert.deepEqual([c.daysInCycle, c.dayOfCycle, c.daysLeft], [31, 31, 1]);
    // one tick later it is a brand-new cycle
    const next = cycleInfo(1, new Date(2027, 0, 1, 0, 0, 0));
    assert.deepEqual([next.dayOfCycle, next.daysLeft, next.daysInCycle], [1, 31, 31]);
  });

  test('custom reset day crosses the month boundary', () => {
    const c = cycleInfo(15, at(2026, 12, 7)); // cycle began 15 Nov, ends 15 Dec
    assert.equal(c.start.getMonth(), 10);
    assert.deepEqual([c.daysInCycle, c.dayOfCycle, c.daysLeft], [30, 23, 8]);
    const on = cycleInfo(15, at(2026, 12, 15, 0)); // the reset day itself starts a new cycle
    assert.deepEqual([on.dayOfCycle, on.daysInCycle, on.daysLeft], [1, 31, 31]);
  });

  test('February and leap years; reset days above 28 clamp to 28', () => {
    assert.equal(cycleInfo(1, at(2027, 2, 28)).daysInCycle, 28);
    assert.equal(cycleInfo(1, at(2027, 2, 28)).daysLeft, 1);
    assert.equal(cycleInfo(1, at(2028, 2, 29)).daysInCycle, 29);
    assert.equal(cycleStart(31, at(2026, 12, 29)).getDate(), 28);
    assert.equal(cycleStart(0, at(2026, 12, 7)).getDate(), 1);
  });

  test('year rollover: reset day 20 in early January starts in December', () => {
    const s = cycleStart(20, at(2027, 1, 5));
    assert.deepEqual([s.getFullYear(), s.getMonth(), s.getDate()], [2026, 11, 20]);
  });

  test('monthRange is [first of month, first of next) with the right day count', () => {
    const dec = monthRange(2026, 11);
    assert.equal(dec.days, 31);
    assert.equal(dec.end, new Date(2027, 0, 1).getTime());
    assert.equal(monthRange(2027, 1).days, 28);
  });
});

describe('safe to spend', () => {
  const now = at(2026, 12, 7); // 25 days left of a 31-day cycle

  test('single bucket: ₹3,000 left over 25 days → ₹120/day, ₹840/week', () => {
    const s = safeToSpend([food(r(2000))], r(50000), now);
    assert.equal(s.daily, r(120));
    assert.equal(s.week, r(840));
    assert.equal(s.limitedByCash, false);
    assert.equal(s.overspent, 0);
  });

  test('last day: the whole remainder is safe today and this week', () => {
    const s = safeToSpend([food(r(2000))], r(50000), at(2026, 12, 31));
    assert.deepEqual([s.daily, s.week], [r(3000), r(3000)]);
  });

  test('with fewer than 7 days left the week is just what remains', () => {
    const s = safeToSpend([food(r(2000))], r(50000), at(2026, 12, 28)); // 4 days left
    assert.equal(s.week, r(3000));
    assert.equal(s.daily, r(750));
  });

  test('day 1 uses the full cycle', () => {
    const s = safeToSpend([food(0, 1, r(3100))], r(50000), at(2026, 12, 1, 0));
    assert.deepEqual([s.daily, s.week], [r(100), r(700)]);
  });

  test('rounds DOWN to the paisa: ₹100 over 3 days never overstates', () => {
    // 29 Dec of a 1–31 Dec cycle: 3 days left
    const s = safeToSpend([food(0, 1, 10000)], r(500), at(2026, 12, 29)); // 3 days left, ₹100 limit
    assert.equal(s.daily, 3333);
    assert.ok(s.daily * 3 <= 10000);
    assert.equal(s.week, 10000);
  });

  test('an overspent bucket contributes 0 and never eats into another bucket', () => {
    const over: BucketBudget = { id: 2, name: 'Travel', monthlyLimit: r(1000), currentSpent: r(1500), resetDay: 1 };
    const s = safeToSpend([food(r(2000)), over], r(50000), now);
    assert.equal(s.daily, r(120));
    assert.equal(s.overspent, r(500));
  });

  test('buckets with different reset days are summed on their own calendars', () => {
    const a = food(r(2000), 1); // 25 days left
    const b: BucketBudget = { id: 2, name: 'Travel', monthlyLimit: r(800), currentSpent: 0, resetDay: 15 }; // 8 days left
    const s = safeToSpend([a, b], r(50000), now);
    assert.equal(s.daily, r(120) + r(100));
    assert.equal(s.week, r(840) + r(700));
  });

  test('real cash caps the answer; negative cash means nothing is safe', () => {
    const capped = safeToSpend([food(r(2000))], r(50), now);
    assert.deepEqual([capped.daily, capped.week, capped.limitedByCash], [r(50), r(50), true]);
    assert.equal(safeToSpend([food(0)], -r(10), now).daily, 0);
    assert.equal(safeToSpend([], r(100), now).daily, 0);
  });
});

describe('burn-rate alerts', () => {
  test('spec example: Food is 75% used with 16 days left', () => {
    const a = burnAlert(food(r(3750)), at(2026, 12, 16));
    assert.equal(a?.level, 'warn');
    assert.equal(a?.percentUsed, 75);
    assert.equal(a?.daysLeft, 16);
    assert.equal(a?.message, 'Food is 75% used with 16 days left');
  });

  test('on track means no alert', () => {
    assert.equal(burnAlert(food(r(2500)), at(2026, 12, 16)), null);
    assert.equal(burnAlert(food(0), at(2026, 12, 16)), null);
  });

  test('the 15-point margin is exact: 65% on day 15 of 30 alerts, 64.99% does not', () => {
    const now = at(2026, 11, 15);
    assert.equal(burnAlert(food(6500, 1, 10000), now)?.level, 'warn');
    assert.equal(burnAlert(food(6499, 1, 10000), now), null);
  });

  test('needs a quarter of the bucket used, so one early purchase is not alarming', () => {
    const day1 = at(2026, 12, 1, 0);
    assert.equal(burnAlert(food(2400, 1, 10000), day1), null);
    assert.equal(burnAlert(food(2500, 1, 10000), day1)?.level, 'warn');
  });

  test('overspending is its own level; last day and 100% used on pace is quiet', () => {
    const over = burnAlert(food(r(5500)), at(2026, 12, 31));
    assert.equal(over?.level, 'over');
    assert.equal(over?.message, 'Food is ₹500 over budget with 1 day left');
    assert.equal(burnAlert(food(r(5000)), at(2026, 12, 31)), null);
    assert.equal(burnAlert(food(1, 1, 0), at(2026, 12, 7))?.level, 'over'); // no budget at all
    assert.equal(burnAlert(food(0, 1, 0), at(2026, 12, 7)), null);
  });

  test('alerts are sorted: overspent first, then the biggest burn', () => {
    const list = burnAlerts(
      [
        { ...food(r(3750)), id: 1, name: 'Food' },
        { id: 2, name: 'Travel', monthlyLimit: r(1000), currentSpent: r(1200), resetDay: 1 },
        { id: 3, name: 'Fun', monthlyLimit: r(1000), currentSpent: r(900), resetDay: 1 },
      ],
      at(2026, 12, 16),
    );
    assert.deepEqual(list.map((a) => a.name), ['Travel', 'Fun', 'Food']);
  });
});

const tx = (o: Partial<TxLike> & Pick<TxLike, 'type' | 'amount'>): TxLike => ({ accountId: 1, bucketId: 1, timestamp: at(2026, 12, 10).getTime(), ...o });
const stl = (o: Partial<SettlementLike>): SettlementLike => ({
  amount: 0, accountId: 1, bucketId: null, accountBalanceBefore: 0, accountBalanceAfter: 0,
  bucketRemainingBefore: null, bucketRemainingAfter: null, timestamp: at(2026, 12, 12).getTime(), ...o,
});
const DEC = monthRange(2026, 11);

describe('analytics', () => {
  test('only real spending counts: transfers, income and borrowed logs are ignored', () => {
    const events = spendEvents(
      [
        tx({ type: 'expense', amount: r(2000) }),
        tx({ type: 'transfer', amount: r(500), bucketId: 1 }),
        tx({ type: 'income', amount: r(9000), bucketId: null }),
        tx({ type: 'expense', amount: r(400), accountId: null }), // borrowed log: nothing moved
      ],
      [],
    );
    assert.deepEqual(events.map((e) => e.delta), [r(2000)]);
    assert.equal(spendSummary(events, DEC).net, r(2000));
  });

  test('repayments: lent credit reduces net spend, borrowed repayment adds, offsets are ignored', () => {
    const events = spendEvents(
      [tx({ type: 'expense', amount: r(2000) })],
      [
        stl({ amount: r(300), bucketId: 1, bucketRemainingBefore: r(3000), bucketRemainingAfter: r(3300), accountBalanceBefore: r(10400), accountBalanceAfter: r(10700) }),
        stl({ amount: r(100), bucketId: 1, bucketRemainingBefore: r(3300), bucketRemainingAfter: r(3200), accountBalanceBefore: r(10700), accountBalanceAfter: r(10600) }),
        stl({ amount: r(50), accountBalanceBefore: 5, accountBalanceAfter: 5 }), // an offset
      ],
    );
    const s = spendSummary(events, DEC);
    assert.deepEqual([s.spent, s.creditedBack, s.net], [r(2000) + r(100), r(300), r(1800)]);
    assert.equal(s.byBucket.get(1), r(1800));
  });

  test('month boundaries: first instant included, next month\'s first instant excluded', () => {
    const events = spendEvents(
      [tx({ type: 'expense', amount: 100, timestamp: DEC.start }), tx({ type: 'expense', amount: 200, timestamp: DEC.end }), tx({ type: 'expense', amount: 400, timestamp: DEC.start - 1 })],
      [],
    );
    assert.equal(spendSummary(events, DEC).net, 100);
  });

  test('daily cumulative net accumulates day by day and stops at today', () => {
    const events = spendEvents(
      [tx({ type: 'expense', amount: 1000, timestamp: at(2026, 12, 1).getTime() }), tx({ type: 'expense', amount: 500, timestamp: at(2026, 12, 3).getTime() })],
      [stl({ bucketId: 1, bucketRemainingBefore: 100, bucketRemainingAfter: 400, timestamp: at(2026, 12, 3, 18).getTime(), accountBalanceBefore: 0, accountBalanceAfter: 300 })],
    );
    assert.deepEqual(dailyCumulativeNet(events, DEC, 31, 4), [1000, 1000, 1200, 1200]);
  });

  test('cashflow: income and repayments in, expenses and repayments out; transfers never appear', () => {
    const events = cashEvents(
      [
        tx({ type: 'income', amount: r(5000), bucketId: null }),
        tx({ type: 'expense', amount: r(2000) }),
        tx({ type: 'transfer', amount: r(1000), bucketId: null }),
        tx({ type: 'expense', amount: r(400), accountId: null }),
      ],
      [
        stl({ amount: r(300), accountBalanceBefore: r(100), accountBalanceAfter: r(400) }),
        stl({ amount: r(50), accountBalanceBefore: r(400), accountBalanceAfter: r(350) }),
        stl({ amount: r(50), accountBalanceBefore: r(9), accountBalanceAfter: r(9) }),
      ],
    );
    const c = cashSummary(events, DEC);
    assert.deepEqual([c.moneyIn, c.moneyOut, c.net, c.income], [r(5300), r(2050), r(3250), r(5000)]);
    assert.deepEqual(c.byAccount.get(1), { in: r(5300), out: r(2050), net: r(3250) });
  });

  test('monthly trend covers each calendar month and crosses the year boundary', () => {
    const events = spendEvents(
      [
        tx({ type: 'expense', amount: 100, timestamp: at(2026, 11, 20).getTime() }),
        tx({ type: 'expense', amount: 200, timestamp: at(2026, 12, 5).getTime() }),
        tx({ type: 'expense', amount: 400, timestamp: at(2027, 1, 9).getTime() }),
      ],
      [],
    );
    const t = monthlyNetTrend(events, 2027, 0, 3);
    assert.deepEqual(t.map((m) => [m.year, m.month0, m.net]), [[2026, 10, 100], [2026, 11, 200], [2027, 0, 400]]);
  });
});

describe('csv export', () => {
  test('paise become exact rupee decimals', () => {
    assert.equal(paiseToDecimal(123456), '1234.56');
    assert.equal(paiseToDecimal(5), '0.05');
    assert.equal(paiseToDecimal(-5), '-0.05');
    assert.equal(paiseToDecimal(0), '0.00');
    assert.equal(paiseToDecimal(-123400), '-1234.00');
  });

  test('cells are quoted when needed and formulas are defused in text only', () => {
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('line\nbreak'), '"line\nbreak"');
    assert.equal(csvCell('=SUM(A1)', { text: true }), "'=SUM(A1)");
    assert.equal(csvCell(-500), '-500'); // numbers are left alone
    assert.equal(csvCell(null), '');
  });

  test('transactions CSV: one row per transaction, oldest first, amounts exact', () => {
    const base = { userShareAmount: null, toAccountId: null, toBucketId: null, accountBalanceBefore: r(100), accountBalanceAfter: r(95), bucketRemainingBefore: r(100), bucketRemainingAfter: r(95), isSplit: false };
    const csv = transactionsCsv(
      [
        { ...base, id: 2, type: 'expense', amount: 505, title: '=evil, "x"', accountId: 1, bucketId: 1, timestamp: Date.UTC(2026, 11, 2) },
        { ...base, id: 1, type: 'expense', amount: r(5), title: 'Chai', accountId: 1, bucketId: 1, timestamp: Date.UTC(2026, 11, 1) },
      ],
      [{ id: 1, name: 'UPI' }],
      [{ id: 1, name: 'Food' }],
    );
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 3);
    assert.equal(lines[1], '2026-12-01T00:00:00.000Z,expense,Chai,5.00,,UPI,,Food,,100.00,95.00,100.00,95.00,no');
    assert.ok(lines[2]?.includes(`"'=evil, ""x"""`), 'formula-leading title is defused and quoted');
    assert.ok(lines[2]?.includes(',5.05,'));
  });

  test('ledger CSV lists entries with their payments and offsets', () => {
    const csv = ledgerCsv(
      [{ id: 1, transactionId: 7, personId: 1, originBucketId: 1, direction: 'lent', originalAmount: r(750), remainingAmount: r(450), status: 'partial', createdAt: Date.UTC(2026, 11, 1) }],
      [
        { id: 1, ledgerEntryId: 1, personId: 1, amount: r(300), accountId: 1, bucketId: 1, accountBalanceBefore: r(1), accountBalanceAfter: r(301), timestamp: Date.UTC(2026, 11, 3) },
        { id: 2, ledgerEntryId: 1, personId: 1, amount: r(10), accountId: 1, bucketId: null, accountBalanceBefore: r(5), accountBalanceAfter: r(5), timestamp: Date.UTC(2026, 11, 4) },
      ],
      [{ id: 1, name: 'Asha' }], [{ id: 1, name: 'UPI' }], [{ id: 1, name: 'Food' }], [{ id: 7, title: 'Dinner' }],
    );
    const lines = csv.trim().split('\r\n');
    assert.equal(lines[1], 'Asha,entry,2026-12-01T00:00:00.000Z,lent,Dinner,750.00,450.00,partial,,Food');
    assert.equal(lines[2], 'Asha,payment,2026-12-03T00:00:00.000Z,lent,,300.00,,,UPI,Food');
    assert.equal(lines[3], 'Asha,offset,2026-12-04T00:00:00.000Z,lent,,10.00,,,,');
  });
});
