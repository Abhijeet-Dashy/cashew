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
import { useBudgetStore } from '@/store/budget-store';

/** Manage income streams: amount, schedule and the account each pays into; tap one to edit or delete it. */
export default function StreamsScreen() {
  const streams = useBudgetStore((s) => s.streams);
  const accounts = useBudgetStore((s) => s.accounts);
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? 'Account';

  return (
    <ManageScreen title="Streams" addLabel="New stream" onAdd={() => router.push('/stream-editor')}>
      {streams.length === 0 ? (
        <EmptyState glyph="＋" title="No income streams yet" message="Add your stipend, salary or freelance work, then tap Received when the money lands." actionLabel="Add a stream" onAction={() => router.push('/stream-editor')} />
      ) : (
        <View className="gap-2.5">
          {streams.map((s) => (
            <PressScale
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${s.name}`}
              onPress={() => {
                triggerHaptic('selection');
                router.push({ pathname: '/stream-editor', params: { id: String(s.id) } });
              }}
              accessibilityHint="Long press to customize this card"
              onLongPress={() => openCardCustomizer('stream', s.id)}
              delayLongPress={350}
              className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-70">
              <IconBadge icon={s.icon} color={cardAccent(resolveCardColor('stream', s))} size={44} />
              <View className="flex-1">
                <AppText className="font-semibold text-base" numberOfLines={1}>
                  {s.name}
                </AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {s.recurrence === 'recurring' ? 'Recurring' : 'One-time'} · into {accountName(s.targetAccountId)}
                </AppText>
              </View>
              <Amount paise={s.amount} className="font-semibold" />
              <MaterialCommunityIcons name="chevron-right" size={16} color={Colors.muted} />
            </PressScale>
          ))}
        </View>
      )}
    </ManageScreen>
  );
}
