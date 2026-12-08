import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { SPRING_SNAPPY } from '@/constants/motion';
import { triggerHaptic } from '@/lib/haptics';

import { AppText } from './app-text';

type SegmentedControlProps<T extends string> = {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
};

export function SegmentedControl<T extends string>({ options, value, onChange }: SegmentedControlProps<T>) {
  const [width, setWidth] = useState(0);
  const segment = options.length > 0 ? width / options.length : 0;
  const index = Math.max(0, options.findIndex((o) => o.value === value));

  // One pill that glides between segments; it jumps into place the first time it is measured.
  const x = useSharedValue(0);
  const placed = useRef(false);
  useEffect(() => {
    if (segment === 0) return;
    x.set(placed.current ? withSpring(index * segment, SPRING_SNAPPY) : index * segment);
    placed.current = true;
  }, [index, segment, x]);
  const pillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  return (
    <View className="rounded-full border border-border bg-surface p-1">
      <View className="flex-row" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {segment > 0 ? (
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: segment }, pillStyle]}>
            <View className="flex-1 rounded-full border border-border bg-elevated" />
          </Animated.View>
        ) : null}
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (!active) {
                  triggerHaptic('selection');
                  onChange(o.value);
                }
              }}
              className="h-9 flex-1 items-center justify-center rounded-full">
              <AppText className={`font-semibold text-sm ${active ? 'text-ink' : 'text-muted'}`}>{o.label}</AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
