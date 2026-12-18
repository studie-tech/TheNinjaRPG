/** Fights rarely land more at once; a rush past this reuses the oldest number. */
export const NUMBER_POOL_SIZE = 12;
export const SHAKE_MS = 300;
/** Numbers stay readable on a zoomed-out phone field, whatever the tile size. */
export const SEVERITY = {
  light: { size: 0.5, minPx: 16, life: 1000, shake: 0 },
  heavy: { size: 0.68, minPx: 20, life: 1200, shake: 0.05 },
  crushing: { size: 0.95, minPx: 26, life: 1400, shake: 0.13 },
} as const;
export const HEAL = { size: 0.5, minPx: 16, life: 1100 };

export const NUMBER_FONT_FAMILY =
  'Impact, "Arial Black", "Arial Narrow", Arial, sans-serif';

/** Eases past the target and back, which gives a landed number its snap. */
export const overshoot = (time: number) => {
  const t = time - 1;
  return 1 + t * t * (3.2 * t + 2.2);
};
