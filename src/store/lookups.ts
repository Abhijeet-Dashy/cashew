import { useMemo } from 'react';

import { useBudgetStore } from './budget-store';

/** id → record lookups over the store, for rows that only carry foreign keys. */
export function useLookups() {
  const accounts = useBudgetStore((s) => s.accounts);
  const buckets = useBudgetStore((s) => s.buckets);

  return useMemo(() => {
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const bucketById = new Map(buckets.map((b) => [b.id, b]));
    return {
      account: (id: number | null) => (id === null ? undefined : accountById.get(id)),
      bucket: (id: number | null) => (id === null ? undefined : bucketById.get(id)),
      names: {
        account: (id: number) => accountById.get(id)?.name,
        bucket: (id: number) => bucketById.get(id)?.name,
      },
    };
  }, [accounts, buckets]);
}
