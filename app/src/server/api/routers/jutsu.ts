import { createHash } from "node:crypto";
import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import {
  getArrangedLoadoutUserUpdate,
  getCancelQueuedTrainingUserUpdate,
  getEvolveJutsuUserUpdate,
  getImportJutsuLoadoutUserUpdate,
  getSelectJutsuLoadoutUserUpdate,
  getStartedJutsuTrainingUpdate,
  getStartedJutsuUserUpdate,
  getTransferLevelUserUpdate,
  getUnequipAllJutsuUserUpdate,
  getUpdateUserJutsuOrderUserUpdate,
} from "@/deltas/jutsu";
import { getUserProgressionUpdate } from "@/deltas/profile";
import {
  COST_RESKIN_JUTSU,
  GeneralTypes,
  JUTSU_LEVEL_CAP,
  JUTSU_TRANSFER_COST,
  JUTSU_TRANSFER_MAX_LEVEL,
  JUTSU_TRANSFER_MINIMUM_LEVEL,
  RESKIN_LIMIT,
  TUTORIAL_JUTSU_ID,
} from "@/drizzle/constants";
import {
  aiProfile,
  type Jutsu,
  type JutsuLoadout,
  jutsu,
  jutsuLoadout,
  type UserData,
  type UserJutsuWithRelations,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import {
  DEFAULT_BASIC_HOTKEYS,
  findLoadoutHotkeyConflict,
} from "@/libs/combat/hotkeys";
import { hasAppearAnimation } from "@/libs/combat/util";
import {
  deletedReason,
  editedReason,
  outdateProposalsFor,
} from "@/libs/contentReview/outdate";
import {
  filterVisibleEvolutions,
  meetsEvolutionStatRequirements,
  validateEvolutionGraph,
} from "@/libs/evolution";
import type { JutsuEquipCap } from "@/libs/jutsu";
import {
  type ComputedJutsuLoadout,
  canEquipUnderCaps,
  computeJutsuLoadoutAssignments,
  computeJutsuLoadoutPreview,
  countEquippedByCap,
  filterFreeJutsuTransfers,
  getFreeTransfers,
  getJutsuCapFlags,
  getReskinnedUserJutsu,
  hasAnyJutsuEquipCap,
  type JutsuCapFlags,
} from "@/libs/jutsu";
import {
  getJutsuReskinMechanics,
  inheritJutsuReskinEffects,
} from "@/libs/jutsu/reskins";
import {
  arrangeJutsuLoadout,
  findJutsuEquipError,
  type JutsuLoadoutArrangement,
} from "@/libs/jutsuLoadout";
import { getJutsuMaxLevel } from "@/libs/jutsuProgression";
import {
  calcJutsuEquipLimit,
  canTrainJutsu,
  canUseJutsu,
  checkJutsuBloodlineItem,
  isJutsuTrainToLearnRestricted,
} from "@/libs/jutsuRequirements";
import { planJutsuLevels } from "@/libs/jutsuTraining";
import {
  buildMissingLoadouts,
  decideRename,
  resolveSelectableLoadout,
} from "@/libs/loadout";
import { effectiveMasteries } from "@/libs/mastery";
import { validateUserUpdateReason } from "@/libs/moderator";
import {
  filterQuestTrackersForDbPersist,
  getJutsuLearnedTrackerTasks,
  getNewTrackers,
} from "@/libs/quest";
import { getPublicQuestUser } from "@/libs/quest/projection";
import { liveQueueRows } from "@/libs/queue";
import { hasRequiredLevel, hasRequiredRank } from "@/libs/rank";
import { reservedContentDeletionError } from "@/libs/reservedContent";
import { hasRequiredSkill, isSkillVisible } from "@/libs/skillRequirements";
import { callDiscordContent } from "@/libs/socials";
import {
  calcJutsuTrainCost,
  calcJutsuTrainTime,
  findJutsuInTraining,
  isJutsuInTraining,
} from "@/libs/train";
import { fetchItemLoadouts } from "@/queries/item";
import {
  deleteActionLogForTransferLevel,
  deleteJutsuForDelete,
  deleteUserJutsuForDelete,
  deleteUserJutsuForForget,
  executeArrangeJutsuLoadout,
  executeRowsForSelectJutsuLoadout,
  executeTransferredForTransferLevel,
  executeUnequipAllJutsus,
  executeWriteForImportJutsuLoadout,
  fetchActiveLoadoutJutsuIds,
  fetchBloodlineJutsuReskins,
  fetchJutsu,
  fetchJutsuLoadouts,
  fetchReskin,
  fetchUserDataForSelectJutsuLoadout,
  fetchUserReskins,
  findBloodlineReskinById,
  findItemForUpdate,
  findJutsuForUpdate,
  findJutsuForUpdateReskin,
  findJutsuLoadoutForRenameLoadout,
  findJutsuReskinForAdjustUserJutsu,
  findJutsuReskinForEvolveJutsu,
  findJutsuReskinForUpdateReskin,
  findPetSpeciesForUpdate,
  findUserJutsuForForget,
  findUserJutsuForRemoveReskin,
  findUserJutsuForUpdateReskin,
  insertActionLogForAdjustUserJutsu,
  insertActionLogForClone,
  insertActionLogForCreateLinkedReskin,
  insertActionLogForDelete,
  insertActionLogForEvolveJutsu,
  insertActionLogForSaveJutsuFamily,
  insertActionLogForTransferLevel,
  insertActionLogForUpdateReskin,
  insertActionLogForUpdateReskin2,
  insertJutsuForClone,
  insertJutsuForCreate,
  insertJutsuForCreateLinkedReskin,
  insertJutsuLoadoutForInsertMissing,
  insertJutsuReskinForCreateReskin,
  insertUserJutsuForStartTraining,
  listActionLogForGetRecentTransfers,
  listBloodlineForGetJutsuRelations,
  listBloodrightForJutsuRelations,
  listItemForGetJutsuRelations,
  listJutsuForGetAll,
  listJutsuForGetAllNames,
  listJutsuForGetEvolutions,
  listJutsuForGetJutsuRelations,
  listJutsuForGetJutsuRelations2,
  listJutsuForGetJutsuRelations3,
  listJutsuForGetLinkedReskins,
  listJutsuForGetReskinParents,
  listJutsuForPrepareJutsuLoadoutImport,
  listJutsuForUpdate,
  listJutsuForUpdate2,
  listJutsuReskinForGetReskinsForJutsu,
  listJutsuRevisionsForGetAll,
  listPetSpeciesForUpdate,
  listQuestForGetJutsuRelations,
  listSkillTreeForGetJutsuRelations,
  listUserJutsuForGetReskin,
  listUserJutsuForUpdateReskin,
  selectBloodlineReskinForUpdate,
  selectJutsuForCreateLinkedReskin,
  selectJutsuForDelete,
  selectJutsuForDelete2,
  selectJutsuForSaveJutsuFamily,
  selectJutsuForSaveJutsuFamily2,
  selectJutsuLoadoutForImportJutsuLoadout,
  selectJutsuReskinForGetAllReskins,
  selectJutsuReskinForGetJutsuRelations,
  selectUserDataForFetchUserJutsus,
  selectUserDataForUpdateReskin,
  selectUserEquippedJutsus,
  selectUserJutsuEquipped,
  selectUserJutsuForFetchOwned,
  selectUserJutsuForFetchUserJutsus,
  selectUserJutsuForGetJutsuRelations,
  selectUserJutsuForStartTraining,
  selectUserJutsuWithDefinitionsForFetchUserJutsus,
  setUserJutsuReskin,
  trainOwnedJutsuLevelAtomically,
  updateJutsuForSaveJutsuFamily,
  updateJutsuForSaveJutsuFamily2,
  updateJutsuLoadoutForAppendJutsuIdToLoadoutAtomically,
  updateJutsuLoadoutForFillEmptyActive,
  updateJutsuLoadoutForRemoveJutsuIdFromLoadoutAtomically,
  updateJutsuLoadoutForRenameLoadout,
  updateJutsuLoadoutForSetLoadoutHotkeys,
  updateJutsuLoadoutIds,
  updateJutsuReskinForCreateReskin,
  updateJutsuReskinForEvolveJutsu,
  updateJutsuReskinForUpdateReskin,
  updateUserDataForCreateReskin,
  updateUserDataForWriteDefaultPointer,
  updateUserJutsuForAdjustUserJutsu,
  updateUserJutsuForEvolveJutsu,
  updateUserJutsuForRemoveReskin,
  updateUserJutsuForRollbackEquipIfOverCap,
  updateUserJutsuForStopTraining,
  updateUserJutsuForToggleEquip,
  updateUserJutsuForTryEquipUserJutsuAtomically,
  updateUserJutsuForUpdate,
  updateUserJutsuForUpdateReskin,
  updateUserJutsuForUpdateReskin2,
} from "@/queries/jutsu";
import { fetchJutsuEquipCaps } from "@/queries/jutsuEquipLimit";
import {
  debitUserMoney,
  fetchCanListHiddenContent,
  fetchContentViewerRole,
  fetchLoadoutUser,
  fetchUser,
  fetchViewerRole,
  findUserDataForGetUsername,
  incrementUserMoney,
  refundUserReputationPoints,
  selectUserMoney,
} from "@/queries/profile";
import { updateUserQuestData } from "@/queries/quests";
import { fetchStudents } from "@/queries/sensei";
import { findRequiredSkillTreeEntry } from "@/queries/skillTree";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { bloodlineDefinitions } from "@/server/utils/caches/bloodlineDefinitions";
import { jutsuDefinitions } from "@/server/utils/caches/jutsuDefinitions";
import { applyLoadoutRename, backfillLoadouts } from "@/server/utils/loadout";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { offsetPage } from "@/server/utils/pagination";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import {
  cancelQueuedJutsuTraining,
  enqueueJutsuLevels,
  fetchJutsuTrainingQueue,
  fetchQueuedJutsuIds,
  hasDueTimedJob,
  hasQueueRoom,
  MAX_JUTSU_LEVELS_PER_REQUEST,
  settleJutsuTrainingQueue,
} from "@/server/utils/userQueue";
import { calculateContentDiff } from "@/utils/diff";
import { fedJutsuLoadouts, getQueueTotalCapacity } from "@/utils/paypal";
import {
  canAccessHiddenSkillTree,
  canChangeContent,
  canEditJutsus,
  canModerateReskin,
  canReskinFreely,
  canTransferJutsu,
  canViewContentDefinition,
  getContentRole,
  isRestrictedToSelf,
} from "@/utils/permissions";
import { getNextUserSnapshotAt } from "@/utils/time";
import {
  JutsuValidator,
  type ZodAllTags,
  type ZodJutsuType,
} from "@/validators/combat";
import { publicChangeNoteSchema } from "@/validators/contentChange";
import {
  createLinkedJutsuSchema,
  type JutsuFilteringSchema,
  jutsuFilteringSchema,
  jutsuLevelTransferSchema,
  jutsuLoadoutChangeSchema,
  jutsuReskinCreateSchema,
  jutsuReskinUpdateSchema,
  type UserJutsuFilteringSchema,
  userJutsuFilteringSchema,
} from "@/validators/jutsu";
import {
  LOADOUT_SHARE_MAX_LENGTH,
  renameLoadoutSchema,
  setLoadoutHotkeysSchema,
  sharedIdSchema,
  sharedJutsuLoadoutTextSchema,
} from "@/validators/loadout";
import { idSchema } from "@/validators/misc";
import { QuestTracker } from "@/validators/objectives";
import { cancelQueuedJobInputSchema, queuedJobSchema } from "@/validators/train";
import { userDeltaResponseSchema } from "@/validators/userCache";
import { fetchUpdatedUser } from "./profile";

const jutsuTrainingQueueOutputSchema = z.object({
  capacity: z.number(),
  waiting: z.array(
    queuedJobSchema.extend({
      jutsuId: z.string(),
      name: z.string(),
      image: z.string().nullable(),
      reservedRyo: z.number(),
      /** The level this entry trains the jutsu to */
      level: z.number(),
    }),
  ),
});

/** Defer JSON decoding to preparation so malformed text uses the normal mutation response. */
const previewJutsuLoadoutSchema = z.object({
  loadoutId: sharedIdSchema,
  text: z.string().min(1).max(LOADOUT_SHARE_MAX_LENGTH),
});

/** Carry the preview fingerprint; the import endpoint recomputes recipient authorization. */
const importJutsuLoadoutSchema = previewJutsuLoadoutSchema.extend({
  previewToken: z.string().regex(/^[a-f0-9]{64}$/),
});

const getEvolutionsSchema = z.object({
  jutsuId: z.string(),
});

const evolveJutsuSchema = z.object({
  userJutsuId: z.string(),
  evolutionJutsuId: z.string(),
});

const getJutsuReskinSchema = z.object({ reskinId: z.string() });

const updateJutsuReskinSchema = getJutsuReskinSchema.extend({
  data: jutsuReskinUpdateSchema,
});

const updateJutsuSchema = z.object({
  id: z.string(),
  data: JutsuValidator,
  changeNote: publicChangeNoteSchema,
});

/** A confirmed equip change; its loadout is the order loaded before the change, a baseline
 *  for the client rather than a replacement for concurrent SQL appends. */
const jutsuEquipChangeSchema = z.object({
  equipped: z.boolean(),
  jutsuId: z.string(),
  loadout: z.object({ id: z.string(), jutsuIds: z.array(z.string()) }).optional(),
});

/** One loadout change with the stored order and the equipment the player saw. */
const arrangeLoadoutSchema = z.object({
  loadoutId: z.string(),
  change: jutsuLoadoutChangeSchema,
  expectedJutsuIds: z.array(z.string()),
  expectedEquippedIds: z.array(z.string()),
});

/** The stored order after a change, and the equipped jutsu in the order their slots show. */
const arrangedLoadoutSchema = z.object({
  loadoutId: z.string(),
  jutsuIds: z.array(z.string()),
  equippedJutsuIds: z.array(z.string()),
});

export const jutsuRouter = createTRPCRouter({
  getRecentTransfers: protectedProcedure
    .meta({
      mcp: { description: "Get user's recent jutsu level transfers" },
    })
    .query(async ({ ctx }) => {
      return await listActionLogForGetRecentTransfers(ctx.drizzle, ctx);
    }),
  transferLevel: protectedProcedure
    .meta({ mcp: { description: "Transfer levels between jutsus" } })
    .input(
      z.object({
        fromJutsuId: z.string(),
        toJutsuId: z.string(),
        transferLevels: z.number().int().min(1, "Must transfer at least 1 level"),
      }),
    )
    .output(
      userDeltaResponseSchema.extend({ transfer: jutsuLevelTransferSchema.optional() }),
    )
    .mutation(async ({ ctx, input }) => {
      // Query
      const transfer = input.transferLevels;
      const [user, userJutsus, queuedJutsuIds, recentTransfers] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserJutsus(ctx.drizzle, ctx.userId),
        fetchQueuedJutsuIds(ctx.drizzle, ctx.userId),
        listActionLogForGetRecentTransfers(ctx.drizzle, ctx),
      ]);
      const fromUserJutsu = userJutsus.find((j) => j.jutsuId === input.fromJutsuId);
      const fromJutsu = fromUserJutsu?.jutsu;
      const toUserJutsu = userJutsus.find((j) => j.jutsuId === input.toJutsuId);
      const toJutsu = toUserJutsu?.jutsu;
      const prevFreeTransfers = filterFreeJutsuTransfers(recentTransfers);
      // Guard
      if (queuedJutsuIds.has(input.fromJutsuId) || queuedJutsuIds.has(input.toJutsuId))
        return errorResponse(
          "Cancel queued training of these jutsu before transferring",
        );
      if (!fromJutsu) return errorResponse("Source jutsu not found");
      if (!toJutsu) return errorResponse("Target jutsu not found");
      if (fromJutsu.parentJutsuId)
        return errorResponse("Cannot transfer levels from an evolution jutsu");
      if (toJutsu.parentJutsuId)
        return errorResponse("Cannot transfer levels to an evolution jutsu");
      if (fromJutsu.jutsuType !== toJutsu.jutsuType) {
        return errorResponse("Jutsus must be of the same type");
      }
      if (fromJutsu.jutsuRank !== toJutsu.jutsuRank) {
        return errorResponse("Jutsus must be of the same rank");
      }
      if (fromUserJutsu.level < JUTSU_TRANSFER_MINIMUM_LEVEL) {
        return errorResponse(
          `Source jutsu must be at least ${JUTSU_TRANSFER_MINIMUM_LEVEL} to transfer levels`,
        );
      }
      if (fromUserJutsu.id === toUserJutsu.id)
        return errorResponse("Choose two different jutsu");
      if (
        isJutsuInTraining(fromUserJutsu, Date.now()) ||
        isJutsuInTraining(toUserJutsu, Date.now())
      )
        return errorResponse(
          "Wait for training to complete before transferring levels",
        );

      // Guard: Check that source has enough levels and target won't exceed maximum
      if (fromUserJutsu.level - transfer < 1) {
        return errorResponse("Source jutsu does not have enough levels to transfer");
      }
      if (toUserJutsu.level + transfer > JUTSU_TRANSFER_MAX_LEVEL) {
        return errorResponse("Target jutsu cannot exceed the maximum allowed level");
      }

      // Check if user has free transfers
      const transferCost = canTransferJutsu(user) ? 0 : JUTSU_TRANSFER_COST;
      const availFreeTransfers = getFreeTransfers(user.federalStatus);
      const usedTransfers = prevFreeTransfers.length;
      const needsReputation = usedTransfers >= availFreeTransfers;

      const cost = needsReputation ? transferCost : 0;
      if (user.reputationPoints < cost)
        return errorResponse("Not enough reputation points");
      // The transfer log is the free-transfer quota, so it is written first: a free
      // transfer's record claims its slot only while one is still unused, and a
      // transfer whose levels do not move withdraws its record again.
      const transferLogId = nanoid();
      const recorded = await retryOnDeadlock(() =>
        insertActionLogForTransferLevel(
          ctx.drizzle,
          transferLogId,
          ctx,
          transfer,
          fromJutsu,
          fromUserJutsu,
          toJutsu,
          toUserJutsu,
          needsReputation ? null : availFreeTransfers,
          user,
        ),
      );
      if (recorded.rowsAffected === 0)
        return errorResponse("Your free transfers changed. Please try again.");
      // Drizzle's update builder cannot change both ownership rows and the fee together.
      // This joined statement commits all three atomically; level and owner snapshot
      // guards reject stale transfers after concurrent progression or account changes.
      const transferred = await retryOnDeadlock(() =>
        executeTransferredForTransferLevel(
          ctx.drizzle,
          toUserJutsu,
          transfer,
          cost,
          user,
          fromUserJutsu,
          ctx,
        ),
      );
      if (transferred.rowsAffected === 0) {
        await deleteActionLogForTransferLevel(ctx.drizzle, transferLogId, ctx);
        return errorResponse("Your jutsu or balance changed. Please try again.");
      }

      return {
        success: true,
        ...getTransferLevelUserUpdate({ user, needsReputation, transferCost }),
        transfer: {
          fromUserJutsuId: fromUserJutsu.id,
          fromLevel: fromUserJutsu.level,
          toUserJutsuId: toUserJutsu.id,
          toLevel: toUserJutsu.level,
          levels: transfer,
        },
        message: needsReputation
          ? `Level transferred for ${transferCost} reputation points`
          : "Level transferred for free",
      };
    }),

  getAllNames: publicProcedure
    .meta({ mcp: { description: "Get all jutsu names and images" } })
    .query(async ({ ctx }) => {
      // Hidden jutsu only for content staff; signed-out callers skip the role lookup.
      const allowHidden = await fetchCanListHiddenContent(ctx.drizzle, ctx.userId);
      return await listJutsuForGetAllNames(ctx.drizzle, allowHidden);
    }),

  get: publicProcedure
    .meta({
      mcp: {
        description: "Get a specific jutsu by ID, or null if no such jutsu exists",
      },
    })
    .input(idSchema)
    .query(async ({ ctx, input }) => {
      const [result, viewerRole] = await Promise.all([
        fetchJutsu(ctx.drizzle, input.id),
        fetchViewerRole(ctx.drizzle, ctx.userId),
      ]);
      // React Query rejects undefined query data, so a missing jutsu resolves to null
      // and each page shows its own not-found state. A hidden jutsu is missing to
      // everyone but content editors.
      if (!result || !canViewContentDefinition(result, viewerRole)) return null;
      return result as Omit<typeof result, "effects"> & { effects: ZodAllTags[] };
    }),

  getAll: publicProcedure
    .meta({ mcp: { description: "Get paginated jutsus with filters" } })
    .input(
      jutsuFilteringSchema.extend({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(1000),
        hideAi: z.boolean().optional(),
        /** List the signed-in player's jutsu first, in catalogue order. */
        ownedFirst: z.boolean().optional(),
        /** Jutsu listed before all others, such as the player's favorites. */
        favoriteIds: z.array(z.string()).max(500).optional(),
        /** Opening active/queued jutsu, after favorites and before other learned jutsu. */
        trainingIds: z.array(z.string()).max(500).optional(),
        /**
         * Staff-made reskin variants (`reskinParentJutsuId` set): `exclude` keeps them off
         * the manual jutsu database, `only` lists them on the manual reskins page. Unset
         * lists both, as Training Grounds needs for players who own a bloodline reskin.
         */
        linkedReskins: z.enum(["exclude", "only"]).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { skip, cursorAfter } = offsetPage(input);

      // Hidden jutsu are listed only for content staff who ask for them
      const hiddenScope = await jutsuCatalogueHiddenScope(ctx, input.hidden);

      // Build the base DB filter
      const baseFilters = [
        ...jutsuDatabaseFilter(input, hiddenScope),
        ...(input.linkedReskins === "exclude"
          ? [isNull(jutsu.reskinParentJutsuId)]
          : []),
        ...(input.linkedReskins === "only"
          ? [isNotNull(jutsu.reskinParentJutsuId)]
          : []),
      ];

      const ownerId = input.ownedFirst ? (ctx.userId ?? undefined) : undefined;
      const priority = {
        ownerId,
        favoriteIds: input.favoriteIds,
        trainingIds: input.trainingIds,
      };
      // Rows carry revisions, and their definitions come from the shared cache.
      const revisions = await listJutsuRevisionsForGetAll(
        ctx.drizzle,
        baseFilters,
        input,
        skip,
        priority,
      );
      const definitions = await jutsuDefinitions.hydrate(ctx.drizzle, revisions);
      const results = definitions
        ? revisions.map((row) => definitions(row))
        : await listJutsuForGetAll(ctx.drizzle, baseFilters, input, skip, priority);

      // Post-filter to ensure constraints are satisfied within the same effect
      const filtered = filterByEffectConstraints(results, input);

      // Next cursor if more rows
      const nextCursor = cursorAfter(results);

      return {
        data: filtered,
        nextCursor: nextCursor,
      };
    }),

  getLoadouts: protectedProcedure
    .meta({ mcp: { description: "Get user's jutsu loadouts" } })
    .query(async ({ ctx }) => {
      const [loadouts, user, itemLoadouts] = await Promise.all([
        fetchJutsuLoadouts(ctx.drizzle, ctx.userId),
        fetchLoadoutUser(ctx.drizzle, ctx.userId),
        fetchItemLoadouts(ctx.drizzle, ctx.userId),
      ]);
      // Backfill any loadouts the user is entitled to but does not yet own. A
      // deterministic id + no-op upsert keeps concurrent reads from inserting
      // duplicates, and one batched insert avoids a round-trip per slot.
      const maxLoadouts = fedJutsuLoadouts(user);
      // A newly unlocked loadout must not reclaim a basic key assigned to an item.
      const itemKeys = new Set(
        itemLoadouts.flatMap((row) => Object.values(row.hotkeys)),
      );
      const hotkeys = Object.fromEntries(
        Object.entries(DEFAULT_BASIC_HOTKEYS)
          .filter(([, key]) => itemKeys.has(key))
          .map(([id]) => [id, ""]),
      );
      const missing = buildMissingLoadouts(
        ctx.userId,
        "jutsu",
        loadouts.length,
        maxLoadouts,
        {
          jutsuIds: [] as JutsuLoadout["jutsuIds"],
          hotkeys,
          customAi: false,
          aiProfile: null,
        },
        new Date(),
      );
      // Equipped jutsu belong in the active loadout. An empty active loadout, also one created
      // or activated now, lists the jutsu a player equipped before it existed or that never
      // reached it.
      const slots = [...loadouts, ...missing];
      const activeId = user?.jutsuLoadout ?? slots[0]?.id;
      const active = slots.find((row) => row.id === activeId);
      const equippedIds =
        activeId && active?.jutsuIds.length === 0
          ? (await selectUserEquippedJutsus(ctx.drizzle, ctx.userId)).map(
              (row) => row.jutsuId,
            )
          : [];
      const newIndex = missing.findIndex((row) => row.id === activeId);
      const newActive = missing[newIndex];
      if (newActive && equippedIds.length > 0) {
        missing[newIndex] = { ...newActive, jutsuIds: equippedIds };
      }
      const rows = await backfillLoadouts<
        JutsuLoadout & { aiProfile: { id: string } | null }
      >({
        loadouts,
        missing,
        maxLoadouts,
        currentPointer: user?.jutsuLoadout ?? null,
        insertMissing: (rows) => insertJutsuLoadoutForInsertMissing(ctx.drizzle, rows),
        writeDefaultPointer: (id) =>
          // Compare-and-swap: only set the default when no pointer exists yet, so
          // a concurrent select that set it first is not overwritten.
          updateUserDataForWriteDefaultPointer(ctx.drizzle, id, ctx),
      });
      // An existing loadout is filled only while it is still active and empty. A jutsu
      // unequipped meanwhile stays listed; toggling it on /jutsus settles that.
      const filled =
        activeId && !newActive && equippedIds.length > 0
          ? (
              await updateJutsuLoadoutForFillEmptyActive(
                ctx.drizzle,
                activeId,
                ctx.userId,
                equippedIds,
              )
            ).rowsAffected === 1
          : false;
      if (user?.jutsuLoadout) {
        return filled
          ? rows.map((row) =>
              row.id === activeId ? { ...row, jutsuIds: equippedIds } : row,
            )
          : rows;
      }
      // The first active loadout may take over AI rules the player wrote before owning one.
      return (await fetchJutsuLoadouts(ctx.drizzle, ctx.userId)).slice(0, maxLoadouts);
    }),

  selectJutsuLoadout: protectedProcedure
    .meta({ mcp: { description: "Select a jutsu loadout" } })
    .input(idSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // The stored profile carries the relations canUseJutsu reads (bloodline, village,
      // items, skills, titles). Selecting has no status requirement, so it needs no readiness.
      const [caps, loadouts, user, userjutsus] = await Promise.all([
        fetchJutsuEquipCaps(ctx.drizzle),
        fetchJutsuLoadouts(ctx.drizzle, ctx.userId),
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchUserJutsus(ctx.drizzle, ctx.userId),
      ]);
      // Pass the validator here (full user relations are loaded) so a stale
      // loadout cannot re-equip hidden/ineligible jutsu or exceed equip caps.
      const id = input.id;
      const masteries = effectiveMasteries(user);
      const result = await selectJutsuLoadout(
        ctx.drizzle,
        id,
        loadouts,
        userjutsus,
        user,
        (jutsuIds) =>
          computeJutsuLoadoutAssignments({
            caps,
            jutsuIds,
            userjutsus,
            user,
            masteries,
          }),
      );
      const loadout = loadouts.find((loadout) => loadout.id === id);
      return "aiProfileId" in result && loadout
        ? {
            ...result,
            ...getSelectJutsuLoadoutUserUpdate({
              id,
              loadoutJutsuIds: loadout.jutsuIds,
              aiProfileId: result.aiProfileId,
              equippedJutsus: result.jutsus,
            }),
          }
        : result;
    }),

  /** Return eligibility and a confirmation fingerprint without editing slots or equipment. */
  previewJutsuLoadout: protectedProcedure
    .input(previewJutsuLoadoutSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await prepareJutsuLoadoutImport(ctx.drizzle, ctx.userId, input);
      if (!result.success) return result;
      return {
        success: true as const,
        message: "Loadout preview ready",
        // The token also confirms the destination's settings and the active slot.
        preview: {
          ...result.preview,
          destination: result.loadout,
          activeId: result.user.jutsuLoadout,
        },
      };
    }),

  /** Revalidate the preview, preserve the destination name and equip active imports atomically. */
  importJutsuLoadout: protectedProcedure
    .input(importJutsuLoadoutSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await prepareJutsuLoadoutImport(ctx.drizzle, ctx.userId, input);
      if (!result.success) return result;
      if (input.previewToken !== result.preview.token) {
        return errorResponse(
          "Loadout or eligibility changed. Preview again before replacing.",
        );
      }
      const { loadout, user, userjutsus, preview, cacheUpdate } = result;
      if (preview.jutsuIds.length === 0) {
        return errorResponse(
          "No usable jutsu to import. The loadout was left unchanged.",
        );
      }
      const isActive = user.jutsuLoadout === loadout.id;
      const appliedUpdate = cacheUpdate
        ? {
            ...cacheUpdate,
            ...getImportJutsuLoadoutUserUpdate({
              cacheUpdateUserPatch: cacheUpdate.userPatch,
              isActive,
              loadoutId: loadout.id,
              previewJutsuIds: preview.jutsuIds,
            }),
          }
        : {};
      const guard = and(
        eq(jutsuLoadout.id, loadout.id),
        eq(jutsuLoadout.userId, ctx.userId),
        eq(userData.userId, ctx.userId),
        eq(jutsuLoadout.name, loadout.name),
        eq(jutsuLoadout.customAi, loadout.customAi),
        sql`${aiProfile.id} <=> ${loadout.aiProfile?.id ?? null}`,
        sql`${jutsuLoadout.hotkeys} = CAST(${JSON.stringify(loadout.hotkeys)} AS JSON)`,
        sql`${jutsuLoadout.jutsuIds} = CAST(${JSON.stringify(loadout.jutsuIds)} AS JSON)`,
        sql`${userData.jutsuLoadout} <=> ${user.jutsuLoadout}`,
        eq(userData.federalStatus, user.federalStatus),
        eq(userData.staffAccount, user.staffAccount),
      );
      const sameIds =
        JSON.stringify(loadout.jutsuIds) === JSON.stringify(preview.jutsuIds);
      if (
        sameIds &&
        (!isActive ||
          userjutsus.every(
            (entry) => entry.equipped === preview.jutsuIds.includes(entry.jutsuId),
          ))
      ) {
        // Confirm the no-op against one current snapshot, including equipment for
        // an active destination, before acknowledging the import without a write.
        const current = await selectJutsuLoadoutForImportJutsuLoadout(
          ctx.drizzle,
          guard,
        );
        const equippedIds = current.flatMap((entry) =>
          entry.jutsuId === null ? [] : [entry.jutsuId],
        );
        if (
          current.length === 0 ||
          (isActive &&
            (equippedIds.length !== preview.jutsuIds.length ||
              equippedIds.some((id) => !preview.jutsuIds.includes(id))))
        ) {
          return errorResponse("Loadout changed. Preview again before replacing.");
        }
        return { success: true, message: "Loadout already matches", ...appliedUpdate };
      }

      // Drizzle's update builder targets one table; joined SQL keeps saved order
      // and equipped flags together in one statement, without a transaction.
      // Snapshot guards also stop a concurrent selection, rename, allowance change,
      // or edit from being overwritten between revalidation and this write.
      const changed = await retryOnDeadlock(() =>
        executeWriteForImportJutsuLoadout(ctx.drizzle, isActive, preview, guard),
      );
      if (changed.rowsAffected === 0) {
        return errorResponse("Loadout changed. Preview again before replacing.");
      }
      return { success: true, message: "Loadout replaced", ...appliedUpdate };
    }),

  /** Jutsu a reskin may be built on; unreleased ones are listed for content editors only. */
  getReskinParents: protectedProcedure.query(async ({ ctx }) => {
    const [allowHidden, parents] = await Promise.all([
      fetchCanListHiddenContent(ctx.drizzle, ctx.userId),
      listJutsuForGetReskinParents(ctx.drizzle),
    ]);
    return parents.flatMap(({ hidden, ...parent }) =>
      allowHidden || !hidden ? [parent] : [],
    );
  }),

  /** Jutsu linked to a bloodline reskin; hidden ones are listed for content editors only. */
  getLinkedReskins: publicProcedure.input(idSchema).query(async ({ ctx, input }) => {
    const [linked, viewerRole] = await Promise.all([
      listJutsuForGetLinkedReskins(ctx.drizzle, input),
      fetchViewerRole(ctx.drizzle, ctx.userId),
    ]);
    return linked.filter((row) => canViewContentDefinition(row, viewerRole));
  }),

  createLinkedReskin: protectedProcedure
    .input(createLinkedJutsuSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, reskin] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findBloodlineReskinById(ctx.drizzle, input.bloodlineReskinId),
      ]);
      if (user.isBanned || !canChangeContent(user.role))
        return errorResponse("Not allowed");
      if (!reskin) return errorResponse("Bloodline reskin not found");
      // Match family saves' jutsu-before-group lock order, so creation cannot copy
      // stale mechanics or race parent conversion/deletion or group deletion.
      return retryOnDeadlock(() =>
        ctx.drizzle.transaction(async (tx) => {
          const [parent] = await selectJutsuForCreateLinkedReskin(tx, input);
          if (!parent || parent.reskinParentJutsuId || parent.jutsuRank === "H") {
            return errorResponse("Select a non-reskin parent jutsu");
          }
          if (parent.bloodlineId !== reskin.bloodlineId)
            return errorResponse("Parent jutsu must belong to this bloodline");
          const [currentGroup] = await selectBloodlineReskinForUpdate(tx, reskin.id);
          if (!currentGroup || currentGroup.bloodlineId !== parent.bloodlineId)
            return errorResponse("Bloodline reskin changed; refresh before creating");
          const id = nanoid();
          const name = `${reskin.name.slice(0, 70)}: ${parent.name.slice(0, 70)} - ${id}`;
          await insertJutsuForCreateLinkedReskin(tx, parent, id, name, reskin);
          await insertActionLogForCreateLinkedReskin(tx, ctx, id, parent, reskin, name);
          return { success: true, message: id };
        }),
      );
    }),

  create: protectedProcedure.output(baseServerResponse).mutation(async ({ ctx }) => {
    const user = await fetchUser(ctx.drizzle, ctx.userId);
    if (user.isBanned)
      return errorResponse("You are banned and cannot perform this action");
    if (canChangeContent(user.role)) {
      const id = nanoid();
      await insertJutsuForCreate(ctx.drizzle, id);
      return { success: true, message: id };
    } else {
      return errorResponse(`Not allowed to create jutsu`);
    }
  }),

  clone: protectedProcedure
    .meta({ mcp: { description: "Clone an existing jutsu (content editors)" } })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, source] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchJutsu(ctx.drizzle, input.id),
      ]);
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!canChangeContent(user.role))
        return errorResponse("Not allowed to clone jutsu");
      if (!source) return errorResponse("Jutsu not found");

      const id = nanoid();
      const suffix = ` - copy ${id}`;
      const name = `${source.name.slice(0, 191 - suffix.length)}${suffix}`;
      // The copy and its provenance must commit together; an audit failure must not
      // leave an unlogged copy and invite a duplicate on retry.
      await ctx.drizzle.transaction(async (tx) => {
        await insertJutsuForClone(tx, source, id, name);
        await insertActionLogForClone(tx, ctx, id, source, name);
      });
      return { success: true, message: id };
    }),

  delete: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query in parallel for performance
      const [user, entry, relations] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchJutsu(ctx.drizzle, input.id),
        getJutsuRelations(ctx.drizzle, input.id),
      ]);
      // Guard
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!entry) return errorResponse("Jutsu not found");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      const reservedError = reservedContentDeletionError("jutsu", entry.id);
      if (reservedError) return errorResponse(reservedError);
      const blockers = describeJutsuRelations(relations);
      if (blockers.length > 0) {
        return errorResponse(
          `Jutsu is being used by: ${blockers.join(", ")}. So you cannot delete it.`,
        );
      }
      // Mutate. The transaction locks the jutsu row before re-reading its reskins, the
      // lock reskin creation takes first, so no reskin can link to it between the child
      // check and the delete; a plain DELETE ... NOT EXISTS would check a stale snapshot.
      const deleted = await retryOnDeadlock(() =>
        ctx.drizzle.transaction(async (tx) => {
          await selectJutsuForDelete(tx, input);
          const children = await selectJutsuForDelete2(tx, input);
          if (children.length) return false;
          const result = await deleteJutsuForDelete(tx, input);
          return result.rowsAffected === 1;
        }),
      );
      if (!deleted)
        return errorResponse(
          "Unlink or delete its reskins and Bloodright options before deleting this jutsu",
        );
      await Promise.all([
        deleteUserJutsuForDelete(ctx.drizzle, input),
        insertActionLogForDelete(ctx.drizzle, ctx, entry),
      ]);
      await outdateProposalsFor(
        ctx.drizzle,
        "JUTSU",
        [entry.id],
        deletedReason("JUTSU", entry.name, user.username),
      );
      return { success: true, message: `Jutsu deleted` };
    }),

  forget: protectedProcedure
    .meta({ mcp: { description: "Forget a learned jutsu" } })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // The deletion itself checks ownership and the training queue.
      const deleted = await deleteUserJutsuForForget(ctx.drizzle, input, ctx);
      if (deleted.rowsAffected === 1) {
        return { success: true, message: "Jutsu forgotten" };
      }
      // A row that is still there was kept by its queued training.
      const kept = await findUserJutsuForForget(ctx.drizzle, input, ctx);
      return errorResponse(
        kept
          ? "Cancel queued training of this jutsu before forgetting it"
          : "Could not find jutsu to delete",
      );
    }),

  getEvolutions: publicProcedure
    .meta({
      mcp: {
        description: "Get all evolution jutsus for a parent jutsu",
      },
    })
    .input(getEvolutionsSchema)
    .query(async ({ ctx, input }) => {
      const [viewerRole, evolutions] = await Promise.all([
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
        listJutsuForGetEvolutions(ctx.drizzle, input),
      ]);
      return filterVisibleEvolutions(evolutions, canChangeContent(viewerRole));
    }),

  evolveJutsu: protectedProcedure
    .meta({ mcp: { description: "Evolve a jutsu into its evolution" } })
    .input(evolveJutsuSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [
        snapshot,
        userJutsus,
        evolutionJutsu,
        allLoadouts,
        conflictingReskin,
        queuedJutsuIds,
        caps,
      ] = await Promise.all([
        fetchUpdatedUser({ client: ctx.drizzle, userId: ctx.userId }),
        fetchUserJutsus(ctx.drizzle, ctx.userId),
        fetchJutsu(ctx.drizzle, input.evolutionJutsuId),
        fetchJutsuLoadouts(ctx.drizzle, ctx.userId),
        findJutsuReskinForEvolveJutsu(ctx.drizzle, ctx, input),
        fetchQueuedJutsuIds(ctx.drizzle, ctx.userId),
        fetchJutsuEquipCaps(ctx.drizzle),
      ]);
      const initialUser = snapshot.user;
      // Guards
      if (!initialUser) return errorResponse("User not found");
      const readiness = prepareActionReadiness(initialUser, snapshot.settings);
      if (readiness.error) return errorResponse(readiness.error);
      const user = readiness.user;
      if (!evolutionJutsu) return errorResponse("Evolution jutsu not found");
      if (!evolutionJutsu.parentJutsuId)
        return errorResponse("Target jutsu is not an evolution");
      if (evolutionJutsu.hidden && !canChangeContent(getContentRole(user)))
        return errorResponse("This evolution is not yet available");
      const userJutsuObj = userJutsus.find((j) => j.id === input.userJutsuId);
      if (!userJutsuObj) return errorResponse("You don't own this jutsu");
      if (queuedJutsuIds.has(userJutsuObj.jutsuId))
        return errorResponse("Cancel queued training of this jutsu before evolving it");
      if (isJutsuInTraining(userJutsuObj, Date.now()))
        return errorResponse(
          "This jutsu is currently being trained. Wait for training to complete before evolving.",
        );
      const evolutionLevel = getJutsuMaxLevel(userJutsuObj.jutsu);
      if (userJutsuObj.level < evolutionLevel)
        return errorResponse(
          `Jutsu must be at max level (${evolutionLevel}) to evolve`,
        );
      if (userJutsuObj.jutsuId !== evolutionJutsu.parentJutsuId)
        return errorResponse("This jutsu cannot evolve into the target evolution");
      if (userJutsus.some((j) => j.jutsuId === input.evolutionJutsuId))
        return errorResponse("You already have this evolved jutsu");
      if (!hasRequiredRank(user.rank, evolutionJutsu.requiredRank))
        return errorResponse("You don't meet the rank requirement for this evolution");
      if (!hasRequiredLevel(user.level, evolutionJutsu.requiredLevel))
        return errorResponse("You don't meet the level requirement for this evolution");
      if (!meetsEvolutionStatRequirements(evolutionJutsu, user))
        return errorResponse("You don't meet the stat requirements for this evolution");
      if (!canUseJutsu(evolutionJutsu, user, true, undefined, true))
        return errorResponse(
          "You don't meet all requirements for this evolution (village, bloodline, or element restrictions)",
        );
      if (!checkJutsuBloodlineItem(evolutionJutsu, user.items))
        return errorResponse(
          "You don't have the required bloodline item equipped for this evolution",
        );
      // Quest tracking
      const { trackers, consequences, questIdsUpdated } = getNewTrackers(
        user,
        getJutsuLearnedTrackerTasks(evolutionJutsu),
      );
      const questDataForDb = filterQuestTrackersForDbPersist(trackers, user);
      const evolutionCapFlags = getJutsuCapFlags(evolutionJutsu);
      const isRestrictedEquipType =
        hasAnyJutsuEquipCap(evolutionCapFlags, caps) ||
        !hasRequiredSkill(evolutionJutsu, user);
      // Single compare-and-swap update that applies every userJutsu-row change at once:
      // - jutsuId/level/experience/finishTraining — the evolution itself
      // - equipped — force off for restricted types to avoid cap overflows
      // - reskinId — on reskin-collision, re-point to the existing historical row so
      //   the user's evolved jutsu activates the slot they already own
      // The CAS WHERE guards against double-evolve on retry/double-submit.
      const evolveResult = await updateUserJutsuForEvolveJutsu(
        ctx.drizzle,
        input,
        isRestrictedEquipType,
        userJutsuObj,
        conflictingReskin,
        ctx,
        readiness,
        questDataForDb,
      );
      if (evolveResult.rowsAffected === 0)
        return errorResponse("Evolution failed - jutsu may have already been evolved");
      // Replace old jutsu ID with evolved ID across all user loadouts.
      // Restricted equip types are force-unequipped post-evolution to avoid cap overflows.
      const oldJutsuId = userJutsuObj.jutsu.id;
      const loadoutsToUpdate = allLoadouts
        .filter(
          (loadout) =>
            loadout.jutsuIds.includes(oldJutsuId) ||
            (isRestrictedEquipType &&
              loadout.jutsuIds.includes(input.evolutionJutsuId)),
        )
        .map((loadout) => ({
          id: loadout.id,
          jutsuIds: isRestrictedEquipType
            ? loadout.jutsuIds.filter(
                (id) => id !== oldJutsuId && id !== input.evolutionJutsuId,
              )
            : loadout.jutsuIds.map((id) =>
                id === oldJutsuId ? input.evolutionJutsuId : id,
              ),
        }));
      await Promise.all([
        ...loadoutsToUpdate.map((loadout) =>
          updateJutsuLoadoutIds(ctx.drizzle, loadout.jutsuIds, loadout.id),
        ),
        // No-collision reskin carry-forward: update the reskin row's jutsuId so
        // createReskin's by-jutsuId lookup still works after evolution. (The
        // collision case is already handled above in the merged userJutsu update,
        // where reskinId is re-pointed to the pre-existing historical row. The
        // parent reskin row is left as an orphaned historical record there,
        // consistent with removeReskin behaviour.)
        ...(userJutsuObj.reskinId && !conflictingReskin
          ? [
              updateJutsuReskinForEvolveJutsu(
                ctx.drizzle,
                input,
                { reskinId: userJutsuObj.reskinId },
                ctx,
              ),
            ]
          : []),
        insertActionLogForEvolveJutsu(
          ctx.drizzle,
          ctx,
          userJutsuObj,
          evolutionJutsu,
          input,
        ),
      ]);
      const activeLoadout = loadoutsToUpdate.find(
        (loadout) => loadout.id === user.jutsuLoadout,
      );
      const progression =
        snapshot.requiresProgressionRefresh === false &&
        consequences.length === 0 &&
        !user.userQuests.some(
          (entry) =>
            questIdsUpdated.includes(entry.questId) &&
            (entry.quest.teamEnabled ||
              ["tier", "daily", "achievement"].includes(entry.quest.questType)),
        )
          ? getUserProgressionUpdate(
              { ...user, questData: trackers },
              snapshot.publishedAchievementIds,
            )
          : undefined;
      return actionReadinessResponse(
        {
          success: true,
          message: `Evolved into ${evolutionJutsu.name}!`,
          ...(progression
            ? {
                ...progression,
                ...getEvolveJutsuUserUpdate({
                  progressionUserPatch: progression.userPatch,
                  activeLoadout,
                  userJutsus,
                  previousJutsuId: oldJutsuId,
                  evolutionJutsuId: input.evolutionJutsuId,
                  isRestrictedEquipType,
                }),
              }
            : {}),
        },
        readiness,
        ctx.drizzle,
      );
    }),

  /** Validate content and species/default-loadout compatibility before saving a jutsu. */
  update: protectedProcedure
    .input(updateJutsuSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query in parallel for performance
      const [
        user,
        entry,
        relations,
        requiredSkill,
        jutsuWithName,
        parent,
        siblings,
        evolutionGraph,
        requiredItem,
        reskinParent,
        reskinGroup,
        requiredSpecies,
        defaultSpecies,
      ] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchJutsu(ctx.drizzle, input.id),
        getJutsuRelations(ctx.drizzle, input.id),
        input.data.requiredSkillId
          ? findRequiredSkillTreeEntry(ctx.drizzle, {
              data: { requiredSkillId: input.data.requiredSkillId },
            })
          : Promise.resolve(null),
        findJutsuForUpdate(ctx.drizzle, input),
        input.data.parentJutsuId
          ? fetchJutsu(ctx.drizzle, input.data.parentJutsuId)
          : Promise.resolve(null),
        input.data.parentJutsuId
          ? listJutsuForUpdate(ctx.drizzle, {
              data: { parentJutsuId: input.data.parentJutsuId },
            })
          : Promise.resolve([]),
        input.data.parentJutsuId
          ? listJutsuForUpdate2(ctx.drizzle)
          : Promise.resolve([]),
        input.data.requiredBloodlineItemId && !input.data.reskinParentJutsuId
          ? findItemForUpdate(ctx.drizzle, {
              data: { requiredBloodlineItemId: input.data.requiredBloodlineItemId },
            })
          : Promise.resolve(null),
        input.data.reskinParentJutsuId
          ? fetchJutsu(ctx.drizzle, input.data.reskinParentJutsuId)
          : Promise.resolve(null),
        input.data.bloodlineReskinId
          ? findBloodlineReskinById(ctx.drizzle, input.data.bloodlineReskinId)
          : Promise.resolve(null),
        input.data.requiredPetSpeciesId
          ? findPetSpeciesForUpdate(ctx.drizzle, {
              data: { requiredPetSpeciesId: input.data.requiredPetSpeciesId },
            })
          : Promise.resolve(null),
        input.data.requiredPetSpeciesId
          ? listPetSpeciesForUpdate(ctx.drizzle, input)
          : Promise.resolve([]),
      ]);
      if (input.data.reskinParentJutsuId) {
        if (
          !reskinParent ||
          reskinParent.id === input.id ||
          reskinParent.reskinParentJutsuId ||
          reskinParent.jutsuRank === "H"
        ) {
          return errorResponse("Select a different, non-reskin parent jutsu");
        }
        if (
          input.data.parentJutsuId ||
          relations.childEvolutions.length ||
          relations.linkedReskins.length
        ) {
          return errorResponse(
            "Reskins cannot have evolution links or reskin children",
          );
        }
        input.data = {
          ...input.data,
          ...getJutsuReskinMechanics(reskinParent),
          jutsuRank: "H",
          effects: inheritJutsuReskinEffects(reskinParent.effects, input.data.effects),
        };
      }
      if (
        input.data.bloodlineReskinId &&
        (!input.data.reskinParentJutsuId ||
          !reskinGroup ||
          reskinGroup.bloodlineId !== input.data.bloodlineId)
      ) {
        return errorResponse(
          "Bloodline reskin must match the linked parent's bloodline",
        );
      }
      if (
        input.data.requiredSkillId &&
        !input.data.reskinParentJutsuId &&
        !requiredSkill
      ) {
        return errorResponse("Select a valid SkillTree skill entry");
      }
      if (
        input.data.requiredPetSpeciesId &&
        (input.data.jutsuType !== "PETS" || !requiredSpecies)
      )
        return errorResponse("Select a valid companion species for a PETS jutsu");
      if (
        defaultSpecies.some((species) => species.id !== input.data.requiredPetSpeciesId)
      )
        return errorResponse("This jutsu is a default for another companion species");
      // Guard
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!entry) return errorResponse("Jutsu not found");
      if (jutsuWithName && jutsuWithName.id !== entry.id)
        return errorResponse("Jutsu name already exists");
      if (entry.id === TUTORIAL_JUTSU_ID && input?.data?.hidden)
        return errorResponse("Cannot hide tutorial jutsu");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      // A required bloodline item must belong to the jutsu's own bloodline, otherwise the
      // in-combat gate could never be satisfied (or would gate on an unrelated item).
      if (input.data.requiredBloodlineItemId && !input.data.reskinParentJutsuId) {
        if (!input.data.bloodlineId)
          return errorResponse("Set a bloodline before requiring a bloodline item");
        if (!requiredItem) return errorResponse("Required bloodline item not found");
        if (requiredItem.bloodlineId !== input.data.bloodlineId)
          return errorResponse(
            "The required bloodline item must belong to the jutsu's bloodline",
          );
      }
      if (!input.data.injectableInBattle) {
        const injectors = describeJutsuInjectors(relations);
        if (injectors.length > 0) {
          return errorResponse(
            `Jutsu is being injected by: ${injectors.join(", ")}. So you cannot disable it.`,
          );
        }
      }
      // Validate that at least one effect has both appearAnimation and appearSfx
      if (!input.data.hidden && !hasAppearAnimation(input.data.effects)) {
        return errorResponse(
          "At least one effect must have both appearAnimation and appearSfx defined",
        );
      }
      if (input.data.jutsuType === "AI" && input.data.parentJutsuId) {
        return errorResponse("AI jutsus cannot be evolutions");
      }
      if (input.data.jutsuType === "AI" && relations.childEvolutions.length > 0) {
        return errorResponse("AI jutsus cannot have evolution children");
      }
      // Validate evolution chain constraints
      if (input.data.parentJutsuId) {
        if (parent?.jutsuType === "AI")
          return errorResponse("AI jutsus cannot be evolution parents");
        if (parent?.reskinParentJutsuId)
          return errorResponse("Reskins cannot be evolution parents");
        const graphValidation = validateEvolutionGraph({
          contentId: input.id,
          parentId: input.data.parentJutsuId,
          parentExists: !!parent,
          parentParentId: parent?.parentJutsuId ?? null,
          siblingIds: siblings.map((s) => s.id),
          graph: evolutionGraph.map((node) => ({
            id: node.id,
            parentId: node.parentJutsuId,
          })),
          contentLabel: "jutsu",
        });
        if (!graphValidation.ok) return errorResponse(graphValidation.message);
      }
      // Parent and child mechanics must commit together. Lock the family root so
      // concurrent parent edits and newly linked children cannot leave stale copies.
      const saved = await saveJutsuFamily(
        ctx.drizzle,
        entry,
        input.data,
        ctx.userId,
        input.changeNote,
      );
      if (!saved.success) return errorResponse(saved.message);
      const diff = saved.diff;
      if (input.data.hidden) {
        await updateUserJutsuForUpdate(ctx.drizzle, entry);
      }
      await outdateProposalsFor(
        ctx.drizzle,
        "JUTSU",
        saved.ids,
        editedReason("JUTSU", entry.name, user.username),
      );
      await callDiscordContent(user.username, entry.name, diff, entry.image);
      return { success: true, message: `Data updated: ${diff.join(". ")}` };
    }),

  getUserJutsus: protectedProcedure
    .meta({ mcp: { description: "Get current user's jutsus" } })
    .input(userJutsuFilteringSchema)
    .query(async ({ ctx, input }) => {
      return await fetchUserJutsus(ctx.drizzle, ctx.userId, input);
    }),
  // Get jutsus of public user
  getPublicUserJutsus: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      // Query
      const [user, results] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserJutsus(ctx.drizzle, input.userId),
      ]);
      // Guard - the result only annotates jutsu names with levels, so a viewer
      // without editing rights simply sees no levels
      if (!canEditJutsus(user.role)) return [];
      // Return
      return results;
    }),
  // Adjust jutsu level of public user (and optionally reskin)
  adjustUserJutsu: protectedProcedure
    .input(
      z.object({
        userId: z.string(),
        jutsuId: z.string(),
        level: z.number().int().min(0),
        reskinId: z.string().nullable().optional(),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, userjutsus, reskin] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserJutsus(ctx.drizzle, input.userId),
        ...(input.reskinId
          ? [
              findJutsuReskinForAdjustUserJutsu(ctx.drizzle, {
                reskinId: input.reskinId,
                jutsuId: input.jutsuId,
              }),
            ]
          : []),
      ]);
      // Guard)
      if (!canEditJutsus(user.role)) {
        return errorResponse("Not allowed to edit public user");
      }
      // Roles that can only edit themselves
      if (isRestrictedToSelf(user.role, user.userId, input.userId)) {
        return errorResponse("You can only edit your own jutsus");
      }
      const userjutsu = userjutsus.find((j) => j.jutsuId === input.jutsuId);
      if (!userjutsu) {
        return errorResponse("Jutsu not found for user");
      }
      if (input.level > getJutsuMaxLevel(userjutsu.jutsu))
        return errorResponse(
          `Jutsu level cannot exceed ${getJutsuMaxLevel(userjutsu.jutsu)}`,
        );
      if (input.reskinId && !reskin) {
        return errorResponse("Reskin not found for this jutsu");
      }
      // Action loggin
      const prevReskinName = userjutsu.activeReskin?.name ?? null;
      const newReskinName = reskin?.name ?? null;
      const updateFields = {
        level: input.level,
        updatedAt: new Date(),
        reskinId: input.reskinId,
      };

      const changes: string[] = [
        `Jutsu ${userjutsu.jutsu.name} lvl ${userjutsu.level} -> ${input.level}`,
      ];
      if (input.reskinId !== undefined && prevReskinName !== newReskinName) {
        changes.push(
          `Jutsu ${userjutsu.jutsu.name} reskin ${prevReskinName ?? "None"} -> ${newReskinName ?? "None"}`,
        );
      }

      // Mutate
      await Promise.all([
        updateUserJutsuForAdjustUserJutsu(ctx.drizzle, updateFields, input),
        insertActionLogForAdjustUserJutsu(ctx.drizzle, ctx, changes, input, userjutsu),
      ]);
      return { success: true, message: `Jutsu updated` };
    }),
  // Start training a given jutsu
  startTraining: protectedProcedure
    .meta({ mcp: { description: "Start training a jutsu" } })
    .input(
      z.object({
        jutsuId: z.string(),
        // Successive levels of this jutsu to buy at once; the extra ones are queued.
        levels: z.number().int().min(1).max(MAX_JUTSU_LEVELS_PER_REQUEST).optional(),
      }),
    )
    .output(
      userDeltaResponseSchema.extend({
        data: z
          .object({ money: z.number(), questData: z.array(QuestTracker).nullable() })
          .optional(),
        // A newly learned jutsu that stayed auto-equipped.
        equip: jutsuEquipChangeSchema.optional(),
        // Only a confirmed existing ownership row with no queued successors can project.
        trainingUpdate: z
          .object({
            id: z.string(),
            jutsuId: z.string(),
            beforeLevel: z.number(),
            level: z.number(),
            name: z.string(),
            trainingStartedAt: z.date(),
            finishTraining: z.date(),
          })
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [caps, data, info, fetchedJutsus, students] = await Promise.all([
        fetchJutsuEquipCaps(ctx.drizzle),
        fetchUpdatedUser({ client: ctx.drizzle, userId: ctx.userId }),
        fetchJutsu(ctx.drizzle, input.jutsuId),
        fetchUserJutsus(ctx.drizzle, ctx.userId),
        fetchStudents(ctx.drizzle, ctx.userId),
      ]);
      // The refresh may have started a queued level the parallel read missed (rare).
      const userjutsus =
        data.startedQueuedJobs > 0
          ? await fetchUserJutsus(ctx.drizzle, ctx.userId)
          : fetchedJutsus;
      const initialUser = data.user;
      if (!initialUser) return errorResponse("User not found");
      const readiness = prepareActionReadiness(initialUser, data.settings);
      if (readiness.error) return errorResponse(readiness.error);
      const user = readiness.user;
      const waiting = liveQueueRows(user.queue ?? [], "JUTSU");
      // Gear and skill mastery buffs count, as they do for equipping
      const masteries = effectiveMasteries(user);

      // Derived
      const userjutsuObj = userjutsus.find((j) => j.jutsuId === input.jutsuId);
      const equippedJutsus = userjutsus.filter((uj) => uj.equipped);
      const curEquip = equippedJutsus.length;
      const maxEquip = calcJutsuEquipLimit(user);
      const equippedCapCounts = countEquippedByCap(equippedJutsus, caps);

      if (!info) return errorResponse("Jutsu not found");
      if (!canTrainJutsu(info, user, masteries) && !info.parentJutsuId)
        return errorResponse("Jutsu not for you");
      if (!userjutsuObj && isJutsuTrainToLearnRestricted(info.jutsuType)) {
        return errorResponse("This jutsu cannot be learned through training");
      }
      if (info.parentJutsuId && !userjutsuObj)
        return errorResponse(
          "Evolution jutsus can only be obtained by evolving the parent jutsu",
        );
      if (
        info.parentJutsuId &&
        userjutsuObj &&
        !canUseJutsu(info, user, true, masteries, true)
      )
        return errorResponse("Jutsu not for you");
      if (
        userjutsus.some(
          (j) =>
            j.jutsu.parentJutsuId === input.jutsuId ||
            j.parentJutsuParentId === input.jutsuId,
        )
      )
        return errorResponse("You have already evolved this jutsu");

      // Levels already queued for this jutsu count toward the one being bought.
      const level =
        (userjutsuObj ? userjutsuObj.level : 0) +
        waiting.filter((entry) => entry.jutsuId === input.jutsuId).length;
      if (level >= JUTSU_LEVEL_CAP) {
        return errorResponse("Jutsu is already at max level");
      }
      // Every requested level must still be a legal level-up when its turn comes.
      const levels = input.levels ?? 1;
      if (level + levels > JUTSU_LEVEL_CAP) {
        const left = JUTSU_LEVEL_CAP - level;
        return errorResponse(
          `Only ${left} more level${left === 1 ? "" : "s"} of this jutsu can be trained`,
        );
      }
      if (info.hidden && !canChangeContent(getContentRole(user))) {
        return errorResponse("Jutsu is hidden, cannot be trained");
      }
      const active = findJutsuInTraining(userjutsus, Date.now());
      const isQueueing = !!active || waiting.length > 0;
      // Levels that go to the waiting queue: all of them behind an active training,
      // otherwise every level after the one that starts now.
      const queuedLevels = isQueueing ? levels : levels - 1;
      if (queuedLevels > 0 && !hasQueueRoom(user, waiting.length + queuedLevels - 1)) {
        return errorResponse(
          levels > 1
            ? "Not enough room in your jutsu training queue for that many levels"
            : "Your jutsu training queue is full",
        );
      }
      if (isQueueing) {
        // The room check above is a fast path; enqueueJutsuLevels re-checks it under
        // the user lock so concurrent requests cannot overfill the queue.
        const planned = planJutsuLevels({
          info,
          user,
          students,
          fromLevel: level,
          count: levels,
          previousFinish: waiting.at(-1)?.finishesAt ?? active?.finishTraining,
        });
        const queued = await enqueueJutsuLevels(
          ctx.drizzle,
          user,
          input.jutsuId,
          planned,
          readiness,
        );
        if (!queued.success)
          return actionReadinessResponse(
            errorResponse(queued.message),
            queued.actionNotice ? readiness : undefined,
            ctx.drizzle,
          );
        return actionReadinessResponse(
          {
            success: true,
            ...getStartedJutsuUserUpdate({
              user,
              cost: queued.cost,
              queue: queued.queue,
              questData: user.questData,
              requiresProgressionRefresh: data.requiresProgressionRefresh,
              publishedAchievementIds: data.publishedAchievementIds,
            }),
            message: `Queued ${info.name} ${formatLevelRange(level + 1, level + levels)}`,
            data: {
              money: user.money - queued.cost,
              questData: getPublicQuestUser(user).questData,
            },
          },
          readiness,
          ctx.drizzle,
        );
      }

      // Time & cost
      const trainingStartedAt = new Date();
      const trainTime = calcJutsuTrainTime(info, level, user, trainingStartedAt);
      const trainCost = calcJutsuTrainCost(info, level, user, students);
      const finishTraining = new Date(trainingStartedAt.getTime() + trainTime);
      // Further levels bought now wait behind this one
      const followUps = planJutsuLevels({
        info,
        user,
        students,
        fromLevel: level + 1,
        count: queuedLevels,
        previousFinish: finishTraining,
      });
      const followUpCost = followUps.reduce((sum, entry) => sum + entry.reservedRyo, 0);
      if (user.money < trainCost + followUpCost) {
        return errorResponse("You don't have enough money");
      }

      // Quests
      let questDataFull = user.questData ?? [];
      if (!userjutsuObj) {
        const { trackers } = getNewTrackers(user, getJutsuLearnedTrackerTasks(info));
        questDataFull = trackers;
      }
      const questDataForDb = filterQuestTrackersForDbPersist(questDataFull, user);
      let equipChange: z.infer<typeof jutsuEquipChangeSchema> | undefined;

      if (userjutsuObj) {
        // The level and debit commit together; the returned level must describe this
        // increment, even when two starts race.
        const saved = await retryOnDeadlock(() =>
          trainOwnedJutsuLevelAtomically(
            ctx.drizzle,
            trainingStartedAt,
            finishTraining,
            userjutsuObj,
            trainCost,
            ctx,
            readiness,
          ),
        );
        if (saved.rowsAffected === 0) {
          // Only the rejection message needs the live balance.
          const balance = await selectUserMoney(ctx.drizzle, ctx.userId);
          return errorResponse(
            (balance?.money ?? 0) < trainCost
              ? "You don't have enough money"
              : "Jutsu training changed. Refresh and try again",
          );
        }
      } else {
        // Deduct money first, but persist new-jutsu quest progress only after the
        // ownership insert is confirmed. A duplicate request can then refund its
        // own money without restoring a stale questData snapshot over the winner.
        const moneyUpdate = await debitUserMoney(
          ctx.drizzle,
          trainCost,
          ctx,
          readiness,
        );
        if (moneyUpdate.rowsAffected !== 1) {
          return errorResponse("You don't have enough money");
        }
        // Soft pre-check whether auto-equip is likely to succeed. Insert already
        // equipped when the snapshot says yes; only the over-cap rollback CAS
        // runs afterward to handle concurrent equips (under-cap re-check would
        // duplicate what the rollback covers a moment later).
        const capFlags = getJutsuCapFlags(info);
        const canAutoEquip =
          hasRequiredSkill(info, user) &&
          curEquip < maxEquip &&
          checkJutsuBloodlineItem(info, user.items) &&
          canEquipUnderCaps(capFlags, equippedCapCounts, caps);

        const newUserJutsuId = nanoid();
        // onDuplicateKeyUpdate no-op (`id = id`) absorbs unique-index races. PlanetScale
        // reports changed rows, so a duplicate yields rowsAffected === 0 (not 2). Deduct
        // already happened above, so refund it when this request definitively did not
        // insert. Quest progress has not been persisted yet and needs no compensation.
        const refundTrainCost = () =>
          incrementUserMoney(ctx.drizzle, trainCost, ctx.userId);

        let insertedByThisRequest = false;
        try {
          const insertResult = await insertUserJutsuForStartTraining(
            ctx.drizzle,
            newUserJutsuId,
            ctx,
            input,
            trainingStartedAt,
            finishTraining,
            canAutoEquip,
          );
          insertedByThisRequest = insertResult.rowsAffected === 1;
        } catch {
          // A transport error can arrive after MySQL committed the insert. Re-read
          // the unique ownership row before compensating so a committed training
          // session is never refunded and granted for free.
          let persisted: { id: string } | undefined;
          try {
            [persisted] = await selectUserJutsuForStartTraining(
              ctx.drizzle,
              ctx,
              input,
            );
          } catch {
            return actionReadinessResponse(
              errorResponse(
                "Training status could not be confirmed — please refresh before retrying",
              ),
              readiness,
              ctx.drizzle,
            );
          }
          insertedByThisRequest = persisted?.id === newUserJutsuId;
          if (!insertedByThisRequest) {
            await refundTrainCost();
            return actionReadinessResponse(
              errorResponse(
                persisted
                  ? "You already own this jutsu — please refresh and try again"
                  : "Failed to start training — please try again",
              ),
              readiness,
              ctx.drizzle,
            );
          }
        }

        if (!insertedByThisRequest) {
          await refundTrainCost();
          return actionReadinessResponse(
            errorResponse("You already own this jutsu — please refresh and try again"),
            readiness,
            ctx.drizzle,
          );
        }

        const [, kept] = await Promise.all([
          updateUserQuestData(ctx.drizzle, questDataForDb, ctx.userId),
          canAutoEquip
            ? rollbackEquipIfOverCap({
                client: ctx.drizzle,
                userId: ctx.userId,
                userJutsuId: newUserJutsuId,
                maxEquip,
                flags: capFlags,
                caps,
              })
            : false,
        ]);
        // The auto-equipped jutsu joins the active loadout. A lost append leaves the row
        // equipped but unlisted; toggling it on /jutsus repairs that.
        const activeLoadoutId = user.jutsuLoadout;
        const synced =
          kept && activeLoadoutId
            ? await appendJutsuIdToLoadoutAtomically({
                client: ctx.drizzle,
                loadoutId: activeLoadoutId,
                userId: ctx.userId,
                jutsuId: input.jutsuId,
                expectedJutsuIds: user.loadout?.jutsuIds,
              })
            : false;
        if (kept) {
          equipChange = {
            equipped: true,
            jutsuId: input.jutsuId,
            loadout:
              synced === "snapshot" && activeLoadoutId
                ? { id: activeLoadoutId, jutsuIds: user.loadout?.jutsuIds ?? [] }
                : undefined,
          };
        }
      }

      // Queue the further levels; the started one stands even if this fails.
      const [queued, confirmedEquippedJutsus] = await Promise.all([
        enqueueJutsuLevels(ctx.drizzle, user, input.jutsuId, followUps),
        // A zero-row rollback also means another tab already unequipped the row.
        // Read the entire set so concurrent loadout changes cannot retain stale IDs.
        userjutsuObj
          ? equippedJutsus
          : selectUserEquippedJutsus(ctx.drizzle, ctx.userId),
      ]);
      const queuedCost = queued.success ? queued.cost : 0;
      return actionReadinessResponse(
        {
          success: true,
          ...getStartedJutsuUserUpdate({
            user,
            cost: trainCost + queuedCost,
            queue: queued.success ? queued.queue : [],
            questData: questDataFull,
            requiresProgressionRefresh: data.requiresProgressionRefresh,
            publishedAchievementIds: data.publishedAchievementIds,
            equippedJutsus: confirmedEquippedJutsus,
            equip: equipChange,
          }),
          message: queued.success
            ? followUps.length > 0
              ? `You started training: ${info.name}, and queued ${formatLevelRange(level + 2, level + 1 + followUps.length)}`
              : `You started training: ${info.name}`
            : `You started training: ${info.name}, but the further levels could not be queued: ${queued.message}`,
          equip: equipChange,
          data: {
            money: user.money - trainCost - queuedCost,
            questData: getPublicQuestUser({ ...user, questData: questDataFull })
              .questData,
          },
          trainingUpdate:
            userjutsuObj &&
            levels === 1 &&
            !data.requiresProgressionRefresh &&
            !data.startedQueuedJobs
              ? getStartedJutsuTrainingUpdate(
                  userjutsuObj,
                  info.name,
                  trainingStartedAt,
                  finishTraining,
                )
              : undefined,
        },
        readiness,
        ctx.drizzle,
      );
    }),

  stopTraining: protectedProcedure
    .meta({ mcp: { description: "Stop training current jutsu" } })
    .output(baseServerResponse)
    .mutation(async ({ ctx }) => {
      const [userjutsus, waiting] = await Promise.all([
        fetchUserJutsus(ctx.drizzle, ctx.userId),
        fetchJutsuTrainingQueue(ctx.drizzle, ctx.userId),
      ]);
      const userjutsuObj = findJutsuInTraining(userjutsus, Date.now());
      if (!userjutsuObj) {
        return errorResponse("Not training any jutsu");
      }
      await updateUserJutsuForStopTraining(ctx.drizzle, userjutsuObj, ctx);
      // The next queued level starts now instead of in the stopped training's slot.
      if (waiting.length > 0) {
        await settleJutsuTrainingQueue(ctx.drizzle, ctx.userId, new Date(), waiting);
      }

      return {
        success: true,
        message: `You stopped training: ${userjutsuObj.jutsu?.name}`,
      };
    }),

  getTrainingQueue: protectedProcedure
    .meta({
      mcp: { description: "Get jutsu levels queued behind the active training" },
    })
    .output(jutsuTrainingQueueOutputSchema)
    .query(async ({ ctx }) => {
      const fetchOwned = () => selectUserJutsuForFetchOwned(ctx.drizzle, ctx);
      let [user, waiting, owned] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchJutsuTrainingQueue(ctx.drizzle, ctx.userId),
        fetchOwned(),
      ]);
      // Polled on its own, so reading the queue starts levels whose turn has come.
      if (hasDueTimedJob(waiting)) {
        await settleJutsuTrainingQueue(ctx.drizzle, ctx.userId, new Date(), waiting);
        [waiting, owned] = await Promise.all([
          fetchJutsuTrainingQueue(ctx.drizzle, ctx.userId),
          fetchOwned(),
        ]);
      }
      // A jutsu queued several times trains successive levels, in queue order.
      const nextLevel = new Map(owned.map((row) => [row.jutsuId, row.level]));
      return {
        capacity: getQueueTotalCapacity(user),
        waiting: waiting.map((entry) => {
          const level = (nextLevel.get(entry.jutsuId) ?? 0) + 1;
          nextLevel.set(entry.jutsuId, level);
          return {
            id: entry.id,
            jutsuId: entry.jutsuId,
            name: entry.jutsu?.name ?? "Removed jutsu",
            image: entry.jutsu?.image ?? null,
            reservedRyo: entry.reservedRyo,
            level,
            durationSeconds: entry.durationSeconds,
            startsAt: entry.startsAt,
            finishesAt: entry.finishesAt,
          };
        }),
      };
    }),

  cancelQueuedTraining: protectedProcedure
    .meta({ mcp: { description: "Cancel a queued jutsu level and refund its ryo" } })
    .input(cancelQueuedJobInputSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const cancelled = await cancelQueuedJutsuTraining(
        ctx.drizzle,
        ctx.userId,
        input.queueId,
      );
      if (!cancelled) return errorResponse("That queued training already started");
      return {
        success: true,
        message: `Queued training cancelled, ${cancelled.refunded.toLocaleString()} ryo refunded`,
        // Only the refund changed the profile, unless the cancellation let a queued
        // level start (it may refund the difference and advance quests): refresh then.
        ...(cancelled.started === 0
          ? {
              ...getCancelQueuedTrainingUserUpdate({
                cancelledRefunded: cancelled.refunded,
              }),
            }
          : {}),
      };
    }),

  unequipAll: protectedProcedure
    .meta({ mcp: { description: "Unequip all jutsus" } })
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx }) => {
      // The lookup only controls the cache patch; the write resolves and clears the
      // active loadout atomically with equipment, even if selection races this read.
      const activeLoadout = await fetchActiveLoadoutJutsuIds(ctx.drizzle, ctx.userId);
      await executeUnequipAllJutsus(ctx.drizzle, ctx.userId);
      return {
        success: true,
        message: "All jutsu unequipped",
        ...getUnequipAllJutsuUserUpdate(activeLoadout !== null),
      };
    }),

  toggleEquip: protectedProcedure
    .meta({ mcp: { description: "Toggle jutsu equip status" } })
    .input(z.object({ userJutsuId: z.string() }))
    .output(
      baseServerResponse.extend({
        data: jutsuEquipChangeSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // The stored profile carries the relations the equip gates read. Equipping has
      // no status requirement, so it needs no readiness.
      const [caps, userjutsus, user, loadouts] = await Promise.all([
        fetchJutsuEquipCaps(ctx.drizzle),
        fetchUserJutsus(ctx.drizzle, ctx.userId),
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchJutsuLoadouts(ctx.drizzle, ctx.userId),
      ]);

      const userjutsuObj = userjutsus.find((j) => j.id === input.userJutsuId);
      const isEquipped = userjutsuObj?.equipped || false;
      const maxEquip = calcJutsuEquipLimit(user);
      const newEquippedState = !isEquipped;
      const loadout = loadouts.find((l) => l.id === user.jutsuLoadout);
      let canProjectLoadout = false;

      // Guards
      if (!userjutsuObj) return errorResponse("Jutsu not found");
      const equipError = isEquipped
        ? undefined
        : findJutsuEquipError({
            incoming: userjutsuObj,
            equipped: userjutsus.filter((j) => j.equipped),
            user,
            masteries: effectiveMasteries(user),
            caps,
          });
      if (equipError) return errorResponse(equipError);

      // Calculate loadout after a successful equip/unequip write
      if (newEquippedState) {
        // CAS equip with live cap counts so concurrent equips cannot both slip under a
        // snapshot-based heal/pierce/… check (see tryEquipUserJutsuAtomically).
        const equipArgs = {
          client: ctx.drizzle,
          userId: ctx.userId,
          userJutsuId: input.userJutsuId,
          maxEquip,
          flags: getJutsuCapFlags(userjutsuObj.jutsu),
          caps,
        };
        const equipResult = await equipUserJutsuUnderCaps(equipArgs);
        if (equipResult === "already-equipped") {
          return errorResponse(
            "Could not equip jutsu — it may already be equipped. Please refresh and retry.",
          );
        }
        if (equipResult === "cap-reached") {
          return errorResponse(
            "Could not equip jutsu — an equip limit was reached. Please retry.",
          );
        }
        // Atomic JSON append — concurrent equips must not replace the whole array from
        // stale snapshots (last writer would drop the other jutsuId). The append and the
        // over-cap re-rank write different rows and need only the equip, so they run
        // together; a re-rank that gives the slot to a concurrent equip takes the jutsu
        // back out of the loadout.
        const [kept, synced] = await Promise.all([
          rollbackEquipIfOverCap(equipArgs),
          loadout
            ? appendJutsuIdToLoadoutAtomically({
                client: ctx.drizzle,
                loadoutId: loadout.id,
                userId: ctx.userId,
                jutsuId: userjutsuObj.jutsuId,
                expectedJutsuIds: loadout.jutsuIds,
              })
            : undefined,
        ]);
        if (!kept) {
          if (loadout && synced) {
            await removeJutsuIdFromLoadoutAtomically({
              client: ctx.drizzle,
              loadoutId: loadout.id,
              userId: ctx.userId,
              jutsuId: userjutsuObj.jutsuId,
            });
          }
          return errorResponse(
            "Could not equip jutsu — an equip limit was reached. Please retry.",
          );
        }
        // If sync fails, roll back the equip only when the active loadout still lacks this
        // jutsu — membership is checked inside the UPDATE so a concurrent selectLoadout/equip
        // that already made state consistent cannot be clobbered (check-then-act window).
        if (loadout) {
          canProjectLoadout = synced === "snapshot";
          if (!synced) {
            const rolledBack = await updateUserJutsuForToggleEquip(
              ctx.drizzle,
              input,
              ctx,

              userjutsuObj,
            );
            if (rolledBack.rowsAffected === 1) {
              return errorResponse("Failed to update loadout — please retry");
            }
            // 0 rows: either a concurrent writer already put this id in the
            // active loadout (leave equipped), or a concurrent unequip already
            // flipped the row. Only report success when the row is still on.
            const [row] = await selectUserJutsuEquipped(
              ctx.drizzle,
              input.userJutsuId,
              ctx.userId,
            );
            if (!row?.equipped) {
              return errorResponse("Failed to update loadout — please retry");
            }
          }
        }
      } else {
        // Remove from loadout first, then unequip. On unequip failure, re-append only
        // when the row is still equipped — if the UPDATE committed but the response
        // was lost, re-appending would leave the loadout listing an unequipped jutsu.
        if (loadout) {
          const synced = await removeJutsuIdFromLoadoutAtomically({
            client: ctx.drizzle,
            loadoutId: loadout.id,
            userId: ctx.userId,
            jutsuId: userjutsuObj.jutsuId,
            expectedJutsuIds: loadout.jutsuIds,
          });
          canProjectLoadout = synced === "snapshot";
          if (!synced) {
            return errorResponse("Failed to update loadout — please retry");
          }
        }
        try {
          const unequipped = await updateUserJutsuForToggleEquip(
            ctx.drizzle,
            input,
            ctx,

            userjutsuObj,
          );
          if (unequipped.rowsAffected !== 1) {
            const [row, activeIds] = await Promise.all([
              selectUserJutsuEquipped(ctx.drizzle, input.userJutsuId, ctx.userId).then(
                (rows) => rows[0],
              ),
              fetchActiveLoadoutJutsuIds(ctx.drizzle, ctx.userId),
            ]);
            if (row && !row.equipped && !activeIds?.includes(userjutsuObj.jutsuId)) {
              return {
                success: true,
                message: "Jutsu unequipped",
                data: { equipped: false, jutsuId: userjutsuObj.jutsuId },
              };
            }
            return errorResponse(
              "Active loadout changed while unequipping — please refresh and retry",
            );
          }
        } catch {
          const [row] = await selectUserJutsuEquipped(
            ctx.drizzle,
            input.userJutsuId,
            ctx.userId,
          );
          if (row && !row.equipped) {
            // Unequip committed despite the lost/failed response — loadout already
            // removed; treat as success rather than restoring a stale id.
            return {
              success: true,
              message: "Jutsu unequipped",
              data: { equipped: false, jutsuId: userjutsuObj.jutsuId },
            };
          }
          if (loadout && row?.equipped) {
            await appendJutsuIdToLoadoutAtomically({
              client: ctx.drizzle,
              loadoutId: loadout.id,
              userId: ctx.userId,
              jutsuId: userjutsuObj.jutsuId,
            });
          }
          return errorResponse("Failed to unequip jutsu — please retry");
        }
      }

      return {
        success: true,
        message: `Jutsu ${isEquipped ? "unequipped" : "equipped"}`,
        data: {
          equipped: newEquippedState,
          jutsuId: userjutsuObj.jutsuId,
          loadout: canProjectLoadout ? loadout : undefined,
        },
      };
    }),

  arrangeLoadout: protectedProcedure
    .meta({
      mcp: {
        description:
          "Place, swap, replace or remove one jutsu in the active jutsu loadout",
      },
    })
    .input(arrangeLoadoutSchema)
    .output(
      userDeltaResponseSchema.extend({
        data: arrangedLoadoutSchema.optional(),
        /** The loadout is not as the player saw it, so their view needs a read. */
        isLoadoutStale: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Like toggleEquip, this has no status requirement and needs no readiness.
      const [caps, userjutsus, user, loadouts] = await Promise.all([
        fetchJutsuEquipCaps(ctx.drizzle),
        fetchUserJutsus(ctx.drizzle, ctx.userId),
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchJutsuLoadouts(ctx.drizzle, ctx.userId),
      ]);
      const { loadoutId, change, expectedJutsuIds, expectedEquippedIds } = input;
      const loadout = loadouts.find((l) => l.id === loadoutId);
      const equipped = userjutsus.filter((j) => j.equipped);

      // Guards
      if (!loadout) return errorResponse("Loadout not found");
      const seenIds = new Set(expectedEquippedIds);
      if (
        user.jutsuLoadout !== loadoutId ||
        JSON.stringify(loadout.jutsuIds) !== JSON.stringify(expectedJutsuIds) ||
        seenIds.size !== equipped.length ||
        equipped.some((j) => !seenIds.has(j.jutsuId))
      ) {
        return staleLoadoutResponse();
      }
      const arrangement = arrangeJutsuLoadout(
        { jutsuIds: expectedJutsuIds, equippedJutsuIds: [...seenIds] },
        change,
      );
      if (!arrangement) return errorResponse("This does not change your loadout");
      const { jutsuIds, equippedJutsuIds, equipId, unequipId } = arrangement;
      if (equipId !== undefined) {
        const incoming = userjutsus.find((j) => j.jutsuId === equipId);
        if (!incoming)
          return { ...errorResponse("Jutsu not found"), isLoadoutStale: true };
        const equipError = findJutsuEquipError({
          incoming,
          equipped,
          outgoingId: unequipId,
          user,
          masteries: effectiveMasteries(user),
          caps,
        });
        if (equipError) return errorResponse(equipError);
      }

      const confirmed = {
        success: true,
        message: "Loadout updated",
        data: { loadoutId, jutsuIds, equippedJutsuIds },
        ...getArrangedLoadoutUserUpdate(arrangement),
      };
      try {
        const written = await retryOnDeadlock(async () =>
          executeArrangeJutsuLoadout(ctx.drizzle, {
            userId: ctx.userId,
            loadoutId,
            expectedJutsuIds,
            expectedEquippedIds: [...seenIds],
            jutsuIds,
            equip:
              equipId !== undefined ? { jutsuId: equipId, allowance: user } : undefined,
            unequipId,
          }),
        );
        // Every arrangement changes the order or a flag, so a matching guard changes rows.
        return written.rowsAffected > 0 ? confirmed : staleLoadoutResponse();
      } catch (error) {
        // The write may have committed before its answer was lost. Only the stored result
        // confirms it; otherwise the outcome stays unknown and the client reads again.
        const isStored = await isLoadoutArranged(ctx.drizzle, ctx.userId, arrangement);
        if (isStored) return confirmed;
        throw error;
      }
    }),

  updateUserJutsuOrder: protectedProcedure
    .meta({ mcp: { description: "Reorder jutsu in loadout" } })
    .input(
      z.object({
        jutsuId: z.string(),
        loadoutId: z.string(),
        moveForward: z.boolean(),
      }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const loadouts = await fetchJutsuLoadouts(ctx.drizzle, ctx.userId);
      const loadout = loadouts.find((l) => l.id === input.loadoutId);
      if (!loadout) return errorResponse("Loadout not found");

      const curIndex = loadout.jutsuIds.indexOf(input.jutsuId);
      if (curIndex === -1) return errorResponse("Jutsu not found in loadout");
      if (curIndex === 0 && !input.moveForward) {
        return errorResponse("Already first");
      }
      if (curIndex === loadout.jutsuIds.length - 1 && input.moveForward) {
        return errorResponse("Already last");
      }

      const withoutJutsu = loadout.jutsuIds.filter((id) => id !== input.jutsuId);
      const newIndex = curIndex + (input.moveForward ? 1 : -1);
      const newOrder = withoutJutsu.splice(0, newIndex);
      newOrder.push(input.jutsuId);
      newOrder.push(...loadout.jutsuIds.filter((id) => !newOrder.includes(id)));

      await updateJutsuLoadoutIds(ctx.drizzle, newOrder, loadout.id);

      return {
        success: true,
        message: `Order updated`,
        ...getUpdateUserJutsuOrderUserUpdate({ newOrder }),
      };
    }),

  setLoadoutHotkeys: protectedProcedure
    .meta({ mcp: { description: "Set the battle hotkeys of a jutsu loadout" } })
    .input(setLoadoutHotkeysSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [loadout, itemLoadouts] = await Promise.all([
        findJutsuLoadoutForRenameLoadout(ctx.drizzle, input, ctx),
        fetchItemLoadouts(ctx.drizzle, ctx.userId),
      ]);
      if (!loadout) return errorResponse("Loadout not found");
      const conflict = findLoadoutHotkeyConflict("jutsu", input.hotkeys, itemLoadouts);
      if (conflict) {
        return errorResponse(
          `${conflict.key.toUpperCase()} is used in ${conflict.loadoutName}. Change it there first.`,
        );
      }
      // Concurrent edits on this account can leave a reversible binding conflict;
      // resolveHotkeys still gives each key one action without requiring a transaction.
      const result = await updateJutsuLoadoutForSetLoadoutHotkeys(
        ctx.drizzle,
        input,
        ctx,
      );
      // MySQL reports no affected row when the keys did not change, so confirm
      // ownership before calling an unchanged save a failure.
      if (result.rowsAffected === 0) {
        const exists = await findJutsuLoadoutForRenameLoadout(ctx.drizzle, input, ctx);
        if (!exists) return errorResponse("Loadout not found");
      }
      return { success: true, message: "Hotkeys saved" };
    }),
  renameLoadout: protectedProcedure
    .meta({ mcp: { description: "Rename a jutsu loadout" } })
    .input(renameLoadoutSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [loadouts, user] = await Promise.all([
        fetchJutsuLoadouts(ctx.drizzle, ctx.userId),
        fetchLoadoutUser(ctx.drizzle, ctx.userId),
      ]);
      return applyLoadoutRename(
        decideRename(loadouts, fedJutsuLoadouts(user), input),
        (name) => updateJutsuLoadoutForRenameLoadout(ctx.drizzle, name, input, ctx),
        () =>
          findJutsuLoadoutForRenameLoadout(ctx.drizzle, input, ctx).then(
            (row) => !!row,
          ),
      );
    }),

  createReskin: protectedProcedure
    .meta({ mcp: { description: "Create a jutsu reskin" } })
    .input(jutsuReskinCreateSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, jutsuData, userReskins] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchJutsu(ctx.drizzle, input.jutsuId),
        fetchUserReskins(ctx.drizzle, ctx.userId),
      ]);
      // Derived
      const curReskins = userReskins.length;
      const maxReskins = user.extraReskinSlots + RESKIN_LIMIT;
      const existingReskin = userReskins.find((r) => r.jutsuId === input.jutsuId);
      // Guards
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!jutsuData) {
        return errorResponse("Original jutsu not found");
      }
      if (!existingReskin && curReskins >= maxReskins) {
        return errorResponse(
          `You have used all your reskins (${curReskins}/${maxReskins})`,
        );
      }
      if (
        !existingReskin &&
        !canReskinFreely(user.role) &&
        user.reputationPoints < COST_RESKIN_JUTSU
      ) {
        return errorResponse(
          `Not enough reputation points. Required: ${COST_RESKIN_JUTSU}`,
        );
      }
      // Default image fallback to original jutsu image if omitted
      const resolvedImage = input.image ?? jutsuData.image;

      // Run mutation (free update or new)
      if (existingReskin) {
        await Promise.all([
          updateJutsuReskinForCreateReskin(
            ctx.drizzle,
            input,
            resolvedImage,
            existingReskin,
          ),
          setUserJutsuReskin(ctx.drizzle, existingReskin.id, jutsuData.id, ctx.userId),
        ]);
        return { success: true, message: "Jutsu reskin updated successfully" };
      } else {
        const isPaid = !canReskinFreely(user.role);
        if (isPaid) {
          const charge = await updateUserDataForCreateReskin(ctx.drizzle, ctx);
          if (charge.rowsAffected === 0) {
            return errorResponse(
              `Not enough reputation points. Required: ${COST_RESKIN_JUTSU}`,
            );
          }
        }
        const reskinId = nanoid();
        try {
          await insertJutsuReskinForCreateReskin(
            ctx.drizzle,
            reskinId,
            ctx,
            jutsuData,
            input,
            resolvedImage,
          );
        } catch (error) {
          if (!isMysqlDuplicateKeyError(error)) throw error;
          // A concurrent request created this jutsu's reskin; return this charge
          if (isPaid) {
            await refundUserReputationPoints(
              ctx.drizzle,
              COST_RESKIN_JUTSU,
              ctx.userId,
            );
          }
          return errorResponse("This jutsu already has a reskin");
        }
        await setUserJutsuReskin(ctx.drizzle, reskinId, jutsuData.id, ctx.userId);

        return { success: true, message: "Jutsu reskin created successfully" };
      }
    }),

  updateReskin: protectedProcedure
    .input(updateJutsuReskinSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const { reason, username, jutsuId, attached, ...cosmetics } = input.data;
      // The assignment target is resolved by username inside each query, so every
      // lookup runs in parallel.
      const targetUserId = selectUserDataForUpdateReskin(ctx.drizzle, username);
      // Query
      const [user, reskin, targetUser, targetJutsu, conflict, targetUserJutsu, usages] =
        await Promise.all([
          fetchUser(ctx.drizzle, ctx.userId),
          fetchReskin(ctx.drizzle, input.reskinId),
          findUserDataForGetUsername(ctx.drizzle, { username }),
          findJutsuForUpdateReskin(ctx.drizzle, jutsuId),
          findJutsuReskinForUpdateReskin(ctx.drizzle, targetUserId, jutsuId, input),
          findUserJutsuForUpdateReskin(ctx.drizzle, targetUserId, jutsuId),
          listUserJutsuForUpdateReskin(ctx.drizzle, input),
        ]);
      // Guards
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!canModerateReskin(user.role)) return errorResponse("Unauthorized");
      if (!reskin) return errorResponse("Reskin not found");
      if (!targetUser) return errorResponse(`User ${username} not found`);
      if (!targetJutsu) return errorResponse("Jutsu not found");
      if (conflict) {
        return errorResponse(
          `${targetUser.username} already has a reskin for ${targetJutsu.name}`,
        );
      }
      if (attached && !targetUserJutsu) {
        return errorResponse(
          `${targetUser.username} does not know ${targetJutsu.name}, so the reskin cannot be attached`,
        );
      }
      // Jutsu that stop using this reskin: any copy of a different base jutsu, the
      // previous owner's copy when ownership moves, and the owner's copy when detached
      const ownerChanged = reskin.userId !== targetUser.userId;
      const detachIds = usages
        .filter(
          (usage) =>
            usage.jutsuId !== targetJutsu.id ||
            (ownerChanged && usage.userId === reskin.userId) ||
            (!attached && usage.userId === targetUser.userId),
        )
        .map((usage) => usage.id);
      const shouldAttach =
        attached && targetUserJutsu && targetUserJutsu.reskinId !== reskin.id;
      // Prepare old/new objects for diff
      const wasAttached = isAttachedToOwner(reskin, usages);
      const oldData = {
        name: reskin.name,
        description: reskin.description,
        battleDescription: reskin.battleDescription,
        image: reskin.image,
        owner: reskin.user?.username,
        jutsu: reskin.jutsu?.name,
        attached: wasAttached,
      };
      const newData = {
        ...cosmetics,
        owner: targetUser.username,
        jutsu: targetJutsu.name,
        attached,
      };
      const diff = calculateContentDiff(oldData, newData);

      // AI moderation of reason
      const aiCheck = await validateUserUpdateReason(diff.join(". "), reason);
      if (!aiCheck.allowUpdate) {
        await insertActionLogForUpdateReskin(ctx.drizzle, ctx, aiCheck, reskin, reason);
        return errorResponse(aiCheck.comment);
      }

      // Staff-only cosmetic repairs are reversible. Keep the writes parallel;
      // concurrent staff edits may need another repair, but grant no player value.
      await Promise.all([
        updateJutsuReskinForUpdateReskin(
          ctx.drizzle,
          targetUser,
          targetJutsu,
          cosmetics,
          reskin,
        ),
        ...(detachIds.length > 0
          ? [updateUserJutsuForUpdateReskin(ctx.drizzle, detachIds, reskin)]
          : []),
        ...(shouldAttach
          ? [updateUserJutsuForUpdateReskin2(ctx.drizzle, reskin, targetUserJutsu)]
          : []),
        insertActionLogForUpdateReskin2(
          ctx.drizzle,
          ctx,
          diff,
          targetJutsu,
          cosmetics,
          reskin,
        ),
      ]);

      return { success: true, message: "Jutsu reskin updated successfully" };
    }),

  getAllReskins: publicProcedure
    .meta({ mcp: { description: "Get paginated jutsu reskins" } })
    .input(
      jutsuFilteringSchema.extend({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(1000),
        hideAi: z.boolean().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { skip, cursorAfter } = offsetPage(input);

      // Build the base DB filter (on underlying jutsu); hidden only for content staff
      const hiddenScope = await jutsuCatalogueHiddenScope(ctx, input.hidden);
      const baseFilters = jutsuDatabaseFilter(input, hiddenScope);
      const jutsuFilters = and(
        ...baseFilters,
        ...(input.hideAi ? [ne(jutsu.jutsuType, "AI")] : []),
      );

      // Query reskins joined with jutsu to allow filtering via jutsuDatabaseFilter.
      // Reskins whose base jutsu was deleted (jutsu is null) bypass the jutsu
      // filters and are listed first, so staff can re-point them with updateReskin.
      const rows = await selectJutsuReskinForGetAllReskins(
        ctx.drizzle,
        jutsuFilters,
        skip,
        input,
      );

      // Nest the joined jutsu, bloodline and user columns as the reskin list expects
      const results = rows
        .filter(
          (row) =>
            !row.jutsu || filterByEffectConstraints([row.jutsu], input).length > 0,
        )
        .map((row) => ({
          ...row.reskin,
          jutsu: row.jutsu
            ? {
                ...row.jutsu,
                bloodline: row.bloodlineName ? { name: row.bloodlineName } : null,
              }
            : null,
          user: {
            username: row.userUsername,
          },
        }));

      const nextCursor = cursorAfter(rows);
      return {
        data: results,
        nextCursor,
      };
    }),

  getUserReskins: protectedProcedure
    .meta({ mcp: { description: "Get user's jutsu reskins" } })
    .query(async ({ ctx }) => {
      return await fetchUserReskins(ctx.drizzle, ctx.userId);
    }),

  // List all reskins available for a given base jutsu
  getReskinsForJutsu: protectedProcedure
    .meta({ mcp: { description: "Get all reskins for a jutsu" } })
    .input(z.object({ jutsuId: z.string() }))
    .query(async ({ ctx, input }) => {
      const reskins = await listJutsuReskinForGetReskinsForJutsu(ctx.drizzle, input);
      return reskins;
    }),

  getReskin: protectedProcedure
    .meta({ mcp: { description: "Get a specific jutsu reskin" } })
    .input(getJutsuReskinSchema)
    .query(async ({ ctx, input }) => {
      // Query
      const [user, reskin, usages] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchReskin(ctx.drizzle, input.reskinId),
        listUserJutsuForGetReskin(ctx.drizzle, input),
      ]);
      // Guard - players only see their own reskins, staff can see any
      if (!reskin || (reskin.userId !== ctx.userId && !canModerateReskin(user.role))) {
        return errorResponse("Reskin not found");
      }
      // Return
      return { ...reskin, attached: isAttachedToOwner(reskin, usages) };
    }),
  removeReskin: protectedProcedure
    .meta({ mcp: { description: "Remove reskin from a jutsu" } })
    .input(z.object({ userJutsuId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      // Query
      const userJutsuData = await findUserJutsuForRemoveReskin(ctx.drizzle, input, ctx);
      // Guard
      if (!userJutsuData) {
        return errorResponse("User jutsu not found");
      }
      if (!userJutsuData.activeReskin) {
        return errorResponse("No reskin found for this jutsu");
      }
      // Remove the reskin (but keep the record for history + free future updates)
      await Promise.all([updateUserJutsuForRemoveReskin(ctx.drizzle, input, ctx)]);
      // Return
      return {
        success: true,
        message: "Jutsu reskin removed successfully",
      };
    }),

  /** Content referencing a jutsu; unreleased entries are listed for content editors only. */
  getJutsuRelations: publicProcedure
    .meta({
      mcp: { description: "Get jutsu relations and dependencies" },
    })
    .input(z.object({ jutsuId: z.string() }))
    .query(async ({ ctx, input }) => {
      const [results, role] = await Promise.all([
        getJutsuRelations(ctx.drizzle, input.jutsuId),
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
      ]);
      const isVisible = (entry: { hidden: boolean }) =>
        canViewContentDefinition(entry, role);
      return {
        ...results,
        jutsuInjectors: results.jutsuInjectors.filter(isVisible),
        bloodlineInjectors: results.bloodlineInjectors.filter(isVisible),
        skillInjectors: results.skillInjectors
          .filter((skill) => isSkillVisible(skill, canAccessHiddenSkillTree(role)))
          .map(({ folder: _folder, ...skill }) => skill),
        itemInjectors: results.itemInjectors.filter(isVisible),
        questsUsingJutsu: results.questsUsingJutsu.filter(isVisible),
        childEvolutions: results.childEvolutions.filter(isVisible),
        linkedReskins: results.linkedReskins.filter(isVisible),
        bloodrightOptions: results.bloodrightOptions.filter(
          (option) =>
            canAccessHiddenSkillTree(role) || (!option.hidden && !option.jutsuHidden),
        ),
      };
    }),
});

