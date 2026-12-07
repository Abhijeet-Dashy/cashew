import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeOut, SlideInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Amount } from '@/components/ui/amount';
import { impactRows } from '@/lib/impact';
import { useBudgetStore } from '@/store/budget-store';
import { useLookups } from '@/store/lookups';

import { ImpactLines } from './impact-lines';

const VISIBLE_MS = 3800;

const HEADLINE = {
  expense: 'Spent',
  income: 'Received',
  transfer: 'Moved',
  settlement: 'Settled',
} as const;

/**
 * Non-blocking Before → After summary shown after saving. Lives at the app root so it
 * survives the Quick Add sheet closing. Tap to open the full detail; it fades on its own.
 */
export function ImpactToast() {
  const insets = useSafeAreaInsets();
  const txId = useBudgetStore((s) => s.impactTxId);
  const tx = useBudgetStore((s) =>
    s.impactTxId === null ? undefined : s.transactions.find((t) => t.id === s.impactTxId),
  );
  const dismiss = useBudgetStore((s) => s.dismissImpact);
  const { names } = useLookups();

  useEffect(() => {
    if (txId === null) return;
    const timer = setTimeout(dismiss, VISIBLE_MS);
    return () => clearTimeout(timer); // a newer save restarts the clock
  }, [txId, dismiss]);

  // The container stays mounted so the card's exit animation can play.
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, zIndex: 100 }}>
      {tx ? (
        <Animated.View key={tx.id} entering={SlideInUp.springify().damping(18)} exiting={FadeOut.duration(200)}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View transaction details"
            onPress={() => {
              dismiss();
              router.push({ pathname: '/transaction/[id]', params: { id: String(tx.id) } });
            }}
            className="rounded-card border border-border bg-elevated p-4">
            <View className="mb-3 flex-row items-center justify-between">
              <AppText className="mr-3 flex-1 font-semibold" numberOfLines={1}>
                {tx.type === 'settlement' ? tx.title : tx.type === 'expense' && tx.accountId === null ? `Owed · ${tx.title}` : `${HEADLINE[tx.type]} · ${tx.title}`}
              </AppText>
              <Amount paise={tx.amount} className="font-semibold" />
            </View>
            {tx.type === 'expense' && tx.accountId === null ? (
              <AppText variant="caption">Logged as owed — nothing is deducted until you pay it back.</AppText>
            ) : (
              <ImpactLines rows={impactRows(tx, names)} />
            )}
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}
