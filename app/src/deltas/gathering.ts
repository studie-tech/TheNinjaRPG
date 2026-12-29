import { getUserProgressionUpdate } from "@/deltas/profile";
import type { ResourceSite } from "@/libs/fieldResources";
import type { QuestTrackerType } from "@/validators/objectives";

/** Project a confirmed timer onto its original source. Regeneration and revision changes need rediscovery. */
export const getFieldTimerUpdate = <T extends ResourceSite & { timer?: unknown }>(
  sites: T[],
  source: Pick<
    ResourceSite,
    "questId" | "generation" | "revision" | "mapId" | "sector" | "x" | "y"
  >,
  timer: T["timer"],
) => {
  const match = sites.find((s) => s.questId === source.questId);
  if (
    !match ||
    match.mapId !== source.mapId ||
    match.sector !== source.sector ||
    match.x !== source.x ||
    match.y !== source.y ||
    match.generation !== source.generation ||
    match.revision !== source.revision
  )
    return;
  return sites.map((s) => (s === match ? { ...s, timer } : s));
};

/** Publish an open receipt with its timer only after both profile and history writes succeed. */
export const getFieldAttemptUpdate = (
  user: Parameters<typeof getUserProgressionUpdate>[0],
  publishedAchievementIds: readonly string[],
  attempt: Parameters<typeof getUserProgressionUpdate>[0]["userQuests"][number],
  tracker: QuestTrackerType,
  updatedAt: Date,
) =>
  getUserProgressionUpdate(
    {
      ...user,
      updatedAt,
      questData: [
        ...(user.questData ?? []).filter((t) => t.id !== tracker.id),
        tracker,
      ],
      userQuests: [...user.userQuests.filter((row) => row.id !== attempt.id), attempt],
      // Reopened history still contributes prior completions to job and achievement goals.
      completedQuests: user.completedQuests.map((row) =>
        row.id === attempt.id
          ? {
              ...row,
              completed: attempt.completed,
              previousCompletes: attempt.previousCompletes,
            }
          : row,
      ),
    },
    publishedAchievementIds,
  );
