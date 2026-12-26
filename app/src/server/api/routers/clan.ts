import * as Sentry from "@sentry/nextjs";
import type { inferRouterOutputs } from "@trpc/server";
import { and, eq, gte, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { after } from "next/server";
import { z } from "zod";
import {
  getClanDonationUserUpdate,
  getConvertPointsToRyoUserUpdate,
  getDemoteMemberUserUpdate,
  getEditClanColorUserUpdate,
  getInstantJoinAndLeadUserUpdate,
  getJoinClanBattleUserUpdate,
  getKickFromClanBattleUserUpdate,
  getKickMemberUserUpdate,
  getLeaveClanBattleUserUpdate,
  getLeaveClanUserUpdate,
  getPromoteMemberUserUpdate,
  getPurchaseBoostClanUpdate,
  getToBankUserUpdate,
  getUnchangedClanUserUpdate,
  getUpgradeHideoutToStrongholdUserUpdate,
} from "@/deltas/clan";
import { getOnboardingTaskUserUpdate } from "@/deltas/quests";
import {
  ASSASSIN_MAX_PER_FACTION,
  CLAN_ASSASSIN_SLOTS,
  CLAN_BOOST_CONFIG,
  CLAN_BOOST_MAX_LEVEL,
  CLAN_COLOR_CHANGE_REP_COST,
  CLAN_CREATE_PRESTIGE_REQUIREMENT,
  CLAN_CREATE_RYO_COST,
  CLAN_LOBBY_SECONDS,
  CLAN_MAX_MEMBERS,
  CLAN_POINT_RYO_RATE,
  CLAN_RANK_REQUIREMENT,
  CLANS_PER_STRUCTURE_LEVEL,
  ClanBoostTypes,
  ELDER_NOMINATION_CUTOFF_DAY,
  ELDER_NOMINATION_DEADLINE_DAY,
  FACTION_MIN_MEMBERS_FOR_STRONGHOLD,
  FACTION_REPUTATION_TREASURY_LIMIT,
  HIDEOUT_COST,
  KAGE_MAX_ELDERS,
  STRONGHOLD_REESTABLISH_COST,
  VILLAGE_SYNDICATE_ID,
} from "@/drizzle/constants";
import type { UserData, Village } from "@/drizzle/schema";
import { clan, userData, village } from "@/drizzle/schema";
import { getClanBoostCost, getClanBoostLevel } from "@/libs/clanBoost";
import { isElderCandidateWithoutCutoff } from "@/libs/elder";
import { getServerPusher } from "@/libs/pusher";
import { hasEnergyQueue } from "@/libs/queue";
import { hasRequiredRank } from "@/libs/rank";
import { isVillageStructurePlacementAllowed } from "@/libs/sector-map/village-walls";
import { isFactionVillage } from "@/libs/war";
import { findHistoricalAvatarByImage } from "@/queries/avatar";
import {
  deleteBattleQueueMemberById,
  deleteBattleQueueMembersForUser,
  deleteClanForRemoveFromClan,
  deleteMpvpBattleQueueForRemoveFromClanBattle,
  deleteSectorForRemoveFromClan,
  deleteUserRequestForRemoveFromClan,
  deleteVillageForRemoveFromClan,
  deleteVillageStructureForRemoveFromClan,
  deleteWarAllyForRemoveFromClan,
  deleteWarForRemoveFromClan,
  deleteWarForRemoveFromClan2,
  deleteWarKillForRemoveFromClan,
  deleteWarKillForRemoveFromClan2,
  executeAcceptClanRequest,
  executeResultForClanDonate,
  executeResultForToBank,
  executeResultForUpgradeHideoutToStronghold,
  fetchActiveUserMpvpBattles,
  fetchClan,
  fetchClanBattle,
  fetchClanBattles,
  fetchClanByName,
  fetchClans,
  findCallerClanForAcceptRequest,
  findClanRequestForAcceptRequest,
  findMpvpBattleQueueForHasClanBattleJoin,
  findUserDataForGetAllClans,
  findUserDataForGetClan,
  findUserDataForGetRequests,
  findVillageForCreateClan,
  insertActionLogForClanDonate,
  insertActionLogForDeleteClanBattle,
  insertActionLogForEditClanColor,
  insertActionLogForRemoveFromClan,
  insertClanForCreateClan,
  insertConversationForPurchaseHideout,
  insertMpvpBattleQueueForChallengeClan,
  insertMpvpBattleUserForJoinClanBattle,
  insertSectorForPurchaseHideout,
  insertVillageForPurchaseHideout,
  insertVillageStructureForPurchaseHideout,
  listClanForDeleteClanBattle,
  listClanForGetAllNames,
  listClanForNominateElder,
  listClanForSearchClans,
  listRoutesForStrongholdRelocation,
  listStructuresForStrongholdRelocation,
  relocateStronghold,
  setClanVillageKage,
  updateClanForClearLeadership,
  updateClanForConvertPointsToRyo,
  updateClanForDemoteMember,
  updateClanForEditClan,
  updateClanForInstantJoinAndLead,
  updateClanForNominateElder,
  updateClanForPromoteMember,
  updateClanForPurchaseBoost,
  updateClanForPurchaseHideout,
  updateClanForRemoveFromClan,
  updateMpvpBattleQueueForInitiateClanBattle,
  updateUserDataForChallengeClan,
  updateUserDataForCreateClan,
  updateUserDataForEditClanColor,
  updateUserDataForInitiateClanBattle,
  updateUserDataForInstantJoinAndLead,
  updateUserDataForPurchaseHideout,
  updateUserDataForRemoveFromClan,
  updateUserDataForRemoveFromClan2,
  updateUserDataForUndoClanBattleJoin,
  updateVillageForEditClanColor,
  updateVillageForRemoveFromClan,
} from "@/queries/clan";
import { fetchAllGameSettings, fetchUser, findUserById } from "@/queries/profile";
import { findMembershipUserCache } from "@/queries/socialUserCache";
import { fetchRequests, insertRequest } from "@/queries/sparring";
import { closeTradeRoutes } from "@/queries/tradeRoute";
import { fetchStructures, fetchVillage, fetchVillages } from "@/queries/village";
import { findActiveWorldWar } from "@/queries/worldWar";
import { initiateBattle } from "@/routers/combat";
import { updateNindo } from "@/routers/profile";
import { fetchRequest, updateRequestState } from "@/routers/sparring";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { isTransactionClient } from "@/server/utils/battleAdmission";
import { closeVillageTrade } from "@/server/utils/caravan";
import { clearClanCombat, deleteClanBattle } from "@/server/utils/clanBattle";
import { syncStrongholdMembership } from "@/server/utils/faction";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { recordOnboardingTask } from "@/server/utils/onboardingTasks";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import { deferPushToUsers } from "@/server/utils/push/defer";
import { membershipUpdate } from "@/server/utils/push/messages";
import {
  fetchPublishedSectorMaps,
  isSectorAvailableForHideout,
} from "@/server/utils/sectorMap";
import { missingUserMessage } from "@/server/utils/sentry";
import { withWorldWarFreeze } from "@/server/utils/worldWarFreeze";
import { canEditClans } from "@/utils/permissions";
import { checkForBadWords } from "@/utils/profanity";
import { secondsFromDate } from "@/utils/time";
import { getEffectiveStructureLevel } from "@/utils/village";
import {
  checkAssassin,
  checkClanLeadership,
  checkCoLeader,
  clanCreateSchema,
  clanDeltaSchema,
  clanPointConversionSchema,
  factionColorEditSchema,
  factionEditSchema,
  strictClanNameField,
} from "@/validators/clan";
import { idSchema } from "@/validators/misc";
import { type UserCachePatch, userDeltaResponseSchema } from "@/validators/userCache";

const clanBoostTypeSchema = z.enum(ClanBoostTypes);

const clanBankDepositSchema = z.object({
  amount: z.number().int().min(0),
  clanId: z.string(),
});

/** Shared lobby identifier for clan battle membership, startup and deletion actions. */
const clanBattleIdSchema = z.object({ clanBattleId: z.string() });

const clanGetRequestSchema = z.object({
  clanLeaderId: z.string(),
});

const restoreStrongholdSchema = z.object({ clanId: z.string() });

const pusher = getServerPusher();

/** True when the clan/faction or any involved user belongs to outlaws, Syndicate, or a faction hideout/stronghold. */
const isOutlawFaction = (
  clanInfo:
    | {
        villageId?: string | null;
        hasHideout?: boolean | null;
        village?: Pick<Village, "type"> | null;
      }
    | null
    | undefined,
  ...users: (
    | { isOutlaw?: boolean | null; villageId?: string | null }
    | null
    | undefined
  )[]
) =>
  Boolean(
    clanInfo?.hasHideout ||
      clanInfo?.villageId === VILLAGE_SYNDICATE_ID ||
      clanInfo?.village?.type === "OUTLAW" ||
      (clanInfo?.village && isFactionVillage(clanInfo.village)) ||
      users.some((u) => u?.isOutlaw || u?.villageId === VILLAGE_SYNDICATE_ID),
  );

export const clanRouter = createTRPCRouter({
  purchaseHideout: protectedProcedure
    .meta({ mcp: { description: "Purchase faction hideout" } })
    .input(z.object({ clanId: z.string(), sector: z.number() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan, villages, structures, activeWorldWar] =
        await Promise.all([
          fetchUser(ctx.drizzle, ctx.userId),
          fetchClan(ctx.drizzle, input.clanId),
          fetchVillages(ctx.drizzle),
          fetchStructures(ctx.drizzle),
          findActiveWorldWar(ctx.drizzle),
        ]);
      const available = isSectorAvailableForHideout(input.sector);
      const clanVillage = fetchedClan?.village;
      // Guards
      if (activeWorldWar) {
        return errorResponse("You cannot purchase a hideout during a World War");
      }
      if (!fetchedClan) return errorResponse("Faction not found");
      if (fetchedClan.bank < HIDEOUT_COST) return errorResponse("Not enough ryo");
      if (user.clanId !== input.clanId) return errorResponse("User not in clan");
      if (villages.find((v) => v.sector === input.sector)) {
        return errorResponse("This location is already occupied.");
      }
      if (!user.isOutlaw) {
        return errorResponse("Only outlaw factions can have hideouts");
      }
      if (fetchedClan.leaderId !== user.userId) {
        return errorResponse("Not faction leader");
      }
      if (clanVillage?.type !== "OUTLAW") {
        return errorResponse("Only outlaw factions can have hideouts");
      }
      if (clanVillage?.kageId === user.userId) {
        return errorResponse("Cannot create hideout as the leader of the outlaws");
      }
      if (!available) {
        return errorResponse("This location is reserved or not possible to build on.");
      }
      // New structures: the Syndicate's, except ANBU
      const newStructures = structures.filter((s) => s.route !== "/anbu");

      // Mutate step 1 - pay up
      const hideoutId = nanoid();
      const performed = await withWorldWarFreeze(
        ctx.drizzle,
        fetchedClan.villageId,
        async (db) => {
          const result = await updateClanForPurchaseHideout(db, hideoutId, input);
          if (result.rowsAffected === 0)
            return errorResponse("Failed to purchase hideout");
          // Mutate step 2 - set hideout
          await insertVillageStructureForPurchaseHideout(db, newStructures, hideoutId);
          await updateUserDataForPurchaseHideout(db, hideoutId, input);
          await insertConversationForPurchaseHideout(db, fetchedClan);
          await insertSectorForPurchaseHideout(db, input, hideoutId);
          await insertVillageForPurchaseHideout(db, hideoutId, fetchedClan, input);
          return true;
        },
      );
      if (performed === null)
        return errorResponse(
          "This change is unavailable during a World War. Refresh and try again.",
        );
      if (performed !== true) return performed;
      return {
        success: true,
        message: "Hideout purchased successfully",
      };
    }),
  relocateStronghold: protectedProcedure
    .meta({ mcp: { description: "Use a Stronghold's one-time free relocation" } })
    .input(z.object({ clanId: z.string(), sector: z.int().nonnegative() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, faction, maps, structures, routes, activeWorldWar] =
        await Promise.all([
          fetchUser(ctx.drizzle, ctx.userId),
          fetchClan(ctx.drizzle, input.clanId),
          fetchPublishedSectorMaps(ctx.drizzle, [input.sector], { revalidate: true }),
          listStructuresForStrongholdRelocation(ctx.drizzle, input.clanId),
          listRoutesForStrongholdRelocation(ctx.drizzle, input.clanId),
          findActiveWorldWar(ctx.drizzle),
        ]);
      if (activeWorldWar)
        return errorResponse("You cannot relocate a Stronghold during a World War");
      if (
        !faction ||
        !user.isOutlaw ||
        user.clanId !== faction.id ||
        faction.leaderId !== user.userId
      )
        return errorResponse("Only the faction leader can relocate its Stronghold");
      const home = faction.village;
      if (home.type !== "STRONGHOLD")
        return errorResponse("Only Strongholds can relocate");
      if (home.strongholdRelocatedAt)
        return errorResponse("This Stronghold has already used its relocation");
      if (input.sector === home.sector || !isSectorAvailableForHideout(input.sector))
        return errorResponse("Choose a different, non-reserved sector on the globe");
      const destination = maps.get(input.sector);
      if (!destination)
        return errorResponse(
          "This sector has no published map. Choose another location",
        );
      if (
        structures.some(
          (structure) =>
            structure.hasPage !== 0 &&
            !isVillageStructurePlacementAllowed(destination, {
              x: structure.longitude,
              y: structure.latitude,
            }),
        )
      )
        return errorResponse(
          "The Stronghold's buildings do not fit in this sector. Choose another location",
        );
      try {
        // The joined write moves the home shrine and settlement under the same one-use,
        // membership, destination and war guards; unique sector keys arbitrate competing moves.
        const relocatedAt = new Date();
        const result = await retryOnDeadlock(() => {
          if (routes.length === 0)
            return relocateStronghold(
              ctx.drizzle,
              input,
              ctx.userId,
              home,
              relocatedAt,
              destination,
            );
          // A joined UPDATE evaluates the home's one-use guard after its first matching
          // route, so it cannot close every agreement. Hold the home write and route
          // closures together; path-guarded proposals and caravan preparations wait on it.
          return ctx.drizzle.transaction(async (tx) => {
            const moved = await relocateStronghold(
              tx,
              input,
              ctx.userId,
              home,
              relocatedAt,
              destination,
              true,
            );
            if (moved.rowsAffected)
              await closeTradeRoutes(tx, { villageId: home.id }, relocatedAt);
            return moved;
          });
        });
        if (!result.rowsAffected)
          return errorResponse(
            "Relocation unavailable: choose an unclaimed published sector, finish or cancel all caravans, and make sure your faction is not at war",
          );
      } catch (error) {
        if (!isMysqlDuplicateKeyError(error)) throw error;
        return errorResponse(
          "This sector has just been claimed. Choose another location",
        );
      }
      return {
        success: true,
        message: `Stronghold relocated to sector ${input.sector}`,
      };
    }),
  upgradeHideoutToStronghold: protectedProcedure
    .meta({ mcp: { description: "Restore a former Stronghold" } })
    .input(restoreStrongholdSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      const clanHideout = fetchedClan?.village;
      // Guards
      if (!fetchedClan) return errorResponse("Faction not found");
      if (!clanHideout) return errorResponse("Clan village not found");
      if (!user.isOutlaw)
        return errorResponse("Only outlaw factions can have strongholds");
      if (user.clanId !== input.clanId) return errorResponse("User not in clan");
      if (fetchedClan.leaderId !== user.userId) {
        return errorResponse("Not faction leader");
      }
      if (fetchedClan.village?.type !== "HIDEOUT") {
        return errorResponse("Must have a hideout first");
      }
      if (fetchedClan.members.length < FACTION_MIN_MEMBERS_FOR_STRONGHOLD) {
        return errorResponse("Need more faction members");
      }
      if (!clanHideout.wasDowngraded)
        return errorResponse(
          "New Stronghold upgrades are disabled; only former Strongholds can be restored",
        );
      if (fetchedClan.bank < STRONGHOLD_REESTABLISH_COST)
        return errorResponse(
          `Restoring a Stronghold costs ${STRONGHOLD_REESTABLISH_COST.toLocaleString()} Ryo`,
        );
      const guards = and(
        eq(clan.id, input.clanId),
        eq(clan.leaderId, user.userId),
        gte(clan.bank, STRONGHOLD_REESTABLISH_COST),
        eq(village.id, clanHideout.id),
        eq(village.type, "HIDEOUT"),
        eq(village.wasDowngraded, true),
        eq(village.kageId, user.userId),
        sql`(SELECT COUNT(*) FROM ${userData} WHERE ${userData.clanId} = ${fetchedClan.id} AND ${userData.isAi} = 0) >= ${FACTION_MIN_MEMBERS_FOR_STRONGHOLD}`,
      );
      // A joined write restores the guarded settlement and charges its owning faction
      // together; a duplicate request or changed balance cannot leave a partial payment.
      const lastMaintenancePaidAt = new Date();
      const result = await retryOnDeadlock(() =>
        executeResultForUpgradeHideoutToStronghold(
          ctx.drizzle,
          guards,
          lastMaintenancePaidAt,
        ),
      );
      if (result.rowsAffected === 0)
        return errorResponse(
          "Stronghold could not be restored; refresh the faction and check its balance and membership",
        );
      return {
        success: true,
        message: "Stronghold restored successfully",
        ...getUpgradeHideoutToStrongholdUserUpdate({
          fetchedClanId: fetchedClan.id,
          clanHideoutId: clanHideout.id,
          lastMaintenancePaidAt,
        }),
      };
    }),
  clanDonate: protectedProcedure
    .meta({
      mcp: { description: "Donate reputation to faction treasury" },
    })
    .input(
      z.object({
        reputationPoints: z.int().positive(),
        clanId: z.string(),
      }),
    )
    .output(userDeltaResponseSchema.extend({ clanDelta: clanDeltaSchema.optional() }))
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      // Guards
      if (!fetchedClan) return errorResponse("Faction not found");
      if (!user.isOutlaw) return errorResponse("Only outlaws can donate to faction");
      if (user.clanId !== input.clanId) return errorResponse("User not in faction");
      if (user.reputationPoints < input.reputationPoints) {
        return errorResponse("You do not have enough reputation points");
      }
      // Derived - donations stop at FACTION_REPUTATION_TREASURY_LIMIT; a treasury
      // already past the limit takes nothing rather than a negative donation.
      const repsCost = Math.max(
        0,
        Math.min(
          input.reputationPoints,
          FACTION_REPUTATION_TREASURY_LIMIT - fetchedClan.repTreasury,
        ),
      );
      if (repsCost === 0) {
        return {
          success: true,
          message: `${user.username} donated 0 reputation points to faction`,
          ...getUnchangedClanUserUpdate({ clanId: fetchedClan.id }),
        };
      }
      // Mutate
      const result = await executeResultForClanDonate(
        ctx.drizzle,
        repsCost,
        ctx,
        fetchedClan.id,
      );
      if (result.rowsAffected === 0) {
        return errorResponse(
          "Reputation points were not donated; refresh the faction and check your reputation points, membership and the treasury limit",
        );
      }
      const message = `${user.username} donated ${repsCost} reputation points to faction`;
      await insertActionLogForClanDonate(ctx.drizzle, ctx, message, fetchedClan);
      return {
        success: true,
        message,
        ...getClanDonationUserUpdate({
          user,
          repsCost,
          fetchedClanId: fetchedClan.id,
        }),
      };
    }),
  get: protectedProcedure
    .meta({ mcp: { description: "Get clan/faction details" } })
    .input(z.object({ clanId: z.string() }))
    .query(async ({ ctx, input }) => {
      // Query
      const [user, fetchedClan] = await Promise.all([
        findUserDataForGetClan(ctx.drizzle, ctx),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      // Guard
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      if (
        user.villageId === fetchedClan?.villageId ||
        fetchedClan?.id === user.clanId ||
        (fetchedClan?.hasHideout && user.isOutlaw)
      ) {
        return fetchedClan;
      }
      return null;
    }),
  getAll: protectedProcedure
    .meta({ mcp: { description: "Get all clans/factions in village" } })
    .input(z.object({ villageId: z.string(), isOutlaw: z.boolean() }))
    .query(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClans] = await Promise.all([
        findUserDataForGetAllClans(ctx.drizzle, ctx),
        fetchClans(ctx.drizzle, input.villageId, input.isOutlaw),
      ]);
      // Guard
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      if (user.villageId !== input.villageId) return null;
      return fetchedClans.map(({ memberCount, ...listed }) => ({
        ...listed,
        memberCount: Number(memberCount),
      }));
    }),
  getAllNames: protectedProcedure
    .meta({ mcp: { description: "Get all clan/faction names" } })
    .query(async ({ ctx }) => {
      return await listClanForGetAllNames(ctx.drizzle);
    }),
  getRequests: protectedProcedure
    .meta({ mcp: { description: "Get pending clan join requests" } })
    .input(clanGetRequestSchema)
    .query(async ({ ctx, input }) => {
      // Fetch
      const [user, requests] = await Promise.all([
        findUserDataForGetRequests(ctx.drizzle, ctx),
        fetchRequests(ctx.drizzle, ["CLAN"], 3600 * 12, [
          ctx.userId,
          input.clanLeaderId,
        ]),
      ]);
      // Early Return For Non Clan User
      if (!user) return [];
      if (!user.clanId) {
        return requests.filter(
          (r) => r.senderId === ctx.userId || r.receiverId === ctx.userId,
        );
      }
      // Authorize against the user's clan before exposing speculatively loaded requests.
      const fetchedClan = user.clan;
      // Guards
      if (!fetchedClan) {
        return [];
      }
      // Derived
      // Authorization: verify calling user is leader or co-leader
      if (!checkClanLeadership(user.userId, fetchedClan)) {
        return [];
      }
      // Bind to the caller's own clan; a cleared leader slot must not match empty ids.
      const leaderId = fetchedClan.leaderId;
      if (!leaderId) return [];
      return requests.filter(
        (r) => r.senderId === leaderId || r.receiverId === leaderId,
      );
    }),
  searchClans: protectedProcedure
    .meta({ mcp: { description: "Search clans/factions by name" } })
    .input(z.object({ name: z.string().trim() }))
    .query(async ({ ctx, input }) => {
      return listClanForSearchClans(ctx.drizzle, input);
    }),
  createRequest: protectedProcedure
    .meta({ mcp: { description: "Request to join clan/faction" } })
    .input(z.object({ clanId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan, activeWorldWar] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        findActiveWorldWar(ctx.drizzle),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      const locationLabel = user.isOutlaw ? "syndicate" : "village";
      // Guards
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (activeWorldWar && isOutlawFaction(fetchedClan, user)) {
        return errorResponse("You cannot join a faction during a World War");
      }
      if (!fetchedClan.leaderId) return errorResponse("No leader currently");
      if (user.clanId) return errorResponse(`Already in a ${groupLabel}`);
      if (
        !(
          user.villageId === fetchedClan.villageId ||
          (user.isOutlaw && fetchedClan.hasHideout)
        )
      ) {
        return errorResponse(`Wrong ${locationLabel}`);
      }
      if (!hasRequiredRank(user.rank, CLAN_RANK_REQUIREMENT)) {
        return errorResponse(`Rank must be at least ${CLAN_RANK_REQUIREMENT}`);
      }
      // Mutate
      const changed = await withWorldWarFreeze(
        ctx.drizzle,
        isOutlawFaction(fetchedClan, user) && fetchedClan.villageId,
        async (db) => {
          return insertRequest(db, user.userId, fetchedClan.leaderId, "CLAN");
        },
      );
      if (changed === null)
        return errorResponse(
          "This change is unavailable during a World War. Refresh and try again.",
        );
      // Asking to join is the story step; the leader decides when to accept.
      const questData = await recordOnboardingTask({
        client: ctx.drizzle,
        userId: user.userId,
        task: "join_clan",
        questData: user.questData,
      });
      deferPushToUsers(ctx.drizzle, [fetchedClan.leaderId], membershipUpdate("clan"));
      void pusher.trigger(fetchedClan.id, "event", {
        type: "userMessage",
        message: `${user.username} requested to join your ${user.isOutlaw ? "faction" : "clan"}`,
        route: `/clanhall`,
        routeText: `To ${user.isOutlaw ? "faction" : "clan"}`,
      });
      return {
        success: true,
        message: `User requested to join ${user.isOutlaw ? "faction" : "clan"}`,
        ...getOnboardingTaskUserUpdate(questData),
      };
    }),
  rejectRequest: protectedProcedure
    .meta({ mcp: { description: "Reject clan join request" } })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [request, user] = await Promise.all([
        fetchRequest(ctx.drizzle, input.id, "CLAN"),
        fetchUser(ctx.drizzle, ctx.userId),
      ]);
      // Derived
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Guards
      if (!user.clanId) return errorResponse(`Not in a ${groupLabel}`);
      // Secondary fetch using user's clanId (resilient to leader changes)
      const fetchedClan = await fetchClan(ctx.drizzle, user.clanId);
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (!checkClanLeadership(user.userId, fetchedClan)) {
        return errorResponse(
          `Only ${groupLabel} leader or co-leaders can reject requests`,
        );
      }
      if (request.receiverId !== fetchedClan.leaderId) {
        return errorResponse(`Request is not for your ${groupLabel}`);
      }
      if (request.status !== "PENDING") {
        return errorResponse("You can only reject pending requests");
      }
      const result = await updateRequestState(
        ctx.drizzle,
        input.id,
        "REJECTED",
        "CLAN",
        undefined,
        "PENDING",
      );
      if (!result.success) return result;
      void pusher.trigger(request.senderId, "event", { type: "clan" });
      deferPushToUsers(ctx.drizzle, [request.senderId], membershipUpdate("clan"));
      return result;
    }),
  cancelRequest: protectedProcedure
    .meta({ mcp: { description: "Cancel your clan join request" } })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const request = await fetchRequest(ctx.drizzle, input.id, "CLAN");
      if (request.senderId !== ctx.userId) {
        return errorResponse("You can only cancel requests created by you");
      }
      if (request.status !== "PENDING") {
        return errorResponse("You can only cancel pending requests");
      }
      return await updateRequestState(ctx.drizzle, input.id, "CANCELLED", "CLAN");
    }),
  acceptRequest: protectedProcedure
    .meta({ mcp: { description: "Accept clan join request" } })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch: the caller's clan follows their own membership, so leader changes are seen
      const [request, user, activeWorldWar] = await Promise.all([
        findClanRequestForAcceptRequest(ctx.drizzle, input.id),
        findCallerClanForAcceptRequest(ctx.drizzle, ctx.userId),
        findActiveWorldWar(ctx.drizzle),
      ]);
      if (!request) throw serverError("NOT_FOUND", "Request not found");
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      // Derived
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      const locationLabel = user.isOutlaw ? "syndicate" : "village";
      const fetchedClan = user.clan;
      const requester = request.sender;
      // Guards
      if (!user.clanId) return errorResponse(`Not in a ${groupLabel}`);
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (!requester) return errorResponse("Requester not found");
      if (activeWorldWar && isOutlawFaction(fetchedClan, user, requester)) {
        return errorResponse("Players cannot join a faction during a World War");
      }
      if (Number(fetchedClan.memberCount) >= CLAN_MAX_MEMBERS)
        return errorResponse(`${groupLabel} is full`);
      if (!checkClanLeadership(user.userId, fetchedClan)) {
        return errorResponse(
          `Only ${groupLabel} leader or co-leaders can accept requests`,
        );
      }
      if (request.receiverId !== fetchedClan.leaderId) {
        return errorResponse(`Request is not for your ${groupLabel}`);
      }
      if (request.status !== "PENDING") {
        return errorResponse("You can only accept pending requests");
      }
      if (requester.clanId) {
        return errorResponse(`Requester already in a ${groupLabel}`);
      }
      if (
        !(
          requester.villageId === fetchedClan.villageId ||
          (fetchedClan.hasHideout && requester.isOutlaw)
        )
      ) {
        return errorResponse(`!= ${locationLabel}`);
      }
      if (!hasRequiredRank(requester.rank, CLAN_RANK_REQUIREMENT)) {
        return errorResponse(`Rank must be at least ${CLAN_RANK_REQUIREMENT}`);
      }
      // Mutate: the request, the requester and the clan's capacity change together or not at all
      const accepted = await withWorldWarFreeze(
        ctx.drizzle,
        isOutlawFaction(fetchedClan, user, requester) && fetchedClan.villageId,
        async (db) => {
          return executeAcceptClanRequest(db, {
            requestId: request.id,
            leaderId: fetchedClan.leaderId,
            requesterId: requester.userId,
            clanId: fetchedClan.id,
            hideoutVillageId: fetchedClan.hasHideout ? fetchedClan.villageId : null,
          });
        },
      );
      if (accepted === null)
        return errorResponse(
          "This change is unavailable during a World War. Refresh and try again.",
        );
      if (accepted.rowsAffected !== 2) {
        return errorResponse(
          `The request changed or the ${groupLabel} is full. Refresh and try again`,
        );
      }
      if (fetchedClan.hasHideout)
        await syncStrongholdMembership(ctx.drizzle, fetchedClan.villageId);
      deferPushToUsers(ctx.drizzle, [request.senderId], membershipUpdate("clan"));
      void pusher.trigger(request.senderId, "event", {
        type: "userMessage",
        message: `You have been accepted to ${groupLabel}`,
        route: `/clanhall`,
        routeText: `To ${groupLabel}`,
      });
      // Create
      return { success: true, message: "Request accepted" };
    }),
  createClan: protectedProcedure
    .meta({ mcp: { description: "Create new clan/faction" } })
    .input(clanCreateSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [
        user,
        villageData,
        clans,
        clanWithName,
        villageWithName,
        moderationResult,
        activeWorldWar,
      ] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchVillage(ctx.drizzle, input.villageId),
        fetchClans(ctx.drizzle, input.villageId),
        fetchClanByName(ctx.drizzle, input.name),
        findVillageForCreateClan(ctx.drizzle, input),
        checkForBadWords(input.name),
        findActiveWorldWar(ctx.drizzle),
      ]);
      // Derived
      const villageId = villageData?.id;
      const structure = villageData?.structures.find((s) => s.route === "/clanhall");
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      const locationLabel = user.isOutlaw ? "syndicate" : "village";
      // Guards
      if (
        activeWorldWar &&
        isOutlawFaction({ villageId, village: villageData }, user)
      ) {
        return errorResponse("You cannot create a faction during a World War");
      }
      if (!villageData) return errorResponse(`${locationLabel} not found`);
      if (!structure) return errorResponse(`${groupLabel} hall not found`);
      if (clanWithName)
        return errorResponse("Clan name already exists, please pick another.");
      if (villageWithName) return errorResponse("Name taken by village/faction");
      if (villageId !== user.villageId) return errorResponse(`Wrong ${locationLabel}`);
      if (user.clanId) return errorResponse(`Already in a ${groupLabel}`);
      if (user.isAi) return errorResponse("AI cannot be leader");
      if (user.money < CLAN_CREATE_RYO_COST) return errorResponse("Not enough ryo");
      if (
        clans.length >
        getEffectiveStructureLevel(structure) * CLANS_PER_STRUCTURE_LEVEL
      ) {
        return errorResponse(`Max ${user.isOutlaw ? "factions" : "clans"} reached`);
      }
      if (user.villagePrestige < CLAN_CREATE_PRESTIGE_REQUIREMENT) {
        return errorResponse(
          user.isOutlaw ? "Not enough notoriety" : "Not enough prestige",
        );
      }
      if (!hasRequiredRank(user.rank, CLAN_RANK_REQUIREMENT)) {
        return errorResponse("Rank too low");
      }
      if (!moderationResult.success) return moderationResult;
      // Reduce money
      const clanId = nanoid();
      const performed = await withWorldWarFreeze(
        ctx.drizzle,
        isOutlawFaction({ villageId, village: villageData }, user) && villageId,
        async (db) => {
          const result = await updateUserDataForCreateClan(db, clanId, user);
          if (result.rowsAffected === 0) {
            return errorResponse(`Already in a ${groupLabel} or not enough ryo`);
          }
          // Mutate
          await insertClanForCreateClan(db, clanId, villageData, input, user);
          return true;
        },
      );
      if (performed === null)
        return errorResponse(
          "This change is unavailable during a World War. Refresh and try again.",
        );
      if (performed !== true) return performed;
      // Create
      return {
        success: true,
        message: `${groupLabel} created`,
      };
    }),
  editClan: protectedProcedure
    .meta({ mcp: { description: "Edit clan/faction name and image" } })
    .input(factionEditSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan, clanWithName, image, moderationResult] =
        await Promise.all([
          fetchUser(ctx.drizzle, ctx.userId),
          fetchClan(ctx.drizzle, input.clanId),
          fetchClanByName(ctx.drizzle, input.name),
          findHistoricalAvatarByImage(ctx.drizzle, input),
          checkForBadWords(input.name),
        ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      const locationLabel = user.isOutlaw ? "syndicate" : "village";
      // Guards
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (!image) return errorResponse("Image not found");
      if (!image.avatar) return errorResponse("Image not found");
      if (clanWithName && clanWithName.id !== fetchedClan.id) {
        return errorResponse("Clan name already exists");
      }
      if (fetchedClan.leaderId !== user.userId)
        return errorResponse(`Not ${groupLabel} leader`);
      if (fetchedClan.villageId !== user.villageId)
        return errorResponse(`!= ${locationLabel}`);
      if (user.clanId !== fetchedClan.id) return errorResponse(`Wrong ${groupLabel}`);
      if (input.name !== fetchedClan.name) {
        const validated = strictClanNameField.safeParse(input.name);
        if (!validated.success) {
          return errorResponse(
            validated.error.issues[0]?.message ?? "Invalid clan name",
          );
        }
        if (!moderationResult.success) return moderationResult;
      }
      // Short-circuit no-op submits so PlanetScale's rowsAffected=0 on
      // unchanged UPDATE isn't misread as a concurrent-rename conflict.
      if (input.name === fetchedClan.name && image.avatar === fetchedClan.image) {
        return { success: true, message: `${groupLabel} unchanged` };
      }
      // Mutate (CAS on current name to avoid clobbering a concurrent rename)
      const result = await updateClanForEditClan(
        ctx.drizzle,
        input,
        { avatar: image.avatar },
        fetchedClan,
      );
      if (result.rowsAffected === 0) {
        return errorResponse(`${groupLabel} was modified, please try again`);
      }
      // Create
      return { success: true, message: `${groupLabel} updated` };
    }),
  editClanColor: protectedProcedure
    .meta({ mcp: { description: "Change faction color" } })
    .input(factionColorEditSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";

      // Guards
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (fetchedClan.leaderId !== user.userId)
        return errorResponse(`Not ${groupLabel} leader`);
      if (!user.isOutlaw) return errorResponse(`Only factions can set colors`);
      if (user.clanId !== fetchedClan.id) return errorResponse(`Wrong ${groupLabel}`);
      if (!fetchedClan.hasHideout)
        return errorResponse(`${groupLabel} needs a hideout to change colors`);
      if (user.reputationPoints < CLAN_COLOR_CHANGE_REP_COST)
        return errorResponse(`Not enough reputation points`);

      // Mutate - deduct reputation points from the user
      const result = await updateUserDataForEditClanColor(ctx.drizzle, user);

      if (result.rowsAffected === 0) {
        return errorResponse("Failed to deduct reputation points");
      }

      // Create a log entry for the color change
      const [, colorResult] = await Promise.all([
        insertActionLogForEditClanColor(
          ctx.drizzle,
          ctx,
          groupLabel,
          input,
          fetchedClan,
          user,
        ),
        updateVillageForEditClanColor(ctx.drizzle, input, fetchedClan),
      ]);

      // Create
      return {
        success: true,
        ...getEditClanColorUserUpdate({
          user,
          colorResultRowsAffected: colorResult.rowsAffected,
          fetchedClanVillageId: fetchedClan.villageId,
          inputColor: input.color,
          fetchedClanId: fetchedClan.id,
        }),

        message: `${groupLabel} color updated`,
      };
    }),
  promoteMember: protectedProcedure
    .meta({ mcp: { description: "Promote clan member to leadership" } })
    .input(z.object({ clanId: z.string(), memberId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan, otherMember, activeWorldWar] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        input.memberId !== ctx.userId
          ? findUserById(ctx.drizzle, input.memberId)
          : undefined,
        findActiveWorldWar(ctx.drizzle),
      ]);
      const member = input.memberId === ctx.userId ? user : otherMember;
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      // Derived
      const isLeader = user.userId === fetchedClan?.leaderId;
      const isColeader = checkCoLeader(user.userId, fetchedClan);
      const isMemberAssassin = checkAssassin(input.memberId, fetchedClan);
      const isMemberColeader = checkCoLeader(input.memberId, fetchedClan);
      const canEdit = canEditClans(user.role);
      const isMemberLeader = input.memberId === fetchedClan?.leaderId;
      const hadHideout = ["HIDEOUT", "STRONGHOLD"].includes(
        fetchedClan.village?.type ?? "",
      );
      // Guards
      if (!member) return errorResponse("Member not found");
      const isMemberToAssassinPromotion =
        !isMemberLeader && !isMemberColeader && member.isOutlaw && !isMemberAssassin;
      if (
        activeWorldWar &&
        isOutlawFaction(fetchedClan, member) &&
        !isMemberToAssassinPromotion
      ) {
        return errorResponse(
          "You cannot change faction leaders or co-leaders during a World War",
        );
      }
      if (member.userId === user.userId) return errorResponse("Not yourself");
      if (isMemberLeader)
        return errorResponse(`${groupLabel} leader cannot be promoted`);
      if (!isLeader && !isColeader && !canEdit)
        return errorResponse(`Only ${groupLabel} leaders can promote`);
      if (isMemberColeader && !isLeader && !canEdit)
        return errorResponse(`Only for ${groupLabel} leader`);
      if (member.clanId !== fetchedClan.id)
        return errorResponse(`Not in ${groupLabel}`);
      if (!hasRequiredRank(member.rank, CLAN_RANK_REQUIREMENT))
        return errorResponse("Leader rank too low");
      // Derived
      // Slots held by players who are no longer members count as free
      const memberIds = new Set(fetchedClan.members.map((m) => m.userId));
      const isSlotTaken = (k: (typeof CLAN_ASSASSIN_SLOTS)[number]) => {
        const holder = fetchedClan[k];
        return !!holder && memberIds.has(holder);
      };
      const currentAssassins = CLAN_ASSASSIN_SLOTS.filter(isSlotTaken).length;
      // Userdata to update
      let updateData = null;
      // If member is a co-leader and the user is either a leader or has canEdit, promote them to leader
      if (isMemberColeader && (isLeader || canEdit)) {
        // The old leader takes over the promoted co-leader's slot
        const swap = (slot: string | null) =>
          slot === input.memberId ? fetchedClan.leaderId : slot;
        updateData = {
          leaderId: input.memberId,
          coLeader1: swap(fetchedClan.coLeader1),
          coLeader2: swap(fetchedClan.coLeader2),
          coLeader3: swap(fetchedClan.coLeader3),
        };
      }
      // If member is NOT a co-leader, allow promotion to co-leader instead
      else if (!isMemberColeader) {
        if (member.isOutlaw && !isMemberAssassin) {
          if (currentAssassins >= ASSASSIN_MAX_PER_FACTION) {
            return errorResponse(
              `Maximum ${ASSASSIN_MAX_PER_FACTION} assassins allowed`,
            );
          }
          const slotKey = CLAN_ASSASSIN_SLOTS.find((k) => !isSlotTaken(k));
          if (!slotKey) {
            return errorResponse(`No more assassin slots available in ${groupLabel}`);
          }
          updateData = { [slotKey]: input.memberId };
        } else {
          if (!fetchedClan.coLeader1) updateData = { coLeader1: input.memberId };
          else if (!fetchedClan.coLeader2) updateData = { coLeader2: input.memberId };
          else if (!fetchedClan.coLeader3) updateData = { coLeader3: input.memberId };
          else
            return errorResponse(`No more co-leader slots available in ${groupLabel}`);
        }
      }
      // If the member is already a co-leader but the user isn't a leader or can't edit, deny the promotion attempt
      else {
        return errorResponse(
          `Only ${groupLabel} leader or canEdit users can promote to leader`,
        );
      }
      // Mutate
      const changed = await withWorldWarFreeze(
        ctx.drizzle,
        isOutlawFaction(fetchedClan, member) &&
          !isMemberToAssassinPromotion &&
          fetchedClan.villageId,
        async (db) => {
          await updateClanForPromoteMember(db, updateData, fetchedClan);
          if (isMemberColeader && hadHideout) {
            await setClanVillageKage(db, input.memberId, fetchedClan.villageId);
          }
          return true;
        },
      );
      if (changed === null)
        return errorResponse(
          "This change is unavailable during a World War. Refresh and try again.",
        );
      // Create
      return {
        success: true,
        message: "Member promoted",
        ...getPromoteMemberUserUpdate({
          userClanId: user.clanId,
          fetchedClanId: fetchedClan.id,
          updateData,
          isMemberColeader,
          hadHideout,
          userVillageId: user.villageId,
          fetchedClanVillageId: fetchedClan.villageId,
          inputMemberId: input.memberId,
        }),
      };
    }),
  demoteMember: protectedProcedure
    .meta({ mcp: { description: "Demote clan member from leadership" } })
    .input(z.object({ clanId: z.string(), memberId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, clanData, otherMember, activeWorldWar] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        input.memberId !== ctx.userId
          ? findUserById(ctx.drizzle, input.memberId)
          : undefined,
        findActiveWorldWar(ctx.drizzle),
      ]);
      const member = input.memberId === ctx.userId ? user : otherMember;
      // Derived
      const isLeader = user.userId === clanData?.leaderId;
      const isColeader = checkCoLeader(user.userId, clanData);
      const isMemberLeader = input.memberId === clanData?.leaderId;
      const isMemberColeader = checkCoLeader(input.memberId, clanData);
      const canEdit = canEditClans(user.role);
      const isYourself = ctx.userId === input.memberId;
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Guards
      if (!clanData) return errorResponse(`${groupLabel} not found`);
      if (!member) return errorResponse("Member not found");
      if (
        activeWorldWar &&
        isOutlawFaction(clanData, member) &&
        (isMemberLeader || isMemberColeader)
      ) {
        return errorResponse(
          "You cannot change faction leaders or co-leaders during a World War",
        );
      }
      if (!isLeader && !isColeader && !canEdit) return errorResponse(`Not allowed`);
      if (isMemberLeader)
        return errorResponse(`New ${groupLabel} leader must be promoted first`);
      if (member.clanId !== clanData.id) return errorResponse(`Not in ${groupLabel}`);
      if (isMemberColeader && !isLeader && !canEdit && !isYourself) {
        return errorResponse(`Only ${groupLabel} leader can demote`);
      }
      const assasinField = CLAN_ASSASSIN_SLOTS.find(
        (k) => clanData[k] === member.userId,
      );
      const updateData = {
        coLeader1: clanData.coLeader1 === member.userId ? null : clanData.coLeader1,
        coLeader2: clanData.coLeader2 === member.userId ? null : clanData.coLeader2,
        coLeader3: clanData.coLeader3 === member.userId ? null : clanData.coLeader3,
        ...(assasinField ? { [assasinField]: null } : {}),
      };
      // Mutate
      const changed = await withWorldWarFreeze(
        ctx.drizzle,
        isOutlawFaction(clanData, member) && isMemberColeader && clanData.villageId,
        async (db) => {
          return updateClanForDemoteMember(db, updateData, clanData);
        },
      );
      if (changed === null)
        return errorResponse(
          "This change is unavailable during a World War. Refresh and try again.",
        );
      // Create
      return {
        success: true,
        message: "Member demoted",
        ...getDemoteMemberUserUpdate({
          userClanId: user.clanId,
          clanDataId: clanData.id,
          updateData,
        }),
      };
    }),
  kickMember: protectedProcedure
    .meta({ mcp: { description: "Kick member from clan" } })
    .input(z.object({ clanId: z.string(), memberId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan, otherMember, settings, activeWorldWar] =
        await Promise.all([
          input.memberId === ctx.userId
            ? findMembershipUserCache(ctx.drizzle, ctx.userId)
            : fetchUser(ctx.drizzle, ctx.userId),
          fetchClan(ctx.drizzle, input.clanId),
          input.memberId !== ctx.userId
            ? findUserById(ctx.drizzle, input.memberId)
            : undefined,
          input.memberId === ctx.userId ? fetchAllGameSettings(ctx.drizzle) : undefined,
          findActiveWorldWar(ctx.drizzle),
        ]);
      const member = input.memberId === ctx.userId ? user : otherMember;
      if (!user) return errorResponse("User not found");
      // Derived
      const isLeader = user.userId === fetchedClan?.leaderId;
      const isColeader = checkCoLeader(user.userId, fetchedClan);
      const isMemberColeader = checkCoLeader(input.memberId, fetchedClan);
      const isMemberLeader = input.memberId === fetchedClan?.leaderId;
      const canEdit = canEditClans(user.role);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Guards
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (!member) return errorResponse("Member not found");
      if (activeWorldWar && isOutlawFaction(fetchedClan, user, member)) {
        return errorResponse(
          "You cannot kick members from your faction during a World War",
        );
      }
      if (isMemberLeader && !canEdit)
        return errorResponse(`Cannot kick ${groupLabel} leader`);
      if (fetchedClan.villageId !== user.villageId)
        return errorResponse(user.isOutlaw ? "!= syndicate" : "!= village");
      if (!isLeader && !isColeader && !canEdit) return errorResponse("Not allowed");
      if (!isLeader && isMemberColeader && !canEdit)
        return errorResponse(`Only ${groupLabel} leader can kick`);
      // Mutate
      const protectFaction = isOutlawFaction(fetchedClan, member);
      const membership = await withWorldWarFreeze(
        ctx.drizzle,
        protectFaction && fetchedClan.villageId,
        (db) =>
          removeFromClan(
            db,
            fetchedClan,
            member,
            [`Kicked by ${user.username}`],
            undefined,
            protectFaction,
          ),
      );
      if (membership === null)
        return errorResponse("Membership changed. Please try again.");
      // Create
      return {
        success: true,
        message: "Member kicked",
        ...getKickMemberUserUpdate({
          fetchedClanVillageType: fetchedClan.village?.type,
          memberUserId: member.userId,
          ctxUserId: ctx.userId,
          user,
          settings,
          fetchedClanId: fetchedClan.id,
          membership,
        }),
      };
    }),
  leaveClan: protectedProcedure
    .meta({ mcp: { description: "Leave current clan/faction" } })
    .input(z.object({ clanId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      let [user, fetchedClan, settings, activeWorldWar] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        fetchAllGameSettings(ctx.drizzle),
        findActiveWorldWar(ctx.drizzle),
      ]);
      const groupLabel = user?.isOutlaw ? "faction" : "clan";
      const locationLabel = user?.isOutlaw ? "syndicate" : "village";
      // Guards
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (!user.clanId) return errorResponse(`Not in a ${groupLabel}`);
      if (activeWorldWar && isOutlawFaction(fetchedClan, user)) {
        return errorResponse("You cannot leave your faction during a World War");
      }
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (user.clanId !== fetchedClan.id) return errorResponse(`Wrong ${groupLabel}`);
      if (user.villageId !== fetchedClan.villageId) {
        return errorResponse(`Wrong ${locationLabel}`);
      }
      // Derived
      const protectFaction = isOutlawFaction(fetchedClan, user);
      const membership = await withWorldWarFreeze(
        ctx.drizzle,
        protectFaction && fetchedClan.villageId,
        (db) =>
          removeFromClan(
            db,
            fetchedClan,
            user,
            [`Left ${groupLabel} on own accord`],
            readiness,
            protectFaction,
          ),
      );
      if (membership === null)
        return errorResponse("Your status changed. Please try leaving again.");
      // Create
      return actionReadinessResponse(
        {
          success: true,
          message: `User left ${groupLabel}`,
          ...getLeaveClanUserUpdate({ user, settings }),
        },
        readiness,
        ctx.drizzle,
      );
    }),
  upsertNotice: protectedProcedure
    .meta({ mcp: { description: "Update clan notice/order" } })
    .input(z.object({ content: z.string(), clanId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Derived
      const leaderLike = checkClanLeadership(ctx.userId, fetchedClan);
      // Guards
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (user.isBanned) return errorResponse("User is banned");
      if (user.isSilenced) return errorResponse("User is silenced");
      if (!leaderLike) return errorResponse(`Not in ${groupLabel} leadership`);
      // Update
      return updateNindo(
        ctx.drizzle,
        fetchedClan.leaderOrderId,
        input.content,
        "clanOrder",
      );
    }),
  fightLeader: protectedProcedure
    .meta({
      mcp: { description: "Challenge clan leader for leadership" },
    })
    .input(z.object({ clanId: z.string(), villageId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      let [user, clanData, village, settings, activeWorldWar] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        fetchVillage(ctx.drizzle, input.villageId),
        fetchAllGameSettings(ctx.drizzle),
        findActiveWorldWar(ctx.drizzle),
      ]);
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      const locationLabel = user.isOutlaw ? "syndicate" : "village";
      // Guards
      if (!village)
        return errorResponse(
          user.isOutlaw ? "Syndicate not found" : "Village not found",
        );
      if (!user.clanId)
        return errorResponse(`Must be within the ${groupLabel} to challenge`);
      if (!clanData) return errorResponse(`${groupLabel} not found`);
      if (
        activeWorldWar &&
        isOutlawFaction(
          {
            villageId: clanData.villageId,
            hasHideout: clanData.hasHideout,
            village: clanData.village ?? village,
          },
          user,
        )
      ) {
        return errorResponse(
          "You cannot challenge faction leadership during a World War",
        );
      }
      if (user.villageId !== village.id) return errorResponse(`Wrong ${locationLabel}`);
      if (clanData.id !== user.clanId) return errorResponse(`Wrong ${groupLabel}`);
      if (!hasRequiredRank(user.rank, CLAN_RANK_REQUIREMENT)) {
        return errorResponse("Rank too low");
      }
      // Start the battle
      return await initiateBattle(
        {
          userIds: [ctx.userId],
          actionReadiness: readiness,
          actionUserId: ctx.userId,
          targetIds: [clanData.leaderId],
          client: ctx.drizzle,
          biome: "arena",
        },
        "CLAN_CHALLENGE",
      );
    }),
  /** Convert spendable clan points into banked ryo for current clan leadership. */
  convertPointsToRyo: protectedProcedure
    .meta({ mcp: { description: "Convert clan points into clan bank ryo" } })
    .input(clanPointConversionSchema)
    .output(userDeltaResponseSchema.extend({ clanDelta: clanDeltaSchema.optional() }))
    .mutation(async ({ ctx, input }) => {
      const [user, fetchedClan] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      if (!fetchedClan) return errorResponse("Clan not found");
      if (user.isBanned) return errorResponse("You are banned");
      if (
        user.clanId !== fetchedClan.id ||
        !checkClanLeadership(ctx.userId, fetchedClan)
      ) {
        return errorResponse("Only clan leaders and co-leaders can convert points");
      }
      const ryo = input.points * CLAN_POINT_RYO_RATE;
      // Recheck both balance and leadership in the write so stale reads cannot spend
      // points twice or authorize a leader whose appointment has been revoked.
      const converted = await updateClanForConvertPointsToRyo(
        ctx.drizzle,
        input,
        ryo,
        ctx,
      );
      if (converted.rowsAffected !== 1)
        return errorResponse("Not enough clan points or leadership changed");
      return {
        success: true,
        ...getConvertPointsToRyoUserUpdate({
          fetchedClanId: fetchedClan.id,
          inputPoints: input.points,
          ryo,
        }),
        message: `Converted ${input.points.toLocaleString()} clan points to ${ryo.toLocaleString()} ryo in the clan bank`,
      };
    }),
  toBank: protectedProcedure
    .meta({ mcp: { description: "Deposit ryo to clan bank" } })
    .input(clanBankDepositSchema)
    .output(userDeltaResponseSchema.extend({ clanDelta: clanDeltaSchema.optional() }))
    .mutation(async ({ ctx, input }) => {
      const [user, fetchedClan] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      if (user.money < input.amount) return errorResponse("Not enough money in pocket");
      if (user.isBanned) return errorResponse("You are banned");
      if (!user.clanId) return errorResponse("Not in a clan");
      if (fetchedClan?.id !== user.clanId) return errorResponse("Not in the clan");
      const needsUserRefresh = hasEnergyQueue(user);
      if (input.amount === 0) {
        return {
          success: true,
          message: "Successfully deposited 0 ryo",
          ...getUnchangedClanUserUpdate({ clanId: fetchedClan.id }),
        };
      }
      const result = await executeResultForToBank(ctx.drizzle, input, ctx);
      if (result.rowsAffected === 0) {
        return errorResponse(
          "Ryo was not deposited; refresh the clan and check your pocket and membership",
        );
      }
      return {
        success: true,
        message: `Successfully deposited ${input.amount} ryo`,
        ...getToBankUserUpdate({
          needsUserRefresh,
          inputAmount: input.amount,
          fetchedClanId: fetchedClan.id,
        }),
      };
    }),
  purchaseBoost: protectedProcedure
    .meta({ mcp: { description: "Purchase clan stat boost" } })
    .input(z.object({ clanId: z.string(), boostType: clanBoostTypeSchema }))
    .output(baseServerResponse.extend({ clanDelta: clanDeltaSchema.optional() }))
    .mutation(async ({ ctx, input }) => {
      const config = CLAN_BOOST_CONFIG[input.boostType];
      // Query
      const [user, clanData] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Derived
      const leaderLike = checkClanLeadership(ctx.userId, clanData);
      // Convert stored percentage to actual level (e.g., 10% -> level 5)
      const currentBoost = clanData?.[input.boostType] ?? 0;
      const currentLevel = getClanBoostLevel(currentBoost);
      const cost = getClanBoostCost(input.boostType, currentBoost);
      // Guard
      if (!clanData) return errorResponse(`${groupLabel} not found`);
      if (config.villageOnly && user.isOutlaw) {
        return errorResponse("Only available for village clans");
      }
      if (user.clanId !== clanData.id) {
        return errorResponse(`Not in the ${groupLabel}`);
      }
      if (!leaderLike) {
        return errorResponse(`Not in ${groupLabel} leadership`);
      }
      if (clanData.bank < cost) {
        return errorResponse(`Not enough Ryo in ${groupLabel} bank`);
      }
      if (currentLevel >= CLAN_BOOST_MAX_LEVEL) {
        return errorResponse(`Max ${config.label.toLowerCase()} reached`);
      }
      // Mutate - deduct from clan bank (Ryo) and increment boost
      const result = await updateClanForPurchaseBoost(
        ctx.drizzle,
        input,
        cost,
        clanData,
        currentBoost,
      );
      if (result.rowsAffected === 0) {
        return errorResponse(
          `The ${groupLabel} balance or boost changed; refresh and try again`,
        );
      }
      return {
        success: true,
        message: `${config.label} purchased`,
        ...getPurchaseBoostClanUpdate({
          clanId: clanData.id,
          boostType: input.boostType,
          cost,
        }),
      };
    }),
  nominateElder: protectedProcedure
    .meta({
      mcp: { description: "Nominate clan member for village elder" },
    })
    .input(z.object({ clanId: z.string(), nomineeId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, clanData, nominee] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        findUserById(ctx.drizzle, input.nomineeId),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Derived
      const leaderLike = checkClanLeadership(ctx.userId, clanData);
      // Guard
      if (!clanData) return errorResponse(`${groupLabel} not found`);
      if (!nominee) return errorResponse("Nominee not found");
      if (user.clanId !== clanData.id) return errorResponse(`Not in the ${groupLabel}`);
      if (!leaderLike) return errorResponse(`Not in ${groupLabel} leadership`);
      if (nominee.clanId !== clanData.id) {
        return errorResponse(`Nominee must be a ${groupLabel} member`);
      }
      if (!hasRequiredRank(nominee.rank, "JONIN")) {
        return errorResponse("Nominee must be at least Jonin rank");
      }
      if (nominee.villageId !== clanData.villageId) {
        return errorResponse("Nominee must be in the same village");
      }
      if (nominee.anbuId) {
        return errorResponse("ANBU members cannot be nominated as elders");
      }
      // Date validation - nominations open only within the monthly window (UTC)
      const now = new Date();
      const dayOfMonth = now.getUTCDate();
      if (
        dayOfMonth < ELDER_NOMINATION_CUTOFF_DAY ||
        dayOfMonth > ELDER_NOMINATION_DEADLINE_DAY
      ) {
        return errorResponse(
          `Elder nominations are only open from the ${ELDER_NOMINATION_CUTOFF_DAY}th to the ${ELDER_NOMINATION_DEADLINE_DAY}th of each month`,
        );
      }
      // Eligibility validation - clan must rank as an elder candidate (cutoff snapshot or live fallback)
      const currentMonth = now.getUTCMonth() + 1;
      const currentYear = now.getUTCFullYear();
      const hasCutoffSnapshot =
        clanData.elderCutoffMonth === currentMonth &&
        clanData.elderCutoffYear === currentYear;
      if (!hasCutoffSnapshot) {
        // Fallback: calculate live eligibility if cutoff snapshot is missing
        const villageClans = await listClanForNominateElder(ctx.drizzle, clanData);
        if (
          !isElderCandidateWithoutCutoff(
            villageClans,
            clanData.id,
            currentMonth,
            currentYear,
          )
        ) {
          return errorResponse(
            `Your clan is not eligible for elder nomination this month (not in top ${KAGE_MAX_ELDERS} by activity points)`,
          );
        }
      }
      // Mutate
      await updateClanForNominateElder(ctx.drizzle, input, clanData);
      return { success: true, message: `${nominee.username} nominated as elder` };
    }),
  getClanBattles: protectedProcedure
    .meta({ mcp: { description: "Get clan battle history" } })
    .input(z.object({ clanId: z.string() }))
    .query(async ({ ctx, input }) => {
      return await fetchClanBattles(ctx.drizzle, input.clanId);
    }),
  challengeClan: protectedProcedure
    .meta({ mcp: { description: "Challenge another clan to battle" } })
    .input(z.object({ challengerClanId: z.string(), targetClanId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      let [user, challenger, defender, queries, settings] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.challengerClanId),
        fetchClan(ctx.drizzle, input.targetClanId),
        fetchActiveUserMpvpBattles(ctx.drizzle, ctx.userId),
        fetchAllGameSettings(ctx.drizzle),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Derived
      const leaderLike = checkClanLeadership(ctx.userId, challenger);
      // Guards
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (!challenger) return errorResponse("Challenger not found");
      if (!defender) return errorResponse("Defender not found");
      if (challenger.id === defender.id) return errorResponse("Cannot challenge self");
      if (!leaderLike) return errorResponse(`Not in ${groupLabel} leadership`);
      if (queries.length > 0) return errorResponse("Already in queue");
      if (user.clanId !== challenger.id)
        return errorResponse(`Not in ${groupLabel} clan`);
      // Wait for retained clan memberships and claimed ranked owners to finish cleanup.
      const clanBattleId = nanoid();
      const entryId = nanoid();
      const result = await retryOnDeadlock(() =>
        updateUserDataForChallengeClan(ctx.drizzle, user, readiness),
      );
      if (result.rowsAffected === 0)
        return errorResponse(
          `Queue changed or a previous ${groupLabel} battle still needs deletion; refresh and try again`,
        );
      // Settle both writes before compensation so a late insert cannot recreate the lobby.
      const inserted = await Promise.allSettled([
        insertMpvpBattleQueueForChallengeClan(
          ctx.drizzle,
          clanBattleId,
          challenger,
          defender,
        ),
        insertMpvpBattleUserForJoinClanBattle(
          ctx.drizzle,
          entryId,
          user,
          { clanBattleId },
          "ATTACKER",
          0,
        ),
      ]);
      const failedInsert = inserted.find((result) => result.status === "rejected");
      // Cleanup can release the status claim before the parallel membership insert.
      // Verify the published owner before announcing the challenge.
      if (
        failedInsert ||
        !(await hasClanBattleJoin(ctx.drizzle, clanBattleId, user.userId, entryId))
      ) {
        const deleted = await deleteClanBattle(ctx.drizzle, {
          id: clanBattleId,
          battleId: null,
        });
        // A failed member insert leaves no row for lobby deletion to find and release.
        const wake =
          !deleted || failedInsert
            ? await undoClanBattleJoin(ctx.drizzle, user.userId, entryId)
            : undefined;
        if (failedInsert && !isMysqlDuplicateKeyError(failedInsert.reason))
          throw failedInsert.reason;
        return actionReadinessResponse(
          errorResponse(
            "Clan battle was deleted or queue changed during challenge; refresh and try again",
          ),
          readiness,
          ctx.drizzle,
          wake && wake.rowsAffected > 0 ? { status: "AWAKE" } : null,
        );
      }
      // Notify all clan members of both clans
      after(() =>
        pusher.trigger(
          [
            ...challenger.members.map((m) => m.userId),
            ...defender.members.map((m) => m.userId),
          ],
          "event",
          {
            type: "userMessage",
            message: `${challenger.name} ${groupLabel} has challenged ${defender.name} to a ${groupLabel} battle.`,
            route: "/clanhall",
            routeText: `To ${groupLabel} Hall`,
          },
        ),
      );
      return actionReadinessResponse(
        {
          success: true,
          message: `${groupLabel} challenge initiated`,
          ...getJoinClanBattleUserUpdate(),
        },
        readiness,
        ctx.drizzle,
      );
    }),
  joinClanBattle: protectedProcedure
    .meta({ mcp: { description: "Join ongoing clan battle queue" } })
    .input(clanBattleIdSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      let [user, clanBattleData, queries, settings] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchClanBattle(ctx.drizzle, input.clanBattleId),
        fetchActiveUserMpvpBattles(ctx.drizzle, ctx.userId),
        fetchAllGameSettings(ctx.drizzle),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Guards
      if (!clanBattleData) return errorResponse(`${groupLabel} battle not found`);
      if (clanBattleData.battleId)
        return errorResponse(`${groupLabel} battle already started`);
      if (!user.clanId) return errorResponse(`Not in a ${groupLabel}`);
      const readiness = prepareActionReadiness(user, settings);
      if (readiness.error) return errorResponse(readiness.error);
      user = readiness.user;
      if (queries.length > 0) return errorResponse("Already in queue");
      if (
        clanBattleData.attackerEntityId !== user.clanId &&
        clanBattleData.defenderEntityId !== user.clanId
      ) {
        return errorResponse("Not in the clan battle");
      }
      // Derive side based on clan membership
      const side =
        clanBattleData.attackerEntityId === user.clanId ? "ATTACKER" : "DEFENDER";

      // Find available slots for this side
      const existingSlots = clanBattleData.queue
        .filter((q) => q.side === side)
        .map((q) => q.slot)
        .filter((s): s is number => s !== null);

      // Find first available slot (0-based) - clan battles have no max limit like shrine battles
      let availableSlot = 0;
      while (existingSlots.includes(availableSlot)) {
        availableSlot++;
      }

      // Wait for retained clan memberships and claimed ranked owners to finish cleanup.
      const result = await retryOnDeadlock(() =>
        updateUserDataForChallengeClan(ctx.drizzle, user, readiness),
      );
      if (result.rowsAffected === 0)
        return errorResponse(
          `Queue changed or a previous ${groupLabel} battle still needs deletion; refresh and try again`,
        );

      const entryId = nanoid();
      // This reversible membership write may race a start/delete. Revalidate afterward
      // and remove only our own entry, without locking a missing row or another combat.
      try {
        await insertMpvpBattleUserForJoinClanBattle(
          ctx.drizzle,
          entryId,
          user,
          input,
          side,
          availableSlot,
        );
        if (
          !(await hasClanBattleJoin(
            ctx.drizzle,
            input.clanBattleId,
            user.userId,
            entryId,
          ))
        ) {
          const wake = await undoClanBattleJoin(ctx.drizzle, user.userId, entryId);
          return actionReadinessResponse(
            errorResponse(
              "Battle started, was deleted, or queue changed; refresh and try again",
            ),
            readiness,
            ctx.drizzle,
            wake.rowsAffected > 0 ? { status: "AWAKE" } : null,
          );
        }
      } catch (error) {
        const wake = await undoClanBattleJoin(ctx.drizzle, user.userId, entryId);
        if (!isMysqlDuplicateKeyError(error)) throw error;
        return actionReadinessResponse(
          errorResponse("Slot was taken. Please try again."),
          readiness,
          ctx.drizzle,
          wake.rowsAffected > 0 ? { status: "AWAKE" } : null,
        );
      }
      return actionReadinessResponse(
        {
          success: true,
          message: `Joined ${groupLabel} battle`,
          ...getJoinClanBattleUserUpdate(),
        },
        readiness,
        ctx.drizzle,
      );
    }),
  leaveClanBattle: protectedProcedure
    .meta({ mcp: { description: "Leave clan battle queue" } })
    .input(clanBattleIdSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, clanBattleData] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClanBattle(ctx.drizzle, input.clanBattleId),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Derived
      const queued = clanBattleData?.queue.some((q) => q.userId === user.userId);
      const battleId = input.clanBattleId;
      // Guards
      if (!clanBattleData) return errorResponse(`${groupLabel} battle not found`);
      if (user.status !== "QUEUED") return errorResponse(`Not queued in ${battleId}`);
      if (!queued) return errorResponse("Not in the queue");
      // Mutation
      const woke = await removeFromClanBattle(
        ctx.drizzle,
        clanBattleData.queue,
        input.clanBattleId,
        ctx.userId,
      );
      return {
        success: true,
        message: `Left ${groupLabel} battle`,
        ...getLeaveClanBattleUserUpdate({ wokeRowsAffected: woke?.rowsAffected }),
      };
    }),
  kickFromClanBattle: protectedProcedure
    .meta({ mcp: { description: "Kick member from clan battle queue" } })
    .input(
      z.object({ clanBattleId: z.string(), targetId: z.string(), clanId: z.string() }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, target, fetchedClan, clanBattleData] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserById(ctx.drizzle, input.targetId),
        fetchClan(ctx.drizzle, input.clanId),
        fetchClanBattle(ctx.drizzle, input.clanBattleId),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Derived
      const queued = clanBattleData?.queue.some((q) => q.userId === input.targetId);
      const battleId = input.clanBattleId;
      // Derived
      const isLeader = user.userId === fetchedClan?.leaderId;
      const isColeader = checkCoLeader(user.userId, fetchedClan);
      const isMemberColeader = checkCoLeader(input.targetId, fetchedClan);
      // Guards
      if (!clanBattleData) return errorResponse(`${groupLabel} battle not found`);
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (!target) return errorResponse("Target not found");
      if (
        clanBattleData.attackerEntityId !== fetchedClan.id &&
        clanBattleData.defenderEntityId !== fetchedClan.id
      ) {
        return errorResponse(`Not your ${groupLabel} battle`);
      }
      if (target.clanId !== fetchedClan.id)
        return errorResponse(`Not in your ${groupLabel}`);
      if (target.status !== "QUEUED") return errorResponse(`Not queued in ${battleId}`);
      if (!queued) return errorResponse("Not in the queue");
      if (!isLeader && !isColeader) return errorResponse("Not allowed");
      if (!isLeader && isMemberColeader)
        return errorResponse(`Only ${groupLabel} leader can kick`);
      // Mutation
      void pusher.trigger(target.userId, "event", {
        type: "userMessage",
        message: `${user.username} kicked you out of a ${groupLabel} battle.`,
        route: "/clanhall",
        routeText: `To ${groupLabel} Hall`,
      });
      const woke = await removeFromClanBattle(
        ctx.drizzle,
        clanBattleData.queue,
        input.clanBattleId,
        target.userId,
      );
      return {
        success: true,
        message: `Kicked from ${groupLabel} battle`,
        ...getKickFromClanBattleUserUpdate({
          inputTargetId: input.targetId,
          ctxUserId: ctx.userId,
          wokeRowsAffected: woke?.rowsAffected,
        }),
      };
    }),
  /** Authorize staff or participating leadership, then remove the observed battle. */
  deleteClanBattle: protectedProcedure
    .meta({ mcp: { description: "Delete a clan battle and release its participants" } })
    .input(
      clanBattleIdSchema.extend({ originSocketId: z.string().max(128).optional() }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, clanBattleData, ledClans] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClanBattle(ctx.drizzle, input.clanBattleId),
        listClanForDeleteClanBattle(ctx.drizzle, ctx),
      ]);
      if (clanBattleData?.battleType !== "CLAN_BATTLE")
        return errorResponse("Clan battle not found");
      const isParticipantLeader = ledClans.some(
        (c) =>
          c.id === user.clanId &&
          [clanBattleData.attackerEntityId, clanBattleData.defenderEntityId].includes(
            c.id,
          ),
      );
      if (user.isBanned) return errorResponse("You are banned");
      if (!canEditClans(user.role) && !isParticipantLeader)
        return errorResponse("Not allowed to delete this clan battle");
      if (!(await deleteClanBattle(ctx.drizzle, clanBattleData)))
        return errorResponse("Battle changed; refresh and try again");
      clanBattleData.queue.forEach((participant) => {
        void pusher.trigger(participant.userId, "event", {
          type: "battleEnded",
          ...(participant.userId === ctx.userId && input.originSocketId
            ? { originSocketId: input.originSocketId }
            : {}),
        });
      });
      await insertActionLogForDeleteClanBattle(ctx.drizzle, ctx, clanBattleData);
      return {
        success: true,
        message: "Clan battle deleted and participants released",
      };
    }),
  initiateClanBattle: protectedProcedure
    .meta({ mcp: { description: "Start clan battle combat" } })
    .input(clanBattleIdSchema)
    .output(userDeltaResponseSchema.extend({ battleId: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, clanBattleData] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClanBattle(ctx.drizzle, input.clanBattleId),
      ]);
      const groupLabel = user.isOutlaw ? "faction" : "clan";
      // Guards
      if (!clanBattleData) return errorResponse(`${groupLabel} battle not found`);
      if (clanBattleData.battleId) return errorResponse("Battle already initiated");
      if (
        clanBattleData.attackerEntityId !== user.clanId &&
        clanBattleData.defenderEntityId !== user.clanId
      ) {
        return errorResponse(`Not in the ${groupLabel} battle`);
      }
      if (new Date() < secondsFromDate(CLAN_LOBBY_SECONDS, clanBattleData.createdAt)) {
        return errorResponse(`${groupLabel} battle not started yet`);
      }
      // Derived - use side field for determining attackers/defenders
      clanBattleData.queue.sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
      );
      const allIds = clanBattleData.queue.map((q) => q.userId);
      const challengers = clanBattleData.queue.filter((q) => q.side === "ATTACKER");
      const defenders = clanBattleData.queue.filter((q) => q.side === "DEFENDER");
      if (challengers.length === 0 || defenders.length === 0) {
        return errorResponse("Not enough users on both sides");
      }
      // Limit challengers & defenders to maximum allowed
      const maxOnEachSide = Math.min(challengers.length, defenders.length);
      const challengerIds = challengers.slice(0, maxOnEachSide).map((u) => u.userId);
      const defenderIds = defenders.slice(0, maxOnEachSide).map((u) => u.userId);
      // Reserve the combat ID before expensive preloading so simultaneous starts cannot
      // create multiple battles and deletion can identify a startup already in flight.
      const battleId = nanoid();
      const reserved = await updateMpvpBattleQueueForInitiateClanBattle(
        ctx.drizzle,
        battleId,
        input,
      );
      if (reserved.rowsAffected !== 1)
        return errorResponse("Battle already started or deleted");
      try {
        const result = await initiateBattle(
          {
            userIds: challengerIds,
            targetIds: defenderIds,
            client: ctx.drizzle,
            biome: "default",
            clanBattle: { queueId: input.clanBattleId, battleId },
            cacheUserId: ctx.userId,
          },
          "CLAN_BATTLE",
        );
        if (!result.success) {
          await deleteClanBattle(ctx.drizzle, { id: input.clanBattleId, battleId });
          return errorResponse(result.message);
        }
        // Startup writes can finish after deletion. Clean that exclusive combat ID
        // instead of leaving participants in a battle whose lobby no longer exists.
        const current = await fetchClanBattle(ctx.drizzle, input.clanBattleId);
        if (current?.battleId !== battleId) {
          await clearClanCombat(ctx.drizzle, battleId);
          return errorResponse("Clan battle was deleted during startup");
        }
        await retryOnDeadlock(() =>
          updateUserDataForInitiateClanBattle(ctx.drizzle, allIds, input, battleId),
        );
        return {
          success: true,
          message: `${groupLabel} battle initiated`,
          battleId,
          userPatch: result.userPatch,
          userDelta: result.userDelta,
        };
      } catch (error) {
        if (
          !(await deleteClanBattle(ctx.drizzle, { id: input.clanBattleId, battleId }))
        ) {
          await clearClanCombat(ctx.drizzle, battleId);
        }
        throw error;
      }
    }),
  instantJoinAndLead: protectedProcedure
    .input(z.object({ clanId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, fetchedClan, settings] = await Promise.all([
        findMembershipUserCache(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        fetchAllGameSettings(ctx.drizzle),
      ]);
      // Guard
      if (!fetchedClan) return errorResponse("Faction not found");
      if (!user) return errorResponse("User not found");
      if (!canEditClans(user.role)) return errorResponse("Permission denied");
      if (user.clanId && user.clanId !== fetchedClan.id) {
        return errorResponse("Already in a faction");
      }
      // Update
      await Promise.all([
        updateUserDataForInstantJoinAndLead(ctx.drizzle, fetchedClan, user),
        updateClanForInstantJoinAndLead(ctx.drizzle, user, fetchedClan),
        ...(["HIDEOUT", "STRONGHOLD"].includes(fetchedClan.village?.type ?? "")
          ? [setClanVillageKage(ctx.drizzle, user.userId, fetchedClan.villageId)]
          : []),
      ]);

      await syncStrongholdMembership(ctx.drizzle, fetchedClan.villageId);
      const {
        members: _members,
        leader: _leader,
        founder: _founder,
        village: _village,
        leaderOrder: _order,
        elderNominee: _nominee,
        ...savedClan
      } = fetchedClan;
      return {
        success: true,
        ...getInstantJoinAndLeadUserUpdate({
          user,
          fetchedClanVillageId: fetchedClan.village?.id,
          fetchedClanVillageType: fetchedClan.village?.type,
          savedClan,
          settings,
        }),
        message: `You have instantly joined and taken leadership of ${fetchedClan.name}`,
      };
    }),

  clearLeadership: protectedProcedure
    .input(z.object({ clanId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, fetchedClan, activeWorldWar] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchClan(ctx.drizzle, input.clanId),
        findActiveWorldWar(ctx.drizzle),
      ]);

      // Derived
      const isLeader = user.userId === fetchedClan?.leaderId;
      const canEdit = canEditClans(user.role);
      const groupLabel = user.isOutlaw ? "faction" : "clan";

      // Guards
      if (!fetchedClan) return errorResponse(`${groupLabel} not found`);
      if (activeWorldWar && isOutlawFaction(fetchedClan)) {
        return errorResponse(
          "You cannot change faction leaders or co-leaders during a World War",
        );
      }
      if (!isLeader && !canEdit)
        return errorResponse("Only leader or staff can clear leadership");
      if (fetchedClan.villageId !== user.villageId && isLeader)
        return errorResponse(user.isOutlaw ? "!= syndicate" : "!= village");

      // Mutate - Clear all co-leader and assassin slots
      const changed = await withWorldWarFreeze(
        ctx.drizzle,
        isOutlawFaction(fetchedClan) && fetchedClan.villageId,
        async (db) => {
          return updateClanForClearLeadership(db, fetchedClan);
        },
      );
      if (changed === null)
        return errorResponse(
          "This change is unavailable during a World War. Refresh and try again.",
        );

      return {
        success: true,
        message: `All co-leaders and assassins have been removed from ${groupLabel} leadership`,
      };
    }),
});

