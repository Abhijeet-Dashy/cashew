import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { router } from 'expo-router';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BurnAlerts } from '@/components/burn-alerts';
import { CardStack } from '@/components/card-stack';
import { EdgeScrims } from '@/components/edge-scrims';
import { SettingsButton } from '@/components/settings-button';
import { SafeToSpendCard } from '@/components/safe-to-spend-card';
import { TransactionRow } from '@/components/transaction-row';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { PressScale } from '@/components/ui/press-scale';
import { EmptyState } from '@/components/ui/empty-state';
import { IconBadge } from '@/components/ui/icon-badge';
import { ProgressBar } from '@/components/ui/progress-bar';
import { AccountCard, STREAM_CARD_HEIGHT, STREAM_CARD_PEEK, StreamCard, openCardCustomizer } from '@/components/wallet-cards';
import { Colors } from '@/constants/theme';
import type { Stream } from '@/db/schema';
import { greeting } from '@/lib/greeting';
import { markReceived } from '@/lib/mark-received';
import { rowOrder } from '@/lib/settings';
import { accountItems, burnAlerts, categoryItem } from '@/lib/safe-to-spend';
import { streamRepayments } from '@/lib/stream-detail';
import { streamProgress, streamStatus } from '@/lib/streams';
import { useBudgetStore } from '@/store/budget-store';
import { useSettingsStore } from '@/store/settings';
import { usePeopleSummary } from '@/store/people';
import { useNow } from '@/store/use-now';

const RECENT_COUNT = 10;

