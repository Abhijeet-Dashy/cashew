import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Keyboard, Pressable, ScrollView, TextInput, View } from 'react-native';

import { ImpactLines } from '@/components/impact-lines';
import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { DateTimeField } from '@/components/ui/datetime-field';
import { Numpad } from '@/components/ui/numpad';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Colors } from '@/constants/theme';
import {
  recordBorrowedExpense,
  recordExpense,
  recordIncome,
  recordSplitExpense,
  transferBetweenAccounts,
  transferBetweenBuckets,
} from '@/db/services';
import type { Transaction } from '@/db/schema';
import {
  FinanceError,
  bucketRemaining,
  planAccountTransfer,
  planBucketTransfer,
  planExpense,
  planIncome,
  assertAmount,
} from '@/lib/accounting';
import { pickDefaultAccountId } from '@/lib/defaults';
import type { ImpactRow } from '@/lib/impact';
import { resolveLentShares } from '@/lib/ledger';
import { formatAmountInput, formatINR, parseAmountInput } from '@/lib/money';
import { applyKey } from '@/lib/numpad';
import { useBudgetStore } from '@/store/budget-store';
import { useSplitDraft } from '@/store/split-draft';

type Mode = 'expense' | 'income' | 'transfer';
type TransferKind = 'accounts' | 'buckets';

const MODES = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
] as const;

const isMode = (v: unknown): v is Mode => v === 'expense' || v === 'income' || v === 'transfer';

export default function QuickAddRoute() {
  return (
    <BottomSheet>
      <QuickAddForm />
    </BottomSheet>
  );
}

