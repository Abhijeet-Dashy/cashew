import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { View } from 'react-native';

import { ManageScreen } from '@/components/manage-screen';
import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { IconBadge } from '@/components/ui/icon-badge';
import { PressScale } from '@/components/ui/press-scale';
import { openCardCustomizer } from '@/components/wallet-cards';
import { Colors } from '@/constants/theme';
import { cardAccent, resolveCardColor } from '@/lib/card-style';
import { triggerHaptic } from '@/lib/haptics';
import { formatINR } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';

const TYPE_LABEL = { bank: 'Bank / UPI', cash: 'Cash', savings: 'Savings' } as const;

/** Manage accounts: balance, type and optional monthly limit at a glance; tap one to edit or delete it. */
export default function AccountsScreen() {
  const accounts = useBudgetStore((s) => s.accounts);

  return (
    <ManageScreen title="Accounts" addLabel="New account" onAdd={() => router.push('/account-editor')}>
      {accounts.length === 0 ? (
        <EmptyState glyph="₹" title="No accounts yet" message="Add the places your money lives: bank, cash or savings." actionLabel="Add an account" onAction={() => router.push('/account-editor')} />
      ) : (
        <View className="gap-2.5">
          {accounts.map((a) => (
            <PressScale
              key={a.id}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${a.name}`}
              onPress={() => {
                triggerHaptic('selection');
                router.push({ pathname: '/account-editor', params: { id: String(a.id) } });
              }}
              accessibilityHint="Long press to customize this card"
              onLongPress={() => openCardCustomizer('account', a.id)}
              delayLongPress={350}
              className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-70">
              <IconBadge icon={a.icon} color={cardAccent(resolveCardColor('account', a))} size={44} />
              <View className="flex-1">
                <AppText className="font-semibold text-base" numberOfLines={1}>
                  {a.name}
                </AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {TYPE_LABEL[a.type]}
                  {a.monthlySpendingLimit !== null ? ` · ${formatINR(a.monthlySpendingLimit)} / mo limit` : ''}
                </AppText>
              </View>
              <Amount paise={a.balance} className="font-semibold" />
              <MaterialCommunityIcons name="chevron-right" size={16} color={Colors.muted} />
            </PressScale>
          ))}
        </View>
      )}
    </ManageScreen>
  );
}
