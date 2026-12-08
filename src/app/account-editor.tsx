import { useLocalSearchParams } from 'expo-router';
import { triggerHaptic } from '@/lib/haptics';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { AmountField, TextField } from '@/components/ui/fields';
import { ACCOUNT_ICON_FOR_TYPE } from '@/constants/icons';
import { correctAccountBalance, createAccount, deleteAccount, updateAccount } from '@/db/services';
import { ACCOUNT_TYPES, type AccountType } from '@/db/schema';
import { FinanceError } from '@/lib/accounting';
import { parseAmountInput, toRupees } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';

const TYPE_LABEL: Record<AccountType, string> = { bank: 'Bank / UPI', cash: 'Cash', savings: 'Savings' };

export default function AccountEditorRoute() {
  return (
    <BottomSheet>
      <AccountEditor />
    </BottomSheet>
  );
}

function AccountEditor() {
  const close = useSheetClose();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useBudgetStore((s) => s.accounts.find((a) => String(a.id) === id));
  const refresh = useBudgetStore((s) => s.refresh);

  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<AccountType>(existing?.type ?? 'bank');
  const [balance, setBalance] = useState(existing ? String(toRupees(existing.balance)) : '');
  const [limit, setLimit] = useState(existing?.monthlySpendingLimit != null ? String(toRupees(existing.monthlySpendingLimit)) : '');
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    try {
      const parsed = parseAmountInput(limit);
      const monthlySpendingLimit = parsed !== null && parsed > 0 ? parsed : null;
      if (existing) {
        const target = parseAmountInput(balance);
        if (target === null) throw new FinanceError('Enter the balance.');
        updateAccount(existing.id, { name, type, icon: ACCOUNT_ICON_FOR_TYPE[type], monthlySpendingLimit });
        // A different balance is recorded as a correction, so the history still explains the number.
        if (target !== existing.balance) correctAccountBalance(existing.id, target);
      } else {
        createAccount({ name, type, icon: ACCOUNT_ICON_FOR_TYPE[type], balance: parseAmountInput(balance) ?? 0, monthlySpendingLimit });
      }
      triggerHaptic('success');
      refresh();
      close();
    } catch (e) {
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  const confirmDelete = () => {
    if (!existing) return;
    Alert.alert(`Delete ${existing.name}?`, 'This only works for an account with no transactions.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          try {
            deleteAccount(existing.id);
            triggerHaptic('success');
            refresh();
            close();
          } catch (e) {
            setError(e instanceof FinanceError ? e.message : 'Couldn’t delete that. Please try again.');
          }
        },
      },
    ]);
  };

  return (
    <View className="px-5">
      <AppText variant="title" className="mb-5">
        {existing ? 'Edit account' : 'New account'}
      </AppText>

      <AppText variant="label" className="mb-2">Name</AppText>
      <View className="mb-5">
        <TextField value={name} onChangeText={setName} placeholder="e.g. HDFC, Wallet" autoFocus={!existing} />
      </View>

      <AppText variant="label" className="mb-2">Type</AppText>
      <View className="mb-5 flex-row flex-wrap gap-2">
        {ACCOUNT_TYPES.map((t) => (
          <Chip key={t} label={TYPE_LABEL[t]} selected={t === type} onPress={() => setType(t)} />
        ))}
      </View>

      <AppText variant="label" className="mb-2">{existing ? 'Balance' : 'Balance right now'}</AppText>
      <AmountField value={balance} onChangeText={setBalance} placeholder="0" className="mb-2 self-start" />
      {existing ? (
        <AppText variant="caption" className="mb-5">
          Changing it logs a “Balance correction” (income if higher, expense if lower) so your history still adds up.
        </AppText>
      ) : (
        <View className="mb-3" />
      )}

      <AppText variant="label" className="mb-2">Monthly spending limit (optional)</AppText>
      <AmountField value={limit} onChangeText={setLimit} placeholder="No limit" className="mb-2 self-start" />
      <AppText variant="caption" className="mb-5">
        A cap on what you spend from this account each month. Leave it empty for none.
      </AppText>

      {error ? <AppText variant="caption" className="mb-3 text-center text-outflow">{error}</AppText> : null}
      <Button label={existing ? 'Save changes' : 'Add account'} onPress={save} disabled={name.trim() === ''} />
      {existing ? <Button label="Delete account" variant="ghost" onPress={confirmDelete} className="mt-3" /> : null}
    </View>
  );
}
