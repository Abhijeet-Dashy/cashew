import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { ManageScreen } from '@/components/manage-screen';
import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { IconBadge } from '@/components/ui/icon-badge';
import { Colors } from '@/constants/theme';
import { triggerHaptic } from '@/lib/haptics';
import { formatINR } from '@/lib/money';
import { useBudgetStore } from '@/store/budget-store';

/** Manage categories: every category with its badge, name and optional limit; tap one to edit. */
export default function CategoriesScreen() {
  const categories = useBudgetStore((s) => s.categories);
  const topLevel = categories.filter((c) => c.parentCategoryId === null);

  return (
    <ManageScreen title="Categories" addLabel="New category" onAdd={() => router.push('/category-editor')}>
      {topLevel.length === 0 ? (
        <EmptyState
          glyph="◔"
          title="No categories yet"
          message="Categories tag where your money goes. A monthly limit is optional."
          actionLabel="Create a category"
          onAction={() => router.push('/category-editor')}
        />
      ) : (
        <View className="gap-2.5">
          {topLevel.map((c) => {
            const kids = categories.filter((k) => k.parentCategoryId === c.id);
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${c.name}`}
                onPress={() => {
                  triggerHaptic('selection');
                  router.push({ pathname: '/category-editor', params: { id: String(c.id) } });
                }}
                className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-70">
                <IconBadge icon={c.icon} color={c.color} size={44} />
                <View className="flex-1">
                  <AppText className="font-semibold text-base" numberOfLines={1}>
                    {c.name}
                  </AppText>
                  {kids.length > 0 ? (
                    <AppText variant="caption" numberOfLines={1}>
                      {kids.map((k) => k.name).join(' · ')}
                    </AppText>
                  ) : null}
                </View>
                {c.monthlyLimit !== null ? (
                  <View className="rounded-full border border-border bg-elevated px-3 py-1">
                    <AppText variant="caption" className="font-medium text-ink">
                      {formatINR(c.monthlyLimit)} / mo
                    </AppText>
                  </View>
                ) : null}
                <MaterialCommunityIcons name="chevron-right" size={16} color={Colors.muted} />
              </Pressable>
            );
          })}
        </View>
      )}
    </ManageScreen>
  );
}
