import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

import plan from '../../assets/models/food101/plan.json';
import weightsAsset from '../../assets/models/food101/food101-mobilenet-v2.bin';

import type { FoodModelPlan } from './planTypes';
import { prepareFoodModel, type PreparedFoodModel } from './runtime';

let loading: Promise<PreparedFoodModel> | null = null;

export function loadBundledFoodModel(): Promise<PreparedFoodModel> {
  if (!loading) {
    loading = loadFromAsset().catch((error: unknown) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

async function loadFromAsset(): Promise<PreparedFoodModel> {
  const asset = Asset.fromModule(weightsAsset);
  if (!asset.localUri && !asset.downloaded) {
    await asset.downloadAsync();
  }
  const uri = asset.localUri ?? asset.uri;
  if (!uri) throw new Error('The on-device food model asset is missing.');
  const bytes = await new File(uri).bytes();
  const packed = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return prepareFoodModel(packed, plan as FoodModelPlan);
}
