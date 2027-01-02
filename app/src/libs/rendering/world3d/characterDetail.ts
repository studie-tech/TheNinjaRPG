import type { CharacterModelDetail } from "@/validators/characterModel";

/**
 * Project the axis of a standing capsule. Its 60 cm breadth remains visible even
 * directly overhead, where the head and the feet overlap on screen.
 */
export const projectedHumanScale = (axis: number) => (1 + 2 * Math.min(1, axis)) / 3;

/** Select geometry by projected silhouette height, with a dead band to avoid rebuilds near zoom boundaries. */
export const characterModelDetail = (
  height: number,
  previous?: CharacterModelDetail,
  ceiling: CharacterModelDetail = "full",
): CharacterModelDetail => {
  if (ceiling === "distant") return "distant";
  if (!Number.isFinite(height) || height <= 0) return ceiling;
  if (ceiling === "medium" && height > 88) return "medium";
  if (previous === "distant" && height <= 88) return "distant";
  if (previous === "medium" && height >= 72 && height <= 176) return "medium";
  if (previous === "full" && height >= 144) return "full";
  return height <= 80 ? "distant" : height <= 160 ? "medium" : "full";
};
