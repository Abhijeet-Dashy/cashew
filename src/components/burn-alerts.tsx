import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Colors } from '@/constants/theme';
import type { BurnAlert } from '@/lib/safe-to-spend';

/** Amber nudges for categories spending faster than the calendar. Calm, tappable, never red. */
export function BurnAlerts({ alerts, tappable = true }: { alerts: readonly BurnAlert[]; tappable?: boolean }) {
  if (alerts.length === 0) return null;
  return (
    <View className="mb-8 gap-2">
      {alerts.map((a) => (
        <Pressable
          key={`${a.kind}-${a.id}`}
          disabled={!tappable}
          accessibilityRole="button"
          onPress={() =>
            router.push({ pathname: a.kind === 'account' ? '/account-editor' : '/category-editor', params: { id: String(a.id) } })
          }
          className="flex-row items-center gap-3 rounded-2xl border border-alert/30 bg-alert/10 px-4 py-3 active:opacity-70">
          <MaterialCommunityIcons name={a.level === 'over' ? 'alert-circle-outline' : 'fire'} size={20} color={Colors.alert} />
          <AppText className="flex-1 text-sm">{a.message}</AppText>
        </Pressable>
      ))}
    </View>
  );
}
