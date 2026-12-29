import { and, eq, isNull, sql } from "drizzle-orm";
import {
  quest,
  questHistory,
  sectorMap,
  type UserData,
  userData,
} from "@/drizzle/schema";
import type { ResourceSite } from "@/libs/fieldResources";
import { questAvailabilityUserColumns } from "@/libs/quest/availability";
import type { DrizzleClient } from "@/server/db";
import { completedQuestHistoryRelation } from "@/server/utils/achievementObjectives";
import type { QuestTrackerType } from "@/validators/objectives";

/** Require the same published terrain, live economic definition, position and occupation at commit. */
export const fieldWorkConditions = (user: UserData, site: ResourceSite) => [
  eq(userData.status, "AWAKE"),
  isNull(userData.battleId),
  eq(userData.isAi, false),
  eq(userData.isBanned, false),
  eq(userData.sector, site.sector),
  eq(userData.longitude, site.x),
  eq(userData.latitude, site.y),
  eq(userData.occupation, "GATHERING"),
  eq(userData.gatheringExperience, user.gatheringExperience),
  eq(userData.rank, user.rank),
  sql`${userData.villageId} <=> ${user.villageId}`,
  sql`COALESCE(JSON_UNQUOTE(JSON_EXTRACT(${userData.petTask}, '$.questId')), '') <> ${site.questId}`,
  sql`EXISTS (SELECT 1 FROM ${sectorMap} WHERE ${sectorMap.id} = ${site.mapId} AND ${sectorMap.sector} = ${site.sector} AND ${sectorMap.status} = 'PUBLISHED')`,
  sql`EXISTS (SELECT 1 FROM ${quest} WHERE ${quest.id} = ${site.questId} AND ${quest.updatedAt} = ${new Date(site.revision)})`,
];

/** First work on a source creates its normal personal quest receipt. */
export const insertFieldAttempt = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  site: ResourceSite,
  historyId: string,
  startedAt: Date,
) =>
  client.insert(questHistory).values({
    id: historyId,
    userId,
    questId: site.questId,
    questType: "gathering",
    startedAt,
    questVersion: new Date(site.revision),
    previousAttempts: 1,
  });

/** Reopening a closed receipt and publishing the work timer must be one atomic transition. */
export const reopenFieldAttempt = (
  client: Pick<DrizzleClient, "execute">,
  user: UserData,
  site: ResourceSite,
  history: typeof questHistory.$inferSelect,
  trackers: QuestTrackerType[],
  now: Date,
) =>
  client.execute(sql`
    UPDATE ${userData}
    INNER JOIN ${questHistory} ON ${questHistory.userId}=${userData.userId}
    SET ${userData.updatedAt} = ${now},
        ${userData.questData} = CAST(${JSON.stringify(trackers)} AS JSON),
        ${questHistory.startedAt} = ${now}, ${questHistory.endAt} = NULL,
        ${questHistory.questVersion} = ${new Date(site.revision)},
        ${questHistory.completed} = 0, ${questHistory.entryPaid} = FALSE,
        ${questHistory.previousAttempts} = ${questHistory.previousAttempts} + 1
    WHERE ${userData.userId} = ${user.userId} AND ${userData.updatedAt} = ${user.updatedAt}
      AND ${questHistory.id} = ${history.id} AND ${questHistory.questId} = ${site.questId}
      AND ${questHistory.startedAt} = ${history.startedAt} AND ${questHistory.endAt} IS NOT NULL
      AND ${questHistory.pendingRewardChoice} IS NULL
      AND ${questHistory.previousCompletes} = ${site.generation}
      AND ${and(...fieldWorkConditions(user, site))}
  `);

/** Keep the attempt identity through interruptions. A later start must issue its own timer. */
export const interruptFieldWork = (
  user: Partial<Pick<UserData, "occupation" | "questData" | "updatedAt">>,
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
  return {
    set: {
      updatedAt: sql`GREATEST(CURRENT_TIMESTAMP(3), TIMESTAMPADD(MICROSECOND,1000,${userData.updatedAt}))`,
      questData: sql`JSON_REMOVE(${userData.questData},${path})`,
    },
    where: and(
      eq(userData.updatedAt, user.updatedAt),
      sql`JSON_UNQUOTE(JSON_EXTRACT(${userData.questData},${`${path}.id`}))=${user.questData?.[index]?.fieldWork?.timer?.id}`,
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
      retryDelay: true,
      teamEnabled: true,
      content: true,
    },
    where: eq(quest.questType, "gathering"),
    orderBy: (table, { asc }) => [asc(table.name)],
  });
