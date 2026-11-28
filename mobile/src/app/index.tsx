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
    tourStep,
    diet,
    settings,
    sheet,
    setSheet,
    insights,
    autosavedWhisper,
    bootError,
    onWorldMessage,
    startPlay,
    finishTour,
    nextTourStep,
    applyDiet,
    applyMockAttributes,
    updateSettings,
    resetWorld,
  } = useGameController({ bridgeRef });

  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        {(phase === 'play' || phase === 'tour') && (
          <>
            <WorldWebView ref={bridgeRef} onWorldMessage={onWorldMessage} />
            <HudChrome autosavedWhisper={autosavedWhisper} onOpen={setSheet} />
          </>
        )}

        {phase === 'title' || phase === 'loading' ? (
          <TitleScreen onPlay={startPlay} />
        ) : null}

        <OnboardingTour
          visible={phase === 'tour'}
          step={tourStep}
          onNext={nextTourStep}
          onSkip={finishTour}
        />

        {sheet === 'diet' ? (
          <DietSheet
            key={`diet-${JSON.stringify(diet)}`}
            visible
            diet={diet}
            onClose={() => setSheet(null)}
            onApply={applyDiet}
          />
        ) : null}

        {sheet === 'food' ? (
          <FoodSheet
            key="food-sheet"
            visible
            onClose={() => setSheet(null)}
            onApply={(attrs) => applyMockAttributes(attrs)}
          />
        ) : null}

        {sheet === 'health' ? (
          <HealthSheet
            key="health-sheet"
            visible
            onClose={() => setSheet(null)}
            onApply={applyMockAttributes}
          />
        ) : null}

        <InsightsSheet
          visible={sheet === 'insights'}
          snapshot={insights}
          onClose={() => setSheet(null)}
        />
        <SettingsSheet
          visible={sheet === 'settings'}
          settings={settings}
          onClose={() => setSheet(null)}
          onChange={updateSettings}
          onResetWorld={() => {
            void resetWorld();
          }}
        />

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