/**
 * COMMON QUERIES/HELPERS
 */
export const getJutsuRelations = async (client: DrizzleClient, jutsuId: string) => {
  const [
    jutsuInjectors,
    bloodlineInjectors,
    skillInjectors,
    itemInjectors,
    aiUsingJutsu,
    questsUsingJutsu,
    childEvolutions,
    linkedReskins,
    playerReskins,
    bloodrightOptions,
  ] = await Promise.all([
    listJutsuForGetJutsuRelations(client, jutsuId),
    listBloodlineForGetJutsuRelations(client, jutsuId),
    listSkillTreeForGetJutsuRelations(client, jutsuId),
    listItemForGetJutsuRelations(client, jutsuId),
    selectUserJutsuForGetJutsuRelations(client, jutsuId),
    listQuestForGetJutsuRelations(client, jutsuId),
    listJutsuForGetJutsuRelations2(client, jutsuId),
    listJutsuForGetJutsuRelations3(client, jutsuId),
    // Player-owned reskins reference the jutsu by id; staff re-point them with
    // updateReskin before the jutsu can be deleted.
    selectJutsuReskinForGetJutsuRelations(client, jutsuId),
    listBloodrightForJutsuRelations(client, jutsuId),
  ]);

  return {
    jutsuInjectors,
    bloodlineInjectors,
    skillInjectors,
    itemInjectors,
    aiUsingJutsu,
    questsUsingJutsu,
    childEvolutions,
    linkedReskins,
    playerReskins,
    bloodrightOptions,
  };
};
/** Label each piece of content that injects a jutsu into battle. */
const describeJutsuInjectors = (relations: JutsuRelations) => [
  ...relations.jutsuInjectors.map((j) => `Jutsu: ${j.name}`),
  ...relations.bloodlineInjectors.map((b) => `Bloodline: ${b.name}`),
  ...relations.skillInjectors.map((s) => `Skill: ${s.name}`),
  ...relations.itemInjectors.map((i) => `Item: ${i.name}`),
];

