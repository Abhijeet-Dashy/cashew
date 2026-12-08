import { View } from 'react-native';

type ProgressBarProps = {
  /** 0–1; clamped. */
  progress: number;
  color: string;
  /** Overrides the dark-surface track, e.g. on a coloured card. */
  trackColor?: string;
};

export function ProgressBar({ progress, color, trackColor }: ProgressBarProps) {
  const pct = Math.max(0, Math.min(1, progress)) * 100;
  return (
    <View className="h-1.5 overflow-hidden rounded-full bg-border" style={trackColor ? { backgroundColor: trackColor } : undefined}>
      <View style={{ width: `${pct}%`, backgroundColor: color }} className="h-full rounded-full" />
    </View>
  );
}
