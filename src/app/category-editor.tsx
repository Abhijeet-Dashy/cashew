import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useId, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { BottomSheet, useSheetClose } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { CategoryIcon } from '@/components/ui/category-icon';
import { Chip } from '@/components/ui/chip';
import { AmountField, TextField } from '@/components/ui/fields';
import { IconBadge } from '@/components/ui/icon-badge';
import { CATEGORY_PALETTE } from '@/constants/category-palette';
import { FALLBACK_ICON } from '@/constants/icon-resolve';
import { Colors } from '@/constants/theme';
import { createCategory, deleteCategory, updateCategory } from '@/db/services';
import { FinanceError } from '@/lib/accounting';
import { parseAmountInput, toRupees } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';
import { useIconPicker } from '@/store/icon-picker';

export default function CategoryEditorRoute() {
  return (
    <BottomSheet>
      <CategoryEditor />
    </BottomSheet>
  );
}

function CategoryEditor() {
  const close = useSheetClose();
  const { id, parentId: parentParam } = useLocalSearchParams<{ id?: string; parentId?: string }>();
  const existing = useBudgetStore((s) => s.categories.find((b) => String(b.id) === id));
  const allCategories = useBudgetStore((s) => s.categories);
  const categoryCount = allCategories.length;
  const children = existing ? allCategories.filter((c) => c.parentCategoryId === existing.id) : [];
  const topLevel = allCategories.filter((c) => c.parentCategoryId === null && c.id !== existing?.id);
  const refresh = useBudgetStore((s) => s.refresh);

  const [name, setName] = useState(existing?.name ?? '');
  const [limit, setLimit] = useState(existing?.monthlyLimit != null ? String(toRupees(existing.monthlyLimit)) : '');
  const [color, setColor] = useState<string>(existing?.color ?? CATEGORY_PALETTE[categoryCount % CATEGORY_PALETTE.length] ?? Colors.muted);
  const [icon, setIcon] = useState<string>(existing?.icon ?? FALLBACK_ICON);
  const [resetDay, setResetDay] = useState(existing?.resetDay ?? 1);
  // Optional: nest under a top-level category (Travel → Train). `parentId` pre-fills it for "Add sub-category".
  const [parentId, setParentId] = useState<number | null>(existing ? existing.parentCategoryId : parentParam ? Number(parentParam) : null);
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    try {
      // Blank (or 0) means no limit: spending is still tracked, just never capped or flagged.
      const parsed = parseAmountInput(limit);
      const monthlyLimit = parsed !== null && parsed > 0 ? parsed : null;
      if (existing) {
        updateCategory(existing.id, { name, monthlyLimit, color, icon, resetDay, parentCategoryId: parentId });
      } else {
        createCategory({ name, monthlyLimit, color, icon, resetDay, parentCategoryId: parentId });
      }
      triggerHaptic('success');
      refresh();
      close();
    } catch (e) {
      setError(e instanceof FinanceError ? e.message : 'Couldn’t save that. Please try again.');
    }
  };

  // The Icon Picker is a separate screen stacked on top of this one; it leaves its choice in a store.
  const editorId = useId();
  useEffect(
    () =>
      useIconPicker.subscribe((state) => {
        if (state.picked === null) return;
        const next = useIconPicker.getState().take(editorId);
        if (next !== null) setIcon(next);
      }),
    [editorId],
  );

  const changeIcon = () => {
    triggerHaptic('selection');
    useIconPicker.getState().open(editorId, icon, color);
    router.push('/icon-picker');
  };

  const confirmDelete = () => {
    if (!existing) return;
    Alert.alert(
      `Delete ${existing.name}?`,
      'Past transactions are kept — they just become uncategorised. Any sub-categories move to the top level.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            try {
              deleteCategory(existing.id);
              triggerHaptic('success');
              refresh();
              close();
            } catch (e) {
              setError(e instanceof FinanceError ? e.message : 'Couldn’t delete that. Please try again.');
            }
          },
        },
      ],
    );
  };

  const stepDay = (delta: number) => {
    triggerHaptic('selection');
    setResetDay((d) => Math.min(28, Math.max(1, d + delta)));
  };

  return (
    <View className="px-5">
      <View className="mb-5 items-center">
        <IconBadge icon={icon} color={color} size={72} />
        <AppText className="mt-3 text-center font-semibold text-lg" style={{ color }} numberOfLines={1}>
          {name.trim() || 'Category name'}
        </AppText>
      </View>

      <AppText variant="title" className="mb-5">
        {existing ? (existing.parentCategoryId !== null ? 'Edit sub-category' : 'Edit category') : parentId !== null ? 'New sub-category' : 'New category'}
      </AppText>

      <AppText variant="label" className="mb-2">Name</AppText>
      <View className="mb-5">
        <TextField value={name} onChangeText={setName} placeholder="e.g. Food, Travel" autoFocus={!existing} />
      </View>

      {children.length > 0 ? (
        <AppText variant="caption" className="mb-5">
          This category has sub-categories, so it stays at the top level.
        </AppText>
      ) : topLevel.length > 0 ? (
        <>
          <AppText variant="label" className="mb-2">Inside (optional)</AppText>
          <View className="mb-5 flex-row flex-wrap gap-2">
            <Chip label="Top level" selected={parentId === null} onPress={() => setParentId(null)} />
            {topLevel.map((c) => (
              <Chip key={c.id} label={c.name} dotColor={c.color} selected={parentId === c.id} onPress={() => setParentId(c.id)} />
            ))}
          </View>
        </>
      ) : null}

      <AppText variant="label" className="mb-2">Monthly limit (optional)</AppText>
      <AmountField value={limit} onChangeText={setLimit} placeholder="No limit" className="mb-2 self-start" />
      <AppText variant="caption" className="mb-5">
        Leave it empty to just track spending here — no cap and no alerts.
      </AppText>

      <AppText variant="label" className="mb-2">Icon</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Change icon"
        onPress={changeIcon}
        className="mb-5 flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-70">
        <View style={{ borderColor: color }} className="h-11 w-11 items-center justify-center rounded-full border">
          <CategoryIcon name={icon} size={22} color={color} />
        </View>
        <AppText className="flex-1 font-medium">Change Icon</AppText>
        <MaterialCommunityIcons name="chevron-right" size={18} color={Colors.muted} />
      </Pressable>

      <AppText variant="label" className="mb-2">Colour</AppText>
      <View className="mb-5 flex-row flex-wrap gap-3">
        {CATEGORY_PALETTE.map((c) => {
          const selected = c === color;
          return (
            <Pressable
              key={c}
              accessibilityRole="button"
              accessibilityLabel={`Pick colour ${c}`}
              accessibilityState={{ selected }}
              onPress={() => {
                triggerHaptic('light');
                setColor(c);
              }}
              style={{ backgroundColor: c, borderColor: selected ? Colors.ink : 'transparent' }}
              className="h-9 w-9 items-center justify-center rounded-full border-2">
              {selected ? <MaterialCommunityIcons name="check" size={18} color={Colors.textOnInverse} /> : null}
            </Pressable>
          );
        })}
      </View>

      <AppText variant="label" className="mb-2">Resets on day</AppText>
      <View className="mb-5 flex-row items-center gap-4">
        <Pressable accessibilityRole="button" accessibilityLabel="Earlier day" onPress={() => stepDay(-1)} className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
          <MaterialCommunityIcons name="minus" size={20} color={Colors.ink} />
        </Pressable>
        <AppText className="w-10 text-center font-semibold" style={{ fontVariant: ['tabular-nums'] }}>{resetDay}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="Later day" onPress={() => stepDay(1)} className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
          <MaterialCommunityIcons name="plus" size={20} color={Colors.ink} />
        </Pressable>
        <AppText variant="caption" className="flex-1">of each month</AppText>
      </View>

      {existing && existing.parentCategoryId === null ? (
        <>
          <AppText variant="label" className="mb-2">Subcategories</AppText>
          <View className="mb-5 flex-row flex-wrap gap-2">
            {children.map((c) => (
              <Chip key={c.id} label={c.name} dotColor={c.color} onPress={() => router.push({ pathname: '/category-editor', params: { id: String(c.id) } })} />
            ))}
            <Chip label="+ Add subcategory" onPress={() => router.push({ pathname: '/category-editor', params: { parentId: String(existing.id) } })} />
          </View>
        </>
      ) : null}

      {error ? <AppText variant="caption" className="mb-3 text-center text-outflow">{error}</AppText> : null}
      <Button label={existing ? 'Save changes' : parentId !== null ? 'Add sub-category' : 'Add category'} onPress={save} disabled={name.trim() === ''} />
      {existing ? <Button label="Delete category" variant="ghost" onPress={confirmDelete} className="mt-3" /> : null}
    </View>
  );
}
