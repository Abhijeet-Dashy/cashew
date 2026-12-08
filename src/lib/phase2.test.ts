import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatDayLabel, formatTime, formatWhen } from './dates.ts';
import { pickDefaultAccountId } from './defaults.ts';
import { impactRows } from './impact.ts';
import { formatAmountInput } from './money.ts';
import { applyKey, type NumpadKey } from './numpad.ts';

const type = (keys: (NumpadKey)[]) => keys.reduce<string>((acc, k) => applyKey(acc, k), '');

test('numpad builds amounts and blocks invalid input', () => {
  assert.equal(type(['1', '2', '5', '0']), '1250');
  assert.equal(type(['.']), '0.');
  assert.equal(type(['5', '.', '5', '0', '9']), '5.50'); // max 2 decimals
  assert.equal(type(['5', '.', '.', '5']), '5.5'); // single decimal point
  assert.equal(type(['0', '0', '0']), '0'); // no 000
  assert.equal(type(['0', '7']), '7'); // no leading zero
  assert.equal(type(['1', '2', '3', '4', '5', '6', '7', '8', '9', '1']), '123456789'); // 9 digit cap
});

test('numpad backspace', () => {
  assert.equal(type(['1', '2', 'back']), '1');
  assert.equal(type(['1', '.', 'back']), '1');
  assert.equal(type(['back']), '');
});

test('formatAmountInput groups live while typing', () => {
  assert.equal(formatAmountInput(''), '0');
  assert.equal(formatAmountInput('1250'), '1,250');
  assert.equal(formatAmountInput('125000'), '1,25,000');
  assert.equal(formatAmountInput('1250.'), '1,250.');
  assert.equal(formatAmountInput('1250.5'), '1,250.5');
  assert.equal(formatAmountInput('0.'), '0.');
});

test('default account is the most recently created expense/income account', () => {
  const accounts = [{ id: 1 }, { id: 2 }, { id: 3 }];
  assert.equal(pickDefaultAccountId([], accounts), 1);
  assert.equal(
    pickDefaultAccountId(
      [
        { id: 5, type: 'expense', accountId: 2 },
        { id: 9, type: 'income', accountId: 3 },
        { id: 7, type: 'expense', accountId: 1 },
      ],
      accounts,
    ),
    3,
  );
});

test('default account ignores transfers and unknown accounts', () => {
  const accounts = [{ id: 1 }, { id: 2 }];
  assert.equal(
    pickDefaultAccountId(
      [
        { id: 4, type: 'transfer', accountId: 2 },
        { id: 3, type: 'expense', accountId: 1 },
      ],
      accounts,
    ),
    1,
  );
  assert.equal(pickDefaultAccountId([{ id: 3, type: 'expense', accountId: 99 }], accounts), 1);
  assert.equal(pickDefaultAccountId([], []), null);
});

test('impactRows: expense shows account and category, transfers show only what moved', () => {
  const names = {
    account: (id: number) => ({ 1: 'UPI', 2: 'Cash' })[id as 1 | 2],
    category: (id: number) => ({ 1: 'Food' })[id as 1],
  };
  const base = {
    accountId: null,
    categoryId: null,
    accountBalanceBefore: null,
    accountBalanceAfter: null,
    categoryRemainingBefore: null,
    categoryRemainingAfter: null,
  };

  const expense = impactRows(
    {
      ...base,
      accountId: 1,
      categoryId: 1,
      accountBalanceBefore: 1240000,
      accountBalanceAfter: 1040000,
      categoryRemainingBefore: 320000,
      categoryRemainingAfter: 120000,
    },
    names,
  );
  assert.deepEqual(expense, [
    { kind: 'account', label: 'UPI', before: 1240000, after: 1040000, suffix: '' },
    { kind: 'category', label: 'Food', before: 320000, after: 120000, suffix: 'left' },
  ]);

  const income = impactRows(
    { ...base, accountId: 2, accountBalanceBefore: 100, accountBalanceAfter: 600 },
    names,
  );
  assert.equal(income.length, 1);
  assert.equal(income[0]?.label, 'Cash');

  assert.deepEqual(impactRows(base, names), []);
});

test('date labels', () => {
  const now = new Date(2026, 11, 6, 15, 0); // Sun 6 Dec 2026
  const at = (y: number, m: number, d: number, h = 9, min = 5) => new Date(y, m, d, h, min).getTime();

  assert.equal(formatDayLabel(at(2026, 11, 6), now), 'Today');
  assert.equal(formatDayLabel(at(2026, 11, 5), now), 'Yesterday');
  assert.equal(formatDayLabel(at(2026, 11, 1), now), 'Tue, 1 Dec');
  assert.equal(formatDayLabel(at(2025, 11, 25), now), 'Thu, 25 Dec 2025');
  assert.equal(formatTime(at(2026, 11, 6, 9, 5)), '9:05 AM');
  assert.equal(formatTime(at(2026, 11, 6, 0, 0)), '12:00 AM');
  assert.equal(formatTime(at(2026, 11, 6, 12, 30)), '12:30 PM');
  assert.equal(formatWhen(at(2026, 11, 6, 15, 42), now), 'Today, 3:42 PM');
});
