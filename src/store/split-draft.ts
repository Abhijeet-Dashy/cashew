import { create } from 'zustand';

import type { LentConfig } from '@/lib/ledger';

/**
 * How the expense being entered in Quick Add is split. Held here (not in route params)
 * so the split editor sheet can hand its result back to the sheet underneath it.
 * Amounts are derived from the live total, so editing the amount never leaves stale shares.
 */
export type SplitDraft =
  | { kind: 'lent'; config: LentConfig }
  | { kind: 'borrowed'; personId: number };

type SplitDraftState = {
  draft: SplitDraft | null;
  setDraft: (draft: SplitDraft | null) => void;
};

export const useSplitDraft = create<SplitDraftState>((set) => ({
  draft: null,
  setDraft: (draft) => set({ draft }),
}));
