import * as Haptics from 'expo-haptics';

import { useSettingsStore } from '@/store/settings';

export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'warning' | 'error';

/**
 * The only way the app should touch `expo-haptics`. Does nothing when the user has turned
 * "Haptic feedback" off in Settings, so the preference is respected everywhere at once.
 */
export function triggerHaptic(kind: HapticKind): void {
  if (!useSettingsStore.getState().settings.hapticsEnabled) return;
  let pending: Promise<void>;
  switch (kind) {
    case 'selection':
      pending = Haptics.selectionAsync();
      break;
    case 'light':
      pending = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      break;
    case 'medium':
      pending = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      break;
    case 'success':
      pending = Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      break;
    case 'warning':
      pending = Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      break;
    case 'error':
      pending = Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      break;
  }
  pending.catch(() => {}); // a device without a haptic engine must never crash a save
}
