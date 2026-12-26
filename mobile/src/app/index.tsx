import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { WorldToShellMessage } from '../bridge/messages';
import { WorldWebView, type WorldBridgeHandle } from '../bridge/WorldWebView';
import { useGameController } from '../state/useGameController';
import { useTheme } from '../theme/ThemeContext';
import { FatalErrorScreen } from '../ui/FatalErrorScreen';
import { HudChrome } from '../ui/HudChrome';
import { OnboardingTour } from '../ui/OnboardingTour';
import { TitleScreen } from '../ui/TitleScreen';
import { EventHistorySheet } from '../ui/sheets/EventHistorySheet';
import { FieldGuideSheet } from '../ui/sheets/FieldGuideSheet';
import { FoodSheet } from '../ui/sheets/FoodSheet';
import { ActivitySheet } from '../ui/sheets/ActivitySheet';
import { InsightsSheet } from '../ui/sheets/InsightsSheet';
import { JournalSheet } from '../ui/sheets/JournalSheet';
import { MealEntrySheet } from '../ui/sheets/MealEntrySheet';
import { MealHistorySheet } from '../ui/sheets/MealHistorySheet';
import { MilestonesSheet } from '../ui/sheets/MilestonesSheet';
import { SettingsSheet } from '../ui/sheets/SettingsSheet';
import { PlacesSheet } from '../ui/sheets/PlacesSheet';

export default function HomeScreen() {
  const { colors, scheme } = useTheme();
  const bridgeRef = useRef<WorldBridgeHandle | null>(null);
  const {
    phase,
    hasSavedWorld,
    tourStep,
    meals,
    workouts,
    legacyBaseline,
    settings,
    sheet,
    setSheet,
    insights,
    eventLog,
    eventsNewSinceSeq,
    progression,
    placed,
    placing,
    startPlacing,
    confirmPlace,
    cancelPlacing,
    removePlaced,
    journalNotice,
    journalNewIds,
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
    editMealNutrition,
    removeMeal,
    logWorkouts,
    removeWorkout,
    clearImportedWorkouts,
    updateSettings,
    resetWorld,
  } = useGameController({ bridgeRef });
  const [editingMealId, setEditingMealId] = useState<string | null>(null);

  // The world's own overlays (inspector card, selection ring) switch with the shell.
  useEffect(() => {
    bridgeRef.current?.post({ type: 'shell:theme', scheme });
  }, [scheme]);

  // A world that has just started, or restarted, is told the theme again.
  const handleWorldMessage = useCallback(
    (message: WorldToShellMessage) => {
      if (message.type === 'world:ready') {
        bridgeRef.current?.post({ type: 'shell:theme', scheme });
      }
      onWorldMessage(message);
    },
    [onWorldMessage, scheme],
  );
  const editingMeal = editingMealId
    ? (meals.find((meal) => meal.id === editingMealId) ?? null)
    : null;

  return (
    <SafeAreaProvider>
      <View style={[styles.root, { backgroundColor: colors.surface.app }]}>
        {/* Persistent Three.js sphere world — visible as live diorama on Title & interactive in Play */}
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <WorldWebView ref={bridgeRef} onWorldMessage={handleWorldMessage} />
        </View>

        {phase === 'play' || phase === 'tour' ? (
          <HudChrome
            insights={insights}
            eventLog={eventLog}
            onControlCamera={controlCamera}
            onOpen={setSheet}
            placing={
              placing
                ? { ...placing, onCancel: cancelPlacing, onConfirm: confirmPlace }
                : null
            }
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
            journalNotice={journalNotice}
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
            onEditNutrition={editMealNutrition}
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
            onClose={() => setSheet('meals')}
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

        {sheet === 'activity' ? (
          <ActivitySheet
            workouts={workouts}
            onClose={() => setSheet(null)}
            onLog={logWorkouts}
            onRemove={removeWorkout}
            onClearImported={clearImportedWorkouts}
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

        {sheet === 'journal' ? (
          <JournalSheet
            visible
            progression={progression}
            meals={meals}
            onClose={() => setSheet(null)}
            onOpenMilestones={() => setSheet('milestones')}
            onOpenFieldGuide={() => setSheet('field-guide')}
            onOpenPlaces={() => setSheet('places')}
            placedCount={placed.length}
            newIds={journalNewIds}
            reduceMotion={settings.reduceMotion}
          />
        ) : null}

        {/* The three sheets that open from the Journal close back to it. */}
        {sheet === 'milestones' ? (
          <MilestonesSheet
            visible
            progression={progression}
            newIds={journalNewIds}
            onClose={() => setSheet('journal')}
          />
        ) : null}

        {sheet === 'field-guide' ? (
          <FieldGuideSheet
            visible
            progression={progression}
            onClose={() => setSheet('journal')}
          />
        ) : null}

        {sheet === 'places' ? (
          <PlacesSheet
            visible
            progression={progression}
            placed={placed}
            newIds={journalNewIds}
            onClose={() => setSheet('journal')}
            onPlace={startPlacing}
            onRemove={removePlaced}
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
  },
});
