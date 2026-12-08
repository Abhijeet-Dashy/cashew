import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { FinanceError } from './accounting.ts';
import {
  ledgerStatus,
  personBalances,
  planNetSettlement,
  planSettlement,
  resolveLentShares,
  settlementFlow,
  splitEqual,
  summarizeSettlement,
  totals,
  validateShares,
} from './ledger.ts';

const r = (n: number) => n * 100;

describe('splitting', () => {
  test('equal split always sums exactly to the total, extra paise to the first parts', () => {
    assert.deepEqual(splitEqual(r(2000), 4), [r(500), r(500), r(500), r(500)]);
    assert.deepEqual(splitEqual(1000, 3), [334, 333, 333]);
    assert.deepEqual(splitEqual(1, 3), [1, 0, 0]);
    for (const [total, n] of [[9999, 7], [100, 3], [r(1234), 5]] as const) {
      assert.equal(splitEqual(total, n).reduce((a, b) => a + b, 0), total);
    }
    assert.throws(() => splitEqual(100, 0), FinanceError);
    assert.throws(() => splitEqual(0, 2), FinanceError);
  });

  test('user takes the rounding paise, friends are never overcharged', () => {
    const { shares, userShare } = resolveLentShares(1000, { personIds: [1, 2], includeMe: true, custom: null });
    assert.equal(userShare, 334);
    assert.deepEqual(shares, [{ personId: 1, amount: 333 }, { personId: 2, amount: 333 }]);
  });

  test('equal split without me: the user fully lent the money', () => {
    const { shares, userShare } = resolveLentShares(r(900), { personIds: [1, 2, 3], includeMe: false, custom: null });
    assert.equal(userShare, 0);
    assert.deepEqual(shares.map((s) => s.amount), [r(300), r(300), r(300)]);
  });

  test("spec example: ₹2,000 dinner — user ₹500, Friend A ₹750, Friend B ₹750", () => {
    const { shares, userShare } = resolveLentShares(r(2000), {
      personIds: [1, 2],
      includeMe: true,
      custom: { 1: r(750), 2: r(750) },
    });
    assert.equal(userShare, r(500));
    assert.deepEqual(shares, [{ personId: 1, amount: r(750) }, { personId: 2, amount: r(750) }]);
  });

  test('custom shares are validated', () => {
    assert.throws(() => validateShares(r(100), [{ personId: 1, amount: r(60) }, { personId: 2, amount: r(50) }]), /more than the total/);
    assert.throws(() => validateShares(r(100), [{ personId: 1, amount: 0 }]), /above zero/);
    assert.throws(() => validateShares(r(100), [{ personId: 1, amount: 10 }, { personId: 1, amount: 10 }]), /only appear once/);
    assert.throws(() => validateShares(r(100), []), /at least one/);
    assert.equal(validateShares(r(100), [{ personId: 1, amount: r(100) }]), 0); // fully lent is fine
    assert.throws(() => resolveLentShares(r(100), { personIds: [], includeMe: true, custom: null }), FinanceError);
  });
});

describe('ledger status and balances', () => {
  test('status', () => {
    assert.equal(ledgerStatus(r(750), r(750)), 'pending');
    assert.equal(ledgerStatus(r(750), r(450)), 'partial');
    assert.equal(ledgerStatus(r(750), 0), 'settled');
  });

  test('balances net lent against borrowed per person', () => {
    const b = personBalances([
      { personId: 1, direction: 'lent', remainingAmount: r(750) },
      { personId: 1, direction: 'borrowed', remainingAmount: r(200) },
      { personId: 2, direction: 'borrowed', remainingAmount: r(400) },
      { personId: 3, direction: 'lent', remainingAmount: 0 },
    ]);
    assert.deepEqual(b.get(1), { owesYou: r(750), youOwe: r(200), net: r(550) });
    assert.deepEqual(b.get(2), { owesYou: 0, youOwe: r(400), net: -r(400) });
    assert.equal(b.get(3)?.net, 0);
    // headline totals are per-person NET: Person 1 is owed ₹550, you owe Person 2 ₹400
    assert.deepEqual(totals(b.values()), { owedToYou: r(550), youOwe: r(400) });
  });
});