function SectionHeader({
  title,
  actionLabel,
  onAction,
  stack,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  /** When set, shows the Expand / Collapse toggle for that card stack. */
  stack?: { expanded: boolean; onToggle: () => void };
}) {
  return (
    <View className="mb-3 flex-row items-center justify-between">
      <AppText variant="label">{title}</AppText>
      <View className="flex-row items-center gap-4">
        {actionLabel ? (
          <Pressable accessibilityRole="button" onPress={onAction} hitSlop={10} className="active:opacity-60">
            <AppText variant="caption" className="font-medium text-ink">
              {actionLabel}
            </AppText>
          </Pressable>
        ) : null}
        {stack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={stack.expanded ? `Collapse ${title}` : `Expand ${title}`}
            onPress={stack.onToggle}
            hitSlop={10}
            className="h-8 flex-row items-center gap-1 rounded-full border border-border bg-surface px-3 active:opacity-60">
            <AppText variant="caption" className="font-medium text-ink">
              {stack.expanded ? 'Collapse' : 'Expand'}
            </AppText>
            <MaterialCommunityIcons name={stack.expanded ? 'chevron-up' : 'chevron-down'} size={12} color={Colors.ink} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const accounts = useBudgetStore((s) => s.accounts);
  const categories = useBudgetStore((s) => s.categories);
  // Home only tracks top-level categories that have a monthly limit; the rest live under Manage.
  const limited = categories.filter((c) => c.parentCategoryId === null && c.monthlyLimit !== null);
  const streams = useBudgetStore((s) => s.streams);
  const ledgerEntries = useBudgetStore((s) => s.ledgerEntries);
  const settlements = useBudgetStore((s) => s.settlements);
  const transactions = useBudgetStore((s) => s.transactions);
  const streamsExpanded = useBudgetStore((s) => s.streamsExpanded);
  const toggleStreams = useBudgetStore((s) => s.toggleStreams);
  const total = accounts.reduce((sum, a) => sum + a.balance, 0);
  const recent = transactions.slice(0, RECENT_COUNT);
  const { owedToYou, youOwe } = usePeopleSummary();
  const now = useNow();
  const { displayName, cycleResetDay, stackFrontOrder, hideAccountTotal } = useSettingsStore((s) => s.settings);
  const alerts = burnAlerts([...categories.map(categoryItem), ...accountItems(accounts, cycleResetDay)], now);

  const toggleStreamStack = () => {
    triggerHaptic('light');
    toggleStreams();
  };
  // Landscape cards, with the next one peeking in so the row reads as swipeable.
  const accountCardWidth = Math.round((windowWidth - 40) * (accounts.length > 1 ? 0.74 : 1));

  // Paid twice in a month is real, but an accidental double credit can't be undone — so ask.
  const confirmReceiveAgain = (stream: Stream) => router.push({ pathname: '/receive-again', params: { id: String(stream.id) } });

  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? 'Account';

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: 160, paddingHorizontal: 20 }}>
        {/* The top ~20% of the first screen stays open; the greeting sits right above the total. */}
        <View style={{ height: Math.max(24, windowHeight * 0.2 - insets.top - 16) }} />
        <AppText variant="hero" className="mb-6 text-4xl leading-tight">
          {greeting(now, displayName)}
        </AppText>

        <AppText variant="label" className="mb-2">
          Total in your accounts
        </AppText>
        <Amount paise={total} variant="hero" className="mb-6" masked={hideAccountTotal} />

        <View className="mb-8 flex-row flex-wrap gap-2">
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/quick-add', params: { mode: 'transfer' } })}
            className="h-11 flex-row items-center gap-2 rounded-full border border-border bg-surface px-4 active:opacity-70">
            <MaterialCommunityIcons name="swap-horizontal" size={16} color={Colors.ink} />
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

        <SectionHeader title="Accounts" actionLabel="Add" onAction={() => router.push('/account-editor')} />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="-mx-5 mb-8 flex-grow-0"
          contentContainerClassName="gap-3 px-5">
          {rowOrder(accounts, stackFrontOrder).map((a) => (
            <PressScale
              key={a.id}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${a.name}`}
              accessibilityHint="Long press to customize this card"
              onPress={() => router.push({ pathname: '/account-editor', params: { id: String(a.id) } })}
              onLongPress={() => openCardCustomizer('account', a.id)}
              delayLongPress={350}
              style={{ width: accountCardWidth }}
              className="active:opacity-90">
              <AccountCard account={a} />
            </PressScale>
          ))}
        </ScrollView>

        <SectionHeader
          title="Streams"
          actionLabel="Add"
          onAction={() => router.push('/stream-editor')}
          stack={streams.length > 1 ? { expanded: streamsExpanded, onToggle: toggleStreamStack } : undefined}
        />
        <View className="mb-8">
          {streams.length > 0 ? (
            <CardStack
              items={streams}
              keyOf={(s) => s.id}
              cardHeight={STREAM_CARD_HEIGHT}
              peek={STREAM_CARD_PEEK}
              frontFirst={stackFrontOrder === 'first'}
              expanded={streamsExpanded}
              onExpand={toggleStreamStack}
              onPressItem={(s) => router.push({ pathname: '/stream/[id]', params: { id: String(s.id) } })}
              onLongPressItem={(s) => openCardCustomizer('stream', s.id)}
              renderCard={(s) => (
                <StreamCard
                  stream={s}
                  accountName={accountName(s.targetAccountId)}
                  status={streamStatus(s, now)}
                  progress={streamProgress(s, transactions, now, streamRepayments(s.id, transactions, ledgerEntries, settlements))}
                  now={now}
                  onReceive={() => markReceived(s.id)}
                  onReceiveAgain={() => confirmReceiveAgain(s)}
                />
              )}
            />
          ) : (
            <EmptyState
              glyph="＋"
              title="No income streams yet"
              message="Add your stipend, salary or freelance work, then tap Received when the money lands."
              actionLabel="Add a stream"
              onAction={() => router.push('/stream-editor')}
            />
          )}
        </View>

        <BurnAlerts alerts={alerts} />

        <SectionHeader title="Categories" actionLabel="Manage" onAction={() => router.push('/categories')} />
        {limited.length > 0 ? (
          <View className="mb-8 gap-3">
            {limited.map((c) => {
              const kids = categories.filter((k) => k.parentCategoryId === c.id);
              const limit = c.monthlyLimit;
              const left = limit === null ? null : limit - c.currentSpent;
              const usedFraction = limit !== null && limit > 0 ? c.currentSpent / limit : 0;
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${c.name}`}
                  onPress={() => router.push({ pathname: '/category-editor', params: { id: String(c.id) } })}
                  className="active:opacity-70">
                  <Card>
                    <View className={`${left === null ? '' : 'mb-3 '}flex-row items-center gap-3`}>
                      <IconBadge icon={c.icon} color={c.color} size={36} />
                      <View className="flex-1">
                        <AppText className="font-semibold">{c.name}</AppText>
                        {kids.length > 0 ? (
                          <AppText variant="caption" numberOfLines={1}>
                            {kids.map((k) => k.name).join(' · ')}
                          </AppText>
                        ) : null}
                      </View>
                      <View className="items-end">
                        {left === null ? (
                          <>
                            <Amount paise={Math.max(0, c.currentSpent)} className="font-semibold" />
                            <AppText variant="caption">spent this month</AppText>
                          </>
                        ) : (
                          <>
                            <Amount paise={left} tone={left < 0 ? 'alert' : 'neutral'} className="font-semibold" />
                            <AppText variant="caption">left in {c.name}</AppText>
                          </>
                        )}
                      </View>
                    </View>
                    {left !== null ? <ProgressBar progress={usedFraction} color={left < 0 ? Colors.alert : c.color} /> : null}
                  </Card>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <AppText variant="caption" className="mb-8">
            Only categories with a monthly limit show here. Add a limit to one in Manage to track it on Home.
          </AppText>
        )}

        <SectionHeader title="Recent" actionLabel={recent.length > 0 ? 'See all' : undefined} onAction={() => router.navigate('/activity')} />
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
      </ScrollView>

      <EdgeScrims />

      <View style={{ position: 'absolute', top: insets.top + 8, right: 20 }}>
        <SettingsButton />
      </View>
    </View>
  );
}
