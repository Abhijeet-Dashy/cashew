import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ImpactLines } from '@/components/impact-lines';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { IconBadge } from '@/components/ui/icon-badge';
import { Colors } from '@/constants/theme';
import { cardAccent, resolveCardColor } from '@/lib/card-style';
import { formatWhen } from '@/lib/dates';
import { impactRows } from '@/lib/impact';
import { settlementFlow } from '@/lib/ledger';
import { formatINR } from '@/lib/money';
import { findSource, streamTransferLabel, transferKind } from '@/lib/transfers';
import { useBudgetStore } from '@/store/budget-store';
import { useLookups } from '@/store/lookups';

const TYPE_LABEL = { expense: 'Expense', income: 'Income', transfer: 'Transfer', settlement: 'Settlement' } as const;

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between py-2.5">
      <AppText variant="caption">{label}</AppText>
      <AppText className="ml-4 flex-1 text-right font-medium text-sm" numberOfLines={1}>
        {value}
      </AppText>
    </View>
  );
}

/** A stream as an accent dot and its current name; "None" when unlinked or since deleted. */
function SourceRow({ label, streamId }: { label: string; streamId: number | null }) {
  const stream = useBudgetStore((s) => findSource(s.streams, streamId));
  return (
    <View className="flex-row items-center justify-between py-2.5">
      <AppText variant="caption">{label}</AppText>
      {stream ? (
        <View className="ml-4 flex-shrink flex-row items-center gap-1.5 rounded-full border border-border bg-elevated px-2.5 py-1">
          <View style={{ backgroundColor: cardAccent(resolveCardColor('stream', stream)) }} className="h-2 w-2 rounded-full" />
          <AppText className="flex-shrink font-medium text-sm" numberOfLines={1}>
            {stream.name}
          </AppText>
        </View>
      ) : (
        <AppText className="ml-4 font-medium text-sm text-muted">None</AppText>
      )}
    </View>
  );
}