/**
 * Confirm the published membership still owns QUEUED in a pending lobby.
 * Cleanup can wake an unpublished claim, allowing ranked PvP or combat to take over.
 * Once published, the active membership prevents delayed leave/kick cleanup from waking it.
 */
const hasClanBattleJoin = async (
  client: DrizzleClient,
  clanBattleId: string,
  userId: string,
  entryId: string,
) => {
  const lobby = await findMpvpBattleQueueForHasClanBattleJoin(
    client,
    clanBattleId,
    entryId,
    userId,
  );
  return !!lobby;
};

/**
 * Remove an observed membership without disturbing another queue or combat.
 * Only the given membership is removed; the wake-up guard leaves
 * a user alone if another active clan lobby, ranked queue or combat has claimed them.
 */
const undoClanBattleJoin = async (
  client: DrizzleClient,
  userId: string,
  entryId: string,
) => {
  await deleteBattleQueueMemberById(client, entryId);
  return retryOnDeadlock(() => updateUserDataForUndoClanBattleJoin(client, userId));
};

/**
 * Removes a user from a clan.
 *
 * @param client - The DrizzleClient instance used for database operations.
 * @param clanData - The clan from which the user will be removed.
 * @param user - The user to be removed from the clan.
 * @param reasons - The departure reasons recorded in the action log.
 * @param readiness - The departing account's readiness claim, committed before cleanup.
 * @returns Surviving succession fields, undefined for a deleted clan, or null when recovery lost its claim.
 */
