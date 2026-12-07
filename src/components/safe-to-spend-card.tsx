import { View } from 'react-native';

import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { safeToSpend } from '@/lib/safe-to-spend';
import { useBudgetStore } from '@/store/budget-store';
import { useNow } from '@/store/use-now';

/** "Safe this week" and a daily limit, from what's still unspent in each bucket. */
export function SafeToSpendCard() {
  const accounts = useBudgetStore((s) => s.accounts);
  const buckets = useBudgetStore((s) => s.buckets);
  const now = useNow();
  if (buckets.length === 0) return null;

  const cash = accounts.reduce((sum, a) => sum + a.balance, 0);
  const safe = safeToSpend(buckets, cash, now);

  return (
    <Card raised className="mb-8">
      <View className="flex-row items-end justify-between">
        <View className="flex-1">
          <AppText variant="label" className="mb-2">
            Safe this week
          </AppText>
          <Amount paise={safe.week} variant="hero" tone={safe.week > 0 ? 'inflow' : 'neutral'} />
        </View>
        <View className="items-end pb-1">
          <AppText variant="label" className="mb-2">
            Per day
          </AppText>
          <Amount paise={safe.daily} variant="title" />
        </View>
      </View>
      {safe.limitedByCash ? (
        <AppText variant="caption" className="mt-3">
          Limited by the money in your accounts, not your budgets.
        </AppText>
      ) : safe.overspent > 0 ? (
        <AppText variant="caption" className="mt-3">
          Overspent buckets aren’t counted as room for the others.
        </AppText>
      ) : null}
    </Card>
  );
}
