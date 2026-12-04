const TRAIL_HOLD_MS = 380;
const TRAIL_DRAIN_MS = 420;

/** Share clamped resource values and lost-health trails across the battlefield renderers. */
export const createStatusMeterState = () => {
  let value = Number.NaN,
    trail = 0,
    hold = 0;
  return {
    get value() {
      return value;
    },
    get trail() {
      return trail;
    },
    set: (fraction: number) => {
      const next = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
      if (next === value) return false;
      if (next < value) {
        trail = Math.max(trail, value);
        hold = TRAIL_HOLD_MS;
      } else trail = 0;
      value = next;
      return true;
    },
    /** Retain the lost section briefly, then drain it; reduced motion settles immediately. */
    drain: (deltaMs: number, reducedMotion = false) => {
      if (!Number.isFinite(value) || trail <= value) return false;
      if (reducedMotion) trail = 0;
      else if (hold > 0) hold -= deltaMs;
      else trail -= (deltaMs / TRAIL_DRAIN_MS) * Math.max(0.2, trail - value);
      return trail > value;
    },
  };
};
