import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { SPRING_SHEET, TIMING_EXIT, TIMING_FAST } from '@/constants/motion';
import { Radii } from '@/constants/theme';
import { useKeyboardInset } from '@/hooks/use-keyboard';
import { triggerHaptic } from '@/lib/haptics';
import { useTheme } from '@/store/settings';

import { KeyboardSafeScroll } from './KeyboardSafeScroll';

const DISMISS_DISTANCE = 100;
const DISMISS_VELOCITY = 900;
const TOP_GAP = 8;

type KeyboardSafeSheetProps = {
  visible: boolean;
  /** The user asked to leave: backdrop tap, drag down or Android back. */
  onClose: () => void;
  /** The closing animation has finished. */
  onHidden?: () => void;
  children: ReactNode;
  /** Fraction of the screen height the sheet may use. */
  maxHeightFraction?: number;
  /** Wrap the content in a scroll view. Turn off when the content scrolls itself. */
  scroll?: boolean;
  /** False: already in place on the first frame, riding in with its screen (the backdrop still fades). */
  animateOnMount?: boolean;
  /** Leave on the sheet spring instead of the quick exit, when closing reveals the next step. */
  springExit?: boolean;
};

/**
 * The one bottom sheet. It sits on the bottom edge, or right on top of the keyboard, never grows
 * past the status bar and scrolls instead. Stays mounted; `visible` brings it in and out.
 */
export function KeyboardSafeSheet({
  visible,
  onClose,
  onHidden,
  children,
  maxHeightFraction = 0.88,
  scroll = true,
  animateOnMount = true,
  springExit = false,
}: KeyboardSafeSheetProps) {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const navigation = useNavigation();
  const keyboard = useKeyboardInset(visible);

  // 0 = off screen, 1 = open. The backdrop has its own, quicker fade.
  const progress = useSharedValue(visible && !animateOnMount ? 1 : 0);
  const fade = useSharedValue(0);
  const sheetHeight = useSharedValue(screenHeight);

  const callbacks = useRef({ onClose, onHidden });
  useEffect(() => {
    callbacks.current = { onClose, onHidden };
  }, [onClose, onHidden]);
  const requestClose = useCallback(() => callbacks.current.onClose(), []);
  const notifyHidden = useCallback(() => callbacks.current.onHidden?.(), []);
  const dragClose = useCallback(() => {
    triggerHaptic('selection');
    callbacks.current.onClose();
  }, []);

  const wasVisible = useRef(false);
  useEffect(() => {
    if (visible) {
      wasVisible.current = true;
      fade.set(withTiming(1, TIMING_FAST));
      progress.set(withSpring(1, SPRING_SHEET));
      return;
    }
    if (!wasVisible.current) return;
    wasVisible.current = false;
    Keyboard.dismiss();
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(notifyHidden);
    };
    fade.set(withTiming(0, TIMING_EXIT));
    progress.set(springExit ? withSpring(0, SPRING_SHEET, done) : withTiming(0, TIMING_EXIT, done));
  }, [visible, springExit, fade, progress, notifyHidden]);

  // Android back closes the sheet first, but only while its screen is the one on top.
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused()) return false;
      requestClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, navigation, requestClose]);

  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      const fraction = Math.min(1, Math.max(0, e.translationY / sheetHeight.get()));
      progress.set(1 - fraction);
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) {
        scheduleOnRN(dragClose);
      } else {
        progress.set(withSpring(1, SPRING_SHEET));
      }
    },
  });

  const backdropStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(fade.get(), progress.get())) }));
  const frameStyle = useAnimatedStyle(() => ({ paddingBottom: keyboard.inset.get() }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - Math.min(1, Math.max(0, progress.get()))) * sheetHeight.get() }],
  }));

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={keyboard.onLayout}
      pointerEvents={visible ? 'box-none' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
        <Pressable
          accessibilityLabel="Close"
          style={StyleSheet.absoluteFill}
          onPress={() => {
            triggerHaptic('selection');
            requestClose();
          }}
        />
      </Animated.View>

      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.frame, { paddingTop: insets.top + TOP_GAP }, frameStyle]}>
        <Animated.View
          onLayout={(e) => sheetHeight.set(e.nativeEvent.layout.height)}
          style={[
            styles.sheet,
            { maxHeight: screenHeight * maxHeightFraction, backgroundColor: palette.elevated, borderColor: palette.border },
            sheetStyle,
          ]}>
          <GestureDetector gesture={pan}>
            <View className="items-center py-3">
              <View className="h-1 w-10 rounded-full bg-border" />
            </View>
          </GestureDetector>
          {scroll ? (
            <KeyboardSafeScroll style={styles.shrink} contentContainerStyle={{ paddingBottom: keyboard.open ? 16 : insets.bottom + 16 }}>
              {children}
            </KeyboardSafeScroll>
          ) : (
            <View style={[styles.shrink, { paddingBottom: keyboard.open ? 12 : Math.max(insets.bottom, 16) }]}>{children}</View>
          )}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.6)' },
  frame: { justifyContent: 'flex-end' },
  shrink: { flexShrink: 1, flexGrow: 0 },
  sheet: {
    flexShrink: 1,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
  },
});
