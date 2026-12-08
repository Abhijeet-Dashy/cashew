import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { PersonAvatar } from '@/components/person-avatar';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';
import { Colors } from '@/constants/theme';
import { formatWhen } from '@/lib/dates';
import { settlementFlow } from '@/lib/ledger';
import { formatINR } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';
import { useLookups } from '@/store/lookups';
import { usePeopleSummary } from '@/store/people';

type TimelineItem =
  | { kind: 'entry'; ts: number; key: string; entryId: number }
  | { kind: 'settlement'; ts: number; key: string; settlementId: number };

export default function PersonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const personId = Number(id);
  const lookups = useLookups();

  const { list } = usePeopleSummary();
  const summary = list.find((s) => s.person.id === personId);
  const ledger = useBudgetStore((s) => s.ledgerEntries);
  const allSettlements = useBudgetStore((s) => s.settlements);
  const transactions = useBudgetStore((s) => s.transactions);

  const timeline = useMemo<TimelineItem[]>(() => {
    const txById = new Map(transactions.map((t) => [t.id, t]));
    const items: TimelineItem[] = [];
    for (const e of ledger) {
      if (e.personId !== personId) continue;
      items.push({ kind: 'entry', ts: txById.get(e.transactionId)?.timestamp ?? e.createdAt, key: `e${e.id}`, entryId: e.id });
    }
    for (const s of allSettlements) {
      if (s.personId !== personId) continue;
      items.push({ kind: 'settlement', ts: s.timestamp, key: `s${s.id}`, settlementId: s.id });
    }
    return items.sort((a, b) => b.ts - a.ts);
  }, [ledger, allSettlements, transactions, personId]);

  if (!summary) {
    return (
      <Screen>
        <EmptyState glyph="?" title="Couldn’t find them" message="This person may have been removed." actionLabel="Back" onAction={() => router.back()} />
      </Screen>
    );
  }

  const { person, balance } = summary;
  const headline =
    balance.net > 0 ? { text: 'Owes you', tone: 'inflow' as const, amount: balance.net }
    : balance.net < 0 ? { text: 'You owe', tone: 'outflow' as const, amount: -balance.net }
    : { text: 'Settled up', tone: 'neutral' as const, amount: 0 };
  const hasOpen = balance.owesYou > 0 || balance.youOwe > 0;
  const bothSides = balance.owesYou > 0 && balance.youOwe > 0;

  // Person-level: settles the NET balance (opposing entries offset first).
  const settleNet = () => router.push({ pathname: '/settle', params: { personId: String(person.id) } });
  // Entry-level: just this one entry.
  const settleEntry = (entryId: number) => router.push({ pathname: '/settle', params: { personId: String(person.id), entryId: String(entryId) } });

  return (
    <Screen>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={12} className="mb-4 h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
        <MaterialCommunityIcons name="chevron-left" size={20} color={Colors.ink} />
      </Pressable>

      <View className="mb-6 items-center">
        <PersonAvatar name={person.name} id={person.id} size={64} />
        <AppText className="mt-3 font-semibold text-xl">{person.name}</AppText>
        <AppText variant="label" className="mt-4">
          {headline.text}
        </AppText>
        <Amount paise={headline.amount} variant="hero" tone={headline.tone} />
      </View>

      {hasOpen ? (
        <View className="mb-8">
          <Button
            label={
              balance.net === 0
                ? 'Clear evened-out entries'
                : bothSides
                  ? `Settle net balance · ${formatINR(Math.abs(balance.net))}`
                  : balance.net > 0
                    ? `${person.name} paid me · ${formatINR(balance.net)}`
                    : `I paid ${person.name} · ${formatINR(-balance.net)}`
            }
            onPress={() => settleNet()}
          />
          {bothSides ? (
            <AppText variant="caption" className="mt-2 text-center">
              {formatINR(balance.owesYou)} they owe you and {formatINR(balance.youOwe)} you owe them cancel each other first.
            </AppText>
          ) : null}
        </View>
      ) : null}

      <AppText variant="label" className="mb-3">
        History
      </AppText>
      {timeline.length === 0 ? (
        <AppText variant="caption">Nothing yet.</AppText>
      ) : (
        <View className="gap-3">
          {timeline.map((item) => {
            if (item.kind === 'settlement') {
              const s = allSettlements.find((x) => x.id === item.settlementId);
              const entry = ledger.find((e) => e.id === s?.ledgerEntryId);
              if (!s || !entry) return null;
              // An offset moves no cash. It is stored on both entries involved, so show it once.
              if (settlementFlow(s.accountBalanceBefore, s.accountBalanceAfter) === 'even') {
                if (entry.direction !== 'lent') return null;
                return (
                  <Card key={item.key} className="flex-row items-center gap-3 py-4">
                    <MaterialCommunityIcons name="swap-horizontal" size={22} color={Colors.muted} />
                    <View className="flex-1">
                      <AppText className="font-semibold text-sm">Evened out</AppText>
                      <AppText variant="caption">
                        Cancelled against what you owed{lookups.category(s.categoryId) ? ` · ${lookups.category(s.categoryId)?.name} credited` : ''} · {formatWhen(s.timestamp)}
                      </AppText>
                    </View>
                    <Amount paise={s.amount} tone="neutral" className="font-semibold" />
                  </Card>
                );
              }
              const received = entry.direction === 'lent';
              return (
                <Card key={item.key} className="flex-row items-center gap-3 py-4">
                  <MaterialCommunityIcons name="check-circle-outline" size={22} color={received ? Colors.inflow : Colors.muted} />
                  <View className="flex-1">
                    <AppText className="font-semibold text-sm">{received ? 'Paid you back' : 'You paid back'}</AppText>
                    <AppText variant="caption">
                      {received ? 'into' : 'from'} {lookups.account(s.accountId)?.name ?? 'account'} · {formatWhen(s.timestamp)}
                    </AppText>
                  </View>
                  <Amount paise={received ? s.amount : -s.amount} tone={received ? 'inflow' : 'neutral'} signed className="font-semibold" />
                </Card>
              );
            }

            const e = ledger.find((x) => x.id === item.entryId);
            if (!e) return null;
            const tx = transactions.find((t) => t.id === e.transactionId);
            const lent = e.direction === 'lent';
            const category = lookups.category(e.originCategoryId);
            const open = e.remainingAmount > 0;
            return (
              <Card key={item.key}>
                <View className="mb-2 flex-row items-start justify-between">
                  <View className="mr-3 flex-1">
                    <AppText className="font-semibold" numberOfLines={1}>
                      {tx?.title ?? 'Expense'}
                    </AppText>
                    <AppText variant="caption">
                      {lent ? `You paid ${formatINR(tx?.amount ?? 0)}` : `${person.name} paid your share`}
                      {category ? ` · ${category.name}` : ''} · {formatWhen(item.ts)}
                    </AppText>
                  </View>
                  <View className="items-end">
                    <Amount paise={e.originalAmount} tone={lent ? 'inflow' : 'outflow'} className="font-semibold" />
                    <AppText variant="caption">{lent ? 'their share' : 'you owe'}</AppText>
                  </View>
                </View>
                <View className="flex-row items-center justify-between border-t border-border pt-3">
                  <AppText variant="caption" className={e.status === 'settled' ? 'text-inflow' : ''}>
                    {e.status === 'settled' ? 'Settled' : `${formatINR(e.remainingAmount)} of ${formatINR(e.originalAmount)} left`}
                  </AppText>
                  {open ? (
                    <Pressable accessibilityRole="button" onPress={() => settleEntry(e.id)} hitSlop={8} className="active:opacity-60">
                      <AppText variant="caption" className="font-semibold text-ink">
                        {lent ? 'Mark paid' : 'Pay back'}
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
