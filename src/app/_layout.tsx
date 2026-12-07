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
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';

import { ImpactToast } from '@/components/impact-toast';
import { AppText } from '@/components/ui/app-text';
import { Colors } from '@/constants/theme';
import { db } from '@/db/client';
import { rollBucketCycles } from '@/db/services';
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
    if (!migrated) return;
    // Start a fresh budget cycle for any bucket whose reset day has passed, then load.
    rollBucketCycles();
    refresh();
    // …and again whenever the app comes back to the foreground (it may have been days).
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (rollBucketCycles() > 0) refresh();
      }
    });
    return () => sub.remove();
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
            {/* Sheets draw their own backdrop and spring animation. */}
            <Stack.Screen name="quick-add" options={{ presentation: 'transparentModal', animation: 'none' }} />
            <Stack.Screen name="account-editor" options={{ presentation: 'transparentModal', animation: 'none' }} />
            <Stack.Screen name="bucket-editor" options={{ presentation: 'transparentModal', animation: 'none' }} />
            <Stack.Screen name="split-editor" options={{ presentation: 'transparentModal', animation: 'none' }} />
            <Stack.Screen name="settle" options={{ presentation: 'transparentModal', animation: 'none' }} />
            <Stack.Screen name="person/[id]" />
            <Stack.Screen name="backup" />
            <Stack.Screen name="transaction/[id]" options={{ presentation: 'modal' }} />
          </Stack.Protected>
          <Stack.Protected guard={!onboarded}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
        </Stack>
        <ImpactToast />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