export default function TransactionDetail() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const tx = useBudgetStore((s) => s.transactions.find((t) => String(t.id) === id));
  const lookups = useLookups();
  const people = useBudgetStore((s) => s.people);
  const ledger = useBudgetStore((s) => s.ledgerEntries);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const header = (
    <View className="flex-row justify-end px-5 pb-2" style={{ paddingTop: Math.max(insets.top, 16) }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={close}
        className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
        <MaterialCommunityIcons name="close" size={20} color={Colors.ink} />
      </Pressable>
    </View>
  );

  if (!tx) {
    return (
      <View className="flex-1 bg-canvas">
        {header}
        <EmptyState glyph="?" title="Couldn’t find that" message="This transaction may have been removed." />
      </View>
    );
  }

  const account = lookups.account(tx.accountId);
  const toAccount = lookups.account(tx.toAccountId);
  const category = lookups.category(tx.categoryId);
  const toCategory = lookups.category(tx.toCategoryId);
  const rows = impactRows(tx, lookups.names);
  const transfer = tx.type === 'transfer' ? transferKind(tx) : null;
  const title = transfer === 'sources' ? streamTransferLabel(tx, lookups.names.stream) : tx.title;
  const flow = tx.type === 'settlement' ? settlementFlow(tx.accountBalanceBefore, tx.accountBalanceAfter) : 'even';
  const settledIn = flow === 'in';
  // Ledger entries created by this expense (split → lent, friend-paid → borrowed).
  const entries = ledger.filter((e) => e.transactionId === tx.id);
  const nameOfPerson = (id: number) => people.find((p) => p.id === id)?.name ?? '—';

  return (
    <View className="flex-1 bg-canvas">
      {header}
      <ScrollView contentContainerClassName="px-5 pb-12">
        <View className="mb-8 mt-2 items-center">
          {tx.type === 'expense' ? (
            <IconBadge icon={category?.icon} color={category?.color} size={64} />
          ) : tx.type === 'settlement' ? (
            <IconBadge glyph="check-all" color={settledIn ? Colors.inflow : Colors.muted} size={64} />
          ) : tx.type === 'income' ? (
            <IconBadge glyph="arrow-down" color={Colors.inflow} size={64} />
          ) : (
            <IconBadge glyph="swap-horizontal" color={Colors.muted} size={64} />
          )}
          <AppText className="mt-4 text-center font-semibold" numberOfLines={2}>
            {title}
          </AppText>
          {tx.type === 'expense' && tx.accountId === null ? (
            <Amount paise={tx.amount} variant="hero" className="mt-1 text-muted" />
          ) : tx.type === 'expense' ? (
            <Amount paise={-tx.amount} variant="hero" className="mt-1" />
          ) : tx.type === 'settlement' ? (
            <Amount paise={flow === 'out' ? -tx.amount : tx.amount} variant="hero" tone={settledIn ? 'inflow' : 'neutral'} signed={flow !== 'even'} className="mt-1" />
          ) : tx.type === 'income' ? (
            <Amount paise={tx.amount} variant="hero" tone="inflow" signed className="mt-1" />
          ) : (
            <Amount paise={tx.amount} variant="hero" className="mt-1 text-muted" />
          )}
          <AppText variant="meta" className="mt-1">
            {formatWhen(tx.timestamp)}
          </AppText>
        </View>

        {rows.length > 0 ? (
          <>
            <AppText variant="label" className="mb-3">
              Before → after
            </AppText>
            <Card className="mb-8">
              <ImpactLines rows={rows} />
            </Card>
          </>
        ) : null}

        <AppText variant="label" className="mb-1">
          Details
        </AppText>
        <Card className="py-2">
          <DetailRow label="Type" value={TYPE_LABEL[tx.type]} />
          {transfer === 'accounts' ? (
            <>
              <DetailRow label="From" value={account?.name ?? '—'} />
              <DetailRow label="To" value={toAccount?.name ?? '—'} />
            </>
          ) : null}
          {transfer === 'sources' ? (
            <>
              <SourceRow label="From source" streamId={tx.fromStreamId} />
              <SourceRow label="To source" streamId={tx.toStreamId} />
            </>
          ) : null}
          {transfer === 'categories' ? (
            <>
              <DetailRow label="From category" value={category?.name ?? '—'} />
              <DetailRow label="To category" value={toCategory?.name ?? '—'} />
            </>
          ) : null}
          {tx.type === 'expense' ? (
            <>
              <DetailRow label="Category" value={lookups.categoryLabel(tx.categoryId) ?? '—'} />
              {account ? <DetailRow label="Paid from" value={account.name} /> : <DetailRow label="Paid from" value="A friend paid — not charged yet" />}
              <SourceRow label="Source" streamId={tx.streamId} />
              {tx.isSplit && tx.userShareAmount !== null ? <DetailRow label="Your share" value={formatINR(tx.userShareAmount)} /> : null}
            </>
          ) : null}
          {tx.type === 'settlement' ? (
            <>
              {flow === 'even' ? null : <DetailRow label={settledIn ? 'Received in' : 'Paid from'} value={account?.name ?? '—'} />}
              {category ? <DetailRow label={flow === 'out' ? 'Charged to' : 'Credited back to'} value={lookups.categoryLabel(tx.categoryId) ?? category.name} /> : null}
            </>
          ) : null}
          {tx.type === 'income' ? (
            <>
              <DetailRow label="Received in" value={account?.name ?? '—'} />
              <SourceRow label="Source" streamId={tx.streamId} />
            </>
          ) : null}
        </Card>

        {entries.length > 0 ? (
          <>
            <AppText variant="label" className="mb-1 mt-8">
              {entries[0]?.direction === 'borrowed' ? 'You owe' : 'Owed to you'}
            </AppText>
            <Card className="py-2">
              {entries.map((e) => (
                <DetailRow
                  key={e.id}
                  label={nameOfPerson(e.personId)}
                  value={
                    e.status === 'settled'
                      ? `Settled · ${formatINR(e.originalAmount)}`
                      : `${formatINR(e.remainingAmount)} of ${formatINR(e.originalAmount)} left`
                  }
                />
              ))}
            </Card>
          </>
        ) : null}

        {tx.type === 'transfer' ? (
          <AppText variant="caption" className="mt-4 text-center">
            {transfer === 'sources'
              ? 'Moves allocation between sources. No account balance changes, and nothing counts as money in or out.'
              : 'Transfers move money you already have, so they don’t count as spending.'}
          </AppText>
        ) : null}
      </ScrollView>
    </View>
  );
}
