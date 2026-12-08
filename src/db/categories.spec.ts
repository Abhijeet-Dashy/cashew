/**
 * Default-category seeding and category deletion, against the REAL services and the migrated SQLite
 * schema (foreign keys ON), run with Vitest.
 */
import { readdirSync, readFileSync } from 'node:fs';

import { beforeEach, describe, expect, test } from 'vitest';

import { DEFAULT_CATEGORIES } from '@/constants/default-categories';
import { spendEvents, spendSummary, type SettlementLike, type TxLike } from '@/lib/analytics';
import { FinanceError } from '@/lib/accounting';

import {
  createCategory,
  createInitialSetup,
  deleteCategory,
  ensureDefaultCategories,
  findOrCreatePerson,
  readAllData,
  recordBorrowedExpense,
  recordExpense,
  recordSplitExpense,
  settleLedger,
  transferBetweenCategories,
} from './services';

type Raw = { prepare(sql: string): { all(): Record<string, unknown>[] }; exec(sql: string): void };
const raw = () => (globalThis as unknown as { __testDb: Raw }).__testDb;
const r = (n: number) => n * 100;
const rows = (sql: string) => raw().prepare(sql).all().map((x) => ({ ...x }));
const one = (sql: string) => rows(sql)[0];
const count = (table: string) => Number(one(`SELECT COUNT(*) AS n FROM ${table}`)?.n);
const balanceOf = (id: number) => Number(one(`SELECT balance FROM accounts WHERE id=${id}`)?.balance);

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
const names = () => rows('SELECT name FROM categories ORDER BY id').map((x) => x.name);

describe('default category seeding is idempotent and data-preserving', () => {
  beforeEach(reset);

  test('an empty database gets exactly the 11 defaults, with the specified icon, colour and no limit', () => {
    expect(DEFAULT_CATEGORIES).toHaveLength(11);
    const added = ensureDefaultCategories();
    expect(added).toHaveLength(11);
    expect(count('categories')).toBe(11);
    expect(names()).toEqual([
      'Food', 'Shopping', 'Travel', 'Bills & Subs', 'Health', 'Balance Correction',
      'Grooming', 'Entertainment', 'Laundry', 'Work', 'Misc',
    ]);
    expect(rows('SELECT name, icon, color, monthly_limit AS l, current_spent AS s, parent_category_id AS p FROM categories ORDER BY id')).toEqual(
      DEFAULT_CATEGORIES.map((d) => ({ name: d.name, icon: d.icon, color: d.color, l: null, s: 0, p: null })),
    );
    // spot-check the spec table literally, so a typo in the constants can't hide
    expect(one("SELECT icon, color FROM categories WHERE name='Bills & Subs'")).toEqual({ icon: 'receipt-text-outline', color: '#8B7BFF' });
    expect(one("SELECT icon, color FROM categories WHERE name='Laundry'")).toEqual({ icon: 'washing-machine', color: '#38BDF8' });
  });

  test('running it twice creates 11 categories, not 22', () => {
    ensureDefaultCategories();
    const second = ensureDefaultCategories();
    expect(second).toEqual([]);
    expect(count('categories')).toBe(11);
    expect(new Set(names().map((n) => String(n).toLowerCase())).size).toBe(11);
  });

  test('existing Food and Misc keep their id, limit, spend, icon and colour; only the other 8 are inserted', () => {
    createInitialSetup({
      accounts: [{ name: 'SBI', type: 'bank', balance: r(10000) }],
      categories: [
        { name: 'Travel', monthlyLimit: r(2000), color: '#111111', icon: 'bus' },
        { name: 'food', monthlyLimit: r(5000), color: '#222222', icon: 'utensils' }, // lower-case on purpose
        { name: ' MISC ', monthlyLimit: r(3000), color: '#333333', icon: 'shapes' }, // padded + upper-case
      ],
    });
    recordExpense({ amount: r(1200), title: 'Lunch', accountId: SBI, categoryId: 2 });
    recordExpense({ amount: r(70), title: 'Pen', accountId: SBI, categoryId: 3 });
    const before = rows('SELECT * FROM categories ORDER BY id');

    const added = ensureDefaultCategories();

    expect(added).toHaveLength(8); // 11 defaults − Travel − Food − Misc
    expect(count('categories')).toBe(11);
    // the three existing rows are byte-for-byte unchanged
    expect(rows('SELECT * FROM categories WHERE id <= 3 ORDER BY id')).toEqual(before);
    expect(one('SELECT id, monthly_limit AS l, current_spent AS s FROM categories WHERE id=2')).toEqual({ id: 2, l: r(5000), s: r(1200) });
    expect(one('SELECT id, monthly_limit AS l, current_spent AS s FROM categories WHERE id=3')).toEqual({ id: 3, l: r(3000), s: r(70) });
    // new ones start with no limit and no spend
    expect(rows('SELECT monthly_limit AS l, current_spent AS s FROM categories WHERE id > 3').every((x) => x.l === null && x.s === 0)).toBe(true);
    // history still points at the same rows
    expect(rows('SELECT category_id AS c FROM transactions ORDER BY id').map((x) => x.c)).toEqual([2, 3]);
    expect(ensureDefaultCategories()).toEqual([]);
    expect(count('categories')).toBe(11);
  });

  test('custom categories survive, and a sub-category with a default\'s name does not block the top-level one', () => {
    createInitialSetup({
      accounts: [{ name: 'SBI', type: 'bank', balance: 0 }],
      categories: [{ name: 'Misc', monthlyLimit: null, color: '#333333' }, { name: 'Pets', monthlyLimit: r(500), color: '#444444' }],
    });
    createCategory({ name: 'Laundry', monthlyLimit: null, color: '#555555', parentCategoryId: 1 });
    ensureDefaultCategories();
    expect(count('categories')).toBe(2 + 1 + 10); // Misc, Pets, child Laundry + the other 10 defaults (incl. top-level Laundry)
    expect(one("SELECT COUNT(*) AS n FROM categories WHERE name='Pets' AND monthly_limit=50000")?.n).toBe(1);
    expect(one("SELECT COUNT(*) AS n FROM categories WHERE name='Laundry' AND parent_category_id IS NULL")?.n).toBe(1);
  });
});

