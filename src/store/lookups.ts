import { useMemo } from 'react';

import { useBudgetStore } from './budget-store';

/** id → record lookups over the store, for rows that only carry foreign keys. */
export function useLookups() {
  const accounts = useBudgetStore((s) => s.accounts);
  const categories = useBudgetStore((s) => s.categories);
  const streams = useBudgetStore((s) => s.streams);

  return useMemo(() => {
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const categoryById = new Map(categories.map((b) => [b.id, b]));
    const streamById = new Map(streams.map((s) => [s.id, s]));
    return {
      account: (id: number | null) => (id === null ? undefined : accountById.get(id)),
      category: (id: number | null) => (id === null ? undefined : categoryById.get(id)),
      /** "Travel › Train" for a sub-category, just the name otherwise. */
      categoryLabel: (id: number | null) => {
        const c = id === null ? undefined : categoryById.get(id);
        if (!c) return undefined;
        const parent = c.parentCategoryId === null ? undefined : categoryById.get(c.parentCategoryId);
        return parent ? `${parent.name} › ${c.name}` : c.name;
      },
      names: {
        account: (id: number) => accountById.get(id)?.name,
        category: (id: number) => categoryById.get(id)?.name,
        stream: (id: number) => streamById.get(id)?.name,
      },
    };
  }, [accounts, categories, streams]);
}
