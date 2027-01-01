import {
  and,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import {
  type QuestHistory,
  quest,
  questHistory,
  sectorMap,
  type UserData,
  userData,
  warCamp,
} from "@/drizzle/schema";
import type { ResourceSite } from "@/libs/fieldResources";
import { questAvailabilityUserColumns } from "@/libs/quest/availability";
import { actionReadinessSqlSet } from "@/queries/actionReadiness";
import type { DrizzleClient } from "@/server/db";
import { completedQuestHistoryRelation } from "@/server/utils/achievementObjectives";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { getUtcDayKey } from "@/utils/time";
import type { QuestTrackerType } from "@/validators/objectives";

/** Give Jobs public routes without directing travelers into temporary war camps.
 * An occupant can still work locally. Travel owns admission for war participants. */
export const listResourceMapSectors = (
  client: Pick<DrizzleClient, "select">,
  sectors: number[],
  origin: number,
) => {
  const now = new Date();
  const camps = client
    .select({ sector: warCamp.sector })
    .from(warCamp)
    .where(
      and(
        isNull(warCamp.resolvedAt),
        gt(warCamp.endsAt, now),
        lte(warCamp.startsAt, now),
        ne(warCamp.sector, origin),
      ),
    );
  return client
    .select({ id: sectorMap.id, sector: sectorMap.sector, version: sectorMap.version })
    .from(sectorMap)
    .where(
      and(
        inArray(sectorMap.sector, sectors),
        eq(sectorMap.status, "PUBLISHED"),
        notInArray(sectorMap.sector, camps),
      ),
    );
};

/** Require the same published terrain, live economic definition, position and occupation at commit. */
export const fieldWorkConditions = (user: UserData, site: ResourceSite) => [
  isNull(userData.battleId),
  eq(userData.isAi, false),
  eq(userData.isBanned, false),
  eq(userData.sector, site.sector),
  eq(userData.longitude, site.x),
  eq(userData.latitude, site.y),
  eq(userData.occupation, "GATHERING"),
  eq(userData.gatheringExperience, user.gatheringExperience),
  eq(userData.rank, user.rank),
  eq(userData.role, user.role),
  eq(userData.playsAsPlayer, user.playsAsPlayer),
  sql`${userData.villageId} <=> ${user.villageId}`,
  sql`COALESCE(JSON_UNQUOTE(JSON_EXTRACT(${userData.petTask}, '$.questId')), '') <> ${site.questId}`,
  sql`EXISTS (SELECT 1 FROM ${sectorMap} WHERE ${sectorMap.id} = ${site.mapId} AND ${sectorMap.sector} = ${site.sector} AND ${sectorMap.status} = 'PUBLISHED')`,
  sql`EXISTS (SELECT 1 FROM ${quest} WHERE ${quest.id} = ${site.questId} AND ${quest.updatedAt} = ${new Date(site.revision)})`,
];

/** First work on a source creates its normal personal quest receipt. */
export const insertFieldAttempt = (
  client: Pick<DrizzleClient, "insert">,
  attempt: QuestHistory,
) => client.insert(questHistory).values(attempt);

/** Reopening a closed receipt and publishing the work timer must be one atomic transition. */
export const reopenFieldAttempt = (
  client: Pick<DrizzleClient, "execute">,
  user: UserData,
  site: ResourceSite,
  history: typeof questHistory.$inferSelect,
  trackers: QuestTrackerType[],
  now: Date,
  readiness: ActionReadinessWrite,
) =>
  client.execute(sql`
    UPDATE ${userData}
    INNER JOIN ${questHistory} ON ${questHistory.userId}=${userData.userId}
    SET ${actionReadinessSqlSet(readiness, ["questData"])} ${userData.updatedAt} = ${now},
        ${userData.questData} = CAST(${JSON.stringify(trackers)} AS JSON),
        ${questHistory.startedAt} = ${now}, ${questHistory.endAt} = NULL,
        ${questHistory.questVersion} = ${new Date(site.revision)},
        ${questHistory.completed} = 0, ${questHistory.entryPaid} = FALSE, ${questHistory.isolated} = FALSE,
        ${questHistory.previousAttempts} = ${questHistory.previousAttempts} + 1
    WHERE ${userData.userId} = ${user.userId} AND ${userData.updatedAt} = ${user.updatedAt}
      AND ${questHistory.id} = ${history.id} AND ${questHistory.questId} = ${site.questId}
      AND ${questHistory.startedAt} = ${history.startedAt} AND ${questHistory.endAt} IS NOT NULL
      AND ${questHistory.pendingRewardChoice} IS NULL
      AND ${questHistory.previousCompletes} = ${site.generation}
      AND ${and(...fieldWorkConditions(user, site), readiness.where)}
  `);

/** Keep the attempt identity through interruptions. A later start must issue its own timer. */
export const interruptFieldWork = (
  user: Partial<Pick<UserData, "occupation" | "questData" | "updatedAt">>,
  projected?: ActionReadinessWrite["set"]["questData"],
) => {
  const index = user.questData?.findIndex((t) => !!t.fieldWork?.timer) ?? -1;
  if (index < 0 || !user.updatedAt)
    return {
      set: {},
      // A field start racing the movement read advances the stamp. Only that race needs to check JSON.
      where:
        user.occupation === "GATHERING" && user.updatedAt
          ? sql`(${userData.updatedAt} = ${user.updatedAt} OR NOT COALESCE(JSON_CONTAINS_PATH(${userData.questData},'one','$[*].fieldWork.timer'),0))`
          : undefined,
    };
  const path = `$[${index}].fieldWork.timer`;
  const timerId = user.questData?.[index]?.fieldWork?.timer?.id;
  // Auto-wake can reorder trackers while settling training. Guard the stored
  // index, but interrupt by timer identity in the projected progress.
  const questData = Array.isArray(projected)
    ? projected.map((tracker) =>
        tracker.fieldWork?.timer && tracker.fieldWork.timer.id === timerId
          ? { ...tracker, fieldWork: { ...tracker.fieldWork, timer: undefined } }
          : tracker,
      )
    : sql`JSON_REMOVE(${userData.questData},${path})`;
  return {
    set: {
      updatedAt: sql`GREATEST(CURRENT_TIMESTAMP(3), TIMESTAMPADD(MICROSECOND,1000,${userData.updatedAt}))`,
      questData,
    },
    where: and(
      eq(userData.updatedAt, user.updatedAt),
      sql`JSON_UNQUOTE(JSON_EXTRACT(${userData.questData},${`${path}.id`}))=${timerId}`,
    ),
  };
};

/** A single read for gathering visibility, active attempts, local timers and prerequisites. */
export const findResourceViewer = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: {
      ...questAvailabilityUserColumns,
      userId: true,
      occupation: true,
      sector: true,
      questData: true,
      petTask: true,
    },
    with: {
      village: { columns: { sector: true } },
      completedQuests: completedQuestHistoryRelation,
      userQuests: {
        columns: { id: true, questId: true, startedAt: true },
        where: and(
          eq(questHistory.questType, "gathering"),
          eq(questHistory.completed, 0),
          isNull(questHistory.endAt),
        ),
      },
    },
  });

