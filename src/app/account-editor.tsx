import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { AmountField, TextField } from '@/components/ui/fields';
import { ACCOUNT_ICON_FOR_TYPE } from '@/constants/icons';
import { createAccount, updateAccount } from '@/db/services';
import { ACCOUNT_TYPES, type AccountType } from '@/db/schema';
import { FinanceError } from '@/lib/accounting';
import { parseAmountInput } from '@/lib/money';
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
  const [opening, setOpening] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    try {
      if (existing) {
        updateAccount(existing.id, { name, type, icon: ACCOUNT_ICON_FOR_TYPE[type] });
      } else {
        createAccount({ name, type, icon: ACCOUNT_ICON_FOR_TYPE[type], balance: parseAmountInput(opening) ?? 0 });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      refresh();
      close();
    } catch (e) {
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  return (
    <ScrollView className="flex-shrink" keyboardShouldPersistTaps="handled" contentContainerClassName="px-5 pb-2">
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

      {existing ? (
        <AppText variant="caption" className="mb-5">
          Balances change through transactions so your history always adds up. To correct a balance, add an income or expense.
        </AppText>
      ) : (
        <>
          <AppText variant="label" className="mb-2">Balance right now</AppText>
          <AmountField value={opening} onChangeText={setOpening} placeholder="0" className="mb-5 self-start" />
        </>
      )}

      {error ? <AppText variant="caption" className="mb-3 text-center text-outflow">{error}</AppText> : null}
      <Button label={existing ? 'Save changes' : 'Add account'} onPress={save} disabled={name.trim() === ''} />
    </ScrollView>
  );
}
