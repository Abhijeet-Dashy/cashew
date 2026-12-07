import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';

import { Colors } from '@/constants/theme';
import { iconFor, type IconName } from '@/constants/icons';

type IconBadgeProps = {
  /** Stored icon key (e.g. "utensils") or a raw Ionicons name via `glyph`. */
  icon?: string | null;
  glyph?: IconName;
  /** Pastel tint — rendered at low opacity behind a same-hue glyph. */
  color?: string;
  size?: number;
};

/** Rounded icon badge: soft pastel wash + matching glyph. */
export function IconBadge({ icon, glyph, color = Colors.muted, size = 44 }: IconBadgeProps) {
  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2 }}
      className="items-center justify-center overflow-hidden">
      <View style={{ backgroundColor: color, opacity: 0.16 }} className="absolute inset-0" />
      <Ionicons name={glyph ?? iconFor(icon)} size={size * 0.46} color={color} />
    </View>
  );
}
