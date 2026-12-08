import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { resolveCta, timeParts, withPickedDate, withPickedTime } from './add-transaction.ts';

describe('resolveCta', () => {
  test('no amount → Enter Amount, whatever the mode', () => {
    for (const mode of ['expense', 'income', 'transfer'] as const) {
      const cta = resolveCta({ mode, amount: null, hasCategory: false, canSave: false });
      assert.deepEqual(cta, { kind: 'enter-amount', label: 'Enter Amount', enabled: true });
    }
  });

  test('an expense with an amount but no category → Select Category', () => {
    const cta = resolveCta({ mode: 'expense', amount: 25000, hasCategory: false, canSave: false });
    assert.deepEqual(cta, { kind: 'select-category', label: 'Select Category', enabled: true });
  });

  test('income and transfer never ask for a category', () => {
    assert.equal(resolveCta({ mode: 'income', amount: 100, hasCategory: false, canSave: true }).kind, 'save');
    assert.equal(resolveCta({ mode: 'transfer', amount: 100, hasCategory: false, canSave: true }).kind, 'save');
  });

  test('ready → Save <Mode>, enabled only when the form is valid', () => {
    assert.deepEqual(resolveCta({ mode: 'expense', amount: 100, hasCategory: true, canSave: true }), { kind: 'save', label: 'Save Expense', enabled: true });
    assert.equal(resolveCta({ mode: 'income', amount: 100, hasCategory: false, canSave: true }).label, 'Save Income');
    assert.equal(resolveCta({ mode: 'transfer', amount: 100, hasCategory: false, canSave: true }).label, 'Save Transfer');
    assert.equal(resolveCta({ mode: 'expense', amount: 100, hasCategory: true, canSave: false }).enabled, false);
  });
});

describe('picking a date or a time', () => {
  const base = new Date(2026, 5, 10, 19, 42, 15);

  test('a picked date keeps the time of day', () => {
    const next = withPickedDate(base, new Date(2026, 4, 1, 3, 3));
    assert.deepEqual([next.getFullYear(), next.getMonth(), next.getDate(), next.getHours(), next.getMinutes()], [2026, 4, 1, 19, 42]);
  });

  test('a picked time keeps the calendar day', () => {
    const next = withPickedTime(base, new Date(2030, 0, 1, 8, 5));
    assert.deepEqual([next.getFullYear(), next.getMonth(), next.getDate(), next.getHours(), next.getMinutes()], [2026, 5, 10, 8, 5]);
  });
});

describe('timeParts', () => {
  test('12-hour clock with zero padding', () => {
    assert.deepEqual(timeParts(new Date(2026, 0, 1, 0, 5)), { hh: '12', mm: '05', meridiem: 'AM' });
    assert.deepEqual(timeParts(new Date(2026, 0, 1, 12, 0)), { hh: '12', mm: '00', meridiem: 'PM' });
    assert.deepEqual(timeParts(new Date(2026, 0, 1, 19, 42)), { hh: '07', mm: '42', meridiem: 'PM' });
    assert.deepEqual(timeParts(new Date(2026, 0, 1, 9, 30)), { hh: '09', mm: '30', meridiem: 'AM' });
  });
});
