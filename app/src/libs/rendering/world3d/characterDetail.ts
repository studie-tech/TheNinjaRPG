import type { CharacterModelDetail } from "@/validators/characterModel";

/** Select geometry by CSS silhouette height, with a dead band to avoid rebuilds near zoom boundaries. */
export const characterModelDetail = (
  height: number,
  previous?: CharacterModelDetail,
): CharacterModelDetail => {
  if (!Number.isFinite(height) || height <= 0) return "full";
  if (previous === "distant" && height <= 88) return "distant";
  if (previous === "medium" && height >= 72 && height <= 176) return "medium";
  if (previous === "full" && height >= 144) return "full";
  return height <= 80 ? "distant" : height <= 160 ? "medium" : "full";
};
