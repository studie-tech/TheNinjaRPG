export type CharacterDetail = 32 | 64 | 128;

/** Match painted pixels to the physical screen footprint; headroom prevents zoom-boundary churn. */
export const characterMapDetail = (
  paintedHeight: number,
  current?: CharacterDetail,
): CharacterDetail => {
  if (!Number.isFinite(paintedHeight) || paintedHeight <= 0) return 128;
  if (current === 128 && paintedHeight > 48) return 128;
  if (current === 64 && paintedHeight <= 64 && paintedHeight > 24) return 64;
  if (current === 32 && paintedHeight <= 32) return 32;
  return paintedHeight <= 32 ? 32 : paintedHeight <= 64 ? 64 : 128;
};
