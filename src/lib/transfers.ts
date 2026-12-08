/**
 * Reading a logged transaction's transfer kind and income source. Names are always resolved from the
 * live streams by id (never from the stored title), so a rename shows up everywhere.
 */

export type TransferKind = 'accounts' | 'categories' | 'sources';

type TransferLike = {
  accountId: number | null;
  toAccountId: number | null;
  fromStreamAmountBefore: number | null;
};

/**
 * Which kind of transfer a `transfer` row is. A source transfer is recognised by its allocation
 * snapshot, which survives its streams being deleted (their links are cleared). Anything else with
 * no accounts is a historical category → category transfer.
 */
export function transferKind(t: TransferLike): TransferKind {
  if (t.fromStreamAmountBefore !== null) return 'sources';
  return t.accountId !== null || t.toAccountId !== null ? 'accounts' : 'categories';
}

/** The stream a transaction is linked to, or null when unlinked or since deleted. */
export function findSource<T extends { id: number }>(streams: readonly T[], id: number | null): T | null {
  return streams.find((s) => s.id === id) ?? null;
}

/** "Internship → Freelance"; a deleted side reads "None". */
export function streamTransferLabel(
  t: { fromStreamId: number | null; toStreamId: number | null },
  nameOf: (id: number) => string | undefined,
): string {
  const name = (id: number | null) => (id === null ? undefined : nameOf(id)) ?? 'None';
  return `${name(t.fromStreamId)} → ${name(t.toStreamId)}`;
}
