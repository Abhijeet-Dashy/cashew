import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DonutChart } from '@/components/donut-chart';
import { EdgeScrims } from '@/components/edge-scrims';
import { SpendTreeView } from '@/components/spend-tree';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { PressScale } from '@/components/ui/press-scale';
import { EmptyState } from '@/components/ui/empty-state';
import { IconBadge } from '@/components/ui/icon-badge';
import { PRESS_SCALE } from '@/constants/motion';
import { Colors } from '@/constants/theme';
import { Typography } from '@/constants/typography';
import {
  buildSpendTree,
  dayLabel,
  donutSlices,
  filterRows,
  groupByDay,
  spendItems,
  streamRepayments,
  streamRows,
  type CategoryFilter,
  type StreamRow,
} from '@/lib/stream-detail';
import { cardAccent, resolveCardColor } from '@/lib/card-style';
import { formatINR } from '@/lib/money';
import { formatShortDate, streamProgress, streamWindow, timeline } from '@/lib/streams';
import { useBudgetStore } from '@/store/budget-store';
import { useLookups } from '@/store/lookups';
import { useNow } from '@/store/use-now';
import { useTheme } from '@/store/settings';

const HEADER_H = 56;
const HERO_FADE_AT = 150; // scroll distance at which the compact header takes over

