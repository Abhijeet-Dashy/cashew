import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  FinanceError,
  planAccountTransfer,
  planCategoryTransfer,
  planExpense,
  planIncome,
} from './accounting.ts';

const rupees = (n: number) => n * 100;

test('expense deducts from both account and category and snapshots the impact', () => {
  // UPI ₹12,400 → ₹10,400 | Food ₹3,200 → ₹1,200 left (the spec's example)
  const plan = planExpense(
    { balance: rupees(12400) },
    { monthlyLimit: rupees(5000), currentSpent: rupees(1800) },
    rupees(2000),
  );
  assert.equal(plan.newBalance, rupees(10400));
  assert.equal(plan.newSpent, rupees(3800));
  assert.deepEqual(plan.snapshot, {
    accountBalanceBefore: rupees(12400),
    accountBalanceAfter: rupees(10400),
    categoryRemainingBefore: rupees(3200),
    categoryRemainingAfter: rupees(1200),
  });
});

test('expense can push a category negative (overspend is shown, not blocked)', () => {
  const plan = planExpense(
    { balance: rupees(1000) },
    { monthlyLimit: rupees(500), currentSpent: rupees(400) },
    rupees(300),
  );
  assert.equal(plan.snapshot.categoryRemainingAfter, -rupees(200));
});

test('income only changes the account', () => {
  const plan = planIncome({ balance: rupees(100) }, rupees(50));
  assert.equal(plan.newBalance, rupees(150));
  assert.deepEqual(Object.keys(plan.snapshot).sort(), ['accountBalanceAfter', 'accountBalanceBefore']);
});

test('account transfer moves balance without touching categories', () => {
  const plan = planAccountTransfer({ balance: rupees(10000) }, { balance: rupees(200) }, rupees(2000));
  assert.equal(plan.newFromBalance, rupees(8000));
  assert.equal(plan.newToBalance, rupees(2200));
  // total money is conserved
  assert.equal(plan.newFromBalance + plan.newToBalance, rupees(10200));
  assert.ok(!('newSpent' in plan));
});

test('category transfer moves limit, never spending, and conserves total allocation', () => {
  const from = { monthlyLimit: rupees(2000), currentSpent: rupees(500) };
  const to = { monthlyLimit: rupees(5000), currentSpent: rupees(4000) };
  const plan = planCategoryTransfer(from, to, rupees(500));
  assert.equal(plan.newFromLimit, rupees(1500));
  assert.equal(plan.newToLimit, rupees(5500));
  assert.equal(plan.newFromLimit + plan.newToLimit, from.monthlyLimit + to.monthlyLimit);
  assert.deepEqual(plan.snapshot, {
    categoryRemainingBefore: rupees(1500),
    categoryRemainingAfter: rupees(1000),
  });
});

test('category transfer cannot move already-spent budget', () => {
  const from = { monthlyLimit: rupees(2000), currentSpent: rupees(1800) };
  const to = { monthlyLimit: rupees(1000), currentSpent: 0 };
  assert.throws(() => planCategoryTransfer(from, to, rupees(300)), FinanceError);
});

test('rejects zero, negative and fractional-paise amounts', () => {
  const acct = { balance: 1000 };
  const category = { monthlyLimit: 1000, currentSpent: 0 };
  for (const bad of [0, -5, 1.5, Number.NaN]) {
    assert.throws(() => planExpense(acct, category, bad), FinanceError);
    assert.throws(() => planIncome(acct, bad), FinanceError);
  }
});
