import { sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import {
  getAssignedOverworldQuestUserUpdate,
  getOverworldBattleResponseUpdate,
  getOverworldUnchangedPatch,
} from "@/deltas/overworldAi";
import { getUserProgressionUpdate } from "@/deltas/profile";
import {
  canProjectQuestProgression,
  getQuestRewardProjectionUpdate,
  getQuestSettlementChanges,
} from "@/deltas/quests";
import { type OverworldHabitat, OverworldHabitats } from "@/drizzle/constants";
import { overworldAiPlacement, type UserQuest } from "@/drizzle/schema";
import { isCarriedUserItem } from "@/libs/item";
import { dialogChoiceContentId, getActiveObjective } from "@/libs/objectives";
import {
  emptyQuestGiverMessage,
  findActionableBoundObjective,
  hasFriendlyBindingToPlacement,
  isMultiCopyPlacement,
  isOverworldCopyInReach,
  NPC_VISIT_MS,
  pickWeightedQuest,
  resolveOverworldPosition,
  snapOverworldPositionToWalkable,
} from "@/libs/overworldAi";
import { snapToWanderTile } from "@/libs/overworldWander";
import {
  expandAiCopies,
  getBoundObjectiveCandidates,
  getNewTrackers,
  isMockQuestHistoryRow,
} from "@/libs/quest";
import { attemptCapReached, isAvailableUserQuests } from "@/libs/quest/availability";
import {
  questDailyQuota,
  questTypeConcurrentBlockMessage,
} from "@/libs/quest/missionHall";
import { getReward } from "@/libs/quest/rewards";
import { findManagedQuestAttempt } from "@/libs/questRun";
import { availableQuestLetterRanks } from "@/libs/rank";
import {
  REWARD_CHOICE_PENDING_MESSAGE,
  REWARD_CHOICE_READY_MESSAGE,
} from "@/libs/rewardChoice";
import { clearActiveNpcQuest } from "@/queries/concurrency";
import {
  deleteOverworldAiPlacementForDeletePlacement,
  deleteOverworldAiPlacementQuests,
  fetchPlacement,
  fetchQuestNamesBindingPlacement,
  fetchQuestsBindingPlacement,
  findOverworldAiPlacementForUpsertPlacement,
  findUserDataForUpsertPlacement,
  insertOverworldAiPlacementForUpsertPlacement,
  insertOverworldAiPlacementQuestForUpsertPlacement,
  insertUserQuestAttemptForInteractWithOverworldAi,
  listOverworldAiPlacementForGetAllPlacementNames,
  listOverworldAiPlacementForGetPlacementsForAi,
  listQuestForUpsertPlacement,
  listQuestHistoryForInteractWithOverworldAi,
  releaseOverworldQuestReservation,
  selectUserQuestAttemptForInteractWithOverworldAi,
  updateOverworldAiPlacementForUpsertPlacement,
  updateUserDataForInteractWithOverworldAi,
} from "@/queries/overworldAi";
import { fetchUser } from "@/queries/profile";
import { listQuestForGetAllNames, listQuestsByIds } from "@/queries/quests";
import { initiateBattle } from "@/routers/combat";
import { fetchUserItems } from "@/routers/item";
import { fetchUpdatedUser } from "@/routers/profile";
import { startQuestPartyEncounter } from "@/routers/questParty";
import { fetchActiveWars } from "@/routers/war";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  type ActionReadiness,
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { invalidateOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import { claimActiveNpcQuest, claimUserSnapshot } from "@/server/utils/concurrency";
import {
  assignQuestToUser,
  OVERWORLD_ASSIGNABLE_QUEST_TYPES,
} from "@/server/utils/questAssignment";
import { commitQuestObjectiveRewards } from "@/server/utils/questConsequences";
import { signRunToken, verifyRunToken } from "@/server/utils/runTokens";
import { fetchPublishedSectorMap, habitatSectorPool } from "@/server/utils/sectorMap";
import { getVillageChoiceBlock } from "@/server/utils/villageChoice";
import {
  canChangeContent,
  canPlayHiddenQuests,
  getContentRole,
} from "@/utils/permissions";
import type { ZodAllTags } from "@/validators/combat";
import { inventoryQuantityChangeSchema } from "@/validators/inventory";
import { idSchema } from "@/validators/misc";
import { OverworldPlacementSchema } from "@/validators/overworldAi";
import { userDeltaResponseSchema } from "@/validators/userCache";

/** Shown when a player asks an NPC for a mission while their single active-NPC-mission slot is
 *  still held — both on the pre-roll slot decision and when the atomic claim loses a race. */
const ACTIVE_NPC_MISSION_BLOCKED_MESSAGE =
  "Finish your current mission before asking for another.";

// Only a previously reached speaker may pause its local walk while the player reads.
const speakerVisit = z.object({
  turn: z.string(),
  at: z.number(),
});
const staleReply = "That conversation has changed. Approach the speaker again.";

export const overworldAiRouter = createTRPCRouter({
  getPlacementsForAi: protectedProcedure
    .input(z.object({ aiTemplateUserId: z.string() }))
    .query(async ({ ctx, input }) => {
      // Guard: placement config is staff-only, same as the write/delete endpoints below.
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canChangeContent(user.role)) {
        throw serverError("UNAUTHORIZED", "Not allowed");
      }
      return listOverworldAiPlacementForGetPlacementsForAi(ctx.drizzle, input);
    }),

  /** Placeable sectors per habitat, so the editor can show how dense a spawn count is. */
  getHabitatSectorCounts: protectedProcedure.query(async ({ ctx }) => {
    const user = await fetchUser(ctx.drizzle, ctx.userId);
    if (!canChangeContent(user.role)) {
      throw serverError("UNAUTHORIZED", "Not allowed");
    }
    return Object.fromEntries(
      OverworldHabitats.map((habitat) => [
        habitat,
        habitatSectorPool([habitat]).length,
      ]),
    ) as Record<OverworldHabitat, number>;
  }),

  getAllPlacementNames: protectedProcedure.query(async ({ ctx }) => {
    // Guard: placement config is staff-only, same as the sibling endpoints below.
    const user = await fetchUser(ctx.drizzle, ctx.userId);
    if (!canChangeContent(user.role)) {
      throw serverError("UNAUTHORIZED", "Not allowed");
    }
    const rows = await listOverworldAiPlacementForGetAllPlacementNames(ctx.drizzle);
    return rows.map((r) => ({
      id: r.id,
      aiTemplateUserId: r.aiTemplateUserId,
      interactionType: r.interactionType,
      meeting:
        r.isActive &&
        r.interactionType === "FRIENDLY" &&
        r.sectorType === "specific" &&
        r.locationType === "specific" &&
        !r.wanderRadius &&
        r.spawnCount === 1 &&
        r.groupMax === 1
          ? {
              placementId: r.id,
              sector: r.sector,
              longitude: r.longitude,
              latitude: r.latitude,
            }
          : undefined,
      label: `${r.aiTemplate?.username ?? "?"} · ${r.interactionType} · sector ${r.sector}${r.isActive ? "" : " [inactive]"}`,
    }));
  }),

  /**
   * Quest names for the placement pool editor. Returns every quest with an `assignable` flag
   * rather than filtering server-side: the editor needs a name for quests already in a pool whose
   * type has since drifted out of the grantable set, which a filtered list would reduce to a raw id.
   */
  getAssignableQuestNames: protectedProcedure.query(async ({ ctx }) => {
    const user = await fetchUser(ctx.drizzle, ctx.userId);
    if (!canChangeContent(user.role)) {
      throw serverError("UNAUTHORIZED", "Not allowed");
    }
    // Content staff only (guarded above), so hidden quests are listed too.
    const quests = await listQuestForGetAllNames(ctx.drizzle, true);
    return quests.map((q) => ({
      ...q,
      assignable: OVERWORLD_ASSIGNABLE_QUEST_TYPES.includes(q.questType),
    }));
  }),

  upsertPlacement: protectedProcedure
    .input(z.object({ id: z.string().optional(), data: OverworldPlacementSchema }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Guard
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      const { quests, ...cfg } = input.data;
      const placementId = input.id;
      const [targetAi, existingPlacement, poolQuests] = await Promise.all([
        findUserDataForUpsertPlacement(ctx.drizzle, cfg),
        placementId
          ? findOverworldAiPlacementForUpsertPlacement(ctx.drizzle, placementId)
          : Promise.resolve(undefined),
        quests.length > 0
          ? listQuestForUpsertPlacement(ctx.drizzle, quests)
          : Promise.resolve([]),
      ]);
      if (!targetAi?.isAi) return errorResponse("AI template does not exist");
      if (placementId && !existingPlacement) {
        return errorResponse("Placement no longer exists");
      }
      const poolQuestById = new Map(poolQuests.map((q) => [q.id, q]));
      const missingQuestIds = quests
        .map((q) => q.questId)
        .filter((id) => !poolQuestById.has(id));
      if (missingQuestIds.length > 0) {
        return errorResponse(
          `Quest pool contains missing quest(s): ${missingQuestIds.join(", ")}`,
        );
      }
      const unsupportedPoolQuests = poolQuests.filter(
        (q) => !OVERWORLD_ASSIGNABLE_QUEST_TYPES.includes(q.questType),
      );
      if (unsupportedPoolQuests.length > 0) {
        return errorResponse(
          `These quest types cannot be granted by an overworld NPC: ${unsupportedPoolQuests
            .map((q) => `${q.name} (${q.questType})`)
            .join(", ")}`,
        );
      }

      // Position-map loading is independent of the binding checks below. Start it now so the
      // successful edit path pays for both DB reads in parallel; normalize failure to null so an
      // early binding return cannot leave a rejected promise unobserved.
      const rawPosition = resolveOverworldPosition(
        cfg,
        Math.random,
        habitatSectorPool(cfg.habitats),
      );
      const sectorMapPromise = fetchPublishedSectorMap(
        ctx.drizzle,
        rawPosition.sector,
      ).catch(() => null);

      // Referential-safety guards: a bound placement cannot be deactivated, repointed at a
      // different AI, made roaming while carrying structure art, or changed to HOSTILE
      // while it carries a friendly interaction objective.
      const makingHostile = input.data.interactionType !== "FRIENDLY";
      const makingRoaming =
        cfg.sectorType !== "specific" ||
        cfg.locationType !== "specific" ||
        cfg.wanderRadius > 0 ||
        isMultiCopyPlacement(cfg);
      const changingAi =
        !!existingPlacement &&
        existingPlacement.aiTemplateUserId !== cfg.aiTemplateUserId;
      if (placementId && (makingHostile || makingRoaming)) {
        // These guards need objective content; the same fetch supplies names for
        // deactivation and AI reassignment without another query.
        const binding = await fetchQuestsBindingPlacement(ctx.drizzle, placementId);
        if (!input.data.isActive && binding.length > 0) {
          return errorResponse(
            `Cannot deactivate: bound to quest(s): ${binding.map((q) => q.name).join(", ")}.`,
          );
        }
        if (cfg.interactionType === "AMBIENT" && binding.length > 0) {
          return errorResponse(
            `Cannot make ambient: bound to quest(s): ${binding.map((q) => q.name).join(", ")}. Ambient NPCs offer no interaction.`,
          );
        }
        if (changingAi && binding.length > 0) {
          return errorResponse(
            `Cannot change AI template: bound to quest(s): ${binding.map((q) => q.name).join(", ")}. Unbind them first.`,
          );
        }
        const structureBound = makingRoaming
          ? binding.filter((q) =>
              q.content.objectives.some(
                (objective) =>
                  objective.overworldPlacementId === placementId &&
                  objective.structureAssetId,
              ),
            )
          : [];
        if (structureBound.length > 0) {
          return errorResponse(
            `Cannot make roaming: structure objectives in quest(s) ${structureBound.map((q) => q.name).join(", ")} require a fixed NPC placement. Set the roaming radius to 0 and keep one copy, or unbind them first.`,
          );
        }
        const friendlyBound = makingHostile
          ? binding.filter((q) =>
              hasFriendlyBindingToPlacement(q.content.objectives, placementId),
            )
          : [];
        if (friendlyBound.length > 0) {
          return errorResponse(
            `Cannot set HOSTILE: deliver/dialog objectives in quest(s) ${friendlyBound
              .map((q) => q.name)
              .join(", ")} require a FRIENDLY NPC. Unbind them first.`,
          );
        }
      } else if (placementId && (!input.data.isActive || changingAi)) {
        // Pure deactivation / AI reassignment only needs names, so skip the heavy content JSON.
        const binding = await fetchQuestNamesBindingPlacement(ctx.drizzle, placementId);
        if (binding.length > 0) {
          return errorResponse(
            `${changingAi ? "Cannot change AI template" : "Cannot deactivate"}: bound to quest(s): ${binding.map((q) => q.name).join(", ")}.`,
          );
        }
      }
      // Prepare
      const sectorMap = await sectorMapPromise;
      if (!sectorMap) {
        return errorResponse(`Sector ${rawPosition.sector} has no published map`);
      }
      const wanderTile = cfg.wildOnly
        ? snapToWanderTile(
            sectorMap,
            { x: rawPosition.longitude, y: rawPosition.latitude },
            true,
          )
        : null;
      const pos = wanderTile
        ? {
            sector: rawPosition.sector,
            longitude: wanderTile.x,
            latitude: wanderTile.y,
          }
        : snapOverworldPositionToWalkable(rawPosition, sectorMap);
      if (!pos)
        return errorResponse(`Sector ${rawPosition.sector} has no walkable tile`);
      if (
        cfg.sectorType === "specific" &&
        cfg.locationType === "specific" &&
        (pos.longitude !== rawPosition.longitude ||
          pos.latitude !== rawPosition.latitude)
      ) {
        return errorResponse(
          `Tile (${rawPosition.longitude}, ${rawPosition.latitude}) is blocked. Nearest walkable tile: (${pos.longitude}, ${pos.latitude}).`,
        );
      }
      const id = input.id ?? nanoid();
      const row = {
        id,
        aiTemplateUserId: cfg.aiTemplateUserId,
        interactionType: cfg.interactionType,
        isActive: cfg.isActive,
        sectorType: cfg.sectorType,
        locationType: cfg.locationType,
        sectorList: cfg.sectorList,
        wanderRadius: cfg.wanderRadius,
        spawnCount: cfg.spawnCount,
        groupMin: cfg.groupMin,
        groupMax: cfg.groupMax,
        habitats: cfg.habitats,
        wildOnly: cfg.wildOnly,
        mapScale: cfg.mapScale,
        sector: pos.sector,
        longitude: pos.longitude,
        latitude: pos.latitude,
        // Bump on every edit so clients holding a stale position version are told to refresh
        // (mirrors the daily cron's reposition bump); new placements start at 0.
        positionVersion: input.id
          ? sql`${overworldAiPlacement.positionVersion} + 1`
          : 0,
      };
      // Mutate
      if (input.id) {
        const updated = await updateOverworldAiPlacementForUpsertPlacement(
          ctx.drizzle,
          row,
          { id: input.id },
        );
        // Stale id (placement concurrently deleted): abort before writing child rows, which
        // would otherwise orphan (no FK cascade on PlanetScale). The positionVersion bump
        // above guarantees an existing row always changes, so rowsAffected reflects existence.
        if (updated.rowsAffected === 0) {
          return errorResponse("Placement no longer exists");
        }
        await deleteOverworldAiPlacementQuests(ctx.drizzle, id);
      } else {
        await insertOverworldAiPlacementForUpsertPlacement(ctx.drizzle, row);
      }
      if (quests.length > 0) {
        await insertOverworldAiPlacementQuestForUpsertPlacement(
          ctx.drizzle,
          quests,
          id,
        );
      }
      await invalidateOverworldSectorPlacements();
      // Return
      return { success: true, message: input.id ? "Placement updated" : id };
    }),

  deletePlacement: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Guard
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      // Guard: refuse to delete a placement that a quest objective references (names only)
      const binding = await fetchQuestNamesBindingPlacement(ctx.drizzle, input.id);
      if (binding.length > 0) {
        return errorResponse(
          `Cannot delete: bound to quest(s): ${binding.map((q) => q.name).join(", ")}. Unbind them first.`,
        );
      }
      // No foreign keys link these tables in PlanetScale, so both deletes are independent.
      await Promise.all([
        deleteOverworldAiPlacementQuests(ctx.drizzle, input.id),
        deleteOverworldAiPlacementForDeletePlacement(ctx.drizzle, input),
      ]);
      await invalidateOverworldSectorPlacements();
      // Return
      return { success: true, message: "Placement deleted" };
    }),

  interactWithOverworldAi: protectedProcedure
    .input(
      z.object({
        placementId: z.string(),
        positionVersion: z.number(),
        /** Which copy of a multi-spawn placement the player approached. */
        copy: z.number().int().min(0).default(0),
        dialogContentId: z.string().min(1).optional(),
        visit: z.string().max(2048).optional(),
      }),
    )
    .output(
      userDeltaResponseSchema.extend({
        battleId: z.string().optional(),
        grantedQuestId: z.string().optional(),
        itemsChanged: z.boolean().optional(),
        inventoryChanges: z.array(inventoryQuantityChangeSchema).optional(),
        /** The interaction completed a quest whose reward the player now picks. */
        rewardChoicePending: z.boolean().optional(),
        dialog: z
          .object({
            objectiveId: z.string(),
            logbookQuestId: z.string().optional(),
            speaker: z
              .object({
                visit: z.string().optional(),
                at: z.number(),
                questName: z.string(),
              })
              .optional(),
            description: z.string(),
            branches: z.array(
              z.object({ text: z.string(), nextObjectiveId: z.string().optional() }),
            ),
          })
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Fetch placement + actor (with quest relations) + inventory in parallel. The
      // bound-objective check needs quest relations before either interaction branch,
      // so load the full user up front.
      //
      // forceRegen MUST be false here: fetchUpdatedUser persists passive regen to
      // userData when forceRegen is true, which would add a DB write to EVERY overworld
      // click (including plain HOSTILE fights). We only need the in-memory user + quest
      // relations + settings. The battle snapshot is re-fetched/regenerated inside
      // initiateBattle, reward paths use atomic SQL increments, and isolated quest
      // assignment settles pending pools in its guarded entry write.
      let inventoryRecovered = false;
      const [storedPlacement, snapshot, useritems] = await Promise.all([
        fetchPlacement(ctx.drizzle, input.placementId),
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
          forceRegen: false,
        }),
        fetchUserItems(ctx.drizzle, ctx.userId, {
          onStaleMergeClaimRecovery: () => {
            inventoryRecovered = true;
          },
        }),
      ]);

      const {
        user: initialUser,
        settings,
        requiresUserRefresh,
        requiresProgressionRefresh,
        publishedAchievementIds,
        progressionQuestCandidates,
      } = snapshot;
      // Hydration can settle items before a dialog, battle or rejection.
      const settlement = getQuestSettlementChanges(snapshot, inventoryRecovered);
      const reject = (message: string) => ({
        ...errorResponse(message),
        ...settlement,
      });

      // Validate placement: must exist, be active, bind a still-AI template, and the
      // client's position version must match the authoritative server placement.
      if (!storedPlacement?.isActive || !storedPlacement.aiTemplate?.isAi) {
        return reject("This NPC is no longer here");
      }
      if (storedPlacement.interactionType === "AMBIENT") {
        return reject("It pays you no attention");
      }
      if (storedPlacement.positionVersion !== input.positionVersion) {
        return reject("The NPC has moved - refresh the map");
      }
      if (!initialUser) return reject("User does not exist");
      const readiness = prepareActionReadiness(initialUser, settings);
      if (readiness.error) return reject(readiness.error);
      const activeUser = readiness.user;

      // Validate actor state. The server derives where the NPC copy stands from its seed and the
      // clock; client coordinates are never trusted.
      if (activeUser.isBanned) return reject("You are banned");
      if (activeUser.travelFinishAt && activeUser.travelFinishAt > new Date()) {
        return reject("You are travelling");
      }
      const held = input.visit && verifyRunToken(input.visit, speakerVisit);
      const now = Date.now();
      if (
        input.visit &&
        (!input.dialogContentId ||
          !held ||
          now < held.at ||
          now - held.at >= NPC_VISIT_MS)
      )
        return reject(staleReply);
      const at = held ? held.at : now;
      const onStoredTile =
        input.copy === 0 &&
        storedPlacement.sectorType !== "biome" &&
        activeUser.sector === storedPlacement.sector &&
        activeUser.longitude === storedPlacement.longitude &&
        activeUser.latitude === storedPlacement.latitude;
      const stationary =
        storedPlacement.wanderRadius < 1 && !isMultiCopyPlacement(storedPlacement);
      // Without the sector map, only the stored first copy can be located (as on the map).
      const inReach = stationary
        ? onStoredTile
        : await fetchPublishedSectorMap(ctx.drizzle, activeUser.sector)
            .catch(() => null)
            .then((map) =>
              map
                ? isOverworldCopyInReach({
                    placement: storedPlacement,
                    copy: input.copy,
                    map,
                    pool: habitatSectorPool(storedPlacement.habitats),
                    player: activeUser,
                    timeMs: at,
                  })
                : onStoredTile,
            );
      if (!inReach) return reject("You are not standing on the NPC's tile");
      // Encounters happen where the player stands, wherever the NPC has roamed.
      const placement = {
        ...storedPlacement,
        sector: activeUser.sector,
        longitude: activeUser.longitude,
        latitude: activeUser.latitude,
      };

      // getNewTrackers checks delivery possession against `useritems`, the carried stacks of
      // the inventory fetched above, since fetchUpdatedUser only hydrates equipped items. The
      // shared consequence handler reads the stacks it takes from when it delivers.
      const carriedItems = useritems.filter((row) => isCarriedUserItem(row));
      const userForTrackers = {
        ...activeUser,
        items: carriedItems,
        useritems: carriedItems,
      };
      const ownedItemIds = carriedItems.map((i) => i.itemId);
      const noUserChange = getOverworldUnchangedPatch(requiresUserRefresh);
      // 1) Bound-objective sub-path (defeat_opponents | dialog | deliver_item).
      const boundCandidates = getBoundObjectiveCandidates(activeUser);
      const matchedBound = findActionableBoundObjective({
        activeQuests: boundCandidates,
        ownedItemIds,
        placementId: placement.id,
      });
      // Friendly-only objectives attached to a HOSTILE placement are malformed legacy content;
      // ignore them so they cannot make the ordinary hostile fight unreachable.
      const bound =
        matchedBound &&
        (placement.interactionType === "FRIENDLY" ||
          matchedBound.objective.task === "defeat_opponents")
          ? matchedBound
          : null;

      const visit = { user: activeUser, placement, copy: input.copy, at };
      if (input.dialogContentId) {
        // A stale answer must never become a delivery, fight or new mission roll.
        const source = bound?.objective.source;
        if (
          !bound ||
          source?.task !== "dialog" ||
          !source.nextObjectiveId.some(
            (reply) =>
              dialogChoiceContentId(reply.nextObjectiveId, source.id) ===
              input.dialogContentId,
          ) ||
          (source.liveSpeaker
            ? !held || held.turn !== speakerTurn(visit, bound.questId, source.id)
            : !!held)
        )
          return reject(staleReply);
      }

      if (bound) {
        if (activeUser.questParty?.questId === bound.questId) {
          if (bound.objective.task === "defeat_opponents") {
            const battle = await startQuestPartyEncounter({
              client: ctx.drizzle,
              user: activeUser,
              readiness,
              userId: ctx.userId,
              partyId: activeUser.questParty.id,
              objectiveId: bound.objective.id,
              atPlacementIds: new Set([placement.id]),
            });
            return {
              ...battle,
              ...settlement,
              ...getOverworldBattleResponseUpdate({
                requiresUserRefresh,
                requiresProgressionRefresh,
                battle,
              }),
            };
          }
          if (
            bound.objective.task === "dialog" &&
            activeUser.questParty.leaderId !== ctx.userId
          )
            return reject("The quest team leader chooses dialog branches");
        }
        // Defeat target: start a battle vs the placement's AI. The win is recorded by
        // the normal post-battle tracker path (updateUser -> getNewTrackers): the
        // player's questData is loaded into battle state and opponentAIs == this
        // placement's AI (derived at save).
        if (bound.objective.task === "defeat_opponents") {
          const full = bound.objective.source;
          const scaleTarget =
            "opponent_scaled_to_user" in full
              ? Boolean(full.opponent_scaled_to_user)
              : false;
          const scaleGains = "scaleGains" in full ? Number(full.scaleGains ?? 1) : 1;
          const battle = await startOverworldBattle({
            client: ctx.drizzle,
            placement,
            userId: ctx.userId,
            autoCombat: activeUser.defaultAutoCombat,
            readiness,
            scaleTarget,
            scaleGains,
            questBattleSource: { questId: bound.questId, objectiveId: full.id },
            givePools: "givePools" in full ? full.givePools : undefined,
            startingEffects:
              "applyBuffs" in full
                ? [...(full.applyBuffs ?? []), ...(full.applyDebuffs ?? [])]
                : [],
            forceKeepPools:
              "keepOriginalPools" in full ? full.keepOriginalPools : false,
            // Pyramid lifecycle/version guards apply even when the floor needs no ticket.
            questAttempt: findManagedQuestAttempt(activeUser.userQuests, bound.questId),
            allyAiIds: "allyAIs" in full ? expandAiCopies(full.allyAIs) : [],
          });
          return battle.success
            ? {
                success: true,
                ...settlement,
                message: battle.message,
                actionNotice: battle.actionNotice,
                battleId: battle.battleId,
                ...getOverworldBattleResponseUpdate({
                  requiresUserRefresh,
                  requiresProgressionRefresh,
                  battle,
                }),
              }
            : reject(battle.message);
        }

        // Two-step dialog: the first call returns the available branches; the user
        // picks one and re-submits with dialogContentId to advance + pay.
        if (bound.objective.task === "dialog" && !input.dialogContentId) {
          const result = await recoverIdleInteraction(ctx.drizzle, readiness, {
            success: true,
            // Empty message suppresses showMutationToast on the client (see item.ts /
            // combat.ts convention); the dialog modal opens off `data.dialog`, not the message.
            message: "",
            userPatch: noUserChange,
            dialog: toNpcDialog(bound, visit),
          });
          return { ...result, ...settlement };
        }
        const villageBlock = await getVillageChoiceBlock(
          ctx.drizzle,
          activeUser.userQuests?.find((entry) => entry.questId === bound.questId)?.quest
            ?.content,
          input.dialogContentId,
        );
        if (villageBlock) return reject(villageBlock);

        // getReward advances trackers (it internally calls getNewTrackers with the
        // dialog contentId + useritems on the user), marks the completed objective as
        // collected, and accumulates that objective's reward into `rewards`. This is the
        // same resolver checkRewards uses. commitQuestObjectiveRewards then performs the
        // exact shared post-completion sequence checkRewards uses (completion CAS +
        // revert, structural consequences, sensei mission bonus, tier-quest bootstrap /
        // repeatable-achievement re-arm, and the reward payout via updateRewards), so the
        // overworld path stays in parity with the canonical reward claim.
        const reward = getReward(
          userForTrackers,
          bound.questId,
          input.dialogContentId,
          settings,
          // The player is validated as standing on this placement's tile above, so a
          // bound deliver_item/objective resolves off the placement, not stored coords.
          new Set([placement.id]),
        );
        const { consequences, trackers, resolved, userQuest } = reward;

        // A loop may revisit the same question within the same timed conversation.
        // Carry its reset count through the existing tracker write.
        if (
          held &&
          consequences.some(
            (c) => c.type === "reset_quest" && c.ids.includes(bound.questId),
          )
        ) {
          const tracker = trackers.find((t) => t.id === bound.questId);
          if (tracker) tracker.speakerResets = (tracker.speakerResets ?? 0) + 1;
        }

        const claim = await commitQuestObjectiveRewards({
          client: ctx.drizzle,
          userId: ctx.userId,
          user: userForTrackers,
          ...reward,
          // Match only a real, persisted questHistory row. Achievements carry an in-memory
          // mock row (id === questId, no DB row) that would make existingHistory truthy and
          // skip the required INSERT in commitQuestObjectiveRewards — leaving the completion
          // CAS with no row to update (not_found). Excluding mocks lets that INSERT run.
          existingHistory:
            activeUser.userQuests?.find(
              (q) => q.questId === bound.questId && !isMockQuestHistoryRow(q),
            ) ?? null,
          readiness,
          // The active-NPC-mission slot is freed centrally by commitQuestObjectiveRewards on
          // terminal completion (questId-scoped IF, folded into updateRewards' userData write),
          // so this path needs no explicit clear.
        });

        // `already_completed` means the completion actually landed server-side on an earlier
        // (double-click / raced) claim; commitQuestObjectiveRewards is idempotent and the reward
        // was granted then, so surface it as success rather than a spurious "state changed" toast.
        // Only not_found / state_changed are genuinely retryable errors.
        if (claim.outcome === "already_completed") {
          return { success: true, message: "Interaction complete", ...settlement };
        }
        if (claim.outcome === "choice_pending") {
          return {
            ...reject(REWARD_CHOICE_PENDING_MESSAGE),
            rewardChoicePending: true,
          };
        }
        if (claim.outcome !== "claimed") {
          return reject("Quest state changed, please try again");
        }
        const messages = claim.rewardChoicePending
          ? [...claim.postNotifications, REWARD_CHOICE_READY_MESSAGE]
          : claim.postNotifications;

        const refreshed = getNewTrackers(userForTrackers, [{ task: "any" }]);
        userForTrackers.questData = refreshed.trackers;
        // When the chosen branch leads to another dialog at this same NPC, hand it back so the
        // client keeps the dialog open instead of making the player tap the NPC again.
        const nextBound = claim.rewardChoicePending
          ? null
          : findActionableBoundObjective({
              activeQuests: getBoundObjectiveCandidates(userForTrackers),
              ownedItemIds,
              placementId: placement.id,
            });
        const nextDialog =
          nextBound?.objective.task === "dialog" &&
          (!held || nextBound.questId === bound.questId) &&
          (!activeUser.questParty ||
            activeUser.questParty.questId !== nextBound.questId ||
            activeUser.questParty.leaderId === ctx.userId)
            ? toNpcDialog(nextBound, { ...visit, user: userForTrackers })
            : undefined;
        return actionReadinessResponse(
          {
            success: true,
            ...settlement,
            message: messages.join(" ") || (nextDialog ? "" : "Interaction complete"),
            rewardChoicePending: claim.rewardChoicePending,
            dialog: nextDialog,
            // A live conversation closes before the player sees the outcome. Use the
            // confirmed Logbook receipt even if none of its optional drops landed.
            ...(held && resolved && userQuest && !claim.rewardChoicePending
              ? {
                  resolved: true,
                  userQuest: {
                    questId: userQuest.questId,
                    quest: {
                      name: userQuest.quest.name,
                      successDescription: userQuest.quest.successDescription,
                    },
                  },
                  rewards: claim.rewards,
                  badges: claim.badges,
                  notifications: claim.postNotifications,
                }
              : {}),
            ...getQuestRewardProjectionUpdate({
              user: userForTrackers,
              requiresProgressionRefresh: !canProjectQuestProgression(
                snapshot,
                activeUser,
              ),
              userCacheEligible: claim.userCacheEligible,
              delta: claim.userDelta,
              consequences: refreshed.consequences,
              progressionQuestCandidates,
              publishedAchievementIds,
            }),
          },
          readiness,
          ctx.drizzle,
          claim.committedActivity,
        );
      }

      // 2) Plain HOSTILE fight (no matching bound objective).
      if (placement.interactionType === "HOSTILE") {
        const battle = await startOverworldBattle({
          client: ctx.drizzle,
          placement,
          userId: ctx.userId,
          autoCombat: activeUser.defaultAutoCombat,
          readiness,
          scaleTarget: true,
          scaleGains: 1,
        });
        return battle.success
          ? {
              success: true,
              ...settlement,
              message: battle.message,
              actionNotice: battle.actionNotice,
              battleId: battle.battleId,
              ...getOverworldBattleResponseUpdate({
                requiresUserRefresh,
                requiresProgressionRefresh,
                battle,
              }),
            }
          : reject(battle.message);
      }

      // A reachable delivery with missing items is still the intended interaction. Detect it
      // before the quest-giver fallback so clicking "Deliver" cannot spend a mission roll or
      // grant an unrelated quest merely because the possession-aware matcher skipped it.
      const missingDelivery = findActionableBoundObjective({
        activeQuests: boundCandidates,
        ownedItemIds,
        placementId: placement.id,
        ignoreItemOwnership: true,
      });
      if (missingDelivery?.objective.task === "deliver_item") {
        const source = missingDelivery.objective.source;
        const itemName = "item_name" in source ? source.item_name : "the required item";
        return reject(`You don't have ${itemName} to deliver.`);
      }

      // 3) Quest-giver sub-path: only reached when no bound objective is actionable.
      const result = await rollOverworldQuestGiver({
        ctx,
        visit,
        placement,
        readiness,
        snapshot,
        itemsChanged: settlement.itemsChanged,
      });
      return { ...result, ...settlement };
    }),
});

