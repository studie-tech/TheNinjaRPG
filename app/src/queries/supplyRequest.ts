import { and, eq, gt, gte, isNull, lt, lte, notExists, or, sql } from "drizzle-orm";
import {
  DURABILITY_MAX_DEFAULT,
  PROFESSION_TASK_SILVER,
  SUPPLY_REQUEST_DAILY_LIMIT,
} from "@/drizzle/constants";
import {
  item,
  type UserData,
  type UserItem,
  userData,
  userItem,
  userItemImbuement,
} from "@/drizzle/schema";
import { supplyExperienceField } from "@/libs/supplyRequest";
import { actionReadinessSqlSet } from "@/queries/actionReadiness";
import { matchesTaskTargets } from "@/queries/professionTask";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { hasNoHuntingBattle } from "@/server/utils/concurrency";
import { periodStart } from "@/utils/time";
import type { QueryCondition } from "@/utils/typeutils";
import type { QuestTrackerType } from "@/validators/objectives";

/** Load carried supply snapshots, optionally restricted to the reviewed stack. */
export const listSupplyRequestStacks = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
  userItemId?: string,
  itemId?: string,
) =>
  client.query.userItem.findMany({
    where: and(
      eq(userItem.userId, userId),
      userItemId === undefined ? undefined : eq(userItem.id, userItemId),
      itemId === undefined ? undefined : eq(userItem.itemId, itemId),
      gt(userItem.quantity, 0),
      eq(userItem.equipped, "NONE"),
      eq(userItem.storedAtHome, false),
      isNull(userItem.fortification),
    ),
    columns: {
      id: true,
      itemId: true,
      quantity: true,
      updatedAt: true,
      equipped: true,
      storedAtHome: true,
      isInAuction: true,
      craftingFinishedAt: true,
      activeVariantId: true,
      level: true,
      experience: true,
      durability: true,
    },
    with: {
      item: {
        columns: {
          name: true,
          image: true,
          auctionMaxPrice: true,
          canBeCrafted: true,
          canBeGathered: true,
          canBeHunted: true,
        },
      },
      imbuements: { columns: { id: true } },
    },
  });

/** Joined UPDATE for a profession exchange. Multi-stack callers roll back partial matches. */
export const submitSupplyRequestAtomically = (
  client: Pick<DrizzleClient, "execute" | "select">,
  user: Pick<UserData, "userId" | "updatedAt"> & {
    occupation: NonNullable<UserData["occupation"]>;
  },
  plan: {
    stack: Pick<UserItem, "id" | "itemId" | "quantity" | "updatedAt">;
    take: number;
  }[],
  request: {
    taskItemUpdatedAt?: Date;
    taskTargets?: UserData["professionTaskTargets"];
    supplyUsed: number;
    auctionMaxPrice: number;
    ryo: number;
    experience: number;
    claimedAt: Date;
    updatedAt: Date;
    questData: QuestTrackerType[];
  },
  readiness?: ActionReadinessWrite,
  questState?: { set: Record<string, unknown>; where?: QueryCondition[] },
) => {
  const experience = userData[supplyExperienceField(user.occupation)];
  const flag =
    user.occupation === "CRAFTING"
      ? item.canBeCrafted
      : user.occupation === "GATHERING"
        ? item.canBeGathered
        : item.canBeHunted;
  const day = periodStart("daily", request.claimedAt);
  const task = request.taskItemUpdatedAt;
  const allowance = task
    ? and(
        or(isNull(userData.professionTaskAt), lt(userData.professionTaskAt, day)),
        matchesTaskTargets(request.taskTargets ?? null),
        eq(item.updatedAt, task),
        eq(item.hidden, false),
        lte(userData.seichiSilver, 2147483647 - PROFESSION_TASK_SILVER),
      )
    : request.supplyUsed === 0
      ? or(isNull(userData.supplyRequestAt), lt(userData.supplyRequestAt, day))
      : and(
          gte(userData.supplyRequestAt, day),
          eq(userData.supplyRequestCount, request.supplyUsed),
          lt(userData.supplyRequestCount, SUPPLY_REQUEST_DAILY_LIMIT),
        );
  const payment = task
    ? sql`${userData.professionTaskAt} = ${sql.param(request.claimedAt, userData.professionTaskAt)}, ${userData.seichiSilver} = ${userData.seichiSilver} + ${PROFESSION_TASK_SILVER}`
    : sql`${userData.supplyRequestCount} = ${request.supplyUsed === 0 ? 1 : sql`${userData.supplyRequestCount} + 1`}, ${userData.supplyRequestAt} = ${sql.param(request.claimedAt, userData.supplyRequestAt)}`;
  if (!plan[0]) throw new Error("Missing profession inventory");
  const take =
    plan.length === 1
      ? plan[0].take
      : sql`CASE ${userItem.id} ${sql.join(
          plan.map(({ stack, take }) => sql`WHEN ${stack.id} THEN ${take}`),
          sql` `,
        )} END`;
  return client.execute(sql`UPDATE ${userItem}
    INNER JOIN ${userData} ON ${eq(userData.userId, userItem.userId)}
    INNER JOIN ${item} ON ${eq(item.id, userItem.itemId)}
    SET ${actionReadinessSqlSet(
      {
        set: { ...readiness?.set, questData: request.questData, ...questState?.set },
        where: readiness?.where,
      },
      ["updatedAt", "money", "seichiSilver", supplyExperienceField(user.occupation)],
    )} ${userItem.quantity} = ${userItem.quantity} - ${take},
        ${userItem.updatedAt} = ${sql.param(request.updatedAt, userItem.updatedAt)},
        ${userData.money} = ${userData.money} + ${request.ryo},
        ${experience} = ${experience} + ${request.experience},
        ${payment},
        ${userData.updatedAt} = ${sql.param(request.updatedAt, userData.updatedAt)}
    WHERE ${and(
      eq(userItem.userId, user.userId),
      or(
        ...plan.map(({ stack, take }) =>
          and(
            eq(userItem.id, stack.id),
            eq(userItem.itemId, stack.itemId),
            eq(userItem.quantity, stack.quantity),
            gte(userItem.quantity, take),
            eq(userItem.updatedAt, stack.updatedAt),
          ),
        ),
      ),
      eq(userItem.equipped, "NONE"),
      eq(userItem.storedAtHome, false),
      isNull(userItem.fortification),
      eq(userItem.isInAuction, false),
      or(
        isNull(userItem.craftingFinishedAt),
        lte(userItem.craftingFinishedAt, request.claimedAt),
      ),
      isNull(userItem.activeVariantId),
      eq(userItem.level, 1),
      eq(userItem.experience, 0),
      eq(userItem.durability, DURABILITY_MAX_DEFAULT),
      notExists(
        client
          .select({ id: userItemImbuement.id })
          .from(userItemImbuement)
          .where(eq(userItemImbuement.userItemId, userItem.id)),
      ),
      eq(item.auctionMaxPrice, request.auctionMaxPrice),
      eq(flag, true),
      eq(userData.updatedAt, user.updatedAt),
      ...(questState?.where ?? []),
      eq(userData.occupation, user.occupation),
      readiness?.where ?? eq(userData.status, "AWAKE"),
      eq(userData.isBanned, false),
      allowance,
      lte(experience, 2147483647 - request.experience),
      lte(userData.money, Number.MAX_SAFE_INTEGER - request.ryo),
      hasNoHuntingBattle(user.userId),
    )}`);
};
