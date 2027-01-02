import { api } from "@/app/_trpc/client";
import { fieldVisitUpdate } from "@/libs/quest/fieldVisit";
import type { ResidentVisit } from "@/libs/quest/missionEncounter";
import { residentStory, residentVillage } from "@/libs/quest/residentStory";
import { useActiveLayout } from "@/utils/LayoutContext";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import { supportsResidentBriefing } from "@/validators/encounter";

/** Only permanent residents offer stories. Active quests already carry their own text. */
export function useResidentStories(
  visit: ResidentVisit,
  sector: number,
  permanent: boolean,
  field?: ResidentStory,
) {
  const world = useActiveLayout() === "sector";
  const {
    data: user,
    achievementProgress,
    canReadAccount,
  } = useRequiredUserDataSelector((u) => ({
    home: residentVillage(u),
    sector: u.sector,
    active: u.userQuests,
    receipts: u.completedQuests,
    trackers: u.questData,
  }));
  const home =
    visit.post !== field?.post &&
    permanent &&
    canReadAccount &&
    user?.home?.sector === sector &&
    user.sector === sector
      ? user.home
      : undefined;
  const selected = visit.selection?.questId;
  const matches = (row: { questId: string }) => !selected || row.questId === selected;
  const claimed = user?.receipts?.filter((r) => r.completed && matches(r)) ?? [];
  const atHome = !!home && home.type !== "SAFEZONE";
  const needsAchievements =
    atHome &&
    (!!achievementProgress?.some(matches) ||
      claimed.some((r) => r.questType === "achievement"));
  const needsTiers = atHome && claimed.some((r) => r.questType === "tier");
  const achievements = api.quests.getAchievementCatalogue.useQuery(undefined, {
    enabled: needsAchievements,
    staleTime: 5 * 60 * 1000,
  });
  const tiers = api.quests.getAll.useQuery(
    { questType: "tier", hidden: false, limit: 500 },
    {
      enabled: needsTiers,
      staleTime: 5 * 60 * 1000,
    },
  );
  const stories: ResidentStory[] = [];
  if (field?.post === visit.post && canReadAccount && user?.sector === sector)
    stories.push(field);
  if (home && user) {
    const replay = visit.replay;
    const earned = new Map(claimed.map((r) => [r.questId, r]));
    const definitions = new Map(
      [
        ...(needsAchievements ? (achievements.data ?? []) : []),
        ...(needsTiers ? (tiers.data?.data ?? []) : []),
        ...user.active.filter(matches).map((u) => u.quest),
      ].map((q) => [q.id, q]),
    );
    if (
      replay &&
      supportsResidentBriefing(replay.quest) &&
      selected === replay.quest.id &&
      earned.get(selected)?.id === replay.receiptId
    )
      definitions.set(selected, replay.quest);
    const active = new Map(
      [...user.active, ...(achievementProgress ?? [])]
        .filter(matches)
        .map((h) => [h.questId, h]),
    );
    for (const quest of definitions.values()) {
      if (!quest.content.postDialogue) continue;
      // A receipt from an earlier assignment must not replace the current briefing.
      const history =
        quest.questType === "daily" ||
        quest.questType === "anbu" ||
        quest.questType === "pvp"
          ? active.get(quest.id)
          : (earned.get(quest.id) ?? active.get(quest.id));
      if (!history) continue;
      const story = residentStory(
        home,
        quest,
        history,
        user.trackers?.find((t) => t.id === quest.id),
      );
      if (story?.post === visit.post) stories.push(story);
    }
  }
  const queries = [
    ...(needsAchievements ? [achievements] : []),
    ...(needsTiers ? [tiers] : []),
  ];
  const failed = queries.filter((q) => q.isError);
  const story = stories.find(
    (s) =>
      s.selection.questId === selected &&
      s.selection.attempt === visit.selection?.attempt,
  );
  return {
    visit,
    update:
      !story && canReadAccount && user?.sector === sector
        ? fieldVisitUpdate(visit, user.active, user.trackers, { sector, world })
        : undefined,
    stories,
    story,
    topic: story?.topics.find((t) => t.objectiveId === visit.topic),
    pending: queries.some((q) => q.isLoading),
    retry: failed.length
      ? () => {
          for (const q of failed) void q.refetch();
        }
      : undefined,
  };
}

type ResidentStory = NonNullable<ReturnType<typeof residentStory>>;
