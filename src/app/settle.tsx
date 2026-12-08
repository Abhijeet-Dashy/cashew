import { triggerHaptic } from '@/lib/haptics';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { ImpactLines } from '@/components/impact-lines';
import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Numpad } from '@/components/ui/numpad';
import { settleLedger, settleNet } from '@/db/services';
import { FinanceError } from '@/lib/accounting';
import { resolveDefaultAccountId } from '@/lib/defaults';
import type { ImpactRow } from '@/lib/impact';
import { netOf, planNetSettlement } from '@/lib/ledger';
import { formatAmountInput, formatINR, parseAmountInput, toRupees } from '@/lib/money';
import { Typography } from '@/constants/typography';
import { applyKey } from '@/lib/numpad';
import { useBudgetStore } from '@/store/budget-store';
import { useSettingsStore } from '@/store/settings';

export default function SettleRoute() {
  return (
    <BottomSheet scroll={false}>
      <Settle />
    </BottomSheet>
  );
}

type CategoryChoice = 'origin' | number;

function Settle() {
  const close = useSheetClose();
  const params = useLocalSearchParams<{ personId: string; direction?: string; entryId?: string }>();
  const personId = Number(params.personId);
  const entryId = params.entryId ? Number(params.entryId) : undefined;

  const person = useBudgetStore((s) => s.people.find((p) => p.id === personId));
  const ledger = useBudgetStore((s) => s.ledgerEntries);
  const accounts = useBudgetStore((s) => s.accounts);
  const categories = useBudgetStore((s) => s.categories);
  const transactions = useBudgetStore((s) => s.transactions);

  // Open entries in scope. A person-level settle covers BOTH directions so opposing entries
  // can cancel first; an entry-level settle ("Mark paid") touches just that one entry.
  const entries = useMemo(
    () => ledger.filter((e) => e.personId === personId && e.remainingAmount > 0 && (entryId === undefined || e.id === entryId)),
    [ledger, personId, entryId],
  );
  const netEntries = useMemo(
    () =>
      entries.map((e) => ({
        id: e.id,
        direction: e.direction,
        remaining: e.remainingAmount,
        originCategoryId: e.originCategoryId,
        createdAt: e.createdAt,
      })),
    [entries],
  );
  const { lent: totalLent, borrowed: totalBorrowed, net } = netOf(netEntries);
  const owed = Math.abs(net); // the cash that still has to change hands after offsetting
  const offsetTotal = Math.min(totalLent, totalBorrowed);
  const lent = net > 0; // they pay you
  const clearOnly = entries.length > 0 && owed === 0; // the two sides cancel exactly: no cash

  const [raw, setRaw] = useState(() => (owed > 0 ? String(toRupees(owed)) : ''));
  const [pristine, setPristine] = useState(true); // first keypress replaces the pre-filled full amount
  const [accountId, setAccountId] = useState<number | null>(() => resolveDefaultAccountId(useSettingsStore.getState().settings.defaultAccountMode, transactions, accounts));
  const [categoryChoice, setCategoryChoice] = useState<CategoryChoice>('origin');
  const [error, setError] = useState<string | null>(null);

  const amount = clearOnly ? 0 : parseAmountInput(raw);
  const account = accounts.find((a) => a.id === accountId);

  const originCategoryNames = useMemo(() => {
    const cashSide = lent ? 'lent' : 'borrowed';
    const ids = new Set(entries.filter((e) => e.direction === cashSide).map((e) => e.originCategoryId).filter((id): id is number => id !== null));
    return [...ids].map((id) => categories.find((b) => b.id === id)?.name).filter(Boolean) as string[];
  }, [entries, categories, lent]);

  // Live preview using the exact planner the database write uses.
  const preview = useMemo<{ rows: ImpactRow[]; problem?: string }>(() => {
    if (amount === null || !account) return { rows: [] };
    try {
      const plan = planNetSettlement({
        entries: netEntries,
        amount,
        accountBalance: account.balance,
        categories: new Map(categories.map((b) => [b.id, { monthlyLimit: b.monthlyLimit, currentSpent: b.currentSpent }])),
        categoryOverrideId: categoryChoice !== 'origin' ? categoryChoice : null,
      });
      const rows: ImpactRow[] = [];
      if (plan.finalAccountBalance !== account.balance) {
        rows.push({ kind: 'account', label: account.name, before: account.balance, after: plan.finalAccountBalance, suffix: '' });
      }
      // one row per credited category: first "before" → last "after"
      const byCategory = new Map<number, { before: number; after: number }>();
      for (const a of plan.allocations) {
        if (a.categoryId === null || a.categoryRemainingBefore === null || a.categoryRemainingAfter === null) continue;
        const cur = byCategory.get(a.categoryId);
        byCategory.set(a.categoryId, { before: cur?.before ?? a.categoryRemainingBefore, after: a.categoryRemainingAfter });
      }
      for (const [id, v] of byCategory) {
        rows.push({ kind: 'category', label: categories.find((b) => b.id === id)?.name ?? 'Category', before: v.before, after: v.after, suffix: 'left' });
      }
      return { rows };
    } catch (e) {
      if (e instanceof FinanceError) return { rows: [], problem: e.message };
      throw e;
    }
  }, [amount, account, netEntries, categories, categoryChoice]);

  const canSave = amount !== null && !!account && !preview.problem && entries.length > 0;

  const save = () => {
    if (amount === null || !account) return;
    try {
      const override = categoryChoice !== 'origin' ? categoryChoice : null;
      const single = entryId !== undefined ? entries[0] : undefined;
      // "Mark paid" on one entry stays entry-level; everything else settles the person's NET balance.
      const tx = single
        ? settleLedger({ personId, direction: single.direction, amount, accountId: account.id, categoryOverrideId: override, entryId })
        : settleNet({ personId, amount, accountId: account.id, categoryOverrideId: override });
      triggerHaptic('success');
      const { refresh, showImpact } = useBudgetStore.getState();
      refresh();
      showImpact(tx.id);
      close();
    } catch (e) {
      triggerHaptic('error');
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  if (!person || entries.length === 0) {
    return (
      <View className="px-5 pb-4">
        <AppText variant="title" className="mb-2">
          All settled
        </AppText>
        <AppText variant="caption" className="mb-5">
          Nothing is owed here right now.
        </AppText>
        <Button label="Close" variant="ghost" onPress={close} />
      </View>
    );
  }

  const title = clearOnly
    ? `You and ${person.name} are even`
    : offsetTotal > 0
      ? `Settle up with ${person.name}`
      : lent
        ? `${person.name} pays you back`
        : `Pay ${person.name} back`;

  return (
    <View className="flex-shrink">
      <View className="px-5">
        <AppText variant="title">{title}</AppText>
        <AppText variant="caption" className="mt-1">
          {clearOnly
            ? `${formatINR(offsetTotal)} each way cancels out, so no money moves.`
            : `${lent ? 'They owe you' : 'You owe them'} ${formatINR(owed)}${offsetTotal > 0 ? ' after evening out' : ''}${entryId !== undefined ? ' for this one' : ''}`}
        </AppText>
        {offsetTotal > 0 && !clearOnly ? (
          <AppText variant="caption" className="mt-1">
            {formatINR(offsetTotal)} of what {person.name} owes you cancels against what you owe them — only the ledger changes for that part.
          </AppText>
        ) : null}
      </View>

      <ScrollView className="flex-shrink" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {clearOnly ? null : (
          <View className="items-center px-5 pb-2 pt-4">
            <AppText adjustsFontSizeToFit numberOfLines={1} style={[Typography.figureBold, { lineHeight: 60 }]} className={`font-bold text-5xl ${raw === '' ? 'text-border' : 'text-ink'}`}>
              ₹{formatAmountInput(raw)}
            </AppText>
            <View className="mt-3 flex-row">
              <Chip
                label={`Full ${formatINR(owed)}`}
                selected={amount === owed}
                onPress={() => {
                  setRaw(String(toRupees(owed)));
                  setPristine(false);
                  setError(null);
                }}
              />
            </View>
          </View>
        )}

        <View className="mx-5 mb-4 mt-4 min-h-[56px] justify-center rounded-2xl border border-border bg-surface px-4 py-3">
          {preview.rows.length > 0 ? (
            <ImpactLines rows={preview.rows} />
          ) : (
            <AppText variant="caption" className={preview.problem ? 'text-alert' : ''}>
              {preview.problem ?? (clearOnly ? 'Only the ledger changes — no money or budget moves.' : 'Type an amount to see the impact.')}
            </AppText>
          )}
        </View>

        {clearOnly ? null : (
          <>
            <AppText variant="label" className="mb-2 px-5">
              {lent ? 'Received in' : 'Paid from'}
            </AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-5" className="mb-4 flex-grow-0">
              {accounts.map((a) => (
                <Chip
                  key={a.id}
                  label={a.name}
                  selected={a.id === accountId}
                  onPress={() => setAccountId(a.id)}
                  trailing={<AppText className={`text-xs ${a.id === accountId ? 'text-textOnInverse/70' : 'text-muted'}`}>{formatINR(a.balance)}</AppText>}
                />
              ))}
            </ScrollView>
          </>
        )}

        {!clearOnly ? (
          <View className="mb-3">
            <AppText variant="label" className="mb-2 px-5">
              {lent ? 'Credit back to' : 'Charge to'}
            </AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-5" className="flex-grow-0">
              <Chip
                label={originCategoryNames.length > 0 ? `Original · ${originCategoryNames.join(', ')}` : 'Original category'}
                selected={categoryChoice === 'origin'}
                onPress={() => setCategoryChoice('origin')}
              />
              {categories.map((b) => (
                <Chip
                  key={b.id}
                  label={b.name}
                  dotColor={b.color}
                  selected={categoryChoice === b.id}
                  onPress={() => setCategoryChoice(b.id)}
                  trailing={<AppText className={`text-xs ${categoryChoice === b.id ? 'text-textOnInverse/70' : 'text-muted'}`}>{b.monthlyLimit === null ? `${formatINR(b.currentSpent)} spent` : `${formatINR(b.monthlyLimit - b.currentSpent)} left`}</AppText>}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </ScrollView>

      {clearOnly ? null : (
        <Numpad
          onKey={(k) => {
            setRaw((cur) => applyKey(pristine ? '' : cur, k));
            setPristine(false);
            setError(null);
          }}
        />
      )}
      <View className="mt-2 px-5">
        {error ? (
          <AppText variant="caption" className="mb-2 text-center text-outflow">
            {error}
          </AppText>
        ) : null}
        <Button
          label={clearOnly ? 'Clear evened-out entries' : amount !== null && amount === owed ? (offsetTotal > 0 ? 'Settle net balance' : 'Settle in full') : 'Record payment'}
          disabled={!canSave}
          onPress={save}
        />
      </View>
    </View>
  );
}
