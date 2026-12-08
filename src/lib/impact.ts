/**
 * Turns the persisted Before → After snapshot on a transaction into display rows.
 * Shared by the post-save toast and the Transaction Detail view so both always agree.
 */

export type ImpactRow = {
  kind: 'account' | 'category' | 'stream';
  label: string;
  /** Integer paise. */
  before: number;
  after: number;
  /** Categories read as "left", accounts and streams as plain amounts. */
  suffix: '' | 'left';
};

type SnapshotLike = {
  accountId: number | null;
  categoryId: number | null;
  accountBalanceBefore: number | null;
  accountBalanceAfter: number | null;
  categoryRemainingBefore: number | null;
  categoryRemainingAfter: number | null;
  /** Source transfers only. */
  fromStreamId?: number | null;
  toStreamId?: number | null;
  fromStreamAmountBefore?: number | null;
  fromStreamAmountAfter?: number | null;
  toStreamAmountBefore?: number | null;
  toStreamAmountAfter?: number | null;
};

export function impactRows(
  tx: SnapshotLike,
  names: {
    account: (id: number) => string | undefined;
    category: (id: number) => string | undefined;
    stream?: (id: number) => string | undefined;
  },
): ImpactRow[] {
  const rows: ImpactRow[] = [];

  // An unchanged account (e.g. entries that only cancelled each other) isn't worth a row.
  if (
    tx.accountId !== null &&
    tx.accountBalanceBefore !== null &&
    tx.accountBalanceAfter !== null &&
    tx.accountBalanceBefore !== tx.accountBalanceAfter
  ) {
    rows.push({
      kind: 'account',
      label: names.account(tx.accountId) ?? 'Account',
      before: tx.accountBalanceBefore,
      after: tx.accountBalanceAfter,
      suffix: '',
    });
  }

  if (tx.categoryId !== null && tx.categoryRemainingBefore !== null && tx.categoryRemainingAfter !== null) {
    rows.push({
      kind: 'category',
      label: names.category(tx.categoryId) ?? 'Category',
      before: tx.categoryRemainingBefore,
      after: tx.categoryRemainingAfter,
      suffix: 'left',
    });
  }

  const sides = [
    [tx.fromStreamId, tx.fromStreamAmountBefore, tx.fromStreamAmountAfter],
    [tx.toStreamId, tx.toStreamAmountBefore, tx.toStreamAmountAfter],
  ] as const;
  for (const [id, before, after] of sides) {
    if (before == null || after == null) continue;
    rows.push({ kind: 'stream', label: (id == null ? undefined : names.stream?.(id)) ?? 'None', before, after, suffix: '' });
  }

  return rows;
}
