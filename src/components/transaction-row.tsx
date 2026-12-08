import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Amount } from '@/components/ui/amount';
import { IconBadge } from '@/components/ui/icon-badge';
import { Colors } from '@/constants/theme';
import type { Transaction } from '@/db/schema';
import { formatTime } from '@/lib/dates';
import { settlementFlow } from '@/lib/ledger';
import { streamTransferLabel, transferKind } from '@/lib/transfers';
import { useLookups } from '@/store/lookups';

/** Fold-style row: icon badge, title + subtle context line, right-aligned tabular amount. */
export function TransactionRow({ tx }: { tx: Transaction }) {
  const lookups = useLookups();
  const account = lookups.account(tx.accountId);
  const toAccount = lookups.account(tx.toAccountId);
  const category = lookups.category(tx.categoryId);
  const toCategory = lookups.category(tx.toCategoryId);

  // A settlement is money in when the account went up (they paid you), out when it went down,
  // and neither when entries only cancelled each other.
  const flow = tx.type === 'settlement' ? settlementFlow(tx.accountBalanceBefore, tx.accountBalanceAfter) : 'even';
  const settledIn = flow === 'in';

  // A friend paid your share: logged as owed, nothing has left any account or category yet.
  const borrowed = tx.type === 'expense' && tx.accountId === null;

  const transfer = tx.type === 'transfer' ? transferKind(tx) : null;
  // A source transfer is titled from the live stream names, so renames show up.
  const title = transfer === 'sources' ? streamTransferLabel(tx, lookups.names.stream) : tx.title;

  let context: string;
  if (transfer === 'sources') {
    context = 'Between sources';
  } else if (transfer === 'accounts') {
    context = `${account?.name ?? '?'} → ${toAccount?.name ?? '?'}`;
  } else if (transfer === 'categories') {
    context = `${category?.name ?? '?'} → ${toCategory?.name ?? '?'}`;
  } else if (tx.type === 'expense') {
    // No account = a friend paid your share (borrowed); isSplit with an account = you paid for others.
    const tag = borrowed ? 'Owed, not paid yet' : tx.isSplit ? 'Split' : null;
    context = [lookups.categoryLabel(tx.categoryId), account?.name, tag].filter(Boolean).join(' · ');
  } else if (tx.type === 'settlement') {
    context = [flow === 'even' ? 'ledger only' : account?.name, category ? `${flow === 'out' ? 'charged' : 'credited'} ${lookups.categoryLabel(tx.categoryId)}` : null].filter(Boolean).join(' · ');
  } else {
    context = account?.name ?? '';
  }

  const badge =
    tx.type === 'expense' ? (
      <IconBadge icon={category?.icon} color={category?.color} />
    ) : tx.type === 'settlement' ? (
      <IconBadge glyph="check-all" color={settledIn ? Colors.inflow : Colors.muted} />
    ) : tx.type === 'income' ? (
      <IconBadge glyph="arrow-down" color={Colors.inflow} />
    ) : (
      <IconBadge glyph="swap-horizontal" color={Colors.muted} />
    );

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: String(tx.id) } })}
      className="flex-row items-center gap-3 py-3 active:opacity-60">
      {badge}
      <View className="flex-1">
        <AppText className="font-semibold" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {context}
        </AppText>
      </View>
      <View className="items-end">
        {borrowed ? (
          <Amount paise={tx.amount} className="font-semibold text-muted" />
        ) : tx.type === 'expense' ? (
          <Amount paise={-tx.amount} className="font-semibold" />
        ) : tx.type === 'income' ? (
          <Amount paise={tx.amount} tone="inflow" signed className="font-semibold" />
        ) : tx.type === 'settlement' ? (
          <Amount
            paise={flow === 'out' ? -tx.amount : tx.amount}
            tone={settledIn ? 'inflow' : 'neutral'}
            signed={flow !== 'even'}
            className="font-semibold"
          />
        ) : (
          <Amount paise={tx.amount} className="font-semibold text-muted" />
        )}
        <AppText variant="meta">{formatTime(tx.timestamp)}</AppText>
      </View>
    </Pressable>
  );
}
