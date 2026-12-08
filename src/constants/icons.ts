import type MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';

/** A raw MaterialCommunityIcons glyph — used for UI chrome (arrows, checks), never for category icons. */
export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/**
 * Account type → stored icon key. Stored keys resolve to MaterialCommunityIcons through
 * `resolveIconName` (`LEGACY_ICON_ALIASES`), the same path categories use.
 */
export const ACCOUNT_ICON_FOR_TYPE = { bank: 'bank', cash: 'cash', savings: 'piggy-bank' } as const;
