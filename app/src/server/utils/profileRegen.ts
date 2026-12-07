import { and, eq, isNull } from "drizzle-orm";
import { type UserData, userData } from "@/drizzle/schema";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";

/**
 * Columns allowed when `fetchUpdatedUser` persists passive regeneration to the database.
 *
 * Economy scalars (money, bank, gathering XP, reputation, etc.) and village state are omitted so
 * a stale in-memory snapshot cannot overwrite concurrent rewards or membership changes.
 * Village transitions persist their own guarded updates before changing the in-memory user.
 *
 * The caller writes this through `claimUserSnapshot`, whose `updatedAt` CAS rejects a stale
 * snapshot, and removes `updatedAt` from the result so the claim timestamp is written instead.
 *
 * `userIp` is passed only for the requesting player's own session, so it also records
 * `lastActiveAt`, the activity signal recruitment analytics use for drop-off.
 */
export const buildDerivedUserRegenUpdate = (props: {
  user: Pick<
    UserData,
    | "curHealth"
    | "curStamina"
    | "curChakra"
    | "curEnergy"
    | "maxEnergy"
    | "updatedAt"
    | "regenAt"
    | "questData"
    | "primaryElement"
    | "secondaryElement"
    | "status"
    | "travelFinishAt"
  >;
  userIp?: string;
}) => {
  const { user, userIp } = props;
  const derivedUserUpdate: Record<string, unknown> = {
    curHealth: user.curHealth,
    curStamina: user.curStamina,
    curChakra: user.curChakra,
    curEnergy: user.curEnergy,
    maxEnergy: user.maxEnergy,
    updatedAt: user.updatedAt,
    regenAt: user.regenAt,
    questData: user.questData,
    primaryElement: user.primaryElement,
    secondaryElement: user.secondaryElement,
    status: user.status,
    travelFinishAt: user.travelFinishAt,
    ...(userIp ? { lastIp: userIp, lastActiveAt: user.updatedAt } : {}),
  };

  return derivedUserUpdate;
};

/**
 * Passive regeneration settled in memory for a caller that commits it in its own account claim
 * (`fetchUpdatedUser` with `deferPassiveSettlement`) instead of a separate write before it.
 *
 * The values are absolute, so the caller writes its own pool changes as absolute values computed
 * from the settled user. The guard pins every pool the settlement overwrites, and `regenAt`, to
 * the stored value it was derived from, together with the status and membership guards of the
 * standalone settlement, so a concurrent change that leaves `updatedAt` alone still rejects the
 * claim. A rejected or abandoned claim drops the settlement; the next read derives it again.
 */
export const buildDeferredRegenSettlement = ({
  user,
  stored,
  userIp,
  now,
}: {
  user: Pick<
    UserData,
    | "curHealth"
    | "curStamina"
    | "curChakra"
    | "curEnergy"
    | "maxEnergy"
    | "regenAt"
    | "status"
    | "villageId"
    | "isOutlaw"
  >;
  /** The stored pools the settlement was derived from. */
  stored: Pick<
    UserData,
    "curHealth" | "curStamina" | "curChakra" | "curEnergy" | "regenAt"
  >;
  userIp?: string;
  now: Date;
}): ActionReadinessWrite => ({
  set: {
    curHealth: user.curHealth,
    curStamina: user.curStamina,
    curChakra: user.curChakra,
    curEnergy: user.curEnergy,
    maxEnergy: user.maxEnergy,
    regenAt: user.regenAt,
    ...(userIp ? { lastIp: userIp, lastActiveAt: now } : {}),
  },
  where: and(
    eq(userData.status, user.status),
    user.villageId === null
      ? isNull(userData.villageId)
      : eq(userData.villageId, user.villageId),
    eq(userData.isOutlaw, user.isOutlaw),
    eq(userData.curHealth, stored.curHealth),
    eq(userData.curStamina, stored.curStamina),
    eq(userData.curChakra, stored.curChakra),
    eq(userData.curEnergy, stored.curEnergy),
    eq(userData.regenAt, stored.regenAt),
  ),
});
