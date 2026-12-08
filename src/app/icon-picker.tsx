import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardSafeView } from '@/components/KeyboardSafeView';
import { AppText } from '@/components/ui/app-text';
import { CategoryIcon } from '@/components/ui/category-icon';
import { resolveIconName } from '@/constants/icon-resolve';
import { searchIcons, type CatalogIcon } from '@/constants/iconCatalog';
import { Colors } from '@/constants/theme';
import { useIconPicker } from '@/store/icon-picker';
import { useTheme } from '@/store/settings';

const COLUMNS = 5;
const GAP = 10;
const PADDING = 20;

type Item = { kind: 'header'; key: string; title: string } | { kind: 'row'; key: string; icons: readonly CatalogIcon[] };

/** Section headers followed by rows of 5 tiles, flattened so a FlatList can virtualise them. */
function buildItems(query: string): Item[] {
  const items: Item[] = [];
  for (const group of searchIcons(query)) {
    items.push({ kind: 'header', key: `h-${group.id}`, title: group.title });
    for (let i = 0; i < group.icons.length; i += COLUMNS) {
      items.push({ kind: 'row', key: `r-${group.id}-${i}`, icons: group.icons.slice(i, i + COLUMNS) });
    }
  }
  return items;
}

export default function IconPickerScreen() {
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const { width } = useWindowDimensions();
  const session = useIconPicker((s) => s.session);
  const pick = useIconPicker((s) => s.pick);
  const [query, setQuery] = useState('');

  const tint = session?.color ?? Colors.muted;
  const current = session ? resolveIconName(session.current) : null;
  const items = useMemo(() => buildItems(query), [query]);
  const tile = (width - PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS;

  const choose = (name: string) => {
    triggerHaptic('light');
    pick(name);
    router.back();
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <KeyboardSafeView topInset={insets.top + 8}>
        <View className="flex-row items-center gap-3 px-5 pb-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
            onPress={() => router.back()}
            className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
            <MaterialCommunityIcons name="arrow-left" size={20} color={Colors.ink} />
          </Pressable>
          <AppText variant="title" className="flex-1 font-bold">
            Choose Icon
          </AppText>
        </View>

        <View className="mx-5 mb-3 h-12 flex-row items-center gap-2 rounded-2xl border border-border bg-surface px-4">
          <MaterialCommunityIcons name="magnify" size={18} color={Colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search icons... e.g. coffee, bus, gym, hair"
            placeholderTextColor={Colors.muted}
            selectionColor={Colors.ink}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            className="flex-1 font-medium text-base text-ink"
          />
          {query.length > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery('')}>
              <MaterialCommunityIcons name="close-circle" size={18} color={Colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <FlatList
          data={items}
          keyExtractor={(item) => item.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: PADDING, paddingBottom: insets.bottom + 32 }}
          ListEmptyComponent={
            <View className="items-center px-6 pt-16">
              <AppText className="mb-1 font-semibold">No icons match “{query.trim()}”</AppText>
              <AppText variant="caption" className="text-center">
                Try a simpler word, like food, bus, home or gym.
              </AppText>
            </View>
          }
          renderItem={({ item }) =>
            item.kind === 'header' ? (
              <AppText variant="label" className="mb-3 mt-5">
                {item.title}
              </AppText>
            ) : (
              <View style={{ flexDirection: 'row', gap: GAP, marginBottom: GAP }}>
                {item.icons.map((ic) => {
                  const selected = ic.name === current;
                  return (
                    <Pressable
                      key={ic.name}
                      accessibilityRole="button"
                      accessibilityLabel={ic.name.replace(/-/g, ' ')}
                      accessibilityState={{ selected }}
                      onPress={() => choose(ic.name)}
                      style={{
                        width: tile,
                        height: tile,
                        borderRadius: 16,
                        borderWidth: 1,
                        borderColor: selected ? tint : palette.border,
                        backgroundColor: selected ? `${tint}26` : palette.surface,
                      }}
                      className="items-center justify-center active:opacity-60">
                      <CategoryIcon name={ic.name} size={26} color={selected ? tint : Colors.ink} />
                    </Pressable>
                  );
                })}
              </View>
            )
          }
        />
      </KeyboardSafeView>
    </View>
  );
}
