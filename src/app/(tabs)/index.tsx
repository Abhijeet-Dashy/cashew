import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { BurnAlerts } from '@/components/burn-alerts';
import { SafeToSpendCard } from '@/components/safe-to-spend-card';
import { TransactionRow } from '@/components/transaction-row';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { IconBadge } from '@/components/ui/icon-badge';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Screen } from '@/components/ui/screen';
import { Colors } from '@/constants/theme';
import { bucketRemaining } from '@/lib/accounting';
import { burnAlerts } from '@/lib/safe-to-spend';
import { useBudgetStore } from '@/store/budget-store';
import { usePeopleSummary } from '@/store/people';
import { useNow } from '@/store/use-now';

const RECENT_COUNT = 5;

function SectionHeader({ title, actionLabel, onAction }: { title: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View className="mb-3 flex-row items-center justify-between">
      <AppText variant="label">{title}</AppText>
      {actionLabel ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={10} className="active:opacity-60">
          <AppText variant="caption" className="font-medium text-ink">
            {actionLabel}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function HomeScreen() {
  const accounts = useBudgetStore((s) => s.accounts);
  const buckets = useBudgetStore((s) => s.buckets);
  const transactions = useBudgetStore((s) => s.transactions);
  const total = accounts.reduce((sum, a) => sum + a.balance, 0);
  const recent = transactions.slice(0, RECENT_COUNT);
  const { owedToYou, youOwe } = usePeopleSummary();
  const now = useNow();
  const alerts = burnAlerts(buckets, now);

  return (
    <Screen>
      <AppText variant="label" className="mb-2">
        Total in your accounts
      </AppText>
      <Amount paise={total} variant="hero" className="mb-6" />

      <View className="mb-8 flex-row flex-wrap gap-2">
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/quick-add', params: { mode: 'transfer' } })}
          className="h-11 flex-row items-center gap-2 rounded-full border border-border bg-surface px-4 active:opacity-70">
          <Ionicons name="swap-horizontal" size={16} color={Colors.ink} />
          <AppText className="font-semibold text-sm">Move money</AppText>
        </Pressable>
        {owedToYou > 0 || youOwe > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="See who owes what"
            onPress={() => router.navigate('/people')}
            className="h-11 flex-row items-center gap-3 rounded-full border border-border bg-surface px-4 active:opacity-70">
            <AppText variant="caption">
              Owed to you <Amount paise={owedToYou} tone={owedToYou > 0 ? 'inflow' : 'neutral'} variant="caption" className="font-semibold" />
            </AppText>
            <View className="h-4 w-px bg-border" />
            <AppText variant="caption">
              You owe <Amount paise={youOwe} tone={youOwe > 0 ? 'outflow' : 'neutral'} variant="caption" className="font-semibold" />
            </AppText>
          </Pressable>
        ) : null}
      </View>

      <SafeToSpendCard />

      <SectionHeader title="Accounts" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-5 mb-8" contentContainerClassName="gap-3 px-5">
        {accounts.map((a) => (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${a.name}`}
            onPress={() => router.push({ pathname: '/account-editor', params: { id: String(a.id) } })}
            className="active:opacity-70">
            <Card className="w-44">
              <View className="mb-4 flex-row items-center gap-2">
                <IconBadge icon={a.icon} size={28} />
                <AppText variant="caption" numberOfLines={1} className="flex-1">
                  {a.name}
                </AppText>
              </View>
              <Amount paise={a.balance} variant="title" />
            </Card>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel="Add account" onPress={() => router.push('/account-editor')} className="active:opacity-70">
          <View className="h-full w-32 items-center justify-center rounded-card border border-dashed border-border">
            <Ionicons name="add" size={22} color={Colors.muted} />
            <AppText variant="caption" className="mt-1">
              Add account
            </AppText>
          </View>
        </Pressable>
      </ScrollView>

      <BurnAlerts alerts={alerts} />

      <SectionHeader title="Buckets" actionLabel="Add" onAction={() => router.push('/bucket-editor')} />
      {buckets.length > 0 ? (
        <View className="mb-8 gap-3">
          {buckets.map((b) => {
            const left = bucketRemaining(b);
            const usedFraction = b.monthlyLimit > 0 ? b.currentSpent / b.monthlyLimit : 0;
            return (
              <Pressable
                key={b.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${b.name}`}
                onPress={() => router.push({ pathname: '/bucket-editor', params: { id: String(b.id) } })}
                className="active:opacity-70">
                <Card>
                  <View className="mb-3 flex-row items-center gap-3">
                    <IconBadge icon={b.icon} color={b.color} size={36} />
                    <AppText className="flex-1 font-semibold">{b.name}</AppText>
                    <View className="items-end">
                      <Amount paise={left} tone={left < 0 ? 'alert' : 'neutral'} className="font-semibold" />
                      <AppText variant="caption">left in {b.name}</AppText>
                    </View>
                  </View>
                  <ProgressBar progress={usedFraction} color={left < 0 ? Colors.alert : b.color} />
                </Card>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View className="mb-8">
          <EmptyState
            glyph="◔"
            title="No buckets yet"
            message="Buckets set how much you’re comfortable spending on food, travel and more."
            actionLabel="Create a bucket"
            onAction={() => router.push('/bucket-editor')}
          />
        </View>
      )}

      <SectionHeader title="Recent" actionLabel={transactions.length > RECENT_COUNT ? 'See all' : undefined} onAction={() => router.navigate('/activity')} />
      {recent.length > 0 ? (
        <View>
          {recent.map((t) => (
            <TransactionRow key={t.id} tx={t} />
          ))}
        </View>
      ) : (
        <EmptyState
          glyph="₹"
          title="No spends yet"
          message="Tap + to log your first expense. You’ll see exactly how it changed your balance and budget."
        />
      )}
    </Screen>
  );
}
