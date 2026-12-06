import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { WorldWebView, type WorldBridgeHandle } from '../bridge/WorldWebView';
import { useGameController } from '../state/useGameController';
import { colors } from '../theme/tokens';
import { FatalErrorScreen } from '../ui/FatalErrorScreen';
import { HudChrome } from '../ui/HudChrome';
import { OnboardingTour } from '../ui/OnboardingTour';
import { TitleScreen } from '../ui/TitleScreen';
import { EventHistorySheet } from '../ui/sheets/EventHistorySheet';
import { FoodSheet } from '../ui/sheets/FoodSheet';
import { HealthSheet } from '../ui/sheets/HealthSheet';
import { InsightsSheet } from '../ui/sheets/InsightsSheet';
import { MealEntrySheet } from '../ui/sheets/MealEntrySheet';
import { MealHistorySheet } from '../ui/sheets/MealHistorySheet';
import { SettingsSheet } from '../ui/sheets/SettingsSheet';

export default function HomeScreen() {
  const bridgeRef = useRef<WorldBridgeHandle | null>(null);
  const {
    phase,
    hasSavedWorld,
    tourStep,
    meals,
    legacyBaseline,
    settings,
    sheet,
    setSheet,
    insights,
    eventLog,
    eventsNewSinceSeq,
    fatalError,
    retryAfterFatalError,
    startNewAfterFailedLoad,
    controlCamera,
    onWorldMessage,
    startPlay,
    finishTour,
    nextTourStep,
    replayTour,
    logMeal,
    correctMeal,
    removeMeal,
    applyHealthBoost,
    updateSettings,
    resetWorld,
  } = useGameController({ bridgeRef });
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const editingMeal = editingMealId
    ? (meals.find((meal) => meal.id === editingMealId) ?? null)
    : null;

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
            eventLog={eventLog}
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

        {sheet === 'meals' ? (
          <MealHistorySheet
            visible
            meals={meals}
            legacyBaseline={legacyBaseline}
            onClose={() => setSheet(null)}
            onScanMeal={() => setSheet('food')}
            onEnterMeal={() => {
              setEditingMealId(null);
              setSheet('meal-entry');
            }}
            onCorrectMeal={(mealId) => {
              setEditingMealId(mealId);
              setSheet('meal-entry');
            }}
            onRemoveMeal={removeMeal}
          />
        ) : null}

        {sheet === 'meal-entry' ? (
          <MealEntrySheet
            key={`meal-entry-${editingMealId ?? 'new'}`}
            visible
            meals={meals}
            legacyBaseline={legacyBaseline}
            editingMeal={editingMeal}
            onClose={() => {
              setEditingMealId(null);
              setSheet('meals');
            }}
            onAddMeal={(draft) => {
              logMeal(draft);
              setSheet('meals');
            }}
            onCorrectMeal={(mealId, foodIds) => {
              correctMeal(mealId, foodIds);
              setEditingMealId(null);
              setSheet('meals');
            }}
          />
        ) : null}

        {sheet === 'food' ? (
          <FoodSheet
            key="food-sheet"
            visible
            meals={meals}
            legacyBaseline={legacyBaseline}
            onClose={() => setSheet(null)}
            onLogMeal={(draft) => {
              logMeal(draft);
              setSheet('meals');
            }}
            onEnterManually={() => {
              setEditingMealId(null);
              setSheet('meal-entry');
            }}
          />
        ) : null}

        {sheet === 'health' ? (
          <HealthSheet
            key="health-sheet"
            visible
            onClose={() => setSheet(null)}
            onApply={applyHealthBoost}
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

        {sheet === 'events' ? (
          <EventHistorySheet
            visible
            eventLog={eventLog}
            newSinceSeq={eventsNewSinceSeq}
            onClose={() => setSheet(null)}
          />
        ) : null}

        {/* Last, so it covers the world, the HUD and the title screen. */}
        {fatalError ? (
          <FatalErrorScreen
            error={fatalError}
            onRetry={retryAfterFatalError}
            onStartNew={startNewAfterFailedLoad}
          />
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
});
