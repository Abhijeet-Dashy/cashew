import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { SPRING_SHEET, TIMING_EXIT, TIMING_FAST } from '@/constants/motion';
import { useKeyboardInset } from '@/hooks/use-keyboard';
import { triggerHaptic } from '@/lib/haptics';
import { useTheme } from '@/store/settings';

import { KeyboardSafeScroll } from './KeyboardSafeScroll';

type KeyboardSafeModalProps = {
  visible: boolean;
  /** The user asked to leave: backdrop tap or Android back. */
  onClose: () => void;
  /** The closing animation has finished. */
  onHidden?: () => void;
  children: ReactNode;
};

/**
 * The one centred dialog. It stays centred in whatever is visible between the status bar and the
 * keyboard, and scrolls if that isn't enough. Content mounts on open, so `autoFocus` works each time.
 */
export function KeyboardSafeModal(props: KeyboardSafeModalProps) {
  const [mounted, setMounted] = useState(props.visible);
  if (props.visible && !mounted) setMounted(true);
  const unmount = useCallback(() => setMounted(false), []);
  return mounted ? <Dialog {...props} onExited={unmount} /> : null;
}

function Dialog({ visible, onClose, onHidden, onExited, children }: KeyboardSafeModalProps & { onExited: () => void }) {
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const navigation = useNavigation();
  const keyboard = useKeyboardInset(visible);
  const fade = useSharedValue(0);
  const pop = useSharedValue(0);

  const callbacks = useRef({ onClose, onHidden });
  useEffect(() => {
    callbacks.current = { onClose, onHidden };
  }, [onClose, onHidden]);
  const requestClose = useCallback(() => callbacks.current.onClose(), []);
  const exited = useCallback(() => {
    onExited();
    callbacks.current.onHidden?.();
  }, [onExited]);

  useEffect(() => {
    if (visible) {
      fade.set(withTiming(1, TIMING_FAST));
      pop.set(withSpring(1, SPRING_SHEET));
      return;
    }
    Keyboard.dismiss();
    pop.set(withTiming(0, TIMING_EXIT));
    fade.set(
      withTiming(0, TIMING_EXIT, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(exited);
      }),
    );
  }, [visible, fade, pop, exited]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused()) return false;
      requestClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, navigation, requestClose]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: fade.get() }));
  const frameStyle = useAnimatedStyle(() => ({ paddingBottom: Math.max(keyboard.inset.get(), insets.bottom) + 16 }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: fade.get(),
    transform: [{ scale: 0.96 + 0.04 * pop.get() }, { translateY: 12 * (1 - pop.get()) }],
  }));

  return (
    <View style={StyleSheet.absoluteFill} onLayout={keyboard.onLayout} pointerEvents={visible ? 'box-none' : 'none'} accessibilityViewIsModal>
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

      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.frame, { paddingTop: insets.top + 16 }, frameStyle]}>
        <Animated.View style={[styles.card, { backgroundColor: palette.elevated, borderColor: palette.border }, cardStyle]}>
          <KeyboardSafeScroll style={styles.shrink} contentContainerStyle={styles.content}>
            {children}
          </KeyboardSafeScroll>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.6)' },
  frame: { justifyContent: 'center', paddingHorizontal: 24 },
  card: { flexShrink: 1, borderRadius: 24, borderWidth: 1, overflow: 'hidden' },
  shrink: { flexShrink: 1, flexGrow: 0 },
  content: { padding: 20 },
});
