import '@/global.css';

import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';

import { AppText } from '@/components/ui/app-text';
import { Colors } from '@/constants/theme';
import { db } from '@/db/client';
import { selectIsOnboarded, useBudgetStore } from '@/store/budget-store';

import migrations from '../../drizzle/migrations';

SplashScreen.preventAutoHideAsync();

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: Colors.canvas,
    card: Colors.canvas,
    border: Colors.border,
    text: Colors.ink,
    primary: Colors.ink,
  },
};

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const { success: migrated, error: migrationError } = useMigrations(db, migrations);

  const hydrated = useBudgetStore((s) => s.hydrated);
  const onboarded = useBudgetStore(selectIsOnboarded);
  const refresh = useBudgetStore((s) => s.refresh);

  // Only read from SQLite once the schema is guaranteed to exist.
  useEffect(() => {
    if (migrated) refresh();
  }, [migrated, refresh]);

  const ready = fontsLoaded && migrated && hydrated;

  useEffect(() => {
    if (ready || migrationError) SplashScreen.hideAsync();
  }, [ready, migrationError]);

  if (migrationError) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas px-8">
        <AppText variant="title" className="mb-2 text-center">
          Couldn&apos;t open your data
        </AppText>
        <AppText variant="caption" className="text-center">
          {migrationError.message}
        </AppText>
      </View>
    );
  }

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.canvas }}>
      <ThemeProvider value={navTheme}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.canvas } }}>
          <Stack.Protected guard={onboarded}>
            <Stack.Screen name="(tabs)" />
          </Stack.Protected>
          <Stack.Protected guard={!onboarded}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
        </Stack>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
