/**
 * card_color / card_finish: the 0005 migration, persistence on streams and accounts, and the
 * JSON backup round trip — against the REAL services and migrated SQLite (foreign keys ON).
 */
import { readdirSync, readFileSync } from 'node:fs';

import { beforeEach, describe, expect, test } from 'vitest';

import { DEFAULT_CATEGORIES } from '@/constants/default-categories';
import { FinanceError } from '@/lib/accounting';
import { BACKUP_VERSION, buildBackup, parseBackup } from '@/lib/backup';

import {
  createAccount,
  createInitialSetup,
  createStream,
  readAllData,
  receiveStream,
  recordExpense,
  resetAllData,
  restoreBackup,
  setCardStyle,
  updateAccount,
  updateStream,
} from './services';
import { count, one, r, raw, resetDb, rows } from './test-db';

const migrationsDir = new URL('../../drizzle/', import.meta.url);

/** Drops everything and applies only the migration files that pass `include`. */
function migrate(include: (file: string) => boolean, fresh = true) {
  const db = raw();
  if (fresh) {
    db.exec('PRAGMA foreign_keys = OFF');
    for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
      db.exec(`DROP TABLE IF EXISTS \`${t.name}\``);
    }
    db.exec('PRAGMA foreign_keys = ON');
  }
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql') && include(f)).sort()) {
    for (const stmt of readFileSync(new URL(file, migrationsDir), 'utf8').split('--> statement-breakpoint')) db.exec(stmt);
  }
}

const stream = () => ({ name: 'Stipend', amount: r(5000), targetAccountId: 1, recurrence: 'recurring' as const, color: '#9DB8A3' });
const style = (table: 'accounts' | 'streams', id = 1) => one(`SELECT card_color, card_finish FROM ${table} WHERE id=${id}`);

function seed() {
  createInitialSetup({
    accounts: [{ name: 'SBI', type: 'bank', balance: r(10000) }, { name: 'Cash', type: 'cash', balance: r(500) }],
    categories: [{ name: 'Food', monthlyLimit: r(5000), color: '#FF8C42' }],
  });
  createStream(stream());
}

describe('0005 migration upgrades a populated database without losing anything', () => {
  beforeEach(() => {
    migrate((f) => f < '0005');
    raw().exec(`
      INSERT INTO accounts (name, type, balance) VALUES ('SBI','bank',700000);
      INSERT INTO streams (name, amount, target_account_id, recurrence, color) VALUES ('Stipend', 500000, 1, 'recurring', '#9DB8A3');
      INSERT INTO categories (name, color, current_spent) VALUES
        ('Food', '#E89B72', 120000), (' shopping ', '#E07A9A', 0), ('Travel', '#B3A7D6', 0), ('Misc', '#123456', 0), ('Pets', '#E89B72', 0);
      INSERT INTO categories (name, color, parent_category_id) VALUES ('Health', '#6BC497', 1);
      INSERT INTO transactions (type, amount, title, account_id, category_id, stream_id) VALUES ('expense', 120000, 'Books', 1, 1, 1);
    `);
    migrate((f) => f.startsWith('0005'), false);
  });

  test('streams and accounts gain the two columns with safe defaults; amounts are untouched', () => {
    expect(style('accounts')).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
    expect(style('streams')).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
    expect(one('SELECT balance FROM accounts')).toEqual({ balance: 700000 });
    expect(one('SELECT amount, color FROM streams')).toEqual({ amount: 500000, color: '#9DB8A3' });
    expect(one('SELECT amount, category_id, stream_id FROM transactions')).toEqual({ amount: 120000, category_id: 1, stream_id: 1 });
    expect(one("SELECT current_spent FROM categories WHERE name='Food'")).toEqual({ current_spent: 120000 });
  });

  test('only default categories still on a colour the app assigned are brightened', () => {
    expect(rows('SELECT name, color FROM categories ORDER BY id')).toEqual([
      { name: 'Food', color: '#FF8C42' }, // old default → new
      { name: ' shopping ', color: '#F45B93' }, // matched ignoring case and padding
      { name: 'Travel', color: '#4F9DFF' }, // the colour first-run setup used to assign
      { name: 'Misc', color: '#123456' }, // the user's own choice: left alone
      { name: 'Pets', color: '#E89B72' }, // not a default category: left alone
      { name: 'Health', color: '#6BC497' }, // a sub-category: left alone
    ]);
  });
});

describe('the new default category colours', () => {
  test('are the eleven specified vibrant accents', () => {
    expect(Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.name, c.color]))).toEqual({
      Food: '#FF8C42',
      Shopping: '#F45B93',
      Travel: '#4F9DFF',
      'Bills & Subs': '#8B7BFF',
      Health: '#2ED48F',
      Entertainment: '#F5B73B',
      Laundry: '#38BDF8',
      Work: '#2DD4BF',
      Grooming: '#C084FC',
      'Balance Correction': '#78909C',
      Misc: '#F4A261',
    });
  });
});

