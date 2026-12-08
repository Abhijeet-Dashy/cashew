import { useMemo } from 'react';

import { useBudgetStore } from './budget-store';

/** id → record lookups over the store, for rows that only carry foreign keys. */
export function useLookups() {
  const accounts = useBudgetStore((s) => s.accounts);
  const categories = useBudgetStore((s) => s.categories);

  return useMemo(() => {
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const categoryById = new Map(categories.map((b) => [b.id, b]));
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
      },
    };
  }, [accounts, categories]);
}
