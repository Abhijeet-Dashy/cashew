import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { formatShortDate } from '@/lib/streams';

import { AppText } from './app-text';

type DateFieldProps = { value: Date | null; onChange: (next: Date) => void; placeholder?: string; label: string };

/** A date (no time). Shows a small pill; tapping opens the system picker. */
export function DateField({ value, onChange, placeholder = 'Pick a date', label }: DateFieldProps) {
  if (Platform.OS === 'ios') {
    return (
      <View className="flex-row items-center gap-2">
        <MaterialCommunityIcons name="calendar-blank-outline" size={18} color={Colors.muted} />
        <DateTimePicker
          value={value ?? new Date()}
          mode="date"
          display="compact"
          themeVariant="dark"
          accessibilityLabel={label}
          onChange={(_, date) => {
            if (date) onChange(date);
          }}
        />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() =>
        DateTimePickerAndroid.open({
          value: value ?? new Date(),
          mode: 'date',
          onChange: (event, date) => {
            if (event.type === 'set' && date) onChange(date);
          },
        })
      }
      className="h-11 flex-row items-center gap-2 rounded-full border border-border bg-surface px-4 active:opacity-70">
      <MaterialCommunityIcons name="calendar-blank-outline" size={16} color={Colors.muted} />
      <AppText variant="meta" className={`text-xs ${value ? 'text-ink' : 'text-muted'}`}>
        {value ? formatShortDate(value, new Date()) : placeholder}
      </AppText>
    </Pressable>
  );
}
