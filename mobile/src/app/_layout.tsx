import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { colors } from '../theme';
import { fontAssets } from '../theme/fontAssets';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  // Bundled font files, loaded from the app binary: no network request.
  const [fontsLoaded, fontError] = useFonts(fontAssets);

  // A font that fails to load falls back to the system face rather than blocking the app.
  const ready = fontsLoaded || fontError != null;

  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [ready]);

  if (!ready) return null;

  return (
    <>
      <StatusBar style="dark" />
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
