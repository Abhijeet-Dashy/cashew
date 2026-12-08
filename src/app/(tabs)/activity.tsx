import { triggerHaptic } from '@/lib/haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, FlatList, type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EdgeScrims } from '@/components/edge-scrims';
import { SettingsButton } from '@/components/settings-button';
import { MonthStrip } from '@/components/month-strip';
import { MonthSummaryBar } from '@/components/month-summary-bar';
import { TransactionRow } from '@/components/transaction-row';
import { AppText } from '@/components/ui/app-text';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { Typography } from '@/constants/typography';
import type { Transaction } from '@/db/schema';
import {
  type ActivityFilter,
  type DaySection,
  type MonthId,
  applyFilter,
  bucketByMonth,
  groupByDay,
  monthIdOf,
  monthName,
  monthRange,
  summarize,
} from '@/lib/activity-months';
import { formatINR } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';
import { useNow } from '@/store/use-now';

const FILTERS: { value: ActivityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
  { value: 'settlement', label: 'Settled' },
];

const EMPTY: Transaction[] = [];

/** One month's transactions, grouped by day with each day's net cash on the header. */
function MonthPage({ month, txs, filter, width, height }: { month: MonthId; txs: Transaction[]; filter: ActivityFilter; width: number; height: number }) {
  const sections = useMemo(() => groupByDay(applyFilter(txs, filter)), [txs, filter]);
  const monthEmpty = txs.length === 0;

  return (
    <View style={{ width, height }}>
      <SectionList<Transaction, DaySection<Transaction>>
        sections={sections}
        keyExtractor={(t) => String(t.id)}
        renderItem={({ item }) => <TransactionRow tx={item} />}
        renderSectionHeader={({ section }) => (
          <View className="flex-row items-center justify-between bg-canvas pb-1 pt-4">
            <AppText variant="meta" className="uppercase">{section.title}</AppText>
            {section.hasCash ? (
              <AppText variant="caption" style={Typography.figure}>
                {formatINR(section.net, { sign: true })}
              </AppText>
            ) : null}
          </View>
        )}
        stickySectionHeadersEnabled
        nestedScrollEnabled
        contentContainerStyle={{ paddingBottom: 140, paddingHorizontal: 20 }}
        ListEmptyComponent={
          <EmptyState
            glyph="↕"
            title={monthEmpty ? `Nothing in ${monthName(month)}` : 'Nothing in this view'}
            message={
              monthEmpty
                ? 'No spending, income or transfers were logged this month.'
                : 'No transactions match this filter this month. Try another one.'
            }
          />
        }
      />
    </View>
  );
}

export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const transactions = useBudgetStore((s) => s.transactions);
  const now = useNow();
  const [filter, setFilter] = useState<ActivityFilter>('all');

  const currentMonth = monthIdOf(now.getFullYear(), now.getMonth());
  // keyed on the month (not the ticking clock) so the range only rebuilds when it can change
  const months = useMemo(() => monthRange(transactions, new Date(now.getFullYear(), now.getMonth(), 1)), [transactions, currentMonth]); // eslint-disable-line react-hooks/exhaustive-deps
  const byMonth = useMemo(() => bucketByMonth(transactions), [transactions]);

  // The active month is kept by id (not index) so the range growing at the start can't change it.
  const [activeMonth, setActiveMonth] = useState<MonthId>(currentMonth);
  const activeIndex = Math.max(0, months.indexOf(activeMonth));
  const summary = useMemo(() => summarize(byMonth.get(activeMonth) ?? EMPTY), [byMonth, activeMonth]);

  const pagerRef = useRef<FlatList<MonthId>>(null);
  const [pager, setPager] = useState<{ width: number; height: number } | null>(null);
  const [initialIndex] = useState(activeIndex); // the pager opens on the current month, once

  const onPagerLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setPager((p) => (p && p.width === width && p.height === height ? p : { width, height }));
  };

  // If months are added in front (a backdated transaction), re-seat the pager on the active month.
  const firstMonth = months[0];
  useEffect(() => {
    if (pager) pagerRef.current?.scrollToOffset({ offset: pager.width * activeIndex, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a shifted range or resize should re-seat
  }, [firstMonth, pager?.width]);

  /** Tapping a month tab: scroll the pager there (jump if it's far, so no blank pages whizz by). */
  const selectIndex = (index: number) => {
    const id = months[index];
    if (id === undefined || id === activeMonth) return;
    triggerHaptic('selection');
    setActiveMonth(id);
    pagerRef.current?.scrollToOffset({ offset: (pager?.width ?? 0) * index, animated: Math.abs(index - activeIndex) <= 1 });
  };

  /** Swiping the pager: the strip follows (it re-centres whenever the active month changes). */
  const onPagerSettled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!pager) return;
    const index = Math.min(months.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / pager.width)));
    const id = months[index];
    if (id === undefined || id === activeMonth) return;
    triggerHaptic('selection');
    setActiveMonth(id);
  };

  return (
    <View className="flex-1 bg-canvas">
      <View style={{ paddingTop: insets.top + 16 }}>
        <View className="flex-row items-start justify-between px-5">
          <View className="flex-1">
            <AppText variant="title" className="text-3xl">
              Activity
            </AppText>
            <AppText variant="caption" className="mt-1">
              Everything you’ve spent, received and moved
            </AppText>
          </View>
          <SettingsButton />
        </View>

        <View className="mt-3">
          <MonthStrip months={months} activeIndex={activeIndex} currentYear={now.getFullYear()} onSelect={selectIndex} />
        </View>

        <View className="mt-3 px-5">
          <MonthSummaryBar summary={summary} />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3 grow-0" contentContainerClassName="gap-2 px-5">
          {FILTERS.map((f) => (
            <Chip key={f.value} label={f.label} selected={f.value === filter} onPress={() => setFilter(f.value)} />
          ))}
        </ScrollView>
      </View>

      <View className="flex-1" onLayout={onPagerLayout}>
        {pager ? (
          <FlatList
            ref={pagerRef}
            data={months}
            extraData={filter}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            windowSize={3}
            initialNumToRender={1}
            maxToRenderPerBatch={1}
            initialScrollIndex={initialIndex}
            getItemLayout={(_, index) => ({ length: pager.width, offset: pager.width * index, index })}
            keyExtractor={(id) => String(id)}
            onMomentumScrollEnd={onPagerSettled}
            renderItem={({ item }) => (
              <MonthPage month={item} txs={byMonth.get(item) ?? EMPTY} filter={filter} width={pager.width} height={pager.height} />
            )}
          />
        ) : null}
      </View>

      <EdgeScrims top={false} />
    </View>
  );
}
