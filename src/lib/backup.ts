/**
 * Full-database JSON backup: build, and strictly validate before a restore touches anything.
 * Restoring REPLACES all data, so a malformed or inconsistent file must be rejected whole.
 */
import { FinanceError } from './accounting';
import { resolveCardFinish } from './card-style';
import { isHex } from './color';
import { sanitizeSettings } from './settings';

export const BACKUP_APP = 'budget-tracker';
export const BACKUP_VERSION = 6;

type Row = Record<string, unknown>;

export type BackupData = {
  accounts: Row[];
  categories: Row[];
  people: Row[];
  streams: Row[];
  transactions: Row[];
  ledgerEntries: Row[];
  settlements: Row[];
  /** App preferences (version 4+). Null/absent in older backups, which restore to the defaults. */
  appSettings?: Row | null;
};

export type BackupFile = { app: typeof BACKUP_APP; version: number; exportedAt: string; data: BackupData };

export function buildBackup(data: BackupData, now: Date = new Date()): BackupFile {
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

type Field =
  | { k: 'int'; nullable?: boolean; min?: number }
  | { k: 'text'; nullable?: boolean }
  | { k: 'bool' }
  | { k: 'enum'; values: readonly string[] }
  /** Looks only: missing or invalid values are replaced, never a reason to reject the file. */
  | { k: 'cosmetic'; clean: (v: unknown) => unknown };

const int = (o: { nullable?: boolean; min?: number } = {}): Field => ({ k: 'int', ...o });
const text = (nullable = false): Field => ({ k: 'text', nullable });

/** Version 5+. Older backups have neither, and get the automatic colour and default finish. */
const CARD_FIELDS: Record<string, Field> = {
  cardColor: { k: 'cosmetic', clean: (v) => (isHex(v) ? v.toUpperCase() : null) },
  cardFinish: { k: 'cosmetic', clean: resolveCardFinish },
};

const SCHEMA: Record<Exclude<keyof BackupData, 'appSettings'>, Record<string, Field>> = {
  accounts: {
    id: int({ min: 1 }), name: text(), type: { k: 'enum', values: ['bank', 'cash', 'savings'] },
    balance: int(), icon: text(), createdAt: int(),
    monthlySpendingLimit: int({ nullable: true, min: 1 }), currentMonthSpent: int(), cycleStartedAt: int({ nullable: true }),
    ...CARD_FIELDS,
  },
  categories: {
    id: int({ min: 1 }), name: text(), monthlyLimit: int({ nullable: true, min: 1 }), currentSpent: int(),
    resetDay: int({ min: 1 }), cycleStartedAt: int({ nullable: true }), color: text(), icon: text(),
    parentCategoryId: int({ nullable: true }),
  },
  people: { id: int({ min: 1 }), name: text(), note: text(true) },
  streams: {
    id: int({ min: 1 }), name: text(), amount: int({ min: 1 }), targetAccountId: int(),
    recurrence: { k: 'enum', values: ['recurring', 'one_time'] }, expectedDay: int({ nullable: true, min: 1 }),
    lastReceivedAt: int({ nullable: true }), startDate: int({ nullable: true }), endDate: int({ nullable: true }), isCompleted: { k: 'bool' }, color: text(), icon: text(), createdAt: int(),
    ...CARD_FIELDS,
  },
  transactions: {
    id: int({ min: 1 }), type: { k: 'enum', values: ['expense', 'income', 'transfer', 'settlement'] },
    amount: int({ min: 1 }), userShareAmount: int({ nullable: true, min: 0 }), title: text(),
    accountId: int({ nullable: true }), toAccountId: int({ nullable: true }), categoryId: int({ nullable: true }),
    toCategoryId: int({ nullable: true }), accountBalanceBefore: int({ nullable: true }),
    accountBalanceAfter: int({ nullable: true }), categoryRemainingBefore: int({ nullable: true }),
    categoryRemainingAfter: int({ nullable: true }), timestamp: int(), isSplit: { k: 'bool' },
    streamId: int({ nullable: true }),
    // Version 6+ (source transfers). Absent in older backups, which read as null.
    fromStreamId: int({ nullable: true }), toStreamId: int({ nullable: true }),
    fromStreamAmountBefore: int({ nullable: true }), fromStreamAmountAfter: int({ nullable: true }),
    toStreamAmountBefore: int({ nullable: true }), toStreamAmountAfter: int({ nullable: true }),
  },
  ledgerEntries: {
    id: int({ min: 1 }), transactionId: int(), personId: int(), originCategoryId: int({ nullable: true }),
    direction: { k: 'enum', values: ['lent', 'borrowed'] }, originalAmount: int({ min: 1 }),
    remainingAmount: int({ min: 0 }), status: { k: 'enum', values: ['pending', 'partial', 'settled'] }, createdAt: int(),
  },
  settlements: {
    id: int({ min: 1 }), ledgerEntryId: int(), personId: int(), amount: int({ min: 1 }), accountId: int(),
    categoryId: int({ nullable: true }), accountBalanceBefore: int(), accountBalanceAfter: int(),
    categoryRemainingBefore: int({ nullable: true }), categoryRemainingAfter: int({ nullable: true }), timestamp: int(),
  },
};

const fail = (msg: string): never => {
  throw new FinanceError(`That isn’t a valid backup: ${msg}`);
};

function checkRow(table: string, row: unknown, index: number): Row {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) return fail(`${table}[${index}] isn’t an object.`);
  const r = row as Row;
  const out: Row = {};
  for (const [name, f] of Object.entries(SCHEMA[table as keyof typeof SCHEMA])) {
    const v = r[name];
    const where = `${table}[${index}].${name}`;
    if (f.k === 'cosmetic') {
      out[name] = f.clean(v);
      continue;
    }
    const nullable = 'nullable' in f && f.nullable;
    if (v === null || v === undefined) {
      if (nullable) {
        out[name] = null;
        continue;
      }
      return fail(`${where} is missing.`);
    }
    if (f.k === 'int') {
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) return fail(`${where} must be a whole number.`);
      if (f.min !== undefined && v < f.min) return fail(`${where} is below ${f.min}.`);
    } else if (f.k === 'text') {
      if (typeof v !== 'string') return fail(`${where} must be text.`);
    } else if (f.k === 'bool') {
      if (typeof v !== 'boolean') return fail(`${where} must be true or false.`);
    } else if (typeof v !== 'string' || !f.values.includes(v)) {
      return fail(`${where} has an unknown value.`);
    }
    out[name] = v;
  }
  return out;
}

