import { View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Amount } from '@/components/ui/amount';
import type { ImpactRow } from '@/lib/impact';

/** "UPI  ₹12,400 → ₹10,400" / "Food  ₹3,200 → ₹1,200 left" — the mindful Before → After view. */
export function ImpactLines({ rows }: { rows: ImpactRow[] }) {
  if (rows.length === 0) return null;
  return (
    <View className="gap-2.5">
      {rows.map((row) => {
        // A category dipping below zero is the one time we nudge with amber.
        const overspent = row.kind === 'category' && row.after < 0;
        return (
          <View key={`${row.kind}-${row.label}`} className="flex-row items-center justify-between">
            <AppText variant="caption" numberOfLines={1} className="mr-3 flex-shrink">
              {row.label}
            </AppText>
            <View className="flex-row items-center gap-1.5">
              <Amount paise={row.before} variant="caption" />
              <AppText variant="caption">→</AppText>
              <Amount
                paise={row.after}
                tone={overspent ? 'alert' : 'neutral'}
                className="font-semibold text-sm"
              />
              {row.suffix ? <AppText variant="caption">{row.suffix}</AppText> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
