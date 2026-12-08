import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useKeyboardInset } from '@/hooks/use-keyboard';

/**
 * A full screen whose content ends where the keyboard begins. The measured view must reach the
 * screen edges, so pass the top inset here instead of padding a parent.
 */
export function KeyboardSafeView({ children, topInset = 0 }: { children: ReactNode; topInset?: number }) {
  const { inset, onLayout } = useKeyboardInset();
  const padding = useAnimatedStyle(() => ({ paddingBottom: inset.get() }));
  return (
    <View style={styles.fill} onLayout={onLayout}>
      <Animated.View style={[styles.fill, { paddingTop: topInset }, padding]}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
