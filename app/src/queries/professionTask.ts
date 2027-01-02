import { and, eq, gt, gte, isNull, lt, or, sql } from "drizzle-orm";
import type { OccupationType } from "@/drizzle/constants";
import { item, quest, questHistory, type UserData, userData } from "@/drizzle/schema";
import { listHuntingHabitats } from "@/queries/hunting";
import { availableRecipeFilter } from "@/queries/occupation";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { hasNoHuntingBattle } from "@/server/utils/concurrency";
import { periodStart } from "@/utils/time";

/** Load only published, priced targets and the active profession's acquisition rules. */
export const fetchTaskSources = async (
  client: DrizzleClient,
  occupation: OccupationType,
  userId: string,
) => {
  const [items, habitats, quests, completedQuests] = await Promise.all([
    client.query.item.findMany({
      columns: {
        id: true,
        name: true,
        image: true,
        updatedAt: true,
        auctionMaxPrice: true,
        rarity: true,
        itemType: true,
        craftingExperience: true,
        craftingOutputQuantity: true,
      },
      where: and(
        gt(item.auctionMaxPrice, 0),
        occupation === "CRAFTING"
          ? and(
              availableRecipeFilter(client, userId),
              gt(item.craftingExperience, 0),
              gt(item.craftingOutputQuantity, 0),
            )
          : and(
              eq(item.hidden, false),
              eq(occupation === "HUNTER" ? item.canBeHunted : item.canBeGathered, true),
            ),
      ),
      orderBy: item.id,
    }),
    occupation === "HUNTER" ? listHuntingHabitats(client) : [],
    occupation === "GATHERING"
      ? client.query.quest.findMany({
          where: and(eq(quest.questType, "gathering"), eq(quest.hidden, false)),
          orderBy: quest.id,
        })
      : [],
    occupation === "GATHERING"
      ? client.query.questHistory.findMany({
          columns: { id: true, questId: true, completed: true },
          where: and(eq(questHistory.userId, userId), gt(questHistory.completed, 0)),
        })
      : [],
  ]);
  return { items, habitats, quests, completedQuests };
};

/** Compare the full JSON snapshot so switching occupations cannot reset the shared limit. */
export const matchesTaskTargets = (targets: UserData["professionTaskTargets"]) =>
  targets
    ? sql`${userData.professionTaskTargets} = CAST(${JSON.stringify(targets)} AS JSON)`
    : isNull(userData.professionTaskTargets);

/** Record a daily offer only while its character, profession and previous offers still match. */
export const rememberTaskTarget = (
  client: DrizzleClient,
  user: Pick<UserData, "userId" | "updatedAt" | "professionTaskTargets">,
  task: { day: string; occupation: OccupationType; itemId: string; rolls: number },
  payment?: {
    cost: number;
    now: Date;
    updatedAt: Date;
    readiness: ActionReadinessWrite;
  },
) => {
  const target = { day: task.day, itemId: task.itemId, rolls: task.rolls };
  return client
    .update(userData)
    .set({
      ...payment?.readiness.set,
      ...(payment
        ? {
            money: sql`${userData.money} - ${payment.cost}`,
            updatedAt: payment.updatedAt,
          }
        : {}),
      professionTaskTargets: {
        ...user.professionTaskTargets,
        [task.occupation]: target,
      },
    })
    .where(
      and(
        eq(userData.userId, user.userId),
        eq(userData.occupation, task.occupation),
        eq(userData.updatedAt, user.updatedAt),
        matchesTaskTargets(user.professionTaskTargets),
        payment
          ? and(
              payment.readiness.where,
              eq(userData.isBanned, false),
              gte(userData.money, payment.cost),
              or(
                isNull(userData.professionTaskAt),
                lt(userData.professionTaskAt, periodStart("daily", payment.now)),
              ),
              hasNoHuntingBattle(user.userId),
            )
          : undefined,
      ),
    );
};
