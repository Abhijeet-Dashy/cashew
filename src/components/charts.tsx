import { View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Amount } from '@/components/ui/amount';
import { Colors } from '@/constants/theme';
import { useTheme } from '@/store/settings';

/** Vertical bars on a shared baseline; the last bar is emphasised. Plain Views, no chart library. */
export function BarChart({
  values,
  labels,
  height = 96,
  color = Colors.ink,
}: {
  values: readonly number[];
  labels?: readonly string[];
  height?: number;
  color?: string;
}) {
  const { palette } = useTheme();
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  return (
    <View>
      <View className="flex-row items-end gap-1.5" style={{ height }}>
        {values.map((v, i) => {
          const last = i === values.length - 1;
          return (
            <View key={i} className="flex-1 justify-end" style={{ height }}>
              <View
                style={{
                  height: Math.max(v === 0 ? 2 : 4, (Math.abs(v) / max) * height),
                  backgroundColor: v === 0 ? palette.border : color,
                  opacity: last ? 1 : 0.45,
                }}
                className="w-full rounded-t-md"
              />
            </View>
          );
        })}
      </View>
      {labels ? (
        <View className="mt-2 flex-row gap-1.5">
          {labels.map((l, i) => (
            <AppText key={i} variant="meta" className="flex-1 text-center text-[10px]" numberOfLines={1}>
              {l}
            </AppText>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A labelled horizontal bar: name, amount, share of the largest value. */
export function HBarRow({
  label,
  paise,
  fraction,
  color,
  note,
}: {
  label: string;
  paise: number;
  /** 0–1 width of the bar. */
  fraction: number;
  color: string;
  note?: string;
}) {
  return (
    <View className="mb-4">
      <View className="mb-1.5 flex-row items-center justify-between">
        <View className="mr-3 flex-1 flex-row items-center gap-2">
          <View style={{ backgroundColor: color }} className="h-2.5 w-2.5 rounded-full" />
          <AppText className="flex-shrink font-medium text-sm" numberOfLines={1}>
            {label}
          </AppText>
        </View>
        <Amount paise={paise} className="font-semibold text-sm" />
      </View>
      <View className="h-1.5 overflow-hidden rounded-full bg-border">
        <View style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%`, backgroundColor: color }} className="h-full rounded-full" />
      </View>
      {note ? (
        <AppText variant="meta" className="mt-1">
          {note}
        </AppText>
      ) : null}
    </View>
  );
}
