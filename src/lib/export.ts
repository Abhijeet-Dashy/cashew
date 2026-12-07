/** CSV export. Pure string building; amounts are written as exact rupee decimals. */

/** 123456 → "1234.56", −5 → "-0.05". Integer math only. */
export function paiseToDecimal(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Quotes a cell when needed, and defuses spreadsheet formulas in free text (=, +, -, @). */
export function csvCell(value: string | number | null | undefined, opts: { text?: boolean } = {}): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (opts.text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: readonly (readonly string[])[]) => rows.map((r) => r.join(',')).join('\r\n') + '\r\n';

type Named = { id: number; name: string };
type TxRow = {
  id: number;
  type: string;
  amount: number;
  userShareAmount: number | null;
  title: string;
  accountId: number | null;
  toAccountId: number | null;
  bucketId: number | null;
  toBucketId: number | null;
  accountBalanceBefore: number | null;
  accountBalanceAfter: number | null;
  bucketRemainingBefore: number | null;
  bucketRemainingAfter: number | null;
  timestamp: number;
  isSplit: boolean;
};

const nameOf = (list: readonly Named[], id: number | null) => (id === null ? '' : (list.find((x) => x.id === id)?.name ?? ''));
const money = (p: number | null) => (p === null ? '' : paiseToDecimal(p));

export function transactionsCsv(txs: readonly TxRow[], accounts: readonly Named[], buckets: readonly Named[]): string {
  const header = [
    'Date (UTC)', 'Type', 'Title', 'Amount', 'Your share', 'Account', 'To account', 'Bucket', 'To bucket',
    'Account before', 'Account after', 'Bucket left before', 'Bucket left after', 'Split',
  ];
  const rows = [...txs]
    .sort((a, b) => a.timestamp - b.timestamp || a.id - b.id)
    .map((t) => [
      new Date(t.timestamp).toISOString(),
      csvCell(t.type),
      csvCell(t.title, { text: true }),
      money(t.amount),
      money(t.userShareAmount),
      csvCell(nameOf(accounts, t.accountId), { text: true }),
      csvCell(nameOf(accounts, t.toAccountId), { text: true }),
      csvCell(nameOf(buckets, t.bucketId), { text: true }),
      csvCell(nameOf(buckets, t.toBucketId), { text: true }),
      money(t.accountBalanceBefore),
      money(t.accountBalanceAfter),
      money(t.bucketRemainingBefore),
      money(t.bucketRemainingAfter),
      t.isSplit ? 'yes' : 'no',
    ]);
  return toCsv([header, ...rows]);
}

type EntryRow = {
  id: number; transactionId: number; personId: number; originBucketId: number | null;
  direction: string; originalAmount: number; remainingAmount: number; status: string; createdAt: number;
};
type SettlementRow = {
  id: number; ledgerEntryId: number; personId: number; amount: number; accountId: number; bucketId: number | null;
  accountBalanceBefore: number; accountBalanceAfter: number; timestamp: number;
};

/** One row per ledger entry and one per payment against it, grouped by person. */
export function ledgerCsv(
  entries: readonly EntryRow[],
  settlements: readonly SettlementRow[],
  people: readonly Named[],
  accounts: readonly Named[],
  buckets: readonly Named[],
  txs: readonly { id: number; title: string }[],
): string {
  const header = ['Person', 'Row', 'Date (UTC)', 'Direction', 'For', 'Amount', 'Remaining', 'Status', 'Account', 'Bucket'];
  const lines: string[][] = [];
  for (const e of [...entries].sort((a, b) => a.personId - b.personId || a.id - b.id)) {
    const person = csvCell(nameOf(people, e.personId), { text: true });
    lines.push([
      person, 'entry', new Date(e.createdAt).toISOString(), e.direction,
      csvCell(txs.find((t) => t.id === e.transactionId)?.title ?? '', { text: true }),
      money(e.originalAmount), money(e.remainingAmount), e.status, '', csvCell(nameOf(buckets, e.originBucketId), { text: true }),
    ]);
    for (const s of settlements.filter((x) => x.ledgerEntryId === e.id).sort((a, b) => a.timestamp - b.timestamp || a.id - b.id)) {
      const moved = s.accountBalanceBefore !== s.accountBalanceAfter;
      lines.push([
        person, moved ? 'payment' : 'offset', new Date(s.timestamp).toISOString(), e.direction, '',
        money(s.amount), '', '', moved ? csvCell(nameOf(accounts, s.accountId), { text: true }) : '', csvCell(nameOf(buckets, s.bucketId), { text: true }),
      ]);
    }
  }
  return toCsv([header, ...lines]);
}
