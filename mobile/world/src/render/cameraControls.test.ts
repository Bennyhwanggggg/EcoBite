import { describe, expect, it } from 'vitest';

import { describeCameraGreybox } from './cameraControls';
import { WORLD } from './palette';

describe('camera greybox', () => {
  it('documents a large radius ≫ camera height ratio', () => {
    expect(WORLD.sphereRadius / WORLD.cameraHeight).toBeGreaterThan(15);
    expect(WORLD.maxZoom).toBeLessThan(WORLD.sphereRadius * 0.2);
    const label = describeCameraGreybox();
    expect(label).toContain(`r=${WORLD.sphereRadius}`);
    expect(label).toContain(`h=${WORLD.cameraHeight}`);
  });
});