/** Label everything that keeps a jutsu from being deleted. */
const describeJutsuRelations = (relations: JutsuRelations) => [
  ...describeJutsuInjectors(relations),
  ...relations.aiUsingJutsu.map((a) => `AI: ${a.name}`),
  ...relations.questsUsingJutsu.map((q) => `Quest: ${q.name}`),
  ...relations.childEvolutions.map((e) => `Evolution: ${e.name}`),
  ...relations.linkedReskins.map((e) => `Reskin: ${e.name}`),
  ...relations.playerReskins.map((r) => `Player reskin: ${r.name}`),
  ...relations.bloodrightOptions.map((option) => `Bloodright: ${option.name}`),
];

export type JutsuRelations = Awaited<ReturnType<typeof getJutsuRelations>>;

/** Refuse a loadout change whose starting point is no longer what the player saw. */
const staleLoadoutResponse = () => ({
  ...errorResponse("Your loadout changed. Check it and try again."),
  isLoadoutStale: true,
});

/** Whether the active loadout and the equipped flags already hold this arrangement. */
const isLoadoutArranged = async (
  client: DrizzleClient,
  userId: string,
  { jutsuIds, equippedJutsuIds, unequipId }: JutsuLoadoutArrangement,
) => {
  try {
    const [activeIds, rows] = await Promise.all([
      fetchActiveLoadoutJutsuIds(client, userId),
      selectUserEquippedJutsus(client, userId),
    ]);
    const equipped = new Set(rows.map((row) => row.jutsuId));
    return (
      JSON.stringify(activeIds) === JSON.stringify(jutsuIds) &&
      equippedJutsuIds.every((id) => equipped.has(id)) &&
      (unequipId === undefined || !equipped.has(unequipId))
    );
  } catch {
    return false;
  }
};