type SpeakerVisit = {
  user: OverworldActor;
  placement: { id: string; positionVersion: number };
  copy: number;
  at: number;
};

// Bind the server clock to this tile and reply only. Revalidate the authoritative
// placement and route at that instant on every turn, even after its patrol has moved.
const speakerTurn = (
  { user, placement, copy }: SpeakerVisit,
  questId: string,
  objectiveId: string,
) => {
  const entry = user.userQuests.find((q) => q.questId === questId);
  if (!entry || entry.endAt) return;
  return JSON.stringify([
    user.userId,
    user.sector,
    user.longitude,
    user.latitude,
    placement.id,
    placement.positionVersion,
    copy,
    questId,
    entry.id,
    entry.previousAttempts,
    entry.startedAt,
    entry.quest.updatedAt,
    user.questData?.find((tracker) => tracker.id === questId)?.speakerResets ?? 0,
    objectiveId,
  ]);
};

/** Both the live speaker and the text fallback use the same dialogue and answers. */
const toNpcDialog = (
  {
    questId,
    objective: { id, source },
  }: {
    questId: string;
    objective: ReturnType<
      typeof getBoundObjectiveCandidates
    >[number]["objectives"][number];
  },
  visit: SpeakerVisit,
) => {
  const turn =
    source.task === "dialog" && source.liveSpeaker && speakerTurn(visit, questId, id);
  return {
    objectiveId: id,
    speaker: turn
      ? {
          at: visit.at,
          visit: signRunToken({ turn, at: visit.at }),
          questName:
            visit.user.userQuests.find((q) => q.questId === questId)?.quest.name ?? "",
        }
      : undefined,
    description: source.description ?? "",
    branches:
      "nextObjectiveId" in source && Array.isArray(source.nextObjectiveId)
        ? source.nextObjectiveId
        : [],
  };
};

