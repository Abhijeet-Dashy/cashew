import * as Haptics from 'expo-haptics';
import { Pressable, View } from 'react-native';

import { AppText } from './app-text';

type SegmentedControlProps<T extends string> = {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
};

export function SegmentedControl<T extends string>({ options, value, onChange }: SegmentedControlProps<T>) {
  return (
    <View className="flex-row rounded-full border border-border bg-surface p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                Haptics.selectionAsync();
                onChange(o.value);
              }
            }}
            className={`h-9 flex-1 items-center justify-center rounded-full ${active ? 'bg-elevated border border-border' : ''}`}>
            <AppText className={`font-semibold text-sm ${active ? 'text-ink' : 'text-muted'}`}>{o.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
