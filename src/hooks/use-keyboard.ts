/** The single place the app listens to the keyboard. */
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TIMING_FAST } from '@/constants/motion';
import { coveredByKeyboard, keyboardOverlap } from '@/lib/keyboard-inset';

/** The keyboard's reported height, 0 while it is closed. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

export const useKeyboardOpen = () => useKeyboardHeight() > 0;

/**
 * How much of a full-screen container the keyboard covers. Put `onLayout` on that container.
 * `inset` follows it smoothly on the UI thread; use it for padding *inside* the container.
 * Screens underneath the focused one stay still.
 */
export function useKeyboardInset(active = true) {
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reported = useKeyboardHeight();
  // Mounted with the keyboard already up: the first layout may be of a resized window.
  const [seed] = useState(() => (Keyboard.isVisible() ? windowHeight : 0));
  const [layout, setLayout] = useState({ full: seed, current: 0 });

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const current = e.nativeEvent.layout.height;
    setLayout((prev) => ({ current, full: Math.max(prev.full, current) }));
  }, []);

  const overlap =
    active && focused ? keyboardOverlap(coveredByKeyboard(reported, insets.bottom, Platform.OS), layout.full, layout.current) : 0;

  const inset = useSharedValue(0);
  useEffect(() => {
    inset.set(withTiming(overlap, TIMING_FAST));
  }, [overlap, inset]);

  return { inset, onLayout, open: reported > 0 };
}