/**
 * Resolve current recipient, destination and eligibility for either sharing endpoint.
 * Independent reads run in parallel; the fingerprint binds confirmation to their result.
 */
const prepareJutsuLoadoutImport = async (
  client: DrizzleClient,
  userId: string,
  input: { loadoutId: string; text: string },
) => {
  const parsed = sharedJutsuLoadoutTextSchema.safeParse(input.text);
  if (!parsed.success)
    return errorResponse("Invalid or unsupported jutsu loadout text");
  const jutsuIds = parsed.data.jutsuIds;
  const [caps, loadouts, data, userjutsus, content] = await Promise.all([
    fetchJutsuEquipCaps(client),
    fetchJutsuLoadouts(client, userId),
    fetchUpdatedUser({ client, userId }),
    fetchUserJutsus(client, userId),
    listJutsuForPrepareJutsuLoadoutImport(client, jutsuIds),
  ]);
  const { user } = data;
  if (!user) return errorResponse("User not found");
  const destination = resolveSelectableLoadout(
    loadouts,
    input.loadoutId,
    fedJutsuLoadouts(user),
  );
  if (!destination.ok) return errorResponse(destination.message);
  const loadout = destination.loadout;
  const preview = computeJutsuLoadoutPreview({
    caps,
    jutsuIds,
    userjutsus,
    user,
    content,
    masteries: effectiveMasteries(user),
  });
  // Only expose visible comparison entries, including reskins of owned jutsu.
  const comparisonIds = new Set(loadout.jutsuIds);
  for (const { jutsuId, reason } of preview.entries) {
    if (reason === "unavailable") comparisonIds.delete(jutsuId);
    else comparisonIds.add(jutsuId);
  }
  const role = getContentRole(user);
  const owned = userjutsus
    .filter(
      ({ jutsuId, jutsu }) =>
        comparisonIds.has(jutsuId) && canViewContentDefinition(jutsu, role),
    )
    .map(({ id, jutsuId, jutsu }) => ({
      id,
      jutsuId,
      name: jutsu.name,
      image: jutsu.image,
    }))
    .sort((a, b) => a.jutsuId.localeCompare(b.jutsuId));
  // The digest binds confirmation to the ordered result and destination snapshot.
  // Submission always recomputes eligibility; the token confers no ownership.
  const token = createHash("sha256")
    .update(
      JSON.stringify({
        loadout,
        active: user.jutsuLoadout,
        allowance: fedJutsuLoadouts(user),
        preview,
        owned,
      }),
    )
    .digest("hex");
  return {
    success: true as const,
    cacheUpdate:
      data.requiresProgressionRefresh === false
        ? getUserProgressionUpdate(user, data.publishedAchievementIds)
        : undefined,
    preview: { ...preview, owned, token },
    loadout,
    user,
    userjutsus,
  };
};