describe('settlement planning', () => {
  const food = { monthlyLimit: r(5000), currentSpent: r(3800) }; // ₹1,200 left
  const categories = new Map([[1, food], [2, { monthlyLimit: r(2000), currentSpent: r(500) }]]);

  test('spec example: Friend A repays ₹300 of ₹750 — credits UPI and the origin category', () => {
    const plan = planSettlement({
      direction: 'lent',
      entries: [{ id: 10, remaining: r(750), originCategoryId: 1 }],
      amount: r(300),
      accountBalance: r(10400),
      categories,
    });
    const [a] = plan.allocations;
    assert.equal(plan.allocations.length, 1);
    assert.equal(a?.newRemaining, r(450));
    assert.equal(plan.finalAccountBalance, r(10700));
    assert.equal(plan.finalCategorySpent.get(1), r(3500));
    // UPI ₹10,400 → ₹10,700 | Food ₹1,200 → ₹1,500 left
    assert.deepEqual(summarizeSettlement(plan), {
      accountBalanceBefore: r(10400),
      accountBalanceAfter: r(10700),
      categoryId: 1,
      categoryRemainingBefore: r(1200),
      categoryRemainingAfter: r(1500),
    });
  });

  test('credit can be redirected to a different category', () => {
    const plan = planSettlement({
      direction: 'lent',
      entries: [{ id: 10, remaining: r(750), originCategoryId: 1 }],
      amount: r(300),
      accountBalance: 0,
      categories,
      categoryOverrideId: 2,
    });
    assert.equal(plan.finalCategorySpent.get(2), r(200));
    assert.ok(!plan.finalCategorySpent.has(1), 'origin category is left alone');
    assert.equal(summarizeSettlement(plan).categoryId, 2);
  });

  test('cash basis: repaying a borrowed ₹400 moves the account AND the category together', () => {
    const plan = planSettlement({
      direction: 'borrowed',
      entries: [{ id: 11, remaining: r(400), originCategoryId: 1 }],
      amount: r(400),
      accountBalance: r(10000),
      categories,
    });
    assert.equal(plan.finalAccountBalance, r(9600));
    assert.equal(plan.finalCategorySpent.get(1), r(3800) + r(400)); // Food charged now, ₹1,200 → ₹800 left
    assert.deepEqual(summarizeSettlement(plan), {
      accountBalanceBefore: r(10000),
      accountBalanceAfter: r(9600),
      categoryId: 1,
      categoryRemainingBefore: r(1200),
      categoryRemainingAfter: r(800),
    });
    assert.equal(plan.allocations[0]?.newRemaining, 0);
  });

  test('a borrowed repayment can be charged to a different category than the original', () => {
    const plan = planSettlement({
      direction: 'borrowed',
      entries: [{ id: 11, remaining: r(400), originCategoryId: 1 }],
      amount: r(100),
      accountBalance: r(1000),
      categories,
      categoryOverrideId: 2,
    });
    assert.equal(plan.finalCategorySpent.get(2), r(600));
    assert.ok(!plan.finalCategorySpent.has(1));
  });

  test('a repayment is applied oldest-first across entries', () => {
    const plan = planSettlement({
      direction: 'lent',
      entries: [
        { id: 1, remaining: r(100), originCategoryId: 1 },
        { id: 2, remaining: r(200), originCategoryId: 1 },
        { id: 3, remaining: r(300), originCategoryId: 2 },
      ],
      amount: r(250),
      accountBalance: 0,
      categories,
    });
    assert.deepEqual(plan.allocations.map((a) => [a.entryId, a.amount, a.newRemaining]), [
      [1, r(100), 0],
      [2, r(150), r(50)],
    ]);
    // snapshots chain: each allocation starts where the previous one ended
    assert.equal(plan.allocations[1]?.accountBefore, r(100));
    assert.equal(plan.finalAccountBalance, r(250));
    assert.equal(plan.finalCategorySpent.get(1), r(3800) - r(250));
  });

  test('credits across different origin categories leave the category summary empty but keep per-entry detail', () => {
    const plan = planSettlement({
      direction: 'lent',
      entries: [
        { id: 1, remaining: r(100), originCategoryId: 1 },
        { id: 2, remaining: r(100), originCategoryId: 2 },
      ],
      amount: r(200),
      accountBalance: 0,
      categories,
    });
    assert.equal(summarizeSettlement(plan).categoryId, null);
    assert.deepEqual(plan.allocations.map((a) => a.categoryId), [1, 2]);
  });

  test('over-paying, empty ledgers and unknown categories are rejected', () => {
    const base = { direction: 'lent' as const, accountBalance: 0, categories };
    assert.throws(() => planSettlement({ ...base, entries: [{ id: 1, remaining: 100, originCategoryId: 1 }], amount: 101 }), /more than what’s owed/);
    assert.throws(() => planSettlement({ ...base, entries: [{ id: 1, remaining: 0, originCategoryId: 1 }], amount: 1 }), /Nothing is owed/);
    assert.throws(() => planSettlement({ ...base, entries: [{ id: 1, remaining: 100, originCategoryId: 99 }], amount: 50 }), /no longer exists/);
    assert.throws(() => planSettlement({ ...base, entries: [{ id: 1, remaining: 100, originCategoryId: 1 }], amount: 0 }), FinanceError);
  });

  describe('net settlement (ledger-only offset, then cash)', () => {
    // Food ₹100 limit. Lent ₹5 charged ₹5 when logged; borrowed ₹10 charged NOTHING.
    const food = new Map([[1, { monthlyLimit: r(100), currentSpent: r(5) }]]);
    const lentEntry = { id: 1, direction: 'lent' as const, remaining: r(5), originCategoryId: 1, createdAt: 1 };
    const borrowedEntry = { id: 2, direction: 'borrowed' as const, remaining: r(10), originCategoryId: 1, createdAt: 2 };

    test('₹5 lent vs ₹10 borrowed, pay ₹5: offset is ledger-only; the cash moves UPI and Food together', () => {
      const plan = planNetSettlement({ entries: [lentEntry, borrowedEntry], amount: r(5), accountBalance: r(95), categories: food });
      assert.equal(plan.cashDirection, 'borrowed');
      assert.equal(plan.offsetTotal, r(5));
      assert.deepEqual(plan.offsets, [{ lentEntryId: 1, borrowedEntryId: 2, amount: r(5) }]);
      assert.equal(plan.finalAccountBalance, r(90));
      assert.equal(plan.finalCategorySpent.get(1), r(10)); // Food ₹95 → ₹90 left, from the cash leg only
      assert.deepEqual([...plan.finalRemaining], [[1, 0], [2, 0]]);
      assert.deepEqual(summarizeSettlement(plan), {
        accountBalanceBefore: r(95),
        accountBalanceAfter: r(90),
        categoryId: 1,
        categoryRemainingBefore: r(95),
        categoryRemainingAfter: r(90),
      });
    });

    test('the offset step alone never moves an account or a category', () => {
      const plan = planNetSettlement({
        entries: [lentEntry, { ...borrowedEntry, remaining: r(5) }],
        amount: 0,
        accountBalance: r(95),
        categories: food,
      });
      assert.equal(plan.cashDirection, null);
      assert.equal(plan.cash, null);
      assert.equal(plan.finalAccountBalance, r(95));
      assert.equal(plan.finalCategorySpent.size, 0);
      assert.deepEqual([...plan.finalRemaining], [[1, 0], [2, 0]]);
      assert.ok(plan.allocations.every((a) => a.categoryId === null && a.accountBefore === a.accountAfter));
    });

    test('Sequence B: lent ₹20, borrowed ₹10, receive net ₹10 → account and category both credited', () => {
      const plan = planNetSettlement({
        entries: [{ ...lentEntry, remaining: r(20) }, { ...borrowedEntry, remaining: r(10) }],
        amount: r(10),
        accountBalance: r(80),
        categories: new Map([[1, { monthlyLimit: r(100), currentSpent: r(20) }]]),
      });
      assert.equal(plan.cashDirection, 'lent');
      assert.equal(plan.finalAccountBalance, r(90));
      assert.equal(plan.finalCategorySpent.get(1), r(10)); // Food ₹80 → ₹90 left
      assert.deepEqual([...plan.finalRemaining], [[1, 0], [2, 0]]);
    });

    test('partial cash leaves the remainder open; offsets are oldest-first across entries', () => {
      const plan = planNetSettlement({
        entries: [
          { id: 1, direction: 'lent', remaining: r(3), originCategoryId: 1, createdAt: 1 },
          { id: 2, direction: 'lent', remaining: r(4), originCategoryId: 1, createdAt: 2 },
          { id: 3, direction: 'borrowed', remaining: r(5), originCategoryId: 1, createdAt: 3 },
          { id: 4, direction: 'borrowed', remaining: r(10), originCategoryId: 1, createdAt: 4 },
        ],
        amount: r(3),
        accountBalance: r(50),
        categories: food,
      });
      // lent 7 vs borrowed 15 → offset 7, leaving ₹8 you owe; pay ₹3 of it
      assert.equal(plan.offsetTotal, r(7));
      assert.deepEqual(plan.offsets.map((o) => [o.lentEntryId, o.borrowedEntryId, o.amount]), [
        [1, 3, r(3)],
        [2, 3, r(2)],
        [2, 4, r(2)],
      ]);
      assert.equal(plan.finalRemaining.get(3), 0);
      assert.equal(plan.finalRemaining.get(4), r(5)); // 10 − 2 offset − 3 cash
      assert.equal(plan.finalAccountBalance, r(47));
      assert.equal(plan.finalCategorySpent.get(1), r(5) + r(3)); // only the ₹3 cash charges Food
    });

    test('with one side only it is a plain settlement; borrowed now charges the category', () => {
      const plan = planNetSettlement({ entries: [borrowedEntry], amount: r(10), accountBalance: r(95), categories: food });
      assert.equal(plan.offsetTotal, 0);
      assert.equal(plan.finalAccountBalance, r(85));
      assert.equal(plan.finalCategorySpent.get(1), r(15));
    });

    test('over-paying, nothing owed and zero-with-no-offset are rejected', () => {
      assert.throws(() => planNetSettlement({ entries: [lentEntry, borrowedEntry], amount: r(6), accountBalance: 0, categories: food }), /more than what’s owed/);
      assert.throws(() => planNetSettlement({ entries: [], amount: r(1), accountBalance: 0, categories: food }), /Nothing is owed/);
      assert.throws(() => planNetSettlement({ entries: [borrowedEntry], amount: 0, accountBalance: 0, categories: food }), /Enter an amount/);
      assert.throws(() => planNetSettlement({ entries: [lentEntry], amount: -1, accountBalance: 0, categories: food }), FinanceError);
    });

    test('settlementFlow tells cash in, cash out and pure offsets apart', () => {
      assert.equal(settlementFlow(100, 150), 'in');
      assert.equal(settlementFlow(150, 100), 'out');
      assert.equal(settlementFlow(100, 100), 'even');
      assert.equal(settlementFlow(null, null), 'even');
    });
  });

  test('total money is conserved: account gain equals category credit for a lent repayment', () => {
    const plan = planSettlement({
      direction: 'lent',
      entries: [{ id: 1, remaining: r(750), originCategoryId: 1 }],
      amount: r(300),
      accountBalance: r(100),
      categories,
    });
    const accountDelta = plan.finalAccountBalance - r(100);
    const categoryDelta = food.currentSpent - (plan.finalCategorySpent.get(1) ?? 0);
    assert.equal(accountDelta, categoryDelta);
  });
});
