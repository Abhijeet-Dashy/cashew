import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Colors } from '@/constants/theme';
import type { IconName } from '@/constants/icons';

type TabItemProps = Pick<TabTriggerSlotProps, 'isFocused' | 'onPress' | 'onLongPress' | 'testID'> & {
  ref?: ComponentProps<typeof Pressable>['ref'];
  label: string;
  icon: IconName;
  iconActive: IconName;
};

/** One tab: icon + label, brightening when focused. Receives `isFocused` from TabTrigger. */
function TabItem({ label, icon, iconActive, isFocused, onPress, onLongPress, ref, testID }: TabItemProps) {
  return (
    <Pressable
      ref={ref}
      testID={testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      accessibilityLabel={label}
      onLongPress={onLongPress}
      onPress={(e) => {
        if (!isFocused) Haptics.selectionAsync();
        onPress?.(e);
      }}
      className="flex-1 items-center justify-center gap-1 py-2">
      <Ionicons name={isFocused ? iconActive : icon} size={22} color={isFocused ? Colors.ink : Colors.muted} />
      <AppText className={`font-medium text-[11px] ${isFocused ? 'text-ink' : 'text-muted'}`}>{label}</AppText>
    </Pressable>
  );
}

/** The tactile quick-add trigger that sits in the middle of the bar. */
function AddButton() {
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <View className="w-20 items-center justify-center">
      <Animated.View style={style}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add transaction"
          onPressIn={() => {
            scale.set(withSpring(0.9, { damping: 15, stiffness: 400 }));
          }}
          onPressOut={() => {
            scale.set(withSpring(1, { damping: 12, stiffness: 300 }));
          }}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            router.push('/quick-add');
          }}
          className="h-14 w-14 items-center justify-center rounded-full bg-ink">
          <Ionicons name="add" size={30} color={Colors.canvas} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** Style for the floating pill that holds the tabs. */
export function useFloatingBarStyle() {
  const insets = useSafeAreaInsets();
  return {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: Math.max(insets.bottom, 12),
    height: 68,
    alignItems: 'center',
    paddingHorizontal: 8,
    borderRadius: 34,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  } as const;
}

export { AddButton, TabItem };
