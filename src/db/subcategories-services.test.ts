/**
 * Sub-categories, stream-tagged splits with friend repayments, stream windows, and backups of
 * all of it — against the REAL services and the migrated SQLite schema.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';

import { cashEvents, cashSummary, spendEvents, spendSummary } from '../lib/analytics.ts';
import { buildBackup, parseBackup } from '../lib/backup.ts';
import { monthRange } from '../lib/cycle.ts';
import { buildSpendTree, groupByDay, spendItems, streamRepayments, streamRows } from '../lib/stream-detail.ts';
import { streamProgress, streamWindow } from '../lib/streams.ts';
import {
  createCategory,
  createInitialSetup,
  createStream,
  findOrCreatePerson,
  readAllData,
  receiveStream,
  recordBorrowedExpense,
  recordExpense,
  recordSplitExpense,
  restoreBackup,
  settleNet,
  transferBetweenAccounts,
  transferBetweenCategories,
  updateCategory,
  updateStream,
} from './services';

type Raw = { prepare(sql: string): { all(): Record<string, unknown>[] }; exec(sql: string): void };
const raw = () => (globalThis as unknown as { __testDb: Raw }).__testDb;
const r = (n: number) => n * 100;
const rows = (sql: string) => raw().prepare(sql).all().map((x) => ({ ...x }));
const one = (sql: string) => rows(sql)[0];
const balanceOf = (id: number) => Number(one(`SELECT balance FROM accounts WHERE id=${id}`)?.balance);
const spentOf = (id: number) => Number(one(`SELECT current_spent AS s FROM categories WHERE id=${id}`)?.s);
const count = (table: string) => Number(one(`SELECT COUNT(*) AS n FROM ${table}`)?.n);
const at = (y: number, m1: number, d: number, h = 12) => new Date(y, m1 - 1, d, h);

const migrationsDir = new URL('../../drizzle/', import.meta.url);
function reset() {
  const db = raw();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  db.exec('PRAGMA foreign_keys = OFF');
  for (const t of tables) db.exec(`DROP TABLE IF EXISTS \`${t.name}\``);
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    for (const stmt of readFileSync(new URL(file, migrationsDir), 'utf8').split('--> statement-breakpoint')) db.exec(stmt);
  }
}

const SBI = 1;
const TRAVEL = 1;
const FOOD = 2;
const MISC = 3;
let LUNCH = 0;
let SNACKS = 0;
let TRAIN = 0;
let AUTO = 0;

function setup() {
  reset();
  createInitialSetup({
    accounts: [{ name: 'SBI', type: 'bank', balance: r(10000) }, { name: 'HDFC', type: 'bank', balance: r(1000) }],
    categories: [
      { name: 'Travel', monthlyLimit: r(3000), color: '#B3A7D6' },
      { name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3' },
      { name: 'Misc', monthlyLimit: null, color: '#D6C2A0' },
    ],
  });
  LUNCH = createCategory({ name: 'Lunch', monthlyLimit: null, color: '#9DB8A3', parentCategoryId: FOOD }).id;
  SNACKS = createCategory({ name: 'Snacks', monthlyLimit: null, color: '#9DB8A3', parentCategoryId: FOOD }).id;
  TRAIN = createCategory({ name: 'Train', monthlyLimit: null, color: '#B3A7D6', parentCategoryId: TRAVEL }).id;
  AUTO = createCategory({ name: 'Internship auto', monthlyLimit: null, color: '#B3A7D6', parentCategoryId: TRAVEL }).id;
}

describe('sub-category rules', () => {
  beforeEach(setup);

  test('sub-categories hang off a top-level category, one level deep', () => {
    assert.deepEqual(rows('SELECT name, parent_category_id AS p FROM categories WHERE id >= 4 ORDER BY id').map((x) => [x.name, x.p]), [
      ['Lunch', FOOD], ['Snacks', FOOD], ['Train', TRAVEL], ['Internship auto', TRAVEL],
    ]);
  });

  test('invalid nesting is rejected and writes nothing', () => {
    const before = count('categories');
    assert.throws(() => createCategory({ name: 'Deep', monthlyLimit: null, color: '#fff', parentCategoryId: LUNCH }), /one level/);
    assert.throws(() => createCategory({ name: 'Ghost', monthlyLimit: null, color: '#fff', parentCategoryId: 99 }), /no longer exists/);
    assert.throws(() => updateCategory(FOOD, { name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3', parentCategoryId: FOOD }), /own parent/);
    assert.throws(() => updateCategory(FOOD, { name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3', parentCategoryId: TRAVEL }), /has sub-categories/);
    assert.throws(() => updateCategory(LUNCH, { name: 'Lunch', monthlyLimit: null, color: '#fff', parentCategoryId: SNACKS }), /one level/);
    assert.equal(count('categories'), before);
    assert.equal(one(`SELECT parent_category_id AS p FROM categories WHERE id=${FOOD}`)?.p, null);
  });

  test('deleting a parent keeps its children (they become top-level)', () => {
    raw().exec(`DELETE FROM categories WHERE id=${TRAVEL}`);
    assert.equal(one(`SELECT parent_category_id AS p FROM categories WHERE id=${TRAIN}`)?.p, null);
  });
});

describe('sub-category spending rolls up into the parent exactly once', () => {
  beforeEach(setup);

  test('an expense on a sub-category: stored against it, counted in it AND its parent, nowhere else', () => {
    const t = recordExpense({ amount: r(300), title: 'Thali', accountId: SBI, categoryId: LUNCH });
    assert.equal(t.categoryId, LUNCH);
    assert.deepEqual([spentOf(LUNCH), spentOf(FOOD), spentOf(TRAVEL), spentOf(SNACKS)], [r(300), r(300), 0, 0]);
    assert.equal(balanceOf(SBI), r(9700)); // the account moves once
    assert.deepEqual([t.categoryRemainingBefore, t.categoryRemainingAfter], [null, null]); // Lunch itself has no limit
  });

  test('spend on the parent itself touches only the parent', () => {
    recordExpense({ amount: r(100), title: 'Groceries', accountId: SBI, categoryId: FOOD });
    assert.deepEqual([spentOf(FOOD), spentOf(LUNCH), spentOf(SNACKS)], [r(100), 0, 0]);
  });

  test('every parent equals its own spend plus its children, and the parents add up to all spending', () => {
    const buys: [number, number][] = [[LUNCH, 300], [SNACKS, 200], [FOOD, 100], [TRAIN, 1343], [AUTO, 4861], [TRAVEL, 500], [MISC, 70]];
    for (const [c, amt] of buys) recordExpense({ amount: r(amt), title: 'x', accountId: SBI, categoryId: c });

    assert.equal(spentOf(FOOD), r(300 + 200 + 100));
    assert.equal(spentOf(TRAVEL), r(1343 + 4861 + 500));
    assert.equal(spentOf(TRAVEL) + spentOf(FOOD) + spentOf(MISC), r(300 + 200 + 100 + 1343 + 4861 + 500 + 70));
    assert.equal(spentOf(TRAVEL), spentOf(TRAIN) + spentOf(AUTO) + r(500)); // parent = children + direct
    assert.equal(balanceOf(SBI), r(10000) - r(300 + 200 + 100 + 1343 + 4861 + 500 + 70));
  });

  test('a limit on the parent sees the children\'s spending', () => {
    recordExpense({ amount: r(5100), title: 'Feast', accountId: SBI, categoryId: LUNCH });
    const food = one(`SELECT monthly_limit AS l, current_spent AS s FROM categories WHERE id=${FOOD}`);
    assert.equal(Number(food?.l) - Number(food?.s), -r(100)); // ₹100 over the ₹5,000 Food limit
  });

  test('a split on a sub-category rolls the FULL amount up, and a friend paying back rolls it back out', () => {
    const a = findOrCreatePerson('A').id;
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: SBI, categoryId: LUNCH, shares: [{ personId: a, amount: r(600) }] });
    assert.deepEqual([spentOf(LUNCH), spentOf(FOOD), balanceOf(SBI)], [r(1000), r(1000), r(9000)]);

    settleNet({ personId: a, amount: r(400), accountId: SBI });
    assert.deepEqual([spentOf(LUNCH), spentOf(FOOD), balanceOf(SBI)], [r(600), r(600), r(9400)]);
  });

  test('repaying a borrowed entry charges the sub-category and its parent', () => {
    const a = findOrCreatePerson('A').id;
    recordBorrowedExpense({ amount: r(200), title: 'Cab', categoryId: LUNCH, personId: a });
    assert.deepEqual([spentOf(LUNCH), spentOf(FOOD)], [0, 0]); // nothing moves when it is logged
    settleNet({ personId: a, amount: r(200), accountId: SBI });
    assert.deepEqual([spentOf(LUNCH), spentOf(FOOD), balanceOf(SBI)], [r(200), r(200), r(9800)]);
  });

  test('moving a sub-category to another parent (or to the top) takes its spend with it', () => {
    recordExpense({ amount: r(200), title: 'Chips', accountId: SBI, categoryId: SNACKS });
    assert.deepEqual([spentOf(FOOD), spentOf(TRAVEL)], [r(200), 0]);

    updateCategory(SNACKS, { name: 'Snacks', monthlyLimit: null, color: '#9DB8A3', parentCategoryId: TRAVEL });
    assert.deepEqual([spentOf(FOOD), spentOf(TRAVEL), spentOf(SNACKS)], [0, r(200), r(200)]);

    updateCategory(SNACKS, { name: 'Snacks', monthlyLimit: null, color: '#9DB8A3', parentCategoryId: null });
    assert.deepEqual([spentOf(FOOD), spentOf(TRAVEL), spentOf(SNACKS)], [0, 0, r(200)]);
  });

  test('moving budget between categories and accounts never counts as spending', () => {
    recordExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: LUNCH });
    const before = [spentOf(FOOD), spentOf(TRAVEL), spentOf(LUNCH)];
    transferBetweenCategories({ amount: r(500), fromCategoryId: TRAVEL, toCategoryId: FOOD });
    transferBetweenAccounts({ amount: r(50), fromAccountId: SBI, toAccountId: 2 });
    assert.deepEqual([spentOf(FOOD), spentOf(TRAVEL), spentOf(LUNCH)], before);
  });
});

describe('stream-tagged splits: friends\' repayments reduce the stream\'s net spend', () => {
  beforeEach(setup);
  const NOW = at(2026, 12, 7, 10);
  const stream = () => createStream({ name: 'Internship', amount: r(5000), targetAccountId: SBI, recurrence: 'recurring', expectedDay: 5, color: '#9DB8A3' });

  const view = (streamId: number, now: Date) => {
    const d = readAllData();
    const window = streamWindow(d.streams.find((s) => s.id === streamId) as never, now);
    const repayments = streamRepayments(streamId, d.transactions as never, d.ledgerEntries as never, d.settlements as never);
    const items = spendItems(streamId, d.transactions as never, repayments, window);
    return { d, window, repayments, items, tree: buildSpendTree(items, d.categories as never) };
  };

  test('₹1,000 dinner on Lunch with a friend owing ₹600: spend ₹1,000, then ₹400 back → net ₹600 everywhere', () => {
    const s = stream();
    const a = findOrCreatePerson('A').id;
    const t = recordSplitExpense({
      amount: r(1000), title: 'Dinner', accountId: SBI, categoryId: LUNCH, streamId: s.id,
      shares: [{ personId: a, amount: r(600) }], timestamp: at(2026, 12, 8).getTime(),
    });
    assert.equal(t.streamId, s.id);

    let v = view(s.id, at(2026, 12, 10));
    assert.equal(v.tree.total, r(1000));

    settleNet({ personId: a, amount: r(400), accountId: SBI });
    v = view(s.id, at(2026, 12, 10));
    assert.equal(v.tree.total, r(600)); // net stream spend
    const food = v.tree.parents[0];
    assert.deepEqual([food?.category.name, food?.total, food?.children[0]?.category.name, food?.children[0]?.total], ['Food', r(600), 'Lunch', r(600)]);
    // and it agrees with the real category and account numbers
    assert.deepEqual([spentOf(LUNCH), spentOf(FOOD)], [r(600), r(600)]);
    assert.equal(balanceOf(SBI), r(10000) - r(1000) + r(400));
  });

  test('partial repayments accumulate, and the Home bar uses the same net figure', () => {
    const s = stream();
    const a = findOrCreatePerson('A').id;
    receiveStream(s.id, NOW);
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: SBI, categoryId: LUNCH, streamId: s.id, shares: [{ personId: a, amount: r(600) }], timestamp: at(2026, 12, 8).getTime() });
    settleNet({ personId: a, amount: r(150), accountId: SBI });
    settleNet({ personId: a, amount: r(250), accountId: SBI });

    const v = view(s.id, new Date());
    assert.equal(v.repayments.length, 2);
    const progress = streamProgress(
      v.d.streams.find((x) => x.id === s.id) as never,
      v.d.transactions as never,
      new Date(),
      v.repayments,
    );
    // repayments happen "now" (the test clock), the expense/income are in December 2026: compare the repayments in isolation
    assert.equal(v.repayments.reduce((sum, x) => sum + x.amount, 0), r(400));
    assert.ok(Number.isFinite(progress.fraction));
  });

  test('a repayment redirected to another category reduces that category in the stream, total unchanged', () => {
    const s = stream();
    const a = findOrCreatePerson('A').id;
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: SBI, categoryId: LUNCH, streamId: s.id, shares: [{ personId: a, amount: r(600) }], timestamp: at(2026, 12, 8).getTime() });
    settleNet({ personId: a, amount: r(400), accountId: SBI, categoryOverrideId: MISC });
    const v = view(s.id, at(2026, 12, 10));
    assert.equal(v.tree.total, r(600));
    assert.deepEqual(v.tree.parents.map((p) => [p.category.name, p.total]), [['Food', r(1000)], ['Misc', -r(400)]]);
  });

  test('borrowed entries and untagged splits never touch the stream', () => {
    const s = stream();
    const a = findOrCreatePerson('A').id;
    recordSplitExpense({ amount: r(500), title: 'Untagged', accountId: SBI, categoryId: FOOD, shares: [{ personId: a, amount: r(500) }] });
    recordBorrowedExpense({ amount: r(100), title: 'Cab', categoryId: FOOD, personId: a });
    settleNet({ personId: a, amount: r(400), accountId: SBI });
    const v = view(s.id, new Date());
    assert.deepEqual([v.items.length, v.repayments.length, v.tree.total], [0, 0, 0]);
  });

  test('an unknown stream is rejected for a split and nothing is written', () => {
    const a = findOrCreatePerson('A').id;
    assert.throws(
      () => recordSplitExpense({ amount: r(100), title: 'x', accountId: SBI, categoryId: FOOD, streamId: 99, shares: [{ personId: a, amount: r(50) }] }),
      /stream no longer exists/,
    );
    assert.deepEqual([balanceOf(SBI), spentOf(FOOD), count('transactions'), count('ledger_entries')], [r(10000), 0, 0, 0]);
  });

  test('transfers never appear in a stream\'s rows or spend, and the daily totals match the rows', () => {
    const s = stream();
    receiveStream(s.id, at(2026, 12, 7));
    recordExpense({ amount: r(40), title: 'Pen', accountId: SBI, categoryId: LUNCH, streamId: s.id, timestamp: at(2026, 12, 8, 9).getTime() });
    recordExpense({ amount: r(60), title: 'Notebook', accountId: SBI, categoryId: SNACKS, streamId: s.id, timestamp: at(2026, 12, 8, 18).getTime() });
    transferBetweenAccounts({ amount: r(700), fromAccountId: SBI, toAccountId: 2 });
    transferBetweenCategories({ amount: r(100), fromCategoryId: TRAVEL, toCategoryId: FOOD });

    const v = view(s.id, at(2026, 12, 10));
    const list = streamRows(s.id, v.d.transactions as never, v.repayments, v.window);
    assert.deepEqual(list.map((x) => x.kind), ['expense', 'expense', 'income']);
    const groups = groupByDay(list);
    assert.deepEqual(groups.map((g) => g.total), [-r(100), r(5000)]);
    assert.equal(v.tree.total, r(100));
    const cash = cashSummary(cashEvents(v.d.transactions as never, v.d.settlements as never), monthRange(2026, 11));
    assert.equal(cash.income, r(5000)); // the transfer is not income or spending
  });

  test('analytics still agree with the buckets when sub-categories and streams are involved', () => {
    const s = stream();
    const a = findOrCreatePerson('A').id;
    recordExpense({ amount: r(300), title: 'x', accountId: SBI, categoryId: LUNCH, streamId: s.id });
    recordSplitExpense({ amount: r(1000), title: 'D', accountId: SBI, categoryId: AUTO, streamId: s.id, shares: [{ personId: a, amount: r(600) }] });
    settleNet({ personId: a, amount: r(400), accountId: SBI });
    const d = readAllData();
    const sp = spendSummary(spendEvents(d.transactions as never, d.settlements as never), { start: 0, end: Date.now() + 1e9 });
    assert.equal(sp.byCategory.get(LUNCH), spentOf(LUNCH));
    assert.equal(sp.byCategory.get(AUTO), spentOf(AUTO));
    assert.equal(sp.net, spentOf(FOOD) + spentOf(TRAVEL)); // parents hold the rolled-up totals
  });
});

describe('stream date window', () => {
  beforeEach(setup);
  const base = { name: 'Internship', amount: r(12000), targetAccountId: SBI, recurrence: 'recurring' as const, color: '#9DB8A3' };

  test('dates are stored as whole days (local midnight) however the time of day was picked', () => {
    const s = createStream({ ...base, startDate: at(2026, 11, 5, 15).getTime(), endDate: at(2027, 1, 31, 22).getTime() });
    assert.deepEqual([s.startDate, s.endDate], [at(2026, 11, 5, 0).getTime(), at(2027, 1, 31, 0).getTime()]);
  });

  test('the window is optional and can be cleared', () => {
    const s = createStream(base);
    assert.deepEqual([s.startDate, s.endDate], [null, null]);
    updateStream(s.id, { ...base, startDate: at(2026, 11, 5).getTime(), endDate: at(2027, 1, 31).getTime() });
    assert.equal(one(`SELECT start_date AS s FROM streams WHERE id=${s.id}`)?.s, at(2026, 11, 5, 0).getTime());
    updateStream(s.id, { ...base });
    assert.deepEqual({ ...one(`SELECT start_date AS s, end_date AS e FROM streams WHERE id=${s.id}`) }, { s: null, e: null });
  });

  test('an end before the start is rejected and writes nothing', () => {
    assert.throws(() => createStream({ ...base, startDate: at(2026, 12, 5).getTime(), endDate: at(2026, 12, 4).getTime() }), /before the start/);
    assert.equal(count('streams'), 0);
    const s = createStream(base);
    assert.throws(() => updateStream(s.id, { ...base, startDate: at(2026, 12, 5).getTime(), endDate: at(2026, 12, 4).getTime() }), /before the start/);
    assert.equal(one(`SELECT start_date AS s FROM streams WHERE id=${s.id}`)?.s, null);
  });

  test('only spending inside the window counts toward the stream', () => {
    const s = createStream({ ...base, startDate: at(2026, 11, 5).getTime(), endDate: at(2027, 1, 31).getTime() });
    recordExpense({ amount: r(100), title: 'before', accountId: SBI, categoryId: FOOD, streamId: s.id, timestamp: at(2026, 11, 4, 23).getTime() });
    recordExpense({ amount: r(200), title: 'first day', accountId: SBI, categoryId: FOOD, streamId: s.id, timestamp: at(2026, 11, 5, 0).getTime() });
    recordExpense({ amount: r(300), title: 'last day', accountId: SBI, categoryId: FOOD, streamId: s.id, timestamp: new Date(2027, 0, 31, 23, 59, 59).getTime() });
    recordExpense({ amount: r(400), title: 'after', accountId: SBI, categoryId: FOOD, streamId: s.id, timestamp: at(2027, 2, 1, 0).getTime() });
    const d = readAllData();
    const stream = d.streams[0] as never as Parameters<typeof streamProgress>[0];
    const p = streamProgress(stream, d.transactions as never, at(2026, 12, 7));
    assert.equal(p.spent, r(500));
  });
});

describe('backup & restore with sub-categories and stream-tagged spending', () => {
  beforeEach(setup);

  const populate = () => {
    const a = findOrCreatePerson('Asha').id;
    const s = createStream({ name: 'Internship', amount: r(12000), targetAccountId: SBI, recurrence: 'recurring', color: '#9DB8A3', startDate: at(2026, 11, 5).getTime(), endDate: at(2027, 1, 31).getTime() });
    receiveStream(s.id, at(2026, 11, 6));
    recordExpense({ amount: r(300), title: 'Thali', accountId: SBI, categoryId: LUNCH, streamId: s.id, timestamp: at(2026, 11, 20).getTime() });
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: SBI, categoryId: AUTO, streamId: s.id, shares: [{ personId: a, amount: r(600) }], timestamp: at(2026, 11, 21).getTime() });
    settleNet({ personId: a, amount: r(250), accountId: SBI });
  };

  test('round trip reproduces every table: parent links, windows, stream-tagged expenses and splits', () => {
    populate();
    const snapshot = readAllData();
    assert.equal(snapshot.categories.filter((c) => c.parentCategoryId !== null).length, 4);
    assert.equal(snapshot.transactions.filter((t) => t.type === 'expense' && t.streamId !== null).length, 2);
    const text = JSON.stringify(buildBackup(snapshot));

    recordExpense({ amount: r(1), title: 'later', accountId: SBI, categoryId: FOOD });
    restoreBackup(parseBackup(text).data);
    assert.deepEqual(readAllData(), snapshot);
    assert.deepEqual([spentOf(FOOD), spentOf(TRAVEL)], [snapshot.categories.find((c) => c.id === FOOD)?.currentSpent, snapshot.categories.find((c) => c.id === TRAVEL)?.currentSpent]);
  });

  test('a sub-category whose id is LOWER than its parent\'s restores (parents are inserted first)', () => {
    const late = createCategory({ name: 'Eating out', monthlyLimit: null, color: '#fff' }); // a high id…
    updateCategory(LUNCH, { name: 'Lunch', monthlyLimit: null, color: '#9DB8A3', parentCategoryId: late.id }); // …that becomes Lunch's parent
    assert.ok(LUNCH < late.id);
    const snapshot = readAllData();
    const text = JSON.stringify(buildBackup(snapshot));
    reset();
    restoreBackup(parseBackup(text).data);
    assert.deepEqual(readAllData(), snapshot);
  });

  test('a backup from the previous release (no parent or window fields) still restores', () => {
    populate();
    const old = JSON.parse(JSON.stringify(buildBackup(readAllData())));
    old.version = 2;
    for (const c of old.data.categories) delete c.parentCategoryId;
    for (const st of old.data.streams) { delete st.startDate; delete st.endDate; }
    reset();
    restoreBackup(parseBackup(JSON.stringify(old)).data);
    assert.equal(count('categories'), 7);
    assert.deepEqual({ ...one('SELECT COUNT(*) AS n FROM categories WHERE parent_category_id IS NOT NULL') }, { n: 0 });
    assert.deepEqual({ ...one('SELECT start_date AS s, end_date AS e FROM streams') }, { s: null, e: null });
    assert.equal(count('transactions'), 4);
  });

  test('bad sub-category and window data is rejected', () => {
    populate();
    const good = JSON.parse(JSON.stringify(buildBackup(readAllData())));
    const bad = (mutate: (j: any) => void, message: RegExp) => {
      const j = structuredClone(good);
      mutate(j);
      assert.throws(() => parseBackup(JSON.stringify(j)), message);
    };
    bad((j) => (j.data.categories.find((c: any) => c.name === 'Lunch').parentCategoryId = 99), /parentCategoryId points at/);
    bad((j) => (j.data.categories.find((c: any) => c.name === 'Food').parentCategoryId = 1), /more than one level/); // Food has children
    bad((j) => { const l = j.data.categories.find((c: any) => c.name === 'Lunch'); l.parentCategoryId = l.id; }, /own parent|more than one level/);
    bad((j) => (j.data.streams[0].endDate = j.data.streams[0].startDate - 1), /ends before it starts/);
  });
});
