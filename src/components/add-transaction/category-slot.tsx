import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { Pressable, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { BadgeSurface, CategoryIcon } from '@/components/ui/category-icon';
import type { IconName } from '@/constants/icons';
import type { Category } from '@/db/schema';

/** Fold-style recessed square: a touch lighter than the card it sits on. */
const SLOT_FILL = '#1A1A1A';
const SLOT_BORDER = '#2A2A2A';
const SIZE = 60;

type CategorySlotProps = {
  mode: 'expense' | 'income' | 'transfer';
  category?: Category;
  onPress: () => void;
};

/**
 * The rounded square at the left of the hero strip.
 * Expense: an empty placeholder until a category is picked, then that category's tinted badge —
 * tap it to open the picker. Income / Transfer: a fixed, non-interactive icon.
 */
export function CategorySlot({ mode, category, onPress }: CategorySlotProps) {
  const frame = { width: SIZE, height: SIZE, borderRadius: 14, borderWidth: 1, borderColor: SLOT_BORDER, backgroundColor: SLOT_FILL } as const;

  if (mode !== 'expense') {
    const glyph: IconName = mode === 'transfer' ? 'swap-horizontal' : 'arrow-down';
    return (
      <View style={frame} className="items-center justify-center" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <MaterialCommunityIcons name={glyph} size={26} color={mode === 'income' ? Colors.inflow : Colors.muted} />
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={category ? `Category: ${category.name}. Change category` : 'Select category'}
      onPress={() => {
        triggerHaptic('selection');
        onPress();
      }}
      style={category ? undefined : frame}
      className="items-center justify-center active:opacity-70">
      {category ? (
        <BadgeSurface color={category.color} size={SIZE}>
          <CategoryIcon name={category.icon} size={30} color={category.color} />
        </BadgeSurface>
      ) : (
        <MaterialCommunityIcons name="view-grid-outline" size={26} color={Colors.muted} />
      )}
    </Pressable>
  );
}
