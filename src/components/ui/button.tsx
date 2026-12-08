import { triggerHaptic } from '@/lib/haptics';

import { PRESS_SCALE } from '@/constants/motion';

import { AppText } from './app-text';
import { PressScale } from './press-scale';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost';
  disabled?: boolean;
  className?: string;
  /** How it sits in its parent, e.g. `self-stretch`. */
  wrapperClassName?: string;
};

export function Button({ label, onPress, variant = 'primary', disabled, className = '', wrapperClassName }: ButtonProps) {
  const primary = variant === 'primary';
  return (
    <PressScale
      scaleTo={PRESS_SCALE.control}
      wrapperClassName={wrapperClassName}
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
      className={`h-14 items-center justify-center rounded-full active:opacity-70 ${
        primary ? 'bg-surfaceInverse' : 'border border-border bg-transparent'
      } ${disabled ? 'opacity-40' : ''} ${className}`}>
      <AppText className={`font-semibold ${primary ? 'text-textOnInverse' : 'text-ink'}`}>{label}</AppText>
    </PressScale>
  );
}
