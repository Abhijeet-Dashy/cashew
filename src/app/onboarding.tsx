import { triggerHaptic } from '@/lib/haptics';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { KeyboardSafeView } from '@/components/KeyboardSafeView';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AmountField } from '@/components/ui/fields';
import { Screen } from '@/components/ui/screen';
import { DEFAULT_CATEGORIES, categoryNameKey } from '@/constants/default-categories';
import { CategoryColors } from '@/constants/theme';
import { createInitialSetup } from '@/db/services';
import type { AccountType } from '@/db/schema';
import { parseAmountInput } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';

type AccountDraft = { key: string; name: string; type: AccountType; icon: string; on: boolean; value: string };
type CategoryDraft = { key: string; name: string; icon: string; value: string };

const INITIAL_ACCOUNTS: AccountDraft[] = [
  { key: 'bank', name: 'Bank / UPI', type: 'bank', icon: 'bank', on: true, value: '' },
  { key: 'cash', name: 'Cash', type: 'cash', icon: 'cash', on: true, value: '' },
  { key: 'savings', name: 'Savings', type: 'savings', icon: 'piggy-bank', on: false, value: '' },
];

// The rest of the default categories are added right after setup (see `ensureDefaultCategoriesOnce`).
const INITIAL_CATEGORIES: CategoryDraft[] = [
  { key: 'food', name: 'Food', icon: 'silverware-fork-knife', value: '5000' },
  { key: 'travel', name: 'Travel', icon: 'airplane', value: '2000' },
  { key: 'misc', name: 'Misc', icon: 'shape-outline', value: '3000' },
];

/** A default category keeps its own colour; anything else cycles through the pastel palette. */
const colorFor = (name: string, i: number): string =>
  DEFAULT_CATEGORIES.find((d) => categoryNameKey(d.name) === categoryNameKey(name))?.color ?? (CategoryColors[i % CategoryColors.length] as string);

export default function OnboardingScreen() {
  const refresh = useBudgetStore((s) => s.refresh);
  const [accounts, setAccounts] = useState(INITIAL_ACCOUNTS);
  const [categories, setCategories] = useState(INITIAL_CATEGORIES);
  const [error, setError] = useState<string | null>(null);

  const patchAccount = (key: string, patch: Partial<AccountDraft>) =>
    setAccounts((list) => list.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  const patchCategory = (key: string, patch: Partial<CategoryDraft>) =>
    setCategories((list) => list.map((b) => (b.key === key ? { ...b, ...patch } : b)));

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
        categories: categories
          .map((b, i) => {
            // A blank (or zero) limit just means "track it, don't cap it".
            const limit = parseAmountInput(b.value);
            return {
              name: b.name,
              icon: b.icon,
              monthlyLimit: limit !== null && limit > 0 ? limit : null,
              color: colorFor(b.name, i),
            };
          }),
      });
      triggerHaptic('success');
      // The root layout's guard swaps onboarding for the tabs as soon as an account exists.
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    }
  };

  return (
    <KeyboardSafeView>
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
                  triggerHaptic('selection');
                  patchAccount(a.key, { on: !a.on });
                }}
                className="flex-1 flex-row items-center gap-3">
                <View className={`h-5 w-5 rounded-full border ${a.on ? 'border-surfaceInverse bg-surfaceInverse' : 'border-muted'}`} />
                <AppText className={a.on ? '' : 'text-muted'}>{a.name}</AppText>
              </Pressable>
              {a.on ? (
                <AmountField value={a.value} onChangeText={(v) => patchAccount(a.key, { value: v })} placeholder="Balance" />
              ) : null}
            </Card>
          ))}
        </View>

        <AppText variant="label" className="mb-3">
          Spending categories
        </AppText>
        <AppText variant="caption" className="mb-3">
          Add a monthly limit if you want a cap. Leave it empty to just track.
        </AppText>
        <View className="mb-10 gap-3">
          {categories.map((b, i) => (
            <Card key={b.key} className="flex-row items-center justify-between py-4">
              <View className="flex-row items-center gap-3">
                <View style={{ backgroundColor: colorFor(b.name, i) }} className="h-3 w-3 rounded-full" />
                <AppText>{b.name}</AppText>
              </View>
              <AmountField value={b.value} onChangeText={(v) => patchCategory(b.key, { value: v })} placeholder="No limit" />
            </Card>
          ))}
        </View>

        {error ? <AppText className="mb-4 text-center text-outflow">{error}</AppText> : null}
        <Button label="Start tracking" onPress={finish} />
      </Screen>
    </KeyboardSafeView>
  );
}
