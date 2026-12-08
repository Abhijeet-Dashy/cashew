import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { FinanceError, categoryRemaining, planCategoryTransfer, planExpense, remainingAfterSpent } from './accounting.ts';
import { greeting, greetingFor } from './greeting.ts';
import { planSettlement } from './ledger.ts';
import {
  accountItem,
  burnAlert,
  burnAlerts,
  categoryItem,
  safeToSpend,
  type LimitItem,
} from './safe-to-spend.ts';
import { planStreamReceived, receivedThisMonth, recurrenceLabel, streamStatus, validateStream, type StreamState } from './streams.ts';

const r = (n: number) => n * 100;
const at = (y: number, m1: number, d: number, h = 12, min = 0, sec = 0) => new Date(y, m1 - 1, d, h, min, sec);
const cat = (id: number, name: string, limit: number | null, spent: number, resetDay = 1): LimitItem => ({ id, name, kind: 'category', limit, spent, resetDay });
const acct = (id: number, name: string, limit: number | null, spent: number): LimitItem => ({ id, name, kind: 'account', limit, spent, resetDay: 1 });

describe('greeting', () => {
  const hour = (h: number, m = 0) => greetingFor(at(2026, 12, 7, h, m).getHours());
  test('morning is 5:00 AM – 11:59 AM', () => {
    assert.equal(hour(5, 0), 'Good morning');
    assert.equal(hour(11, 59), 'Good morning');
  });
  test('afternoon is 12:00 PM – 4:59 PM', () => {
    assert.equal(hour(12, 0), 'Good afternoon');
    assert.equal(hour(16, 59), 'Good afternoon');
  });
  test('evening is 5:00 PM – 4:59 AM, across midnight', () => {
    for (const [h, m] of [[17, 0], [21, 30], [23, 59], [0, 0], [3, 15], [4, 59]] as const) {
      assert.equal(hour(h, m), 'Good evening', `${h}:${m}`);
    }
  });
  test('greets by name', () => {
    assert.equal(greeting(at(2026, 12, 7, 9), 'Abhijeet'), 'Good morning, Abhijeet');
    assert.equal(greeting(at(2026, 12, 7, 18), 'Abhijeet'), 'Good evening, Abhijeet');
  });
});

describe('stream status and the monthly reset', () => {
  test('received-this-month is calendar-exact: the last second of a month, then the next month', () => {
    const lastSecond = at(2026, 12, 31, 23, 59, 59).getTime();
    assert.equal(receivedThisMonth(lastSecond, at(2026, 12, 31, 23, 59, 59)), true);
    assert.equal(receivedThisMonth(lastSecond, at(2027, 1, 1, 0, 0, 0)), false); // resets by itself
    assert.equal(receivedThisMonth(at(2026, 12, 1, 0, 0, 0).getTime(), at(2026, 12, 31)), true);
    assert.equal(receivedThisMonth(at(2025, 12, 15).getTime(), at(2026, 12, 15)), false); // same month, other year
    assert.equal(receivedThisMonth(null, at(2026, 12, 7)), false);
  });

  test('status: recurring flips to received and back; one-time ends as completed', () => {
    const rec = { recurrence: 'recurring' as const, isCompleted: false, lastReceivedAt: null as number | null };
    assert.equal(streamStatus(rec, at(2026, 12, 7)), 'due');
    assert.equal(streamStatus({ ...rec, lastReceivedAt: at(2026, 12, 7).getTime() }, at(2026, 12, 20)), 'received');
    assert.equal(streamStatus({ ...rec, lastReceivedAt: at(2026, 12, 7).getTime() }, at(2027, 1, 2)), 'due');
    const one = { recurrence: 'one_time' as const, isCompleted: false, lastReceivedAt: null };
    assert.equal(streamStatus(one, at(2026, 12, 7)), 'due');
    assert.equal(streamStatus({ ...one, isCompleted: true, lastReceivedAt: 1 }, at(2030, 1, 1)), 'completed');
  });

  test('labels', () => {
    assert.equal(recurrenceLabel({ recurrence: 'one_time', expectedDay: null }), 'One-time');
    assert.equal(recurrenceLabel({ recurrence: 'recurring', expectedDay: null }), 'Monthly');
    const days = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map((d) => recurrenceLabel({ recurrence: 'recurring', expectedDay: d }));
    assert.deepEqual(days, ['Monthly · 1st', 'Monthly · 2nd', 'Monthly · 3rd', 'Monthly · 4th', 'Monthly · 11th', 'Monthly · 12th', 'Monthly · 13th', 'Monthly · 21st', 'Monthly · 22nd', 'Monthly · 23rd', 'Monthly · 31st']);
  });
});

