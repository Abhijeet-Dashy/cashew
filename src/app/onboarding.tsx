import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { BucketColors, Colors } from '@/constants/theme';
import { createInitialSetup } from '@/db/services';
import type { AccountType } from '@/db/schema';
import { parseAmountInput } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';

type AccountDraft = { key: string; name: string; type: AccountType; icon: string; on: boolean; value: string };
type BucketDraft = { key: string; name: string; icon: string; value: string };

const INITIAL_ACCOUNTS: AccountDraft[] = [
  { key: 'bank', name: 'Bank / UPI', type: 'bank', icon: 'bank', on: true, value: '' },
  { key: 'cash', name: 'Cash', type: 'cash', icon: 'cash', on: true, value: '' },
  { key: 'savings', name: 'Savings', type: 'savings', icon: 'piggy-bank', on: false, value: '' },
];

const INITIAL_BUCKETS: BucketDraft[] = [
  { key: 'food', name: 'Food', icon: 'utensils', value: '5000' },
  { key: 'travel', name: 'Travel', icon: 'bus', value: '2000' },
  { key: 'misc', name: 'Misc', icon: 'shapes', value: '3000' },
];

function AmountInput({ value, onChangeText, placeholder }: { value: string; onChangeText: (v: string) => void; placeholder: string }) {
  return (
    <View className="h-12 min-w-28 flex-row items-center rounded-2xl border border-border bg-elevated px-4">
      <AppText className="mr-1 text-muted">₹</AppText>
      <TextInput
        value={value}
        onChangeText={(t) => onChangeText(t.replace(/[^0-9.]/g, ''))}
        placeholder={placeholder}
        placeholderTextColor={Colors.muted}
        keyboardType="decimal-pad"
        selectionColor={Colors.ink}
        style={{ fontVariant: ['tabular-nums'] }}
        className="flex-1 font-semibold text-base text-ink"
      />
    </View>
  );
}

export default function OnboardingScreen() {
  const refresh = useBudgetStore((s) => s.refresh);
  const [accounts, setAccounts] = useState(INITIAL_ACCOUNTS);
  const [buckets, setBuckets] = useState(INITIAL_BUCKETS);
  const [error, setError] = useState<string | null>(null);

  const patchAccount = (key: string, patch: Partial<AccountDraft>) =>
    setAccounts((list) => list.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  const patchBucket = (key: string, patch: Partial<BucketDraft>) =>
    setBuckets((list) => list.map((b) => (b.key === key ? { ...b, ...patch } : b)));

  const selectedAccounts = accounts.filter((a) => a.on);

  const finish = () => {
    if (selectedAccounts.length === 0) {
      setError('Pick at least one place your money lives.');
      return;
    }
    try {
      createInitialSetup({
        accounts: selectedAccounts.map((a) => ({
          name: a.name,
          type: a.type,
          icon: a.icon,
          balance: parseAmountInput(a.value) ?? 0,
        })),
        buckets: buckets
          .map((b, i) => ({ b, limit: parseAmountInput(b.value), color: BucketColors[i % BucketColors.length] }))
          .filter((x) => x.limit !== null)
          .map(({ b, limit, color }) => ({ name: b.name, icon: b.icon, monthlyLimit: limit as number, color })),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // The root layout's guard swaps onboarding for the tabs as soon as an account exists.
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    }
  };

  return (
    <Screen>
      <AppText variant="hero" className="mb-3 text-4xl">
        Spend with{'\n'}your eyes open.
      </AppText>
      <AppText variant="caption" className="mb-10 leading-5">
        Tell us where your money lives and how you want to split it up. You can change all of this later.
      </AppText>

      <AppText variant="label" className="mb-3">
        Where your money lives
      </AppText>
      <View className="mb-10 gap-3">
        {accounts.map((a) => (
          <Card key={a.key} className="flex-row items-center justify-between py-4">
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: a.on }}
              onPress={() => {
                Haptics.selectionAsync();
                patchAccount(a.key, { on: !a.on });
              }}
              className="flex-1 flex-row items-center gap-3">
              <View className={`h-5 w-5 rounded-full border ${a.on ? 'border-ink bg-ink' : 'border-muted'}`} />
              <AppText className={a.on ? '' : 'text-muted'}>{a.name}</AppText>
            </Pressable>
            {a.on ? (
              <AmountInput value={a.value} onChangeText={(v) => patchAccount(a.key, { value: v })} placeholder="Balance" />
            ) : null}
          </Card>
        ))}
      </View>

      <AppText variant="label" className="mb-3">
        Monthly buckets
      </AppText>
      <View className="mb-10 gap-3">
        {buckets.map((b, i) => (
          <Card key={b.key} className="flex-row items-center justify-between py-4">
            <View className="flex-row items-center gap-3">
              <View style={{ backgroundColor: BucketColors[i % BucketColors.length] }} className="h-3 w-3 rounded-full" />
              <AppText>{b.name}</AppText>
            </View>
            <AmountInput value={b.value} onChangeText={(v) => patchBucket(b.key, { value: v })} placeholder="Limit" />
          </Card>
        ))}
      </View>

      {error ? <AppText className="mb-4 text-center text-outflow">{error}</AppText> : null}
      <Button label="Start tracking" onPress={finish} />
    </Screen>
  );
}
