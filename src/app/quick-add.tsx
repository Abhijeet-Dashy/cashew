import { triggerHaptic } from '@/lib/haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Keyboard, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountPadSheet } from '@/components/add-transaction/amount-pad-sheet';
import { CategoryPickerSheet } from '@/components/add-transaction/category-picker-sheet';
import { CategorySlot } from '@/components/add-transaction/category-slot';
import { DateTimeRow } from '@/components/add-transaction/date-time-row';
import { ImpactLines } from '@/components/impact-lines';
import { KeyboardSafeScroll } from '@/components/KeyboardSafeScroll';
import { KeyboardSafeView } from '@/components/KeyboardSafeView';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Colors } from '@/constants/theme';
import { Typography } from '@/constants/typography';
import {
  recordBorrowedExpense,
  recordExpense,
  recordIncome,
  recordSplitExpense,
  transferBetweenAccounts,
  transferBetweenStreams,
} from '@/db/services';
import { useKeyboardOpen } from '@/hooks/use-keyboard';
import type { Transaction } from '@/db/schema';
import {
  FinanceError,
  planAccountTransfer,
  planExpense,
  planIncome,
  assertAmount,
} from '@/lib/accounting';
import { resolveCta } from '@/lib/add-transaction';
import { cardAccent, resolveCardColor } from '@/lib/card-style';
import { resolveDefaultAccountId } from '@/lib/defaults';
import type { ImpactRow } from '@/lib/impact';
import { resolveLentShares } from '@/lib/ledger';
import { planStreamTransfer, streamProgress } from '@/lib/streams';
import { formatAmountInput, formatINR, parseAmountInput } from '@/lib/money';
import { applyKey } from '@/lib/numpad';
import { useBudgetStore } from '@/store/budget-store';
import { useSettingsStore } from '@/store/settings';
import { useSplitDraft } from '@/store/split-draft';

type Mode = 'expense' | 'income' | 'transfer';
type TransferMode = 'accounts' | 'sources';

const MODES = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
] as const;

const isMode = (v: unknown): v is Mode => v === 'expense' || v === 'income' || v === 'transfer';