/** A giver can read the first Logbook choice aloud. Its answer never requires a visit token. */
function giverOpening(visit: SpeakerVisit, questId: string) {
  const entry = visit.user.userQuests.find((q) => q.questId === questId);
  if (!entry || entry.endAt || entry.completed) return;
  const { quest } = entry;
  const first = quest.content.objectives[0];
  if (
    quest.questType !== "overworld" ||
    !quest.consecutiveObjectives ||
    quest.teamEnabled ||
    first?.task !== "dialog" ||
    !first.liveSpeaker ||
    first.overworldPlacementId ||
    !first.nextObjectiveId.length
  )
    return;
  const tracker = visit.user.questData?.find((t) => t.id === questId);
  if (
    tracker &&
    (tracker.failed || getActiveObjective(quest, tracker)?.id !== first.id)
  )
    return;
  return {
    objectiveId: first.id,
    logbookQuestId: questId,
    speaker: { at: visit.at, questName: quest.name },
    description: first.description ?? "",
    branches: first.nextObjectiveId,
  };
}

/**
 * Spend the actor's daily roll on an NPC's quest pool, granting at most one quest.
 * Each pool row carries its own per-quest grant chance.
 */
const rollOverworldQuestGiver = async ({
  ctx,
  visit,
  placement,
  readiness,
  snapshot,
  itemsChanged,
}: {
  ctx: { drizzle: DrizzleClient; userId: string };
  visit: SpeakerVisit;
  placement: NonNullable<Awaited<ReturnType<typeof fetchPlacement>>>;
  readiness: ActionReadiness<OverworldActor>;
  snapshot: Awaited<ReturnType<typeof fetchUpdatedUser>>;
  itemsChanged?: boolean;
}) => {
  const { requiresUserRefresh, publishedAchievementIds } = snapshot;
  const activeUser = readiness.user;
  const noUserChange = getOverworldUnchangedPatch(requiresUserRefresh);
  const poolQuestIds = placement.questPool.map((p) => p.questId);
  if (poolQuestIds.length === 0) {
    return recoverIdleInteraction(ctx.drizzle, readiness, {
      success: true,
      message: "The NPC has nothing for you.",
      userPatch: noUserChange,
    });
  }
  const activeNpcQuestId = activeUser.activeNpcQuestId;
  if (activeNpcQuestId && poolQuestIds.includes(activeNpcQuestId)) {
    const dialog = giverOpening(visit, activeNpcQuestId);
    if (dialog)
      return recoverIdleInteraction(ctx.drizzle, readiness, {
        success: true,
        message: "",
        dialog,
        userPatch: noUserChange,
      });
  }
  const now = new Date();
  const poolPromise = listQuestsByIds(ctx.drizzle, poolQuestIds);
  // War lookup depends on the pool contents, but chaining it from the pool promise lets it
  // overlap the independent history and cooldown reads instead of adding another DB round-trip.
  const activeWarsPromise = poolPromise.then((pool) =>
    activeUser.villageId && pool.some((q) => q.questType === "war")
      ? fetchActiveWars(ctx.drizzle, activeUser.villageId)
      : [],
  );
  const [pool, prevByQuest, attemptRows, activeWars] = await Promise.all([
    poolPromise,
    listQuestHistoryForInteractWithOverworldAi(ctx.drizzle, ctx, poolQuestIds),
    selectUserQuestAttemptForInteractWithOverworldAi(ctx.drizzle, ctx, poolQuestIds),
    activeWarsPromise,
  ]);
  const attemptByQuest = new Map(attemptRows.map((r) => [r.questId, r.lastAttemptAt]));
  const historyByQuest = new Map(prevByQuest.map((r) => [r.questId, r]));
  const questsById = new Map(pool.map((q) => [q.id, q]));
  const allowedRanks = availableQuestLetterRanks(activeUser.rank);

  // Build the eligible pool, keeping each entry's chance; isAvailableUserQuests applies
  // the per-period cap.
  const eligible = placement.questPool
    .map((p) => {
      const q = questsById.get(p.questId);
      if (!q) return null;
      // Skip types the overworld pool can't grant: ones the centralized assigner can't start
      // (e.g. errand, whose daily cap only startRandom enforces — reaching assignQuestToUser
      // with one throws and strands the claimed slot), plus occupation/structure-gated types
      // (hunting/gathering/anbu/story/event) whose UI gate the overworld path can't enforce.
      if (!OVERWORLD_ASSIGNABLE_QUEST_TYPES.includes(q.questType)) return null;
      const prev = historyByQuest.get(q.id);
      const quota = questDailyQuota(q.questType, activeUser);
      const warEligible =
        q.questType !== "war" || (!!activeUser.villageId && activeWars.length > 0);
      const available =
        isAvailableUserQuests({ ...q, ...prev }, activeUser).check &&
        allowedRanks.includes(q.questRank) &&
        (!quota || quota.current < quota.limit) &&
        warEligible &&
        !questTypeConcurrentBlockMessage(q, activeUser) &&
        !attemptCapReached(
          { attemptDelay: q.attemptDelay, lastAttemptAt: attemptByQuest.get(q.id) },
          now,
        );
      if (!available) return null;
      return { quest: q, chance: p.chance, prev };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null);

  // Eligible-empty check BEFORE the daily-roll CAS so an empty pool costs no roll.
  if (eligible.length === 0) {
    return recoverIdleInteraction(ctx.drizzle, readiness, {
      success: true,
      message: emptyQuestGiverMessage({
        npcName: placement.aiTemplate?.username,
        interactionType: placement.interactionType,
        questPool: placement.questPool.map((p) => ({
          quest: questsById.get(p.questId) ?? null,
        })),
        canPlayHiddenQuests: canPlayHiddenQuests(getContentRole(activeUser)),
      }),
      userPatch: noUserChange,
    });
  }

  // The slot, rather than quest type, determines whether another NPC mission may start.
  const slottedQuestIsActive =
    !!activeNpcQuestId &&
    (activeUser.userQuests ?? []).some(
      (q) => q.questId === activeNpcQuestId && !q.endAt,
    );
  if (slottedQuestIsActive) {
    return recoverIdleInteraction(ctx.drizzle, readiness, {
      success: true,
      message: ACTIVE_NPC_MISSION_BLOCKED_MESSAGE,
      userPatch: noUserChange,
    });
  }

  // An open Logbook entry can predate the NPC slot. Resume the saved route
  // before recording a daily attempt that the assigner would have to reject.
  for (const { quest, prev } of eligible) {
    if (!prev) continue;
    const dialog = giverOpening(visit, quest.id);
    if (!dialog) continue;
    return recoverIdleInteraction(ctx.drizzle, readiness, {
      success: true,
      message: "",
      dialog,
      userPatch: noUserChange,
    });
  }

  // Record an attempt for every eligible cooldown quest, including a roll that grants nothing.
  const attemptRowsToInsert = eligible
    .filter((e) => e.quest.attemptDelay !== "none")
    .map((e) => ({
      userId: ctx.userId,
      questId: e.quest.id,
      lastAttemptAt: now,
    }));
  const recordAttempts = () =>
    attemptRowsToInsert.length > 0
      ? insertUserQuestAttemptForInteractWithOverworldAi(
          ctx.drizzle,
          attemptRowsToInsert,
          now,
        )
      : Promise.resolve();

  // Each quest owns [acc, acc+chance); a roll past the total grants nothing.
  const chosenId = pickWeightedQuest(
    eligible.map((e) => ({ questId: e.quest.id, chance: e.chance })),
    Math.random() * 100,
  );
  const chosen = chosenId ? eligible.find((e) => e.quest.id === chosenId) : undefined;
  if (!chosen) {
    await recordAttempts();
    return recoverIdleInteraction(ctx.drizzle, readiness, {
      success: true,
      message: "The NPC had nothing for you this time.",
      userPatch: noUserChange,
    });
  }

  // Claim the single active-NPC-mission slot atomically before granting. If the slot is
  // already taken (e.g. a concurrent interaction won the race), don't grant a second one.
  if (activeNpcQuestId) {
    await clearActiveNpcQuest({
      client: ctx.drizzle,
      userId: ctx.userId,
      questId: activeNpcQuestId,
    });
  }
  const claimed = await claimActiveNpcQuest({
    client: ctx.drizzle,
    userId: ctx.userId,
    questId: chosen.quest.id,
  });
  if (!claimed) {
    return actionReadinessResponse(
      {
        success: true,
        message: ACTIVE_NPC_MISSION_BLOCKED_MESSAGE,
        userPatch: undefined,
      },
      readiness,
      ctx.drizzle,
    );
  }
  const reservation = await updateUserDataForInteractWithOverworldAi(
    ctx.drizzle,
    ctx,
    readiness,
  );
  if (reservation.rowsAffected === 0) {
    await clearActiveNpcQuest({
      client: ctx.drizzle,
      userId: ctx.userId,
      questId: chosen.quest.id,
    });
    return errorResponse("You've reached your daily mission allowance.");
  }
  // The slot excludes competing assignments while the reserved usage is refunded on failure.
  const reservedAt = new Date();
  const releaseClaimedSlot = () =>
    releaseOverworldQuestReservation(
      ctx.drizzle,
      ctx.userId,
      chosen.quest.id,
      reservedAt,
    );
  let result: Awaited<ReturnType<typeof assignQuestToUser>>;
  try {
    await recordAttempts();
    result = await assignQuestToUser({
      client: ctx.drizzle,
      user: activeUser,
      quest: chosen.quest,
      source: "overworld_npc",
      overworldPlacementId: placement.id,
      prevAttempt: chosen.prev,
    });
  } catch (e) {
    await releaseClaimedSlot();
    throw e;
  }
  if (!result.success) {
    // Assign failed (e.g. cap/availability raced).
    await releaseClaimedSlot();
    return actionReadinessResponse(
      { ...errorResponse(result.message), userPatch: undefined },
      readiness,
      ctx.drizzle,
    );
  }
  // The player has just approached the quest giver. Let that same actor ask
  // the first question without a second interaction or another placement read.
  const first = chosen.quest.content.objectives[0];
  const opening =
    first?.task === "dialog" &&
    first.liveSpeaker &&
    first.overworldPlacementId === placement.id
      ? findActionableBoundObjective({
          activeQuests: getBoundObjectiveCandidates(activeUser),
          placementId: placement.id,
          ownedItemIds: [],
        })
      : null;
  const cacheUpdate =
    result.userCacheEligible &&
    canProjectQuestProgression(snapshot, activeUser) &&
    chosen.quest.questType !== "war"
      ? getUserProgressionUpdate(activeUser, publishedAchievementIds)
      : undefined;
  return actionReadinessResponse(
    {
      success: true,
      message: result.message,
      grantedQuestId: chosen.quest.id,
      dialog:
        opening?.questId === chosen.quest.id && opening.objective.id === first?.id
          ? toNpcDialog(opening, visit)
          : giverOpening(visit, chosen.quest.id),
      ...(cacheUpdate
        ? {
            ...cacheUpdate,
            // Passive settlement can change stacks beyond the quest's entry cost.
            inventoryChanges:
              requiresUserRefresh || itemsChanged ? undefined : result.inventoryChanges,
            ...getAssignedOverworldQuestUserUpdate({
              cacheUpdateUserPatch: cacheUpdate.userPatch,
              chosenQuestId: chosen.quest.id,
              activeUserDailyOverworldQuestRolls: activeUser.dailyOverworldQuestRolls,
            }),
          }
        : {}),
    },
    readiness,
    ctx.drizzle,
  );
};

/**
 * Start an OVERWORLD PvE battle against a placement's AI for a HOSTILE interaction
 * or quest-target fight, carrying any allies from its bound quest objective.
 * Ordinary placement fights omit allies; enemy identity comes from the placement.
 */
const startOverworldBattle = (opts: {
  client: DrizzleClient;
  placement: NonNullable<Awaited<ReturnType<typeof fetchPlacement>>>;
  userId: string;
  /** The player's stored defaultAutoCombat preference. */
  autoCombat: boolean;
  scaleTarget: boolean;
  scaleGains: number;
  allyAiIds?: string[];
  givePools?: number;
  startingEffects?: ZodAllTags[];
  questAttempt?: UserQuest;
  questBattleSource?: { questId: string; objectiveId: string };
  forceKeepPools?: boolean;
  /** Explicit NPC interactions recover only their initiating actor. */
  readiness?: ActionReadiness;
}) =>
  initiateBattle(
    {
      longitude: opts.placement.longitude,
      latitude: opts.placement.latitude,
      sector: opts.placement.sector,
      userIds: [opts.userId],
      cacheUserId: opts.userId,
      actionReadiness: opts.readiness,
      targetIds: [opts.placement.aiTemplateUserId],
      allyAiIds: opts.allyAiIds,
      givePools: opts.givePools,
      startingEffects: opts.startingEffects,
      questAttempt: opts.questAttempt,
      questBattleSource: opts.questBattleSource,
      forceKeepPools: opts.forceKeepPools,
      client: opts.client,
      scaleTarget: opts.scaleTarget,
      biome: "default",
      autoCombatUserIds: opts.autoCombat ? [opts.userId] : undefined,
    },
    "OVERWORLD",
    opts.scaleGains,
  );

/** A read-only NPC interaction still persists an opted-in recovery in its sole write phase. */
const recoverIdleInteraction = async <T extends { message?: string }>(
  client: DrizzleClient,
  readiness: ActionReadiness,
  response: T,
) => {
  if (!readiness.notice) return response;
  const claim = await claimUserSnapshot({
    client,
    userId: readiness.initial.userId,
    updatedAt: readiness.initial.updatedAt,
    readiness,
  });
  return claim.success
    ? actionReadinessResponse(response, readiness, client)
    : errorResponse("Your activity changed. Please try again.");
};

type OverworldActor = NonNullable<Awaited<ReturnType<typeof fetchUpdatedUser>>["user"]>;
