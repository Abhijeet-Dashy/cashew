import { desc } from 'drizzle-orm';
import { create } from 'zustand';

import { db } from '@/db/client';
import { useSettingsStore } from './settings';
import {
  accounts,
  categories,
  ledgerEntries,
  people,
  settlements,
  streams,
  transactions,
  type Account,
  type Category,
  type LedgerEntry,
  type Person,
  type Settlement,
  type Stream,
  type Transaction,
} from '@/db/schema';

/**
 * Zustand mirror of what the UI reads constantly. SQLite is the source of truth: after any
 * financial write, call `refresh()` and the store re-reads from the database.
 */
type BudgetState = {
  /** False until the first read completes, so screens don't flash the empty state. */
  hydrated: boolean;
  accounts: Account[];
  categories: Category[];
  /** Newest first (by when it happened, then by creation order). */
  transactions: Transaction[];
  people: Person[];
  streams: Stream[];
  /** Whether the Streams stack on Home is open. Stays open until the user taps Collapse. */
  streamsExpanded: boolean;
  toggleStreams: () => void;
  /** Oldest first, so FIFO settlement order matches what the user sees. */
  ledgerEntries: LedgerEntry[];
  settlements: Settlement[];
  /** Transaction whose Before → After toast is currently showing. */
  impactTxId: number | null;
  refresh: () => void;
  showImpact: (txId: number) => void;
  dismissImpact: () => void;
};

export const useBudgetStore = create<BudgetState>((set) => ({
  hydrated: false,
  accounts: [],
  categories: [],
  transactions: [],
  people: [],
  streams: [],
  streamsExpanded: false,
  toggleStreams: () => set((s) => ({ streamsExpanded: !s.streamsExpanded })),
  ledgerEntries: [],
  settlements: [],
  impactTxId: null,
  refresh: () => {
    set({
      hydrated: true,
      people: db.select().from(people).orderBy(people.name).all(),
      streams: db.select().from(streams).orderBy(streams.id).all(),
      ledgerEntries: db.select().from(ledgerEntries).orderBy(ledgerEntries.id).all(),
      settlements: db.select().from(settlements).orderBy(desc(settlements.timestamp), desc(settlements.id)).all(),
      accounts: db.select().from(accounts).orderBy(accounts.id).all(),
      categories: db.select().from(categories).orderBy(categories.id).all(),
      transactions: db
        .select()
        .from(transactions)
        .orderBy(desc(transactions.timestamp), desc(transactions.id))
        .all(),
    });
  },
  // The Before → After toast is optional (Settings): when it's off, nothing is shown.
  showImpact: (txId) => {
    if (useSettingsStore.getState().settings.showImpactToast) set({ impactTxId: txId });
  },
  dismissImpact: () => set({ impactTxId: null }),
}));

/** The app counts as set up once at least one real account exists. */
export const selectIsOnboarded = (s: BudgetState) => s.accounts.length > 0;