/** Full-screen "Add Transaction": the keypad opens first for the amount, then slides away to the form. */
export default function QuickAddRoute() {
  const params = useLocalSearchParams<{ mode?: string; streamId?: string }>();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();

  const accounts = useBudgetStore((s) => s.accounts);
  const categories = useBudgetStore((s) => s.categories);
  const transactions = useBudgetStore((s) => s.transactions);
  const streams = useBudgetStore((s) => s.streams);
  const people = useBudgetStore((s) => s.people);

  // Opened from a stream's screen: that stream (and the account its money sits in) is pre-selected.
  const presetStream = params.streamId ? streams.find((st) => String(st.id) === params.streamId) : undefined;

  // Smart default: the account pinned in Settings, otherwise whichever the user last spent from / received into.
  const defaultMode = useSettingsStore((s) => s.settings.defaultAccountMode);
  const defaultAccountId = useMemo(() => resolveDefaultAccountId(defaultMode, transactions, accounts), [defaultMode, transactions, accounts]);

  const [mode, setMode] = useState<Mode>(isMode(params.mode) ? params.mode : 'expense');
  const [raw, setRaw] = useState('');
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState(() => new Date());
  const [error, setError] = useState<string | null>(null);

  // Step 1 is the keypad (open on arrival); closing it reveals step 2, the form.
  const [padOpen, setPadOpen] = useState(true);
  const [padSeen, setPadSeen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState<number | null>(presetStream?.targetAccountId ?? defaultAccountId);
  // Optional: the income stream this spend comes out of (tags it; no extra money moves).
  const [streamId, setStreamId] = useState<number | null>(presetStream?.id ?? null);

  const [kind, setKind] = useState<TransferMode>('accounts');
  const [toAccountId, setToAccountId] = useState<number | null>(null);
  const [fromStreamId, setFromStreamId] = useState<number | null>(presetStream?.id ?? null);
  const [toStreamId, setToStreamId] = useState<number | null>(null);

  const draft = useSplitDraft((s) => s.draft);
  const setDraft = useSplitDraft((s) => s.setDraft);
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
  const category = categories.find((b) => b.id === categoryId);
  const parentCategory = category?.parentCategoryId ? categories.find((c) => c.id === category.parentCategoryId) : undefined;
  const fromStream = streams.find((st) => st.id === fromStreamId);
  const toStream = streams.find((st) => st.id === toStreamId);

  const openPad = useCallback(() => {
    Keyboard.dismiss();
    setPickerOpen(false);
    setPadOpen(true);
  }, []);
  const closePad = useCallback(() => {
    setPadOpen(false);
    setPadSeen(true);
  }, []);
  const openPicker = useCallback(() => {
    Keyboard.dismiss();
    setPickerOpen(true);
  }, []);
  const closePicker = useCallback(() => setPickerOpen(false), []);

  // ---- Live Before → After preview (same pure rules the database write uses) -----------
  const preview = useMemo<{ rows: ImpactRow[]; problem?: string; overspend?: number; note?: string }>(() => {
    if (amount === null) return { rows: [] };
    try {
      if (mode === 'expense' && activeDraft?.kind === 'borrowed' && category) {
        // A friend paid: nothing moves yet. It's only logged as owed, and the category you pick
        // is remembered so the repayment can charge it later.
        assertAmount(amount);
        return {
          rows: [],
          note: `Nothing changes in your accounts or ${category.name} yet. You’ll owe ${personName(activeDraft.personId)} ${formatINR(amount)}; when you pay them back it comes out of your account and ${category.name}.`,
        };
      }
      if (mode === 'expense' && account && category) {
        const plan = planExpense(account, category, amount);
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
            // A category with no limit has no "left" to show; its spending is still tracked.
            ...(plan.snapshot.categoryRemainingBefore !== null && plan.snapshot.categoryRemainingAfter !== null
              ? [{ kind: 'category' as const, label: category.name, before: plan.snapshot.categoryRemainingBefore, after: plan.snapshot.categoryRemainingAfter, suffix: 'left' as const }]
              : []),
          ],
          overspend:
            plan.snapshot.categoryRemainingAfter !== null && plan.snapshot.categoryRemainingAfter < 0
              ? -plan.snapshot.categoryRemainingAfter
              : undefined,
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
      if (mode === 'transfer' && kind === 'sources' && fromStream && toStream) {
        const plan = planStreamTransfer(fromStream, toStream, amount);
        return {
          note: 'This changes both stream amounts, including what “Received” credits next time.',
          rows: [
            { kind: 'stream', label: fromStream.name, before: fromStream.amount, after: plan.newFromAmount, suffix: '' },
            { kind: 'stream', label: toStream.name, before: toStream.amount, after: plan.newToAmount, suffix: '' },
          ],
        };
      }
    } catch (e) {
      if (e instanceof FinanceError) return { rows: [], problem: e.message };
      throw e;
    }
    return { rows: [] };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- personName only reads people
  }, [amount, mode, kind, account, toAccount, category, fromStream, toStream, activeDraft, people]);

  // ---- What's needed before Save lights up ---------------------------------------------
  const canSave =
    amount !== null &&
    !preview.problem &&
    (mode === 'expense'
      ? !!category && (activeDraft?.kind === 'borrowed' || !!account)
      : mode === 'income'
        ? !!account
        : kind === 'accounts'
          ? !!account && !!toAccount && account.id !== toAccount.id
          : !!fromStream && !!toStream && fromStream.id !== toStream.id);

  const cta = resolveCta({ mode, amount, hasCategory: !!category, canSave });

  const leave = () => {
    if (router.canGoBack()) router.back();
  };

  const save = () => {
    if (amount === null) return;
    setError(null);
    try {
      let tx: Transaction;
      const timestamp = when.getTime();
      if (mode === 'expense' && activeDraft?.kind === 'borrowed' && category) {
        tx = recordBorrowedExpense({ amount, title: title.trim() || category.name, categoryId: category.id, personId: activeDraft.personId, timestamp });
      } else if (mode === 'expense' && activeDraft?.kind === 'lent' && account && category) {
        const { shares } = resolveLentShares(amount, activeDraft.config);
        tx = recordSplitExpense({ amount, title: title.trim() || category.name, accountId: account.id, categoryId: category.id, shares, streamId, timestamp });
      } else if (mode === 'expense' && account && category) {
        tx = recordExpense({ amount, title: title.trim() || category.name, accountId: account.id, categoryId: category.id, streamId, timestamp });
      } else if (mode === 'income' && account) {
        tx = recordIncome({ amount, title: title.trim() || 'Income', accountId: account.id, timestamp });
      } else if (mode === 'transfer' && kind === 'accounts' && account && toAccount) {
        tx = transferBetweenAccounts({ amount, fromAccountId: account.id, toAccountId: toAccount.id, timestamp });
      } else if (mode === 'transfer' && kind === 'sources' && fromStream && toStream) {
        tx = transferBetweenStreams({ amount, fromStreamId: fromStream.id, toStreamId: toStream.id, timestamp });
      } else {
        return;
      }
      triggerHaptic('success');
      const { refresh, showImpact } = useBudgetStore.getState();
      refresh();
      showImpact(tx.id);
      leave();
    } catch (e) {
      triggerHaptic('error');
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  const onCta = () => {
    if (cta.kind === 'enter-amount') openPad();
    else if (cta.kind === 'select-category') openPicker();
    else save();
  };

  const openSplitEditor = () => {
    if (amount === null) return openPad(); // the split maths needs a total
    router.push({ pathname: '/split-editor', params: { amount: String(amount) } });
  };

  // ---- Reusable pickers ----------------------------------------------------------------
  // `-mx-5` lets the pills scroll edge to edge while the rest of the form keeps its padding.
  const pills = (children: ReactNode) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-5" contentContainerClassName="gap-2.5 px-5" keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );

  const accountChips = (selected: number | null, onSelect: (id: number) => void, exclude?: number | null) =>
    pills(
      accounts
        .filter((a) => a.id !== exclude)
        .map((a) => (
          <Chip
            key={a.id}
            label={a.name}
            selected={a.id === selected}
            onPress={() => onSelect(a.id)}
            trailing={<AppText className={`text-xs ${a.id === selected ? 'text-textOnInverse/70' : 'text-muted'}`}>{formatINR(a.balance)}</AppText>}
          />
        )),
    );

  const streamChips = (selected: number | null, onSelect: (id: number) => void, exclude?: number | null) =>
    pills(
      streams
        .filter((st) => st.id !== exclude)
        .map((st) => (
          <Chip
            key={st.id}
            label={st.name}
            dotColor={cardAccent(resolveCardColor('stream', st))}
            selected={st.id === selected}
            onPress={() => onSelect(st.id)}
            trailing={<AppText className={`text-xs ${st.id === selected ? 'text-textOnInverse/70' : 'text-muted'}`}>{formatINR(st.amount)}</AppText>}
          />
        )),
    );

  const section = (label: string, children: ReactNode) => (
    <View className="mb-7">
      <AppText variant="label" className="mb-3">
        {label}
      </AppText>
      {children}
    </View>
  );

  // ---- Hero strip copy -----------------------------------------------------------------
  const heroTitle = mode === 'expense' ? (category?.name ?? 'Category') : mode === 'income' ? 'Income' : 'Transfer';
  const heroSubtitle =
    mode === 'expense'
      ? category
        ? (parentCategory?.name ?? (category.monthlyLimit === null ? `${formatINR(category.currentSpent)} spent` : `${formatINR(category.monthlyLimit - category.currentSpent)} left`))
        : 'Tap to choose'
      : mode === 'income'
        ? 'Money in'
        : kind === 'accounts'
          ? 'Between accounts'
          : 'Between sources';

  const splitSummary = activeDraft
    ? activeDraft.kind === 'borrowed'
      ? `${personName(activeDraft.personId)} paid`
      : `Split with ${activeDraft.config.personIds.length}`
    : null;

  return (
    <View className="flex-1 bg-canvas">
      <KeyboardSafeView topInset={insets.top}>
        {/* Header */}
        <View className="flex-row items-center gap-1 px-3 pb-4 pt-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
            onPress={() => {
              triggerHaptic('selection');
              leave();
            }}
            className="h-11 w-11 items-center justify-center rounded-full active:bg-surface">
            <MaterialCommunityIcons name="arrow-left" size={24} color={Colors.ink} />
          </Pressable>
          <AppText accessibilityRole="header" className="flex-1 font-bold text-3xl">
            Add Transaction
          </AppText>
        </View>

        <KeyboardSafeScroll className="flex-1" contentContainerClassName="px-5 pb-8">
          <View className="mb-5">
            <SegmentedControl
              options={[...MODES]}
              value={mode}
              onChange={(m) => {
                setMode(m);
                setError(null);
              }}
            />
          </View>

          {/* Hero: category square + amount */}
          <View className="mb-8 flex-row items-center gap-4 rounded-3xl border border-border bg-surface p-5">
            <CategorySlot mode={mode} category={category} onPress={openPicker} />
            <View className="flex-1">
              <AppText className="font-semibold text-base" numberOfLines={1}>
                {heroTitle}
              </AppText>
              <AppText variant="caption" numberOfLines={1}>
                {heroSubtitle}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Amount ${amount === null ? 'not set' : formatINR(amount)}. Edit amount`}
              onPress={() => {
                triggerHaptic('selection');
                openPad();
              }}
              hitSlop={8}
              className="max-w-[55%] shrink active:opacity-70">
              <AppText
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[Typography.figureBold, { lineHeight: 46 }]}
                className={`text-right font-bold text-4xl ${raw === '' ? 'text-muted' : 'text-ink'}`}>
                ₹{formatAmountInput(raw)}
              </AppText>
            </Pressable>
          </View>

          {/* 1. Date & time */}
          <View className="mb-7">
            <DateTimeRow value={when} onChange={setWhen} />
          </View>

          {/* 2. Paid from / Received in / Transfer from & to */}
          {mode === 'transfer' ? (
            <>
              <View className="mb-7">
                <SegmentedControl<TransferMode>
                  options={[
                    { value: 'accounts', label: 'Accounts' },
                    { value: 'sources', label: 'Sources' },
                  ]}
                  value={kind}
                  onChange={(k) => {
                    setKind(k);
                    setError(null);
                  }}
                />
                <AppText variant="caption" className="mt-2">
                  {kind === 'accounts' ? 'Moves money you hold — not counted as spending.' : 'Moves allocation between streams — no account balance changes.'}
                </AppText>
              </View>
              {kind === 'accounts' ? (
                <>
                  {section(
                    'From',
                    accountChips(accountId, (id) => {
                      setAccountId(id);
                      if (toAccountId === id) setToAccountId(null);
                    }),
                  )}
                  {section('To', accountChips(toAccountId, setToAccountId, accountId))}
                </>
              ) : streams.length < 2 ? (
                <AppText variant="caption" className="mb-7">
                  Add at least two streams to move money between sources.
                </AppText>
              ) : (
                <>
                  {section(
                    'From source',
                    streamChips(fromStreamId, (id) => {
                      setFromStreamId(id);
                      if (toStreamId === id) setToStreamId(null);
                      setError(null);
                    }),
                  )}
                  {section('To source', streamChips(toStreamId, setToStreamId, fromStreamId))}
                </>
              )}
            </>
          ) : (mode === 'expense' && activeDraft?.kind !== 'borrowed') || mode === 'income' ? (
            section(mode === 'expense' ? 'Paid from' : 'Received in', accountChips(accountId, setAccountId))
          ) : null}

          {/* 3. From a stream (optional) */}
          {mode === 'expense' && activeDraft?.kind !== 'borrowed' && streams.length > 0
            ? section(
                'From a stream (optional)',
                pills(
                  <>
                    <Chip label="None" selected={streamId === null} onPress={() => setStreamId(null)} />
                    {streams.map((st) => {
                      const p = streamProgress(st, transactions, new Date());
                      return (
                        <Chip
                          key={st.id}
                          label={st.name}
                          dotColor={cardAccent(resolveCardColor('stream', st))}
                          selected={st.id === streamId}
                          onPress={() => {
                            setStreamId(st.id);
                            setAccountId(st.targetAccountId); // its money sits in this account; change it above if not
                          }}
                          trailing={<AppText className={`text-xs ${st.id === streamId ? 'text-textOnInverse/70' : 'text-muted'}`}>{formatINR(Math.max(0, p.total - p.spent))} left</AppText>}
                        />
                      );
                    })}
                  </>,
                ),
              )
            : null}

          {/* 4. Split, lent or borrowed */}
          {mode === 'expense' ? (
            <View className="mb-7">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={splitSummary ? `Split, lent or borrowed: ${splitSummary}. Edit` : 'Split, lent or borrowed'}
                onPress={() => {
                  triggerHaptic('selection');
                  openSplitEditor();
                }}
                className="h-14 flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 active:opacity-70">
                <MaterialCommunityIcons name="account-multiple-outline" size={20} color={splitSummary ? Colors.ink : Colors.muted} />
                <AppText className="flex-1 font-semibold text-base" numberOfLines={1}>
                  Split, lent or borrowed
                </AppText>
                {splitSummary ? (
                  <View className="max-w-[45%] rounded-full border border-border bg-elevated px-3 py-1">
                    <AppText variant="caption" className="font-semibold text-ink" numberOfLines={1}>
                      {splitSummary}
                    </AppText>
                  </View>
                ) : null}
                <MaterialCommunityIcons name="chevron-right" size={16} color={Colors.muted} />
              </Pressable>
            </View>
          ) : null}

          {/* 5. Title */}
          {mode !== 'transfer' ? (
            <View className="mb-7 h-14 flex-row items-center rounded-2xl border border-border bg-elevated px-4">
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder={mode === 'expense' ? 'What was it for?' : 'Where did it come from?'}
                placeholderTextColor={Colors.muted}
                selectionColor={Colors.ink}
                returnKeyType="done"
                maxLength={60}
                className="flex-1 font-medium text-base text-ink"
              />
            </View>
          ) : null}

          {/* 6. Compact Before → After preview */}
          {amount !== null ? (
            preview.rows.length > 0 ? (
              <View className="rounded-2xl border border-border bg-surface px-4 py-3.5">
                <ImpactLines rows={preview.rows} />
                {preview.overspend ? (
                  <AppText variant="caption" className="mt-2 text-alert">
                    This takes {category?.name} {formatINR(preview.overspend)} over budget.
                  </AppText>
                ) : null}
                {preview.note ? (
                  <AppText variant="caption" className="mt-2">
                    {preview.note}
                  </AppText>
                ) : null}
              </View>
            ) : preview.problem || preview.note ? (
              <View className="rounded-2xl border border-border bg-surface px-4 py-3.5">
                <AppText variant="caption" className={preview.problem ? 'text-alert' : ''}>
                  {preview.problem ?? preview.note}
                </AppText>
              </View>
            ) : mode === 'expense' && !category ? (
              <AppText variant="caption" className="px-1">
                Pick a category to see how this changes your balance.
              </AppText>
            ) : null
          ) : null}
        </KeyboardSafeScroll>

        {/* Smart sticky CTA */}
        <View className="border-t border-border bg-canvas px-5 pt-3" style={{ paddingBottom: keyboardOpen ? 12 : Math.max(insets.bottom, 12) }}>
          {error ? (
            <AppText variant="caption" className="mb-2 text-center text-outflow">
              {error}
            </AppText>
          ) : null}
          <Button label={cta.label} disabled={!cta.enabled} onPress={onCta} />
        </View>
      </KeyboardSafeView>

      {/* Step 1: numpad, presented on arrival and re-openable from the amount / CTA */}
      <AmountPadSheet
        visible={padOpen}
        raw={raw}
        onKey={(k) => {
          setRaw((cur) => applyKey(cur, k));
          setError(null);
        }}
        confirmLabel={padSeen ? 'Done' : 'Next'}
        onConfirm={closePad}
        onDismiss={closePad}
      />

      <CategoryPickerSheet
        visible={pickerOpen}
        categories={categories}
        selectedId={categoryId}
        onSelect={(id) => {
          setCategoryId(id);
          setError(null);
        }}
        onClose={closePicker}
        onCreate={() => router.replace('/category-editor')}
        onManage={() => router.push('/categories')}
      />
    </View>
  );
}
