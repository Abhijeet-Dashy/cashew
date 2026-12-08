import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import { Colors } from '@/constants/theme';
import type { IconName } from '@/constants/icons';

import { BadgeSurface, CategoryIcon } from './category-icon';

type IconBadgeProps = {
  /** Stored category/account icon name (resolved by `CategoryIcon`), or a raw glyph name via `glyph`. */
  icon?: string | null;
  glyph?: IconName;
  /** Tint — a soft wash behind a same-hue glyph. */
  color?: string;
  size?: number;
};

/** Rounded icon badge: tinted squircle + matching glyph. */
export function IconBadge({ icon, glyph, color = Colors.muted, size = 44 }: IconBadgeProps) {
  return (
    <BadgeSurface color={color} size={size}>
      {glyph ? <MaterialCommunityIcons name={glyph} size={size * 0.46} color={color} /> : <CategoryIcon name={icon} size={size * 0.5} color={color} />}
    </BadgeSurface>
  );
}
