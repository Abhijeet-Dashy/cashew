import * as Haptics from 'expo-haptics';
import { Pressable } from 'react-native';

import { AppText } from './app-text';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost';
  disabled?: boolean;
  className?: string;
};

export function Button({ label, onPress, variant = 'primary', disabled, className = '' }: ButtonProps) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      className={`h-14 items-center justify-center rounded-full active:opacity-70 ${
        primary ? 'bg-ink' : 'border border-border bg-transparent'
      } ${disabled ? 'opacity-40' : ''} ${className}`}>
      <AppText className={`font-semibold ${primary ? 'text-canvas' : 'text-ink'}`}>{label}</AppText>
    </Pressable>
  );
}
