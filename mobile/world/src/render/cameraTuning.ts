/**
 * Every number that shapes how a finger moves the world camera. Distances are CSS pixels,
 * which are the same physical size on every phone whatever its pixel density.
 */
export const CAMERA_TUNING = {
  /**
   * Finger travel below which a touch is a tap or a resting finger: the camera does not move.
   * Tap-to-inspect uses the same number, so a touch is either a tap or a drag, never both.
   */
  tapSlopPx: 10,

  drag: {
    /**
     * Ground moved per ground the finger covers. At 1 the ground that was under the finger
     * stays under it at every zoom. Below 1 the world trails the finger, above 1 it runs ahead.
     */
    groundGain: 1,
    /**
     * Towards the horizon one pixel covers far more ground than at the middle of the screen.
     * A drag never moves the ground faster than this multiple of the mid-screen rate.
     */
    maxGainVsScreenCentre: 2.5,
    /**
     * The camera rises and falls over hills, which shifts the picture under a moving finger.
     * Each finger step may move the ground this much further or shorter than the finger to
     * bring the held ground back under it. 0 never corrects; 1 could stall a step.
     */
    terrainCatchUp: 0.75,
  },

  /** The coast after a finger lifts while still moving. */
  glide: {
    /** Finger movement this recently before the lift sets the release speed. */
    velocityWindowMs: 100,
    /** A finger that has not moved for this long before lifting has stopped: no glide. */
    stillBeforeLiftMs: 40,
    /** Release speed below which there is no glide. */
    minReleaseSpeedPxPerSec: 300,
    /** Release speed is treated as no faster than this. */
    maxReleaseSpeedPxPerSec: 3000,
    /** Share of the release speed the glide starts with. */
    carry: 0.6,
    /** Exponential slow-down rate per second. Glide distance is `carry × speed ÷ decayPerSec`. */
    decayPerSec: 6,
    /** The glide ends once it is slower than a finger moving at this speed. */
    stopSpeedPxPerSec: 20,
    /** The glide ends after this long whatever its speed. */
    maxDurationMs: 900,
  },

  /** Two fingers: pinch to zoom, move together to pan, twist to turn. */
  pinch: {
    /** Change in finger spread before a pinch starts to zoom. */
    zoomSlopPx: 8,
    /** Twist before two fingers start to turn the view (about 11°). */
    twistSlopRad: 0.2,
    /** View turn per finger twist. At 1 the ground under both fingers turns with them. */
    twistGain: 1,
  },
} as const;
