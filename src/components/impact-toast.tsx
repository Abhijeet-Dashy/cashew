import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/ui/app-text';
import { Amount } from '@/components/ui/amount';
import { SPRING_SNAPPY, SPRING_TOAST, TIMING_EXIT } from '@/constants/motion';
import { triggerHaptic } from '@/lib/haptics';
import { impactRows } from '@/lib/impact';
import { useBudgetStore } from '@/store/budget-store';
import { useLookups } from '@/store/lookups';

import { ImpactLines } from './impact-lines';

const VISIBLE_MS = 3800;
const RISE = 24;
const SWIPE_DISTANCE = 30;
const SWIPE_VELOCITY = 500;

const HEADLINE = {
  expense: 'Spent',
  income: 'Received',
  transfer: 'Moved',
  settlement: 'Settled',
} as const;

/**
 * Non-blocking Before → After summary shown after saving. Lives at the app root so it
 * survives the Quick Add sheet closing. Tap to open the full detail, swipe up to dismiss,
 * or leave it and it goes on its own.
 */
export function ImpactToast() {
  const insets = useSafeAreaInsets();
  const txId = useBudgetStore((s) => s.impactTxId);
  const tx = useBudgetStore((s) =>
    s.impactTxId === null ? undefined : s.transactions.find((t) => t.id === s.impactTxId),
  );
  const dismiss = useBudgetStore((s) => s.dismissImpact);
  const { names } = useLookups();

  // There is only ever one card. A newer save swaps its contents in place, and it keeps
  // showing the last one while it animates out.
  const [shown, setShown] = useState(tx);
  if (tx && tx !== shown) setShown(tx);
  const clear = useCallback(() => setShown(undefined), []);

  const progress = useSharedValue(0);
  const drag = useSharedValue(0);

  useEffect(() => {
    if (txId === null) {
      progress.set(
        withTiming(0, TIMING_EXIT, (finished) => {
          'worklet';
          if (finished) scheduleOnRN(clear);
        }),
      );
      return;
    }
    drag.set(0);
    progress.set(withSpring(1, SPRING_TOAST));
    const timer = setTimeout(dismiss, VISIBLE_MS);
    return () => clearTimeout(timer); // a newer save restarts the clock
  }, [txId, dismiss, progress, drag, clear]);

  const swipeAway = useCallback(() => {
    triggerHaptic('selection');
    dismiss();
  }, [dismiss]);

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onUpdate: (e) => {
      'worklet';
      drag.set(Math.min(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY < -SWIPE_DISTANCE || e.velocityY < -SWIPE_VELOCITY) scheduleOnRN(swipeAway);
      else drag.set(withSpring(0, SPRING_SNAPPY));
    },
  });

  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: Math.min(1, Math.max(0, p)),
      transform: [{ translateY: (p - 1) * RISE + drag.get() }, { scale: 0.96 + 0.04 * p }],
    };
  });

  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, zIndex: 100 }}>
      {shown ? (
        <GestureDetector gesture={pan}>
          <Animated.View pointerEvents={txId === null ? 'none' : 'auto'} style={style}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View transaction details"
              onPress={() => {
                triggerHaptic('selection');
                dismiss();
                router.push({ pathname: '/transaction/[id]', params: { id: String(shown.id) } });
              }}
              className="rounded-card border border-border bg-elevated p-4">
              <View className="mb-3 flex-row items-center justify-between">
                <AppText className="mr-3 flex-1 font-semibold" numberOfLines={1}>
                  {shown.type === 'settlement' ? shown.title : shown.type === 'expense' && shown.accountId === null ? `Owed · ${shown.title}` : `${HEADLINE[shown.type]} · ${shown.title}`}
                </AppText>
                <Amount paise={shown.amount} className="font-semibold" />
              </View>
              {shown.type === 'expense' && shown.accountId === null ? (
                <AppText variant="caption">Logged as owed — nothing is deducted until you pay it back.</AppText>
              ) : (
                <ImpactLines rows={impactRows(shown, names)} />
              )}
            </Pressable>
          </Animated.View>
        </GestureDetector>
      ) : null}
    </View>
  );
}
