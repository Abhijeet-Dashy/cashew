import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { BurnAlerts } from '@/components/burn-alerts';
import { BarChart, HBarRow } from '@/components/charts';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';
import { Colors } from '@/constants/theme';
import { cashEvents, cashSummary, dailyCumulativeNet, monthlyNetTrend, spendEvents, spendSummary } from '@/lib/analytics';
import { monthRange } from '@/lib/cycle';
import { OTHER_CATEGORY, rollUpTotals } from '@/lib/stream-detail';
import { accountItems, burnAlerts, categoryItem } from '@/lib/safe-to-spend';
import { EdgeScrims } from '@/components/edge-scrims';
import { SettingsButton } from '@/components/settings-button';
import { useBudgetStore } from '@/store/budget-store';
import { useSettingsStore } from '@/store/settings';
import { useNow } from '@/store/use-now';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function InsightsScreen() {
  const transactions = useBudgetStore((s) => s.transactions);
  const settlements = useBudgetStore((s) => s.settlements);
  const categories = useBudgetStore((s) => s.categories);
  const accounts = useBudgetStore((s) => s.accounts);
  const resetDay = useSettingsStore((s) => s.settings.cycleResetDay);
  const now = useNow();

  const [offset, setOffset] = useState(0); // months back from the current month
  const view = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const year = view.getFullYear();
  const month0 = view.getMonth();
  const isCurrent = offset === 0;

  const model = useMemo(() => {
    const events = spendEvents(transactions, settlements);
    const cash = cashEvents(transactions, settlements);
    const range = monthRange(year, month0);
    const throughDay = isCurrent ? now.getDate() : range.days;
    return {
      range,
      spend: spendSummary(events, range),
      cash: cashSummary(cash, range),
      daily: dailyCumulativeNet(events, range, range.days, throughDay),
      trend: monthlyNetTrend(events, now.getFullYear(), now.getMonth(), 6),
      earliest: Math.min(Infinity, ...transactions.map((t) => t.timestamp)),
    };
  }, [transactions, settlements, year, month0, isCurrent, now]);

  const canGoBack = Number.isFinite(model.earliest) && new Date(model.earliest).getTime() < model.range.start;
  const alerts = isCurrent ? burnAlerts([...categories.map(categoryItem), ...accountItems(accounts, resetDay)], now) : [];
  const hasData = transactions.some((t) => t.type !== 'transfer');

  // Sub-category spend is added into its parent once, so each parent shows its true total.
  const categoryRows = rollUpTotals(model.spend.byCategory, categories)
    .filter((x) => x.total !== 0)
    .map((x) => ({ b: x.category, net: x.total }));
  // Spend whose category was deleted still counts — show it rather than letting the rows undershoot the total.
  if (model.spend.uncategorized !== 0) categoryRows.push({ b: { ...OTHER_CATEGORY, name: 'Uncategorised' }, net: model.spend.uncategorized });
  const maxCategory = Math.max(1, ...categoryRows.map((x) => Math.max(0, x.net)));
  const positiveTotal = categoryRows.reduce((sum, x) => sum + Math.max(0, x.net), 0);

  const accountRows = accounts
    .map((a) => ({ a, flow: model.cash.byAccount.get(a.id) }))
    .filter((x) => x.flow !== undefined);
  const maxFlow = Math.max(1, ...accountRows.flatMap((x) => [x.flow?.in ?? 0, x.flow?.out ?? 0]));

  return (
    <View className="flex-1 bg-canvas">
    <Screen title="Insights" subtitle="How your money is moving">
      <View className="mb-6 flex-row items-center justify-between">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          disabled={!canGoBack}
          onPress={() => setOffset((o) => o + 1)}
          className={`h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70 ${canGoBack ? '' : 'opacity-30'}`}>
          <MaterialCommunityIcons name="chevron-left" size={18} color={Colors.ink} />
        </Pressable>
        <AppText variant="meta" className="text-sm text-ink">
          {MONTHS[month0]} {year}
        </AppText>
        <View className="flex-row gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            disabled={isCurrent}
            onPress={() => setOffset((o) => Math.max(0, o - 1))}
            className={`h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70 ${isCurrent ? 'opacity-30' : ''}`}>
            <MaterialCommunityIcons name="chevron-right" size={18} color={Colors.ink} />
          </Pressable>
          <SettingsButton />
        </View>
      </View>

      {!hasData ? (
        <EmptyState
          glyph="◔"
          title="Not enough to show yet"
          message="Once you've logged a few expenses, trends and budget alerts will show up here."
        />
      ) : (
        <>
          <BurnAlerts alerts={alerts} />

          <Card raised className="mb-6">
            <AppText variant="label" className="mb-2">
              Net spent
            </AppText>
            <Amount paise={model.spend.net} variant="hero" />
            <View className="mt-4 flex-row gap-6">
              <View>
                <AppText variant="caption">Spent</AppText>
                <Amount paise={model.spend.spent} className="font-semibold" />
              </View>
              <View>
                <AppText variant="caption">Paid back to you</AppText>
                <Amount paise={model.spend.creditedBack} tone={model.spend.creditedBack > 0 ? 'inflow' : 'neutral'} className="font-semibold" />
              </View>
            </View>
            <AppText variant="caption" className="mt-3">
              Repayments you receive are credited back. Transfers between your own accounts or categories never count.
            </AppText>
          </Card>

          <AppText variant="label" className="mb-3">
            Spending this month, running total
          </AppText>
          <Card className="mb-6">
            {model.daily.length > 0 ? (
              <BarChart
                values={model.daily}
                labels={model.daily.map((_, i) => (i === 0 || (i + 1) % 5 === 0 || i === model.daily.length - 1 ? String(i + 1) : ''))}
              />
            ) : null}
          </Card>

          <AppText variant="label" className="mb-3">
            Last 6 months
          </AppText>
          <Card className="mb-6">
            <BarChart values={model.trend.map((m) => m.net)} labels={model.trend.map((m) => MONTHS[m.month0] ?? '')} />
          </Card>

          <AppText variant="label" className="mb-3">
            Where it went
          </AppText>
          <Card className="mb-6">
            {categoryRows.length === 0 ? (
              <AppText variant="caption">No spending in {MONTHS[month0]}.</AppText>
            ) : (
              categoryRows.map(({ b, net }) => (
                <HBarRow
                  key={b.id}
                  label={b.name}
                  paise={net}
                  fraction={Math.max(0, net) / maxCategory}
                  color={b.color}
                  note={net > 0 && positiveTotal > 0 ? `${Math.round((net * 100) / positiveTotal)}% of spending` : net < 0 ? 'More paid back than spent' : undefined}
                />
              ))
            )}
          </Card>

          <AppText variant="label" className="mb-3">
            Account cashflow
          </AppText>
          <Card className="mb-6">
            <View className="mb-4 flex-row justify-between">
              <View>
                <AppText variant="caption">Money in</AppText>
                <Amount paise={model.cash.moneyIn} tone={model.cash.moneyIn > 0 ? 'inflow' : 'neutral'} className="font-semibold" />
              </View>
              <View className="items-center">
                <AppText variant="caption">Money out</AppText>
                <Amount paise={model.cash.moneyOut} className="font-semibold" />
              </View>
              <View className="items-end">
                <AppText variant="caption">Net</AppText>
                <Amount paise={model.cash.net} tone={model.cash.net > 0 ? 'inflow' : model.cash.net < 0 ? 'outflow' : 'neutral'} signed className="font-semibold" />
              </View>
            </View>
            {accountRows.length === 0 ? (
              <AppText variant="caption">No money moved in {MONTHS[month0]}.</AppText>
            ) : (
              accountRows.map(({ a, flow }) => (
                <View key={a.id} className="mb-3">
                  <AppText className="mb-1.5 font-medium text-sm">{a.name}</AppText>
                  <View className="mb-1 flex-row items-center gap-2">
                    <View style={{ width: `${((flow?.in ?? 0) / maxFlow) * 70}%`, backgroundColor: Colors.inflow }} className="h-1.5 rounded-full" />
                    <Amount paise={flow?.in ?? 0} variant="caption" />
                  </View>
                  <View className="flex-row items-center gap-2">
                    <View style={{ width: `${((flow?.out ?? 0) / maxFlow) * 70}%`, backgroundColor: Colors.outflow }} className="h-1.5 rounded-full" />
                    <Amount paise={flow?.out ?? 0} variant="caption" />
                  </View>
                </View>
              ))
            )}
            <AppText variant="caption">Transfers between your accounts are left out.</AppText>
          </Card>
        </>
      )}
    </Screen>

    {/* content dissolves into the canvas under the status bar and above the floating dock */}
    <EdgeScrims />
    </View>
  );
}
