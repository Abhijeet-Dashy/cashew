import type { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * Stored icon keys (kept stable in the DB) → Ionicons glyphs.
 * Buckets and accounts persist the key, so glyphs can change without a migration.
 */
export const ICONS = {
  // buckets
  utensils: 'restaurant-outline',
  bus: 'bus-outline',
  shapes: 'shapes-outline',
  tag: 'pricetag-outline',
  bag: 'bag-outline',
  home: 'home-outline',
  heart: 'heart-outline',
  film: 'film-outline',
  gift: 'gift-outline',
  // accounts
  bank: 'business-outline',
  cash: 'cash-outline',
  'piggy-bank': 'wallet-outline',
  wallet: 'wallet-outline',
} as const satisfies Record<string, IconName>;

export type IconKey = keyof typeof ICONS;

export const BUCKET_ICON_KEYS: IconKey[] = ['utensils', 'bus', 'shapes', 'bag', 'home', 'heart', 'film', 'gift', 'tag'];
export const ACCOUNT_ICON_FOR_TYPE = { bank: 'bank', cash: 'cash', savings: 'piggy-bank' } as const;

export function iconFor(key: string | null | undefined): IconName {
  return (key && key in ICONS ? ICONS[key as IconKey] : 'ellipse-outline') as IconName;
}
