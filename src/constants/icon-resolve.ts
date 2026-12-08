import glyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';

/** Shown whenever a stored icon name can't be resolved to a MaterialCommunityIcons glyph. */
export const FALLBACK_ICON = 'shape-outline';

/**
 * Icon keys stored by earlier versions of the app (they were keys into an Ionicons table) →
 * the closest MaterialCommunityIcons glyph. Existing rows keep working without a migration.
 */
export const LEGACY_ICON_ALIASES: Readonly<Record<string, string>> = {
  utensils: 'silverware-fork-knife',
  bus: 'bus',
  shapes: 'shape-outline',
  tag: 'tag-outline',
  bag: 'shopping-outline',
  home: 'home-outline',
  heart: 'heart-outline',
  film: 'movie-open-outline',
  gift: 'gift-outline',
  bank: 'bank',
  cash: 'cash',
  'piggy-bank': 'piggy-bank-outline',
  wallet: 'wallet-outline',
};

const GLYPHS = glyphMap as Record<string, number>;

export const isValidIconName = (name: string | null | undefined): name is string =>
  typeof name === 'string' && name.length > 0 && Object.hasOwn(GLYPHS, name);

/** Resolves whatever is stored in the DB to a glyph that exists, falling back to `shape-outline`. */
export function resolveIconName(name: string | null | undefined): string {
  if (!name) return FALLBACK_ICON;
  const aliased = Object.hasOwn(LEGACY_ICON_ALIASES, name) ? LEGACY_ICON_ALIASES[name] : name;
  return isValidIconName(aliased) ? aliased : FALLBACK_ICON;
}