/**
 * Whether the reskin's owner has it active on their copy of the reskinned jutsu
 * @param reskin - The reskin, with its owner and base jutsu
 * @param usages - The user jutsu rows that reference the reskin
 */
const isAttachedToOwner = (
  reskin: { userId: string; jutsuId: string },
  usages: { userId: string; jutsuId: string }[],
) => {
  return usages.some(
    (usage) => usage.userId === reskin.userId && usage.jutsuId === reskin.jutsuId,
  );
};

/**
 * Fetch all jutsus for a user
 * @param client - The database client
 * @param userId - The ID of the user to fetch jutsus for
 * @param input - The input object
 * @returns
 */
export const fetchUserJutsus = async (
  client: DrizzleClient,
  userId: string,
  input?: UserJutsuFilteringSchema,
  options: { applyReskins?: boolean } = {},
) => {
  // Self-join alias to get the parent jutsu's parentJutsuId (grandparent)

  // Use the same ordering as fetchBloodlineJutsuReskins so only the resolved
  // variant's name matches when a group contains multiple variants of a parent.
  const linkedReskinName = selectUserDataForFetchUserJutsus(client, userId);
  const filters = jutsuDatabaseFilter(input, "all", sql`(${linkedReskinName})`);
  // Equipped slots stay visible; only the unequipped categories follow search filters.
  const inventoryFilter =
    input?.includeEquipped && filters.length > 0
      ? or(eq(userJutsu.equipped, true), and(...filters))
      : and(...filters);
  // Grab all userJutsus with Jutsu revisions and reskin data
  const [linkedReskins, revisions] = await Promise.all([
    fetchBloodlineJutsuReskins(client, [userId]),
    selectUserJutsuForFetchUserJutsus(client, userId, inventoryFilter),
  ]);
  const userjutsus =
    (await hydrateUserJutsus(client, revisions)) ??
    (await selectUserJutsuWithDefinitionsForFetchUserJutsus(
      client,
      userId,
      inventoryFilter,
    ));
  // First map to query-format
  const unskinnedUserJutsus = userjutsus.map((result) => ({
    ...result.UserJutsu,
    jutsu: {
      ...result.Jutsu,
      bloodline: result.Bloodline,
    },
    activeReskin: result.JutsuReskin,
    linkedReskin:
      linkedReskins.find(
        (row) =>
          row.userId === userId && row.jutsu.reskinParentJutsuId === result.Jutsu.id,
      )?.jutsu ?? null,
    // Grandparent ID — allows frontend to walk the full ancestor chain
    parentJutsuParentId: result.parentJutsu?.parentJutsuId ?? null,
    ancestorIds: [
      result.Jutsu.parentJutsuId,
      result.parentJutsu?.parentJutsuId ?? null,
    ].filter((id): id is string => !!id),
  }));
  // Combat stores shared base jutsu data and applies cosmetics through each owner's reference.
  return options.applyReskins === false
    ? unskinnedUserJutsus
    : unskinnedUserJutsus.map((userjutsu) => getReskinnedUserJutsu(userjutsu));
};

