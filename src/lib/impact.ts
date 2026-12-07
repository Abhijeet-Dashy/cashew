/**
 * Turns the persisted Before → After snapshot on a transaction into display rows.
 * Shared by the post-save toast and the Transaction Detail view so both always agree.
 */

export type ImpactRow = {
  kind: 'account' | 'bucket';
  label: string;
  /** Integer paise. */
  before: number;
  after: number;
  /** Buckets read as "left", accounts as plain balances. */
  suffix: '' | 'left';
};

type SnapshotLike = {
  accountId: number | null;
  bucketId: number | null;
  accountBalanceBefore: number | null;
  accountBalanceAfter: number | null;
  bucketRemainingBefore: number | null;
  bucketRemainingAfter: number | null;
};

export function impactRows(
  tx: SnapshotLike,
  names: { account: (id: number) => string | undefined; bucket: (id: number) => string | undefined },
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

  if (tx.bucketId !== null && tx.bucketRemainingBefore !== null && tx.bucketRemainingAfter !== null) {
    rows.push({
      kind: 'bucket',
      label: names.bucket(tx.bucketId) ?? 'Bucket',
      before: tx.bucketRemainingBefore,
      after: tx.bucketRemainingAfter,
      suffix: 'left',
    });
  }

  return rows;
}
