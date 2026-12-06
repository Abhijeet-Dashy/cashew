import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatINR, parseAmountInput, toPaise } from './money.ts';

test('formatINR uses Indian digit grouping', () => {
  assert.equal(formatINR(0), '₹0');
  assert.equal(formatINR(toPaise(999)), '₹999');
  assert.equal(formatINR(toPaise(1000)), '₹1,000');
  assert.equal(formatINR(toPaise(10000)), '₹10,000');
  assert.equal(formatINR(toPaise(125000)), '₹1,25,000');
  assert.equal(formatINR(toPaise(12345678)), '₹1,23,45,678');
});

test('formatINR shows paise only when present, and handles signs', () => {
  assert.equal(formatINR(1050), '₹10.50');
  assert.equal(formatINR(100005), '₹1,000.05');
  assert.equal(formatINR(-250000), '-₹2,500');
  assert.equal(formatINR(30000, { sign: true }), '+₹300');
  assert.equal(formatINR(0, { sign: true }), '₹0');
});

test('toPaise avoids float drift', () => {
  assert.equal(toPaise(0.1 + 0.2), 30);
  assert.equal(toPaise(19.99), 1999);
});

test('parseAmountInput', () => {
  assert.equal(parseAmountInput('1250'), 125000);
  assert.equal(parseAmountInput('1,250.5'), 125050);
  assert.equal(parseAmountInput('₹ 99.99'), 9999);
  assert.equal(parseAmountInput(''), null);
  assert.equal(parseAmountInput('.'), null);
  assert.equal(parseAmountInput('0'), null);
  assert.equal(parseAmountInput('12.345'), null);
  assert.equal(parseAmountInput('abc'), null);
});
