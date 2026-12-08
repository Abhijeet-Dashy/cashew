import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Colors } from '@/constants/theme';
import { triggerHaptic } from '@/lib/haptics';

type ManageScreenProps = {
  title: string;
  /** Accessible label for the "+" button, e.g. "New account". */
  addLabel: string;
  onAdd: () => void;
  children: ReactNode;
};

/** Shared frame for the Accounts / Streams / Categories management lists: back, title, "+". */
export function ManageScreen({ title, addLabel, onAdd, children }: ManageScreenProps) {
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center gap-3 px-5 pb-4">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={8}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
          <MaterialCommunityIcons name="arrow-left" size={20} color={Colors.ink} />
        </Pressable>
        <AppText variant="title" className="flex-1 font-bold">
          {title}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={addLabel}
          hitSlop={8}
          onPress={() => {
            triggerHaptic('selection');
            onAdd();
          }}
          className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70">
          <MaterialCommunityIcons name="plus" size={22} color={Colors.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }} showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
}