/** Account, category and stream pills. A stream gets an icon (not a dot) so it never reads as a category of the same name. */
function MetaPill({ label, color, icon }: { label: string; color?: string; icon?: 'cash' }) {
  return (
    <View className="h-6 flex-row items-center gap-1.5 rounded-full border border-border bg-elevated px-2.5">
      {icon ? <MaterialCommunityIcons name={icon} size={11} color={color ?? Colors.muted} /> : color ? <View style={{ backgroundColor: color }} className="h-1.5 w-1.5 rounded-full" /> : null}
      <AppText className="text-[11px] text-muted" numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

export default function StreamDetail() {
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const now = useNow();
  const lookups = useLookups();

  const stream = useBudgetStore((s) => s.streams.find((x) => String(x.id) === id));
  const transactions = useBudgetStore((s) => s.transactions);
  const settlements = useBudgetStore((s) => s.settlements);
  const entries = useBudgetStore((s) => s.ledgerEntries);
  const categories = useBudgetStore((s) => s.categories);
  const people = useBudgetStore((s) => s.people);

  const [filter, setFilter] = useState<CategoryFilter>(null);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
  });
  const headerStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [HERO_FADE_AT - 60, HERO_FADE_AT], [0, 1], Extrapolation.CLAMP),
  }));

  const model = useMemo(() => {
    if (!stream) return null;
    const window = streamWindow(stream, now);
    const repayments = streamRepayments(stream.id, transactions, entries, settlements);
    const items = spendItems(stream.id, transactions, repayments, window);
    const tree = buildSpendTree(items, categories);
    const rows = streamRows(stream.id, transactions, repayments, window);
    return {
      window,
      tree,
      rows,
      slices: donutSlices(tree),
      progress: streamProgress(stream, transactions, now, repayments),
      timeline: timeline(window, now),
    };
  }, [stream, transactions, settlements, entries, categories, now]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!stream || !model) {
    return (
      <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top + 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={12} className="ml-5 h-10 w-10 items-center justify-center rounded-full border border-border bg-surface">
          <MaterialCommunityIcons name="chevron-left" size={20} color={Colors.ink} />
        </Pressable>
        <EmptyState glyph="?" title="Couldn’t find that stream" message="It may have been deleted." />
      </View>
    );
  }

  const { progress, tree, slices, timeline: tl } = model;
  const pct = progress.total > 0 ? Math.round((progress.spent * 100) / progress.total) : 0;
  const accent = cardAccent(resolveCardColor('stream', stream));
  const barColor = progress.over ? Colors.alert : accent;
  const personName = (pid: number | null) => people.find((p) => p.id === pid)?.name ?? 'Someone';

  // what the list below shows: everything in the window, or just the chosen category
  const shownRows = filterRows(model.rows, filter, categories);
  const groups = groupByDay(shownRows);
  const filterLabel = filter ? (lookups.categoryLabel(filter.id) ?? 'Other') : null;

  const withChildren = tree.parents.filter((p) => p.children.length > 0).map((p) => p.category.id);
  const allOpen = withChildren.length > 0 && withChildren.every((pid) => open.has(pid));
  const selectedParentId = !filter ? null : filter.kind === 'parent' ? filter.id : (categories.find((c) => c.id === filter.id)?.parentCategoryId ?? null);

  const toggleParent = (pid: number, hasChildren: boolean) => {
    triggerHaptic('selection');
    if (hasChildren) {
      setOpen((cur) => {
        const next = new Set(cur);
        if (next.has(pid)) next.delete(pid);
        else next.add(pid);
        return next;
      });
    }
    // opening a category also narrows the list to it; closing it clears that
    setFilter((cur) => (cur?.kind === 'parent' && cur.id === pid ? null : { kind: 'parent', id: pid }));
  };
  const pickChild = (cid: number) => {
    triggerHaptic('selection');
    setFilter((cur) => (cur?.kind === 'child' && cur.id === cid ? null : { kind: 'child', id: cid }));
  };
  const pickSlice = (pid: number) => {
    triggerHaptic('selection');
    setFilter((cur) => (cur?.kind === 'parent' && cur.id === pid ? null : { kind: 'parent', id: pid }));
  };

  const openRow = (row: StreamRow) => {
    if (row.txId !== null) router.push({ pathname: '/transaction/[id]', params: { id: String(row.txId) } });
    else if (row.personId !== null) router.push({ pathname: '/person/[id]', params: { id: String(row.personId) } });
  };

  return (
    <View className="flex-1 bg-canvas">
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}>
        {/* ── Section 1: hero ─────────────────────────────────────────────── */}
        <View
          style={{ backgroundColor: `${accent}22`, paddingTop: insets.top + HEADER_H + 8 }}
          className="mb-6 rounded-b-[32px] px-5 pb-6">
          <AppText className="mb-1 font-bold text-4xl" numberOfLines={2}>
            {stream.name}
          </AppText>
          <AppText className={`mb-5 font-semibold text-xl ${progress.over ? 'text-alert' : 'text-ink'}`} style={Typography.figure}>
            {progress.over
              ? `${formatINR(progress.spent - progress.total)} overspent of ${formatINR(progress.total)}`
              : `${formatINR(progress.total - progress.spent)} left of ${formatINR(progress.total)}`}
          </AppText>

          <View className="mb-1 flex-row items-center justify-between">
            <AppText variant="meta">{pct}% spent</AppText>
            {tl ? (
              <AppText variant="meta">{tl.daysLeft === 1 ? '1 day left' : `${tl.daysLeft} days left`}</AppText>
            ) : null}
          </View>

          {/* the "Today" marker rides above the bar at its place between start and end */}
          <View className="h-9 justify-end">
            {tl ? (
              <View style={{ position: 'absolute', left: `${tl.fraction * 100}%`, bottom: 0, width: 0, alignItems: 'center' }}>
                <View style={{ width: 60, marginLeft: -30, alignItems: 'center' }}>
                  <View className="rounded-full bg-surfaceInverse px-2.5 py-0.5">
                    <AppText numberOfLines={1} className="text-[10px] font-semibold text-textOnInverse">
                      Today
                    </AppText>
                  </View>
                  <View style={{ width: 2, height: 8, backgroundColor: Colors.ink }} />
                </View>
              </View>
            ) : null}
          </View>
          <View className="h-3 overflow-hidden rounded-full bg-black/40">
            <View style={{ width: `${progress.fraction * 100}%`, backgroundColor: barColor }} className="h-full rounded-full" />
          </View>

          {tl ? (
            <View className="mt-2 flex-row justify-between">
              <AppText variant="meta">{Number.isFinite(model.window.start) ? formatShortDate(new Date(model.window.start), now) : ''}</AppText>
              <AppText variant="meta">{model.window.end !== null ? formatShortDate(new Date(model.window.end - 1), now) : ''}</AppText>
            </View>
          ) : null}
          <AppText variant="meta" className="mt-3">
            {formatINR(progress.spent)} / {formatINR(progress.total)}
            {tl ? ` · ${tl.daysLeft} ${tl.daysLeft === 1 ? 'day' : 'days'} left` : ''}
          </AppText>
        </View>

        {/* donut overview */}
        <View className="mb-2 px-5">
          {slices.length > 0 ? (
            <DonutChart
              slices={slices.map((s) => ({ id: s.category.id, color: s.category.color, fraction: s.fraction, icon: s.category.icon }))}
              selectedId={selectedParentId}
              onSelect={pickSlice}>
              <AppText variant="caption">Net spent</AppText>
              <Amount paise={tree.total} className="font-bold text-2xl" />
            </DonutChart>
          ) : (
            <EmptyState glyph="◔" title="Nothing spent from this stream yet" message="Tag an expense to this stream and it will show up here." />
          )}
          {withChildren.length > 0 ? (
            <View className="mt-2 flex-row justify-end">
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerHaptic('light');
                  setOpen(allOpen ? new Set() : new Set(withChildren));
                }}
                className="h-8 flex-row items-center gap-1 rounded-full border border-border bg-surface px-3 active:opacity-60">
                <AppText variant="caption" className="font-medium text-ink">
                  {allOpen ? 'Collapse all' : 'Expand all'}
                </AppText>
                <MaterialCommunityIcons name={allOpen ? 'chevron-up' : 'chevron-down'} size={12} color={Colors.ink} />
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* ── Section 2: category tree ────────────────────────────────────── */}
        {tree.parents.length > 0 ? (
          <View className="mb-8 px-5">
            <AppText variant="label" className="mb-3">
              By category
            </AppText>
            <SpendTreeView tree={tree} open={open} filter={filter} onToggleParent={toggleParent} onPickChild={pickChild} />
          </View>
        ) : null}

        {/* ── Section 3: transactions by day ──────────────────────────────── */}
        <View className="px-5">
          <View className="mb-3 flex-row items-center justify-between">
            <AppText variant="label">Transactions</AppText>
            {filterLabel ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear filter"
                onPress={() => setFilter(null)}
                className="h-8 flex-row items-center gap-1.5 rounded-full border border-border bg-surface px-3 active:opacity-60">
                <AppText variant="caption" className="font-medium text-ink" numberOfLines={1}>
                  {filterLabel}
                </AppText>
                <MaterialCommunityIcons name="close" size={12} color={Colors.ink} />
              </Pressable>
            ) : null}
          </View>

          {groups.length === 0 ? (
            <AppText variant="caption" className="py-6 text-center">
              {filter ? 'Nothing in this category.' : 'No transactions in this period yet.'}
            </AppText>
          ) : (
            groups.map((g) => (
              <View key={g.key} className="mb-5">
                <View className="mb-1 flex-row items-center justify-between">
                  <AppText variant="meta">
                    {dayLabel(g.dayStart)}
                  </AppText>
                  <Amount paise={g.total} signed tone={g.total > 0 ? 'inflow' : 'neutral'} variant="caption" className="font-semibold" />
                </View>
                {g.rows.map((row) => {
                  const category = lookups.category(row.categoryId);
                  const inflow = row.kind !== 'expense';
                  return (
                    <Pressable key={row.key} accessibilityRole="button" onPress={() => openRow(row)} className="flex-row items-center gap-3 py-2.5 active:opacity-60">
                      {row.kind === 'expense' ? (
                        <IconBadge icon={category?.icon} color={category?.color} />
                      ) : row.kind === 'income' ? (
                        <IconBadge glyph="arrow-down" color={Colors.inflow} />
                      ) : (
                        <IconBadge glyph="check-all" color={Colors.inflow} />
                      )}
                      <View className="flex-1">
                        <AppText className="font-semibold" numberOfLines={1}>
                          {row.kind === 'repayment' ? `${personName(row.personId)} paid you back` : row.title}
                        </AppText>
                        <View className="mt-1 flex-row flex-wrap gap-1.5">
                          {row.accountId !== null ? <MetaPill label={lookups.account(row.accountId)?.name ?? 'Account'} /> : null}
                          {row.categoryId !== null ? <MetaPill label={lookups.categoryLabel(row.categoryId) ?? 'Category'} color={category?.color} /> : null}
                          <MetaPill label={stream.name} color={accent} icon="cash" />
                        </View>
                      </View>
                      {inflow ? (
                        <Amount paise={row.amount} tone="inflow" signed className="font-semibold" />
                      ) : (
                        <View className="flex-row items-center gap-1">
                          <MaterialCommunityIcons name="menu-down" size={10} color={Colors.muted} />
                          <Amount paise={-row.amount} className="font-semibold" />
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ))
          )}
        </View>
      </Animated.ScrollView>

      {/* rows fade out behind the + button instead of running underneath it */}
      <EdgeScrims top={false} bottomHeight={150} />

      {/* ── compact sticky header: fades in once the hero scrolls away ───── */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top, height: insets.top + HEADER_H }}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: palette.canvas, borderBottomWidth: 1, borderBottomColor: palette.border }, headerStyle]} />
        <View className="h-14 flex-row items-center gap-3 px-5">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={back}
            hitSlop={12}
            className="h-10 w-10 items-center justify-center rounded-full border border-border bg-canvas/80 active:opacity-70">
            <MaterialCommunityIcons name="chevron-left" size={20} color={Colors.ink} />
          </Pressable>
          <Animated.View style={[{ flex: 1 }, headerStyle]} pointerEvents="none">
            <AppText className="font-semibold" numberOfLines={1}>
              {stream.name}
            </AppText>
          </Animated.View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit stream"
            onPress={() => router.push({ pathname: '/stream-editor', params: { id: String(stream.id) } })}
            hitSlop={12}
            className="h-10 w-10 items-center justify-center rounded-full border border-border bg-canvas/80 active:opacity-70">
            <MaterialCommunityIcons name="dots-vertical" size={18} color={Colors.ink} />
          </Pressable>
        </View>
      </View>

      {/* ── contextual FAB: opens Quick Add already tagged to this stream ── */}
      <PressScale
        scaleTo={PRESS_SCALE.fab}
        wrapperStyle={{ position: 'absolute', right: 20, bottom: insets.bottom + 20 }}
        accessibilityRole="button"
        accessibilityLabel={`Add an expense to ${stream.name}`}
        onPress={() => {
          triggerHaptic('medium');
          router.push({ pathname: '/quick-add', params: { streamId: String(stream.id) } });
        }}
        style={{ backgroundColor: `${accent}33`, borderColor: `${accent}88` }}
        className="h-14 w-14 items-center justify-center rounded-full border active:opacity-70">
        <MaterialCommunityIcons name="plus" size={30} color={accent} />
      </PressScale>
    </View>
  );
}
