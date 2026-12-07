import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { AmountField, TextField } from '@/components/ui/fields';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { findOrCreatePerson } from '@/db/services';
import { FinanceError } from '@/lib/accounting';
import { resolveLentShares, type LentConfig } from '@/lib/ledger';
import { formatINR, parseAmountInput, toRupees } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';
import { usePeopleSummary } from '@/store/people';
import { useSplitDraft } from '@/store/split-draft';

type Kind = 'lent' | 'borrowed';
type SplitMode = 'equal' | 'custom';
type Resolved =
  | { valid: true; shares: { personId: number; amount: number }[]; userShare: number }
  | { valid: false; problem: string };

export default function SplitEditorRoute() {
  return (
    <BottomSheet>
      <SplitEditor />
    </BottomSheet>
  );
}

function SplitEditor() {
  const close = useSheetClose();
  const params = useLocalSearchParams<{ amount?: string }>();
  const total = Number(params.amount) || 0;

  const refresh = useBudgetStore((s) => s.refresh);
  const { list: people } = usePeopleSummary();
  const { draft, setDraft } = useSplitDraft();

  const [kind, setKind] = useState<Kind>(draft?.kind ?? 'lent');
  const [selected, setSelected] = useState<number[]>(
    draft?.kind === 'lent' ? draft.config.personIds : draft?.kind === 'borrowed' ? [draft.personId] : [],
  );
  const [mode, setMode] = useState<SplitMode>(draft?.kind === 'lent' && draft.config.custom ? 'custom' : 'equal');
  const [includeMe, setIncludeMe] = useState(draft?.kind === 'lent' ? draft.config.includeMe : true);
  const [custom, setCustom] = useState<Record<number, string>>(() => {
    if (draft?.kind === 'lent' && draft.config.custom) {
      return Object.fromEntries(Object.entries(draft.config.custom).map(([id, p]) => [id, String(toRupees(p))]));
    }
    return {};
  });
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const nameOf = (id: number) => people.find((p) => p.person.id === id)?.person.name ?? '?';

  const toggle = (id: number) => {
    setError(null);
    if (kind === 'borrowed') return setSelected([id]);
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const addPerson = () => {
    try {
      const person = findOrCreatePerson(newName);
      refresh(); // chips update immediately; frequent names are remembered from now on
      Haptics.selectionAsync();
      setNewName('');
      setError(null);
      setSelected((cur) => (kind === 'borrowed' ? [person.id] : cur.includes(person.id) ? cur : [...cur, person.id]));
    } catch (e) {
      setError(e instanceof FinanceError ? e.message : 'Couldn’t add that person.');
    }
  };

  const switchKind = (k: Kind) => {
    setKind(k);
    setError(null);
    if (k === 'borrowed') setSelected((cur) => cur.slice(0, 1));
  };

  const switchMode = (m: SplitMode) => {
    setMode(m);
    setError(null);
    if (m === 'custom' && Object.keys(custom).length === 0 && selected.length > 0) {
      // start from the equal split so the user only tweaks what differs
      try {
        const { shares } = resolveLentShares(total, { personIds: selected, includeMe, custom: null });
        setCustom(Object.fromEntries(shares.map((s) => [s.personId, String(toRupees(s.amount))])));
      } catch {
        /* leave empty */
      }
    }
  };

  const config: LentConfig = useMemo(() => {
    if (mode === 'equal') return { personIds: selected, includeMe, custom: null };
    return {
      personIds: selected,
      includeMe,
      custom: Object.fromEntries(selected.map((id) => [id, parseAmountInput(custom[id] ?? '') ?? 0])),
    };
  }, [mode, selected, includeMe, custom]);

  // Live result (or the reason it isn't valid yet).
  const resolved = useMemo<Resolved | null>(() => {
    if (kind !== 'lent' || selected.length === 0) return null;
    try {
      return { valid: true, ...resolveLentShares(total, config) };
    } catch (e) {
      if (e instanceof FinanceError) return { valid: false, problem: e.message };
      throw e;
    }
  }, [kind, selected, total, config]);

  const canDone = kind === 'borrowed' ? selected.length === 1 : resolved?.valid === true;

  const done = () => {
    if (kind === 'borrowed') {
      const personId = selected[0];
      if (personId === undefined) return;
      setDraft({ kind: 'borrowed', personId });
    } else {
      setDraft({ kind: 'lent', config });
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    close();
  };

  const remove = () => {
    setDraft(null);
    close();
  };

  return (
    <ScrollView className="flex-shrink" keyboardShouldPersistTaps="handled" contentContainerClassName="px-5 pb-2">
      <AppText variant="title" className="mb-1">
        Split, lent or borrowed
      </AppText>
      <View className="mb-4 flex-row items-center gap-1">
        <AppText variant="caption">Bill total</AppText>
        <Amount paise={total} variant="caption" className="text-ink" />
      </View>

      <View className="mb-5">
        <SegmentedControl
          options={[
            { value: 'lent', label: 'I paid' },
            { value: 'borrowed', label: 'They paid my share' },
          ]}
          value={kind}
          onChange={switchKind}
        />
        <AppText variant="caption" className="mt-2">
          {kind === 'lent'
            ? 'You cover the full bill now. Friends owe you their share until they pay you back.'
            : 'A friend covered your share. Your budget takes the hit now; your account only when you pay them back.'}
        </AppText>
      </View>

      <AppText variant="label" className="mb-2">
        {kind === 'lent' ? 'Split with' : 'Who paid'}
      </AppText>
      <View className="mb-3 flex-row flex-wrap gap-2">
        {people.map(({ person }) => (
          <Chip key={person.id} label={person.name} selected={selected.includes(person.id)} onPress={() => toggle(person.id)} />
        ))}
      </View>
      <View className="mb-5 flex-row items-center gap-2">
        <View className="flex-1">
          <TextField value={newName} onChangeText={setNewName} placeholder="Add a new name" />
        </View>
        <View className="w-20">
          <Button label="Add" variant="ghost" onPress={addPerson} disabled={newName.trim() === ''} className="h-12" />
        </View>
      </View>

      {kind === 'lent' && selected.length > 0 ? (
        <>
          <View className="mb-4">
            <SegmentedControl
              options={[
                { value: 'equal', label: 'Equal' },
                { value: 'custom', label: 'Custom amounts' },
              ]}
              value={mode}
              onChange={switchMode}
            />
          </View>

          {mode === 'equal' ? (
            <View className="mb-4 flex-row">
              <Chip label={includeMe ? 'Including my share' : 'Not including me'} selected={includeMe} onPress={() => setIncludeMe((v) => !v)} />
            </View>
          ) : (
            <View className="mb-4 gap-3">
              {selected.map((id) => (
                <View key={id} className="flex-row items-center justify-between">
                  <AppText className="font-medium">{nameOf(id)}</AppText>
                  <AmountField
                    value={custom[id] ?? ''}
                    onChangeText={(v) => {
                      setError(null);
                      setCustom((cur) => ({ ...cur, [id]: v }));
                    }}
                    placeholder="0"
                  />
                </View>
              ))}
            </View>
          )}

          <View className="mb-5 rounded-2xl border border-border bg-surface p-4">
            {resolved?.valid ? (
              <View className="gap-2">
                {resolved.shares.map((s) => (
                  <View key={s.personId} className="flex-row items-center justify-between">
                    <AppText variant="caption">{nameOf(s.personId)} owes you</AppText>
                    <Amount paise={s.amount} tone="inflow" className="font-semibold text-sm" />
                  </View>
                ))}
                <View className="flex-row items-center justify-between border-t border-border pt-2">
                  <AppText variant="caption">Your share</AppText>
                  <Amount paise={resolved.userShare} className="font-semibold text-sm" />
                </View>
              </View>
            ) : (
              <AppText variant="caption" className="text-alert">
                {resolved && !resolved.valid ? resolved.problem : `Total ${formatINR(total)}`}
              </AppText>
            )}
          </View>
        </>
      ) : null}

      {error ? (
        <AppText variant="caption" className="mb-3 text-center text-outflow">
          {error}
        </AppText>
      ) : null}
      <Button label="Done" onPress={done} disabled={!canDone} />
      {draft ? <Button label="Remove split" variant="ghost" onPress={remove} className="mt-2" /> : null}
    </ScrollView>
  );
}
