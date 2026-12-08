import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { KeyboardSafeSheet } from '@/components/KeyboardSafeSheet';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { IconBadge } from '@/components/ui/icon-badge';
import { Colors } from '@/constants/theme';
import type { Category } from '@/db/schema';
import { formatINR } from '@/lib/money';

type CategoryPickerSheetProps = {
  visible: boolean;
  categories: readonly Category[];
  /** The currently chosen category (top-level or sub-category). */
  selectedId: number | null;
  onSelect: (categoryId: number) => void;
  onClose: () => void;
  /** Shown when there are no categories at all. */
  onCreate: () => void;
  /** Opens the Categories manager (also reachable from its "+" to add a new one). */
  onManage: () => void;
};

/** "₹1,200 left" when the category has a limit, otherwise what's been spent so far. */
const subtitleFor = (c: Category) =>
  c.monthlyLimit === null ? `${formatINR(c.currentSpent)} spent` : `${formatINR(c.monthlyLimit - c.currentSpent)} left`;

/**
 * Step 2 helper: pick the category for an expense.
 *
 * Built as a stack of *levels* (`level` = the parent whose children are listed, `null` = the top
 * level), with one `CategoryRow` used at every level. Sub-categories that already exist in the data
 * (`parentCategoryId`) drill down through exactly that mechanism, so deeper or richer sub-category
 * flows can plug in by changing what a level lists — the sheet itself doesn't need rewriting.
 */
export function CategoryPickerSheet({ visible, categories, selectedId, onSelect, onClose, onCreate, onManage }: CategoryPickerSheetProps) {
  const [level, setLevel] = useState<number | null>(null);

  // Every time the sheet opens, start at the top level (reset while rendering, not in an effect, so
  // there is no flash of the old level — and it stays put while the sheet slides away).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setLevel(null);
  }

  const selected = categories.find((c) => c.id === selectedId);
  const activeTopId = selected ? (selected.parentCategoryId ?? selected.id) : null;
  const parent = level === null ? undefined : categories.find((c) => c.id === level);
  const items = categories.filter((c) => (level === null ? c.parentCategoryId === null : c.parentCategoryId === level));
  const hasChildren = (id: number) => categories.some((c) => c.parentCategoryId === id);

  const choose = (id: number) => {
    onSelect(id);
    onClose();
  };

  return (
    <KeyboardSafeSheet visible={visible} onClose={onClose} maxHeightFraction={0.8} scroll={false}>
      <View className="flex-row items-center px-5 pb-3">
        {parent ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to all categories"
            hitSlop={8}
            onPress={() => {
              triggerHaptic('selection');
              setLevel(null);
            }}
            className="-ml-2 mr-1 h-10 w-10 items-center justify-center rounded-full active:bg-surface">
            <MaterialCommunityIcons name="chevron-left" size={22} color={Colors.ink} />
          </Pressable>
        ) : null}
        <AppText variant="title" className="flex-1 font-bold" numberOfLines={1}>
          {parent ? parent.name : 'Select Category'}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Manage categories"
          hitSlop={8}
          onPress={() => {
            triggerHaptic('selection');
            onClose();
            onManage();
          }}
          className="mr-1 h-10 flex-row items-center gap-1 rounded-full border border-border px-3 active:bg-surface">
          <MaterialCommunityIcons name="plus" size={16} color={Colors.ink} />
          <AppText variant="caption" className="font-medium text-ink">
            Manage
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          onPress={() => {
            triggerHaptic('selection');
            onClose();
          }}
          className="h-10 w-10 items-center justify-center rounded-full active:bg-surface">
          <MaterialCommunityIcons name="close" size={22} color={Colors.muted} />
        </Pressable>
      </View>

      {categories.length === 0 ? (
        <View className="px-5 pb-2 pt-2">
          <AppText variant="caption" className="mb-4 text-center">
            Expenses are filed under a category. Create your first one to continue.
          </AppText>
          <Button label="Create a category" onPress={onCreate} />
        </View>
      ) : (
        <ScrollView className="flex-shrink" contentContainerClassName="gap-2.5 px-5 pb-2" showsVerticalScrollIndicator={false}>
          {parent ? (
            <CategoryRow
              category={parent}
              title={`Just ${parent.name}`}
              subtitle="No sub-category"
              selected={selectedId === parent.id}
              onPress={() => choose(parent.id)}
            />
          ) : null}
          {items.map((c) => {
            const drills = level === null && hasChildren(c.id);
            return (
              <CategoryRow
                key={c.id}
                category={c}
                title={c.name}
                subtitle={subtitleFor(c)}
                selected={level === null ? c.id === activeTopId : c.id === selectedId}
                drills={drills}
                onPress={() => (drills ? setLevel(c.id) : choose(c.id))}
              />
            );
          })}
        </ScrollView>
      )}
    </KeyboardSafeSheet>
  );
}

type CategoryRowProps = {
  category: Category;
  title: string;
  subtitle: string;
  selected: boolean;
  /** Has sub-categories: tapping opens them instead of choosing. */
  drills?: boolean;
  onPress: () => void;
};

function CategoryRow({ category, title, subtitle, selected, drills, onPress }: CategoryRowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        triggerHaptic('selection');
        onPress();
      }}
      className={`flex-row items-center gap-3 rounded-2xl border bg-surface px-4 py-3 active:opacity-70 ${selected ? 'border-muted' : 'border-border'}`}>
      <IconBadge icon={category.icon} color={category.color} size={44} />
      <View className="flex-1">
        <AppText className="font-semibold text-base" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {subtitle}
        </AppText>
      </View>
      {drills ? (
        <MaterialCommunityIcons name="chevron-right" size={18} color={Colors.muted} />
      ) : selected ? (
        <View className="h-6 w-6 items-center justify-center rounded-full bg-surfaceInverse">
          <MaterialCommunityIcons name="check" size={16} color={Colors.textOnInverse} />
        </View>
      ) : null}
    </Pressable>
  );
}
