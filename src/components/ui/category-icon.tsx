import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { resolveIconName } from '@/constants/icon-resolve';
import { isHex, rgba } from '@/lib/color';

type CategoryIconProps = {
  /** Stored icon name: a MaterialCommunityIcons glyph, or a legacy key from an older version. */
  name: string | null | undefined;
  color?: string;
  size?: number;
};

/**
 * The one icon renderer for categories (Quick Add, Home, Activity, Stream detail, Insights, the
 * editor and picker). Unknown or legacy names resolve to a real glyph, or `shape-outline`.
 */
export function CategoryIcon({ name, color = Colors.muted, size = 24 }: CategoryIconProps) {
  return <MaterialCommunityIcons name={resolveIconName(name) as keyof typeof MaterialCommunityIcons.glyphMap} size={size} color={color} />;
}

type BadgeSurfaceProps = {
  color: string;
  size: number;
  children: ReactNode;
};

/**
 * The squircle behind an icon: a vertical wash of its colour (22% → 10%) with a 35% rim, so the
 * full-saturation glyph on top is recognisable at a glance without brightening the dark canvas.
 */
export function BadgeSurface({ color, size, children }: BadgeSurfaceProps) {
  const tint = isHex(color) ? color : Colors.muted;
  return (
    <View
      style={{ width: size, height: size, borderRadius: Math.min(14, Math.round(size * 0.34)), borderWidth: 1, borderColor: rgba(tint, 0.35) }}
      className="items-center justify-center overflow-hidden">
      <LinearGradient colors={[rgba(tint, 0.22), rgba(tint, 0.1)]} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}
