import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { AppText } from './app-text';

type ChipProps = {
  label: string;
  selected?: boolean;
  onPress: () => void;
  /** Pastel dot shown before the label (bucket colour). */
  dotColor?: string;
  /** Muted trailing text, e.g. a balance. */
  trailing?: ReactNode;
};

/** Selectable pill used for buckets, accounts and options. */
export function Chip({ label, selected, onPress, dotColor, trailing }: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      className={`h-11 flex-row items-center gap-2 rounded-full border px-4 active:opacity-70 ${
        selected ? 'border-ink bg-ink' : 'border-border bg-surface'
      }`}>
      {dotColor ? <View style={{ backgroundColor: dotColor }} className="h-2.5 w-2.5 rounded-full" /> : null}
      <AppText className={`font-semibold text-sm ${selected ? 'text-canvas' : 'text-ink'}`}>{label}</AppText>
      {trailing}
    </Pressable>
  );
}
