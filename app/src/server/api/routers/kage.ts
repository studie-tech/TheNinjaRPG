import { and, eq, exists, gte, lte } from "drizzle-orm";
import { z } from "zod";
import {
  getNominateKageUserUpdate,
  getStructureMaintenanceUserUpdate,
} from "@/deltas/kage";
import {
  ELDER_KAGE_REMOVAL_VOTE_DAYS,
  ELDER_MIN_VOTING_COUNT,
  KAGE_DEFAULT_PRESTIGE,
  KAGE_DEFENSE_SETUP_HOURS,
  KAGE_DELAY_SECS,
  KAGE_ELDER_REMOVAL_LOCK_SECS,
  KAGE_MAX_WEEKLY_PRESTIGE_SEND,
  KAGE_REMOVAL_COOLDOWN_DAYS,
} from "@/drizzle/constants";
import { clan, village, villageStructure } from "@/drizzle/schema";
import { tallyElderVotes } from "@/libs/elder";
import { isFactionVillage } from "@/libs/war";
import { fetchClan } from "@/queries/clan";
import {
  fetchElderVote,
  insertVillageElderVoteEntryForCastElderVoteEntry,
} from "@/queries/elder";
import {
  clearKageCandidateElderPosition,
  executeResultForUpgradeStructure,
  fetchElders,
  fetchKageReplacement,
  findKageRemovalVoteById,
  findVillageElderVoteForNominateKage,
  findVillageForSendKagePrestige,
  insertActionLogForSendKagePrestige,
  insertActionLogForTakeKage,
  insertNotificationForInitiateKageRemovalVote,
  insertVillageElderVoteForInitiateKageRemovalVote,
  listActionLogForSendKagePrestige,
  listEligibleKageRemovalElders,
  listVillageElderVoteForGetRemovalHistory,
  listVillageElderVoteForInitiateKageRemovalVote,
  selectUserDataForUpgradeStructure,
  updateUserDataForSendKagePrestige,
  updateVillageElderVoteForNominateKage,
  updateVillageForNominateKage,
  updateVillageForPayStructureMaintenance,
  updateVillageForResignKage,
  updateVillageForTakeKage,
} from "@/queries/kage";
import { incrementNotificationCounters } from "@/queries/misc";
import { fetchUser, findUserById } from "@/queries/profile";

import { fetchVillage } from "@/queries/village";
import { kageDefenseProcedures } from "@/routers/kageDefense";
import { fetchUpdatedUser, updateNindo } from "@/routers/profile";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
} from "@/server/api/trpc";
import { queryInTransaction } from "@/server/utils/concurrency";
import { withKageHall } from "@/server/utils/kage";
import {
  getKageRemovalElectorate,
  isServingElder,
  settleKageRemoval,
} from "@/server/utils/kageGovernance";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { getKageEligibility } from "@/utils/kage";
import { canTakeKage } from "@/utils/permissions";
import { secondsFromDate, secondsFromNow } from "@/utils/time";
import { calcStructureUpgrade } from "@/utils/village";
import { kageVillageSchema } from "@/validators/kage";
import { userDeltaResponseSchema } from "@/validators/userCache";

const structureUpgradeSchema = z.object({
  structureId: z.string().min(1),
  villageId: z.string().min(1),
  clanId: z.string().nullish(),
});

const kageRemovalSchema = kageVillageSchema.extend({
  reason: z.string().trim().min(10).max(1000),
});

const kageVoteSchema = z.object({
  voteId: z.string().min(1),
  vote: z.enum(["YES", "NO"]),
});

const kageNominationSchema = kageVillageSchema.extend({
  // Defense-panel nominations omit this; the server finds the current vacancy's approved motion.
  voteId: z.string().min(1).optional(),
  userId: z.string().min(1),
});

