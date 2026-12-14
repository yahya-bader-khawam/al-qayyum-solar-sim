export interface CaptureCameraOffset {
  yawRad?: number;
  pitchRad?: number;
  zoomFactor?: number;
  targetX?: number;
  snap?: boolean;
}

declare global {
  interface Window {
    __SIM_CAPTURE_MODE__?: boolean;
    __SIM_CAPTURE_DT__?: number;
    __SIM_CAM_OFFSET__?: CaptureCameraOffset | null;
    __SIM_CAPTURE__?: Record<string, unknown>;
  }
}

/**
 * Returns deterministic capture dt when running under ?capture=1,
 * or standard clamped R3F frame delta in normal interactive mode.
 */
export function getSceneDelta(rawDelta: number): number {
  if (typeof window !== 'undefined' && window.__SIM_CAPTURE_MODE__) {
    return typeof window.__SIM_CAPTURE_DT__ === 'number' ? window.__SIM_CAPTURE_DT__ : 0;
  }
  return Math.min(rawDelta, 0.05);
}