/**
 * Attach cached jutsu and bloodline definitions to rows read with their revisions, in the
 * shape of the joined read. Undefined when a definition changed or was deleted since the
 * read.
 */
const hydrateUserJutsus = async (
  client: DrizzleClient,
  rows: Awaited<ReturnType<typeof selectUserJutsuForFetchUserJutsus>>,
) => {
  // A jutsu without a bloodline still hashes its left-joined nulls.
  const bloodlines = rows.map((row) => (row.Bloodline?.id ? row.Bloodline : null));
  const [jutsus, bloodlineRows] = await Promise.all([
    jutsuDefinitions.hydrate(
      client,
      rows.map((row) => row.Jutsu),
    ),
    bloodlineDefinitions.hydrate(client, bloodlines),
  ]);
  if (!jutsus || !bloodlineRows) return undefined;
  return rows.map((row, index) => ({
    ...row,
    Jutsu: jutsus(row.Jutsu),
    Bloodline: bloodlineRows(bloodlines[index] ?? null),
  }));
};

/**
 * Hidden scope for a public jutsu catalogue: `staff` only when the request asks for hidden
 * jutsu and the signed-in viewer is a content editor, `released` otherwise.
 */
export const jutsuCatalogueHiddenScope = async (
  ctx: { drizzle: Pick<DrizzleClient, "query">; userId: string | null | undefined },
  hidden: boolean | undefined,
): Promise<JutsuHiddenScope> =>
  hidden === true && (await fetchCanListHiddenContent(ctx.drizzle, ctx.userId))
    ? "staff"
    : "released";

