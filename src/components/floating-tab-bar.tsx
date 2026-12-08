/**
 * The two-piece floating dock: a pill holding the four tabs, and a detached circular Quick Add.
 *
 * Expo Router only finds `<TabTrigger>`s that sit directly under `<TabList>`, so the pill can't
 * wrap them. `DockPill` is painted behind them instead, and the spacing below keeps them inside it.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import type { IconName } from '@/constants/icons';
import { LAYOUT_SNAPPY, PRESS_SCALE, SPRING_SNAPPY, TIMING_EXIT, TIMING_FAST } from '@/constants/motion';
import { Colors } from '@/constants/theme';
import { dockSlotWidths } from '@/lib/dock';
import { triggerHaptic } from '@/lib/haptics';
import { dockTint } from '@/lib/settings';
import { useSettingsStore } from '@/store/settings';

const DOCK_HEIGHT = 60;
const ADD_SIZE = 58;
const GAP = 10;
const PILL_PADDING = 6;
const SIDE_MARGIN = 16;
/** Everything in the dock's row that isn't a tab: screen margins, left padding, and the "+" with its gap. */
const NOT_TABS = 2 * SIDE_MARGIN + PILL_PADDING + (PILL_PADDING + GAP) + ADD_SIZE;

const PILL_FILL = '#121216';
const PILL_BORDER = '#26262E';
const IDLE_ICON = '#8E8E98';

type TabItemProps = Pick<TabTriggerSlotProps, 'isFocused' | 'onPress' | 'onLongPress' | 'testID'> & {
  ref?: ComponentProps<typeof Pressable>['ref'];
  label: string;
  icon: IconName;
  iconActive: IconName;
};

/** One tab. Inactive: just the icon. Active: it springs open into a tinted capsule with its label. */
function TabItem({ label, icon, iconActive, isFocused, onPress, onLongPress, ref, testID }: TabItemProps) {
  const tint = dockTint(useSettingsStore((s) => s.settings.accentColor));
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const widths = dockSlotWidths(useWindowDimensions().width - NOT_TABS);
  return (
    // The slot owns the capsule's shape and clips to it, so the tint and label are revealed as it grows.
    <Animated.View layout={LAYOUT_SNAPPY} style={[styles.slot, { width: isFocused ? widths.active : widths.idle }]}>
      {isFocused ? (
        <Animated.View
          pointerEvents="none"
          entering={FadeIn.duration(TIMING_FAST.duration)}
          exiting={FadeOut.duration(TIMING_EXIT.duration)}
          style={[StyleSheet.absoluteFill, { backgroundColor: tint }]}
        />
      ) : null}
      <Pressable
        ref={ref}
        testID={testID}
        accessibilityRole="tab"
        accessibilityState={{ selected: !!isFocused }}
        accessibilityLabel={label}
        onLongPress={onLongPress}
        onPressIn={() => {
          scale.set(withSpring(PRESS_SCALE.tab, SPRING_SNAPPY));
        }}
        onPressOut={() => {
          scale.set(withSpring(1, SPRING_SNAPPY));
        }}
        onPress={(e) => {
          if (!isFocused) triggerHaptic('selection');
          onPress?.(e);
        }}
        style={styles.capsule}>
        <Animated.View style={[styles.content, pressStyle]}>
          <MaterialCommunityIcons name={isFocused ? iconActive : icon} size={20} color={isFocused ? Colors.textOnInverse : IDLE_ICON} />
          {isFocused ? (
            <Animated.View entering={FadeIn.duration(TIMING_FAST.duration).delay(60)} style={styles.labelWrap}>
              <AppText numberOfLines={1} className="font-semibold text-xs text-textOnInverse">
                {label}
              </AppText>
            </Animated.View>
          ) : null}
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

/** The capsule behind the four tabs. */
function DockPill() {
  return <View pointerEvents="none" style={styles.pill} />;
}

/** The detached quick-add button: dips and gives its "+" a quarter turn under the finger. */
function AddButton() {
  const press = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 - (1 - PRESS_SCALE.fab) * press.get() }] }));
  const plusStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${90 * press.get()}deg` }] }));

  return (
    <Animated.View style={[styles.addWrap, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add transaction"
        onPressIn={() => {
          press.set(withSpring(1, SPRING_SNAPPY));
        }}
        onPressOut={() => {
          press.set(withSpring(0, SPRING_SNAPPY));
        }}
        onPress={() => {
          triggerHaptic('medium');
          router.push('/quick-add');
        }}
        style={[styles.add, { backgroundColor: '#F5F5F5' }]}>
        <Animated.View style={plusStyle}>
          <MaterialCommunityIcons name="plus" size={30} color={Colors.textOnInverse} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

/** Where the dock floats: above the bottom safe-area inset. */
export function useDockStyle() {
  const insets = useSafeAreaInsets();
  return {
    position: 'absolute',
    left: SIDE_MARGIN,
    right: SIDE_MARGIN,
    bottom: Math.max(insets.bottom, 12),
    height: DOCK_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingLeft: PILL_PADDING,
  } as const;
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    left: 0,
    right: ADD_SIZE + GAP,
    top: 0,
    bottom: 0,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PILL_BORDER,
    backgroundColor: PILL_FILL,
  },
  slot: { height: DOCK_HEIGHT - 2 * PILL_PADDING, borderRadius: 999, overflow: 'hidden' },
  capsule: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  content: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' },
  labelWrap: { flexShrink: 1 },
  addWrap: { marginLeft: PILL_PADDING + GAP, width: ADD_SIZE, height: ADD_SIZE },
  add: {
    width: ADD_SIZE,
    height: ADD_SIZE,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    boxShadow: '0px 6px 16px rgba(0, 0, 0, 0.45)',
  },
});

export { AddButton, DockPill, TabItem };