function QuickAddForm() {
  const close = useSheetClose();
  const params = useLocalSearchParams<{ mode?: string }>();

  const accounts = useBudgetStore((s) => s.accounts);
  const buckets = useBudgetStore((s) => s.buckets);
  const transactions = useBudgetStore((s) => s.transactions);

  // Smart default: whichever account the user last spent from / received into.
  const defaultAccountId = useMemo(() => pickDefaultAccountId(transactions, accounts), [transactions, accounts]);

  const [mode, setMode] = useState<Mode>(isMode(params.mode) ? params.mode : 'expense');
  const [raw, setRaw] = useState('');
  const [title, setTitle] = useState('');
  const [titleFocused, setTitleFocused] = useState(false);
  const [when, setWhen] = useState(() => new Date());
  const [error, setError] = useState<string | null>(null);

  const [bucketId, setBucketId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState<number | null>(defaultAccountId);

  const [kind, setKind] = useState<TransferKind>('accounts');
  const [toAccountId, setToAccountId] = useState<number | null>(null);
  const [fromBucketId, setFromBucketId] = useState<number | null>(null);
  const [toBucketId, setToBucketId] = useState<number | null>(null);

  const draft = useSplitDraft((s) => s.draft);
  const setDraft = useSplitDraft((s) => s.setDraft);
  const people = useBudgetStore((s) => s.people);
  // A split belongs to this one entry: start clean and never leak into the next.
  useEffect(() => {
    setDraft(null);
    return () => setDraft(null);
  }, [setDraft]);

  const amount = parseAmountInput(raw);
  // Splits only apply to expenses.
  const activeDraft = mode === 'expense' ? draft : null;
  const personName = (id: number) => people.find((p) => p.id === id)?.name ?? '?';
  const account = accounts.find((a) => a.id === accountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);
  const bucket = buckets.find((b) => b.id === bucketId);
  const fromBucket = buckets.find((b) => b.id === fromBucketId);
  const toBucket = buckets.find((b) => b.id === toBucketId);

  // ---- Live Before → After preview (same pure rules the database write uses) -----------
  const preview = useMemo<{ rows: ImpactRow[]; problem?: string; overspend?: number; note?: string }>(() => {
    if (amount === null) return { rows: [] };
    try {
      if (mode === 'expense' && activeDraft?.kind === 'borrowed' && bucket) {
        // A friend paid: nothing moves yet. It's only logged as owed, and the bucket you pick
        // is remembered so the repayment can charge it later.
        assertAmount(amount);
        return {
          rows: [],
          note: `Nothing changes in your accounts or ${bucket.name} yet. You’ll owe ${personName(activeDraft.personId)} ${formatINR(amount)}; when you pay them back it comes out of your account and ${bucket.name}.`,
        };
      }
      if (mode === 'expense' && account && bucket) {
        const plan = planExpense(account, bucket, amount);
        let note: string | undefined;
        if (activeDraft?.kind === 'lent') {
          const { shares, userShare } = resolveLentShares(amount, activeDraft.config);
          const owed = shares.reduce((sum, s) => sum + s.amount, 0);
          note = `You pay the full ${formatINR(amount)} now. Friends owe you ${formatINR(owed)}; your share is ${formatINR(userShare)}.`;
        }
        return {
          note,
          rows: [
            { kind: 'account', label: account.name, before: plan.snapshot.accountBalanceBefore, after: plan.snapshot.accountBalanceAfter, suffix: '' },
            { kind: 'bucket', label: bucket.name, before: plan.snapshot.bucketRemainingBefore, after: plan.snapshot.bucketRemainingAfter, suffix: 'left' },
          ],
          overspend: plan.snapshot.bucketRemainingAfter < 0 ? -plan.snapshot.bucketRemainingAfter : undefined,
        };
      }
      if (mode === 'income' && account) {
        const plan = planIncome(account, amount);
        return { rows: [{ kind: 'account', label: account.name, before: plan.snapshot.accountBalanceBefore, after: plan.snapshot.accountBalanceAfter, suffix: '' }] };
      }
      if (mode === 'transfer' && kind === 'accounts' && account && toAccount) {
        const plan = planAccountTransfer(account, toAccount, amount);
        return {
          rows: [
            { kind: 'account', label: account.name, before: account.balance, after: plan.newFromBalance, suffix: '' },
            { kind: 'account', label: toAccount.name, before: toAccount.balance, after: plan.newToBalance, suffix: '' },
          ],
        };
      }
      if (mode === 'transfer' && kind === 'buckets' && fromBucket && toBucket) {
        const plan = planBucketTransfer(fromBucket, toBucket, amount);
        return {
          rows: [
            { kind: 'bucket', label: fromBucket.name, before: bucketRemaining(fromBucket), after: plan.snapshot.bucketRemainingAfter, suffix: 'left' },
            { kind: 'bucket', label: toBucket.name, before: bucketRemaining(toBucket), after: plan.newToLimit - toBucket.currentSpent, suffix: 'left' },
          ],
        };
      }
    } catch (e) {
      if (e instanceof FinanceError) return { rows: [], problem: e.message };
      throw e;
    }
    return { rows: [] };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- personName only reads people
  }, [amount, mode, kind, account, toAccount, bucket, fromBucket, toBucket, activeDraft, people]);

  // ---- What's needed before Save lights up ---------------------------------------------
  const canSave =
    amount !== null &&
    !preview.problem &&
    (mode === 'expense'
      ? !!bucket && (activeDraft?.kind === 'borrowed' || !!account)
      : mode === 'income'
        ? !!account
        : kind === 'accounts'
          ? !!account && !!toAccount && account.id !== toAccount.id
          : !!fromBucket && !!toBucket && fromBucket.id !== toBucket.id);

  const save = () => {
    if (amount === null) return;
    setError(null);
    try {
      let tx: Transaction;
      const timestamp = when.getTime();
      if (mode === 'expense' && activeDraft?.kind === 'borrowed' && bucket) {
        tx = recordBorrowedExpense({ amount, title: title.trim() || bucket.name, bucketId: bucket.id, personId: activeDraft.personId, timestamp });
      } else if (mode === 'expense' && activeDraft?.kind === 'lent' && account && bucket) {
        const { shares } = resolveLentShares(amount, activeDraft.config);
        tx = recordSplitExpense({ amount, title: title.trim() || bucket.name, accountId: account.id, bucketId: bucket.id, shares, timestamp });
      } else if (mode === 'expense' && account && bucket) {
        tx = recordExpense({ amount, title: title.trim() || bucket.name, accountId: account.id, bucketId: bucket.id, timestamp });
      } else if (mode === 'income' && account) {
        tx = recordIncome({ amount, title: title.trim() || 'Income', accountId: account.id, timestamp });
      } else if (mode === 'transfer' && kind === 'accounts' && account && toAccount) {
        tx = transferBetweenAccounts({ amount, fromAccountId: account.id, toAccountId: toAccount.id, timestamp });
      } else if (mode === 'transfer' && kind === 'buckets' && fromBucket && toBucket) {
        tx = transferBetweenBuckets({ amount, fromBucketId: fromBucket.id, toBucketId: toBucket.id, timestamp });
      } else {
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const { refresh, showImpact } = useBudgetStore.getState();
      refresh();
      showImpact(tx.id);
      close();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  const noBuckets = buckets.length === 0;

  // ---- Reusable pickers ----------------------------------------------------------------
  const accountChips = (selected: number | null, onSelect: (id: number) => void, exclude?: number | null) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-5" keyboardShouldPersistTaps="handled">
      {accounts
        .filter((a) => a.id !== exclude)
        .map((a) => (
          <Chip
            key={a.id}
            label={a.name}
            selected={a.id === selected}
            onPress={() => onSelect(a.id)}
            trailing={<AppText className={`text-xs ${a.id === selected ? 'text-canvas/70' : 'text-muted'}`}>{formatINR(a.balance)}</AppText>}
          />
        ))}
    </ScrollView>
  );

  const bucketChips = (selected: number | null, onSelect: (id: number) => void, exclude?: number | null) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-5" keyboardShouldPersistTaps="handled">
      {buckets
        .filter((b) => b.id !== exclude)
        .map((b) => (
          <Chip
            key={b.id}
            label={b.name}
            dotColor={b.color}
            selected={b.id === selected}
            onPress={() => onSelect(b.id)}
            trailing={<AppText className={`text-xs ${b.id === selected ? 'text-canvas/70' : 'text-muted'}`}>{formatINR(bucketRemaining(b))} left</AppText>}
          />
        ))}
    </ScrollView>
  );

  const label = (text: string) => (
    <AppText variant="label" className="mb-2 px-5">
      {text}
    </AppText>
  );

  return (
    <View className="flex-shrink">
      <View className="mb-3 px-5">
        <SegmentedControl options={[...MODES]} value={mode} onChange={(m) => { setMode(m); setError(null); }} />
      </View>

      <ScrollView className="flex-shrink" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {/* Amount — tap to bring the keypad back after typing a title */}
        <View className="items-center px-5 pb-3 pt-2" onTouchEnd={() => Keyboard.dismiss()}>
          <AppText
            adjustsFontSizeToFit
            numberOfLines={1}
            style={{ fontVariant: ['tabular-nums'] }}
            className={`font-bold text-5xl ${raw === '' ? 'text-border' : 'text-ink'}`}>
            ₹{formatAmountInput(raw)}
          </AppText>
        </View>

        {/* Live Before → After */}
        <View className="mx-5 mb-4 min-h-[56px] justify-center rounded-2xl border border-border bg-surface px-4 py-3">
          {preview.rows.length > 0 ? (
            <>
              <ImpactLines rows={preview.rows} />
              {preview.overspend ? (
                <AppText variant="caption" className="mt-2 text-alert">
                  This takes {bucket?.name} {formatINR(preview.overspend)} over budget.
                </AppText>
              ) : null}
              {preview.note ? (
                <AppText variant="caption" className="mt-2">
                  {preview.note}
                </AppText>
              ) : null}
            </>
          ) : (
            <AppText variant="caption" className={preview.problem ? 'text-alert' : ''}>
              {preview.problem ?? preview.note ?? 'Type an amount to see how it changes your balance.'}
            </AppText>
          )}
        </View>

        {mode !== 'transfer' ? (
          <View className="mx-5 mb-4 h-12 flex-row items-center rounded-2xl border border-border bg-surface px-4">
            <TextInput
              value={title}
              onChangeText={setTitle}
              onFocus={() => setTitleFocused(true)}
              onBlur={() => setTitleFocused(false)}
              placeholder={mode === 'expense' ? 'What was it for?' : 'Where did it come from?'}
              placeholderTextColor={Colors.muted}
              selectionColor={Colors.ink}
              returnKeyType="done"
              maxLength={60}
              className="flex-1 font-medium text-base text-ink"
            />
          </View>
        ) : null}

        {mode === 'expense' ? (
          <View className="mb-4">
            {label('Bucket')}
            {noBuckets ? (
              <View className="px-5">
                <Button label="Create a bucket first" variant="ghost" onPress={() => router.replace('/bucket-editor')} />
              </View>
            ) : (
              bucketChips(bucketId, setBucketId)
            )}
          </View>
        ) : null}

        {(mode === 'expense' && activeDraft?.kind !== 'borrowed') || mode === 'income' ? (
          <View className="mb-4">
            {label(mode === 'expense' ? 'Paid from' : 'Received in')}
            {accountChips(accountId, setAccountId)}
          </View>
        ) : null}

        {mode === 'expense' ? (
          <View className="mb-4 px-5">
            {activeDraft ? (
              <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
                <Ionicons name="people-outline" size={20} color={Colors.muted} />
                <View className="flex-1">
                  <AppText className="font-semibold text-sm" numberOfLines={1}>
                    {activeDraft.kind === 'borrowed'
                      ? `${personName(activeDraft.personId)} paid your share`
                      : `Split with ${activeDraft.config.personIds.map(personName).join(', ')}`}
                  </AppText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/split-editor', params: { amount: String(amount ?? 0) } })}
                  hitSlop={8}
                  className="active:opacity-60">
                  <AppText variant="caption" className="font-semibold text-ink">Edit</AppText>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: amount === null }}
                disabled={amount === null}
                onPress={() => router.push({ pathname: '/split-editor', params: { amount: String(amount ?? 0) } })}
                className={`h-11 flex-row items-center gap-2 self-start rounded-full border border-border px-4 active:opacity-70 ${amount === null ? 'opacity-40' : ''}`}>
                <Ionicons name="people-outline" size={16} color={Colors.ink} />
                <AppText className="font-semibold text-sm">Split, lent or borrowed</AppText>
                <Ionicons name="chevron-forward" size={14} color={Colors.muted} />
              </Pressable>
            )}
            {!activeDraft && amount === null ? (
              <AppText variant="caption" className="mt-1.5">Enter an amount first.</AppText>
            ) : null}
          </View>
        ) : null}

        {mode === 'transfer' ? (
          <>
            <View className="mb-4 px-5">
              <SegmentedControl
                options={[
                  { value: 'accounts', label: 'Between accounts' },
                  { value: 'buckets', label: 'Between buckets' },
                ]}
                value={kind}
                onChange={(k) => { setKind(k); setError(null); }}
              />
              <AppText variant="caption" className="mt-2">
                {kind === 'accounts' ? 'Moves money you hold — not counted as spending.' : 'Moves budget you haven’t spent yet — not counted as spending.'}
              </AppText>
            </View>
            <View className="mb-4">
              {label('From')}
              {kind === 'accounts'
                ? accountChips(accountId, (id) => {
                    setAccountId(id);
                    if (toAccountId === id) setToAccountId(null);
                  })
                : bucketChips(fromBucketId, (id) => {
                    setFromBucketId(id);
                    if (toBucketId === id) setToBucketId(null);
                  })}
            </View>
            <View className="mb-4">
              {label('To')}
              {kind === 'accounts' ? accountChips(toAccountId, setToAccountId, accountId) : bucketChips(toBucketId, setToBucketId, fromBucketId)}
            </View>
          </>
        ) : null}

        <View className="mb-3 px-5">
          <DateTimeField value={when} onChange={setWhen} />
        </View>
      </ScrollView>

      {titleFocused ? null : <Numpad onKey={(k) => { setRaw((cur) => applyKey(cur, k)); setError(null); }} />}

      <View className="mt-2 px-5">
        {error ? <AppText variant="caption" className="mb-2 text-center text-outflow">{error}</AppText> : null}
        <Button
          label={titleFocused ? 'Done' : mode === 'expense' ? 'Save expense' : mode === 'income' ? 'Save income' : 'Move money'}
          disabled={titleFocused ? false : !canSave}
          onPress={titleFocused ? () => Keyboard.dismiss() : save}
        />
      </View>
    </View>
  );
}