describe('planStreamReceived', () => {
  const now = at(2026, 12, 7, 10);
  const recurring: StreamState = { amount: r(5000), recurrence: 'recurring', expectedDay: 5, lastReceivedAt: null, isCompleted: false };
  const oneTime: StreamState = { amount: r(10000), recurrence: 'one_time', expectedDay: null, lastReceivedAt: null, isCompleted: false };

  test('recurring: credits the exact amount, exact Before → After, never completes', () => {
    const plan = planStreamReceived(recurring, { balance: r(2000) }, now);
    assert.equal(plan.newBalance, r(7000));
    assert.deepEqual(plan.snapshot, { accountBalanceBefore: r(2000), accountBalanceAfter: r(7000) });
    assert.equal(plan.lastReceivedAt, now.getTime());
    assert.equal(plan.isCompleted, false);
  });

  test('one-time: credits once and completes; a second receipt is rejected', () => {
    const plan = planStreamReceived(oneTime, { balance: r(500) }, now);
    assert.deepEqual([plan.newBalance, plan.isCompleted], [r(10500), true]);
    assert.throws(() => planStreamReceived({ ...oneTime, isCompleted: true }, { balance: 0 }, now), /already been received/);
  });

  test('a recurring stream can be received again (paid twice) and keeps accumulating', () => {
    const first = planStreamReceived(recurring, { balance: r(2000) }, now);
    const second = planStreamReceived({ ...recurring, lastReceivedAt: first.lastReceivedAt }, { balance: first.newBalance }, now);
    assert.equal(second.newBalance, r(12000));
  });

  test('a zero-amount stream cannot be received', () => {
    assert.throws(() => planStreamReceived({ ...recurring, amount: 0 }, { balance: 0 }, now), FinanceError);
  });

  test('validation: name, amount and expected day', () => {
    assert.equal(validateStream({ name: 'Pay', amount: r(1), recurrence: 'recurring', expectedDay: 31 }), 31);
    assert.equal(validateStream({ name: 'Pay', amount: r(1), recurrence: 'recurring' }), null);
    assert.equal(validateStream({ name: 'Gig', amount: r(1), recurrence: 'one_time', expectedDay: 9 }), null); // ignored
    assert.throws(() => validateStream({ name: '  ', amount: r(1), recurrence: 'recurring' }), /name/);
    assert.throws(() => validateStream({ name: 'x', amount: 0, recurrence: 'recurring' }), FinanceError);
    assert.throws(() => validateStream({ name: 'x', amount: -5, recurrence: 'recurring' }), FinanceError);
    assert.throws(() => validateStream({ name: 'x', amount: 1.5, recurrence: 'recurring' }), FinanceError);
    assert.throws(() => validateStream({ name: 'x', amount: 5, recurrence: 'recurring', expectedDay: 0 }), /1 and 31/);
    assert.throws(() => validateStream({ name: 'x', amount: 5, recurrence: 'recurring', expectedDay: 32 }), /1 and 31/);
  });
});

