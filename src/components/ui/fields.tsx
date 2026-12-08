import { TextInput, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { Typography } from '@/constants/typography';

import { AppText } from './app-text';

type AmountFieldProps = {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  className?: string;
};

/** ₹-prefixed decimal field. Digits and one decimal point only. */
export function AmountField({ value, onChangeText, placeholder, className = '' }: AmountFieldProps) {
  return (
    <View className={`h-12 min-w-28 flex-row items-center rounded-2xl border border-border bg-elevated px-4 ${className}`}>
      <AppText className="mr-1 text-muted">₹</AppText>
      <TextInput
        value={value}
        onChangeText={(t) => onChangeText(t.replace(/[^0-9.]/g, ''))}
        placeholder={placeholder}
        placeholderTextColor={Colors.muted}
        keyboardType="decimal-pad"
        selectionColor={Colors.ink}
        style={Typography.figure}
        className="flex-1 font-semibold text-base text-ink"
      />
    </View>
  );
}

type TextFieldProps = {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  maxLength?: number;
};

export function TextField({ value, onChangeText, placeholder, autoFocus, maxLength = 40 }: TextFieldProps) {
  return (
    <View className="h-12 flex-row items-center rounded-2xl border border-border bg-surface px-4">
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Colors.muted}
        selectionColor={Colors.ink}
        autoFocus={autoFocus}
        maxLength={maxLength}
        returnKeyType="done"
        className="flex-1 font-medium text-base text-ink"
      />
    </View>
  );
}
