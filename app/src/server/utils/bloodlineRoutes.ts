import type { UserData } from "@/drizzle/schema";
import { filterRollableBloodlines } from "@/libs/bloodline";
import { bloodlineAccess, routeRewards } from "@/libs/bloodlineRoutes";
import { isItemAvailableInStore } from "@/libs/shop";
import { listActivityStreakConfigForGetConfigs } from "@/queries/activityStreak";
import {
  grantCounts,
  routeBloodlines,
  routeItems,
  routeQuests,
} from "@/queries/bloodlineRoutes";
import type { DrizzleClient } from "@/server/db";
import { getUtcDayKey } from "@/utils/time";

/** Audit a fresh character in the reviewer's village, with no paid perks or previous rolls. */
export async function inspectRoutes(db: DrizzleClient, user: UserData) {
  const [lines, items, quests, passes, counts] = await Promise.all([
    routeBloodlines(db),
    routeItems(db),
    routeQuests(db),
    listActivityStreakConfigForGetConfigs(db, undefined),
    grantCounts(db),
  ]);
  const now = new Date(),
    today = getUtcDayKey(now);
  const sources = quests.flatMap((q) => {
    const window =
      q.startsAt && q.startsAt > today
        ? "Upcoming"
        : q.endsAt && q.endsAt < today
          ? "Expired"
          : q.endsAt
            ? "Limited"
            : "No end date";
    const gates = [
      `level ${q.requiredLevel}–${q.maxLevel}`,
      q.prerequisiteQuestId && "prior quest",
      q.requiredVillage && "village restricted",
      q.startsAt && `from ${q.startsAt}`,
      q.endsAt ? `through ${q.endsAt}` : "no end date",
    ]
      .filter(Boolean)
      .join(" · ");
    return [
      ...routeRewards(
        q.content.reward ?? {},
        q.content.rewardMode === "choose" ? "Choice" : "Completion",
      ),
      ...(q.content.objectives ?? []).flatMap((o, i) =>
        routeRewards(
          o,
          o.task === "bloodline_collection"
            ? `Collect every visible line in ${o.bloodlineRanks?.join(", ") ?? "all ranks"}.`
            : `Objective ${i + 1} · ${o.task.replaceAll("_", " ")}`,
        ),
      ),
    ].map((r) => ({
      ...r,
      source: q.name,
      category: q.questType.replaceAll("_", " "),
      requirements: gates,
      availability: window,
      questId: q.id,
    }));
  });
  for (const pass of passes) {
    if (
      !pass.isActive ||
      (pass.startDate && pass.startDate > now) ||
      (pass.endDate && pass.endDate < now)
    )
      continue;
    for (const d of pass.rewards)
      for (const r of routeRewards(d.rewards, `Day ${d.dayNumber}`))
        sources.push({
          ...r,
          source: pass.name,
          category: pass.streakType.replaceAll("_", " "),
          requirements: pass.endDate
            ? `Ends ${getUtcDayKey(pass.endDate)}`
            : "No end date",
          availability: pass.endDate ? "Limited" : "No end date",
          questId: "",
        });
  }
  return bloodlineAccess.map(({ rank, science, starter, price }) => {
    const pool = filterRollableBloodlines({
      bloodlines: lines,
      rank,
      user,
      previousRolls: [],
    });
    const natural = pool.length ? science : 0;
    const routes: (Omit<(typeof sources)[number], "id" | "kind"> & {
      reward: string;
      image: string;
      item: { level: number; chance: number } | null;
    })[] = sources.flatMap(({ id, kind, ...source }) => {
      if (kind !== "line") return [];
      const line = lines.find((b) => b.id === id && b.rank === rank);
      return line
        ? [{ ...source, reward: line.name, image: line.image, item: null }]
        : [];
    });
    for (const i of items)
      for (const e of i.effects) {
        if (e.type !== "rollbloodline" || e.rank !== rank || e.power <= 0) continue;
        const reward = {
          reward: i.name,
          image: i.image,
          item: { level: i.requiredLevel, chance: pool.length ? e.power : 0 },
        };
        if (i.inShop && isItemAvailableInStore(i.expireFromStoreAt)) {
          const costs = [
            i.cost && `${i.cost} ryo`,
            i.repsCost && `${i.repsCost} reputation points`,
            i.seichiSilverCost && `${i.seichiSilverCost} silver`,
          ]
            .filter(Boolean)
            .join(" + ");
          routes.push({
            ...reward,
            category: "Shop",
            source: costs || "Free",
            requirements: i.expireFromStoreAt
              ? `Ends ${i.expireFromStoreAt}`
              : "No end date",
            availability: i.expireFromStoreAt ? "Limited" : "No end date",
            stage: "",
            questId: "",
          });
        }
        for (const { id, kind, ...source } of sources)
          if (kind === "item" && id === i.id) routes.push({ ...source, ...reward });
      }
    return {
      rank,
      starter,
      price,
      natural,
      pool: pool.map(({ id, name, image }) => ({ id, name, image })),
      routes,
      counts: counts.filter((c) => c.rank === rank),
    };
  });
}
