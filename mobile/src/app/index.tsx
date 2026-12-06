import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { WorldWebView, type WorldBridgeHandle } from '../bridge/WorldWebView';
import { useGameController } from '../state/useGameController';
import { colors, fonts } from '../theme/tokens';
import { HudChrome } from '../ui/HudChrome';
import { OnboardingTour } from '../ui/OnboardingTour';
import { TitleScreen } from '../ui/TitleScreen';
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
    activeCalloutToast,
    dismissCalloutToast,
    controlCamera,
    bootError,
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
