import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { formatShortDate, streamEndDate, streamProgress, type StreamState, type StreamTxLike } from './streams.ts';

const r = (n: number) => n * 100;
const at = (y: number, m1: number, d: number, h = 12) => new Date(y, m1 - 1, d, h);
const ymd = (d: Date | null) => (d ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : null);

const recurring = (over: Partial<StreamState & { id: number }> = {}) => ({
  id: 1, amount: r(5000), recurrence: 'recurring' as const, expectedDay: 5, lastReceivedAt: null as number | null, isCompleted: false, ...over,
});
const income = (amount: number, ts: Date, streamId = 1): StreamTxLike => ({ type: 'income', amount, streamId, timestamp: ts.getTime() });
const spend = (amount: number, ts: Date, streamId: number | null = 1): StreamTxLike => ({ type: 'expense', amount, streamId, timestamp: ts.getTime() });

describe('stream end date', () => {
  test('recurring and received: the expected day next month, across the year boundary', () => {
    assert.deepEqual(ymd(streamEndDate(recurring(), at(2026, 12, 7).getTime(), at(2026, 12, 10))), [2027, 1, 5]);
    assert.deepEqual(ymd(streamEndDate(recurring(), at(2026, 3, 7).getTime(), at(2026, 3, 10))), [2026, 4, 5]);
  });

  test('a day that does not exist next month is clamped to its last day', () => {
    const day31 = recurring({ expectedDay: 31 });
    assert.deepEqual(ymd(streamEndDate(day31, at(2027, 1, 15).getTime(), at(2027, 1, 20))), [2027, 2, 28]);
    assert.deepEqual(ymd(streamEndDate(day31, at(2028, 1, 15).getTime(), at(2028, 1, 20))), [2028, 2, 29]); // leap year
    assert.deepEqual(ymd(streamEndDate(day31, at(2026, 10, 31).getTime(), at(2026, 10, 31))), [2026, 11, 30]);
  });

  test('no expected day: the same day of the month it arrived, next month', () => {
    const anyDay = recurring({ expectedDay: null });
    assert.deepEqual(ymd(streamEndDate(anyDay, at(2026, 12, 9).getTime(), at(2026, 12, 10))), [2027, 1, 9]);
    assert.deepEqual(ymd(streamEndDate(anyDay, at(2027, 1, 31).getTime(), at(2027, 1, 31))), [2027, 2, 28]);
  });

  test('still due: this month\'s expected day, or nothing if no day is set', () => {
    assert.deepEqual(ymd(streamEndDate(recurring(), null, at(2026, 12, 3))), [2026, 12, 5]);
    assert.equal(streamEndDate(recurring({ expectedDay: null }), null, at(2026, 12, 3)), null);
    assert.deepEqual(ymd(streamEndDate(recurring({ expectedDay: 31 }), null, at(2027, 2, 3))), [2027, 2, 28]);
  });

  test('one-time streams have no end date', () => {
    assert.equal(streamEndDate({ recurrence: 'one_time', expectedDay: null }, at(2026, 12, 7).getTime(), at(2026, 12, 10)), null);
  });

  test('short date labels drop the year only for this year', () => {
    const now = at(2026, 12, 10);
    assert.equal(formatShortDate(at(2026, 12, 7), now), '7 Dec');
    assert.equal(formatShortDate(at(2027, 1, 5), now), '5 Jan 2027');
    assert.equal(formatShortDate(at(2026, 1, 31), now), '31 Jan');
  });
});

describe('stream spending progress', () => {
  const now = at(2026, 12, 10);

  test('received ₹5,000 and spent ₹1,200: exact figures, dates and bar', () => {
    const p = streamProgress(recurring(), [income(r(5000), at(2026, 12, 7)), spend(r(1200), at(2026, 12, 9))], now);
    assert.deepEqual([p.spent, p.total, p.over], [r(1200), r(5000), false]);
    assert.equal(p.fraction, 0.24);
    assert.equal(p.receivedAt, at(2026, 12, 7).getTime());
    assert.deepEqual(ymd(p.endDate), [2027, 1, 5]);
  });

  test('before anything arrives: nothing spent, expected amount as the total, no received date', () => {
    const p = streamProgress(recurring(), [], now);
    assert.deepEqual([p.spent, p.total, p.fraction, p.receivedAt], [0, r(5000), 0, null]);
    assert.deepEqual(ymd(p.endDate), [2026, 12, 5]);
  });

  test('a recurring stream restarts each calendar month: last month\'s spending is not counted', () => {
    const txs = [income(r(5000), at(2026, 11, 7)), spend(r(4000), at(2026, 11, 20)), income(r(5000), at(2026, 12, 7)), spend(r(500), at(2026, 12, 8))];
    const p = streamProgress(recurring(), txs, now);
    assert.deepEqual([p.spent, p.total], [r(500), r(5000)]);
    // and on 1 Dec 00:00 the period is exactly December
    assert.equal(streamProgress(recurring(), [spend(100, at(2026, 11, 30, 23))], at(2026, 12, 1, 0)).spent, 0);
    assert.equal(streamProgress(recurring(), [spend(100, new Date(2026, 11, 1, 0, 0, 0))], at(2026, 12, 1, 0)).spent, 100);
  });

  test('paid twice in a month: the total is everything received, so the bar stays honest', () => {
    const txs = [income(r(5000), at(2026, 12, 7)), income(r(5000), at(2026, 12, 20)), spend(r(3000), at(2026, 12, 21))];
    const p = streamProgress(recurring(), txs, at(2026, 12, 22));
    assert.deepEqual([p.spent, p.total, p.fraction], [r(3000), r(10000), 0.3]);
    assert.equal(p.receivedAt, at(2026, 12, 20).getTime()); // the latest receipt
  });

  test('spending more than was received caps the bar at full and flags it', () => {
    const p = streamProgress(recurring(), [income(r(1000), at(2026, 12, 7)), spend(r(1500), at(2026, 12, 8))], now);
    assert.deepEqual([p.fraction, p.over, p.spent, p.total], [1, true, r(1500), r(1000)]);
  });

  test('only this stream\'s transactions count', () => {
    const txs = [income(r(5000), at(2026, 12, 7)), spend(r(700), at(2026, 12, 8), 2), spend(r(300), at(2026, 12, 8), null), income(r(9999), at(2026, 12, 8), 2)];
    const p = streamProgress(recurring(), txs, now);
    assert.deepEqual([p.spent, p.total], [0, r(5000)]);
  });

  test('one-time streams count everything since they began, and keep their received date', () => {
    const oneTime = { id: 1, amount: r(10000), recurrence: 'one_time' as const, expectedDay: null, lastReceivedAt: at(2026, 6, 1).getTime(), isCompleted: true };
    const p = streamProgress(oneTime, [income(r(10000), at(2026, 6, 1)), spend(r(2500), at(2026, 7, 4)), spend(r(2500), at(2026, 12, 4))], now);
    assert.deepEqual([p.spent, p.total, p.fraction], [r(5000), r(10000), 0.5]);
    assert.equal(p.receivedAt, at(2026, 6, 1).getTime());
    assert.equal(p.endDate, null);
  });

  test('a zero amount never produces NaN or Infinity', () => {
    const p = streamProgress(recurring({ amount: 0 }), [spend(100, at(2026, 12, 8))], now);
    assert.deepEqual([p.fraction, Number.isFinite(p.fraction)], [0, true]);
  });
});
