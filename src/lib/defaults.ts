/** Smart defaults for the Quick Add sheet. */

type TxLike = { id: number; type: string; accountId: number | null };

/**
 * The account used by the most recently *created* expense/income (highest id — a
 * back-dated entry shouldn't hijack the default). Falls back to the first account.
 * Transfers are ignored: moving cash to a wallet doesn't mean you spend from it.
 */
export function pickDefaultAccountId(
  transactions: readonly TxLike[],
  accounts: readonly { id: number }[],
): number | null {
  let latest: TxLike | null = null;
  for (const t of transactions) {
    if ((t.type === 'expense' || t.type === 'income') && t.accountId !== null) {
      if (latest === null || t.id > latest.id) latest = t;
    }
  }
  if (latest && accounts.some((a) => a.id === latest.accountId)) return latest.accountId;
  return accounts[0]?.id ?? null;
}

/**
 * The account Quick Add (and Settle) starts on. `mode` is the `defaultAccountMode` setting: a pinned
 * account wins while it still exists; `'last_used'` — or a pinned account that was deleted — falls
 * back to the most recently used one.
 */
export function resolveDefaultAccountId(
  mode: string,
  transactions: readonly TxLike[],
  accounts: readonly { id: number }[],
): number | null {
  if (mode !== 'last_used') {
    const pinned = Number(mode);
    if (accounts.some((a) => a.id === pinned)) return pinned;
  }
  return pickDefaultAccountId(transactions, accounts);
}
