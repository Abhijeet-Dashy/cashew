import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { triggerHaptic } from '@/lib/haptics';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { IconBadge } from '@/components/ui/icon-badge';
import { Pastels } from '@/constants/theme';
import { Typography } from '@/constants/typography';
import { timeParts, withPickedDate, withPickedTime } from '@/lib/add-transaction';
import { formatDayLabel } from '@/lib/dates';

type PickerMode = 'date' | 'time';

type DateTimeRowProps = { value: Date; onChange: (next: Date) => void };

/**
 * Calendar badge + day on the left ("Today", tap for the date picker), `HH : MM` pills on the right
 * (tap for the time picker). Android opens its native dialogs; iOS expands an inline picker below.
 */
export function DateTimeRow({ value, onChange }: DateTimeRowProps) {
  const [open, setOpen] = useState<PickerMode | null>(null);
  const time = timeParts(value);

  const pick = (mode: PickerMode) => {
    triggerHaptic('selection');
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode,
        is24Hour: false,
        onChange: (event, picked) => {
          if (event.type !== 'set' || !picked) return;
          onChange(mode === 'date' ? withPickedDate(value, picked) : withPickedTime(value, picked));
        },
      });
      return;
    }
    setOpen((cur) => (cur === mode ? null : mode));
  };

  const pillBorder = (mode: PickerMode) => (open === mode ? 'border-muted' : 'border-border');

  return (
    <View>
      <View className="flex-row items-center justify-between">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Date: ${formatDayLabel(value.getTime())}. Change date`}
          onPress={() => pick('date')}
          className={`h-12 flex-row items-center gap-2.5 rounded-full border bg-surface py-1 pl-1.5 pr-4 active:opacity-70 ${pillBorder('date')}`}>
          <IconBadge glyph="calendar-blank-outline" color={Pastels.dustyBlue} size={36} />
          <AppText className="font-semibold text-base">{formatDayLabel(value.getTime())}</AppText>
        </Pressable>

        <View className="flex-row items-center gap-1.5">
          <TimePill label={time.hh} accessibilityLabel={`Hour ${time.hh}. Change time`} borderClass={pillBorder('time')} onPress={() => pick('time')} />
          <AppText className="font-bold text-lg text-muted">:</AppText>
          <TimePill label={time.mm} accessibilityLabel={`Minute ${time.mm}. Change time`} borderClass={pillBorder('time')} onPress={() => pick('time')} />
          <AppText variant="meta" className="ml-1 w-7">
            {time.meridiem}
          </AppText>
        </View>
      </View>

      {Platform.OS === 'ios' && open ? (
        <View className="mt-3 overflow-hidden rounded-2xl border border-border bg-surface py-1">
          <DateTimePicker
            value={value}
            mode={open}
            display={open === 'date' ? 'inline' : 'spinner'}
            themeVariant="dark"
            onChange={(_, picked) => {
              if (picked) onChange(open === 'date' ? withPickedDate(value, picked) : withPickedTime(value, picked));
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

function TimePill({ label, borderClass, onPress, accessibilityLabel }: { label: string; borderClass: string; onPress: () => void; accessibilityLabel: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className={`h-12 w-14 items-center justify-center rounded-2xl border bg-surface active:opacity-70 ${borderClass}`}>
      <AppText className="text-lg" style={Typography.mono}>
        {label}
      </AppText>
    </Pressable>
  );
}
