import { View } from 'react-native';

import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { accountItems, allowanceItems, safeToSpend } from '@/lib/safe-to-spend';
import { useBudgetStore } from '@/store/budget-store';
import { useSettingsStore } from '@/store/settings';
import { useNow } from '@/store/use-now';

/** "Safe this week" and a daily limit, from what's still unspent in each category. */
export function SafeToSpendCard() {
  const accounts = useBudgetStore((s) => s.accounts);
  const categories = useBudgetStore((s) => s.categories);
  const resetDay = useSettingsStore((s) => s.settings.cycleResetDay);
  const now = useNow();

  const cash = accounts.reduce((sum, a) => sum + a.balance, 0);
  const safe = safeToSpend(allowanceItems(categories), accountItems(accounts, resetDay), cash, now);

  // Nothing has a limit yet, so there is nothing to calculate: say how to turn it on.
  if (!safe.hasLimits) {
    return (
      <Card className="mb-8">
        <AppText variant="label" className="mb-2">
          Safe to spend
        </AppText>
        <AppText variant="caption">
          Set a monthly limit on a category or an account and we’ll tell you how much is safe to spend each day.
        </AppText>
      </Card>
    );
  }

  return (
    <Card raised className="mb-8">
      <View className="flex-row items-end justify-between">
        <View className="flex-1 pr-3">
          <AppText variant="label" className="mb-2">
            Safe this week
          </AppText>
          {/* one step down from the total balance: it shares its row with the daily figure */}
          <Amount paise={safe.week} variant="hero" tone={safe.week > 0 ? 'inflow' : 'neutral'} className="text-4xl" style={{ lineHeight: 46 }} />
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
          Overspent categories aren’t counted as room for the others.
        </AppText>
      ) : null}
    </Card>
  );
}
