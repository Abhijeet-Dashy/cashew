import { View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Typography } from '@/constants/typography';
import type { MonthSummary } from '@/lib/activity-months';
import { formatINR } from '@/lib/money';

/**
 * Compact cash-flow pill for the active month: ▾ outflow (left, coral), ▴ inflow (centre,
 * emerald) and = net (right, off-white). `inflow − outflow = net` exactly (see activity-months).
 */
export function MonthSummaryBar({ summary }: { summary: MonthSummary }) {
  return (
    <View className="flex-row items-center gap-2 rounded-full border border-border bg-surface px-4 py-3">
      <View className="flex-auto items-start">
        <AppText numberOfLines={1} adjustsFontSizeToFit className="font-semibold text-sm text-outflow" style={Typography.figure} accessibilityLabel={`Outflow ${formatINR(summary.outflow)}`}>
          {`▾ ${formatINR(summary.outflow)}`}
        </AppText>
      </View>
      <View className="flex-auto items-center">
        <AppText numberOfLines={1} adjustsFontSizeToFit className="font-semibold text-sm text-inflow" style={Typography.figure} accessibilityLabel={`Inflow ${formatINR(summary.inflow)}`}>
          {`▴ ${formatINR(summary.inflow)}`}
        </AppText>
      </View>
      <View className="flex-auto items-end">
        <AppText numberOfLines={1} adjustsFontSizeToFit className="font-semibold text-sm text-ink" style={Typography.figure} accessibilityLabel={`Net ${formatINR(summary.net, { sign: true })}`}>
          {`= ${formatINR(summary.net, { sign: true })}`}
        </AppText>
      </View>
    </View>
  );
}
