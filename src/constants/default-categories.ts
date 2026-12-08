/**
 * The core top-level categories every install should have. Icons are `MaterialCommunityIcons`
 * names; colours are vibrant accents that pop on #050505 (see the badge tint in `category-icon.tsx`).
 * Changing one needs a data migration for existing rows (see `0005_card_style.sql`).
 *
 * Subcategories attach later through `parentCategoryId`, so these stay plain top-level rows.
 */
export type DefaultCategory = { name: string; icon: string; color: string };

export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { name: 'Food', icon: 'silverware-fork-knife', color: '#FF8C42' },
  { name: 'Shopping', icon: 'shopping-outline', color: '#F45B93' },
  { name: 'Travel', icon: 'airplane', color: '#4F9DFF' },
  { name: 'Bills & Subs', icon: 'receipt-text-outline', color: '#8B7BFF' },
  { name: 'Health', icon: 'heart-pulse', color: '#2ED48F' },
  { name: 'Balance Correction', icon: 'scale-balance', color: '#78909C' },
  { name: 'Grooming', icon: 'content-cut', color: '#C084FC' },
  { name: 'Entertainment', icon: 'movie-open-outline', color: '#F5B73B' },
  { name: 'Laundry', icon: 'washing-machine', color: '#38BDF8' },
  { name: 'Work', icon: 'briefcase-outline', color: '#2DD4BF' },
  { name: 'Misc', icon: 'shape-outline', color: '#F4A261' },
];

/** Case-insensitive, whitespace-trimmed key used to decide whether a category already exists. */
export const categoryNameKey = (name: string) => name.trim().toLowerCase();