/** Renames `from` → `to` on every row of a table (used to read older backups). */
function renameKeys(rows: unknown, map: Record<string, string>): unknown {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row) => {
    if (typeof row !== 'object' || row === null) return row;
    const out: Row = {};
    for (const [k, v] of Object.entries(row as Row)) out[map[k] ?? k] = v;
    return out;
  });
}

/**
 * Version 1 backups (before categories and streams) used "buckets": rename them to the current
 * shape. Old bucket limits of 0 meant "no limit", which is now null.
 */
function upgradeV1(data: Record<string, unknown>): Record<string, unknown> {
  const categories = (renameKeys(data.buckets, {}) as Row[] | undefined)?.map((b) =>
    typeof b === 'object' && b !== null && b.monthlyLimit === 0 ? { ...b, monthlyLimit: null } : b,
  );
  return {
    ...data,
    categories,
    accounts: Array.isArray(data.accounts)
      ? data.accounts.map((a) => ({ monthlySpendingLimit: null, currentMonthSpent: 0, cycleStartedAt: null, ...a }))
      : data.accounts,
    streams: [],
    transactions: renameKeys(data.transactions, {
      bucketId: 'categoryId',
      toBucketId: 'toCategoryId',
      bucketRemainingBefore: 'categoryRemainingBefore',
      bucketRemainingAfter: 'categoryRemainingAfter',
    }),
    ledgerEntries: renameKeys(data.ledgerEntries, { originBucketId: 'originCategoryId' }),
    settlements: renameKeys(data.settlements, {
      bucketId: 'categoryId',
      bucketRemainingBefore: 'categoryRemainingBefore',
      bucketRemainingAfter: 'categoryRemainingAfter',
    }),
  };
}

