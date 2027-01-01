import { api } from "@/app/_trpc/client";
import type { UserQuest } from "@/drizzle/schema";
import { getQuestNavigationPlacements } from "@/libs/mapLocations";
import { useActiveLayout } from "@/utils/LayoutContext";

/** Only field walks to a placed NPC need the sector roster on an objective card. */
export function useQuestWalkPlacements(
  quest: UserQuest["quest"],
  viewer?: { userId: string; sector: number; tutorialActive: boolean },
) {
  const world = useActiveLayout() === "sector";
  return useQuestPlacements(
    world &&
      viewer &&
      !viewer.tutorialActive &&
      quest.content.objectives.some((o) => o.overworldPlacementId && o.journey)
      ? viewer
      : undefined,
  );
}

/** Follow the sector's published NPC positions without fetching a roster for a quest card or globe. */
export function useQuestPlacements(viewer?: { userId: string; sector: number } | null) {
  const { data } = api.travel.getSectorData.useQuery(
    { sector: viewer?.sector ?? -1 },
    {
      enabled: false,
      subscribed: !!viewer,
      notifyOnChangeProps: ["data"],
      // During a crossing a response can belong to a different sector than its query key.
      select: (roster) =>
        viewer &&
        roster.users.some(
          (u) => u.userId === viewer.userId && u.sector === viewer.sector,
        )
          ? getQuestNavigationPlacements(
              viewer.sector,
              roster.questPlacements,
              roster.overworldAis,
            )
          : undefined,
    },
  );
  return data;
}
