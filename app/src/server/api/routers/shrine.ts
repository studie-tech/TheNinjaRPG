import { nanoid } from "nanoid";
import { after } from "next/server";
import { z } from "zod";
import {
  getActivateBoostUserUpdate,
  getChallengeShrineUserUpdate,
  getJoinShrineBattleUserUpdate,
  getLeftShrineBattleUserUpdate,
  getPayWeeklyMaintenanceUserUpdate,
  getSetBoostTemplateUserUpdate,
  getShrineQueueWakeUserUpdate,
  getToggleVillageAiDefenderUserUpdate,
  getUnlockAiDefenderUserUpdate,
  getUpgradeShrineUserUpdate,
} from "@/deltas/shrine";
import {
  IMG_AVATAR_DEFAULT,
  MAP_RESERVED_SECTORS,
  MPVP_BATTLE_SIDES,
  SHRINE_AI_UNLOCK_COST,
  SHRINE_BATTLE_LOBBY_SECONDS,
  SHRINE_BATTLE_MAX_USERS_PER_SIDE,
  SHRINE_BATTLE_MIN_ATTACKERS,
  SHRINE_BOOST_COST,
  SHRINE_BOOST_DURATION_HOURS,
  SHRINE_BOOST_REQUIRED_LEVEL,
  SHRINE_BOOST_TYPES,
  SHRINE_MAX_AI_ASSIGNMENTS,
  SHRINE_MAX_LEVEL,
  SHRINE_UPGRADE_COST,
  SHRINE_WEEKLY_MAINTENANCE_COST,
  VILLAGE_PROTECTOR_AI_ID,
  VILLAGE_SYNDICATE_ID,
  WAR_SHRINE_MAINTENANCE_DAYS,
} from "@/drizzle/constants";
import type { VillageDutyShift } from "@/drizzle/schema";
import {
  areWarObjectivesRevealed,
  findObjectiveWarForSector,
  findShrineAttackWar,
  getWarObjectives,
  getWarSide,
  isObjectiveWarActive,
  isObjectiveWarOpen,
  isWarMercenary,
  isWarObjectiveLeader,
  maskWarObjectives,
  withMercenaryParticipation,
} from "@/libs/objectiveWar";
import { getServerPusher } from "@/libs/pusher";
import { createBattleClaimId } from "@/libs/raids";
import { fetchActiveUserMpvpBattles } from "@/queries/clan";
import { listUserDataForStartShrineBattle } from "@/queries/combat";
import {
  fetchActiveShrineLobbies,
  findUserById,
  queueAwakeUser,
  wakeQueuedUser,
} from "@/queries/profile";
import {
  claimBattleQueue,
  deleteQueueById,
  deleteUnclaimedBattleQueue,
  releaseBattleQueueClaim,
  setQueueBattleId,
} from "@/queries/raids";
import {
  deleteMpvpBattleQueueForGetShrineBattles,
  deleteMpvpBattleUserForLeaveShrineBattle,
  executeUpgradeShrine,
  findMpvpBattleQueueForJoinShrineBattle,
  findMpvpBattleQueueForLeaveShrineBattle,
  findMpvpBattleUserForJoinShrineBattle,
  findSectorByNumber,
  findSectorForPayWeeklyMaintenance,
  findSectorWithVillage,
  findUserDataForGetBoostTemplate,
  findUserDataForGetSectorShrine,
  findUserDataForGetShrineBattles,
  findUserDataForJoinShrineBattle,
  findUserDataForUpgradeShrine,
  findVillageForGetBoostTemplate,
  findVillageForInitiateShrineBattle,
  findVillageIdForGetSectorShrine,
  insertMpvpBattleQueueForChallengeShrine,
  insertMpvpBattleUserForJoinShrineBattle,
  listMpvpBattleQueueForGetShrineBattles,
  listSectorForGetCapturedSectors,
  listUserDataForGetShrineAis,
  selectMpvpBattleUserForGetUserQueuedShrineBattle,
  selectMpvpBattleUserForLeaveShrineBattle,
  selectOpenShrineBattle,
  selectSectorForHasLevel3Shrine,
  updateSectorForPayWeeklyMaintenance,
  updateVillageForActivateBoost,
  updateVillageForPayWeeklyMaintenance,
  updateVillageForPayWeeklyMaintenance2,
  updateVillageForSetBoostTemplate,
  updateVillageForToggleVillageAiDefender,
  updateVillageForUnlockAiDefender,
} from "@/queries/shrine";
import { findVillageBoostUserCache } from "@/queries/socialUserCache";
import { listWarForGetSectorShrine } from "@/queries/travel";
import { fetchAlliances, fetchSector, findVillageBySector } from "@/queries/village";
import { listVillageDutyRoster } from "@/queries/villageDuty";
import { initiateBattle, initiateVillageDutyBattle } from "@/routers/combat";
import { fetchUpdatedUser } from "@/routers/profile";
import { fetchActiveWars, fetchActiveWarsForShrine } from "@/routers/war";
import {
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  type ActionReadiness,
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { isMysqlDuplicateKeyError } from "@/server/utils/mysqlErrors";
import { missingUserMessage } from "@/server/utils/sentry";
import { shrineLobbyFreshAfter } from "@/server/utils/shrine";
import { ensureVillageDutyShift } from "@/server/utils/villageDuty";
// Pusher instance
import { findRelationship } from "@/utils/alliance";
import { isKage } from "@/utils/kage";
import { canSeeSecretData, getContentRole } from "@/utils/permissions";
import { secondsFromDate } from "@/utils/time";
import { boostTemplateSchema } from "@/validators/shrine";
import { sectorIdSchema } from "@/validators/travel";
import { userDeltaResponseSchema } from "@/validators/userCache";

const getBoostTemplateSchema = z.object({ villageId: z.string() });

const setBoostTemplateSchema = z.object({
  villageId: z.string(),
  template: boostTemplateSchema,
});

const pusher = getServerPusher();

export const shrineRouter = createTRPCRouter({
  /** Observe cron-activated boosts without loading unrelated profile progression. */
  getVillageBoostState: protectedProcedure.query(async ({ ctx }) => {
    return (await findVillageBoostUserCache(ctx.drizzle, ctx.userId))?.village ?? null;
  }),
  // Get all AI names
  getShrineAis: publicProcedure
    .meta({ mcp: { description: "Get all shrine AI defenders" } })
    .query(async ({ ctx }) => {
      return await listUserDataForGetShrineAis(ctx.drizzle);
    }),

  /** List standing captured shrines; destroyed remnants cannot be maintained. */
  getCapturedSectors: protectedProcedure
    .meta({ mcp: { description: "Get captured sectors for a village" } })
    .input(z.object({ villageId: z.string() }))
    .query(async ({ ctx, input }) => {
      const sectors = await listSectorForGetCapturedSectors(ctx.drizzle, input);
      return sectors;
    }),

  /** The viewer's shrine: sector ownership, whether it is a village home, and masked open wars. */
  getSectorShrine: protectedProcedure
    .meta({
      mcp: { description: "Get shrine ownership and wars for the current sector" },
    })
    .input(z.object({ sector: sectorIdSchema }))
    .query(async ({ ctx, input }) => {
      const readShrine = (sector: number) =>
        Promise.all([
          fetchSector(ctx.drizzle, sector),
          findVillageIdForGetSectorShrine(ctx.drizzle, sector),
          listWarForGetSectorShrine(ctx.drizzle, sector),
        ]);
      const [user, requested] = await Promise.all([
        findUserDataForGetSectorShrine(ctx.drizzle, ctx.userId),
        readShrine(input.sector),
      ]);
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      // The scouting guard of travel.getSectorData, which shares these war fields.
      if (!["AWAKE", "TRAVEL", "QUEUED"].includes(user.status)) {
        return {
          sectorData: null,
          isHome: false,
          warData: null,
          canDefendHiddenShrine: false,
        };
      }
      // Crossings can leave a stale query key. Never return another sector's data.
      const [sectorData, home, fetchedWarData] =
        user.sector === input.sector ? requested : await readShrine(user.sector);
      const isLeader = isWarObjectiveLeader(user, user.village, user.clan);
      // A village alert can arrive before the profile refreshes. Only check for a
      // matching lobby at the viewer's own hidden shrine, keeping the objective masked.
      const { villageId, sector } = user;
      const hasHiddenShrine =
        !isLeader &&
        !!villageId &&
        fetchedWarData.some(
          (w) =>
            w.type === "WORLD_WAR" &&
            isObjectiveWarActive(w) &&
            !areWarObjectivesRevealed(w, villageId) &&
            getWarObjectives(w).some(
              (o) =>
                o.isTemporary &&
                o.sector === sector &&
                o.villageId === villageId &&
                !o.destroyed,
            ),
        );
      const canDefendHiddenShrine =
        hasHiddenShrine &&
        (await fetchActiveShrineLobbies(ctx.drizzle, shrineLobbyFreshAfter())).some(
          (b) => b.sector === sector && b.defenderEntityId === villageId,
        );
      return {
        sectorData,
        canDefendHiddenShrine,
        isHome: !!home,
        warData: withMercenaryParticipation(fetchedWarData).map((w) =>
          maskWarObjectives(w, user.villageId, isLeader, ctx.userId),
        ),
      };
    }),

  // Upgrade a shrine level
  upgradeShrine: protectedProcedure
    .meta({ mcp: { description: "Upgrade a shrine level (Kage only)" } })
    .input(z.object({ sectorNumber: z.number() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [user, targetSector] = await Promise.all([
        findUserDataForUpgradeShrine(ctx.drizzle, ctx.userId),
        findSectorByNumber(ctx.drizzle, input.sectorNumber),
      ]);

      // Guards
      if (!user?.villageId) return errorResponse("You must be in a village");
      if (!targetSector) return errorResponse("Sector not found");
      if (targetSector.villageId !== user.villageId) {
        return errorResponse("You can only upgrade your own shrines");
      }
      if (targetSector.shrineLevel < 1) {
        return errorResponse("This shrine has been destroyed");
      }
      if (targetSector.shrineLevel >= SHRINE_MAX_LEVEL) {
        return errorResponse(`Shrine level cannot exceed ${SHRINE_MAX_LEVEL}`);
      }
      if (!user.village || user.village.kageId !== user.userId) {
        return errorResponse("Only the Kage can upgrade shrines");
      }
      if (user.village.tokens < SHRINE_UPGRADE_COST) {
        return errorResponse(
          `Need ${SHRINE_UPGRADE_COST.toLocaleString()} tokens to upgrade shrine`,
        );
      }

      // Mutate: the token debit and the level rise commit together or not at all
      const upgraded = await executeUpgradeShrine(ctx.drizzle, {
        villageId: user.villageId,
        kageId: user.userId,
        sectorNumber: input.sectorNumber,
        shrineLevel: targetSector.shrineLevel,
      });
      if (upgraded.rowsAffected === 0) {
        return errorResponse(
          "Shrine upgrade failed - tokens, leadership or the shrine changed in another request",
        );
      }

      return {
        success: true,
        message: `Successfully upgraded shrine to level ${targetSector.shrineLevel + 1}!`,
        ...getUpgradeShrineUserUpdate({ userVillageId: user.villageId }),
      };
    }),

  // Activate village-wide boost (requires a boost-level shrine)
  activateBoost: protectedProcedure
    .meta({ mcp: { description: "Activate village-wide shrine boost" } })
    .input(z.object({ boostType: z.enum(SHRINE_BOOST_TYPES), villageId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [{ user, requiresUserRefresh }, hasShrine] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        hasLevel3Shrine(ctx.drizzle, input.villageId),
      ]);

      // Guards
      if (!user?.villageId) return errorResponse("You must be in a village");
      if (user.villageId !== input.villageId) {
        return errorResponse("You can only activate boosts for your own village");
      }
      if (!user.village) return errorResponse("Village not found");
      if (!isKage(user) && !user.isElder) {
        return errorResponse("Only the Kage or Elders can activate boosts");
      }
      if (!hasShrine) {
        return errorResponse(
          `Need at least one Level ${SHRINE_BOOST_REQUIRED_LEVEL} shrine to activate boosts`,
        );
      }
      if (user.village.tokens < SHRINE_BOOST_COST) {
        return errorResponse(
          `Need ${SHRINE_BOOST_COST.toLocaleString()} tokens to activate boosts`,
        );
      }

      // Check if boost is already active
      const now = new Date();
      const currentBoosts = user.village.shrineSettings.activeBoosts || {};
      const existingBoost = currentBoosts[input.boostType];
      if (existingBoost && new Date(existingBoost) > now) {
        return errorResponse(`${input.boostType} boost is already active`);
      }

      // Update active boosts — JSON_SET targets only the specific boost key to avoid
      // race conditions with concurrent cron writes to other boost keys.
      const boostExpiry = secondsFromDate(SHRINE_BOOST_DURATION_HOURS * 60 * 60, now);

      const updateRes = await updateVillageForActivateBoost(
        ctx.drizzle,
        input,
        boostExpiry,
        { villageId: user.villageId },
        now,
      );

      if (updateRes.rowsAffected === 0) {
        return errorResponse(
          "Could not activate boost — insufficient tokens or boost already active",
        );
      }

      return {
        success: true,
        message: `${input.boostType} boost activated for ${SHRINE_BOOST_DURATION_HOURS} hours!`,
        ...getActivateBoostUserUpdate({
          userVillageId: user.villageId,
          inputBoostType: input.boostType,
          boostExpiry,
          requiresUserRefresh,
        }),
      };
    }),

  // Unlock AI defender type for village (Kage only)
  unlockAiDefender: protectedProcedure
    .meta({ mcp: { description: "Unlock an AI defender for village" } })
    .input(z.object({ aiId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [{ user, requiresUserRefresh }, ai] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        findUserById(ctx.drizzle, input.aiId),
      ]);

      if (!user) return errorResponse("User not found");
      if (!user.village || !user.villageId)
        return errorResponse("You must be in a village");
      if (!isKage(user)) {
        return errorResponse("Only the Kage can unlock AI defenders");
      }
      if (user.village.tokens < SHRINE_AI_UNLOCK_COST) {
        return errorResponse(
          `Need ${SHRINE_AI_UNLOCK_COST.toLocaleString()} tokens to unlock AI defender`,
        );
      }
      if (!ai?.isAi || !ai.inShrines) return errorResponse("AI not found");

      const currentUnlocks = user.village.shrineSettings.unlockedAiIds || [];
      if (currentUnlocks.includes(input.aiId)) {
        return errorResponse("AI defender already unlocked");
      }

      const updatedUnlocks = [...currentUnlocks, input.aiId];

      const updateRes = await updateVillageForUnlockAiDefender(
        ctx.drizzle,
        currentUnlocks,
        updatedUnlocks,
        { villageId: user.villageId, userId: user.userId },
      );

      if (updateRes.rowsAffected === 0) {
        return errorResponse(
          "Could not unlock AI defender: the village changed, please try again",
        );
      }

      return {
        success: true,
        message: `AI defender unlocked! Cost: ${SHRINE_AI_UNLOCK_COST.toLocaleString()} tokens`,
        ...getUnlockAiDefenderUserUpdate({
          userVillageId: user.villageId,
          updatedUnlocks,
          requiresUserRefresh,
        }),
      };
    }),

  // Toggle village-wide AI defender
  toggleVillageAiDefender: protectedProcedure
    .meta({ mcp: { description: "Toggle AI defender active status" } })
    .input(z.object({ aiId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Queries
      const [{ user, requiresUserRefresh }, ai, shrineAis] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        findUserById(ctx.drizzle, input.aiId),
        listUserDataForStartShrineBattle(ctx.drizzle),
      ]);

      if (!user) return errorResponse("User not found");
      if (!user.village || !user.villageId)
        return errorResponse("You must be in a village");
      if (!isKage(user)) {
        return errorResponse("Only the Kage can manage AI defenders");
      }

      const currentUnlocks = user.village.shrineSettings.unlockedAiIds || [];
      const currentAssigns = user.village.shrineSettings.activeAiIds || [];

      if (!currentUnlocks.includes(input.aiId)) {
        return errorResponse("AI defender not unlocked");
      }

      // Retired ids hold no slot and leave the list on any toggle.
      const shrineAiIds = shrineAis.map((shrineAi) => shrineAi.userId);
      const liveAssigns = currentAssigns.filter((id) => shrineAiIds.includes(id));

      let newAssigns: string[];
      let message: string;

      if (currentAssigns.includes(input.aiId)) {
        newAssigns = liveAssigns.filter((id) => id !== input.aiId);
        message = `${ai ? `AI defender ${ai.username}` : "Retired AI defender"} removed from active defenders`;
      } else {
        // Stays out of the removal branch so a Kage can clear a retired defender.
        if (!ai?.isAi || !ai.inShrines) return errorResponse("AI not found");
        if (liveAssigns.length >= SHRINE_MAX_AI_ASSIGNMENTS) {
          return errorResponse(
            `Can only assign up to ${SHRINE_MAX_AI_ASSIGNMENTS} AI defenders`,
          );
        }
        newAssigns = [...liveAssigns, input.aiId];
        message = `AI defender ${ai.username} added to active defenders`;
      }

      const updateRes = await updateVillageForToggleVillageAiDefender(
        ctx.drizzle,
        currentAssigns,
        newAssigns,
        { villageId: user.villageId, userId: user.userId },
      );

      if (updateRes.rowsAffected === 0) {
        return errorResponse(
          "Could not update AI defenders: the village changed, please try again",
        );
      }

      return {
        success: true,
        message,
        ...getToggleVillageAiDefenderUserUpdate({
          userVillageId: user.villageId,
          newAssigns,
          requiresUserRefresh,
        }),
      };
    }),

  // Weekly maintenance payment per sector
  payWeeklyMaintenance: protectedProcedure
    .meta({ mcp: { description: "Pay weekly shrine maintenance" } })
    .input(z.object({ sectorId: z.number() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [{ user, requiresUserRefresh }, targetSector] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        findSectorForPayWeeklyMaintenance(ctx.drizzle, input),
      ]);

      if (!user) return errorResponse("User not found");
      if (!user.village || !user.villageId)
        return errorResponse("You must be in a village");
      if (!targetSector) return errorResponse("Sector not found");
      if (targetSector.villageId !== user.villageId) {
        return errorResponse(
          "You can only pay maintenance for your own village's sectors",
        );
      }
      if (!isKage(user)) {
        return errorResponse("Only the Kage can pay shrine maintenance");
      }
      if (targetSector.shrineLevel <= 0) {
        return errorResponse("This shrine has been destroyed");
      }
      if (user.village.tokens < SHRINE_WEEKLY_MAINTENANCE_COST) {
        return errorResponse(
          `Need ${SHRINE_WEEKLY_MAINTENANCE_COST.toLocaleString()} tokens for maintenance`,
        );
      }

      const currentNextMaintainanceDueDate =
        targetSector.nextMaintainanceDueDate || new Date();

      const nextNextMaintainanceDueDate = secondsFromDate(
        WAR_SHRINE_MAINTENANCE_DAYS * 24 * 60 * 60,
        currentNextMaintainanceDueDate,
      );

      const tokenRes = await updateVillageForPayWeeklyMaintenance(ctx.drizzle, {
        villageId: user.villageId,
      });

      if (tokenRes.rowsAffected === 0) {
        return errorResponse("Not enough village tokens for maintenance");
      }

      // Match the saved deadline, live shrine and ownership; a concurrent capture,
      // destruction or payment must fail this update and refund the token debit.
      const maintenanceUpdateRes = await updateSectorForPayWeeklyMaintenance(
        ctx.drizzle,
        nextNextMaintainanceDueDate,
        input,
        { villageId: user.villageId },
        targetSector,
      );

      if (maintenanceUpdateRes.rowsAffected === 0) {
        // Refund tokens since the guarded update failed
        await updateVillageForPayWeeklyMaintenance2(ctx.drizzle, {
          villageId: user.villageId,
        });
        return errorResponse(
          "Maintenance update failed - sector may have been modified by another request",
        );
      }

      return {
        success: true,
        message: `Weekly maintenance paid for sector ${targetSector.sector}: ${SHRINE_WEEKLY_MAINTENANCE_COST.toLocaleString()} tokens`,
        ...getPayWeeklyMaintenanceUserUpdate({
          requiresUserRefresh,
          userVillageId: user.villageId,
        }),
      };
    }),

  // Get the boost template for a village
  getBoostTemplate: protectedProcedure
    .meta({ mcp: { description: "Get boost template for a village" } })
    .input(getBoostTemplateSchema)
    .query(async ({ ctx, input }) => {
      const [user, targetVillage] = await Promise.all([
        findUserDataForGetBoostTemplate(ctx.drizzle, ctx),
        findVillageForGetBoostTemplate(ctx.drizzle, input),
      ]);
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));

      if (!targetVillage) {
        throw serverError("NOT_FOUND", "Village not found");
      }

      if (
        user.villageId !== input.villageId &&
        !canSeeSecretData(getContentRole(user))
      ) {
        throw serverError(
          "FORBIDDEN",
          "You can only view boost templates for your own village",
        );
      }

      const { shrineSettings } = targetVillage;
      return {
        boostTemplate: shrineSettings.boostTemplate ?? [],
        boostTemplateUpdatedBy: shrineSettings.boostTemplateUpdatedBy ?? null,
        boostTemplateUpdatedAt: shrineSettings.boostTemplateUpdatedAt ?? null,
      };
    }),

  // Set the boost template for a village (Kage or Elder only)
  setBoostTemplate: protectedProcedure
    .meta({
      mcp: {
        description: "Set boost template for a village (Kage/Elder only)",
      },
    })
    .input(setBoostTemplateSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [{ user, requiresUserRefresh }, hasShrine] = await Promise.all([
        fetchUpdatedUser({ client: ctx.drizzle, userId: ctx.userId }),
        hasLevel3Shrine(ctx.drizzle, input.villageId),
      ]);

      // Guards
      if (!user?.villageId) return errorResponse("You must be in a village");
      if (user.villageId !== input.villageId) {
        return errorResponse("You can only set boost templates for your own village");
      }
      if (!user.village) return errorResponse("Village not found");
      if (!isKage(user) && !user.isElder) {
        return errorResponse("Only the Kage or Elders can set boost templates");
      }
      if (!hasShrine) {
        return errorResponse(
          `Need at least one Level ${SHRINE_BOOST_REQUIRED_LEVEL} shrine to set a boost template`,
        );
      }

      const templateUpdatedAt = new Date().toISOString();
      await updateVillageForSetBoostTemplate(
        ctx.drizzle,
        input,
        user,
        templateUpdatedAt,
      );

      return {
        success: true,
        message: "Boost template saved",
        ...getSetBoostTemplateUserUpdate({
          userVillageId: user.villageId,
          inputTemplate: input.template,
          userUsername: user.username,
          templateUpdatedAt,
          requiresUserRefresh,
        }),
      };
    }),

  // ============================================
  // MPVP Shrine Battle Endpoints
  // ============================================

  // Get active shrine battles for a sector
  getShrineBattles: protectedProcedure
    .meta({
      mcp: { description: "Get active shrine battles for sector" },
    })
    .input(z.object({ sectorNumber: z.number() }))
    .query(async ({ ctx, input }) => {
      // Exclude lobbies past their natural lifetime so abandoned shrine
      // battles stop showing up in the lobby UI before the cron deletes them.
      const shrineLobbyStaleBefore = shrineLobbyFreshAfter();
      // Fetch all battles with FIFO ordering (oldest first)
      const [battles, viewer] = await Promise.all([
        listMpvpBattleQueueForGetShrineBattles(
          ctx.drizzle,
          input,
          shrineLobbyStaleBefore,
        ),
        findUserDataForGetShrineBattles(ctx.drizzle, ctx),
      ]);
      if (!viewer) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      if (viewer.sector !== input.sectorNumber) return [];

      // Filter to non-empty battles and identify empty ones for cleanup
      const nonEmptyBattles = battles.filter((battle) => battle.queue.length > 0);
      const emptyBattleIds = battles
        .filter((battle) => battle.queue.length === 0)
        .map((battle) => battle.id);

      // Non-blocking cleanup of empty queues (fire and forget)
      if (emptyBattleIds.length > 0) {
        void deleteMpvpBattleQueueForGetShrineBattles(ctx.drizzle, emptyBattleIds);
      }
      // The lobby is polled and usually empty; wars only label sides of listed battles.
      if (nonEmptyBattles.length === 0) return [];
      const wars = await listWarForGetSectorShrine(ctx.drizzle, input.sectorNumber);
      const activeWar = findObjectiveWarForSector(
        withMercenaryParticipation(wars.filter((w) => isObjectiveWarOpen(w))),
        input.sectorNumber,
      );
      const side = activeWar
        ? getWarSide(activeWar, viewer.villageId, ctx.userId)
        : viewer.villageId;
      const isDestroyed =
        activeWar && isDestroyedObjective(activeWar, input.sectorNumber);

      return nonEmptyBattles.map((entry) => {
        return {
          ...entry,
          viewerSide:
            !side || isDestroyed
              ? null
              : side === entry.defenderEntityId
                ? ("DEFENDER" as const)
                : ("ATTACKER" as const),
          queue: entry.queue.map((member) => ({
            ...member,
            user:
              activeWar?.warMercenaries?.some((m) => m.userId === member.userId) &&
              member.userId !== ctx.userId
                ? { ...member.user, username: "Mercenary", avatar: IMG_AVATAR_DEFAULT }
                : member.user,
          })),
        };
      });
    }),

  // Get user's currently queued shrine battle (to check which sector they're queued for)
  // Filter to active battles (battleId IS NULL) and order explicitly
  getUserQueuedShrineBattle: protectedProcedure
    .meta({ mcp: { description: "Get user's queued shrine battle" } })
    .query(async ({ ctx }) => {
      const shrineLobbyStaleBefore = shrineLobbyFreshAfter();
      const [activeEntry] = await selectMpvpBattleUserForGetUserQueuedShrineBattle(
        ctx.drizzle,
        ctx,
        shrineLobbyStaleBefore,
      );

      return activeEntry ?? null;
    }),

  // Challenge a shrine (create a new shrine battle queue)
  challengeShrine: protectedProcedure
    .meta({ mcp: { description: "Challenge a shrine to battle" } })
    .input(z.object({ sectorNumber: z.number() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch user and sector data
      let [
        { user, requiresUserRefresh, settings },
        targetSector,
        activeWars,
        relationships,
        isHome,
        existingUserBattles,
      ] = await Promise.all([
        // The response extends the village's loaded shrine lobbies.
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
          includeNotifications: true,
        }),
        findSectorWithVillage(ctx.drizzle, input.sectorNumber),
        fetchActiveWarsForShrine(ctx.drizzle, input.sectorNumber),
        fetchAlliances(ctx.drizzle),
        findVillageBySector(ctx.drizzle, input.sectorNumber),
        // Check if user is already in any active battle queue
        fetchActiveUserMpvpBattles(ctx.drizzle, ctx.userId),
      ]);

      // Get the war the user is involved with
      const userWar = findShrineAttackWar(
        activeWars,
        user?.villageId ?? null,
        user?.userId,
        input.sectorNumber,
      );

      // Check if this is a Village War or Raid (allows attacking home sectors)
      const isVillageWarOrRaid =
        userWar?.type === "VILLAGE_WAR" || userWar?.type === "WAR_RAID";

      const worldWarObjective =
        userWar?.type === "WORLD_WAR"
          ? getWarObjectives(userWar).find(
              (o) => o.sector === input.sectorNumber && !o.destroyed,
            )
          : undefined;
      const defenderVillageId =
        targetSector?.villageId ??
        (worldWarObjective?.isTemporary ? worldWarObjective.villageId : undefined);

      // Relationship check
      const relationship = findRelationship(
        relationships,
        user?.villageId || "",
        defenderVillageId || "",
      );

      // Guards
      if (!user) return errorResponse("User not found");
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (user.sector !== input.sectorNumber)
        return errorResponse("Not in the correct sector");
      const attackerSide = userWar
        ? getWarSide(userWar, user.villageId, user.userId)
        : user.villageId;
      if (!attackerSide)
        return errorResponse(
          "You must be in a village or serving as a mercenary for this shrine",
        );
      if (MAP_RESERVED_SECTORS.includes(input.sectorNumber) && !userWar?.rules) {
        return errorResponse("This sector is reserved and cannot be attacked");
      }
      // Home sectors can only be attacked during Village Wars or Raids
      if (isHome && !isVillageWarOrRaid) {
        return errorResponse("Cannot attack shrines in village home sectors");
      }
      if (!targetSector && !worldWarObjective?.isTemporary)
        return errorResponse("Sector not found");
      if (!defenderVillageId)
        return errorResponse("This sector has no shrine to attack");
      if (defenderVillageId === user.villageId)
        return errorResponse("Cannot attack your own village's shrine");

      // Sector war or village war check
      const isSyndicate = defenderVillageId === VILLAGE_SYNDICATE_ID;
      if (!userWar && relationship?.status !== "ENEMY" && !isSyndicate) {
        return errorResponse(
          "You can only attack shrines in sectors where your village has declared a sector war or if you are at war with that village",
        );
      }

      // Check if user is already in any battle queue
      if (existingUserBattles.length > 0) {
        return errorResponse("Already in a battle queue");
      }

      const objectiveWar = findObjectiveWarForSector(activeWars, input.sectorNumber);
      if (objectiveWar) {
        const side = getWarSide(objectiveWar, user.villageId, user.userId);
        if (
          !side ||
          !isObjectiveWarActive(objectiveWar) ||
          !areWarObjectivesRevealed(objectiveWar, side)
        )
          return errorResponse(
            "This objective shrine is hidden until active combat and completed espionage",
          );
        if (isDestroyedObjective(objectiveWar, input.sectorNumber))
          return errorResponse("This shrine has been destroyed");
      }

      // Create new shrine battle queue with rollback on failure
      const shrineBattleId = nanoid();
      const createdAt = new Date();
      const result = await queueAwakeUser(ctx.drizzle, user, readiness);
      if (result.rowsAffected === 0)
        return errorResponse("Your activity or sector changed. Please try again.");

      try {
        // Insert queue first, then user - sequence allows compensating delete on failure
        const lobby = await insertMpvpBattleQueueForChallengeShrine(
          ctx.drizzle,
          shrineBattleId,
          attackerSide,
          { villageId: defenderVillageId },
          input,
          createdAt,
          objectiveWar?.type === "WORLD_WAR" ? objectiveWar.id : undefined,
        );
        if (!lobby.rowsAffected) return rejectClosedShrineLobby(ctx.drizzle, readiness);

        try {
          const seat = await insertMpvpBattleUserForJoinShrineBattle(
            ctx.drizzle,
            user,
            { shrineBattleId, side: "ATTACKER" },
            0,
          );
          if (!seat.rowsAffected)
            return rejectClosedShrineLobby(ctx.drizzle, readiness);
        } catch (userInsertError) {
          // Compensating delete: remove the queue we just created
          await deleteQueueById(ctx.drizzle, shrineBattleId);
          throw userInsertError;
        }
      } catch (error) {
        // Rollback user status on any insert failure
        await wakeQueuedUser(ctx.drizzle, user.userId);
        throw error;
      }

      // Notify the defending village via village channel
      void pusher.trigger(`village-${defenderVillageId}`, "event", {
        type: "villageAlert",
        alertType: "SHRINE_UNDER_ATTACK",
        sector: input.sectorNumber,
        message: `Sector ${input.sectorNumber} is under attack! Your village's shrine is being challenged.`,
        route: "/travel",
        routeText: "Go to Map",
      });

      return actionReadinessResponse(
        {
          success: true,
          ...getChallengeShrineUserUpdate({
            requiresUserRefresh,
            user,
            attackerSide,
            targetSectorVillageId: defenderVillageId,
            shrineBattleId,
            createdAt,
            inputSectorNumber: input.sectorNumber,
          }),
          message: `Shrine attack party created! Waiting for more attackers (min ${SHRINE_BATTLE_MIN_ATTACKERS})`,
        },
        readiness,
        ctx.drizzle,
        { status: "QUEUED" },
      );
    }),

  // Join a shrine battle queue
  joinShrineBattle: protectedProcedure
    .meta({ mcp: { description: "Join a shrine battle queue" } })
    .input(
      z.object({
        shrineBattleId: z.string(),
        side: z.enum(MPVP_BATTLE_SIDES),
      }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const shrineLobbyStaleBefore = shrineLobbyFreshAfter();

      // Fetch user and battle data
      let [
        { user, requiresUserRefresh, settings },
        shrineBattle,
        existingUserBattles,
        activeWars,
      ] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        findMpvpBattleQueueForJoinShrineBattle(
          ctx.drizzle,
          input,
          shrineLobbyStaleBefore,
        ),
        // Check if user is already in any active battle queue
        fetchActiveUserMpvpBattles(ctx.drizzle, ctx.userId),
        fetchActiveWars(ctx.drizzle),
      ]);

      // Guards
      if (!user) return errorResponse("User not found");
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (!user.villageId && !isWarMercenary(activeWars, ctx.userId))
        return errorResponse("You must be in a village or serving as a mercenary");
      if (!shrineBattle) return errorResponse("Shrine battle not found");
      if (shrineBattle.battleId) return errorResponse("Shrine battle already started");
      if (user.sector !== shrineBattle.sector)
        return errorResponse("Not in the correct sector");

      // Check if user is already in any battle queue
      if (existingUserBattles.length > 0) {
        return errorResponse("Already in a battle queue");
      }

      const objectiveWar = findObjectiveWarForSector(activeWars, shrineBattle.sector);
      const side = objectiveWar
        ? getWarSide(objectiveWar, user.villageId, user.userId)
        : null;
      if (objectiveWar) {
        if (
          !side ||
          !isObjectiveWarActive(objectiveWar) ||
          (input.side === "DEFENDER"
            ? side !== shrineBattle.defenderEntityId
            : side === shrineBattle.defenderEntityId ||
              !areWarObjectivesRevealed(objectiveWar, side))
        )
          return errorResponse("You cannot join this shrine party on that war side.");
        if (isDestroyedObjective(objectiveWar, shrineBattle.sector))
          return errorResponse("This shrine has been destroyed");
      } else if (
        !user.villageId ||
        (input.side === "ATTACKER"
          ? user.villageId === shrineBattle.defenderEntityId
          : user.villageId !== shrineBattle.defenderEntityId)
      ) {
        return errorResponse("You cannot join this shrine party on that side.");
      }

      // Find available slots for this side
      const existingSlots = shrineBattle.queue
        .filter((q) => q.side === input.side)
        .map((q) => q.slot)
        .filter((s): s is number => s !== null);

      // Find first available slot (0-based)
      let availableSlot: number | null = null;
      for (let i = 0; i < SHRINE_BATTLE_MAX_USERS_PER_SIDE; i++) {
        if (!existingSlots.includes(i)) {
          availableSlot = i;
          break;
        }
      }

      if (availableSlot === null) {
        return errorResponse(
          `Maximum ${SHRINE_BATTLE_MAX_USERS_PER_SIDE} ${input.side.toLowerCase()}s allowed`,
        );
      }

      // Update user status
      const result = await queueAwakeUser(ctx.drizzle, user, readiness);
      if (result.rowsAffected === 0)
        return errorResponse("Your activity or sector changed. Please try again.");

      // Try to insert with slot - unique constraint prevents race conditions
      try {
        const seat = await insertMpvpBattleUserForJoinShrineBattle(
          ctx.drizzle,
          user,
          input,
          availableSlot,
        );
        if (!seat.rowsAffected) return rejectClosedShrineLobby(ctx.drizzle, readiness);
      } catch (error) {
        // On any insert failure, verify user status and revert if needed
        const isDuplicateError = isMysqlDuplicateKeyError(error);

        // Verify user is still QUEUED and not in any queue before reverting
        const [currentUser, existingEntry] = await Promise.all([
          findUserDataForJoinShrineBattle(ctx.drizzle, user),
          findMpvpBattleUserForJoinShrineBattle(ctx.drizzle, user, input),
        ]);
        let committedStatus: "AWAKE" | "QUEUED" | undefined =
          currentUser?.status === "QUEUED" && existingEntry ? "QUEUED" : undefined;

        // Only revert if user is still QUEUED and not in this battle
        if (currentUser?.status === "QUEUED" && !existingEntry) {
          const reverted = await wakeQueuedUser(ctx.drizzle, user.userId);
          if (reverted.rowsAffected > 0) committedStatus = "AWAKE";
        }

        if (isDuplicateError) {
          // A concurrent activity change can defeat compensation; status alone cannot project it safely.
          const response = actionReadinessResponse(
            errorResponse("Slot was taken by another player. Please try again."),
            readiness,
            ctx.drizzle,
            committedStatus ? { status: committedStatus } : undefined,
          );
          return committedStatus ? response : { ...response, userRecovery: undefined };
        }
        // For other errors, rethrow after status revert
        throw error;
      }

      return actionReadinessResponse(
        {
          success: true,
          ...getJoinShrineBattleUserUpdate({ requiresUserRefresh }),
          message: `Joined shrine battle as ${input.side.toLowerCase()}`,
        },
        readiness,
        ctx.drizzle,
        { status: "QUEUED" },
      );
    }),

  // Leave a shrine battle queue (DB-guarded writes to prevent races)
  leaveShrineBattle: protectedProcedure
    .meta({ mcp: { description: "Leave a shrine battle queue" } })
    .input(z.object({ shrineBattleId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // The response returns the village's loaded shrine lobbies.
      const { user, requiresUserRefresh } = await fetchUpdatedUser({
        client: ctx.drizzle,
        userId: ctx.userId,
        includeNotifications: true,
      });

      // Guards
      if (!user) return errorResponse("User not found");
      if (user.status !== "QUEUED") return errorResponse("Not queued");

      const shrineLobbyStaleBefore = shrineLobbyFreshAfter();

      // Use a subquery to only delete if the parent battle hasn't started and isn't stale
      // This ensures atomic check + delete for the mpvpBattleUser row
      const activeQueueSubquery = selectOpenShrineBattle(
        ctx.drizzle,
        input,
        shrineLobbyStaleBefore,
      );

      const deleteResult = await deleteMpvpBattleUserForLeaveShrineBattle(
        ctx.drizzle,
        user,
        activeQueueSubquery,
      );

      // If no rows deleted, either user wasn't in queue, battle started, or lobby expired
      if (deleteResult.rowsAffected === 0) {
        const battle = await findMpvpBattleQueueForLeaveShrineBattle(
          ctx.drizzle,
          input,
        );
        if (battle?.battleId) {
          return errorResponse("Shrine battle already started - cannot leave");
        }
        if (battle && battle.createdAt <= shrineLobbyStaleBefore) {
          // Lobby is confirmed stale — reset status immediately so the user
          // isn't blocked until the cron tick clears it.
          const wake = await wakeQueuedUser(ctx.drizzle, user.userId);
          return {
            ...errorResponse("Shrine battle expired"),
            ...getShrineQueueWakeUserUpdate({
              requiresUserRefresh,
              wakeRowsAffected: wake.rowsAffected,
              user,
            }),
          };
        }
        return errorResponse("Not in this shrine battle queue");
      }

      // Only update user status if we successfully deleted the queue entry
      const wake = await wakeQueuedUser(ctx.drizzle, user.userId);

      // If no one left in queue, delete the battle queue
      const counts = await selectMpvpBattleUserForLeaveShrineBattle(ctx.drizzle, input);
      const remaining = counts[0]?.remaining ?? 0;

      const removed =
        remaining === 0
          ? await deleteUnclaimedBattleQueue(ctx.drizzle, input.shrineBattleId)
          : undefined;

      return {
        success: true,
        message: "Left shrine battle queue",
        ...getLeftShrineBattleUserUpdate({
          requiresUserRefresh,
          wakeRowsAffected: wake.rowsAffected,
          remaining,
          removedRowsAffected: removed?.rowsAffected,
          user,
          inputShrineBattleId: input.shrineBattleId,
        }),
      };
    }),

  // Initiate shrine battle (start the battle after lobby time)
  initiateShrineBattle: protectedProcedure
    .meta({ mcp: { description: "Start a shrine battle" } })
    .input(z.object({ shrineBattleId: z.string() }))
    .output(userDeltaResponseSchema.extend({ battleId: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const shrineLobbyStaleBefore = shrineLobbyFreshAfter();

      // Fetch user and battle data
      const [{ user }, shrineBattle, activeWars, relationships] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        findMpvpBattleQueueForJoinShrineBattle(
          ctx.drizzle,
          input,
          shrineLobbyStaleBefore,
        ),
        fetchActiveWars(ctx.drizzle),
        fetchAlliances(ctx.drizzle),
      ]);

      // Guards
      if (!user) return errorResponse("User not found");
      if (!shrineBattle) return errorResponse("Shrine battle not found");
      if (shrineBattle.battleId) return errorResponse("Battle already initiated");

      // Check if user is in the queue as an attacker (only attackers can initiate)
      const userQueueEntry = shrineBattle.queue.find((q) => q.userId === user.userId);
      if (!userQueueEntry) return errorResponse("Not in this shrine battle");
      if (userQueueEntry.side !== "ATTACKER") {
        return errorResponse("Only attackers can initiate the shrine battle");
      }

      if (shrineBattle.queue.some((entry) => entry.user.sector !== shrineBattle.sector))
        return errorResponse("All players must be in the shrine sector to start.");

      // A destroyed or unrevealed objective still owns its sector. Permanent
      // diplomacy cannot authorize a queued battle against it.
      const userWar =
        findObjectiveWarForSector(activeWars, shrineBattle.sector) ??
        activeWars.find(
          (w) =>
            !w.rules &&
            w.attackerVillageId === user.villageId &&
            w.sector === shrineBattle.sector &&
            w.type === "SECTOR_WAR",
        );
      if (userWar?.rules && isDestroyedObjective(userWar, shrineBattle.sector))
        return errorResponse(
          "This shrine has been destroyed. Leave the queue and try again.",
        );
      if (
        userWar?.rules &&
        (!isObjectiveWarActive(userWar) ||
          shrineBattle.queue.some((entry) => {
            const side = getWarSide(userWar, entry.user.villageId, entry.userId);
            return (
              !side ||
              (entry.side === "DEFENDER"
                ? side !== shrineBattle.defenderEntityId
                : side === shrineBattle.defenderEntityId ||
                  !areWarObjectivesRevealed(userWar, side))
            );
          }))
      )
        return errorResponse(
          "This objective shrine is unavailable until active combat and completed espionage, or a queued participant’s war affiliation changed. Leave the queue and try again.",
        );

      // Relationship check
      const relationship = findRelationship(
        relationships,
        user?.villageId || "",
        shrineBattle.defenderEntityId || "",
      );

      // Sector war or village war check
      const isSyndicate = shrineBattle.defenderEntityId === VILLAGE_SYNDICATE_ID;
      if (!userWar && relationship?.status !== "ENEMY" && !isSyndicate) {
        return errorResponse(
          "You can only attack shrines in sectors where your village has declared a sector war or if you are at war with that village",
        );
      }

      // Check lobby time has passed
      if (
        new Date() <
        secondsFromDate(SHRINE_BATTLE_LOBBY_SECONDS, shrineBattle.createdAt)
      ) {
        return errorResponse("Shrine battle lobby time has not passed yet");
      }

      // Get attackers and defenders
      const attackers = shrineBattle.queue.filter((q) => q.side === "ATTACKER");
      const defenders = shrineBattle.queue.filter((q) => q.side === "DEFENDER");
      const allUserIds = shrineBattle.queue.map((q) => q.userId);

      // Check minimum attackers
      if (attackers.length < SHRINE_BATTLE_MIN_ATTACKERS) {
        return errorResponse(
          `Need at least ${SHRINE_BATTLE_MIN_ATTACKERS} attackers to start`,
        );
      }

      // Prepare attacker and defender IDs
      const attackerIds = attackers.map((a) => a.userId);
      let defenderIds: string[] = defenders.map((d) => d.userId);
      let duty: { shift: VillageDutyShift; slot: number } | undefined;

      // If no player defenders, use AI defenders from the defender village
      if (defenderIds.length === 0) {
        // Use defenderEntityId directly - it's the village ID for shrine battles
        const [defenderVillage, shrineAis, eligible] = await Promise.all([
          findVillageForInitiateShrineBattle(
            ctx.drizzle,
            shrineBattle.defenderEntityId,
          ),
          listUserDataForStartShrineBattle(ctx.drizzle),
          shrineBattle.sector != null
            ? listVillageDutyRoster(ctx.drizzle, shrineBattle.defenderEntityId)
            : [],
        ]);
        const shrineAiIds = shrineAis.map((ai) => ai.userId);
        // Only shrine AIs defend, whatever the village has stored.
        const assignedAiIds = (
          defenderVillage?.shrineSettings?.activeAiIds ?? []
        ).filter((id) => shrineAiIds.includes(id));
        // Without a usable village assignment, fall back to the global shrine AIs.
        defenderIds = (assignedAiIds.length > 0 ? assignedAiIds : shrineAiIds).slice(
          0,
          SHRINE_BATTLE_MAX_USERS_PER_SIDE,
        );
        const shift =
          defenderVillage?.type === "VILLAGE" &&
          defenderVillage.sector === shrineBattle.sector
            ? await ensureVillageDutyShift(ctx.drizzle, defenderVillage)
            : null;
        const roster =
          !shift ||
          shift.startedAt.getTime() === defenderVillage?.dutyShift?.startedAt.getTime()
            ? eligible
            : await listVillageDutyRoster(ctx.drizzle, shrineBattle.defenderEntityId);
        const slot =
          shift?.patrols.findIndex(
            (patrol) =>
              !patrol.defeated &&
              !patrol.battleId &&
              !attackerIds.includes(patrol.userId) &&
              roster.some((entry) => entry.userId === patrol.userId),
          ) ?? -1;
        if (shift && slot >= 0) duty = { shift, slot };
        // Final fallback: use the same hardcoded AI as solo shrine battles
        if (defenderIds.length === 0) {
          defenderIds = [VILLAGE_PROTECTOR_AI_ID];
        }
      }

      // CRITICAL: Claim the battle BEFORE calling initiateBattle()
      // Use a placeholder battle ID to atomically claim this queue
      const claimId = createBattleClaimId(nanoid());
      const claimResult = await claimBattleQueue(
        ctx.drizzle,
        claimId,
        input.shrineBattleId,
      );

      // If no rows updated, another process already claimed this battle
      if (claimResult.rowsAffected === 0) {
        return errorResponse("Battle was already initiated by another participant");
      }

      // Now we have exclusive ownership - start the battle
      let result: Awaited<ReturnType<typeof initiateBattle>>;
      try {
        result = duty
          ? await initiateVillageDutyBattle(
              {
                userIds: attackerIds,
                client: ctx.drizzle,
                forceDefenderVillageId: shrineBattle.defenderEntityId,
                sector: shrineBattle.sector ?? undefined,
                ...duty,
              },
              "SHRINE_WAR",
            )
          : await initiateBattle(
              {
                userIds: attackerIds,
                targetIds: defenderIds,
                client: ctx.drizzle,
                biome: "default",
                forceDefenderVillageId: shrineBattle.defenderEntityId,
                sector: shrineBattle.sector ?? undefined,
              },
              "SHRINE_WAR",
            );
      } catch (error) {
        await releaseBattleQueueClaim(ctx.drizzle, input.shrineBattleId, claimId);
        throw error;
      }

      if (result.success && result.battleId) {
        // Update with the real battleId (replace our claim placeholder)
        await setQueueBattleId(
          ctx.drizzle,
          result.battleId,
          input.shrineBattleId,
          claimId,
        );

        // Note: initiateBattle() sets human participants to status="BATTLE".
        // AI defender rows are never claimed or modified — the shared AI row
        // is cloned into the battle state instead, so it stays untouched.

        // Notify participants
        after(() =>
          pusher.trigger(allUserIds, "event", {
            type: "userMessage",
            message: "Shrine battle has started!",
            route: "/combat",
            routeText: "To Combat",
          }),
        );

        return {
          success: true,
          message: "Shrine battle initiated!",
          battleId: result.battleId,
        };
      }

      // If initiateBattle failed, release the claim so others can try
      await releaseBattleQueueClaim(ctx.drizzle, input.shrineBattleId, claimId);

      return errorResponse(`Failed to initiate shrine battle: ${result.message}`);
    }),
});

/** The activity claim committed before the lobby closed. Only project a confirmed wake. */
const rejectClosedShrineLobby = async (
  client: DrizzleClient,
  readiness: ActionReadiness,
) => {
  const wake = await wakeQueuedUser(client, readiness.user.userId);
  return actionReadinessResponse(
    errorResponse("This shrine battle is no longer available."),
    readiness,
    client,
    wake.rowsAffected ? { status: "AWAKE" } : null,
  );
};

/** A destroyed objective closes the lobby to new seats and combat, but existing seats can leave. */
const isDestroyedObjective = (
  war: Parameters<typeof getWarObjectives>[0],
  sector: number | null,
) => getWarObjectives(war).some((o) => o.sector === sector && o.destroyed);

/**
 * Returns whether the village controls at least one boost-level shrine outside its
 * boost lock.
 * Existence-only check — selects a single id rather than pulling full sector rows.
 */
const hasLevel3Shrine = async (
  client: DrizzleClient,
  villageId: string,
): Promise<boolean> => {
  const rows = await selectSectorForHasLevel3Shrine(client, villageId);
  return rows.length > 0;
};
