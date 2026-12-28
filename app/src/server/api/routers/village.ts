import { z } from "zod";
import { getBuyFoodUserUpdate, getVillageKickUserUpdate } from "@/deltas/village";
import type { AllianceState, AllianceVillageType } from "@/drizzle/constants";
import {
  ALLIANCE_VILLAGE_TYPES,
  COST_SWAP_VILLAGE,
  KAGE_KICK_COOLDOWN_DAYS,
  VILLAGE_KICK_REASON_MAX_LENGTH,
  VILLAGE_KICK_REASON_MIN_LENGTH,
  VILLAGE_KICK_REJOIN_DAYS,
  VILLAGE_LEAVE_REQUIRED_RANK,
} from "@/drizzle/constants";
import type { VillageAlliance } from "@/drizzle/schema";
import { getServerPusher } from "@/libs/pusher";
import { hasRequiredRank } from "@/libs/rank";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { fetchUser, findUserById } from "@/queries/profile";
import { deleteRequests, fetchRequests } from "@/queries/sparring";
import {
  countVillageSectors,
  executeAcceptAllianceRequest,
  executeReleasedForReleaseSector,
  fetchAlliances,
  fetchSector,
  fetchSectorVillage,
  fetchStructures,
  fetchVillage,
  fetchVillages,
  findVillageKickActor,
  findVillageLeadership,
  insertActionLogForRestoreStructurePoints,
  insertNotificationForDeclareEnemy,
  insertSectorReleaseLog,
  insertVillageAllianceForUpsertAllianceStatus,
  insertVillageKickLog,
  kickVillageMember,
  listKageDefendedChallengesForGet,
  listSectorForGetSectorOwnerships,
  listVillageForGetAllNames,
  listVillageForGetSectorOwnerships,
  listWarForGetSectorOwnerships,
  updateUserDataForBuyFood,
  updateUserDataForDeclareEnemy,
  updateUserDataForDeclareEnemy2,
  updateUserDataForDetachFromVillageRelations,
  updateUserDataForJoinVillage,
  updateUserDataForLeaveVillage,
  updateUserDataForSwapVillage,
  updateVillageAllianceForUpsertAllianceStatus,
  updateVillageForDeclareEnemy,
  updateVillageStructureForRestoreStructurePoints,
} from "@/queries/village";
import { findActiveWorldWar, insertRequestOutsideWorldWar } from "@/queries/worldWar";
import { createConvo } from "@/routers/comments";
import { fetchUpdatedUser } from "@/routers/profile";
import { updateRequestState } from "@/routers/sparring";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { scheduleDiscordSync } from "@/server/utils/discord/sync";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { fetchVillageChoices } from "@/server/utils/villageChoice";
import { withWorldWarFreeze } from "@/server/utils/worldWarFreeze";
import { canAlly, canEnemy, canSurrender, findRelationship } from "@/utils/alliance";
import { isKage } from "@/utils/kage";
import { canAdministrateWars, canSwapVillage } from "@/utils/permissions";
import { calcRamenPrice, getRamenHealPercentage, ramenOptions } from "@/utils/ramen";
import {
  canAccessStructure,
  getOwnSectorVillage,
  isWorldWarRival,
  sortVillageStructures,
} from "@/utils/village";
import { idSchema } from "@/validators/misc";
import { userDeltaResponseSchema } from "@/validators/userCache";

