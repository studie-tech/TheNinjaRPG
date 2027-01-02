import * as Sentry from "@sentry/nextjs";
import { getInventoryQuantityChanges } from "@/deltas/item";
import { MasteryQueueKinds } from "@/drizzle/constants";
import type {
  Item,
  UserData,
  UserItem,
  UserRaidBuff,
  UserTitle,
} from "@/drizzle/schema";
import { findStoredMealBuff, mealBuffId, nextMealEffects } from "@/libs/mealBonuses";
import { hasEnergyQueue } from "@/libs/queue";
import { getTimedRegeneration } from "@/libs/timedBuffs";
import { regenerationBuffs } from "@/libs/titles";
import { getMasteryTrainingState, masteryTrainingEndsAt } from "@/libs/train";
import {
  deleteEmptyUserItem,
  deleteLegacyMealBuff,
  deleteUserCookingJobForSettleCookingExperience,
  executeConsumedForConsumeMeal,
  executeRowsForSettleCookingExperience,
  insertUserRaidBuffForConsumeMeal,
} from "@/queries/item";
import { errorResponse } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { recordItemHistory, stackHistory } from "@/server/utils/itemHistory";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { getNextUserSnapshotAt } from "@/utils/time";

/**
 * Atomically exchanges each due receipt's XP for an account increment, independently of
 * output stacks. Zero XP marks a delivered receipt until best-effort cleanup removes it.
 * Returns true for every due snapshot, including lost claims and partial failures, so
 * callers reload account XP instead of returning a snapshot from before another claim.
 */
export const settleCookingExperience = async (
  client: DrizzleClient,
  userId: string,
  jobs: readonly { id: string; experience: number; finishesAt: Date }[],
  now = new Date(),
) => {
  const due = jobs.filter((job) => job.finishesAt <= now);
  if (!due.length) return false;
  for (const job of due) {
    if (job.experience <= 0) continue;
    try {
      // Drizzle cannot express this joined UPDATE. Claim one receipt per statement:
      // MySQL updates a joined account row only once even if several receipts match.
      // Use the guarded literal XP because multi-table assignment order is unspecified;
      // reading receipt.experience while also zeroing it could otherwise award zero.
      await retryOnDeadlock(() =>
        executeRowsForSettleCookingExperience(client, job, userId, now),
      );
    } catch (error) {
      // Other receipts may already have committed. Keep this one retryable and finish
      // reconciliation rather than hiding successful grants behind a stale profile.
      Sentry.captureException(error, {
        level: "warning",
        tags: { source: "settleCookingExperience" },
      });
    }
  }
  try {
    await retryOnDeadlock(() =>
      deleteUserCookingJobForSettleCookingExperience(client, userId, now),
    );
  } catch (error) {
    // A zero marker cannot grant XP again; cleanup failure must not undo reconciliation.
    Sentry.captureException(error, {
      level: "warning",
      tags: { source: "settleCookingExperience" },
    });
  }
  return true;
};

/**
 * One joined update claims the account snapshot, debits the exact carried stack and
 * replaces the meal buff for that effect type together. Different meal effect types
 * coexist in separate slots. Only expired empty placeholders and harmless zero-quantity
 * stacks can remain if preparatory or cleanup work loses a race.
 */