describe('optional limits: null never produces NaN, an alert, or an allowance', () => {
  const now = at(2026, 12, 7); // 25 days left of a 31-day cycle
  const noNaN = (o: object) => {
    for (const [k, v] of Object.entries(o)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} is ${v}`);
  };

  test('nothing has a limit: safe-to-spend says so, with all zeros and no NaN', () => {
    const s = safeToSpend([cat(1, 'Food', null, r(900)), cat(2, 'Misc', null, 0)], [acct(1, 'SBI', null, r(300))], r(5000), now);
    assert.equal(s.hasLimits, false);
    assert.deepEqual([s.daily, s.week, s.overspent, s.limitedByCash], [0, 0, 0, false]);
    noNaN(s);
    noNaN(safeToSpend([], [], 0, now));
  });

  test('unlimited categories are ignored; only limited ones set the allowance', () => {
    // Food: ₹3,000 left over 25 days. Misc has no limit and ₹9,999 spent — irrelevant.
    const s = safeToSpend([cat(1, 'Food', r(5000), r(2000)), cat(2, 'Misc', null, r(9999))], [], r(50000), now);
    assert.deepEqual([s.hasLimits, s.daily, s.week], [true, r(120), r(840)]);
    noNaN(s);
  });

  test('only account limits set: they drive the allowance on their own', () => {
    // SBI: ₹2,500 cap, ₹500 spent → ₹2,000 left / 25 days = ₹80/day, ₹560/week
    const s = safeToSpend([cat(1, 'Food', null, r(100))], [acct(1, 'SBI', r(2500), r(500))], r(50000), now);
    assert.deepEqual([s.hasLimits, s.daily, s.week], [true, r(80), r(560)]);
  });

  test('both kinds of limit: you are only safe up to the smaller allowance', () => {
    const s = safeToSpend([cat(1, 'Food', r(5000), r(2000))], [acct(1, 'SBI', r(2500), r(500))], r(50000), now);
    assert.deepEqual([s.daily, s.week], [r(80), r(560)]); // the account cap is tighter than Food's ₹120 / ₹840
  });

  test('an overspent limited item reports the overage and contributes nothing', () => {
    const s = safeToSpend([cat(1, 'Food', r(1000), r(1500)), cat(2, 'Misc', null, r(50))], [], r(50000), now);
    assert.deepEqual([s.daily, s.week, s.overspent], [0, 0, r(500)]);
  });

  test('burn-rate: no limit means no alert, however much is spent', () => {
    assert.equal(burnAlert(cat(1, 'Misc', null, r(1_000_000)), now), null);
    assert.equal(burnAlert(acct(1, 'SBI', null, r(999)), at(2026, 12, 31)), null);
    assert.deepEqual(burnAlerts([cat(1, 'A', null, r(500)), acct(2, 'B', null, r(500))], now), []);
  });

  test('burn-rate: limited items still alert, mixed in with unlimited ones, for categories and accounts', () => {
    const alerts = burnAlerts(
      [cat(1, 'Misc', null, r(9999)), cat(2, 'Food', r(5000), r(3750)), acct(3, 'SBI', r(1000), r(1300))],
      at(2026, 12, 16),
    );
    assert.deepEqual(alerts.map((a) => [a.kind, a.name, a.level]), [['account', 'SBI', 'over'], ['category', 'Food', 'warn']]);
    assert.equal(alerts[1]?.message, 'Food is 75% used with 16 days left');
    for (const a of alerts) noNaN(a);
  });

  test('adapters read the database row shapes', () => {
    const c = categoryItem({ id: 4, name: 'Food', monthlyLimit: null, currentSpent: 12, resetDay: 9 });
    assert.deepEqual(c, { id: 4, name: 'Food', kind: 'category', limit: null, spent: 12, resetDay: 9 });
    const a = accountItem({ id: 2, name: 'SBI', monthlySpendingLimit: r(50), currentMonthSpent: 7 });
    assert.deepEqual(a, { id: 2, name: 'SBI', kind: 'account', limit: r(50), spent: 7, resetDay: 1 });
  });

  test('an expense on an unlimited category still tracks spend, with no "left" to show', () => {
    const plan = planExpense({ balance: r(1000), currentMonthSpent: r(40) }, { monthlyLimit: null, currentSpent: r(10) }, r(5));
    assert.equal(plan.newSpent, r(15));
    assert.equal(plan.newBalance, r(995));
    assert.equal(plan.newMonthSpent, r(45));
    assert.deepEqual(plan.snapshot, {
      accountBalanceBefore: r(1000), accountBalanceAfter: r(995),
      categoryRemainingBefore: null, categoryRemainingAfter: null,
    });
    assert.equal(categoryRemaining({ monthlyLimit: null, currentSpent: 5 }), null);
    assert.equal(remainingAfterSpent({ monthlyLimit: null, currentSpent: 5 }, 9), null);
    assert.equal(remainingAfterSpent({ monthlyLimit: 100, currentSpent: 5 }, 9), 91);
  });

  test('moving budget needs a limit on both sides', () => {
    assert.throws(() => planCategoryTransfer({ monthlyLimit: null, currentSpent: 0 }, { monthlyLimit: 100, currentSpent: 0 }, 10), /monthly limit/);
    assert.throws(() => planCategoryTransfer({ monthlyLimit: 100, currentSpent: 0 }, { monthlyLimit: null, currentSpent: 0 }, 10), /monthly limit/);
    const ok = planCategoryTransfer({ monthlyLimit: 100, currentSpent: 20 }, { monthlyLimit: 50, currentSpent: 0 }, 30);
    assert.deepEqual([ok.newFromLimit, ok.newToLimit, ok.snapshot.categoryRemainingBefore, ok.snapshot.categoryRemainingAfter], [70, 80, 80, 50]);
  });

  test('settling against an unlimited category moves cash and spend, with no remaining to snapshot', () => {
    const plan = planSettlement({
      direction: 'lent',
      entries: [{ id: 1, remaining: r(300), originCategoryId: 1 }],
      amount: r(100),
      accountBalance: r(500),
      categories: new Map([[1, { monthlyLimit: null, currentSpent: r(300) }]]),
    });
    assert.equal(plan.finalAccountBalance, r(600));
    assert.equal(plan.finalCategorySpent.get(1), r(200));
    assert.deepEqual([plan.allocations[0]?.categoryRemainingBefore, plan.allocations[0]?.categoryRemainingAfter], [null, null]);
  });
});
