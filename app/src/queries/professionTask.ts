import { and, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { OccupationType } from "@/drizzle/constants";
import {
  craftingRequirement,
  item,
  quest,
  questHistory,
  type UserData,
  userData,
} from "@/drizzle/schema";
import { listHuntingHabitats } from "@/queries/hunting";
import { learnedRecipes } from "@/queries/occupation";
import type { DrizzleClient } from "@/server/db";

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
        eq(item.hidden, false),
        gt(item.auctionMaxPrice, 0),
        occupation === "HUNTER"
          ? eq(item.canBeHunted, true)
          : occupation === "GATHERING"
            ? eq(item.canBeGathered, true)
            : and(
                eq(item.canBeCrafted, true),
                or(
                  eq(item.requiresRecipe, false),
                  inArray(item.id, learnedRecipes(client, userId)),
                ),
                ne(item.itemType, "MEAL"),
                isNull(item.parentItemId),
                gt(item.craftingExperience, 0),
                gt(item.craftingOutputQuantity, 0),
                inArray(
                  item.id,
                  client
                    .select({ id: craftingRequirement.craftItemId })
                    .from(craftingRequirement),
                ),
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

/** Record a daily offer only while its character, profession and previous offers still match. */
export const rememberTaskTarget = (
  client: DrizzleClient,
  user: Pick<UserData, "userId" | "updatedAt" | "professionTaskTargets">,
  task: { day: string; occupation: OccupationType; itemId: string },
) =>
  client
    .update(userData)
    .set({
      professionTaskTargets: {
        ...user.professionTaskTargets,
        [task.occupation]: { day: task.day, itemId: task.itemId },
      },
    })
    .where(
      and(
        eq(userData.userId, user.userId),
        eq(userData.occupation, task.occupation),
        eq(userData.updatedAt, user.updatedAt),
        user.professionTaskTargets
          ? sql`${userData.professionTaskTargets} = CAST(${JSON.stringify(user.professionTaskTargets)} AS JSON)`
          : isNull(userData.professionTaskTargets),
      ),
    );