export const removeFromClan = async (
  client: DrizzleClient,
  clanData: NonNullable<Awaited<ReturnType<typeof fetchClan>>>,
  user: UserData,
  reasons: string[],
  readiness?: ActionReadinessWrite,
  inTransaction = false,
): Promise<UserCachePatch | null | undefined> => {
  // Derived
  const userId = user.userId;
  const isLeader = clanData?.leaderId === userId;
  // Find another user, prefer coleaders in case it's leader being removed
  const otherUser = clanData?.members
    .filter((m) => hasRequiredRank(m.rank, CLAN_RANK_REQUIREMENT))
    .sort((a, b) => {
      if (checkCoLeader(a.userId, clanData)) return -1;
      if (checkCoLeader(b.userId, clanData)) return 1;
      return 0;
    })
    .find((m) => m.userId !== userId);
  const coLeadersToRemove = isLeader ? [userId, otherUser?.userId ?? null] : [userId];
  const updateData = {
    leaderId: isLeader && otherUser ? otherUser.userId : clanData.leaderId,
    coLeader1: coLeadersToRemove.includes(clanData.coLeader1)
      ? null
      : clanData.coLeader1,
    coLeader2: coLeadersToRemove.includes(clanData.coLeader2)
      ? null
      : clanData.coLeader2,
    coLeader3: coLeadersToRemove.includes(clanData.coLeader3)
      ? null
      : clanData.coLeader3,
    elderNomineeId: clanData.elderNomineeId === userId ? null : clanData.elderNomineeId,
    // Free faction assassin slots held by the leaver (or the promoted successor)
    ...(Object.fromEntries(
      CLAN_ASSASSIN_SLOTS.filter((k) => {
        const holder = clanData[k];
        return !!holder && coLeadersToRemove.includes(holder);
      }).map((k) => [k, null]),
    ) as Partial<Record<(typeof CLAN_ASSASSIN_SLOTS)[number], null>>),
  };
  // Recovery commits with membership before dependent cleanup can touch clan leadership.
  if (readiness?.where) {
    const saved = await updateUserDataForRemoveFromClan(client, userId, readiness);
    if (!saved.rowsAffected) return null;
  }
  const sequential = inTransaction || isTransactionClient(client);
  const disbands =
    !otherUser && ["HIDEOUT", "STRONGHOLD"].includes(clanData.village?.type);
  const cleanup = async () => {
    // Trade ends first, so a settlement whose caravans could not be called off is not deleted.
    if (disbands) await closeVillageTrade(client, clanData.villageId);
    const writes: (() => Promise<unknown>)[] = [
      ...(readiness?.where
        ? []
        : [() => updateUserDataForRemoveFromClan(client, userId)]),
      () => deleteUserRequestForRemoveFromClan(client, userId),
      () => deleteBattleQueueMembersForUser(client, userId),
      () => insertActionLogForRemoveFromClan(client, userId, reasons, clanData, user),
      ...(disbands
        ? [
            () => deleteVillageForRemoveFromClan(client, clanData),
            () => deleteVillageStructureForRemoveFromClan(client, clanData),
            () => deleteWarForRemoveFromClan(client, clanData),
            () => deleteWarForRemoveFromClan2(client, clanData),
            () => deleteWarAllyForRemoveFromClan(client, clanData),
            () => deleteWarKillForRemoveFromClan(client, clanData),
            () => deleteWarKillForRemoveFromClan2(client, clanData),
            () => deleteSectorForRemoveFromClan(client, clanData),
          ]
        : []),
      ...(!otherUser
        ? [
            () => deleteClanForRemoveFromClan(client, clanData),
            () => updateUserDataForRemoveFromClan2(client, clanData, userId),
          ]
        : [
            () => updateClanForRemoveFromClan(client, updateData, clanData),
            () =>
              updateVillageForRemoveFromClan(
                client,
                isLeader,
                otherUser,
                clanData,
                user,
              ),
          ]),
    ];
    if (sequential) {
      for (const write of writes) await write();
    } else {
      await Promise.all(writes.map((write) => write()));
    }
    if (otherUser) await syncStrongholdMembership(client, clanData.villageId);
  };
  if (readiness?.where && !sequential) {
    // Cleanup follows the confirmed account claim off the response path. A delivery failure
    // can leave stale clan records for staff repair; it cannot grant currency or undo recovery.
    after(() =>
      cleanup().catch((error: unknown) => {
        Sentry.captureException(error, { tags: { source: "clan.departureCleanup" } });
      }),
    );
  } else {
    await cleanup();
  }
  return otherUser
    ? {
        clan: {
          id: clanData.id,
          ...updateData,
        },
      }
    : undefined;
};

/**
 * Remove the observed membership and an empty lobby, then release its queue ownership.
 * A delayed leave or kick must preserve a newer membership, ranked claim or combat.
 * The preloaded member count only permits a deletion attempt: recheck pending combat
 * and all entries except the departing ID, which parallel member cleanup may already remove.
 */
export const removeFromClanBattle = async (
  client: DrizzleClient,
  currentQueue: { id: string; userId: string }[],
  clanBattleId: string,
  userId: string,
) => {
  const entry = currentQueue.find((q) => q.userId === userId);
  if (!entry) return;
  const [, woke] = await Promise.all([
    currentQueue.length === 1
      ? retryOnDeadlock(() =>
          deleteMpvpBattleQueueForRemoveFromClanBattle(client, clanBattleId, entry),
        )
      : undefined,
    undoClanBattleJoin(client, userId, entry.id),
  ]);
  return woke;
};

export type ClanRouter = inferRouterOutputs<typeof clanRouter>;