/** Parses and validates a backup file's text. Throws a FinanceError describing the first problem. */
export function parseBackup(raw: string): BackupFile {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail('the file isn’t JSON.');
  }
  const f = json as Partial<BackupFile> | null;
  if (!f || typeof f !== 'object' || f.app !== BACKUP_APP) return fail('it wasn’t made by this app.');
  if (typeof f.version !== 'number' || f.version < 1) return fail('the version is missing.');
  if (f.version > BACKUP_VERSION) return fail('it was made by a newer version of the app.');
  if (!f.data || typeof f.data !== 'object') return fail('the data is missing.');
  const source = f.version === 1 ? upgradeV1(f.data as Record<string, unknown>) : (f.data as Record<string, unknown>);

  const data = {} as BackupData;
  for (const table of Object.keys(SCHEMA) as (keyof typeof SCHEMA)[]) {
    const rows = source[table];
    if (!Array.isArray(rows)) return fail(`${table} is missing.`);
    data[table] = rows.map((row, i) => checkRow(table, row, i));
    const ids = new Set(data[table].map((x) => x.id));
    if (ids.size !== rows.length) return fail(`${table} has duplicate ids.`);
  }

  // Referential integrity: everything must point at something that exists.
  const ids = (t: keyof typeof SCHEMA) => new Set(data[t].map((x) => x.id as number));
  const A = ids('accounts');
  const B = ids('categories');
  const P = ids('people');
  const T = ids('transactions');
  const S = ids('streams');
  const L = ids('ledgerEntries');
  const ref = (table: string, i: number, field: string, v: unknown, set: Set<number>) => {
    if (v !== null && !set.has(v as number)) fail(`${table}[${i}].${field} points at something that isn’t in the file.`);
  };
  const parentOf = new Map(data.categories.map((c) => [c.id as number, c.parentCategoryId as number | null]));
  data.categories.forEach((c, i) => {
    const parent = c.parentCategoryId as number | null;
    if (parent === null) return;
    if (parent === c.id) fail(`categories[${i}] is its own parent.`);
    ref('categories', i, 'parentCategoryId', parent, B);
    if (parentOf.get(parent) !== null) fail(`categories[${i}] is nested more than one level deep.`);
  });
  data.categories.forEach((b, i) => {
    if ((b.resetDay as number) > 28) fail(`categories[${i}].resetDay must be 1–28.`);
  });
  data.transactions.forEach((t, i) => {
    ref('transactions', i, 'accountId', t.accountId, A);
    ref('transactions', i, 'toAccountId', t.toAccountId, A);
    ref('transactions', i, 'streamId', t.streamId, S);
    ref('transactions', i, 'fromStreamId', t.fromStreamId, S);
    ref('transactions', i, 'toStreamId', t.toStreamId, S);
    ref('transactions', i, 'categoryId', t.categoryId, B);
    ref('transactions', i, 'toCategoryId', t.toCategoryId, B);
  });
  data.streams.forEach((st, i) => {
    ref('streams', i, 'targetAccountId', st.targetAccountId, A);
    if (st.expectedDay !== null && (st.expectedDay as number) > 31) fail(`streams[${i}].expectedDay must be 1–31.`);
    if (st.startDate !== null && st.endDate !== null && (st.endDate as number) < (st.startDate as number)) fail(`streams[${i}] ends before it starts.`);
  });
  data.ledgerEntries.forEach((e, i) => {
    ref('ledgerEntries', i, 'transactionId', e.transactionId, T);
    ref('ledgerEntries', i, 'personId', e.personId, P);
    ref('ledgerEntries', i, 'originCategoryId', e.originCategoryId, B);
    if ((e.remainingAmount as number) > (e.originalAmount as number)) fail(`ledgerEntries[${i}] owes more than it started with.`);
    const rem = e.remainingAmount as number;
    const status = rem === 0 ? 'settled' : rem === e.originalAmount ? 'pending' : 'partial';
    if (e.status !== status) fail(`ledgerEntries[${i}] has a status that doesn’t match its amounts.`);
  });
  data.settlements.forEach((s, i) => {
    ref('settlements', i, 'ledgerEntryId', s.ledgerEntryId, L);
    ref('settlements', i, 'personId', s.personId, P);
    ref('settlements', i, 'accountId', s.accountId, A);
    ref('settlements', i, 'categoryId', s.categoryId, B);
  });

  // Settings aren't financial integrity, so they're read leniently: a field that's missing or
  // invalid falls back to its default instead of rejecting the whole file. No block = all defaults.
  const rawSettings = source.appSettings;
  data.appSettings = typeof rawSettings === 'object' && rawSettings !== null && !Array.isArray(rawSettings) ? { ...sanitizeSettings(rawSettings) } : null;

  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: String(f.exportedAt ?? ''), data };
}
