import { create } from 'zustand';

import { db } from '@/db/client';
import { accounts, buckets, type Account, type Bucket } from '@/db/schema';

/**
 * Zustand mirror of what the UI reads constantly. SQLite is the source of truth: after any
 * financial write, call `refresh()` and the store re-reads from the database.
 */
type BudgetState = {
  /** False until the first read completes, so screens don't flash the empty state. */
  hydrated: boolean;
  accounts: Account[];
  buckets: Bucket[];
  refresh: () => void;
};

export const useBudgetStore = create<BudgetState>((set) => ({
  hydrated: false,
  accounts: [],
  buckets: [],
  refresh: () => {
    set({
      hydrated: true,
      accounts: db.select().from(accounts).orderBy(accounts.id).all(),
      buckets: db.select().from(buckets).orderBy(buckets.id).all(),
    });
  },
}));

/** The app counts as set up once at least one real account exists. */
export const selectIsOnboarded = (s: BudgetState) => s.accounts.length > 0;
