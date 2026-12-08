import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { formatWhen } from '@/lib/dates';

import { AppText } from './app-text';

type DateTimeFieldProps = { value: Date; onChange: (next: Date) => void };

/** Editable date + time. Defaults to "now" at the call site. */
export function DateTimeField({ value, onChange }: DateTimeFieldProps) {
  if (Platform.OS === 'ios') {
    return (
      <View className="flex-row items-center gap-2">
        <MaterialCommunityIcons name="clock-outline" size={18} color={Colors.muted} />
        <DateTimePicker
          value={value}
          mode="datetime"
          display="compact"
          themeVariant="dark"
          onChange={(_, date) => {
            if (date) onChange(date);
          }}
        />
      </View>
    );
  }

  // Android has no combined picker: pick the date, then the time.
  const openPicker = () => {
    DateTimePickerAndroid.open({
      value,
      mode: 'date',
      onChange: (event, date) => {
        if (event.type !== 'set' || !date) return;
        DateTimePickerAndroid.open({
          value: date,
          mode: 'time',
          onChange: (timeEvent, time) => {
            if (timeEvent.type === 'set' && time) onChange(time);
          },
        });
      },
    });
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Change date and time"
      onPress={openPicker}
      className="h-10 flex-row items-center gap-2 self-start rounded-full border border-border bg-surface px-4 active:opacity-70">
      <MaterialCommunityIcons name="clock-outline" size={16} color={Colors.muted} />
      <AppText variant="caption" className="text-ink">
        {formatWhen(value.getTime())}
      </AppText>
    </Pressable>
  );
}
