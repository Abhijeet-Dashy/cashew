import { create } from 'zustand';

/**
 * Hand-off between the Category Editor and the full-screen Icon Picker. Held in a store (not route
 * params) so nothing but plain strings crosses the navigation boundary: the editor `open`s a
 * session, the picker reads it and `pick`s a name, and the editor `take`s the result on return.
 */
type IconPickerState = {
  /**
   * What the picker highlights and tints with. Null when no editor started a session. `owner` is the
   * editor instance that opened it: editors can be stacked (a sub-category editor over its parent's),
   * and only the one that asked may take the result.
   */
  session: { owner: string; current: string; color: string } | null;
  /** The icon the user just chose, waiting for the owning editor to take it. */
  picked: string | null;
  open: (owner: string, current: string, color: string) => void;
  pick: (name: string) => void;
  /** Returns the pending choice if `owner` started the session, and clears it. */
  take: (owner: string) => string | null;
};

export const useIconPicker = create<IconPickerState>((set, get) => ({
  session: null,
  picked: null,
  open: (owner, current, color) => set({ session: { owner, current, color }, picked: null }),
  pick: (name) => set({ picked: name }),
  take: (owner) => {
    const { picked, session } = get();
    if (picked === null || session?.owner !== owner) return null;
    set({ picked: null });
    return picked;
  },
}));
