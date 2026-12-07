import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { AmountField, TextField } from '@/components/ui/fields';
import { BUCKET_ICON_KEYS, ICONS, type IconKey } from '@/constants/icons';
import { BucketColors, Colors } from '@/constants/theme';
import { createBucket, updateBucket } from '@/db/services';
import { FinanceError } from '@/lib/accounting';
import { parseAmountInput, toRupees } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';

export default function BucketEditorRoute() {
  return (
    <BottomSheet>
      <BucketEditor />
    </BottomSheet>
  );
}

function BucketEditor() {
  const close = useSheetClose();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useBudgetStore((s) => s.buckets.find((b) => String(b.id) === id));
  const bucketCount = useBudgetStore((s) => s.buckets.length);
  const refresh = useBudgetStore((s) => s.refresh);

  const [name, setName] = useState(existing?.name ?? '');
  const [limit, setLimit] = useState(existing ? String(toRupees(existing.monthlyLimit)) : '');
  const [color, setColor] = useState<string>(existing?.color ?? BucketColors[bucketCount % BucketColors.length]);
  const [icon, setIcon] = useState<string>(existing?.icon ?? 'tag');
  const [resetDay, setResetDay] = useState(existing?.resetDay ?? 1);
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    try {
      const monthlyLimit = parseAmountInput(limit) ?? 0;
      if (existing) {
        updateBucket(existing.id, { name, monthlyLimit, color, icon, resetDay });
      } else {
        createBucket({ name, monthlyLimit, color, icon, resetDay });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      refresh();
      close();
    } catch (e) {
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  const stepDay = (delta: number) => {
    Haptics.selectionAsync();
    setResetDay((d) => Math.min(28, Math.max(1, d + delta)));
  };

  return (
    <ScrollView className="flex-shrink" keyboardShouldPersistTaps="handled" contentContainerClassName="px-5 pb-2">
      <AppText variant="title" className="mb-5">
        {existing ? 'Edit bucket' : 'New bucket'}
      </AppText>

      <AppText variant="label" className="mb-2">Name</AppText>
      <View className="mb-5">
        <TextField value={name} onChangeText={setName} placeholder="e.g. Food, Travel" autoFocus={!existing} />
      </View>

      <AppText variant="label" className="mb-2">Monthly limit</AppText>
      <AmountField value={limit} onChangeText={setLimit} placeholder="0" className="mb-5 self-start" />

      <AppText variant="label" className="mb-2">Colour</AppText>
      <View className="mb-5 flex-row flex-wrap gap-3">
        {BucketColors.map((c) => (
          <Pressable
            key={c}
            accessibilityRole="button"
            accessibilityLabel="Pick colour"
            accessibilityState={{ selected: c === color }}
            onPress={() => {
              Haptics.selectionAsync();
              setColor(c);
            }}
            style={{ backgroundColor: c, borderColor: c === color ? Colors.ink : 'transparent' }}
            className="h-9 w-9 rounded-full border-2"
          />
        ))}
      </View>

      <AppText variant="label" className="mb-2">Icon</AppText>
      <View className="mb-5 flex-row flex-wrap gap-2">
        {BUCKET_ICON_KEYS.map((key: IconKey) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={key}
            accessibilityState={{ selected: key === icon }}
            onPress={() => {
              Haptics.selectionAsync();
              setIcon(key);
            }}
            className={`h-11 w-11 items-center justify-center rounded-full border ${key === icon ? 'border-ink bg-elevated' : 'border-border bg-surface'}`}>
            <Ionicons name={ICONS[key]} size={20} color={key === icon ? color : Colors.muted} />
          </Pressable>
        ))}
      </View>

      <AppText variant="label" className="mb-2">Resets on day</AppText>
      <View className="mb-5 flex-row items-center gap-4">
        <Pressable accessibilityRole="button" accessibilityLabel="Earlier day" onPress={() => stepDay(-1)} className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
          <Ionicons name="remove" size={20} color={Colors.ink} />
        </Pressable>
        <AppText className="w-10 text-center font-semibold" style={{ fontVariant: ['tabular-nums'] }}>{resetDay}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="Later day" onPress={() => stepDay(1)} className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
          <Ionicons name="add" size={20} color={Colors.ink} />
        </Pressable>
        <AppText variant="caption" className="flex-1">of each month</AppText>
      </View>

      {error ? <AppText variant="caption" className="mb-3 text-center text-outflow">{error}</AppText> : null}
      <Button label={existing ? 'Save changes' : 'Add bucket'} onPress={save} disabled={name.trim() === ''} />
    </ScrollView>
  );
}