/** The editor can pin future collections before making a definition visible to players. */
export const listResourceDefinitions = (client: Pick<DrizzleClient, "query">) =>
  client.query.quest.findMany({
    columns: {
      id: true,
      name: true,
      questType: true,
      requiredVillage: true,
      retryDelay: true,
      teamEnabled: true,
      content: true,
    },
    where: eq(quest.questType, "gathering"),
    orderBy: (table, { asc }) => [asc(table.name)],
  });

/** Public item pages can name a current field collection without loading personal maps. */
export const listManualResourceQuests = (
  client: Pick<DrizzleClient, "query">,
  itemId: string,
) => {
  const today = getUtcDayKey();
  return client.query.quest.findMany({
    columns: {
      id: true,
      name: true,
      questType: true,
      questRank: true,
      requiredVillage: true,
      requiredLevel: true,
      maxLevel: true,
      gatheringRank: true,
      petTaskMinutes: true,
      retryDelay: true,
      teamEnabled: true,
      content: true,
    },
    with: { village: { columns: { name: true } } },
    where: and(
      eq(quest.questType, "gathering"),
      eq(quest.hidden, false),
      or(isNull(quest.startsAt), lte(quest.startsAt, today)),
      or(isNull(quest.endsAt), gt(quest.endsAt, today)),
      sql`JSON_CONTAINS(${quest.content}, JSON_QUOTE(${itemId}), '$.objectives[0].collectItemIds')`,
    ),
    orderBy: (table, { asc }) => [asc(table.name)],
  });
};
