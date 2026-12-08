import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { Colors } from '@/constants/theme';
import { triggerHaptic } from '@/lib/haptics';

/** The subtle round gear that opens Settings. Sits at the top-right of Home, Activity and Insights. */
export function SettingsButton({ className = '' }: { className?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      hitSlop={8}
      onPress={() => {
        triggerHaptic('selection');
        router.push('/settings');
      }}
      className={`h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70 ${className}`}>
      <MaterialCommunityIcons name="cog-outline" size={18} color={Colors.ink} />
    </Pressable>
  );
}