export const kageRouter = createTRPCRouter({
  ...kageDefenseProcedures,
  /**
   * Misc other kage features
   */
  resignKage: protectedProcedure
    .meta({ mcp: { description: "Resign from kage position" } })
    .input(z.object({ villageId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Destructure
      const villageId = input.villageId;
      // Fetch
      const [user, uVillage, elder] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchVillage(ctx.drizzle, input.villageId),
        fetchKageReplacement(ctx.drizzle, input.villageId, ctx.userId),
      ]);
      // Guards
      if (!elder) return errorResponse("No elder found");
      if (!uVillage) return errorResponse("Village not found");
      if (uVillage.type !== "VILLAGE") return errorResponse("Only for villages");
      if (user.villageId !== villageId) return errorResponse("Wrong village");
      if (user.userId !== uVillage.kageId) return errorResponse("Not kage");
      // Update
      const succession = await updateVillageForResignKage(ctx.drizzle, elder, uVillage);
      if (!succession.rowsAffected)
        return errorResponse(
          "Leadership or the replacement changed. Please try again.",
        );
      return { success: true, message: "You have resigned as kage" };
    }),

  sendKagePrestige: protectedProcedure
    .meta({
      mcp: { description: "Send prestige to the kage as elder" },
    })
    .input(z.object({ kageId: z.string(), amount: z.number().int() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, kage, kageVillage, records] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUser(ctx.drizzle, input.kageId),
        findVillageForSendKagePrestige(ctx.drizzle, input),
        listActionLogForSendKagePrestige(ctx.drizzle, ctx, input),
      ]);
      // Derived
      const previousSent = records.reduce((acc, curr) => acc + curr.relatedValue, 0);
      // Guards
      if (!user.isElder) return errorResponse("Must be an elder");
      if (user.villageId !== kage.villageId) return errorResponse("Wrong village");
      if (!kageVillage || kageVillage.id !== user.villageId) {
        return errorResponse("Can only send prestige to your kage");
      }
      if (input.amount <= 0) return errorResponse("Invalid amount");
      // The weekly cap is a snapshot check: concurrent sends can exceed it, but only
      // up to the sender's real balance, which the guarded debit enforces
      if (previousSent + input.amount > KAGE_MAX_WEEKLY_PRESTIGE_SEND) {
        return errorResponse(
          `You have already sent ${previousSent} prestige this week. You can only send ${KAGE_MAX_WEEKLY_PRESTIGE_SEND - previousSent} more.`,
        );
      }
      if (user.villagePrestige < input.amount) {
        return errorResponse("Not enough prestige");
      }
      const receipt = await prepareStaffAudit(ctx.drizzle, {
        actorId: user.userId,
        targetId: kage.userId,
        kind: "KAGE_PRESTIGE_TRANSFER",
        sourceId: user.villageId,
        changes: [
          {
            field: "villagePrestige",
            party: "actor",
            effect: "delta",
            before: null,
            after: -input.amount,
          },
          {
            field: "villagePrestige",
            party: "target",
            effect: "delta",
            before: null,
            after: input.amount,
          },
        ],
      });
      if (!receipt) return errorResponse("The account changed. Refresh and retry.");
      const transfer = await updateUserDataForSendKagePrestige(
        ctx.drizzle,
        input,
        ctx,
        receipt,
      );
      if (transfer.rowsAffected === 0)
        return errorResponse(
          "Prestige or village leadership changed. Refresh and retry.",
        );
      await insertActionLogForSendKagePrestige(ctx.drizzle, ctx, input, kage, user);
      return {
        success: true,
        message: `Sent ${input.amount} prestige to ${kage.username}`,
      };
    }),
  takeKage: protectedProcedure
    .output(baseServerResponse)
    .input(
      z.object({
        reason: z
          .string()
          .min(10, "Reason must be at least 10 characters")
          .transform((val) => val.trim()),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const { user } = await fetchUpdatedUser({
        client: ctx.drizzle,
        userId: ctx.userId,
      });

      // Guards
      if (!user) return errorResponse("User not found");

      if (user.anbuId) return errorResponse("Cannot be kage while in ANBU");
      if (user.village?.type !== "VILLAGE") return errorResponse("Only for villages");
      if (!canTakeKage(user.role)) return errorResponse("Not staff");
      if (user.village.kageId === user.userId)
        return errorResponse("You are already the kage");
      const receipt = await prepareStaffAudit(ctx.drizzle, {
        actorId: user.userId,
        actorRole: user.role,
        targetId: user.userId,
        kind: "KAGE_APPOINTMENT",
        sourceId: user.villageId,
        changes: [
          { field: "isKage", before: user.village.kageId === user.userId, after: true },
          { field: "isElder", before: user.isElder, after: false },
          {
            field: "villagePrestige",
            before: user.villagePrestige,
            after: Math.max(user.villagePrestige, KAGE_DEFAULT_PRESTIGE),
          },
        ],
        reason: input.reason,
      });
      if (!receipt) return errorResponse("The account changed. Refresh and try again.");
      // Update
      const result = await updateVillageForTakeKage(ctx.drizzle, user, receipt);
      if (result.rowsAffected === 0)
        return errorResponse(
          "Village or ANBU membership changed. Reload and try again",
        );
      await insertActionLogForTakeKage(
        ctx.drizzle,
        ctx,
        {
          userId: user.userId,
          village: { name: user.village.name, kageId: user.village.kageId },
        },
        input,
      );
      return { success: true, message: "You have taken the kage position" };
    }),
  upsertNotice: protectedProcedure
    .meta({
      mcp: { description: "Update village notice as kage" },
    })
    .input(z.object({ content: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const { user } = await fetchUpdatedUser({
        client: ctx.drizzle,
        userId: ctx.userId,
      });
      const village = user?.village;
      // Guards
      if (!user) return errorResponse("User not found");
      if (!village) return errorResponse("Village not found");
      if (user.isBanned) return errorResponse("User is banned");
      if (user.isSilenced) return errorResponse("User is silenced");
      if (village.kageId !== ctx.userId) return errorResponse("Not kage");
      if (secondsFromDate(KAGE_DELAY_SECS, village.leaderUpdatedAt) > new Date()) {
        return errorResponse(`Must have been kage for ${KAGE_DELAY_SECS / 86400} days`);
      }
      // Update
      return updateNindo(ctx.drizzle, village.id, input.content, "kageOrder");
    }),
  getElders: protectedProcedure
    .meta({ mcp: { description: "Get village elders" } })
    .input(z.object({ villageId: z.string() }))
    .query(async ({ ctx, input }) => {
      return await fetchElders(ctx.drizzle, input.villageId);
    }),
  upgradeStructure: protectedProcedure
    .meta({
      mcp: { description: "Upgrade village structure as kage" },
    })
    .input(structureUpgradeSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, userVillage, clanData] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchVillage(ctx.drizzle, input.villageId),
        input.clanId ? fetchClan(ctx.drizzle, input.clanId) : null,
      ]);

      // Derived
      const structure = userVillage?.structures.find((s) => s.id === input.structureId);

      // Guards
      if (!userVillage) return errorResponse("Village not found");
      if (!structure) return errorResponse("Structure not found");
      if (isFactionVillage(userVillage) && !clanData)
        return errorResponse("Faction not found");
      if (userVillage.kageId !== user.userId) return errorResponse("Not the leader");
      // Only the Warehouse starts unbuilt; its first level is its construction.
      const isWarehouse = structure.route === "/warehouse";
      if (structure.level === 0 && !isWarehouse)
        return errorResponse("Can't upgrade from lvl 0 yet");
      if (structure.level >= structure.maxLevel)
        return errorResponse("Structure is already at its maximum level");
      if (user.isBanned) return errorResponse("You are banned");
      if (userVillage.type === "VILLAGE" && userVillage.structureMaintenanceDue > 0)
        return errorResponse("Pay outstanding structure maintenance before upgrading");
      if (user.villageId !== structure.villageId) return errorResponse("Wrong village");
      if (
        !["VILLAGE", "STRONGHOLD"].includes(userVillage.type) &&
        !(isWarehouse && userVillage.type === "HIDEOUT")
      ) {
        return errorResponse("Only for villages");
      }
      const isStronghold = userVillage.type === "STRONGHOLD";
      const isFaction = isFactionVillage(userVillage);
      const lockout = isStronghold ? KAGE_DELAY_SECS : 0;
      if (clanData && clanData.id !== user.clanId) {
        return errorResponse("Not in faction");
      }
      if (secondsFromDate(lockout, userVillage.leaderUpdatedAt) > new Date()) {
        return errorResponse(
          `Must have been in charge for ${KAGE_DELAY_SECS / 86400} days`,
        );
      }
      // Guard on cost & mutate
      const { total } = calcStructureUpgrade(structure, userVillage);
      if (
        isFaction && clanData ? clanData.points < total : userVillage.tokens < total
      ) {
        return errorResponse(
          isFaction ? "Not enough clan points" : "Not enough tokens",
        );
      }
      const fundingClan = isFaction ? clanData : null;
      const balance = fundingClan ? clan.points : village.tokens;
      const guards = and(
        eq(villageStructure.id, input.structureId),
        eq(villageStructure.villageId, input.villageId),
        eq(villageStructure.level, structure.level),
        gte(villageStructure.maxLevel, structure.level + 1),
        eq(village.kageId, ctx.userId),
        eq(village.type, userVillage.type),
        gte(balance, total),
        fundingClan
          ? lte(village.leaderUpdatedAt, new Date(Date.now() - lockout * 1000))
          : eq(village.structureMaintenanceDue, 0),
        exists(selectUserDataForUpgradeStructure(ctx.drizzle, ctx, fundingClan)),
      );
      // Drizzle has no multi-table UPDATE builder. A joined write debits funds and
      // upgrades the guarded level together, without a transaction or partial payment.
      const result = await retryOnDeadlock(() =>
        executeResultForUpgradeStructure(
          ctx.drizzle,
          fundingClan,
          balance,
          total,
          structure,
          guards,
        ),
      );
      if (result.rowsAffected === 0)
        return errorResponse("Structure or funds changed; refresh and try again");

      return {
        success: true,
        message:
          isWarehouse && structure.level === 0
            ? "Warehouse constructed"
            : "Structure upgraded",
      };
    }),
  payStructureMaintenance: protectedProcedure
    .input(
      z.object({
        villageId: z.string().min(1),
        expectedDue: z
          .number()
          .int()
          .positive()
          .max(Number.MAX_SAFE_INTEGER)
          .optional(),
      }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (input.expectedDue === undefined)
        return errorResponse("Reload the page before paying structure maintenance.");
      const result = await updateVillageForPayStructureMaintenance(
        ctx.drizzle,
        { villageId: input.villageId, expectedDue: input.expectedDue },
        ctx,
      );
      return result.rowsAffected > 0
        ? {
            success: true,
            message: "Structure maintenance paid",
            ...getStructureMaintenanceUserUpdate(input.villageId, input.expectedDue),
          }
        : errorResponse(
            "The bill, village funds or Kage changed. Refresh the maintenance details and try again.",
          );
    }),
  /** Publish a reasoned removal motion after tenure protection and the failed-vote cooldown. */
  initiateKageRemovalVote: protectedProcedure
    .meta({
      mcp: {
        description: "Initiate a vote to remove the current kage",
      },
    })
    .input(kageRemovalSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      return withKageHall(ctx.drizzle, input.villageId, async (tx, hall) => {
        const [user, elders, failedVotes] = await queryInTransaction([
          findUserById(tx, ctx.userId),
          listEligibleKageRemovalElders(tx, input),
          listVillageElderVoteForInitiateKageRemovalVote(tx, input),
        ]);
        const v = hall.village;
        if (!isServingElder(user, input.villageId))
          return errorResponse(
            "Only serving village elders can initiate a removal vote",
          );
        if (!v.kageId || ctx.userId === v.kageId)
          return errorResponse(
            "Choose the village's current Kage; you cannot remove yourself",
          );
        if (
          hall.now.getTime() <
          v.leaderUpdatedAt.getTime() + KAGE_ELDER_REMOVAL_LOCK_SECS * 1000
        )
          return errorResponse(
            `The Kage is protected for ${KAGE_ELDER_REMOVAL_LOCK_SECS / 86400} days after taking office`,
          );
        const failed = failedVotes[0];
        if (
          failed?.resolvedAt &&
          failed.targetId === v.kageId &&
          (!failed.tenure || failed.tenure.getTime() === v.leaderUpdatedAt.getTime()) &&
          failed.resolvedAt >= v.leaderUpdatedAt &&
          failed.resolvedAt > secondsFromNow(-KAGE_REMOVAL_COOLDOWN_DAYS * 86400)
        )
          return errorResponse(
            `The village must wait ${KAGE_REMOVAL_COOLDOWN_DAYS} days after a failed removal vote`,
          );
        const electorate = getKageRemovalElectorate(elders, v.kageId);
        if (electorate.size < ELDER_MIN_VOTING_COUNT)
          return errorResponse(
            `At least ${ELDER_MIN_VOTING_COUNT} elders are required`,
          );
        const inserted = await insertVillageElderVoteForInitiateKageRemovalVote(
          tx,
          v,
          ctx,
          input,
        );
        if (!inserted.rowsAffected)
          return errorResponse("There is already a pending Kage removal vote");
        const recipients = [...electorate];
        // Commit publication and delivery with the motion so a failed request can retry
        // without leaving an unannounced pending vote that blocks further proposals.
        // The shared feed row is queued only for the electorate.
        const announcement = await insertNotificationForInitiateKageRemovalVote(
          tx,
          user,
          v,
          input,
        );
        await incrementNotificationCounters(
          tx,
          Number(announcement.insertId),
          recipients,
        );
        return {
          success: true,
          message: `Removal vote published. Elders have ${ELDER_KAGE_REMOVAL_VOTE_DAYS} days to vote.`,
        };
      });
    }),

  /** Record a serving elder's ballot under the village lock, then use the shared resolver. */
  voteOnKageRemoval: protectedProcedure
    .meta({
      mcp: {
        description: "Vote on a pending kage removal motion",
      },
    })
    .input(kageVoteSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const motion = await fetchElderVote(ctx.drizzle, input.voteId);
      if (motion?.type !== "KAGE_REMOVAL")
        return errorResponse("Removal vote not found");
      const recorded = await withKageHall(
        ctx.drizzle,
        motion.villageId,
        async (tx, hall) => {
          const [user, current, elders] = await queryInTransaction([
            findUserById(tx, ctx.userId),
            findKageRemovalVoteById(tx, input.voteId),
            listEligibleKageRemovalElders(tx, motion),
          ]);
          if (!isServingElder(user, motion.villageId))
            return errorResponse("Only serving village elders can vote");
          if (current?.status !== "PENDING" || hall.now >= current.endsAt)
            return errorResponse("The voting period has ended");
          if (ctx.userId === current.targetId)
            return errorResponse("The Kage cannot vote on their own removal");
          const count = getKageRemovalElectorate(elders, current.targetId).size;
          if (count < ELDER_MIN_VOTING_COUNT)
            return errorResponse(
              `At least ${ELDER_MIN_VOTING_COUNT} eligible elders are required`,
            );
          // The outcome is settled below, under the removal's own lock.
          const inserted = await insertVillageElderVoteEntryForCastElderVoteEntry(
            tx,
            input.voteId,
            ctx.userId,
            input.vote,
          );
          return inserted.rowsAffected
            ? { success: true, message: "Vote recorded" }
            : errorResponse("You have already voted");
        },
      );
      if (!recorded.success) return recorded;
      return settleKageRemoval(ctx.drizzle, input.voteId);
    }),

  /** Public reasons, historical ballot totals and successor receipts for recent removal motions. */
  getRemovalHistory: protectedProcedure
    .input(kageVillageSchema)
    .query(async ({ ctx, input }) => {
      const votes = await listVillageElderVoteForGetRemovalHistory(ctx.drizzle, input);
      return votes.map(({ entries, ...vote }) => ({
        ...vote,
        ...tallyElderVotes(entries),
      }));
    }),
  /** Fill the current vacancy once, recording the approved motion's successor when applicable. */
  nominateKage: protectedProcedure
    .input(kageNominationSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await withKageHall(
        ctx.drizzle,
        input.villageId,
        async (tx, hall) => {
          const [elder, candidate, motion] = await queryInTransaction([
            findUserById(tx, ctx.userId),
            findUserById(tx, input.userId),
            findVillageElderVoteForNominateKage(tx, input, hall),
          ]);
          if (
            input.voteId &&
            (motion?.type !== "KAGE_REMOVAL" ||
              motion.status !== "APPROVED" ||
              !motion.resolvedAt ||
              motion.villageId !== input.villageId)
          )
            return errorResponse(
              "A successful removal vote for this village is required",
            );
          if (
            !isServingElder(elder, input.villageId) ||
            elder.userId === hall.state.vacancy?.removedUserId
          )
            return errorResponse("Only serving elders may nominate the successor");
          if (!candidate) return errorResponse("Candidate not found");
          const reason = getKageEligibility(candidate, input.villageId);
          if (reason) return errorResponse(reason);
          if (candidate.userId === hall.state.vacancy?.removedUserId)
            return errorResponse("Nominate a different villager than the removed Kage");
          if (
            hall.village.kageId ||
            !hall.state.vacancy ||
            (motion &&
              hall.village.leaderUpdatedAt.getTime() !== motion.resolvedAt?.getTime())
          )
            return errorResponse("The vacancy has already been filled");
          // Both nomination forms bind to this vacancy's exact removal timestamp. The
          // receipt, elder demotion and appointment must commit together to prevent a
          // recorded successor without a Kage, or an appointed Kage still serving as elder.
          if (motion) {
            const claim = await updateVillageElderVoteForNominateKage(
              tx,
              candidate,
              motion,
            );
            if (!claim.rowsAffected)
              return errorResponse("A successor has already been nominated");
          }
          if (candidate.isElder) await clearKageCandidateElderPosition(tx, candidate);
          const leaderUpdatedAt = new Date();
          await updateVillageForNominateKage(tx, candidate, input, leaderUpdatedAt);
          return {
            success: true,
            message: `${candidate.username} appointed Kage. Publish a schedule within ${KAGE_DEFENSE_SETUP_HOURS} hours.`,
            ...getNominateKageUserUpdate({
              inputVillageId: input.villageId,
              candidateUserId: candidate.userId,
              leaderUpdatedAt,
              ctxUserId: ctx.userId,
              candidateIsElder: candidate.isElder,
            }),
          };
        },
      );
      return result;
    }),
});
