import { useEffect, useRef, useState } from 'react';

import { runFoodScanSafely, type FoodScanAdapter, type FoodScanSource } from '../../adapters/foodScanAdapter';
import type { MealPickResult } from '../../foodRecognition/deviceFoodCapture';
import { findCatalogFood, type CatalogFood } from '../../meals/foodCatalog';
import { mealDraftFromScan } from '../../meals/scanMeal';
import type { MealDraft } from '../../meals/types';

export type PickMealPhoto = (source: FoodScanSource) => Promise<MealPickResult>;

export const pickMealPhoto: PickMealPhoto = async (source) => {
  const device = await import('../../foodRecognition/deviceFoodCapture');
  return device.captureMealPhoto(source);
};

type Photo = Extract<MealPickResult, { status: 'ok' }>;
type ScanState =
  | { status: 'idle' }
  | { status: 'analyzing'; photo: Photo }
  | { status: 'review'; photo: Photo; draft: MealDraft; at: number; notice?: string; suggestions: CatalogFood[] };

export function useMealPhotoScan(adapter: FoodScanAdapter, pickPhoto: PickMealPhoto) {
  const [scan, setScan] = useState<ScanState>({ status: 'idle' });
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<{ title: string; body: string } | null>(null);
  const photoRef = useRef<Photo | null>(null);
  const requestRef = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => () => {
    requestRef.current += 1;
    photoRef.current?.release?.();
    photoRef.current = null;
  }, []);

  const start = async (source: FoodScanSource, onSelected: () => void) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const request = ++requestRef.current;
    setPicking(true);
    setError(null);
    try {
      const photo = await pickPhoto(source);
      if (request !== requestRef.current) {
        if (photo.status === 'ok') photo.release?.();
        return;
      }
      setPicking(false);
      if (photo.status === 'canceled') return;
      if (photo.status !== 'ok') {
        setError({
          title: photo.status === 'permission_denied' ? 'Camera access needed' : 'Couldn’t open photo',
          body: photo.message,
        });
        return;
      }

      photoRef.current?.release?.();
      photoRef.current = photo;
      onSelected();
      setScan({ status: 'analyzing', photo });
      const outcome = await runFoodScanSafely(adapter, source, { uri: photo.uri });
      if (request !== requestRef.current) return;

      if (outcome.status === 'ok') {
        setScan({
          status: 'review',
          photo,
          draft: mealDraftFromScan(outcome),
          suggestions: (outcome.recognition?.suggestions ?? [])
            .map(findCatalogFood)
            .filter((food): food is CatalogFood => food !== null),
          at: Date.now(),
          notice: outcome.recognition?.mode === 'fallback'
            ? outcome.recognition.fallbackReason === 'low_confidence'
              ? 'Choose what you ate to improve the estimate.'
              : 'Photo recognition was unavailable. Choose what you ate.'
            : undefined,
        });
      } else {
        photo.release?.();
        photoRef.current = null;
        setScan({ status: 'idle' });
        if (outcome.status !== 'canceled') {
          setError({ title: 'Couldn’t analyze photo', body: outcome.message });
        }
      }
    } catch {
      if (request === requestRef.current) {
        setError({ title: 'Couldn’t open photo', body: 'Try again or enter your meal manually.' });
      }
    } finally {
      if (request === requestRef.current) {
        busyRef.current = false;
        setPicking(false);
      }
    }
  };

  return { scan, picking, error, start };
}
