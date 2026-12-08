import { triggerHaptic } from '@/lib/haptics';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { PRESS_SCALE } from '@/constants/motion';

import { AppText } from './app-text';
import { PressScale } from './press-scale';

type ChipProps = {
  label: string;
  selected?: boolean;
  onPress: () => void;
  /** Pastel dot shown before the label (category colour). */
  dotColor?: string;
  /** Muted trailing text, e.g. a balance. */
  trailing?: ReactNode;
};

/** Selectable pill used for categories, accounts and options. */
export function Chip({ label, selected, onPress, dotColor, trailing }: ChipProps) {
  return (
    <PressScale
      scaleTo={PRESS_SCALE.control}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={() => {
        triggerHaptic('selection');
        onPress();
      }}
      className={`h-11 flex-row items-center gap-2 rounded-full border px-4 active:opacity-70 ${
        selected ? 'border-surfaceInverse bg-surfaceInverse' : 'border-border bg-surface'
      }`}>
      {dotColor ? <View style={{ backgroundColor: dotColor }} className="h-2.5 w-2.5 rounded-full" /> : null}
      <AppText className={`font-semibold text-sm ${selected ? 'text-textOnInverse' : 'text-ink'}`}>{label}</AppText>
      {trailing}
    </PressScale>
  );
}
