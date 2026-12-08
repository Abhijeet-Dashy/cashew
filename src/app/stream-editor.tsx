import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { DateField } from '@/components/ui/date-field';
import { AmountField, TextField } from '@/components/ui/fields';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Colors } from '@/constants/theme';
import { createStream, deleteStream, updateStream } from '@/db/services';
import type { StreamRecurrence } from '@/db/schema';
import { FinanceError } from '@/lib/accounting';
import { CARD_SWATCHES, resolveCardColor } from '@/lib/card-style';
import { formatINR, parseAmountInput, toRupees } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';

export default function StreamEditorRoute() {
  return (
    <BottomSheet>
      <StreamEditor />
    </BottomSheet>
  );
}

function StreamEditor() {
  const close = useSheetClose();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useBudgetStore((s) => s.streams.find((x) => String(x.id) === id));
  const accounts = useBudgetStore((s) => s.accounts);
  const streamCount = useBudgetStore((s) => s.streams.length);
  const refresh = useBudgetStore((s) => s.refresh);

  const [name, setName] = useState(existing?.name ?? '');
  const [amount, setAmount] = useState(existing ? String(toRupees(existing.amount)) : '');
  const [accountId, setAccountId] = useState<number | null>(existing?.targetAccountId ?? accounts[0]?.id ?? null);
  const [recurrence, setRecurrence] = useState<StreamRecurrence>(existing?.recurrence ?? 'recurring');
  const [expectedDay, setExpectedDay] = useState<number | null>(existing?.expectedDay ?? null);
  // Optional custom window, e.g. 5 Nov – 31 Jan. Off = the current month (recurring) or open-ended.
  const [customWindow, setCustomWindow] = useState(existing?.startDate != null || existing?.endDate != null);
  const [startDate, setStartDate] = useState<Date | null>(existing?.startDate != null ? new Date(existing.startDate) : null);
  const [endDate, setEndDate] = useState<Date | null>(existing?.endDate != null ? new Date(existing.endDate) : null);
  const [color, setColor] = useState<string>(() => (existing ? resolveCardColor('stream', existing) : CARD_SWATCHES[streamCount % CARD_SWATCHES.length]!.hex));
  const [error, setError] = useState<string | null>(null);

  const parsedAmount = parseAmountInput(amount);
  const canSave = name.trim() !== '' && parsedAmount !== null && parsedAmount > 0 && accountId !== null;

  const save = () => {
    if (!canSave || parsedAmount === null || accountId === null) return;
    try {
      const input = {
        name,
        amount: parsedAmount,
        targetAccountId: accountId,
        recurrence,
        expectedDay: recurrence === 'recurring' ? expectedDay : null,
        startDate: customWindow ? (startDate?.getTime() ?? null) : null,
        endDate: customWindow ? (endDate?.getTime() ?? null) : null,
        color,
        cardColor: color,
        icon: existing?.icon ?? 'cash',
      };
      if (existing) updateStream(existing.id, input);
      else createStream(input);
      triggerHaptic('success');
      refresh();
      close();
    } catch (e) {
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  const remove = () => {
    if (!existing) return;
    Alert.alert(
      `Delete ${existing.name}?`,
      'The income it already logged stays in your history. Only the stream itself is removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteStream(existing.id);
            triggerHaptic('warning');
            refresh();
            close();
          },
        },
      ],
    );
  };

  const stepDay = (delta: number) => {
    triggerHaptic('selection');
    setExpectedDay((d) => Math.min(31, Math.max(1, (d ?? 1) + delta)));
  };

  return (
    <View className="px-5">
      <AppText variant="title" className="mb-5">
        {existing ? 'Edit stream' : 'New income stream'}
      </AppText>

      <AppText variant="label" className="mb-2">Name</AppText>
      <View className="mb-5">
        <TextField value={name} onChangeText={setName} placeholder="e.g. Internship, Freelance" autoFocus={!existing} />
      </View>

      <AppText variant="label" className="mb-2">Amount</AppText>
      <AmountField value={amount} onChangeText={setAmount} placeholder="0" className="mb-5 self-start" />

      <AppText variant="label" className="mb-2">Goes into</AppText>
      <View className="mb-5 flex-row flex-wrap gap-2">
        {accounts.map((a) => (
          <Chip
            key={a.id}
            label={a.name}
            selected={a.id === accountId}
            onPress={() => setAccountId(a.id)}
            trailing={<AppText className={`text-xs ${a.id === accountId ? 'text-textOnInverse/70' : 'text-muted'}`}>{formatINR(a.balance)}</AppText>}
          />
        ))}
      </View>

      <AppText variant="label" className="mb-2">How often</AppText>
      <View className="mb-5">
        <SegmentedControl
          options={[
            { value: 'recurring', label: 'Recurring' },
            { value: 'one_time', label: 'One-time' },
          ]}
          value={recurrence}
          onChange={setRecurrence}
        />
      </View>

      {recurrence === 'recurring' ? (
        <>
          <AppText variant="label" className="mb-2">Usually paid on</AppText>
          <View className="mb-5 flex-row items-center gap-3">
            <Chip label="Any day" selected={expectedDay === null} onPress={() => setExpectedDay(null)} />
            <Pressable accessibilityRole="button" accessibilityLabel="Earlier day" onPress={() => stepDay(-1)} className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
              <MaterialCommunityIcons name="minus" size={20} color={Colors.ink} />
            </Pressable>
            <AppText className={`w-8 text-center font-semibold ${expectedDay === null ? 'text-muted' : ''}`} style={{ fontVariant: ['tabular-nums'] }}>
              {expectedDay ?? '–'}
            </AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Later day" onPress={() => stepDay(1)} className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
              <MaterialCommunityIcons name="plus" size={20} color={Colors.ink} />
            </Pressable>
          </View>
        </>
      ) : null}

      <AppText variant="label" className="mb-2">Time window</AppText>
      <View className="mb-3 flex-row gap-2">
        <Chip label={recurrence === 'recurring' ? 'Each month' : 'No end date'} selected={!customWindow} onPress={() => setCustomWindow(false)} />
        <Chip label="Custom dates" selected={customWindow} onPress={() => setCustomWindow(true)} />
      </View>
      {customWindow ? (
        <View className="mb-5 flex-row items-center gap-3">
          <View className="flex-1">
            <AppText variant="caption" className="mb-1.5">From</AppText>
            <DateField label="Start date" value={startDate} onChange={setStartDate} placeholder="Start" />
          </View>
          <View className="flex-1">
            <AppText variant="caption" className="mb-1.5">Until (included)</AppText>
            <DateField label="End date" value={endDate} onChange={setEndDate} placeholder="End" />
          </View>
        </View>
      ) : (
        <View className="mb-5" />
      )}

      <AppText variant="label" className="mb-2">Card colour</AppText>
      <View className="mb-5 flex-row flex-wrap gap-3">
        {CARD_SWATCHES.map(({ hex: c, name: swatch }) => (
          <Pressable
            key={c}
            accessibilityRole="button"
            accessibilityLabel={swatch}
            accessibilityState={{ selected: c === color }}
            onPress={() => {
              triggerHaptic('selection');
              setColor(c);
            }}
            style={{ backgroundColor: c, borderColor: c === color ? Colors.ink : Colors.border }}
            className="h-9 w-9 rounded-full border-2"
          />
        ))}
      </View>

      {error ? <AppText variant="caption" className="mb-3 text-center text-outflow">{error}</AppText> : null}
      <Button label={existing ? 'Save changes' : 'Add stream'} onPress={save} disabled={!canSave} />
      {existing ? <Button label="Delete stream" variant="ghost" onPress={remove} className="mt-3" /> : null}
    </View>
  );
}
