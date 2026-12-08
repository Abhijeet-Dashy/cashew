import '@/global.css';

import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Fraunces_700Bold } from '@expo-google-fonts/fraunces/700Bold';
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium';
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { vars } from 'nativewind';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';

import { ImpactToast } from '@/components/impact-toast';
import { AppText } from '@/components/ui/app-text';
import { Colors } from '@/constants/theme';
import { db } from '@/db/client';
import { ensureDefaultCategoriesOnce } from '@/db/seed';
import { rollCycles } from '@/db/services';
import { selectIsOnboarded, useBudgetStore } from '@/store/budget-store';
import { useSettingsStore, useTheme } from '@/store/settings';

import migrations from '../../drizzle/migrations';

SplashScreen.preventAutoHideAsync();

/** Detail and management screens push in from the right. */
const DETAIL = { animation: 'slide_from_right' } as const;
/** Sheets and dialogs animate themselves over the screen below, so the route stays see-through and still. */
const OVERLAY = { presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } } as const;

/** Keys must match the family names in `constants/tokens.js`. */
const FONTS = {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  Fraunces_600SemiBold,
  Fraunces_700Bold,
  IBMPlexMono_500Medium,
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const { success: migrated, error: migrationError } = useMigrations(db, migrations);

  const hydrated = useBudgetStore((s) => s.hydrated);
  const onboarded = useBudgetStore(selectIsOnboarded);
  const refresh = useBudgetStore((s) => s.refresh);
  const { palette, vars: themeVars } = useTheme();
  const navTheme = useMemo(
    () => ({
      ...DarkTheme,
      colors: { ...DarkTheme.colors, background: palette.canvas, card: palette.canvas, border: palette.border, text: Colors.ink, primary: Colors.ink },
    }),
    [palette],
  );
  const themeStyle = useMemo(() => vars(themeVars), [themeVars]);

  // Only read from SQLite once the schema is guaranteed to exist.
  useEffect(() => {
    if (!migrated) return;
    // Saved preferences first (theme, haptics…), then start a fresh budget cycle wherever a
    // reset day has passed, then load.
    useSettingsStore.getState().load();
    rollCycles();
    refresh();
    // …and again whenever the app comes back to the foreground (it may have been days).
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (rollCycles() > 0) refresh();
      }
    });
    return () => sub.remove();
  }, [migrated, refresh]);

  // Once the app is set up, make sure the default categories exist (first run of this version only,
  // so a default the user later deletes stays deleted).
  useEffect(() => {
    if (migrated && onboarded && ensureDefaultCategoriesOnce()) refresh();
  }, [migrated, onboarded, refresh]);

  // The splash stays up until the fonts are in. If one fails, carry on with the system font
  // rather than leaving the app stuck on the splash.
  const ready = (fontsLoaded || !!fontError) && migrated && hydrated;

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
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.canvas }}>
      <View style={[{ flex: 1 }, themeStyle]}>
      <ThemeProvider value={navTheme}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.canvas } }}>
          <Stack.Protected guard={onboarded}>
            <Stack.Screen name="(tabs)" />
            {/* Add Transaction is a full-screen modal; its keypad and category picker are in-screen sheets. */}
            <Stack.Screen name="quick-add" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }} />
            {/* Sheets draw their own backdrop and spring animation. */}
            <Stack.Screen name="account-editor" options={OVERLAY} />
            <Stack.Screen name="category-editor" options={OVERLAY} />
            <Stack.Screen name="stream-editor" options={OVERLAY} />
            <Stack.Screen name="customize-card" options={OVERLAY} />
            <Stack.Screen name="split-editor" options={OVERLAY} />
            <Stack.Screen name="settle" options={OVERLAY} />
            <Stack.Screen name="receive-again" options={OVERLAY} />
            <Stack.Screen name="categories" options={DETAIL} />
            <Stack.Screen name="icon-picker" options={DETAIL} />
            <Stack.Screen name="person/[id]" options={DETAIL} />
            <Stack.Screen name="stream/[id]" options={DETAIL} />
            <Stack.Screen name="settings" options={DETAIL} />
            <Stack.Screen name="accounts" options={DETAIL} />
            <Stack.Screen name="streams" options={DETAIL} />
            <Stack.Screen name="transaction/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
          </Stack.Protected>
          <Stack.Protected guard={!onboarded}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
        </Stack>
        <ImpactToast />
      </ThemeProvider>
      </View>
    </GestureHandlerRootView>
  );
}