describe('deleting a category keeps history and totals intact', () => {
  let FOOD = 0;
  let TRAVEL = 0;
  let LUNCH = 0;
  let A = 0;
  let B = 0;
  const everything = { start: 0, end: Number.MAX_SAFE_INTEGER };

  const summary = () => {
    const d = readAllData();
    const events = spendEvents(d.transactions as TxLike[], d.settlements as SettlementLike[]);
    return spendSummary(events, everything);
  };
  const txTotals = () => rows('SELECT type, COUNT(*) AS n, SUM(amount) AS total FROM transactions GROUP BY type ORDER BY type');
  const fkViolations = () => rows('PRAGMA foreign_key_check');

  beforeEach(() => {
    reset();
    createInitialSetup({
      accounts: [{ name: 'SBI', type: 'bank', balance: r(10000) }],
      categories: [
        { name: 'Travel', monthlyLimit: r(3000), color: '#B3A7D6' },
        { name: 'Food', monthlyLimit: r(5000), color: '#9DB8A3' },
        { name: 'Misc', monthlyLimit: null, color: '#D6C2A0' },
      ],
    });
    TRAVEL = 1;
    FOOD = 2;
    LUNCH = createCategory({ name: 'Lunch', monthlyLimit: null, color: '#9DB8A3', parentCategoryId: FOOD }).id;
    A = findOrCreatePerson('A').id;
    B = findOrCreatePerson('B').id;

    recordExpense({ amount: r(300), title: 'Thali', accountId: SBI, categoryId: LUNCH }); // −300, Lunch (+ Food)
    recordExpense({ amount: r(500), title: 'Groceries', accountId: SBI, categoryId: FOOD }); // −500
    recordSplitExpense({ amount: r(1000), title: 'Dinner', accountId: SBI, categoryId: FOOD, shares: [{ personId: A, amount: r(600) }] }); // −1000, A owes 600
    settleLedger({ personId: A, direction: 'lent', amount: r(250), accountId: SBI }); // +250 credit to Food
    recordBorrowedExpense({ amount: r(400), title: 'Cab', categoryId: FOOD, personId: B }); // nothing moves yet
    settleLedger({ personId: B, direction: 'borrowed', amount: r(150), accountId: SBI }); // −150, charges Food
    transferBetweenCategories({ fromCategoryId: FOOD, toCategoryId: TRAVEL, amount: r(200) }); // moves allocation only
  });

  test('setup sanity: the numbers the rest of the suite relies on', () => {
    expect(balanceOf(SBI)).toBe(r(10000 - 300 - 500 - 1000 + 250 - 150));
    const s = summary();
    expect(s.spent).toBe(r(300 + 500 + 1000 + 150));
    expect(s.creditedBack).toBe(r(250));
    expect(s.net).toBe(r(1700));
    expect(s.byCategory.get(LUNCH)).toBe(r(300));
    expect(s.byCategory.get(FOOD)).toBe(r(500 + 1000 - 250 + 150));
    expect(s.uncategorized).toBe(0);
  });

  test('deleting a category with history does not throw a foreign-key error and leaves no dangling reference', () => {
    expect(() => deleteCategory(FOOD)).not.toThrow();
    expect(fkViolations()).toEqual([]);
    expect(one(`SELECT COUNT(*) AS n FROM categories WHERE id=${FOOD}`)?.n).toBe(0);
    expect(rows(`SELECT id FROM transactions WHERE category_id=${FOOD} OR to_category_id=${FOOD}`)).toEqual([]);
    expect(rows(`SELECT id FROM settlements WHERE category_id=${FOOD}`)).toEqual([]);
    expect(rows(`SELECT id FROM ledger_entries WHERE origin_category_id=${FOOD}`)).toEqual([]);
  });

  test('every transaction, settlement and ledger row survives; only the category link is cleared', () => {
    const before = { tx: txTotals(), txN: count('transactions'), st: count('settlements'), le: count('ledger_entries') };
    const balances = rows('SELECT id, balance, current_month_spent FROM accounts ORDER BY id');
    const ledger = rows('SELECT id, remaining_amount, original_amount, status FROM ledger_entries ORDER BY id');

    deleteCategory(FOOD);

    expect(txTotals()).toEqual(before.tx); // same counts and same summed amounts per type
    expect([count('transactions'), count('settlements'), count('ledger_entries')]).toEqual([before.txN, before.st, before.le]);
    expect(rows('SELECT id, balance, current_month_spent FROM accounts ORDER BY id')).toEqual(balances);
    expect(rows('SELECT id, remaining_amount, original_amount, status FROM ledger_entries ORDER BY id')).toEqual(ledger);
    // the Food expenses are now uncategorised; the Lunch one still points at Lunch
    expect(rows("SELECT title, category_id AS c FROM transactions WHERE type='expense' ORDER BY id")).toEqual([
      { title: 'Thali', c: LUNCH }, { title: 'Groceries', c: null }, { title: 'Dinner', c: null },
      { title: 'Cab', c: null },
    ]);
    expect(one("SELECT category_id AS c, to_category_id AS t FROM transactions WHERE type='transfer'")).toEqual({ c: null, t: TRAVEL });
  });

  test('spending totals are unchanged: spent, paid-back and net all match, and the Food share becomes "uncategorised"', () => {
    const before = summary();
    deleteCategory(FOOD);
    const after = summary();

    expect(after.spent).toBe(before.spent);
    expect(after.creditedBack).toBe(before.creditedBack);
    expect(after.net).toBe(before.net);
    expect(after.net).toBe(r(1700));
    expect(after.byCategory.get(FOOD)).toBeUndefined();
    expect(after.byCategory.get(LUNCH)).toBe(r(300));
    expect(after.uncategorized).toBe(before.byCategory.get(FOOD));
    expect(after.uncategorized).toBe(r(1400));
    // every paise is accounted for: per-category rows + uncategorised = net
    expect([...after.byCategory.values()].reduce((a, b) => a + b, 0) + after.uncategorized).toBe(after.net);
  });

  test('a sub-category becomes top-level when its parent is deleted, and keeps its own history', () => {
    deleteCategory(FOOD);
    expect(one(`SELECT parent_category_id AS p FROM categories WHERE id=${LUNCH}`)?.p).toBeNull();
    expect(one(`SELECT current_spent AS s FROM categories WHERE id=${LUNCH}`)?.s).toBe(r(300));
    expect(count('categories')).toBe(3); // Travel, Misc, Lunch
  });

  test('deleting a sub-category leaves its parent and the parent\'s running total alone', () => {
    const parentSpent = one(`SELECT current_spent AS s FROM categories WHERE id=${FOOD}`)?.s;
    deleteCategory(LUNCH);
    expect(one(`SELECT current_spent AS s FROM categories WHERE id=${FOOD}`)?.s).toBe(parentSpent);
    expect(one("SELECT category_id AS c FROM transactions WHERE title='Thali'")?.c).toBeNull();
    expect(fkViolations()).toEqual([]);
    expect(summary().net).toBe(r(1700));
  });

  test('the app keeps working afterwards: a friend repaying a deleted-category split still balances to the paisa', () => {
    deleteCategory(FOOD);
    const balance = balanceOf(SBI);
    expect(() => settleLedger({ personId: A, direction: 'lent', amount: r(350), accountId: SBI })).not.toThrow(); // A's remaining 600 − 250
    expect(balanceOf(SBI)).toBe(balance + r(350));
    expect(one(`SELECT remaining_amount AS r FROM ledger_entries WHERE person_id=${A}`)?.r).toBe(0);
    const s = summary();
    expect(s.creditedBack).toBe(r(250 + 350));
    expect(s.net).toBe(r(1700 - 350)); // the repayment still credits back, even with no category
    expect(fkViolations()).toEqual([]);
    // and new spending in the remaining categories is unaffected
    recordExpense({ amount: r(100), title: 'Ticket', accountId: SBI, categoryId: TRAVEL });
    expect(summary().net).toBe(r(1700 - 350 + 100));
  });

  test('deleting twice, or a category that never existed, is a clear error and writes nothing', () => {
    deleteCategory(FOOD);
    const before = count('categories');
    expect(() => deleteCategory(FOOD)).toThrow(FinanceError);
    expect(() => deleteCategory(999)).toThrow(/no longer exists/);
    expect(count('categories')).toBe(before);
  });

  test('deleting a category with no history just removes it', () => {
    const empty = createCategory({ name: 'Empty', monthlyLimit: null, color: '#111111' }).id;
    const tx = count('transactions');
    deleteCategory(empty);
    expect(count('transactions')).toBe(tx);
    expect(one(`SELECT COUNT(*) AS n FROM categories WHERE id=${empty}`)?.n).toBe(0);
  });
});