describe('card style persistence', () => {
  beforeEach(() => {
    resetDb();
    seed();
  });

  test('new rows start with no chosen colour and the default finish', () => {
    expect(style('accounts')).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
    expect(style('streams')).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
    createAccount({ name: 'Savings', type: 'savings', balance: 0 });
    expect(style('accounts', 3)).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
  });

  test('persists on a stream and on an account independently, upper-cased', () => {
    setCardStyle('stream', 1, { color: '#c4b5fd', finish: 'frosted_glass' });
    setCardStyle('account', 2, { color: '#1C1C22', finish: 'obsidian_metallic' });
    expect(style('streams')).toEqual({ card_color: '#C4B5FD', card_finish: 'frosted_glass' });
    expect(style('accounts', 2)).toEqual({ card_color: '#1C1C22', card_finish: 'obsidian_metallic' });
    expect(style('accounts', 1)).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
  });

  test('changing a card never touches money', () => {
    receiveStream(1);
    const before = rows('SELECT balance, current_month_spent FROM accounts');
    setCardStyle('account', 1, { color: '#D4F34A', finish: 'satin_gradient' });
    setCardStyle('stream', 1, { color: '#D4F34A', finish: 'satin_gradient' });
    expect(rows('SELECT balance, current_month_spent FROM accounts')).toEqual(before);
    expect(count('transactions')).toBe(1);
  });

  test('rejects a bad colour, a bad finish and a missing card, writing nothing', () => {
    expect(() => setCardStyle('stream', 1, { color: 'lime', finish: 'vibrant_matte' })).toThrow(FinanceError);
    expect(() => setCardStyle('stream', 1, { color: '#D4F34A', finish: 'glitter' as never })).toThrow(FinanceError);
    expect(() => setCardStyle('account', 99, { color: '#D4F34A', finish: 'vibrant_matte' })).toThrow(/no longer exists/);
    expect(style('streams')).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
  });

  test('editing the account or stream afterwards keeps the card style', () => {
    setCardStyle('stream', 1, { color: '#C4B5FD', finish: 'frosted_glass' });
    setCardStyle('account', 1, { color: '#FF8A7A', finish: 'satin_gradient' });
    updateStream(1, { ...stream(), name: 'Salary' });
    updateAccount(1, { name: 'HDFC', type: 'bank' });
    expect(style('streams')).toEqual({ card_color: '#C4B5FD', card_finish: 'frosted_glass' });
    expect(style('accounts')).toEqual({ card_color: '#FF8A7A', card_finish: 'satin_gradient' });
  });

  test('a colour chosen in the stream editor is saved as the card colour', () => {
    const s = createStream({ ...stream(), cardColor: '#5EEAD4' });
    expect(style('streams', s.id)).toEqual({ card_color: '#5EEAD4', card_finish: 'vibrant_matte' });
    updateStream(s.id, { ...stream(), cardColor: '#7DD3FC' });
    expect(style('streams', s.id)?.card_color).toBe('#7DD3FC');
  });
});

describe('card style in JSON backup & restore', () => {
  beforeEach(() => {
    resetDb();
    seed();
    recordExpense({ amount: r(120), title: 'Tea', accountId: 1, categoryId: 1 });
    setCardStyle('stream', 1, { color: '#C4B5FD', finish: 'frosted_glass' });
    setCardStyle('account', 2, { color: '#1C1C22', finish: 'obsidian_metallic' });
  });

  const file = () => JSON.parse(JSON.stringify(buildBackup(readAllData())));

  test('round trip: back up, wipe, restore → identical card styles and data', () => {
    expect(BACKUP_VERSION).toBe(6);
    const before = readAllData();
    const parsed = parseBackup(JSON.stringify(file()));
    resetAllData();
    restoreBackup(parsed.data);
    expect(readAllData()).toEqual(before);
    expect(style('streams')).toEqual({ card_color: '#C4B5FD', card_finish: 'frosted_glass' });
    expect(style('accounts', 2)).toEqual({ card_color: '#1C1C22', card_finish: 'obsidian_metallic' });
  });

  test('a version-4 backup (no card fields) restores with the defaults, money intact', () => {
    const old = file();
    old.version = 4;
    for (const row of [...old.data.accounts, ...old.data.streams]) {
      delete row.cardColor;
      delete row.cardFinish;
    }
    restoreBackup(parseBackup(JSON.stringify(old)).data);
    expect(style('streams')).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
    expect(style('accounts', 2)).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
    expect(one('SELECT balance FROM accounts WHERE id=1')).toEqual({ balance: r(9880) });
    expect(count('transactions')).toBe(1);
  });

  test('hand-edited junk in the card fields falls back instead of rejecting the file', () => {
    const bad = file();
    Object.assign(bad.data.streams[0], { cardColor: 'javascript:1', cardFinish: 'glitter' });
    Object.assign(bad.data.accounts[1], { cardColor: 42, cardFinish: null });
    restoreBackup(parseBackup(JSON.stringify(bad)).data);
    expect(style('streams')).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
    expect(style('accounts', 2)).toEqual({ card_color: null, card_finish: 'vibrant_matte' });
  });
});
