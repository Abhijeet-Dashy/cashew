import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { IconBadge } from '@/components/ui/icon-badge';
import { CATEGORY_PALETTE } from '@/constants/category-palette';
import { useTheme } from '@/store/settings';

export type DonutSlice = { id: number; color: string; fraction: number; icon: string };

const SIZE = 272;
const C = SIZE / 2;
const R = 78;
const STROKE = 28;
const CIRC = 2 * Math.PI * R;
const GAP = 3;

/** Two categories can share a tint; give each slice its own so neighbours never blend together. */
function distinctColors(slices: readonly DonutSlice[]): string[] {
  const used = new Set<string>();
  return slices.map((s) => {
    const pick = !used.has(s.color) ? s.color : (CATEGORY_PALETTE.find((c) => !used.has(c)) ?? s.color);
    used.add(pick);
    return pick;
  });
}

type Props = {
  slices: readonly DonutSlice[];
  /** The highlighted slice; the rest dim. */
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** Shown in the middle of the ring. */
  children?: ReactNode;
};

/** A thick multi-colour ring on the AMOLED canvas. Slices and the icon badges around them are tappable. */
export function DonutChart({ slices, selectedId, onSelect, children }: Props) {
  const { palette } = useTheme();
  const colors = distinctColors(slices);
  // each slice's start along the ring, built without mutating anything
  const arcs = slices.map((s, i) => ({
    ...s,
    color: colors[i] ?? s.color,
    start: slices.slice(0, i).reduce((sum, p) => sum + p.fraction * CIRC, 0),
    len: s.fraction * CIRC,
  }));

  return (
    <View style={{ width: SIZE, height: SIZE }} className="self-center">
      <Svg width={SIZE} height={SIZE}>
        <G rotation={-90} origin={`${C}, ${C}`}>
          <Circle cx={C} cy={C} r={R} stroke={palette.border} strokeWidth={STROKE} fill="none" opacity={0.5} />
          {arcs.map((a) => {
            const dim = selectedId !== null && selectedId !== a.id;
            return (
              <Circle
                key={a.id}
                cx={C}
                cy={C}
                r={R}
                stroke={a.color}
                strokeWidth={selectedId === a.id ? STROKE + 6 : STROKE}
                strokeDasharray={[Math.max(0.5, a.len - (arcs.length > 1 ? GAP : 0)), CIRC]}
                strokeDashoffset={-a.start}
                fill="none"
                opacity={dim ? 0.3 : 1}
                onPress={() => onSelect(a.id)}
              />
            );
          })}
        </G>
      </Svg>

      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} className="items-center justify-center">
        {children}
      </View>

      {arcs
        .filter((a) => a.fraction >= 0.08)
        .map((a) => {
          const mid = ((a.start + a.len / 2) / CIRC) * 2 * Math.PI - Math.PI / 2;
          const radius = R + STROKE / 2 + 24;
          return (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              onPress={() => onSelect(a.id)}
              style={{ position: 'absolute', left: C + radius * Math.cos(mid) - 16, top: C + radius * Math.sin(mid) - 16, opacity: selectedId !== null && selectedId !== a.id ? 0.4 : 1 }}>
              <IconBadge icon={a.icon} color={a.color} size={32} />
            </Pressable>
          );
        })}
    </View>
  );
}