export const villageRouter = createTRPCRouter({
  // Get all village names
  getAllNames: publicProcedure
    .meta({ mcp: { description: "Get all village names and IDs" } })
    .query(async ({ ctx }) => {
      return await listVillageForGetAllNames(ctx.drizzle);
    }),
  // Get all villages
  getAll: publicProcedure
    .meta({ mcp: { description: "Get all villages with kage info" } })
    .query(async ({ ctx }) => {
      return await fetchVillages(ctx.drizzle);
    }),
  // Villages a new Genin can join, with the full ones and the quietest one marked
  getVillageChoices: protectedProcedure
    .meta({
      mcp: {
        description:
          "Joinable villages, marking those too busy to take new Genin and the one that needs shinobi most",
      },
    })
    .query(async ({ ctx }) => fetchVillageChoices(ctx.drizzle)),
  // Restore village structure points
  restoreStructurePoints: protectedProcedure
    .input(z.object({ structureId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Guard
      if (!canAdministrateWars(user.role)) {
        return errorResponse("You are not authorized to restore structure points");
      }
      // Restore
      await Promise.all([
        updateVillageStructureForRestoreStructurePoints(ctx.drizzle, input),
        insertActionLogForRestoreStructurePoints(ctx.drizzle, ctx, input),
      ]);
      return { success: true, message: "Structure points restored successfully" };
    }),
  // Get a specific village & its structures
  get: publicProcedure
    .meta({ mcp: { description: "Get village details and structures" } })
    .input(idSchema)
    .query(async ({ ctx, input }) => {
      // Fetch in parallel
      const [villageData, sectorCount, defendedChallenges] = await Promise.all([
        fetchVillage(ctx.drizzle, input.id),
        countVillageSectors(ctx.drizzle, input.id),
        listKageDefendedChallengesForGet(ctx.drizzle, input),
      ]);

      // Guards
      if (!villageData) throw serverError("NOT_FOUND", "Village not found");

      // Return
      return { villageData, sectorCount, defendedChallenges };
    }),
  // Current Kage and tenure start, for views that poll leadership without the structures
  getLeadership: publicProcedure
    .meta({ mcp: { description: "Get a village's current Kage and tenure start" } })
    .input(idSchema)
    .query(async ({ ctx, input }) => {
      const leadership = await findVillageLeadership(ctx.drizzle, input.id);
      if (!leadership) throw serverError("NOT_FOUND", "Village not found");
      return leadership;
    }),
  // Get sector ownership
  getSectorOwnerships: protectedProcedure
    .meta({ mcp: { description: "Get sector ownership and war data" } })
    .input(z.object({ onlyOwnWar: z.boolean() }))
    .query(async ({ ctx, input }) => {
      const [user, sectors, colors, sectorWars] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listSectorForGetSectorOwnerships(ctx.drizzle),
        listVillageForGetSectorOwnerships(ctx.drizzle),
        listWarForGetSectorOwnerships(ctx.drizzle),
      ]);
      const returnedWars = input.onlyOwnWar
        ? sectorWars.filter(
            (war) =>
              war.attackerVillageId === user.villageId ||
              war.defenderVillageId === user.villageId ||
              war.warAllies.some((ally) => ally.villageId === user.villageId),
          )
        : sectorWars;
      // Home sectors are owned even when no captured shrine row exists there.
      const captured = new Set(sectors.map((entry) => entry.sector));
      const homes = colors
        .filter((home) => !captured.has(home.sector))
        .map((home) => ({
          sector: home.sector,
          villageId: home.id,
        }));
      return { sectors: [...sectors, ...homes], colors, wars: returnedWars };
    }),
  // Buying food in ramen shop
  buyFood: protectedProcedure
    .meta({ mcp: { description: "Buy food at ramen shop to heal" } })
    .input(z.object({ ramen: z.enum(ramenOptions) }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const updatedUser = await fetchUpdatedUser({
        client: ctx.drizzle,
        userId: ctx.userId,
        forceRegen: true,
      });
      let user = updatedUser.user;
      if (!user) return errorResponse("User does not exist");
      // The visiting village's structures discount the price, as on the menu. In the
      // player's own village the hydrated user already carries them.
      const sectorVillage =
        getOwnSectorVillage(user) ??
        (await fetchSectorVillage(ctx.drizzle, user.sector, user.isOutlaw));
      const healPercentage = getRamenHealPercentage(input.ramen);
      const cost = calcRamenPrice(input.ramen, user, sectorVillage?.structures);
      // Guard
      if (user.isBanned) return errorResponse("You are banned");
      const readiness = prepareActionReadiness(user, updatedUser.settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (user.money < cost) return errorResponse("You don't have enough money");
      // Villagers can also eat away from a shop, except in a World War enemy's village.
      if (
        sectorVillage &&
        (user.isOutlaw
          ? !canAccessStructure(user, "/ramenshop", sectorVillage)
          : isWorldWarRival(user, sectorVillage.id))
      ) {
        return errorResponse("This is not a safe area for you to eat ramen");
      }
      // Mutate with guard
      const newStamina = Math.round(
        Math.min(
          user.maxStamina,
          user.curStamina + (user.maxStamina * healPercentage) / 100,
        ),
      );
      const newChakra = Math.round(
        Math.min(
          user.maxChakra,
          user.curChakra + (user.maxChakra * healPercentage) / 100,
        ),
      );
      const result = await updateUserDataForBuyFood(
        ctx.drizzle,
        cost,
        newStamina,
        newChakra,
        ctx,
        readiness,
      );
      if (result.rowsAffected === 0) {
        return errorResponse("Error trying to buy food. Try again.");
      } else {
        return actionReadinessResponse(
          {
            success: true,
            message: `You have bought food and healed to ${newStamina}SP and ${newChakra}CP`,
            ...getBuyFoodUserUpdate({
              user,
              newStamina,
              newChakra,
              cost,
              requiresProgressionRefresh: updatedUser.requiresProgressionRefresh,
              publishedAchievementIds: updatedUser.publishedAchievementIds,
            }),
          },
          readiness,
          ctx.drizzle,
        );
      }
    }),
  kickMember: protectedProcedure
    .input(
      z.object({
        userId: z.string().min(1),
        reason: z
          .string()
          .trim()
          .min(VILLAGE_KICK_REASON_MIN_LENGTH)
          .max(VILLAGE_KICK_REASON_MAX_LENGTH),
      }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [actor, target, activeWorldWar] = await Promise.all([
        findVillageKickActor(ctx.drizzle, ctx.userId),
        findUserById(ctx.drizzle, input.userId),
        findActiveWorldWar(ctx.drizzle),
      ]);
      if (activeWorldWar) {
        return errorResponse("You cannot expel village members during a World War");
      }
      if (!actor?.villageId || actor.isOutlaw || actor.isBanned)
        return errorResponse("You cannot expel village members");
      const home = actor.village;
      if (home?.type !== "VILLAGE" || home.kageId !== actor.userId)
        return errorResponse("Only the village Kage can expel members");
      if (!target || target.isAi || target.isOutlaw || target.villageId !== home.id)
        return errorResponse("This player is not a member of your village");
      if (target.userId === actor.userId)
        return errorResponse("You cannot expel yourself");
      if (target.anbuId)
        return errorResponse(
          "This player must leave their ANBU squad before being expelled",
        );
      if (target.clanId)
        return errorResponse("This player must leave their clan before being expelled");
      if (target.isElder) return errorResponse("Village elders cannot be expelled");
      if (!hasRequiredRank(target.rank, VILLAGE_LEAVE_REQUIRED_RANK))
        return errorResponse(
          `Players must be at least ${VILLAGE_LEAVE_REQUIRED_RANK.toLowerCase()} to be expelled`,
        );
      if (isTutorialActive(target))
        return errorResponse("Players completing the tutorial cannot be expelled");
      if (target.status === "BATTLE" || target.status === "QUEUED")
        return errorResponse("Wait until this player finishes their battle or queue");
      const now = new Date();
      if (
        actor.lastKageKickAt &&
        now.getTime() - actor.lastKageKickAt.getTime() <
          KAGE_KICK_COOLDOWN_DAYS * 86400000
      )
        return errorResponse(
          `You can expel one player every ${KAGE_KICK_COOLDOWN_DAYS} days`,
        );
      const result = await kickVillageMember(
        ctx.drizzle,
        actor.userId,
        target.userId,
        home.id,
        now,
        input.reason,
      );
      if (!result.rowsAffected)
        return errorResponse(
          "Leadership, membership or cooldown changed, or a World War started. Please try again.",
        );
      await Promise.all([
        insertVillageKickLog(
          ctx.drizzle,
          actor.userId,
          target.userId,
          input.reason,
          home.id,
        ),
        detachFromVillageRelations({ drizzle: ctx.drizzle, userId: target.userId }),
      ]);
      scheduleDiscordSync(ctx.drizzle, target.userId);
      // The saved reason remains visible in the village screen if realtime delivery fails.
      await getServerPusher()
        .trigger(target.userId, "event", {
          type: "userMessage",
          message: `You were expelled from ${home.name}. Reason: ${input.reason}. You cannot rejoin for ${VILLAGE_KICK_REJOIN_DAYS} days. Your next village join and subsequent leave are exempt from the training and regeneration slow.`,
          refresh: ["profile"],
          route: "/profile",
          routeText: "To Profile",
        })
        .catch(() => undefined);
      return {
        success: true,
        message: `${target.username} has been expelled. They cannot rejoin for ${VILLAGE_KICK_REJOIN_DAYS} days.`,
        ...getVillageKickUserUpdate(now),
      };
    }),
  leaveVillage: protectedProcedure
    .meta({
      mcp: { description: "Leave current village to become outlaw" },
    })
    .output(baseServerResponse)
    .mutation(async ({ ctx }) => {
      // Queries
      const [updatedUser, activeWorldWar] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        findActiveWorldWar(ctx.drizzle),
      ]);
      let { user } = updatedUser;
      const { settings } = updatedUser;
      const village = user?.village;

      // Guards
      if (!user) return errorResponse("User does not exist");
      if (activeWorldWar) {
        return errorResponse("You cannot leave your village during a World War");
      }
      if (user.isOutlaw) return errorResponse("You are already an outlaw");
      if (!village) return errorResponse("Village does not exist");
      if (isKage(user)) return errorResponse("You are the kage");
      if (user.villageId !== village.id) return errorResponse("Not in village");
      if (user.anbuId) return errorResponse("Leave ANBU squad first");
      if (user.clanId) return errorResponse("Leave Clan first");
      if (user.isBanned) return errorResponse("Cannot leave while banned");
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (!hasRequiredRank(user.rank, VILLAGE_LEAVE_REQUIRED_RANK)) {
        return errorResponse(
          `Must be at least ${VILLAGE_LEAVE_REQUIRED_RANK.toLowerCase()} to leave village`,
        );
      }

      // Update
      const saved = await updateUserDataForLeaveVillage(
        ctx.drizzle,
        user,
        ctx,
        readiness,
      );
      if (!saved.rowsAffected)
        return errorResponse(
          "Your status changed or a World War started. Refresh and try again.",
        );
      await detachFromVillageRelations(ctx);
      scheduleDiscordSync(ctx.drizzle, ctx.userId);
      return actionReadinessResponse(
        {
          success: true,
          message: "You have left the village",
        },
        readiness,
        ctx.drizzle,
      );
    }),
  joinVillage: protectedProcedure
    .meta({ mcp: { description: "Join a village as an outlaw" } })
    .input(z.object({ villageId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Queries
      const [updatedUser, village, activeWorldWar] = await Promise.all([
        fetchUpdatedUser({ client: ctx.drizzle, userId: ctx.userId }),
        fetchVillage(ctx.drizzle, input.villageId),
        findActiveWorldWar(ctx.drizzle),
      ]);
      let user = updatedUser.user;
      // Guards
      if (!user) return errorResponse("User does not exist");
      if (activeWorldWar) {
        return errorResponse("You cannot join a village during a World War");
      }
      if (!village) return errorResponse("Village does not exist");
      if (!user.isOutlaw) return errorResponse("You are not an outlaw");
      if (!village.joinable) return errorResponse("Not joinable");
      const rejoinBan = user.villageRejoinBans?.[village.id];
      if (rejoinBan && new Date(rejoinBan).getTime() > Date.now())
        return errorResponse(
          `You cannot rejoin this village for ${VILLAGE_KICK_REJOIN_DAYS} days after being expelled`,
        );
      if (user.villageId === village.id) return errorResponse("Already joined");
      if (user.clanId) return errorResponse("Leave faction first");
      if (user.isBanned) return errorResponse("Cannot join while banned");
      const readiness = prepareActionReadiness(user, updatedUser.settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (village.type !== "VILLAGE") return errorResponse("Can only join villages");
      if (!hasRequiredRank(user.rank, VILLAGE_LEAVE_REQUIRED_RANK)) {
        return errorResponse(
          `Must be at least ${VILLAGE_LEAVE_REQUIRED_RANK.toLowerCase()} to join village`,
        );
      }

      // Update
      const saved = await updateUserDataForJoinVillage(
        ctx.drizzle,
        village,
        user,
        ctx,
        readiness,
      );
      if (!saved.rowsAffected)
        return errorResponse(
          "Your status changed or a World War started. Refresh and try again.",
        );
      await detachFromVillageRelations(ctx);
      scheduleDiscordSync(ctx.drizzle, ctx.userId);
      return actionReadinessResponse(
        {
          success: true,
          message: "You have joined the village",
        },
        readiness,
        ctx.drizzle,
      );
    }),
  swapVillage: protectedProcedure
    .input(z.object({ villageId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Queries
      let { user, settings } = await fetchUpdatedUser({
        client: ctx.drizzle,
        userId: ctx.userId,
      });
      if (!user) return errorResponse("User does not exist");
      const village = await fetchVillage(ctx.drizzle, input.villageId);

      // Derived
      const cost = COST_SWAP_VILLAGE;

      // Guards
      if (!village) return errorResponse("Village does not exist");
      if (isKage(user)) return errorResponse("You are the kage or leader");
      if (user.villageId === village.id) return errorResponse("Already in village");
      const rejoinBan = user.villageRejoinBans?.[village.id];
      if (rejoinBan && new Date(rejoinBan).getTime() > Date.now())
        return errorResponse(
          `You cannot rejoin this village for ${VILLAGE_KICK_REJOIN_DAYS} days after being expelled`,
        );
      if (user.anbuId) return errorResponse("Leave ANBU squad first");
      if (user.clanId) return errorResponse("Leave Clan or Faction first");
      if (user.isBanned) return errorResponse("Cannot leave while banned");
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (!canSwapVillage(user.role)) return errorResponse("No permission to do this");
      if (cost > user.reputationPoints) return errorResponse("Need reputation points");
      if (
        village.type === "OUTLAW" &&
        !hasRequiredRank(user.rank, VILLAGE_LEAVE_REQUIRED_RANK)
      ) {
        return errorResponse(
          `Must be at least ${VILLAGE_LEAVE_REQUIRED_RANK.toLowerCase()} to join outlaw faction`,
        );
      }

      // Update
      const saved = await updateUserDataForSwapVillage(
        ctx.drizzle,
        village,
        user,
        cost,
        ctx,
        readiness,
      );
      if (!saved.rowsAffected)
        return errorResponse("Your status changed. Try again while awake.");
      await detachFromVillageRelations(ctx);
      scheduleDiscordSync(ctx.drizzle, ctx.userId);
      return actionReadinessResponse(
        {
          success: true,
          message: "You have swapped villages",
        },
        readiness,
        ctx.drizzle,
      );
    }),
  getAlliances: publicProcedure
    .meta({
      mcp: { description: "Get all village alliances and requests" },
    })
    .query(async ({ ctx }) => {
      const [villages, relationships, requests] = await Promise.all([
        fetchVillages(ctx.drizzle),
        fetchAlliances(ctx.drizzle),
        fetchRequests(ctx.drizzle, ["ALLIANCE", "SURRENDER"], 3600 * 48),
      ]);
      return { villages, relationships, requests };
    }),
  getVillageStructures: publicProcedure
    .meta({ mcp: { description: "Get structures for a village" } })
    .input(z.object({ villageId: z.string() }))
    .query(async ({ ctx, input }) => {
      const structures = await fetchStructures(ctx.drizzle, input.villageId);
      return sortVillageStructures(structures);
    }),
  createRequest: protectedProcedure
    .meta({
      mcp: { description: "Create alliance or surrender request" },
    })
    .input(z.object({ targetId: z.string(), type: z.enum(["ALLIANCE", "SURRENDER"]) }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetches
      const [{ user, villages, relationships, requests }, activeWorldWar] =
        await Promise.all([
          fetchAllianceInfo(ctx.drizzle, ctx.userId),
          findActiveWorldWar(ctx.drizzle),
        ]);

      // Derived
      const villageId = user?.villageId;
      const targetId = input.targetId;
      const target = villages.find((v) => v.id === targetId);

      // General guards
      if (!target) return errorResponse("Target village not found");
      if (!target.kageId) return errorResponse("Target village does not have kage");
      if (!user || !villageId) return errorResponse("Not in this village");
      if (!isKage(user)) return errorResponse("You are not kage");
      if (!ALLIANCE_VILLAGE_TYPES.includes(target.type as AllianceVillageType))
        return errorResponse("Invalid target type for alliance");
      if (
        !user.village?.type ||
        !ALLIANCE_VILLAGE_TYPES.includes(user.village.type as AllianceVillageType)
      )
        return errorResponse("Your village/faction cannot form alliances");
      if (!user.village.allianceSystem) return errorResponse("User Alliance disabled");
      if (!target.allianceSystem) return errorResponse("Target Alliance disabled");

      // Guards
      const request = requests
        .filter((r) => r.status === "PENDING" && r.type === input.type)
        .find(
          (r) =>
            (r.senderId === user.userId && r.receiverId === target.kageId) ||
            (r.senderId === target.kageId && r.receiverId === user.userId),
        );
      if (request) return errorResponse("Already have a pending request");

      // Check if alliance is possible
      if (activeWorldWar) {
        return errorResponse(
          input.type === "ALLIANCE"
            ? "Alliances cannot be formed during a World War"
            : "You cannot surrender during a World War",
        );
      }
      if (input.type === "ALLIANCE") {
        const check = canAlly(relationships, villages, villageId, targetId);
        if (!check.success) return check;
      } else if (input.type === "SURRENDER") {
        const check = canSurrender(relationships, villageId, targetId);
        if (!check.success) return check;
      }

      // Content for private message
      const title =
        input.type === "ALLIANCE" ? "Alliance request" : "Surrender request";
      const content =
        input.type === "ALLIANCE"
          ? "I would like to form an alliance with your village. Please accept my request in the town hall."
          : "I would like to surrender from the war. Please accept my request in the town hall. ";

      // Mutate
      const sent = await insertRequestOutsideWorldWar(
        ctx.drizzle,
        user.userId,
        target.kageId,
        input.type,
        villageId,
      );
      if (sent.rowsAffected === 0)
        return errorResponse("Diplomacy is frozen during a World War");
      await createConvo({
        client: ctx.drizzle,
        authorUserId: ctx.userId,
        senderUserId: ctx.userId,
        receiverUserIds: [target.kageId],
        title,
        content,
      });

      return { success: true, message: "Request sent" };
    }),
  acceptRequest: protectedProcedure
    .meta({
      mcp: { description: "Accept alliance or surrender request" },
    })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetches
      const [{ user, villages, relationships, requests }, activeWorldWar] =
        await Promise.all([
          fetchAllianceInfo(ctx.drizzle, ctx.userId),
          findActiveWorldWar(ctx.drizzle),
        ]);

      // Derived
      const request = requests.find((r) => r.id === input.id);
      if (!request) return errorResponse("Request not found");
      const senderVillage = villages.find((v) => v.kageId === request.senderId);
      if (!senderVillage) return errorResponse("Request author no longer kage");
      const senderId = senderVillage.id;
      const receiverId = user?.villageId;

      // Guards
      if (!user || !receiverId) return errorResponse("Not in this village");
      if (!isKage(user)) return errorResponse("You are not kage");
      if (request.receiverId !== user.userId) return errorResponse("Go away");
      if (request.status !== "PENDING") return errorResponse("Request not pending");

      // Check if alliance is possible
      if (activeWorldWar) {
        return errorResponse(
          request.type === "ALLIANCE"
            ? "Alliances cannot be formed during a World War"
            : "You cannot surrender during a World War",
        );
      }
      if (request.type === "ALLIANCE") {
        const check = canAlly(relationships, villages, senderId, receiverId);
        if (!check.success) return check;
      } else if (request.type === "SURRENDER") {
        const check = canSurrender(relationships, senderId, receiverId);
        if (!check.success) return check;
      }

      const state = request.type === "ALLIANCE" ? "ALLY" : "NEUTRAL";
      const alliance = findRelationship(relationships, senderId, receiverId);
      if (alliance) {
        const accepted = await executeAcceptAllianceRequest(
          ctx.drizzle,
          request,
          alliance,
          receiverId,
          state,
        );
        if (accepted.rowsAffected !== 2)
          return errorResponse("Request changed. Refresh and try again");
      } else {
        // A joined UPDATE cannot create a missing relationship alongside the request claim.
        const accepted = await withWorldWarFreeze(
          ctx.drizzle,
          receiverId,
          async (db) => {
            const claim = await updateRequestState(
              db,
              input.id,
              "ACCEPTED",
              request.type,
              undefined,
              "PENDING",
            );
            if (!claim.success) return claim;
            await insertVillageAllianceForUpsertAllianceStatus(
              db,
              senderId,
              receiverId,
              state,
            );
            return claim;
          },
        );
        if (accepted === null)
          return errorResponse(
            "This change is unavailable during a World War. Refresh and try again.",
          );
        if (!accepted.success) return accepted;
      }

      // Return
      return { success: true, message: "Request accepted" };
    }),
  rejectRequest: protectedProcedure
    .meta({
      mcp: { description: "Reject alliance or surrender request" },
    })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetches
      const { user, requests } = await fetchAllianceInfo(ctx.drizzle, ctx.userId);
      // Derived
      const request = requests.find((r) => r.id === input.id);
      // Guards
      if (!user) return errorResponse("Not in this village");
      if (!isKage(user)) return errorResponse("You are not kage");
      if (!request) return errorResponse("Request not found");
      if (request.receiverId !== user.userId) return errorResponse("Go away");
      // Update
      const result = await updateRequestState(
        ctx.drizzle,
        input.id,
        "REJECTED",
        request.type,
        undefined,
        "PENDING",
      );
      if (!result.success) return result;
      return { success: true, message: "Request rejected" };
    }),
  cancelRequest: protectedProcedure
    .meta({
      mcp: { description: "Cancel alliance or surrender request" },
    })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetches
      const { user, requests } = await fetchAllianceInfo(ctx.drizzle, ctx.userId);
      // Derived
      const request = requests.find((r) => r.id === input.id);
      // Guards
      if (!user) return errorResponse("Not in this village");
      if (!isKage(user)) return errorResponse("You are not kage");
      if (!request) return errorResponse("Request not found");
      if (request.senderId !== user.userId) return errorResponse("Go away");
      // Update
      const result = await updateRequestState(
        ctx.drizzle,
        input.id,
        "CANCELLED",
        request.type,
        undefined,
        "PENDING",
      );
      if (!result.success) return result;
      return { success: true, message: "Request cancelled" };
    }),
  leaveAlliance: protectedProcedure
    .meta({ mcp: { description: "Leave an alliance as kage" } })
    .input(z.object({ allianceId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetches
      const { user, relationships } = await fetchAllianceInfo(ctx.drizzle, ctx.userId);
      // Derived
      const alliance = relationships.find((r) => r.id === input.allianceId);
      // Guards
      if (!user) return errorResponse("Could not find user");
      if (!user.villageId) return errorResponse("Not in this village");
      if (!alliance) return errorResponse("Alliance not found");
      if (!isKage(user)) return errorResponse("You are not kage");
      const aId = alliance.villageIdA;
      const bId = alliance.villageIdB;
      if (![aId, bId].includes(user.villageId)) return errorResponse("Not in alliance");
      // Mutate
      await upsertAllianceStatus(ctx.drizzle, relationships, aId, bId, "NEUTRAL");
      // Return
      return { success: true, message: "You have left the alliance" };
    }),
  releaseSector: protectedProcedure
    .meta({ mcp: { description: "Release sector ownership as kage" } })
    .input(z.object({ sector: z.int() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetches
      const [sectorData, { user }, villages] = await Promise.all([
        fetchSector(ctx.drizzle, input.sector),
        fetchUpdatedUser({ client: ctx.drizzle, userId: ctx.userId }),
        fetchVillages(ctx.drizzle),
      ]);
      // Derived
      const villageId = user?.villageId;

      // Guards
      if (!user) return errorResponse("Could not find user");
      if (!isKage(user)) return errorResponse("You are not in charge");
      if (!villageId) return errorResponse("Not in this village");
      if (!sectorData) return errorResponse("Sector not found");
      if (sectorData.villageId !== villageId) return errorResponse("Not your sector");
      if (villages?.find((v) => v.sector === input.sector)) {
        return errorResponse("Cannot clear sector with village/town/hideout in it");
      }

      // Drizzle cannot express joined deletes. The village join's shared row lock
      // coordinates with declarations' FOR UPDATE before they select objectives.
      // Recheck leadership, ownership and active objectives in the same statement.
      const released = await retryOnDeadlock(() =>
        executeReleasedForReleaseSector(ctx.drizzle, input, villageId, ctx),
      );
      if (released.rowsAffected === 0) {
        return errorResponse(
          "Sector ownership or leadership changed, or this is an active war objective. Refresh and try again.",
        );
      }
      await insertSectorReleaseLog(
        ctx.drizzle,
        ctx.userId,
        input.sector,
        sectorData.village.name,
        villageId,
      );

      // Return
      return { success: true, message: "You have released the sector" };
    }),
  declareEnemy: protectedProcedure
    .meta({ mcp: { description: "Declare another village as enemy" } })
    .input(z.object({ villageId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetches
      const { user, villages, relationships } = await fetchAllianceInfo(
        ctx.drizzle,
        ctx.userId,
      );

      // Derived
      const villageId = user?.villageId;
      const targetId = input.villageId;
      const userVillage = villages.find((v) => v.id === villageId);
      const target = villages.find((v) => v.id === targetId);

      // General guards
      if (!userVillage) return errorResponse("User village not found");
      if (!target) return errorResponse("Target village not found");
      if (!user || !villageId) return errorResponse("Not in this village");
      if (!isKage(user)) return errorResponse("You are not kage");
      if (!ALLIANCE_VILLAGE_TYPES.includes(target.type as AllianceVillageType))
        return errorResponse("Invalid target type for alliance");
      if (!ALLIANCE_VILLAGE_TYPES.includes(userVillage.type as AllianceVillageType))
        return errorResponse("Your village/faction cannot declare enemies");
      if (!userVillage.allianceSystem) return errorResponse("User Alliance disabled");
      if (!target.allianceSystem) return errorResponse("Target Alliance disabled");

      // Check if declaring enemy is possible
      const check = canEnemy(relationships, villages, villageId, targetId);
      if (!check.success) return check;

      // Mutate: pay the war funds first; relationships change only once paid
      const funded = await updateVillageForDeclareEnemy(ctx.drizzle, villageId);
      if (funded.rowsAffected === 0) return errorResponse("Insufficient funds");
      await Promise.all([
        upsertAllianceStatus(ctx.drizzle, relationships, villageId, targetId, "ENEMY"),
        ...check.newEnemies.map((id) =>
          upsertAllianceStatus(ctx.drizzle, relationships, villageId, id, "ENEMY"),
        ),
        ...check.newNeutrals.map((id) =>
          upsertAllianceStatus(ctx.drizzle, relationships, villageId, id, "NEUTRAL"),
        ),
        (async () => {
          // Paid diplomacy writes proceed independently of announcement insertion.
          const [announcement] = await Promise.all([
            insertNotificationForDeclareEnemy(ctx.drizzle, ctx, userVillage, target),
            updateUserDataForDeclareEnemy2(ctx.drizzle, user),
          ]);
          // Finish the prestige debit before delivery also updates the kage's row.
          await updateUserDataForDeclareEnemy(
            ctx.drizzle,
            Number(announcement.insertId),
            villageId,
            targetId,
            user,
          );
        })(),
      ]);
      // Return
      return { success: true, message: "You have declared yourself an enemy" };
    }),
});

/**
 * Upserts the alliance status between two villages.
 * If an alliance relationship already exists between the villages, updates the status.
 * Otherwise, creates a new alliance relationship with the specified status.
 *
 * @param client - The DrizzleClient instance used to interact with the database.
 * @param relationships - The array of existing village alliance relationships.
 * @param villageIdA - The ID of the first village.
 * @param villageIdB - The ID of the second village.
 * @param status - The alliance status to set.
 * @returns A Promise that resolves when the operation is complete.
 */
export const upsertAllianceStatus = async (
  client: DrizzleClient,
  relationships: VillageAlliance[],
  villageIdA: string,
  villageIdB: string,
  status: AllianceState,
) => {
  const alliance = findRelationship(relationships, villageIdA, villageIdB);
  if (alliance) {
    await updateVillageAllianceForUpsertAllianceStatus(client, status, alliance);
  } else {
    await insertVillageAllianceForUpsertAllianceStatus(
      client,
      villageIdA,
      villageIdB,
      status,
    );
  }
};

/** Drop the user's non-HOME requests of every type and release their genin students. */
const detachFromVillageRelations = (ctx: { drizzle: DrizzleClient; userId: string }) =>
  Promise.all([
    deleteRequests(ctx.drizzle, ctx.userId),
    updateUserDataForDetachFromVillageRelations(ctx.drizzle, ctx),
  ]);

/**
 * Fetches alliance information for a given user.
 *
 * @param client - The DrizzleClient instance.
 * @param userId - The ID of the user.
 * @returns An object containing the user, villages, relationships, and requests.
 */
const fetchAllianceInfo = async (client: DrizzleClient, userId: string) => {
  const [{ user }, villages, relationships, requests] = await Promise.all([
    fetchUpdatedUser({ client, userId }),
    fetchVillages(client),
    fetchAlliances(client),
    fetchRequests(client, ["ALLIANCE", "SURRENDER"], 3600 * 48),
  ]);
  return { user, villages, relationships, requests };
};