/**
 * Which hidden jutsu a jutsu query may return:
 * - `released`: never hidden jutsu, whatever `input.hidden` asks for (public catalogues).
 * - `staff`: `input.hidden` is applied, defaulting to released (content staff only, see
 *   `fetchCanListHiddenContent`).
 * - `all`: no hidden filter, for jutsu a character already owns.
 */
export type JutsuHiddenScope = "released" | "staff" | "all";

/**
 * Build the include and exclude filter conditions for jutsu queries.
 */
export const jutsuDatabaseFilter = (
  input?: JutsuFilteringSchema,
  hiddenScope: JutsuHiddenScope = "released",
  additionalName?: SQL,
) => {
  return [
    // -----------------------------
    // Include conditions
    // -----------------------------
    ...(input?.name
      ? [
          or(
            like(jutsu.name, `%${input.name}%`),
            additionalName ? like(additionalName, `%${input.name}%`) : undefined,
          ),
        ]
      : []),
    ...(input?.bloodline ? [eq(jutsu.bloodlineId, input.bloodline)] : []),
    ...(input?.jutsuType ? [inArray(jutsu.jutsuType, input.jutsuType)] : []),
    ...(input?.requiredLevel ? [gte(jutsu.requiredLevel, input.requiredLevel)] : []),
    ...(input?.rank?.length ? [inArray(jutsu.requiredRank, input.rank)] : []),
    ...(input?.rarity ? [eq(jutsu.jutsuRank, input.rarity)] : []),
    ...(input?.villageId ? [eq(jutsu.villageId, input.villageId)] : []),

    // Include and exclude animations in JSON
    ...JUTSU_ANIMATION_FILTERS.flatMap(([key, excludedKey, jsonPath]) => {
      const path = sql.raw(`'${jsonPath}'`);
      const included = input?.[key];
      return [
        ...(included
          ? [
              sql`JSON_SEARCH(${jutsu.effects}, 'one', ${included}, NULL, ${path}) IS NOT NULL`,
            ]
          : []),
        ...(input?.[excludedKey] ?? []).map(
          (excluded) =>
            sql`JSON_SEARCH(${jutsu.effects}, 'one', ${excluded}, NULL, ${path}) IS NULL`,
        ),
      ];
    }),
    ...(input?.classification
      ? [eq(jutsu.statClassification, input.classification)]
      : []),

    // "Include" elements, stats, effect
    ...(input?.element?.length
      ? [
          and(
            ...input.element.map(
              (e) =>
                sql`((${jutsu.elementClassification} IS NOT NULL AND ${jutsu.elementClassification} <> 'None' AND ${jutsu.elementClassification} = ${e}) OR JSON_SEARCH(${jutsu.effects}, 'one', ${e}, NULL, '$[*].elements[*]') IS NOT NULL)`,
            ),
          ),
        ]
      : []),
    ...(input?.stat?.length
      ? [
          and(
            ...input.stat.map((s) =>
              GeneralTypes.some((general) => general === s)
                ? sql`JSON_SEARCH(${jutsu.effects}, 'one', ${s}, NULL, '$[*].generalTypes[*]') IS NOT NULL`
                : sql`${jutsu.statClassification} = ${s}`,
            ),
          ),
        ]
      : []),
    ...(input?.effect?.length
      ? [
          or(
            ...input.effect.map(
              (e) =>
                sql`JSON_SEARCH(${jutsu.effects}, 'one', ${e}, NULL, '$[*].type') IS NOT NULL`,
            ),
          ),
        ]
      : []),

    ...(input?.method ? [eq(jutsu.method, input.method)] : []),
    ...(input?.target ? [eq(jutsu.target, input.target)] : []),

    // Battle usage type filter
    ...(input?.battleUsageType
      ? [eq(jutsu.battleUsageType, input.battleUsageType)]
      : []),

    // Action cost filter
    ...(input?.actionCostPerc !== undefined
      ? [eq(jutsu.actionCostPerc, input.actionCostPerc)]
      : []),

    ...(hiddenScope === "all"
      ? []
      : [eq(jutsu.hidden, hiddenScope === "staff" ? (input?.hidden ?? false) : false)]),

    // ---------------------------
    // Exclude: Single-value cols
    // ---------------------------
    ...(input?.excludedJutsuTypes?.length
      ? [notInArray(jutsu.jutsuType, input.excludedJutsuTypes)]
      : []),
    ...(input?.excludedClassifications?.length
      ? [notInArray(jutsu.statClassification, input.excludedClassifications)]
      : []),
    ...(input?.excludedRarities?.length
      ? input.excludedRarities.map((r) =>
          ne(jutsu.jutsuRank, r as "D" | "C" | "B" | "A" | "S" | "H"),
        )
      : []),
    ...(input?.excludedRanks?.length
      ? [notInArray(jutsu.requiredRank, input.excludedRanks)]
      : []),
    ...(input?.excludedMethods?.length
      ? [notInArray(jutsu.method, input.excludedMethods)]
      : []),
    ...(input?.excludedTargets?.length
      ? [notInArray(jutsu.target, input.excludedTargets)]
      : []),

    // --------------------------
    // Exclude elements/effects/stats in JSON
    // --------------------------
    ...(input?.excludedElements?.length
      ? input.excludedElements.map(
          (excludedEl) =>
            sql`((${jutsu.elementClassification} IS NULL OR ${jutsu.elementClassification} = 'None' OR ${jutsu.elementClassification} <> ${excludedEl}) AND JSON_SEARCH(${jutsu.effects}, 'one', ${excludedEl}, NULL, '$[*].elements[*]') IS NULL)`,
        )
      : []),
    ...(input?.excludedEffects?.length
      ? input.excludedEffects.map(
          (excludedEf) =>
            sql`JSON_SEARCH(${jutsu.effects}, 'one', ${excludedEf}, NULL, '$[*].type') IS NULL`,
        )
      : []),
    ...(input?.excludedStats?.length
      ? input.excludedStats.map((excludedSt) =>
          GeneralTypes.some((general) => general === excludedSt)
            ? sql`JSON_SEARCH(${jutsu.effects}, 'one', ${excludedSt}, NULL, '$[*].generalTypes[*]') IS NULL`
            : sql`(${jutsu.statClassification} IS NULL OR ${jutsu.statClassification} <> ${excludedSt})`,
        )
      : []),
  ];
};

