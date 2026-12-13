import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';

import { logEcobitePerfBuild } from '../bridge/perfFlag';
import { loadThemePreference } from '../persistence/themePreference';
import { fontAssets } from '../theme/fontAssets';
import { useTheme, type ThemePreference } from '../theme/ThemeContext';
import { ThemeProvider } from '../theme/ThemeProvider';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Status bar icons that read on the theme in use: dark icons on light, light on dark. */
function ThemedChrome() {
  const { scheme, colors } = useTheme();
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface.app },
          animation: 'fade',
        }}
      />
    </>
  );
}

export default function RootLayout() {
  // Bundled font files, loaded from the app binary: no network request.
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  // Read before the first frame, so a saved light or dark choice never flashes in late.
  const [themePreference, setThemePreference] = useState<ThemePreference | null>(null);

  useEffect(() => {
    logEcobitePerfBuild();
  }, []);

  useEffect(() => {
    let active = true;
    loadThemePreference().then((stored) => {
      if (active) setThemePreference(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  // A font that fails to load falls back to the system face rather than blocking the app.
  const ready = (fontsLoaded || fontError != null) && themePreference !== null;

  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [ready]);

  if (!ready) return null;

  return (
    <ThemeProvider initialPreference={themePreference}>
      <ThemedChrome />
    </ThemeProvider>
  );
}
