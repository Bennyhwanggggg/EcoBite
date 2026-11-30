import { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { WorldWebView, type WorldBridgeHandle } from '../bridge/WorldWebView';
import { useGameController } from '../state/useGameController';
import { colors, fonts } from '../theme/tokens';
import { HudChrome } from '../ui/HudChrome';
import { OnboardingTour } from '../ui/OnboardingTour';
import { TitleScreen } from '../ui/TitleScreen';
import { DietSheet } from '../ui/sheets/DietSheet';
import { FoodSheet } from '../ui/sheets/FoodSheet';
import { HealthSheet } from '../ui/sheets/HealthSheet';
import { InsightsSheet } from '../ui/sheets/InsightsSheet';
import { SettingsSheet } from '../ui/sheets/SettingsSheet';

export default function HomeScreen() {
  const bridgeRef = useRef<WorldBridgeHandle | null>(null);
  const {
    phase,
    hasSavedWorld,
    tourStep,
    diet,
    lastMealLabel,
    settings,
    sheet,
    setSheet,
    insights,
    activeCalloutToast,
    dismissCalloutToast,
    controlCamera,
    bootError,
    onWorldMessage,
    startPlay,
    finishTour,
    nextTourStep,
    replayTour,
    applyDiet,
    applyMockAttributes,
    updateSettings,
    resetWorld,
  } = useGameController({ bridgeRef });

  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        {/* Persistent Three.js sphere world — visible as live diorama on Title & interactive in Play */}
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <WorldWebView ref={bridgeRef} onWorldMessage={onWorldMessage} />
        </View>

        {phase === 'play' || phase === 'tour' ? (
          <HudChrome
            insights={insights}
            activeCalloutToast={activeCalloutToast}
            onDismissToast={dismissCalloutToast}
            onControlCamera={controlCamera}
            onOpen={setSheet}
          />
        ) : null}

        {phase === 'title' || phase === 'loading' ? (
          <TitleScreen
            onPlay={startPlay}
            hasSavedWorld={hasSavedWorld}
            insights={insights}
          />
        ) : null}

        <OnboardingTour
          visible={phase === 'tour'}
          step={tourStep}
          onNext={nextTourStep}
          onSkip={finishTour}
        />

        {sheet === 'diet' ? (
          <DietSheet
            key={`diet-${JSON.stringify(diet)}-${lastMealLabel}`}
            visible
            diet={diet}
            initialMealNote={lastMealLabel}
            onClose={() => setSheet(null)}
            onApply={applyDiet}
          />
        ) : null}

        {sheet === 'food' ? (
          <FoodSheet
            key="food-sheet"
            visible
            onClose={() => setSheet(null)}
            onApply={(attrs) => applyMockAttributes(attrs, 'food')}
          />
        ) : null}

        {sheet === 'health' ? (
          <HealthSheet
            key="health-sheet"
            visible
            onClose={() => setSheet(null)}
            onApply={(attrs) => applyMockAttributes(attrs, 'health')}
          />
        ) : null}

        {sheet === 'insights' ? (
          <InsightsSheet
            visible
            snapshot={insights}
            onClose={() => setSheet(null)}
          />
        ) : null}

        {sheet === 'settings' ? (
          <SettingsSheet
            visible
            settings={settings}
            onClose={() => setSheet(null)}
            onChange={updateSettings}
            onReplayTour={replayTour}
            onResetWorld={() => {
              resetWorld().catch(() => undefined);
            }}
          />
        ) : null}

        {bootError ? (
          <View style={styles.errorBanner} pointerEvents="none">
            <Text style={styles.errorText}>{bootError}</Text>
          </View>
        ) : null}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.deep,
  },
  errorBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 120,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(224, 122, 95, 0.92)',
  },
  errorText: {
    fontFamily: fonts.bodyMedium,
    color: colors.mist,
    fontSize: 13,
  },
});
