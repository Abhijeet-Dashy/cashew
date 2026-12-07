import { useMemo, useState } from 'react';
import { ScrollView, SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TransactionRow } from '@/components/transaction-row';
import { AppText } from '@/components/ui/app-text';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import type { Transaction } from '@/db/schema';
import { dayKey, formatDayLabel } from '@/lib/dates';
import { useBudgetStore } from '@/store/budget-store';

type Filter = 'all' | 'expense' | 'income' | 'transfer' | 'settlement';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
  { value: 'settlement', label: 'Settled' },
];

type Section = { key: number; title: string; data: Transaction[] };

export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const transactions = useBudgetStore((s) => s.transactions);
  const [filter, setFilter] = useState<Filter>('all');

  const sections = useMemo<Section[]>(() => {
    const out: Section[] = [];
    for (const t of transactions) {
      if (filter !== 'all' && t.type !== filter) continue;
      const key = dayKey(t.timestamp);
      const last = out[out.length - 1];
      if (last && last.key === key) last.data.push(t);
      else out.push({ key, title: formatDayLabel(t.timestamp), data: [t] });
    }
    return out;
  }, [transactions, filter]);

  return (
    <View className="flex-1 bg-canvas">
      <SectionList
        sections={sections}
        keyExtractor={(t) => String(t.id)}
        renderItem={({ item }) => <TransactionRow tx={item} />}
        renderSectionHeader={({ section }) => (
          <View className="bg-canvas pb-1 pt-4">
            <AppText variant="label">{section.title}</AppText>
          </View>
        )}
        stickySectionHeadersEnabled
        contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: 140, paddingHorizontal: 20 }}
        ListHeaderComponent={
          <View className="mb-2">
            <AppText variant="title" className="text-3xl">
              Activity
            </AppText>
            <AppText variant="caption" className="mb-4 mt-1">
              Everything you’ve spent, received and moved
            </AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-5" contentContainerClassName="gap-2 px-5">
              {FILTERS.map((f) => (
                <Chip key={f.value} label={f.label} selected={f.value === filter} onPress={() => setFilter(f.value)} />
              ))}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            glyph="↕"
            title={filter === 'all' ? 'Nothing here yet' : 'Nothing in this view'}
            message={
              filter === 'all'
                ? 'Tap + to log your first expense. It will show up here, newest first.'
                : 'Try another filter, or log something new with +.'
            }
          />
        }
      />
    </View>
  );
}
