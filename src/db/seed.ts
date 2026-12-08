import Storage from 'expo-sqlite/kv-store';

import { ensureDefaultCategories } from './services';

/** Bump the suffix to roll out a new set of default categories to existing installs once. */
const SEEDED_KEY = 'default-categories-seeded:v1';

/**
 * Adds any missing default categories the first time this version runs, then remembers it did.
 * Gating it matters: `ensureDefaultCategories` itself is idempotent, but running it on every
 * launch would resurrect a default the user deliberately deleted.
 * Returns true when it inserted something (so the caller can refresh the store).
 */
export function ensureDefaultCategoriesOnce(): boolean {
  if (Storage.getItemSync(SEEDED_KEY) === 'done') return false;
  const added = ensureDefaultCategories();
  Storage.setItemSync(SEEDED_KEY, 'done');
  return added.length > 0;
}

/** Forgets that the defaults were added, e.g. after "Reset all data", so the next setup gets them again. */
export function resetDefaultCategoriesSeed(): void {
  Storage.removeItemSync(SEEDED_KEY);
}
