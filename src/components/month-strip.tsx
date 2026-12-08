import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { type MonthId, monthName, yearOfMonth } from '@/lib/activity-months';

/** Fixed tab width so every tab has a known offset: that is what lets us centre the active one. */
export const MONTH_TAB_WIDTH = 104;

type MonthStripProps = {
  months: readonly MonthId[];
  activeIndex: number;
  /** Months in a different year than this one get a small year label underneath. */
  currentYear: number;
  onSelect: (index: number) => void;
};

/** Horizontally scrollable month tabs. The active month is white with a 2px white underline pill. */
export function MonthStrip({ months, activeIndex, currentYear, onSelect }: MonthStripProps) {
  const listRef = useRef<FlatList<MonthId>>(null);
  const [width, setWidth] = useState(0);
  const placed = useRef(false);

  // Keep the active tab centred — jump on first placement, glide afterwards.
  useEffect(() => {
    if (width === 0) return;
    const max = Math.max(0, months.length * MONTH_TAB_WIDTH - width);
    const centred = activeIndex * MONTH_TAB_WIDTH - (width - MONTH_TAB_WIDTH) / 2;
    listRef.current?.scrollToOffset({ offset: Math.min(max, Math.max(0, centred)), animated: placed.current });
    placed.current = true;
  }, [activeIndex, width, months.length]);

  return (
    <FlatList
      ref={listRef}
      data={months}
      extraData={activeIndex}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      keyExtractor={(id) => String(id)}
      getItemLayout={(_, index) => ({ length: MONTH_TAB_WIDTH, offset: MONTH_TAB_WIDTH * index, index })}
      style={{ flexGrow: 0 }}
      renderItem={({ item, index }) => {
        const active = index === activeIndex;
        const year = yearOfMonth(item);
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(index)}
            style={{ width: MONTH_TAB_WIDTH }}
            className="items-center pt-2 active:opacity-70">
            <AppText className={`font-semibold text-base ${active ? 'text-ink' : 'text-muted'}`}>{monthName(item)}</AppText>
            {/* always reserve the line so tabs with and without a year stay aligned */}
            <AppText variant="meta" className="h-4 leading-4">
              {year !== currentYear ? String(year) : ''}
            </AppText>
            <View className={`mt-1 h-[2px] w-6 rounded-full ${active ? 'bg-surfaceInverse' : 'bg-transparent'}`} />
          </Pressable>
        );
      }}
    />
  );
}
