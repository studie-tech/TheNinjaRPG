import {
  SHRINE_AI_UNLOCK_COST,
  SHRINE_BOOST_COST,
  SHRINE_UPGRADE_COST,
  SHRINE_WEEKLY_MAINTENANCE_COST,
} from "@/drizzle/constants";
import type { fetchUpdatedUser, UserWithRelations } from "@/routers/profile";
import type { BoostTemplateEntry } from "@/validators/shrine";

/** Debit the matching village's shrine upgrade tokens. */
export const getUpgradeShrineUserUpdate = ({
  userVillageId,
}: {
  userVillageId: string;
}) => ({
  userDelta: { village: { id: userVillageId, tokens: -SHRINE_UPGRADE_COST } },
});

/**
 * Project the saved shrine boost expiry and its village token debit. Withhold the debit when
 * the profile requires a refresh.
 */
export const getActivateBoostUserUpdate = ({
  userVillageId,
  inputBoostType,
  boostExpiry,
  requiresUserRefresh,
}: {
  userVillageId: string;
  inputBoostType: "Training" | "PVP" | "Mission" | "Errands" | "Crafting";
  boostExpiry: Date;
  requiresUserRefresh: boolean;
}) => ({
  userPatch: {
    village: {
      id: userVillageId,
      shrineSettings: {
        activeBoosts: { [inputBoostType]: boostExpiry.toISOString() },
      },
    },
  },
  userDelta: requiresUserRefresh
    ? undefined
    : { village: { id: userVillageId, tokens: -SHRINE_BOOST_COST } },
});

/**
 * Replace the saved shrine defender unlocks and debit village tokens unless the profile
 * requires a refresh.
 */
export const getUnlockAiDefenderUserUpdate = ({
  userVillageId,
  updatedUnlocks,
  requiresUserRefresh,
}: {
  userVillageId: string;
  updatedUnlocks: string[];
  requiresUserRefresh: boolean;
}) => ({
  userPatch: {
    village: {
      id: userVillageId,
      shrineSettings: { unlockedAiIds: updatedUnlocks },
    },
  },
  userDelta: requiresUserRefresh
    ? undefined
    : { village: { id: userVillageId, tokens: -SHRINE_AI_UNLOCK_COST } },
});

/**
 * Replace active shrine defender IDs, confirming unchanged balances only for a settled
 * profile.
 */
export const getToggleVillageAiDefenderUserUpdate = ({
  userVillageId,
  newAssigns,
  requiresUserRefresh,
}: {
  userVillageId: string;
  newAssigns: string[];
  requiresUserRefresh: boolean;
}) => ({
  userPatch: {
    village: {
      id: userVillageId,
      shrineSettings: { activeAiIds: newAssigns },
    },
  },
  userDelta: requiresUserRefresh ? undefined : {},
});

/** Debit the configured shrine maintenance tokens unless the profile requires a refresh. */
export const getPayWeeklyMaintenanceUserUpdate = ({
  requiresUserRefresh,
  userVillageId,
}: {
  requiresUserRefresh: boolean;
  userVillageId: string;
}) => ({
  userDelta: requiresUserRefresh
    ? undefined
    : {
        village: { id: userVillageId, tokens: -SHRINE_WEEKLY_MAINTENANCE_COST },
      },
});

/**
 * Project the saved boost template, author and timestamp. Confirm unchanged balances only
 * when the profile is settled.
 */
export const getSetBoostTemplateUserUpdate = ({
  userVillageId,
  inputTemplate,
  userUsername,
  templateUpdatedAt,
  requiresUserRefresh,
}: {
  userVillageId: string;
  inputTemplate: BoostTemplateEntry[];
  userUsername: string;
  templateUpdatedAt: string;
  requiresUserRefresh: boolean;
}) => ({
  userPatch: {
    village: {
      id: userVillageId,
      shrineSettings: {
        boostTemplate: inputTemplate,
        boostTemplateUpdatedBy: userUsername,
        boostTemplateUpdatedAt: templateUpdatedAt,
      },
    },
  },
  userDelta: requiresUserRefresh ? undefined : {},
});

/**
 * Project queue admission and append the created battle when the caller's village
 * participates. Withhold the patch when the profile requires a refresh.
 */
export const getChallengeShrineUserUpdate = ({
  requiresUserRefresh,
  user,
  attackerSide,
  targetSectorVillageId,
  shrineBattleId,
  createdAt,
  inputSectorNumber,
}: {
  requiresUserRefresh: boolean;
  user: NonNullable<UserWithRelations>;
  attackerSide: string;
  targetSectorVillageId: string;
  shrineBattleId: string;
  createdAt: Date;
  inputSectorNumber: number;
}) => ({
  userPatch: requiresUserRefresh
    ? undefined
    : {
        status: "QUEUED" as const,
        shrineBattles: [
          ...((user as NonNullable<UserWithRelations>).shrineBattles ?? []),
          ...(attackerSide === user.villageId ||
          targetSectorVillageId === user.villageId
            ? [
                {
                  id: shrineBattleId,
                  createdAt,
                  battleType: "SHRINE_BATTLE" as const,
                  attackerEntityId: attackerSide,
                  defenderEntityId: targetSectorVillageId,
                  sector: inputSectorNumber,
                  battleId: null,
                  winnerId: null,
                  territoryWarId: null,
                },
              ]
            : []),
        ],
      },
});

/** Project shrine queue admission only when the profile is settled. */
export const getJoinShrineBattleUserUpdate = ({
  requiresUserRefresh,
}: {
  requiresUserRefresh: boolean;
}) => ({
  userPatch: requiresUserRefresh ? undefined : { status: "QUEUED" as const },
});

/** Project a confirmed wake and remove a village alert only when its lobby was deleted. */
export const getShrineQueueWakeUserUpdate = ({
  requiresUserRefresh,
  wakeRowsAffected,
  user,
  lobbyDeletion,
}: {
  requiresUserRefresh: boolean;
  wakeRowsAffected: number;
  user: NonNullable<NonNullable<Awaited<ReturnType<typeof fetchUpdatedUser>>>["user"]>;
  lobbyDeletion?: { id: string; rowsAffected: number };
}) => ({
  userPatch:
    !requiresUserRefresh && wakeRowsAffected === 1
      ? {
          status: "AWAKE" as const,
          shrineBattles: (
            (user as NonNullable<UserWithRelations>).shrineBattles ?? []
          ).filter(
            (entry) =>
              lobbyDeletion?.rowsAffected !== 1 || entry.id !== lobbyDeletion.id,
          ),
        }
      : undefined,
});