/** Animation and sound filters: the include key, the exclude key and the effect path searched. */
const JUTSU_ANIMATION_FILTERS = [
  ["appear", "excludedAppear", "$[*].appearAnimation"],
  ["appearSfx", "excludedAppearSfx", "$[*].appearSfx"],
  ["static", "excludedStatic", "$[*].staticAnimation"],
  ["disappear", "excludedDisappear", "$[*].disappearAnimation"],
  ["disappearSfx", "excludedDisappearSfx", "$[*].disappearSfx"],
] as const;

/**
 * Utility: Post-filter jutsu-like rows to ensure includes are satisfied within the same effect
 */
export const filterByEffectConstraints = <
  T extends Pick<Jutsu, "effects" | "elementClassification"> &
    Partial<Pick<Jutsu, "statClassification">>,
>(
  rows: T[],
  input: JutsuFilteringSchema,
) => {
  const statMatches = input.stat?.filter((stat) =>
    GeneralTypes.some((general) => general === stat),
  );
  return rows.filter((row) => {
    const classification =
      row.elementClassification && row.elementClassification !== "None"
        ? row.elementClassification
        : undefined;
    if (
      input.stat?.some(
        (stat) =>
          !GeneralTypes.some((general) => general === stat) &&
          stat !== row.statClassification,
      )
    )
      return false;
    // Classification-only matches also include jutsu without effect tags.
    if (
      !statMatches?.length &&
      !input.effect?.length &&
      !input.appear &&
      !input.static &&
      !input.disappear &&
      input.element?.length &&
      input.element.every((element) => element === classification)
    ) {
      return true;
    }
    if (
      statMatches?.length ||
      input.effect ||
      input.element ||
      input.appear ||
      input.static ||
      input.disappear
    ) {
      return row.effects.some((e) => {
        const asString = JSON.stringify(e);

        const effectStats: string[] = [
          ...("generalTypes" in e && e.generalTypes ? e.generalTypes : []),
        ];
        const effectElements = [
          ...(classification ? [classification] : []),
          ...("elements" in e && e.elements ? e.elements : []),
        ] as string[];

        return (
          (!statMatches?.length || statMatches.every((x) => effectStats.includes(x))) &&
          (!input.effect || input.effect.some((x) => x === e.type)) &&
          (!input.element || input.element.every((x) => effectElements.includes(x))) &&
          (!input.appear || asString.includes(input.appear)) &&
          (!input.static || asString.includes(input.static)) &&
          (!input.disappear || asString.includes(input.disappear))
        );
      });
    }
    return true;
  });
};

/**
 * @param client - The database client
 * @param loadoutId - The ID of the loadout to select
 * @param loadouts - The loadouts to select from
 * @param user - The user data
 * @returns A promise that resolves to the result of the select
 */
export const selectJutsuLoadout = async (
  client: DrizzleClient,
  loadoutId: string,
  loadouts: JutsuLoadout[],
  userjutsus: UserJutsuWithRelations[],
  user: Pick<UserData, "userId" | "federalStatus" | "staffAccount">,
  // Filters saved jutsuIds to those still equippable. The jutsu-management path
  // passes full canUseJutsu validation; combat checks bloodline items and
  // effective masteries against its battle state.
  validateLoadout: (jutsuIds: string[]) => ComputedJutsuLoadout,
) => {
  // Guard: only loadouts within the user's current allowance are selectable, so
  // a downgraded user can't reach an out-of-range loadout by guessing its
  // deterministic id (loadouts are ordered the same way getLoadouts slices).
  const selectable = resolveSelectableLoadout(
    loadouts,
    loadoutId,
    fedJutsuLoadouts(user),
  );
  if (!selectable.ok) return errorResponse(selectable.message);
  const loadout = selectable.loadout;

  // Unlike selectItemLoadout (which re-checks availability inside the atomic SQL
  // CASE), jutsu eligibility derives entirely from the just-fetched snapshot
  // (ownership + canUseJutsu + caps), and no external subsystem mutates it
  // mid-request, so JS-side validation here needs no write-time re-check.
  const { equipIds, invalidJutsus } = validateLoadout(loadout.jutsuIds);

  // Update the active pointer and every equipped row in one multi-table UPDATE.
  // Keeping these writes in a single statement closes the window where
  // toggleEquip could observe the old pointer after the new loadout's equipped
  // rows were already applied (or vice versa).
  const equippedAssignment =
    equipIds.length > 0
      ? sql`CASE WHEN ${inArray(userJutsu.jutsuId, equipIds)} THEN 1 ELSE 0 END`
      : sql`0`;
  await executeRowsForSelectJutsuLoadout(client, loadout, equippedAssignment, user);
  // The write reads the loadout's AI rules choice live, so read back what it stored.
  const stored = await fetchUserDataForSelectJutsuLoadout(client, user.userId);
  if (stored?.jutsuLoadout !== loadout.id) {
    return errorResponse("Your jutsu loadout changed. Please try again.");
  }

  const message =
    invalidJutsus.length > 0
      ? `Loadout selected. Warnings: ${invalidJutsus.join(", ")}`
      : `Loadout selected`;

  return {
    success: true,
    message,
    jutsus: userjutsus.filter((u) => equipIds.includes(u.jutsuId)),
    aiProfileId: stored.aiProfileId,
  };
};

/**
 * Unequip a row if it falls outside the first-N kept slots for any exceeded cap.
 * Used after inserting already-equipped (startTraining) and after a successful
 * under-cap equip CAS (toggleEquip) to close concurrent-equip races without
 * making both racers lose.
 *
 * Returns true when the row remains equipped (no rollback).
 */
export const rollbackEquipIfOverCap = async (args: {
  client: DrizzleClient;
  userId: string;
  userJutsuId: string;
  maxEquip: number;
  flags: JutsuCapFlags;
  caps: JutsuEquipCap[];
}): Promise<boolean> => {
  const { client, userId, userJutsuId, maxEquip, flags, caps } = args;
  // Retry cleanup independently so a committed equip still receives its overflow check.
  const rollback = await retryOnDeadlock(async () =>
    updateUserJutsuForRollbackEquipIfOverCap(
      client,
      userJutsuId,
      userId,
      maxEquip,
      flags,
      caps,
    ),
  );
  return rollback.rowsAffected === 0;
};

export type TryEquipUserJutsuResult = "equipped" | "already-equipped" | "cap-reached";

/**
 * Equip a single userJutsu row under live equip-cap guards.
 *
 * Pre-check counts in the UPDATE WHERE reject the common already-at-cap case.
 * Those counts alone are not race-safe across distinct rows: two concurrent
 * equips can each lock a different PK, both observe "under cap", and both
 * persist. After a successful equip we therefore re-rank and roll this row
 * back only when it sits outside the first-N kept slots for an exceeded cap
 * (so one concurrent racer keeps the slot).
 */
export const tryEquipUserJutsuAtomically = async (
  args: EquipUserJutsuArgs,
): Promise<TryEquipUserJutsuResult> => {
  const equipped = await equipUserJutsuUnderCaps(args);
  if (equipped !== "equipped") return equipped;
  const kept = await rollbackEquipIfOverCap(args);
  return kept ? "equipped" : "cap-reached";
};

/**
 * The guarded equip of `tryEquipUserJutsuAtomically` without its re-rank, for callers that
 * run `rollbackEquipIfOverCap` next to other writes that need only the equip.
 */
export const equipUserJutsuUnderCaps = async (
  args: EquipUserJutsuArgs,
): Promise<TryEquipUserJutsuResult> => {
  const { client, userId, userJutsuId, maxEquip, flags, caps } = args;

  const result = await retryOnDeadlock(async () =>
    updateUserJutsuForTryEquipUserJutsuAtomically(
      client,
      userJutsuId,
      userId,
      maxEquip,
      flags,
      caps,
    ),
  );
  if (result.rowsAffected !== 1) {
    // Distinguish double-click / concurrent equip from a genuine cap rejection.
    const [row] = await selectUserJutsuEquipped(client, userJutsuId, userId);
    return row?.equipped ? "already-equipped" : "cap-reached";
  }
  return "equipped";
};

type EquipUserJutsuArgs = {
  client: DrizzleClient;
  userId: string;
  userJutsuId: string;
  maxEquip: number;
  flags: JutsuCapFlags;
  caps: JutsuEquipCap[];
};

/**
 * Append a jutsuId to a loadout's JSON array without rewriting the whole array, so
 * concurrent equips cannot drop each other's IDs. Idempotent via NOT JSON_CONTAINS.
 * Only mutates the loadout if it is still the user's active pointer — otherwise a
 * concurrent selectJutsuLoadout would desynchronize the old loadout from equipped
 * rows. Concurrent edits retry without projecting.
 * @returns "snapshot" when the expected order matched, "confirmed" for success without that
 * baseline proof, or false when synchronization cannot be confirmed.
 */
const appendJutsuIdToLoadoutAtomically = async (args: {
  client: DrizzleClient;
  loadoutId: string;
  userId: string;
  jutsuId: string;
  expectedJutsuIds?: string[];
}): Promise<false | "snapshot" | "confirmed"> => {
  const { client, loadoutId, userId, jutsuId } = args;
  try {
    const result = await updateJutsuLoadoutForAppendJutsuIdToLoadoutAtomically(
      client,
      jutsuId,
      loadoutId,
      userId,
      args.expectedJutsuIds,
    );
    if (result.rowsAffected === 1)
      return args.expectedJutsuIds ? "snapshot" : "confirmed";
    if (
      args.expectedJutsuIds &&
      (
        await updateJutsuLoadoutForAppendJutsuIdToLoadoutAtomically(
          client,
          jutsuId,
          loadoutId,
          userId,
        )
      ).rowsAffected === 1
    )
      return "confirmed";
    // Already present, pointer moved, or missing loadout — check the active one.
    const ids = await fetchActiveLoadoutJutsuIds(client, userId);
    return ids?.includes(jutsuId) ? "confirmed" : false;
  } catch {
    return false;
  }
};

/**
 * Escape `%`, `_`, and `\` so MySQL JSON_SEARCH treats the needle as a literal
 * (JSON_SEARCH uses LIKE matching). nanoid IDs commonly contain `_`.
 */
const escapeJsonSearchPattern = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");

/**
 * Remove a jutsuId from a loadout's JSON array without rewriting the whole array, so
 * concurrent unequips cannot restore each other's IDs from stale snapshots.
 * Only mutates the loadout if it is still the user's active pointer.
 * Concurrent edits retry without projecting.
 * @returns "snapshot" when the expected order matched, "confirmed" for success without that
 * baseline proof, or false when synchronization cannot be confirmed.
 */
const removeJutsuIdFromLoadoutAtomically = async (args: {
  client: DrizzleClient;
  loadoutId: string;
  userId: string;
  jutsuId: string;
  expectedJutsuIds?: string[];
}): Promise<false | "snapshot" | "confirmed"> => {
  const { client, loadoutId, userId, jutsuId } = args;
  const searchPattern = escapeJsonSearchPattern(jutsuId);
  try {
    const result = await updateJutsuLoadoutForRemoveJutsuIdFromLoadoutAtomically(
      client,
      searchPattern,
      loadoutId,
      userId,

      jutsuId,
      args.expectedJutsuIds,
    );
    if (result.rowsAffected === 1)
      return args.expectedJutsuIds ? "snapshot" : "confirmed";
    if (
      args.expectedJutsuIds &&
      (
        await updateJutsuLoadoutForRemoveJutsuIdFromLoadoutAtomically(
          client,
          searchPattern,
          loadoutId,
          userId,
          jutsuId,
        )
      ).rowsAffected === 1
    )
      return "confirmed";
    // Pointer moved or already absent — only the active loadout must lack this id.
    const ids = await fetchActiveLoadoutJutsuIds(client, userId);
    return !ids?.includes(jutsuId) ? "confirmed" : false;
  } catch {
    return false;
  }
};

/**
 * Commit the edited jutsu, inherited child mechanics and their audit logs together.
 * A single guarded update cannot preserve this multi-row invariant. Creation,
 * linking and deletion share the source row lock; sorted jutsu locks precede group
 * locks. Re-read under those locks before validating, then batch the child write.
 * Callers invalidate content proposals only after this transaction succeeds.
 */
const saveJutsuFamily = async (
  client: DrizzleClient,
  entry: Jutsu,
  data: ZodJutsuType,
  userId: string,
  changeNote: string,
) =>
  retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const lockIds = [
        ...new Set(
          [
            entry.id,
            entry.reskinParentJutsuId,
            data.reskinParentJutsuId,
            data.parentJutsuId,
          ].filter((id): id is string => !!id),
        ),
      ].sort();
      const locked = await selectJutsuForSaveJutsuFamily(tx, lockIds);
      const current = locked.find((row) => row.id === entry.id);
      if (!current || current.updatedAt.getTime() !== entry.updatedAt.getTime())
        return errorResponse("Jutsu changed; refresh before saving");
      // Evolution edits and reskin linking share the candidate parent's lock.
      const evolutionParent = locked.find((row) => row.id === data.parentJutsuId);
      if (evolutionParent?.reskinParentJutsuId)
        return errorResponse("Reskins cannot be evolution parents");
      const related = await selectJutsuForSaveJutsuFamily2(tx, entry, data);
      const children = related.filter((row) => row.reskinParentJutsuId === entry.id);
      if (
        data.reskinParentJutsuId &&
        related.some((row) => row.parentJutsuId === entry.id)
      )
        return errorResponse("Reskins cannot have evolution links or reskin children");
      if (data.reskinParentJutsuId && children.length)
        return errorResponse("Unlink child reskins before linking this jutsu");
      const parent = locked.find((row) => row.id === data.reskinParentJutsuId);
      if (
        data.reskinParentJutsuId &&
        (!parent || parent.reskinParentJutsuId || parent.jutsuRank === "H")
      )
        return errorResponse("Reskin parent changed; refresh before saving");
      if (parent) {
        // Use the current source mechanics, never the child editor's snapshot.
        data = {
          ...data,
          ...getJutsuReskinMechanics(parent),
          jutsuRank: "H",
          effects: inheritJutsuReskinEffects(parent.effects, data.effects),
        };
        if (data.bloodlineReskinId) {
          const [group] = await selectBloodlineReskinForUpdate(
            tx,
            data.bloodlineReskinId,
          );
          if (!group || group.bloodlineId !== parent.bloodlineId)
            return errorResponse("Bloodline reskin no longer matches the parent");
        }
      }
      if (
        children.some(
          (child) => child.bloodlineReskinId && child.bloodlineId !== data.bloodlineId,
        )
      )
        return errorResponse(
          "Unlink bloodline reskins before changing the parent's bloodline",
        );
      if (children.length && data.jutsuRank === "H")
        return errorResponse("A reskin parent cannot have H rank");
      const mechanics = getJutsuReskinMechanics(data);
      const updates = children.map((child) => ({
        original: child,
        updated: {
          ...child,
          ...mechanics,
          effects: inheritJutsuReskinEffects(data.effects, child.effects),
        },
      }));
      for (const variant of [data, ...updates.map(({ updated }) => updated)]) {
        const valid = JutsuValidator.safeParse(variant);
        if (!valid.success)
          return errorResponse(
            `Invalid reskin mechanics or cosmetics for ${variant.name}: ${valid.error.issues[0]?.message}`,
          );
        if (!variant.hidden && !hasAppearAnimation(variant.effects))
          return errorResponse(
            `Visible jutsu ${variant.name} needs an effect with both appear animation and sound`,
          );
      }
      const diff = calculateContentDiff(current, { ...current, ...data });
      const latestUpdatedAt = children.reduce(
        (latest, child) =>
          child.updatedAt.getTime() > latest.getTime() ? child.updatedAt : latest,
        current.updatedAt,
      );
      const updatedAt = getNextUserSnapshotAt(latestUpdatedAt);
      await updateJutsuForSaveJutsuFamily(tx, data, updatedAt, entry);
      if (children.length) {
        // One batched child write preserves each effect's cosmetic fields.
        const cases = updates.map(
          ({ updated }) =>
            sql`WHEN ${updated.id} THEN ${JSON.stringify(updated.effects)}`,
        );
        await updateJutsuForSaveJutsuFamily2(tx, mechanics, cases, updatedAt, children);
      }
      await insertActionLogForSaveJutsuFamily(
        tx,
        userId,
        diff,
        entry,
        updates,
        data,
        changeNote,
      );
      return {
        success: true as const,
        diff,
        ids: [entry.id, ...children.map((child) => child.id)],
      };
    }),
  );

/** "level 3" or "levels 3-5" */
const formatLevelRange = (from: number, to: number) =>
  from === to ? `level ${from}` : `levels ${from}-${to}`;
