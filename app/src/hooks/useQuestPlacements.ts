import { api } from "@/app/_trpc/client";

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
        roster.questPlacements.length &&
        roster.users.some(
          (u) => u.userId === viewer.userId && u.sector === viewer.sector,
        )
          ? roster.questPlacements
          : undefined,
    },
  );
  return data;
}
