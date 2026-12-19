import type { UserData } from "@/drizzle/schema";
import { filterRollableBloodlines } from "@/libs/bloodline";
import { bloodlineAccess, routeRewards } from "@/libs/bloodlineRoutes";
import { isItemAvailableInStore } from "@/libs/shop";
import { listActivityStreakConfigForGetConfigs } from "@/queries/activityStreak";
import { fetchRollableBloodlines } from "@/queries/bloodline";
import { grantCounts, routeItems, routeQuests } from "@/queries/bloodlineRoutes";
import type { DrizzleClient } from "@/server/db";
import { getUtcDayKey } from "@/utils/time";

/** Audit a fresh character in the reviewer's village, with no paid perks or previous rolls. */
export async function inspectRoutes(db: DrizzleClient, user: UserData) {
  const [lines, items, quests, passes, counts] = await Promise.all([
    fetchRollableBloodlines(db),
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
      q.questType,
      `level ${q.requiredLevel}–${q.maxLevel}`,
      q.prerequisiteQuestId && "prior quest",
      q.requiredVillage && "village restricted",
      q.startsAt && `from ${q.startsAt}`,
      q.endsAt && `through ${q.endsAt}`,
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
      label: `${window} · ${q.name} · ${gates} · ${r.stage}`,
      expired: window === "Expired",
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
          label: `${pass.streakType} · ${pass.name} · ${r.stage} · ${pass.endDate ? "ends " + getUtcDayKey(pass.endDate) : "no end date"}`,
          expired: false,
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
    const routes = sources.flatMap((s) => {
      const line = lines.find((b) => b.id === s.id && b.rank === rank);
      return s.kind === "line" && line
        ? [
            {
              expired: s.expired,
              label: s.label,
              questId: s.questId,
              reward: line.name,
            },
          ]
        : [];
    });
    for (const i of items)
      for (const e of i.effects) {
        if (e.type !== "rollbloodline" || e.rank !== rank || e.power <= 0) continue;
        const reward = `${i.name} · level ${i.requiredLevel} · ${pool.length ? e.power : 0}% per use · ${pool.length ? (e.power / pool.length).toFixed(3) : 0}% per eligible line`;
        if (i.inShop && isItemAvailableInStore(i.expireFromStoreAt)) {
          const costs = [
            i.cost && `${i.cost} ryo`,
            i.repsCost && `${i.repsCost} reputation points`,
            i.seichiSilverCost && `${i.seichiSilverCost} silver`,
          ]
            .filter(Boolean)
            .join(" + ");
          routes.push({
            expired: false,
            label: `Shop · ${costs || "Free"} · ${i.expireFromStoreAt ? "ends " + getUtcDayKey(new Date(i.expireFromStoreAt)) : "no end date"}`,
            questId: "",
            reward,
          });
        }
        for (const s of sources)
          if (s.kind === "item" && s.id === i.id)
            routes.push({
              expired: s.expired,
              label: s.label,
              questId: s.questId,
              reward,
            });
      }
    return {
      rank,
      starter,
      price,
      natural,
      pool: pool.map((b) => b.name),
      routes,
      counts: counts.filter((c) => c.rank === rank),
    };
  });
}
