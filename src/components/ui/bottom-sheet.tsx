import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Colors, Radii } from '@/constants/theme';

const SPRING = { damping: 26, stiffness: 240, mass: 0.9 } as const;
const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 900;

const SheetContext = createContext<{ close: () => void }>({ close: () => router.back() });

/** Animates the sheet away, then pops the route. Use this for Save / Cancel buttons. */
export const useSheetClose = () => useContext(SheetContext).close;

type BottomSheetProps = {
  children: ReactNode;
  /** Fraction of screen height the sheet may use (content scrolls/shrinks beyond it). */
  maxHeightFraction?: number;
};

/**
 * Spring-physics bottom sheet for use as a `transparentModal` route.
 * - Springs up on mount, drag the handle down (or tap the backdrop) to dismiss.
 * - Rides above the system keyboard.
 */
export function BottomSheet({ children, maxHeightFraction = 0.94 }: BottomSheetProps) {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const translateY = useSharedValue(screenHeight);

  useEffect(() => {
    translateY.set(withSpring(0, SPRING));
  }, [translateY]);

  const popRoute = useCallback(() => {
    if (router.canGoBack()) router.back();
  }, []);

  const close = useCallback(() => {
    translateY.set(
      withTiming(screenHeight, { duration: 220 }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(popRoute);
      }),
    );
  }, [popRoute, screenHeight, translateY]);

  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      translateY.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) {
        translateY.set(
          withTiming(screenHeight, { duration: 200 }, (finished) => {
            'worklet';
            if (finished) scheduleOnRN(popRoute);
          }),
        );
      } else {
        translateY.set(withSpring(0, SPRING));
      }
    },
  });

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.get(), [0, screenHeight * 0.6], [1, 0], 'clamp'),
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() - keyboard.height.get() }],
  }));

  return (
    <SheetContext.Provider value={{ close }}>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)' }, backdropStyle]}>
          <Pressable
            accessibilityLabel="Close"
            style={StyleSheet.absoluteFill}
            onPress={() => {
              Haptics.selectionAsync();
              close();
            }}
          />
        </Animated.View>

        <Animated.View
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              maxHeight: screenHeight * maxHeightFraction,
              backgroundColor: Colors.elevated,
              borderTopLeftRadius: Radii.sheet,
              borderTopRightRadius: Radii.sheet,
              borderWidth: 1,
              borderBottomWidth: 0,
              borderColor: Colors.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
            sheetStyle,
          ]}>
          <GestureDetector gesture={pan}>
            <View className="items-center py-3">
              <View className="h-1 w-10 rounded-full bg-border" />
            </View>
          </GestureDetector>
          {children}
        </Animated.View>
      </View>
    </SheetContext.Provider>
  );
}
