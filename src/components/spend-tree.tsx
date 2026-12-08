import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Pressable, View } from 'react-native';

import { Amount } from '@/components/ui/amount';
import { AppText } from '@/components/ui/app-text';
import { CategoryIcon } from '@/components/ui/category-icon';
import { IconBadge } from '@/components/ui/icon-badge';
import { Colors } from '@/constants/theme';
import type { CategoryFilter, SpendTree } from '@/lib/stream-detail';
import { useTheme } from '@/store/settings';

const GUTTER = 44; // width left of a child row, holding the connector lines
const LINE_X = 20; // the connector runs under the centre of the parent's 40px badge

const plural = (n: number) => `${n} transaction${n === 1 ? '' : 's'}`;

/** The thin #222 branch: a vertical trunk, plus an L-shaped elbow into this child. */
function Branch({ last }: { last: boolean }) {
  const { palette } = useTheme();
  return (
    <View style={{ width: GUTTER }}>
      <View style={{ position: 'absolute', left: LINE_X, top: 0, bottom: last ? '50%' : 0, width: 1, backgroundColor: palette.border }} />
      <View style={{ position: 'absolute', left: LINE_X, top: '50%', width: GUTTER - LINE_X - 8, height: 1, backgroundColor: palette.border }} />
    </View>
  );
}

type Props = {
  tree: SpendTree;
  open: ReadonlySet<number>;
  filter: CategoryFilter;
  onToggleParent: (id: number, hasChildren: boolean) => void;
  onPickChild: (id: number) => void;
};

/** Parent categories by spend, each expandable into its sub-categories. */
export function SpendTreeView({ tree, open, filter, onToggleParent, onPickChild }: Props) {
  return (
    <View>
      {tree.parents.map((p) => {
        const isOpen = open.has(p.category.id);
        const parentActive = filter?.kind === 'parent' && filter.id === p.category.id;
        return (
          <View key={p.category.id} className="mb-1">
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              onPress={() => onToggleParent(p.category.id, p.children.length > 0)}
              className={`flex-row items-center gap-3 rounded-2xl py-2.5 active:opacity-70 ${parentActive ? 'bg-surface' : ''}`}>
              <IconBadge icon={p.category.icon} color={p.category.color} size={40} />
              <View className="flex-1">
                <View className="flex-row items-center gap-1.5">
                  <AppText className="font-semibold" numberOfLines={1}>
                    {p.category.name}
                  </AppText>
                  {p.children.length > 0 ? <MaterialCommunityIcons name={isOpen ? 'chevron-up' : 'chevron-down'} size={12} color={Colors.muted} /> : null}
                </View>
                <AppText variant="meta">{p.percentOfSpending}% of spending</AppText>
              </View>
              <View className="items-end">
                <Amount paise={p.total} className="font-bold" />
                <AppText variant="caption">{plural(p.count)}</AppText>
              </View>
            </Pressable>

            {isOpen
              ? p.children.map((c, i) => {
                  const active = filter?.kind === 'child' && filter.id === c.category.id;
                  return (
                    <Pressable
                      key={c.category.id}
                      accessibilityRole="button"
                      onPress={() => onPickChild(c.category.id)}
                      className="flex-row items-stretch active:opacity-70">
                      <Branch last={i === p.children.length - 1} />
                      <View className={`my-1 flex-1 flex-row items-center gap-3 rounded-2xl px-3 py-2 ${active ? 'border border-border bg-surface' : ''}`}>
                        <View className="flex-1">
                          <View className="flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-1" style={{ backgroundColor: `${c.category.color}26` }}>
                            <CategoryIcon name={c.category.icon} size={13} color={c.category.color} />
                            <AppText className="text-xs" style={{ color: c.category.color }} numberOfLines={1}>
                              {c.category.name}
                            </AppText>
                          </View>
                          <AppText variant="meta" className="mt-1">
                            {c.percentOfCategory}% of category
                          </AppText>
                        </View>
                        <View className="items-end">
                          <Amount paise={c.total} className="font-bold text-sm" />
                          <AppText variant="caption">{plural(c.count)}</AppText>
                        </View>
                      </View>
                    </Pressable>
                  );
                })
              : null}
          </View>
        );
      })}
    </View>
  );
}