export const consumeMeal = async ({
  client,
  user,
  owned,
  expectedQuantity,
  readiness,
}: {
  client: DrizzleClient;
  user: UserData & {
    raidBuffs?: UserRaidBuff[];
    titles?: UserTitle[];
    regenerationWithoutTimedBuffs?: number;
  };
  owned: UserItem & { item: Item };
  expectedQuantity?: number;
  readiness?: ActionReadinessWrite;
}) => {
  const now = new Date();
  if (user.status !== "AWAKE" || user.battleId)
    return errorResponse("Meals can only be eaten while awake and out of combat");
  if (
    owned.storedAtHome ||
    owned.isInAuction ||
    owned.equipped !== "NONE" ||
    (owned.craftingFinishedAt && owned.craftingFinishedAt > now)
  ) {
    return errorResponse("Carry a finished meal in your inventory before eating it");
  }
  if (expectedQuantity === undefined || expectedQuantity !== owned.quantity)
    return errorResponse(
      "Your meal stack changed. Refresh your inventory and try again",
    );
  const mealEffect = owned.item.effects[0];
  if (
    owned.item.effects.length !== 1 ||
    !mealEffect ||
    owned.item.mealDurationSeconds < 1
  ) {
    return errorResponse("This meal has an invalid effect or duration");
  }
  const id = mealBuffId(user.userId, mealEffect.type);
  const { stored, legacy } = findStoredMealBuff(
    user.raidBuffs,
    user.userId,
    mealEffect.type,
    now,
  );
  const previous = stored && stored.expiresAt > now ? stored : undefined;
  const extendsMeal = previous?.itemId === owned.itemId;
  const effects = nextMealEffects(
    owned.item.effects,
    stored,
    MasteryQueueKinds.map((kind) => ({
      startedAt: getMasteryTrainingState(user, kind).startedAt,
      endsAt: masteryTrainingEndsAt(user, kind),
    })),
    now,
    extendsMeal,
    hasEnergyQueue(user) ? user.regenAt : undefined,
  );
  const expiresAt = new Date(
    (extendsMeal ? previous.expiresAt.getTime() : now.getTime()) +
      owned.item.mealDurationSeconds * 1000,
  );
  // A rejected same-account race may leave this expired, effect-free row. That
  // reversible residue costs no item or active effect; an existing buff is untouched.
  await retryOnDeadlock(() => insertUserRaidBuffForConsumeMeal(client, id, user, now));
  // Drizzle cannot express this joined UPDATE. Every guard is checked in the same
  // statement as the item debit, meal activation and any legacy-slot deactivation,
  // so a lost race or write failure leaves every row unchanged.
  const consumed = await retryOnDeadlock(() =>
    executeConsumedForConsumeMeal(
      client,
      user,
      now,
      expectedQuantity,
      { ...owned, item: { ...owned.item, effects } },
      expiresAt,
      extendsMeal ? previous.createdAt : now,
      id,
      readiness,
      legacy?.id,
    ),
  );
  if (consumed.rowsAffected === 0)
    return errorResponse("Your state or meal stack changed. Please try again");
  const message = `Ate ${owned.item.name}. ${extendsMeal ? "Extended" : "Applied"} its meal effect.`;
  await Promise.all([
    owned.item.trackHistory
      ? recordItemHistory(client, stackHistory(owned, "CONSUME", 1, message))
      : undefined,
    expectedQuantity === 1
      ? retryOnDeadlock(() => deleteEmptyUserItem(client, owned.id, user.userId)).catch(
          (error) => {
            // Inventory reads hide zero stacks and reclaim stale tombstones.
            // Report success so the player does not retry the committed meal.
            Sentry.captureException(error, {
              level: "warning",
              tags: { source: "consumeMeal" },
            });
          },
        )
      : undefined,
    legacy
      ? retryOnDeadlock(() =>
          deleteLegacyMealBuff(client, legacy.id, user.userId),
        ).catch((error) => {
          // The legacy row was already deactivated atomically in the consume write;
          // report success so the player does not retry the committed meal.
          Sentry.captureException(error, {
            level: "warning",
            tags: { source: "consumeMeal" },
          });
        })
      : undefined,
  ]);
  const replacedIds = new Set([id, ...(legacy ? [legacy.id] : [])]);
  const raidBuffs = [
    ...(user.raidBuffs ?? []).filter((buff) => !replacedIds.has(buff.id)),
    {
      id,
      userId: user.userId,
      itemId: owned.itemId,
      questId: null,
      effects,
      expiresAt,
      createdAt: extendsMeal ? previous.createdAt : now,
    },
  ];
  return {
    success: true,
    message,
    inventoryChanges: getInventoryQuantityChanges(
      [owned],
      [{ id: owned.id, quantity: expectedQuantity - 1 }],
      now,
    ),
    bloodlineRollsChanged: false,
    raidBuffsChanged: true,
    userPatch: {
      updatedAt: getNextUserSnapshotAt(user.updatedAt, now),
      raidBuffs,
      regeneration: getTimedRegeneration(
        user.regenerationWithoutTimedBuffs ?? user.regeneration,
        regenerationBuffs({ ...user, raidBuffs }),
        now,
      ),
    },
  };
};
