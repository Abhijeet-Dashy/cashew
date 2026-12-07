/**
 * Full-database JSON backup: build, and strictly validate before a restore touches anything.
 * Restoring REPLACES all data, so a malformed or inconsistent file must be rejected whole.
 */
import { FinanceError } from './accounting';

export const BACKUP_APP = 'budget-tracker';
export const BACKUP_VERSION = 1;

type Row = Record<string, unknown>;

export type BackupData = {
  accounts: Row[];
  buckets: Row[];
  people: Row[];
  transactions: Row[];
  ledgerEntries: Row[];
  settlements: Row[];
};

export type BackupFile = { app: typeof BACKUP_APP; version: number; exportedAt: string; data: BackupData };

export function buildBackup(data: BackupData, now: Date = new Date()): BackupFile {
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

type Field =
  | { k: 'int'; nullable?: boolean; min?: number }
  | { k: 'text'; nullable?: boolean }
  | { k: 'bool' }
  | { k: 'enum'; values: readonly string[] };

const int = (o: { nullable?: boolean; min?: number } = {}): Field => ({ k: 'int', ...o });
const text = (nullable = false): Field => ({ k: 'text', nullable });

const SCHEMA: Record<keyof BackupData, Record<string, Field>> = {
  accounts: {
    id: int({ min: 1 }), name: text(), type: { k: 'enum', values: ['bank', 'cash', 'savings'] },
    balance: int(), icon: text(), createdAt: int(),
  },
  buckets: {
    id: int({ min: 1 }), name: text(), monthlyLimit: int({ min: 0 }), currentSpent: int(),
    resetDay: int({ min: 1 }), cycleStartedAt: int({ nullable: true }), color: text(), icon: text(),
  },
  people: { id: int({ min: 1 }), name: text(), note: text(true) },
  transactions: {
    id: int({ min: 1 }), type: { k: 'enum', values: ['expense', 'income', 'transfer', 'settlement'] },
    amount: int({ min: 1 }), userShareAmount: int({ nullable: true, min: 0 }), title: text(),
    accountId: int({ nullable: true }), toAccountId: int({ nullable: true }), bucketId: int({ nullable: true }),
    toBucketId: int({ nullable: true }), accountBalanceBefore: int({ nullable: true }),
    accountBalanceAfter: int({ nullable: true }), bucketRemainingBefore: int({ nullable: true }),
    bucketRemainingAfter: int({ nullable: true }), timestamp: int(), isSplit: { k: 'bool' },
  },
  ledgerEntries: {
    id: int({ min: 1 }), transactionId: int(), personId: int(), originBucketId: int({ nullable: true }),
    direction: { k: 'enum', values: ['lent', 'borrowed'] }, originalAmount: int({ min: 1 }),
    remainingAmount: int({ min: 0 }), status: { k: 'enum', values: ['pending', 'partial', 'settled'] }, createdAt: int(),
  },
  settlements: {
    id: int({ min: 1 }), ledgerEntryId: int(), personId: int(), amount: int({ min: 1 }), accountId: int(),
    bucketId: int({ nullable: true }), accountBalanceBefore: int(), accountBalanceAfter: int(),
    bucketRemainingBefore: int({ nullable: true }), bucketRemainingAfter: int({ nullable: true }), timestamp: int(),
  },
};

const fail = (msg: string): never => {
  throw new FinanceError(`That isn’t a valid backup: ${msg}`);
};

function checkRow(table: string, row: unknown, index: number): Row {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) return fail(`${table}[${index}] isn’t an object.`);
  const r = row as Row;
  const out: Row = {};
  for (const [name, f] of Object.entries(SCHEMA[table as keyof BackupData])) {
    const v = r[name];
    const where = `${table}[${index}].${name}`;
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

  const data = {} as BackupData;
  for (const table of Object.keys(SCHEMA) as (keyof BackupData)[]) {
    const rows = (f.data as Record<string, unknown>)[table];
    if (!Array.isArray(rows)) return fail(`${table} is missing.`);
    data[table] = rows.map((row, i) => checkRow(table, row, i));
    const ids = new Set(data[table].map((x) => x.id));
    if (ids.size !== rows.length) return fail(`${table} has duplicate ids.`);
  }

  // Referential integrity: everything must point at something that exists.
  const ids = (t: keyof BackupData) => new Set(data[t].map((x) => x.id as number));
  const A = ids('accounts');
  const B = ids('buckets');
  const P = ids('people');
  const T = ids('transactions');
  const L = ids('ledgerEntries');
  const ref = (table: string, i: number, field: string, v: unknown, set: Set<number>) => {
    if (v !== null && !set.has(v as number)) fail(`${table}[${i}].${field} points at something that isn’t in the file.`);
  };
  data.buckets.forEach((b, i) => {
    if ((b.resetDay as number) > 28) fail(`buckets[${i}].resetDay must be 1–28.`);
  });
  data.transactions.forEach((t, i) => {
    ref('transactions', i, 'accountId', t.accountId, A);
    ref('transactions', i, 'toAccountId', t.toAccountId, A);
    ref('transactions', i, 'bucketId', t.bucketId, B);
    ref('transactions', i, 'toBucketId', t.toBucketId, B);
  });
  data.ledgerEntries.forEach((e, i) => {
    ref('ledgerEntries', i, 'transactionId', e.transactionId, T);
    ref('ledgerEntries', i, 'personId', e.personId, P);
    ref('ledgerEntries', i, 'originBucketId', e.originBucketId, B);
    if ((e.remainingAmount as number) > (e.originalAmount as number)) fail(`ledgerEntries[${i}] owes more than it started with.`);
    const rem = e.remainingAmount as number;
    const status = rem === 0 ? 'settled' : rem === e.originalAmount ? 'pending' : 'partial';
    if (e.status !== status) fail(`ledgerEntries[${i}] has a status that doesn’t match its amounts.`);
  });
  data.settlements.forEach((s, i) => {
    ref('settlements', i, 'ledgerEntryId', s.ledgerEntryId, L);
    ref('settlements', i, 'personId', s.personId, P);
    ref('settlements', i, 'accountId', s.accountId, A);
    ref('settlements', i, 'bucketId', s.bucketId, B);
  });

  return { app: BACKUP_APP, version: f.version, exportedAt: String(f.exportedAt ?? ''), data };
}
