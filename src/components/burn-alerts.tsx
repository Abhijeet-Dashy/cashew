import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Colors } from '@/constants/theme';
import type { BurnAlert } from '@/lib/safe-to-spend';

/** Amber nudges for buckets spending faster than the calendar. Calm, tappable, never red. */
export function BurnAlerts({ alerts, tappable = true }: { alerts: readonly BurnAlert[]; tappable?: boolean }) {
  if (alerts.length === 0) return null;
  return (
    <View className="mb-8 gap-2">
      {alerts.map((a) => (
        <Pressable
          key={a.bucketId}
          disabled={!tappable}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/bucket-editor', params: { id: String(a.bucketId) } })}
          className="flex-row items-center gap-3 rounded-2xl border border-alert/30 bg-alert/10 px-4 py-3 active:opacity-70">
          <Ionicons name={a.level === 'over' ? 'alert-circle-outline' : 'flame-outline'} size={20} color={Colors.alert} />
          <AppText className="flex-1 text-sm">{a.message}</AppText>
        </Pressable>
      ))}
    </View>
  );
}
