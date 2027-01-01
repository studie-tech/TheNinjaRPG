import * as Sentry from "@sentry/nextjs";
import { eq, gte, isNull, notExists, sql } from "drizzle-orm";
import { customAlphabet, nanoid } from "nanoid";
import { after } from "next/server";
import { z } from "zod";
import {
  canBootstrapQuestType,
  getAwardExperienceToAllUserUpdate,
  getAwardExperienceUserUpdate,
  getClaimVotesUserUpdate,
  getExpressTrialsUserUpdate,
  getLevelGain,
  getTavernColorPatch,
  getToggleDeletionTimerUserUpdate,
  getUpdatePreferencesUserUpdate,
  getUpdateSpriteWardrobeUserUpdate,
  getUpdateTavernColorUserUpdate,
  getUpdateTutorialStepUserUpdate,
  getUpdateUsernameUserUpdate,
  getUserProgressionUpdate,
  getUseUnusedExperiencePointsUserUpdate,
  splitAchievementProgress,
} from "@/deltas/profile";
import {
  ACTIVE_VOTING_SITES,
  BasicElementName,
  CHARACTER_DELETION_CONFIRMATION,
  CHARACTER_DELETION_DELAY_DAYS,
  COST_CHANGE_USERNAME,
  COST_TAVERN_COLOR_CHANGE,
  type CombatStatName,
  CombatStatNames,
  DURABILITY_MAX_DEFAULT,
  EXPRESS_TRIALS_SHURIKEN,
  GENIN_EXAM_LEVEL,
  getUserCaps,
  KAGE_MIN_PRESTIGE,
  KAGE_PRESTIGE_REQUIREMENT,
  MAP_WAKE_ISLAND_SECTOR,
  MAX_ATTRIBUTES,
  MAX_SKILL_POINTS,
  type MasteryName,
  MasteryNames,
  REGEN_SECONDS,
  SEICHI_SILVER_ADJUST_LIMIT,
  SENSEI_MAX_STUDENT_LEVEL,
  SHRINE_BOOST_TYPES,
  SKILL_POINT_MAX_LEVEL,
  SKILL_POINT_MIN_LEVEL,
  SKILL_TREE_REQUIRED_RANK,
  TERRITORY_WAR_BOOST_PERCENT,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_ITEM_ID,
  TUTORIAL_JUTSU_ID,
  TUTORIAL_STARTER_QUEST_ID,
  TUTORIAL_STEPS_COUNT,
  TUTORIAL_STEPS_FINGERPRINT,
  UserRanks,
  VILLAGE_SYNDICATE_ID,
} from "@/drizzle/constants";
import {
  type Bloodline,
  type BloodlineReskin,
  type Clan,
  type CraftingServiceRequest,
  type Item,
  type Jutsu,
  type Quest,
  type SageMode,
  type UserData,
  type UserItem,
  type UserItemWithRelations,
  type UserJutsu,
  type UserQuest,
  type UserQueue,
  type UserTitle,
  type UserVote,
  type userCookingJob,
  userData,
  type Village,
  type VillageAlliance,
} from "@/drizzle/schema";
import { getReskinnedBloodline } from "@/libs/bloodline";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import { characterFeatureProfile } from "@/libs/characterSprites/features";
import {
  resolveNpcBase,
  resolveNpcCosmetic,
  resolveNpcInventory,
  sharedNpcPortrait,
} from "@/libs/characterSprites/npcEquipment";
import {
  deletedReason,
  editedReason,
  outdateProposalsFor,
} from "@/libs/contentReview/outdate";
import { getWorldCyclePosition } from "@/libs/dayNight";
import { activeDungeonNotification } from "@/libs/dungeon";
import { elementalGainRoom } from "@/libs/elementalMastery";
import { getExperimentAssignments } from "@/libs/experimentAnalytics";
import { getFarmNotifications } from "@/libs/farming";
import {
  getGameSettingBoost,
  getGlobalGameSettingNotifications,
} from "@/libs/gameSettingBoost";
import { getGameSetting, updateGameSetting } from "@/libs/gamesettings";
import { canEquipAdditional, findFreeEquipSlot } from "@/libs/item";
import { getJutsuCapFlags } from "@/libs/jutsu";
import { calcJutsuEquipLimit, checkJutsuBloodlineItem } from "@/libs/jutsuRequirements";
import {
  effectiveMasteries,
  type MasterySources,
  type MasteryStatSource,
} from "@/libs/mastery";
import {
  allocateMasteryGains,
  assignableMasteryNames,
} from "@/libs/masteryProgression";
import type { NavBarDropdownLink } from "@/libs/menus";
import { deferModeration } from "@/libs/moderation/defer";
import { validateUserUpdateReason } from "@/libs/moderator";
import { isQuestComplete } from "@/libs/objectives";
import { findMercenaryWarId, getWarSide } from "@/libs/objectiveWar";
import { isNewOnlineRecord } from "@/libs/onlineRecord";
import { petExperienceGainSql } from "@/libs/pets/experience";
import { hasActiveGeneration } from "@/libs/pets/progression";
import {
  calcActiveUserRegen,
  calcCP,
  calcEnergy,
  calcHP,
  calcLevelRequirements,
  calcMaxEnergy,
  calcSP,
  canAssignExperience,
  clampStoredPools,
  cloneAiUsernameCandidates,
  EXPERIENCE_ASSIGNMENT_CONFLICT_MESSAGE,
  experienceAssignmentBlockMessage,
  getAssignedCombatStatTotal,
  levelUpBlockMessage,
  pickCloneAiUsername,
  recruiterLevelReward,
  scaleUserStats,
} from "@/libs/profile";
import { getServerPusher } from "@/libs/pusher";
import { boostPvpGain, getPvpBoost } from "@/libs/pvpExperience";
import {
  filterQuestTrackersForDbPersist,
  getNewTrackers,
  getQuestTargetSectorsToCheck,
} from "@/libs/quest";
import { isAvailableUserQuests } from "@/libs/quest/availability";
import {
  getPublicQuestUser,
  mockAchievementHistoryEntries,
  publishedAchievementsOf,
} from "@/libs/quest/projection";
import { isQuestPartyHelperAttempt } from "@/libs/questParty";
import { getIsolatedPyramid } from "@/libs/questRun";
import {
  getRaidObjectiveData,
  isRaidListedForVillage,
  raidRewardBlockMessage,
} from "@/libs/raids";
import { hasRequiredRank } from "@/libs/rank";
import { getUserRegenerationGain } from "@/libs/regeneration";
import { createThumbnail } from "@/libs/replicate";
import { reservedContentDeletionError } from "@/libs/reservedContent";
import { hasRequiredSkill } from "@/libs/skillRequirements";
import { callDiscordContent } from "@/libs/socials";
import { STORY_SYSTEM_IDS } from "@/libs/storyGuidance";
import { getTerritoryWarBoost, getTerritoryWarBoostUntil } from "@/libs/territoryWar";
import {
  getTimedRegeneration,
  getTimedRegenerationGain,
  type TimedBuff,
} from "@/libs/timedBuffs";
import { regenerationBuffs } from "@/libs/titles";
import {
  applyMasteryTrainingGains,
  getReducedGainsDays,
  inferJutsuTrainingStartedAt,
  settleQueuedTraining,
} from "@/libs/train";
import {
  getNoJutsuEquippedNotifications,
  getUserFactionNotifications,
} from "@/libs/userNotifications";
import { copyAiWardrobe, findAiForClone, type WardrobeSlot } from "@/queries/ai";
import { fetchSquad } from "@/queries/anbu";
import { selectCharacterLibrary } from "@/queries/asset";
import { incrementUserBank } from "@/queries/bank";
import { updateSpriteWardrobe } from "@/queries/characterSprites";
import { fetchClan } from "@/queries/clan";
import { claimDungeonQueue, findActiveDungeonRun } from "@/queries/dungeon";
import { listHuntingHabitats } from "@/queries/hunting";
import { fetchItem, insertUserItems } from "@/queries/item";
import {
  fetchJutsu,
  updateJutsuLoadoutForAppendJutsuIdToLoadoutAtomically,
  updateUserJutsuForRollbackEquipIfOverCap,
} from "@/queries/jutsu";
import { fetchJutsuEquipCaps } from "@/queries/jutsuEquipLimit";
import { fetchKageReplacement } from "@/queries/kage";
import {
  BOOTSTRAP_QUEST_TYPES,
  countUsersActiveInLastDay,
  deleteReviewedUserItems,
  deleteUserAttributeForDeleteAttribute,
  deleteUserBlackListForToggleBlacklistEntry,
  deleteUserItemForApplyUserContentChanges,
  deleteUserJutsuForApplyUserContentChanges,
  executeClaimVotes,
  fetchActiveRaids,
  fetchActiveShrineLobbies,
  fetchAllActiveWars,
  fetchAllGameSettings,
  fetchAttributes,
  fetchHasUnansweredSurveys,
  fetchHasUnvotedPolls,
  fetchUser,
  findAbEventForUpdateTutorialStep,
  findCharacterNindoContent,
  findOwnedUserPet,
  findSageModeForUpdateUser,
  findUserBlackListForToggleBlacklistEntry,
  findUserById,
  findUserDataForFetchUpdatedUserOnce,
  findUserDataForGetAi,
  findUserDataForGetPublicUser2,
  findUserDataForGetSeichiSilverForStaff,
  findUserDataForGetUsername,
  findUserDataForUpdateAi,
  findUserDataForUpdateUser,
  findUserDataForUpdateUsername,
  findUserNindoByUserId,
  findUserRoleById,
  findUserVoteForClaimVotes,
  findVillageForFetchUpdatedUserOnce,
  insertAbEventForUpdateTutorialStep,
  insertActionLogForAdjustSeichiSilver,
  insertActionLogForAdjustSeichiSilver2,
  insertActionLogForAwardExperience,
  insertActionLogForAwardExperienceToAll,
  insertActionLogForResetPetImageGeneration,
  insertActionLogForUpdateAi,
  insertActionLogForUpdateTavernColor,
  insertActionLogForUpdateUser,
  insertActionLogForUpdateUser2,
  insertActionLogForUpdateUsername,
  insertRecruitmentRewardsForLevelUp,
  insertTrainingLogForPersistPassiveRegenToDb,
  insertTrainingLogForPersistPassiveRegenToDb2,
  insertUserAttributeForInsertAttribute,
  insertUserBlackListForToggleBlacklistEntry,
  insertUserDataForCloneAi,
  insertUserDataForCreate,
  insertUserItemForApplyUserContentChanges,
  insertUserItemForCloneAi,
  insertUserJutsuForApplyUserContentChanges,
  insertUserJutsuForCloneAi,
  insertUserJutsuForExpressTrials,
  insertUserNindoForCloneAi,
  insertUserNindoForUpdateNindo,
  insertUserVoteForFetchUpdatedUserOnce,
  listItemForComputeUserContentChanges,
  listJutsuForComputeUserContentChanges,
  listQuestPartyForGetUser,
  listRaidParticipationForGetDashboard,
  listRecruitmentRewardsForGetRecruitmentRewards,
  listTakenUsernamesForCloneAi,
  listUserBlackListForGetBlacklist,
  listUserDataForGetAllAiNames,
  listUserDataForGetStrongestUsers,
  listUserDataForSearchUsers,
  listUserJutsuByUserId,
  listUserPetForGetPetImageGenerationForStaff,
  selectQuestForFetchQuestBootstrap,
  selectQuestHistoryForWhere,
  selectUserDataForCountOnlineUsers,
  selectUserDataForLevelUp,
  selectUserDataPrestigeForFetchUpdatedUserOnce,
  selectUserItemForExpressTrials,
  selectUserItemForGetSidebarTimers,
  selectUserItemImbuementForGetSidebarTimers,
  selectUserJutsuForFetchJutsuTimers,
  USER_SEARCH_LIMIT,
  updateQuestHistoryForExpressTrials,
  updateQuestHistoryForFetchUpdatedUserOnce,
  updateUserActivity,
  updateUserDataForAwardExperience,
  updateUserDataForAwardExperienceToAll,
  updateUserDataForFetchUpdatedUserOnce,
  updateUserDataForGetPublicUser,
  updateUserDataForMarkIntroSeen,
  updateUserDataForToggleDeletionTimer,
  updateUserDataForUpdateAi,
  updateUserDataForUpdateBattleDescription,
  updateUserDataForUpdatePreferences,
  updateUserDataForUpdateTavernColor,
  updateUserDataForUpdateTutorialStep,
  updateUserDataForUpdateUser,
  updateUserDataForUpdateUsername,
  updateUserItemForUpdateAi,
  updateUserNindoForUpdateNindo,
  updateUserPetForResetPetImageGeneration,
  updateVillageForFetchUpdatedUserOnce,
  upsertHistoricalIp,
} from "@/queries/profile";
import { questRevisionRelation } from "@/queries/questRevisions";
import { fetchQuest, fetchQuestDiscoverySummaryCandidates } from "@/queries/quests";
import {
  copyAiSpriteAnimationBindings,
  listAiSpriteAnimationBindings,
} from "@/queries/spriteAnimation";
import { fetchEventNoticeState } from "@/queries/tournamentEvents";
import { fetchJutsuQueueSummary } from "@/queries/train";
import { fetchVillage, fetchVillages } from "@/queries/village";
import { removeFromSquad } from "@/routers/anbu";
import { removeFromClan } from "@/routers/clan";
import {
  baseServerResponse,
  cdnCachedProcedure,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { scopedRead } from "@/server/requestScope";
import { deleteUser } from "@/server/utils/accountDeletion/deleteUserData";
import {
  type ActionReadinessWrite,
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { fetchAchievementCatalogue } from "@/server/utils/caches/achievementCatalogue";
import { fetchBloodlineCollectionCatalogue } from "@/server/utils/caches/bloodlineCollectionCatalogue";
import { invalidateOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import {
  adjustSeichiSilverAtomically,
  claimUserSnapshot,
} from "@/server/utils/concurrency";
import { settleCookingExperience } from "@/server/utils/cooking";
import { settleCraftingServices } from "@/server/utils/craftingServices";
import { scheduleDiscordSync } from "@/server/utils/discord/sync";
import { expireDungeonRun } from "@/server/utils/dungeon";
import { setEmptyStringsToNulls } from "@/server/utils/emptyStrings";
import { hashIp } from "@/server/utils/ipHash";
import { type ItemHistoryEntry, recordItemHistory } from "@/server/utils/itemHistory";
import {
  elementalSnapshotConditions,
  masteryGainUpdates,
} from "@/server/utils/masteryProgression";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { resumeBracketImmunitySql } from "@/server/utils/objectiveWar";
import { offsetPage } from "@/server/utils/pagination";
import {
  deliverUserAnnouncements,
  fetchPublicUsers,
  listUserAnnouncements,
} from "@/server/utils/profile";
import {
  fetchActionUser,
  fetchProfileUser,
  fetchProgressionProfileUser,
} from "@/server/utils/profileDefinitions";
import {
  buildDeferredRegenSettlement,
  buildDerivedUserRegenUpdate,
} from "@/server/utils/profileRegen";
import { insertNextQuest, upsertQuestEntry } from "@/server/utils/questAssignment";
import {
  fetchAchievementObjectiveJutsus,
  hydrateQuestCollections,
} from "@/server/utils/questCollections";
import { handleQuestConsequences } from "@/server/utils/questConsequences";
import {
  applyQuestParty,
  type LoadedQuestParty,
  synchronizeQuestParty,
} from "@/server/utils/questParty";
import { withQuestDefinitions } from "@/server/utils/questRevisions";
import { checkQuestTargets } from "@/server/utils/questTargets";
import {
  awardRecruitRankMilestonesSafely,
  fetchRecruitMilestoneSummary,
} from "@/server/utils/recruitment";
import { userRegenerationGainSql } from "@/server/utils/regeneration";
import { retainSanctionIps } from "@/server/utils/sanctionTombstone";
import { fetchPublishedSectorMaps } from "@/server/utils/sectorMap";
import { flushSafe } from "@/server/utils/sentry";
import { shrineLobbyFreshAfter } from "@/server/utils/shrine";
import {
  hasDueTimedJob,
  settleDueTimedQueues,
  settleJutsuTrainingQueue,
} from "@/server/utils/userQueue";
import { chunkArray, getRandomElement } from "@/utils/array";
import { calculateContentDiff } from "@/utils/diff";
import {
  canAwardExperience,
  canChangeContent,
  canChangeUserRolesTo,
  canDeleteUsers,
  canEditBloodline,
  canEditItems,
  canEditJutsus,
  canEditRank,
  canEditRankedLp,
  canEditSeichiSilver,
  canEditStaffAccountFlag,
  canEditUsername,
  canEditVillage,
  canInteractWithPolls,
  canOnlyEditSelf,
  canPromoteUsersToStaff,
  canResetPetImageGeneration,
  canSeeIps,
  canSeeSecretData,
  canViewContentDefinition,
  getBanOrSilenceRestriction,
  getContentRole,
  isRestrictedToSelf,
  isStaffRole,
} from "@/utils/permissions";
import { checkForBadWords } from "@/utils/profanity";
import sanitize from "@/utils/sanitize";
import {
  DAY_S,
  isDifferentDay,
  regenTicksSince,
  secondsFromDate,
  secondsFromNow,
  secondsPassed,
} from "@/utils/time";
import {
  countBoostingShrines,
  getShrineBoost,
  type ProfileVillageStructure,
  toProfileVillageStructure,
} from "@/utils/village";
import { insertAiSchema } from "@/validators/aiInput";
import { mutateContentSchema } from "@/validators/comments";
import { experienceAwardSchema, idSchema } from "@/validators/misc";
import {
  attributes,
  colors,
  eyeColors,
  getAttributeGroup,
  getCharacterAttributes,
  skin_colors,
  usernameSchema,
} from "@/validators/register";
import {
  isReservedCustomTitle,
  RESERVED_CUSTOM_TITLE_MESSAGE,
} from "@/validators/reservedName";
import {
  defaultSpriteWardrobe,
  spriteAccessoriesValidator,
  starterClothingValidator,
} from "@/validators/spriteWardrobe";
import {
  createAssignedExperienceSchema,
  getPublicUsersSchema,
  tavernColorChangeSchema,
  updateUserPreferencesSchema,
  updateUserSchema,
} from "@/validators/user";
import { userDeltaResponseSchema } from "@/validators/userCache";

const adjustSeichiSilverSchema = z.object({
  userId: z.string(),
  delta: z.coerce
    .number()
    .int()
    .min(-SEICHI_SILVER_ADJUST_LIMIT)
    .max(SEICHI_SILVER_ADJUST_LIMIT)
    .refine((d) => d !== 0, { message: "Delta cannot be zero" }),
  reason: z.string().trim().min(10).max(500),
});

/** Identify the owner's companion and require an auditable reason for restoring attempts. */
const resetPetImageGenerationSchema = z.object({
  userId: z.string().min(1),
  petId: z.string().min(1),
  reason: z.string().trim().min(10).max(500),
});

const pusher = getServerPusher();
const voteSecret = customAlphabet("1234567890abcdefghijklmnopqrstuvwxyzABCDEF", 8);

export const profileRouter = createTRPCRouter({
  getDashboard: protectedProcedure
    .meta({
      mcp: {
        description: "Get compact profile dashboard discovery and reward summaries",
      },
    })
    .query(async ({ ctx }) => {
      const [candidates, raidParticipations] = await Promise.all([
        fetchQuestDiscoverySummaryCandidates(ctx.drizzle, ctx.userId, {
          questTypes: [
            "event",
            "mission",
            "errand",
            "crime",
            "medical",
            "pvp",
            "war",
            "story",
            "battlepyramid",
          ],
        }),
        listRaidParticipationForGetDashboard(ctx.drizzle, ctx),
      ]);

      // Participation history can outlive a deleted raid; only existing raids
      // can contribute dashboard progress or claimable rewards.
      const existingRaidParticipations = raidParticipations.filter(
        (participation) => participation.quest,
      );
      const raidRewards = existingRaidParticipations.flatMap((participation) => {
        const claimableCount = participation.quest.raidDamageThresholds.filter(
          (threshold) => !raidRewardBlockMessage(participation, threshold),
        ).length;
        if (claimableCount === 0) return [];
        return [
          {
            raidId: participation.quest.id,
            raidName: participation.quest.name,
            claimableCount,
          },
        ];
      });

      return {
        // Dashboard discovery shows published content even for staff who can play hidden quests.
        candidates: candidates.filter((candidate) => !candidate.hidden),
        raidProgress: existingRaidParticipations.map((participation) => ({
          raidId: participation.quest.id,
          damageDealt: participation.damageDealt,
        })),
        raidRewards,
      };
    }),
  getSidebarTimers: protectedProcedure.query(async ({ ctx }) => {
    const now = sql`NOW(3)`;

    // The running training and the levels waiting behind it, each in one query.
    const fetchJutsuTimers = () =>
      Promise.all([
        selectUserJutsuForFetchJutsuTimers(ctx.drizzle, ctx, now),
        fetchJutsuQueueSummary(ctx.drizzle, ctx.userId),
      ]);
    let [[jutsuTrainingRows, waitingJutsu], craftingRows, imbuementRows] =
      await Promise.all([
        fetchJutsuTimers(),
        selectUserItemForGetSidebarTimers(ctx.drizzle, ctx, now),
        selectUserItemImbuementForGetSidebarTimers(ctx.drizzle, ctx, now),
      ]);
    // A queued jutsu level whose turn has come only becomes `UserJutsu` training once
    // settled. The timers are polled on their own, so settle here too: the dashboard and
    // sidebar never show an idle gap between a finished level and the next queued one.
    // Only a due row costs more queries; then only the jutsu timers are read again.
    if (hasDueTimedJob(waitingJutsu)) {
      try {
        // Started levels and rescheduled ones both change what is shown.
        await settleJutsuTrainingQueue(ctx.drizzle, ctx.userId);
        [jutsuTrainingRows, waitingJutsu] = await fetchJutsuTimers();
      } catch (error) {
        // Show the queue as it is; the next poll or refresh settles it.
        Sentry.captureException(error, {
          level: "warning",
          tags: { source: "sidebarJutsuQueue" },
        });
      }
    }
    const nextQueuedJutsu = waitingJutsu[0];

    const jutsuTrainingRow = jutsuTrainingRows[0];
    const crafting = craftingRows[0];
    const jutsuTraining = jutsuTrainingRow?.finishTraining
      ? {
          name: jutsuTrainingRow.name,
          level: jutsuTrainingRow.level,
          trainingStartedAt:
            jutsuTrainingRow.trainingStartedAt ??
            inferJutsuTrainingStartedAt(
              jutsuTrainingRow.finishTraining,
              {
                jutsuRank: jutsuTrainingRow.jutsuRank,
                requiredRank: jutsuTrainingRow.requiredRank,
              },
              jutsuTrainingRow.level,
              { senseiId: jutsuTrainingRow.senseiId, rank: jutsuTrainingRow.rank },
            ),
          finishTraining: jutsuTrainingRow.finishTraining,
        }
      : null;

    return {
      jutsuTraining,
      // Levels waiting behind the active jutsu training
      jutsuQueue: {
        count: waitingJutsu.length,
        next: nextQueuedJutsu
          ? {
              name: nextQueuedJutsu.name ?? "Removed jutsu",
              // The first waiting entry trains one level past what is owned now.
              level: (nextQueuedJutsu.ownedLevel ?? 0) + 1,
              startsAt: nextQueuedJutsu.startsAt,
            }
          : null,
      },
      crafting: crafting?.craftingFinishedAt
        ? { ...crafting, craftingFinishedAt: crafting.craftingFinishedAt }
        : null,
      imbuement: imbuementRows[0] ?? null,
    };
  }),
  // Update battle description setting
  updateBattleDescription: protectedProcedure
    .meta({
      mcp: { description: "Toggle battle description visibility" },
    })
    .input(z.object({ showBattleDescription: z.boolean() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Mutate
      const result = await updateUserDataForUpdateBattleDescription(
        ctx.drizzle,
        input,
        ctx,
      );
      // Potential errors
      if (result.rowsAffected === 0) {
        return errorResponse("Could not update battle description setting");
      }
      // Information
      return {
        success: true,
        message: `Battle descriptions ${input.showBattleDescription ? "enabled" : "disabled"}`,
      };
    }),
  // Update tutorial step
  updateTutorialStep: protectedProcedure
    .meta({
      mcp: { description: "Update user's tutorial progress step" },
    })
    .input(z.object({ step: z.number(), fingerprint: z.string().optional() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (isOtherTutorialOrder(input.fingerprint))
        return errorResponse(TUTORIAL_RELOAD);
      // Update the database
      await updateUserDataForUpdateTutorialStep(ctx.drizzle, input, ctx);

      // AB Test success. Loaded events are only ever logged with an IP, so without one
      // there is no visit to attribute the success to.
      const ipHash =
        ctx.userIp && ctx.userIp !== "unknown" ? hashIp(ctx.userIp) : undefined;
      if (input.step === TUTORIAL_STEPS_COUNT && ipHash) {
        const experiments = getExperimentAssignments({
          wallpaperVariant: ctx.wallpaperVariant,
        });
        await Promise.all(
          experiments.map(async (experiment) => {
            const abLoadedEvent = await findAbEventForUpdateTutorialStep(
              ctx.drizzle,
              ipHash,
              experiment,
            );
            if (!abLoadedEvent) return;
            await insertAbEventForUpdateTutorialStep(
              ctx.drizzle,
              ctx,
              experiment,
              abLoadedEvent,
              ipHash,
            );
          }),
        );
      }

      // Return success response
      return {
        success: true,
        message: `Tutorial step updated to ${input.step}`,
        ...getUpdateTutorialStepUserUpdate({ inputStep: input.step }),
      };
    }),
  // Returning players skip the Academy Trials and receive the experience for the level the
  // Genin exam asks for; they assign it and level up themselves before the exam. They also
  // receive what the skipped jutsu and shop lessons hand out: Sonic Slash, learned and
  // equipped, and shuriken in a free tool slot.
  startExpressTrials: protectedProcedure
    .meta({ mcp: { description: "Skip the Academy Trials as a returning player" } })
    .input(
      z.object({
        step: z.number().int().min(0).max(TUTORIAL_STEPS_COUNT),
        fingerprint: z.string().optional(),
      }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (isOtherTutorialOrder(input.fingerprint))
        return errorResponse(TUTORIAL_RELOAD);
      const [
        { user, requiresProgressionRefresh, publishedAchievementIds },
        roadToGenin,
        sonicSlash,
        shuriken,
        [ownedShuriken],
        caps,
      ] = await Promise.all([
        fetchUpdatedUser({ client: ctx.drizzle, userId: ctx.userId }),
        fetchQuest(ctx.drizzle, TUTORIAL_GENIN_EXAM_QUEST_ID),
        fetchJutsu(ctx.drizzle, TUTORIAL_JUTSU_ID),
        fetchItem(ctx.drizzle, TUTORIAL_ITEM_ID),
        selectUserItemForExpressTrials(ctx.drizzle, ctx.userId, TUTORIAL_ITEM_ID),
        fetchJutsuEquipCaps(ctx.drizzle),
      ]);
      if (!user) return errorResponse("User not found");
      const starter = user.userQuests?.find(
        (entry) => entry.questId === TUTORIAL_STARTER_QUEST_ID && !entry.endAt,
      );
      if (!user.playedBefore)
        return errorResponse("Express Trials are for returning players");
      if (user.rank !== "STUDENT" || !starter)
        return errorResponse("Your Academy Trials are already behind you");
      // Enough experience for the level the Genin exam asks for.
      const missing = Math.max(
        0,
        calcLevelRequirements(GENIN_EXAM_LEVEL - 1) -
          user.experience -
          user.earnedExperience,
      );
      const changes = {
        questData: (user.questData ?? []).filter(
          (entry) => entry.id !== TUTORIAL_STARTER_QUEST_ID,
        ),
        sector: MAP_WAKE_ISLAND_SECTOR,
        tutorialStep: input.step,
        guidanceLevel: "HINTS" as const,
      };
      const result = await claimUserSnapshot({
        client: ctx.drizzle,
        userId: ctx.userId,
        updatedAt: user.updatedAt,
        where: [eq(userData.rank, "STUDENT")],
        set: {
          earnedExperience: sql`${userData.earnedExperience} + ${missing}`,
          ...changes,
        },
      });
      if (!result.success) return errorResponse("Your character changed. Try again.");
      // The claimed snapshot with its known changes and the starter quest completed is
      // the profile the Road to Genin is handed out to.
      const skipped: typeof user = {
        ...user,
        ...changes,
        updatedAt: result.claimedAt,
        earnedExperience: user.earnedExperience + missing,
        userQuests: user.userQuests.filter((entry) => entry !== starter),
        completedQuests: [
          ...user.completedQuests.filter(
            (entry) => entry.questId !== TUTORIAL_STARTER_QUEST_ID,
          ),
          {
            id: starter.id,
            questId: starter.questId,
            questType: starter.questType,
            completed: 1,
            previousCompletes: starter.previousCompletes,
          },
        ],
      };
      // The jutsu lesson's auto-equip: equipped on insert when the player may use it,
      // then the over-cap rollback below settles concurrent equips.
      const jutsuGrant = sonicSlash && {
        id: nanoid(),
        userId: ctx.userId,
        jutsuId: sonicSlash.id,
        equipped:
          hasRequiredSkill(sonicSlash, user) &&
          checkJutsuBloodlineItem(sonicSlash, user.items),
      };
      // The shop lesson's purchase, placed in a free tool slot as the shop places it. Only
      // a player who owns no shuriken gets them; the claim above admits one skip, and a
      // purchase racing it is the player's own and only adds shuriken.
      const shurikenSlot =
        shuriken &&
        user.level >= shuriken.requiredLevel &&
        hasRequiredSkill(shuriken, user) &&
        canEquipAdditional(
          shuriken,
          user.items.map((entry) => ({
            slot: entry.equipped,
            itemType: entry.item.itemType,
            bloodlineId: entry.item.bloodlineId,
          })),
        ) === null
          ? findFreeEquipSlot(shuriken.slot, user.items)
          : undefined;
      const shurikenGrant: UserItem | undefined =
        shuriken && !ownedShuriken
          ? {
              id: nanoid(),
              userId: ctx.userId,
              itemId: shuriken.id,
              createdAt: result.claimedAt,
              receivedAt: result.claimedAt,
              updatedAt: result.claimedAt,
              quantity: Math.min(EXPRESS_TRIALS_SHURIKEN, shuriken.stackSize),
              equipped: shurikenSlot ?? "NONE",
              level: 1,
              experience: 0,
              durability: DURABILITY_MAX_DEFAULT,
              storedAtHome: false,
              homeX: null,
              homeY: null,
              homeRotation: 0,
              homeRoom: "main",
              isInAuction: false,
              craftingFinishedAt: null,
              activeVariantId: null,
              fortification: null,
              dropChancePerc: 0,
              isFavorite: false,
            }
          : undefined;
      // The skipped trials end by handing out the Road to Genin; hand it out here instead.
      const [, assigned, learned] = await Promise.all([
        updateQuestHistoryForExpressTrials(
          ctx.drizzle,
          ctx.userId,
          TUTORIAL_STARTER_QUEST_ID,
        ),
        roadToGenin
          ? upsertQuestEntry(ctx.drizzle, skipped, roadToGenin, "system")
          : undefined,
        jutsuGrant
          ? insertUserJutsuForExpressTrials(ctx.drizzle, jutsuGrant)
          : undefined,
        shurikenGrant ? insertUserItems(ctx.drizzle, [shurikenGrant]) : undefined,
      ]);
      const keptEquipped =
        !!jutsuGrant?.equipped &&
        !!sonicSlash &&
        learned?.rowsAffected === 1 &&
        (
          await retryOnDeadlock(() =>
            updateUserJutsuForRollbackEquipIfOverCap(
              ctx.drizzle,
              jutsuGrant.id,
              ctx.userId,
              calcJutsuEquipLimit(user),
              getJutsuCapFlags(sonicSlash),
              caps,
            ),
          )
        ).rowsAffected === 0;
      // The equipped jutsu joins the active loadout; a first loadout is later made from
      // equipped rows.
      const loadoutId = keptEquipped ? user.jutsuLoadout : null;
      const loadoutBaseline = user.loadout?.jutsuIds ?? [];
      const loadoutSynced =
        !loadoutId ||
        (
          await updateJutsuLoadoutForAppendJutsuIdToLoadoutAtomically(
            ctx.drizzle,
            TUTORIAL_JUTSU_ID,
            loadoutId,
            ctx.userId,
            loadoutBaseline,
          )
        ).rowsAffected === 1;
      if (loadoutId && !loadoutSynced) {
        // The loadout changed since it was read: append without the baseline, and let the
        // client read the profile again instead of projecting it.
        await updateJutsuLoadoutForAppendJutsuIdToLoadoutAtomically(
          ctx.drizzle,
          TUTORIAL_JUTSU_ID,
          loadoutId,
          ctx.userId,
        );
      }
      // Equipped shuriken count toward the derived limits the progression patch carries.
      const granted =
        shurikenGrant && shuriken && shurikenGrant.equipped !== "NONE"
          ? {
              ...skipped,
              items: [
                ...skipped.items,
                {
                  ...shurikenGrant,
                  item: shuriken,
                  activeVariant: null,
                  imbuements: [],
                },
              ],
            }
          : undefined;
      return {
        success: true,
        message: `Academy Trials skipped. Sonic Slash and shuriken are in your kit. Reach level ${GENIN_EXAM_LEVEL} and the Genin exam awaits you on Wake Island.`,
        ...getExpressTrialsUserUpdate({
          step: input.step,
          sector: MAP_WAKE_ISLAND_SECTOR,
          progression:
            !requiresProgressionRefresh && assigned?.userCacheEligible && loadoutSynced
              ? getUserProgressionUpdate(granted ?? skipped, publishedAchievementIds)
              : undefined,
          // The profile read loads each equipped row with its item and imbuements, the
          // shape the profile cache holds.
          items: granted?.items as UserItemWithRelations[] | undefined,
          learnedJutsu: loadoutId
            ? { loadoutJutsuIds: loadoutBaseline, jutsuId: TUTORIAL_JUTSU_ID }
            : undefined,
          equippedJutsuIds: keptEquipped
            ? [
                ...new Set([
                  ...(user.jutsus ?? []).map((row) => row.jutsuId),
                  TUTORIAL_JUTSU_ID,
                ]),
              ]
            : undefined,
        }),
      };
    }),
  // Update user preferences
  updatePreferences: protectedProcedure
    .meta({ mcp: { description: "Update user game preferences" } })
    .input(updateUserPreferencesSchema)
    .output(
      baseServerResponse.extend({ userPatch: updateUserPreferencesSchema.optional() }),
    )
    .mutation(async ({ ctx, input }) => {
      const result = await updateUserDataForUpdatePreferences(ctx.drizzle, input, ctx);
      return {
        success: result.rowsAffected > 0,
        ...getUpdatePreferencesUserUpdate({
          resultRowsAffected: result.rowsAffected,
          input,
        }),
        message:
          result.rowsAffected > 0
            ? "Updated preferences"
            : "Failed to update preferences",
      };
    }),
  markIntroSeen: protectedProcedure
    .meta({ mcp: { description: "Mark a game system's introduction as seen" } })
    .input(z.object({ intro: z.enum(STORY_SYSTEM_IDS) }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // An unchanged row means the intro was already recorded, which is the goal.
      await updateUserDataForMarkIntroSeen(ctx.drizzle, ctx, input.intro);
      return { success: true, message: "Introduction seen" };
    }),
  // Get user blacklist
  getBlacklist: protectedProcedure
    .meta({ mcp: { description: "Get user's blocked players list" } })
    .query(async ({ ctx }) => {
      return await listUserBlackListForGetBlacklist(ctx.drizzle, ctx);
    }),
  toggleBlacklistEntry: protectedProcedure
    .meta({
      mcp: { description: "Add (active) or remove a player from blacklist" },
    })
    .input(z.object({ userId: z.string(), active: z.boolean() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [entry, target] = await Promise.all([
        findUserBlackListForToggleBlacklistEntry(ctx.drizzle, ctx, input),
        findUserById(ctx.drizzle, input.userId),
      ]);
      // Guard
      if (!target) return errorResponse("User not found");
      if (ctx.userId === input.userId) return errorResponse("Not yourself");
      // Derived
      const targetName = target.username;
      // The requested state is applied as given, so a repeated tap cannot undo it.
      // Concurrent adds can duplicate this account's list entry until it is removed;
      // deleting by both user IDs clears every duplicate.
      if (input.active) {
        if (entry) {
          return {
            success: true,
            message: `${targetName} is already on your blacklist`,
          };
        }
        await insertUserBlackListForToggleBlacklistEntry(ctx.drizzle, ctx, input);
        return { success: true, message: `Added ${targetName} to blacklist` };
      }
      if (!entry) {
        return { success: true, message: `${targetName} is not on your blacklist` };
      }
      await deleteUserBlackListForToggleBlacklistEntry(ctx.drizzle, ctx, input);
      return { success: true, message: `Removed ${targetName} from blacklist` };
    }),
  // Get AI names for content editors or arena selection
  getAllAiNames: publicProcedure
    .meta({
      mcp: {
        description: "Get AI character names, optionally restricted to arena opponents",
      },
    })
    .input(z.object({ arenaOnly: z.boolean().optional() }).nullish())
    .query(async ({ ctx, input }) => {
      return listUserDataForGetAllAiNames(ctx.drizzle, input);
    }),
  // Settle all eligible levels from one authoritative profile snapshot.
  levelUp: protectedProcedure
    .meta({
      mcp: {
        description: "Apply levels earned through assigned experience",
      },
    })
    .output(
      userDeltaResponseSchema.extend({
        // Keep the receipt even when quest changes require a fresh profile.
        levelGain: z
          .object({
            from: z.number(),
            to: z.number(),
            skillPoints: z.number(),
            pools: z.array(
              z.object({
                label: z.enum(["Health", "Chakra", "Stamina", "Energy"]),
                maximum: z.number(),
                gain: z.number(),
              }),
            ),
          })
          .optional(),
      }),
    )
    .mutation(async ({ ctx }) => {
      const [snapshot, recruiter] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        selectUserDataForLevelUp(ctx.drizzle, ctx).then((rows) => rows[0]),
      ]);
      const {
        user,
        settings,
        requiresProgressionRefresh,
        publishedAchievementIds,
        progressionQuestCandidates,
        questBootstrap,
      } = snapshot;
      // Guard
      if (!user) return errorResponse("User not found");
      if (user.status === "BATTLE") return errorResponse("Levels apply after combat.");
      const block = levelUpBlockMessage(user);
      if (block) return errorResponse(block);
      // Recheck the rank and village gates at every threshold. All rewards
      // belong to the same guarded write, including a multi-level XP allocation.
      const progressedUser = { ...user };
      const levels: number[] = [];
      do {
        levels.push(++progressedUser.level);
      } while (!levelUpBlockMessage(progressedUser));
      const newLevel = progressedUser.level;
      const pools = {
        maxHealth: calcHP(newLevel),
        maxStamina: calcSP(newLevel),
        maxChakra: calcCP(newLevel),
        maxEnergy: calcEnergy(newLevel),
      };
      progressedUser.userQuests = progressionQuestCandidates.filter(
        (entry) =>
          isAvailableUserQuests({ ...entry.quest, ...entry }, progressedUser, true)
            .check,
      );
      const { trackers, consequences, notifications } = getNewTrackers(progressedUser, [
        { task: "user_level", value: newLevel },
      ]);
      const skillPointsGain = hasRequiredRank(user.rank, SKILL_TREE_REQUIRED_RANK)
        ? Math.min(
            Math.max(0, MAX_SKILL_POINTS - user.skillPoints),
            levels.filter(
              (level) =>
                level >= SKILL_POINT_MIN_LEVEL && level <= SKILL_POINT_MAX_LEVEL,
            ).length,
          )
        : 0;

      const result = await claimUserSnapshot({
        client: ctx.drizzle,
        userId: ctx.userId,
        updatedAt: user.updatedAt,
        set: {
          level: newLevel,
          ...pools,
          questData: filterQuestTrackersForDbPersist(trackers, progressedUser),
          ...(skillPointsGain > 0
            ? {
                skillPoints: sql`${userData.skillPoints} + ${skillPointsGain}`,
              }
            : {}),
          ...(newLevel > SENSEI_MAX_STUDENT_LEVEL && user.senseiId
            ? { senseiId: null }
            : {}),
        },
        where: [
          eq(userData.level, user.level),
          eq(userData.rank, user.rank),
          eq(userData.experience, user.experience),
          eq(userData.status, user.status),
          ...(user.villageId
            ? [eq(userData.villageId, user.villageId)]
            : [isNull(userData.villageId)]),
          eq(userData.skillPoints, user.skillPoints),
        ],
      });
      if (!result.success) return errorResponse("Could not update level");
      // Round and record each reward independently, but credit the recruiter once.
      if (user.recruiterId && user.recruiterId !== ctx.userId) {
        const boost = getPvpBoost(recruiter ?? {}, settings).totalPercent;
        const rewards = levels.map((level) =>
          Math.floor(boostPvpGain(recruiterLevelReward(level), boost)),
        );
        await Promise.all([
          incrementUserBank(
            ctx.drizzle,
            rewards.reduce((sum, amount) => sum + amount, 0),
            user.recruiterId,
          ),
          insertRecruitmentRewardsForLevelUp(
            ctx.drizzle,
            { recruiterId: user.recruiterId },
            ctx,
            rewards,
          ),
        ]);
      }
      Object.assign(progressedUser, {
        ...pools,
        skillPoints: user.skillPoints + skillPointsGain,
        senseiId: newLevel > SENSEI_MAX_STUDENT_LEVEL ? null : user.senseiId,
        questData: trackers,
        updatedAt: result.claimedAt,
      });
      const needsBootstrap = BOOTSTRAP_QUEST_TYPES.some(
        (type) =>
          !user.userQuests.some((entry) => entry.quest.questType === type) &&
          canBootstrapQuestType(questBootstrap, type, newLevel),
      );
      const canProject =
        !requiresProgressionRefresh &&
        !needsBootstrap &&
        !notifications.length &&
        !consequences.some((entry) => entry.type !== "update_user") &&
        getQuestTargetSectorsToCheck(progressedUser, trackers).length === 0;
      return {
        ...(canProject
          ? getUserProgressionUpdate(progressedUser, publishedAchievementIds)
          : {}),
        success: true,
        message: `You reached level ${newLevel}!`,
        levelGain: getLevelGain(user, progressedUser),
      };
    }),
  // Get all information on logged in user
  getUser: protectedProcedure
    .meta({
      mcp: { description: "Get current user's full profile data" },
    })
    .query(async ({ ctx }) => {
      const now = new Date();
      /** Reconcile the same profile shape before and after an expiry refresh signal. */
      const fetchUser = () =>
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
          userIp: ctx.userIp,
          initializeElements: true,
          hideInformation: true,
          allowQuestPartySyncFallback: true,
          includeNotifications: true,
        });
      // Query
      const [
        initialUser,
        questInvitations,
        tournamentNoticeState,
        activeDungeonRuns,
        unansweredSurveys,
      ] = await Promise.all([
        fetchUser(),
        listQuestInvitations(ctx.drizzle, ctx),
        fetchEventNoticeState(ctx.drizzle, ctx.userId),
        findActiveDungeonRun(ctx.drizzle, ctx.userId),
        fetchHasUnansweredSurveys(ctx.drizzle, ctx.userId),
      ]);
      let updatedUser = initialUser;
      let activeDungeon = activeDungeonRuns[0]?.run;
      const dungeonExpired = Boolean(
        activeDungeon && (await expireDungeonRun(ctx.drizzle, activeDungeon)),
      );
      if (dungeonExpired || initialUser.failRewardsGranted) {
        // Expiry, competing floor starts, and fail-objective payouts mutate profile state after the initial read.
        const [refreshedUser, refreshedRuns] = await Promise.all([
          fetchUser(),
          dungeonExpired ? findActiveDungeonRun(ctx.drizzle, ctx.userId) : undefined,
        ]);
        updatedUser = {
          ...refreshedUser,
          toastMessages: [...initialUser.toastMessages, ...refreshedUser.toastMessages],
        };
        if (refreshedRuns) activeDungeon = refreshedRuns[0]?.run;
      }
      const { user, settings, toastMessages, hasUnvotedPolls, alertCounts } =
        updatedUser;
      const readyFarmPlots = alertCounts?.readyFarmPlots ?? 0;
      const waterableFarmPlots = alertCounts?.waterableFarmPlots ?? 0;
      // Ship achievement progress on its own; the definitions come from the catalogue query
      let achievementProgress: AchievementProgress[] = [];
      if (user) {
        const split = splitAchievementProgress(
          user.userQuests,
          new Set(updatedUser.publishedAchievementIds),
        );
        user.userQuests = split.userQuests;
        achievementProgress = split.achievementProgress;
      }
      // The dungeon queue claim and announcement feed depend only on the settled profile
      // and run, so they share one wave; the announcement claim follows it.
      const [dungeonClaim, unreadAnnouncements] = await Promise.all([
        user?.status === "AWAKE" &&
        activeDungeon &&
        ["LOBBY", "BETWEEN", "PAUSED"].includes(activeDungeon.status)
          ? claimDungeonQueue(ctx.drizzle, ctx.userId, activeDungeon.id)
          : null,
        user ? listUserAnnouncements(ctx.drizzle, user) : [],
      ]);
      if (user && dungeonClaim?.rowsAffected === 1) user.status = "QUEUED";
      // Figure out notifications
      const notifications: NavBarDropdownLink[] = [];
      const pendingServices =
        user?.serviceRequests.filter((request) => request.status === "PENDING")
          .length ?? 0;
      if (pendingServices)
        notifications.push({
          name: "Service Requests",
          href: "/occupation?tab=services",
          color: "green",
          notificationCount: pendingServices,
        });
      const delayedServices = [
        ...(user?.serviceRequests ?? []),
        ...(user?.outgoingServiceRequests ?? []),
      ].filter(
        (request) =>
          request.status === "ACTIVE" &&
          request.finishesAt &&
          request.finishesAt <= now,
      ).length;
      if (delayedServices)
        notifications.push({
          name: "Service delivery delayed",
          href: "/occupation?tab=services",
          color: "red",
          notificationCount: delayedServices,
        });
      if (activeDungeon && !["ENDED"].includes(activeDungeon.status)) {
        notifications.push(activeDungeonNotification);
      }
      // Ignore stale invitations for disabled or terminal teams, as the discovery page does.
      const invitations = questInvitations.filter(
        (party) =>
          party.quest?.teamEnabled &&
          !party.tracker.failed &&
          !isQuestComplete(party.quest, party.tracker),
      );
      const { hasActiveTeamQuest, completedTeamQuests } = summarizeTeamQuests(user);
      // Keep team navigation available while a team-enabled quest is active and unfinished.
      if (hasActiveTeamQuest)
        notifications.push({
          href: "/questteams",
          name: invitations.length
            ? `Quest Teams: ${invitations.length} invitation${invitations.length === 1 ? "" : "s"}`
            : "Quest Teams",
          color: invitations.length ? "green" : "default",
          notificationCount: invitations.length,
          alwaysShow: true,
        });

      for (const notice of tournamentNoticeState.notices)
        notifications.push({
          href: `/tournaments/${notice.tournamentId}`,
          name: `${notice.message}: ${notice.name}`,
          color: "green",
          notificationCount: 1,
          alwaysShow: true,
        });

      // Keep collection discoverable after disbanding, even before a reward choice exists.
      if (completedTeamQuests > 0)
        notifications.push({
          href: "/profile?tab=dashboard#progress-heading",
          name: "Quest rewards waiting: open your Logbook",
          color: "green",
          alwaysShow: true,
          notificationCount: completedTeamQuests,
        });

      // Add any notifications from fetching user to toasts
      toastMessages.forEach((msg) => {
        notifications.push({ name: msg, color: "toast", href: "/profile" });
      });

      notifications.push(...getFarmNotifications(readyFarmPlots, waterableFarmPlots));

      notifications.push(...getUserFactionNotifications(user, now));
      notifications.push(...getNoJutsuEquippedNotifications(user));

      if (user && !user.isBanned && unansweredSurveys.length > 0) {
        notifications.push({
          href: "/manual/opinions#surveys",
          name: "Unanswered Surveys",
          color: "blue",
        });
      }

      // Add notification for unvoted polls
      if (
        user &&
        hasUnvotedPolls &&
        hasUnvotedPolls.length > 0 &&
        canInteractWithPolls(user.rank)
      ) {
        notifications.push({
          href: "/manual/polls",
          name: "Unvoted Polls",
          color: "blue",
        });
      }
      // Add a voting link
      if (!ACTIVE_VOTING_SITES.every((site) => user?.votes?.[site] === true)) {
        notifications.push({
          href: "/profile/recruit",
          name: `Vote for Us`,
          color: "hidden",
          notificationCount: 1,
        });
      }
      // Settings
      notifications.push(...getGlobalGameSettingNotifications(settings));
      // User specific
      if (user) {
        // War-time regen boost
        const warRegenName = `war-${user.village?.id}-regen`;
        const warRegenBoost = getGameSettingBoost(warRegenName, settings);
        if (warRegenBoost) {
          notifications.push({
            href: "/profile",
            name: `War: +${warRegenBoost.value}% regen | ${warRegenBoost.daysLeft} days`,
            color: "green",
            group: "Active boosts",
          });
        }

        // War-time training boost
        const warTrainingName = `war-${user.village?.id}-train`;
        const warTrainingBoost = getGameSettingBoost(warTrainingName, settings);
        if (warTrainingBoost) {
          notifications.push({
            href: "/profile",
            name: `War: +${warTrainingBoost.value}% gains | ${warTrainingBoost.daysLeft} days`,
            color: "green",
            group: "Active boosts",
          });
        }

        if (getTerritoryWarBoost(user) > 0)
          notifications.push({
            href: "/territory-war",
            name: `Territory War: +${TERRITORY_WAR_BOOST_PERCENT}% training/profession XP; faster crafting and cooking until ${getTerritoryWarBoostUntil(user)?.toISOString()}`,
            color: "green",
            group: "Active boosts",
          });

        // Shrine boosts
        const shrineBoosts = user.village?.shrineSettings?.activeBoosts;
        if (shrineBoosts) {
          const sectors = countBoostingShrines(user.village?.sectors);
          SHRINE_BOOST_TYPES.forEach((boostType) => {
            const boost = getShrineBoost(sectors, boostType, user.village) * 100;
            if (boost > 0) {
              notifications.push({
                href: "/shrine",
                name: `Shrine: +${boost}% ${boostType} gains`,
                color: "green",
                group: "Active boosts",
              });
            }
          });
        }

        // Moderation, application and content review counts for staff; the profile read
        // counts only the queues the role shows.
        {
          const userReports = alertCounts?.userReports ?? 0;
          if (userReports > 0) {
            notifications.push({
              href: "/reports",
              name: `${userReports} waiting!`,
              color: "hidden",
              notificationCount: userReports,
            });
          }
          const userTickets = alertCounts?.supportTickets ?? 0;
          if (userTickets > 0) {
            notifications.push({
              href: "/support",
              name: `${userTickets} waiting!`,
              color: "hidden",
              notificationCount: userTickets,
            });
          }

          const adminAppCount = alertCounts?.staffApplications ?? 0;
          if (adminAppCount > 0) {
            notifications.push({
              href: "/manual/staff/applications",
              name: `Applications (${adminAppCount})`,
              color: "blue",
              notificationCount: adminAppCount,
            });
          }
          const reviewCount = alertCounts?.contentProposals ?? 0;
          if (reviewCount > 0) {
            notifications.push({
              href: "/manual/review",
              name: `Content review (${reviewCount})`,
              color: "green",
              notificationCount: reviewCount,
            });
          }
        }
        // Check if user is banned
        if (user.isBanned) {
          notifications.push({
            href: "/reports",
            name: "Banned!",
            color: "red",
          });
        }
        // Check if user is trade banned
        if (user.isTradeBanned) {
          notifications.push({
            href: "/reports",
            name: "Trade Banned!",
            color: "red",
          });
        }
        // Unused experience points - only show if some stat or mastery can still take them
        if (user.earnedExperience > 0 && canAssignExperience(user)) {
          notifications.push({
            id: "tutorial-unassigned-stats",
            href: "/profile/experience",
            name: "Assign XP",
            color: "blue",
          });
        }
        // Check if reduced gains
        const reducedDays = getReducedGainsDays(user);
        if (reducedDays > 0) {
          notifications.push({
            href: "/village",
            name: `Slowed ${Math.ceil(reducedDays)} days`,
            color: "red",
          });
        }
        // Add deletion timer to notifications
        if (user.deletionAt) {
          notifications.push({
            href: "/profile?tab=edit&settings=deletion&setting=character",
            name: "Deletion requested",
            color: "red",
          });
        }
        // Is in combat
        if (user.status === "BATTLE") {
          notifications.push({
            href: "/combat",
            name: "In combat",
            color: "red",
          });
        }
        // Is in hospital
        if (user.status === "HOSPITALIZED") {
          notifications.push({
            href: "/hospital",
            name: "In hospital",
            color: "red",
          });
        }
        // Stuff in inbox
        if (user.inboxNews > 0) {
          notifications.push({
            href: "/inbox",
            name: `${user.inboxNews} messages`,
            color: "hidden",
            notificationCount: user.inboxNews,
          });
        }
        // Stuff in news
        if (user.unreadNews > 0) {
          notifications.push({
            href: "/news",
            name: `${user.unreadNews} news`,
            color: "hidden",
            notificationCount: user.unreadNews,
          });
        }
        const receipt = await deliverUserAnnouncements(
          ctx.drizzle,
          user,
          unreadAnnouncements,
        );
        notifications.push(...(receipt?.announcements ?? []));
      }
      return {
        userData: user
          ? {
              ...user,
              // Structure art and map placement reach the client through the sector query.
              village: user.village && {
                ...user.village,
                structures: user.village.structures.map(toProfileVillageStructure),
              },
              pvpBoost: getPvpBoost(user, settings),
              activeDungeonRunId:
                activeDungeon && activeDungeon.status !== "ENDED"
                  ? activeDungeon.id
                  : null,
            }
          : user,
        achievementProgress: achievementProgress,
        notifications: notifications,
        isEventParticipant: tournamentNoticeState.isEventParticipant,
        // Expiry refreshes cover bonuses evaluated before the response finishes.
        snapshotAt: now,
        serverTime: Date.now(),
        userAgent: ctx.userAgent,
      };
    }),
  // Get an AI
  getAi: protectedProcedure
    .meta({ mcp: { description: "Get AI character details by ID" } })
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      const user = await findUserDataForGetAi(ctx.drizzle, input);
      // Filter off entries that do not exist
      if (user) {
        user.jutsus = user.jutsus.filter((j) => j.jutsu);
        user.items = user.items.filter((i) => i.item);
      }
      // Return user
      return user ?? null;
    }),
  // Create new AI
  create: protectedProcedure
    .meta({
      mcp: {
        description: "Create a new AI character (content editors)",
      },
    })
    .output(baseServerResponse)
    .mutation(async ({ ctx }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (canChangeContent(user.role)) {
        const id = nanoid();
        await insertUserDataForCreate(ctx.drizzle, id);
        return { success: true, message: id };
      } else {
        return { success: false, message: `Not allowed to create AI` };
      }
    }),
  // Clone an existing AI
  cloneAi: protectedProcedure
    .meta({
      mcp: {
        description: "Clone an existing AI character (content editors)",
      },
    })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, source, jutsuData, nindoData, animationBindings] = await Promise.all(
        [
          fetchUser(ctx.drizzle, ctx.userId),
          findAiForClone(ctx.drizzle, input.id),
          listUserJutsuByUserId(ctx.drizzle, input.id),
          findUserNindoByUserId(ctx.drizzle, input.id),
          listAiSpriteAnimationBindings(ctx.drizzle, input.id),
        ],
      );
      // Guard
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!source) return errorResponse("AI not found");
      if (!source.isAi) return errorResponse("Not an AI");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");

      const { items: itemData, cosmeticSlots, ...aiData } = source;
      // Pick a free name: "<name> - copy", then "<name> - copy 2", ...
      const candidates = cloneAiUsernameCandidates(aiData.username);
      const taken = await listTakenUsernamesForCloneAi(ctx.drizzle, candidates);
      const username = pickCloneAiUsername(candidates, taken);
      if (!username) {
        return errorResponse(
          "Too many copies of this AI already exist; rename or delete some first",
        );
      }

      // Capture fitted gear as cosmetics. Equipping the clone's items would enable combat effects.
      const portrait = resolveNpcBase(source);
      const fitted = resolveNpcInventory(itemData, portrait?.outfit?.equipmentSlots);
      const cloneId = nanoid();
      const wardrobe = new Map<WardrobeSlot["slot"], WardrobeSlot>();
      for (const owned of itemData) {
        const slot = owned.equipped;
        if (!fitted[owned.id] || wardrobe.has(slot)) continue;
        wardrobe.set(slot, {
          userId: cloneId,
          slot,
          itemId: owned.itemId,
          variantId: owned.activeVariant ? owned.activeVariantId : null,
        });
      }
      for (const saved of cosmeticSlots) {
        const { slot, itemId, variantId } = saved;
        if (wardrobe.has(slot) && portrait && !resolveNpcCosmetic(portrait.base, saved))
          continue;
        wardrobe.set(slot, { userId: cloneId, slot, itemId, variantId });
      }
      const identity = sharedNpcPortrait(aiData);
      if (identity) {
        aiData.spriteWardrobe = {
          ...(aiData.spriteWardrobe ?? defaultSpriteWardrobe),
          npcBase: identity.key,
        };
      }
      aiData.userId = cloneId;
      aiData.username = username;
      aiData.createdAt = new Date();
      aiData.updatedAt = new Date();
      // Insert the AI first, so a failed insert leaves no orphaned jutsu, items or nindo
      try {
        await insertUserDataForCloneAi(ctx.drizzle, aiData);
      } catch (error) {
        if (isMysqlDuplicateKeyError(error)) {
          return errorResponse(
            `The name "${username}" was just taken; please try cloning again`,
          );
        }
        throw error;
      }
      await Promise.all([
        ...(wardrobe.size ? [copyAiWardrobe(ctx.drizzle, [...wardrobe.values()])] : []),
        // Clone the bindings, retaining the same immutable sheets in the shared library.
        ...(animationBindings.length
          ? [
              copyAiSpriteAnimationBindings(
                ctx.drizzle,
                animationBindings.map((binding) => ({
                  ...binding,
                  userId: aiData.userId,
                })),
              ),
            ]
          : []),
        ...(jutsuData.length > 0
          ? [insertUserJutsuForCloneAi(ctx.drizzle, jutsuData, aiData)]
          : []),
        ...(itemData.length > 0
          ? [insertUserItemForCloneAi(ctx.drizzle, itemData, aiData)]
          : []),
        ...(nindoData
          ? [insertUserNindoForCloneAi(ctx.drizzle, nindoData, aiData)]
          : []),
      ]);

      return { success: true, message: aiData.userId };
    }),
  // Delete a AI
  delete: protectedProcedure
    .meta({
      mcp: { description: "Delete an AI character (content editors)" },
    })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, ai, habitats] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserById(ctx.drizzle, input.id),
        listHuntingHabitats(ctx.drizzle),
      ]);
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!canChangeContent(user.role))
        return errorResponse("Not allowed to delete AI");
      if (!ai) return errorResponse("AI not found");
      const reservedError = reservedContentDeletionError("ai", ai.userId);
      if (reservedError) return errorResponse(reservedError);
      if (habitats.some((h) => h.content.contracts.some((c) => c.aiId === input.id)))
        return errorResponse(
          "This AI is used by a hunting contract. Remove the target first.",
        );
      if (ai.isAi) {
        const rejected = await deleteUser(ctx.drizzle, ai.userId);
        if (rejected) return rejected;
        await invalidateOverworldSectorPlacements();
        await outdateProposalsFor(
          ctx.drizzle,
          "AI",
          [ai.userId],
          deletedReason("AI", ai.username, user.username),
        );
        return { success: true, message: `AI deleted` };
      } else {
        return { success: false, message: `Not allowed to delete AI` };
      }
    }),
  // Update user
  updateUser: protectedProcedure
    .meta({
      mcp: { description: "Update user profile data (content editors)" },
    })
    .input(
      z.object({
        id: z.string(),
        data: updateUserSchema,
        expectedItems: z
          .array(z.object({ id: z.string(), itemId: z.string(), quantity: z.int() }))
          .optional(),
      }),
    )
    .output(baseServerResponse.extend({ skippedItemRemovals: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      // Queries
      const [user, target, village, sageExists] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserDataForUpdateUser(ctx.drizzle, input, input.data.items !== undefined),
        fetchVillage(ctx.drizzle, input.data?.villageId || VILLAGE_SYNDICATE_ID),
        input.data.sageModeId
          ? findSageModeForUpdateUser(ctx.drizzle, {
              data: { sageModeId: input.data.sageModeId },
            })
          : Promise.resolve(null),
      ]);
      // Basic existence guards
      if (!village) return errorResponse("Village not found");
      if (!target) return errorResponse("User not found");
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      // Roles that can only edit themselves
      if (isRestrictedToSelf(user.role, user.userId, target.userId)) {
        return errorResponse("You can only edit your own profile");
      }

      // Guard attribute-by-attribute permissions
      const usernameChanged = input.data.username !== target.username;
      if (usernameChanged && !canEditUsername(user.role)) {
        return errorResponse("Not allowed to change username");
      }

      const bloodlineChanged = input.data.bloodlineId !== target.bloodlineId;
      if (bloodlineChanged && !canEditBloodline(user.role)) {
        return errorResponse("Not allowed to change bloodline");
      }
      const bloodlineReskinChanged =
        "bloodlineReskinId" in input.data &&
        input.data.bloodlineReskinId !== target.bloodlineReskinId;
      if (bloodlineReskinChanged && !canEditBloodline(user.role)) {
        return errorResponse("Not allowed to change bloodline reskin");
      }

      const sageModeChanged = input.data.sageModeId !== target.sageModeId;
      if (sageModeChanged && !canEditBloodline(user.role)) {
        return errorResponse("Not allowed to change sage mode");
      }
      if (sageModeChanged && input.data.sageModeId && !sageExists) {
        return errorResponse("Sage Mode not found");
      }

      const villageChanged = village.id !== target.villageId;
      if (villageChanged && !canEditVillage(user.role)) {
        return errorResponse("Not allowed to change village");
      }

      const rankChanged = input.data.rank !== target.rank;
      if (rankChanged && !canEditRank(user.role)) {
        return errorResponse("Not allowed to change rank");
      }

      const elderChanged =
        input.data.isElder !== undefined && input.data.isElder !== target.isElder;
      if (elderChanged && !canEditRank(user.role))
        return errorResponse("Not allowed to change Elder position");
      if (elderChanged && input.data.isElder && target.anbuId)
        return errorResponse("Leave ANBU before becoming Elder");
      if (elderChanged && input.data.isElder && village.kageId === target.userId)
        return errorResponse("The Kage cannot also serve as Elder");
      if (villageChanged && (input.data.isElder ?? target.isElder))
        return errorResponse("Remove the Elder position before changing village");

      const staffAccountChanged =
        input.data.staffAccount !== undefined &&
        input.data.staffAccount !== target.staffAccount;
      if (staffAccountChanged && !canEditStaffAccountFlag(user.role)) {
        return errorResponse("Not allowed to toggle staff account flag");
      }

      const rankedLpChanged =
        input.data.rankedLp !== undefined && input.data.rankedLp !== target.rankedLp;
      if (rankedLpChanged && !canEditRankedLp(user.role)) {
        return errorResponse("Not allowed to change ranked LP");
      }

      const jutsus = compareContentIds(
        target.jutsus.map((row) => row.jutsuId),
        input.data.jutsus,
      );
      if (jutsus.changed && !canEditJutsus(user.role)) {
        return errorResponse("Not allowed to modify jutsus");
      }

      const items = compareContentIds(
        target.items.map((row) => row.itemId),
        input.data.items,
      );
      if (items.changed && !canEditItems(user.role)) {
        return errorResponse("Not allowed to modify items");
      }
      if (items.changed && !input.expectedItems) {
        return errorResponse(
          "Reload the page and review the items before editing inventory.",
        );
      }
      // A replacement or top-up can leave the catalog IDs unchanged.
      if (input.data.items && input.expectedItems) {
        const reviewed = new Map(input.expectedItems.map((row) => [row.id, row]));
        if (
          input.expectedItems.length !== target.items.length ||
          target.items.some(({ id, itemId, quantity }) => {
            const row = reviewed.get(id);
            return row?.itemId !== itemId || row.quantity !== quantity;
          })
        ) {
          return errorResponse(
            "The inventory changed. Review the current items and try again.",
          );
        }
      }

      // Role-change permissions (availableRoles) still apply below
      const roleChanged = input.data.role !== target.role;
      const availableRoles = canChangeUserRolesTo(user.role);
      if (roleChanged && !availableRoles.includes(target.role)) {
        return errorResponse(`Not allowed to change: ${target.role}`);
      }
      if (roleChanged && !availableRoles.includes(input.data.role)) {
        return errorResponse(`Only available roles: ${availableRoles.join(", ")}`);
      }
      // Promoting a player to staff goes through the staff application; demotions do not
      if (
        roleChanged &&
        isStaffRole(input.data.role) &&
        !isStaffRole(target.role) &&
        !canPromoteUsersToStaff(user.role)
      ) {
        return errorResponse(
          "Promotion of users to staff must go through the staff application process. See manual.",
        );
      }
      if (village.id !== target.villageId) {
        const clanName = target.isOutlaw ? "Faction" : "Clan";
        if (target.anbuId) return errorResponse("Leave ANBU first");
        if (target.clanId) return errorResponse(`Leave ${clanName} first`);
        if (target.status !== "AWAKE") return errorResponse("AWAKE to change village");
      }
      // Compute jutsu & item changes without writing so the AI check below can
      // reject the reason before any jutsu/item changes are applied.
      const contentChanges = await computeUserContentChanges({
        client: ctx.drizzle,
        jutsus,
        items,
      });
      // Calculate diff
      delete input.data.jutsus;
      delete input.data.items;
      const fieldChanges = calculateContentDiff(
        Object.fromEntries(
          Object.entries(target).filter(([k]) => Object.keys(input.data).includes(k)),
        ),
        input.data,
      );
      const profileDiff = fieldChanges.concat(contentChanges.jutsuChanges);
      const diff = profileDiff.concat(contentChanges.itemChanges);
      // AI moderation of reason
      const aiCheck = await validateUserUpdateReason(
        diff.join(". "),
        input.data.reason,
      );
      if (!aiCheck.allowUpdate) {
        await insertActionLogForUpdateUser(ctx.drizzle, ctx, target, input);
        return errorResponse(aiCheck.comment);
      }

      const profileUpdate = updateUserDataForUpdateUser(
        ctx.drizzle,
        target,
        usernameChanged,
        input,
        bloodlineChanged,
        villageChanged,
        rankChanged,
        bloodlineReskinChanged,
        sageModeChanged,
        staffAccountChanged,
        rankedLpChanged,
        roleChanged,
        village,
      );
      const guardEligibility =
        (elderChanged && input.data.isElder === true) || villageChanged;
      if (guardEligibility) {
        // A lost office guard must reject before inventory changes and the success log.
        const updated = await profileUpdate;
        if (updated.rowsAffected === 0)
          return errorResponse(
            "The character's village or office eligibility changed. Reload and try again",
          );
      }
      const removalCount = contentChanges.deletedItemIds.length;
      const logChanges = (changes: string[]) =>
        insertActionLogForUpdateUser2(ctx.drizzle, ctx, changes, target, input);
      const [content, profile, audit] = await Promise.allSettled([
        applyUserContentChanges({
          ...contentChanges,
          // AI loadouts still require the reviewed stack guards and staff action log.
          trackedIds: target.isAi ? [] : contentChanges.trackedIds,
          client: ctx.drizzle,
          userId: target.userId,
          editor: {
            userId: ctx.userId,
            items: target.items,
            reason: input.data.reason,
          },
        }),
        guardEligibility ? undefined : profileUpdate,
        items.changed ? undefined : logChanges(diff),
      ]);
      if (content.status === "rejected") throw content.reason;
      if (audit.status === "rejected") throw audit.reason;
      const { removedCount, grantedItemIds } = content.value;
      const failure =
        content.value.failure ?? (profile.status === "rejected" ? profile : undefined);
      if (failure) {
        // Independent writes may have committed. Only log confirmed outcomes.
        if (items.changed) {
          const confirmed = [
            removalCount
              ? `Update failed. Confirmed removal of ${removedCount} of ${removalCount} reviewed stacks.`
              : "Update failed.",
          ];
          if (
            guardEligibility ||
            (profile.status === "fulfilled" && profile.value?.rowsAffected)
          )
            confirmed.push(...fieldChanges);
          if (grantedItemIds.length)
            confirmed.push(`Granted items: ${grantedItemIds.join(", ")}`);
          await logChanges(confirmed).catch((error) => {
            Sentry.captureException(error, { tags: { source: "updateUser" } });
          });
        }
        throw failure.reason;
      }
      const skippedItemRemovals = removalCount - removedCount;
      const notice =
        removalCount === 1
          ? "Skipped the item removal because the inventory changed"
          : `Skipped ${skippedItemRemovals} of ${removalCount} item removals because the inventory changed`;
      if (items.changed) {
        // A bulk delete reports only a count, so a partial result cannot identify removed stacks.
        if (skippedItemRemovals) {
          profileDiff.push(notice);
          if (grantedItemIds.length)
            profileDiff.push(`Granted items: ${grantedItemIds.join(", ")}`);
        }
        await logChanges(skippedItemRemovals ? profileDiff : diff);
      }
      if (target.isAi) await invalidateOverworldSectorPlacements();
      if (rankChanged && target.recruiterId) {
        await awardRecruitRankMilestonesSafely({
          client: ctx.drizzle,
          recruitUserId: target.userId,
          recruiterId: target.recruiterId,
          rank: input.data.rank,
        });
      }
      if (usernameChanged || villageChanged || elderChanged)
        scheduleDiscordSync(ctx.drizzle, target.userId);
      if (skippedItemRemovals) {
        return {
          success: true,
          skippedItemRemovals,
          message: `${notice}. Other changes were saved. Review the current inventory.`,
        };
      }
      return { success: true, message: `Data updated: ${diff.join(". ")}` };
    }),
  // Update a AI
  updateAi: protectedProcedure
    .meta({
      mcp: { description: "Update AI character data (content editors)" },
    })
    .input(z.object({ id: z.string(), data: insertAiSchema }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Set empty strings to null
      setEmptyStringsToNulls(input.data, userData);
      input.data.npcTitle = input.data.npcTitle ?? "";

      // Queries
      const newUsername = input.data.username;
      const [user, ai, villages, usernameTaken, replacementJutsu] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserDataForUpdateUser(ctx.drizzle, input),
        fetchVillages(ctx.drizzle),
        newUsername
          ? findUserDataForUpdateAi(ctx.drizzle, newUsername, input)
          : undefined,
        input.data.basicAttackJutsuId
          ? fetchJutsu(ctx.drizzle, input.data.basicAttackJutsuId)
          : undefined,
      ]);

      // Guards
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!ai) return errorResponse("AI not found");
      if (!ai.isAi) return errorResponse("Not an AI");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      if (usernameTaken) return errorResponse("Username already taken");
      const replacementJutsuId =
        input.data.basicAttackJutsuId === undefined
          ? ai.basicAttackJutsuId
          : input.data.basicAttackJutsuId;
      if (replacementJutsuId && !input.data.jutsus?.includes(replacementJutsuId))
        return errorResponse(
          "Equip the replacement Jutsu, or clear Basic Attack Replacement before removing it.",
        );
      if (input.data.basicAttackJutsuId && !replacementJutsu)
        return errorResponse("Basic Attack Replacement Jutsu no longer exists");
      if (
        input.data.npcTitle &&
        input.data.npcTitle !== ai.npcTitle &&
        isReservedCustomTitle(
          input.data.npcTitle,
          villages.map((v) => v.name),
        )
      ) {
        return errorResponse(RESERVED_CUSTOM_TITLE_MESSAGE);
      }

      if (
        input.data.avatar &&
        input.data.avatar !== ai.avatar &&
        (!input.data.avatarLight || input.data.avatarLight === ai.avatarLight)
      ) {
        // Full editor forms retain the saved thumbnail until a replacement is explicitly supplied.
        input.data.avatarLight = await createThumbnail(input.data.avatar, "contain");
      }

      // Update jutsus & items
      // Extract new item ids from ids-with-number array
      const itemIdWithChance = (input.data.items ?? []).flatMap((o) =>
        o.ids.map((id) => ({ id, chance: o.number })),
      );
      const newItemIds = itemIdWithChance.map((x) => x.id);

      const { jutsuChanges, itemChanges } = await updateUserContent({
        client: ctx.drizzle,
        userId: ai.userId,
        oldJutsuIds: ai.jutsus.map((j) => j.jutsuId),
        newJutsuIds: input.data.jutsus ?? [],
        oldItemIds: ai.items.map((j) => j.itemId),
        newItemIds,
      });
      delete input.data.jutsus;
      delete input.data.items;

      // Update input data based on level
      const newAi = { ...ai, ...input.data } as UserData;

      // Level-based stats / pools
      scaleEditedAi(ai, newAi);

      // Calculate diff
      const oldContent = Object.fromEntries(
        Object.entries(ai).filter(([k]) => Object.keys(input.data).includes(k)),
      );
      const newContent = Object.fromEntries(
        Object.entries(newAi).filter(([k]) => Object.keys(input.data).includes(k)),
      );
      const diff = calculateContentDiff(oldContent, newContent)
        .concat(jutsuChanges)
        .concat(itemChanges);

      // Update database
      await Promise.all([
        updateUserDataForUpdateAi(ctx.drizzle, newAi, input),
        insertActionLogForUpdateAi(ctx.drizzle, ctx, diff, ai),
        ...itemIdWithChance.map(({ id, chance }) =>
          updateUserItemForUpdateAi(ctx.drizzle, chance, ai, id),
        ),
      ]);
      await invalidateOverworldSectorPlacements();
      await outdateProposalsFor(
        ctx.drizzle,
        "AI",
        [ai.userId],
        editedReason("AI", ai.username, user.username),
      );

      // Update discord channel
      await callDiscordContent(user.username, ai.username, diff, ai.avatar);
      return { success: true, message: `Data updated: ${diff.join(". ")}` };
    }),
  /** Base clothes and accessories are cosmetic and remain fixed throughout a battle. */
  updateSpriteWardrobe: protectedProcedure
    .input(
      z
        .strictObject({
          clothing: starterClothingValidator.optional(),
          accessories: spriteAccessoriesValidator.optional(),
        })
        .refine(
          (input) => input.clothing || input.accessories,
          "Choose clothing or accessories",
        ),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned) return errorResponse("You are banned");
      if (user.status === "BATTLE")
        return errorResponse("Change clothing outside combat");
      const wardrobe = { ...(user.spriteWardrobe ?? defaultSpriteWardrobe), ...input };
      const result = await updateSpriteWardrobe(
        ctx.drizzle,
        ctx.userId,
        user.spriteWardrobe,
        wardrobe,
      );
      if (!result.rowsAffected)
        return errorResponse("Your appearance changed. Refresh and try again.");
      return {
        success: true,
        message: "Appearance updated",
        ...getUpdateSpriteWardrobeUserUpdate(wardrobe),
      };
    }),
  // Get user attributes
  getUserAttributes: protectedProcedure
    .meta({ mcp: { description: "Get user's character attributes" } })
    .query(async ({ ctx }) => {
      return fetchAttributes(ctx.drizzle, ctx.userId);
    }),
  // Check if username exists in database already
  getUsername: publicProcedure
    .meta({ mcp: { description: "Check if a username is taken" } })
    .input(
      z.object({
        username: z.string().trim(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const username = await findUserDataForGetUsername(ctx.drizzle, input);
      return username || null;
    }),
  // Update username
  updateUsername: protectedProcedure
    .meta({
      mcp: { description: "Change user's username for reputation cost" },
    })
    .input(z.object({ username: usernameSchema }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, target, moderationResult] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserDataForUpdateUsername(ctx.drizzle, input),
        checkForBadWords(input.username),
      ]);
      // Guard
      if (user.username === input.username) {
        return errorResponse("Username is the same");
      }
      if (!moderationResult.success) return moderationResult;
      if (user.reputationPoints < COST_CHANGE_USERNAME) {
        return errorResponse("Not enough reputation points");
      }
      if (user.isBanned) return errorResponse("You are banned");
      if (target) return errorResponse("Username already taken");
      // Mutate
      const result = await updateUserDataForUpdateUsername(
        ctx.drizzle,
        input,
        ctx,
        user,
      );
      if (result.rowsAffected === 0) {
        return errorResponse("Your profile or reputation changed. Please try again");
      } else {
        await insertActionLogForUpdateUsername(ctx.drizzle, ctx, user, input);
        scheduleDiscordSync(ctx.drizzle, ctx.userId);
        return {
          success: true,
          message: "Username updated",
          ...getUpdateUsernameUserUpdate({
            inputUsername: input.username,
            userReputationPoints: user.reputationPoints,
          }),
        };
      }
    }),
  updateTavernColor: protectedProcedure
    .meta({
      mcp: {
        description: "Change a controlled tavern username or title color",
      },
    })
    .input(tavernColorChangeSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      const storedColor =
        input.target === "username" ? user.tavernUsernameColor : user.tavernTitleColor;
      const cost = COST_TAVERN_COLOR_CHANGE;

      if (user.isBanned) return errorResponse("You are banned");
      if (storedColor !== input.currentColor) {
        return errorResponse(
          "Could not update tavern color; your selection or reputation changed. Please try again",
        );
      }
      if (input.currentColor === input.color) {
        return errorResponse(`Tavern ${input.target} color is unchanged`);
      }
      if (cost > user.reputationPoints) {
        return errorResponse("Not enough reputation points");
      }

      const colorUpdate = getTavernColorPatch(input);
      const result = await updateUserDataForUpdateTavernColor(
        ctx.drizzle,
        colorUpdate,
        cost,
        ctx,
        input,
      );

      if (result.rowsAffected === 0) {
        return errorResponse(
          "Could not update tavern color; your selection or reputation changed. Please try again",
        );
      }

      await insertActionLogForUpdateTavernColor(ctx.drizzle, ctx, input, cost, user);
      return {
        success: true,
        ...getUpdateTavernColorUserUpdate({ colorUpdate, cost }),

        message: `Tavern ${input.target} color updated for ${cost} reputation points`,
      };
    }),
  // Use earned experience points for stats and elemental mastery
  useUnusedExperiencePoints: protectedProcedure
    .meta({ mcp: { description: "Assign earned experience to stats and elements" } })
    .input(createAssignedExperienceSchema().schema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [initialUser, actionSettings] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchAllGameSettings(ctx.drizzle),
      ]);
      const hasElementAllocation = BasicElementName.some(
        (element) => Math.floor(input[element]) > 0,
      );
      const readiness = hasElementAllocation
        ? prepareActionReadiness(initialUser, actionSettings)
        : undefined;
      if (readiness?.error) return errorResponse(readiness.error);
      const user = readiness?.user ?? initialUser;
      const assignmentBlock = experienceAssignmentBlockMessage(user);
      if (assignmentBlock) return errorResponse(assignmentBlock);
      // Derived
      const inputSum = Object.values(input).reduce(
        (a, b) => Math.floor(a) + Math.floor(b),
        0,
      );
      // Guard
      if (inputSum <= 0) return errorResponse("No stats to assign");
      if (user.earnedExperience <= 0) return errorResponse("No experience left");
      if (inputSum > user.earnedExperience) {
        return errorResponse("Trying to assign more stats than available");
      }

      if (hasElementAllocation && user.status !== "AWAKE") {
        return errorResponse("Must be awake to assign elemental experience");
      }
      // Mutate: points stop at the rank cap and only the points that land are spent. A
      // stat already stored above its cap keeps its value; it counts again after a rank-up.
      const { stats_cap, gens_cap } = getUserCaps(user.rank);
      // Unused XP is stored as whole points, unlike timed and combat mastery gains.
      const allocatedMastery = allocateMasteryGains(
        user,
        Object.fromEntries(
          assignableMasteryNames.map((stat) => [stat, Math.floor(input[stat])]),
        ),
      );
      const masteryGains = Object.fromEntries(
        assignableMasteryNames.map((stat) => [
          stat,
          Math.floor(allocatedMastery[stat] ?? 0),
        ]),
      );
      const assign = (current: number, points: number, cap: number) =>
        Math.max(current, Math.min(current + Math.floor(points), cap));
      const stats = {
        ninjutsuMastery: user.ninjutsuMastery + (masteryGains.ninjutsuMastery ?? 0),
        genjutsuMastery: user.genjutsuMastery + (masteryGains.genjutsuMastery ?? 0),
        taijutsuMastery: user.taijutsuMastery + (masteryGains.taijutsuMastery ?? 0),
        bukijutsuMastery: user.bukijutsuMastery + (masteryGains.bukijutsuMastery ?? 0),
        offence: assign(user.offence, input.offence, stats_cap),
        defence: assign(user.defence, input.defence, stats_cap),
        strength: assign(user.strength, input.strength, gens_cap),
        speed: assign(user.speed, input.speed, gens_cap),
        intelligence: assign(user.intelligence, input.intelligence, gens_cap),
        willpower: assign(user.willpower, input.willpower, gens_cap),
      };
      const combatSpent = Math.round(
        getAssignedCombatStatTotal(stats) - getAssignedCombatStatTotal(user),
      );
      let elementalSpent = 0;
      const elementalMastery = { ...user.elementalMastery };
      for (const element of BasicElementName) {
        const room = elementalGainRoom(user, element);
        // Whole unused-XP points can finish fractional room left by timed training.
        const points = Math.min(Math.floor(input[element]), Math.ceil(room));
        if (points <= 0) continue;
        elementalSpent += points;
        elementalMastery[element] =
          (elementalMastery[element] ?? 0) + Math.min(points, room);
      }
      const elementalUpdate = elementalSpent > 0 ? { elementalMastery } : {};
      const spent =
        combatSpent +
        assignableMasteryNames.reduce(
          (sum, name) => sum + stats[name] - user[name],
          0,
        ) +
        elementalSpent;
      if (spent <= 0) return errorResponse("Those stats are already capped");
      // Update
      const data = {
        ...stats,
        ...elementalUpdate,
        experience: user.experience + combatSpent,
        earnedExperience: Math.round(user.earnedExperience - spent),
      };
      const result = await claimUserSnapshot({
        client: ctx.drizzle,
        userId: ctx.userId,
        updatedAt: user.updatedAt,
        readiness,
        set: {
          ...stats,
          ...elementalUpdate,
          experience: sql`${userData.experience} + ${combatSpent + user.experience - initialUser.experience}`,
          earnedExperience: sql`${userData.earnedExperience} - ${spent}`,
        },
        where: [
          ...(hasElementAllocation ? elementalSnapshotConditions(initialUser) : []),
          eq(userData.rank, user.rank),
          sql`${userData.masteryRanks} = CAST(${JSON.stringify(initialUser.masteryRanks)} AS JSON)`,
          ...[...CombatStatNames, ...MasteryNames].map((stat) =>
            eq(userData[stat], initialUser[stat]),
          ),
          eq(userData.experience, initialUser.experience),
          eq(userData.earnedExperience, user.earnedExperience),
          gte(userData.earnedExperience, spent),
        ],
      });
      if (!result.success) {
        return errorResponse(EXPERIENCE_ASSIGNMENT_CONFLICT_MESSAGE);
      } else {
        return actionReadinessResponse(
          {
            success: true,
            message: "User stats updated",
            // A pending queue is settled by the profile refresh, including quest progress.
            ...getUseUnusedExperiencePointsUserUpdate({
              data,
              resultClaimedAt: result.claimedAt,
              user,
            }),
          },
          readiness,
          ctx.drizzle,
        );
      }
    }),
  // Get nindo text of user
  getNindo: publicProcedure
    .meta({
      mcp: { description: "Get user's nindo (way of ninja) text" },
    })
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      const [nindo] = await findCharacterNindoContent(ctx.drizzle, input.userId);
      return nindo?.content ?? "";
    }),
  // Update nindo
  updateNindo: protectedProcedure
    .meta({ mcp: { description: "Update user's nindo text" } })
    .input(mutateContentSchema.extend({ userId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Guard
      const restriction = getBanOrSilenceRestriction(user);
      if (restriction) return errorResponse(restriction);
      if (ctx.userId !== input.userId && !canSeeSecretData(user.role)) {
        return errorResponse("You can't change for other users");
      }
      // Mutate
      return updateNindo(ctx.drizzle, input.userId, input.content, "userNindo");
    }),
  // Insert attribute
  insertAttribute: protectedProcedure
    .meta({ mcp: { description: "Add a character attribute to user" } })
    .input(
      z.object({
        attribute: z.enum([...attributes, "Hair", "Skin", "Eyes"]),
        color: z.enum([...colors, ...eyeColors, ...skin_colors]).optional(),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const isColor = ["Hair", "Skin", "Eyes"].includes(input.attribute);
      const palette: readonly string[] =
        input.attribute === "Skin"
          ? skin_colors
          : input.attribute === "Eyes"
            ? eyeColors
            : colors;
      if (isColor && (!input.color || !palette.includes(input.color)))
        return errorResponse(
          `Choose a valid ${input.attribute === "Eyes" ? "eye" : input.attribute.toLowerCase()} color`,
        );
      if (!isColor && input.color)
        return errorResponse("Colors must be selected separately from traits");

      const featureProfile = characterFeatureProfile(input.attribute);
      const [existingAttributes, publishedFeatures] = await Promise.all([
        fetchAttributes(ctx.drizzle, ctx.userId),
        featureProfile ? selectCharacterLibrary(ctx.drizzle, [featureProfile]) : [],
      ]);
      if (
        featureProfile &&
        !publishedFeatures.some(
          (design) => design.id === featureProfile && !design.hidden,
        )
      )
        return errorResponse(
          `Character feature unavailable: ${input.attribute}. Choose another appearance.`,
        );
      const name = isColor ? `${input.color} ${input.attribute}` : input.attribute;
      const group = getAttributeGroup(name).map((choice) => choice.toLowerCase());
      const remainingTraits = getCharacterAttributes(
        existingAttributes.map((row) => row.attribute),
      ).traits.filter((trait) => !group.includes(trait.toLowerCase()));
      if (!isColor && remainingTraits.length >= MAX_ATTRIBUTES)
        return errorResponse(
          `Only ${MAX_ATTRIBUTES} traits allowed; colors are separate`,
        );

      // Insert before removing old choices so an interrupted save retains a usable appearance.
      // Concurrent edits on this account can leave an extra cosmetic choice; selecting it again cleans it up.
      await insertUserAttributeForInsertAttribute(ctx.drizzle, ctx, name);
      const replaced = existingAttributes
        .filter(
          (row) =>
            group.includes(row.attribute.toLowerCase()) &&
            row.attribute.toLowerCase() !== name.toLowerCase(),
        )
        .map((row) => row.attribute);
      if (replaced.length)
        await deleteUserAttributeForDeleteAttribute(ctx.drizzle, replaced, ctx);
      return { success: true, message: isColor ? "Color updated" : "Trait updated" };
    }),
  // Delete attribute
  deleteAttribute: protectedProcedure
    .meta({
      mcp: { description: "Remove a character attribute from user" },
    })
    .input(z.object({ attribute: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const result = await deleteUserAttributeForDeleteAttribute(
        ctx.drizzle,
        getAttributeGroup(input.attribute),
        ctx,
      );
      if (result.rowsAffected === 0) {
        return { success: false, message: "Failed to delete attribute" };
      } else {
        return { success: true, message: "Attribute deleted" };
      }
    }),
  // Return list of 5 most similar users in database
  searchUsers: protectedProcedure
    .meta({ mcp: { description: "Search users by username" } })
    .input(
      z.object({
        username: z.string().trim(),
        showYourself: z.boolean(),
        showAi: z.boolean(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const prefixMatches = await listUserDataForSearchUsers(
        ctx.drizzle,
        input,
        ctx,
        "prefix",
        USER_SEARCH_LIMIT,
      );
      if (prefixMatches.length >= USER_SEARCH_LIMIT) return prefixMatches;
      // Substring matches scan the whole username index, so they only fill a short page.
      const innerMatches = await listUserDataForSearchUsers(
        ctx.drizzle,
        input,
        ctx,
        "contains",
        USER_SEARCH_LIMIT - prefixMatches.length,
      );
      return [...prefixMatches, ...innerMatches];
    }),
  // Get public information on a user
  getPublicUser: publicProcedure
    .meta({ mcp: { description: "Get public profile info for a user" } })
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      // Query
      const [viewer, user] = await Promise.all([
        ctx.userId ? findUserRoleById(ctx.drizzle, ctx.userId) : undefined,
        findUserDataForGetPublicUser2(ctx.drizzle, input, ctx.userId === input.userId),
      ]);
      // Guard
      if (!user) return null;
      // Hide secrets. Staff edit from this response, so the fields their form submits
      // answer to their own role even while they play as a regular player.
      const viewerRole = viewer?.role ?? "USER";
      const isSelf = ctx.userId === user.userId;
      if (!isSelf && !canSeeSecretData(viewerRole)) {
        user.earnedExperience = 8008;
        user.isBanned = false;
        user.aiProfileId = null;
        user.deletionAt = null;
        // Editors submit these ownership lists with the full profile form.
        const canEditTarget = !canOnlyEditSelf(viewerRole);
        if (!canEditTarget || !canEditJutsus(viewerRole)) {
          user.jutsus = [];
        }
        if (!canEditTarget || !canEditItems(viewerRole)) {
          user.items = [];
        }
      }
      if (!canSeeIps(viewerRole)) {
        user.lastIp = "hidden";
      }
      if (user.bloodline && user.activeReskin) {
        user.bloodline = getReskinnedBloodline(user.bloodline, user.activeReskin);
      }
      if (
        user.sageMode &&
        !canViewContentDefinition(user.sageMode, viewerRole, isSelf)
      ) {
        user.sageMode = null;
        user.sageModeId = null;
      }
      // Filter off entries that do not exist
      user.jutsus = user.jutsus.filter((j) => j.jutsu);
      user.items = user.items.filter((i) => i.item);
      // If no avatarLight version, create one
      if (!user.avatarLight && user.avatar) {
        const thumbnail = await createThumbnail(user.avatar);
        await updateUserDataForGetPublicUser(ctx.drizzle, thumbnail, user);
      }
      // Hide PvP W/L unless the owner opted in, the viewer is the owner, or staff.
      // Null (not omit) so the public payload shape stays stable for clients.
      const canSeePvpRecord =
        isSelf ||
        user.showPvpRecord ||
        canSeeSecretData(viewer ? getContentRole(viewer) : "USER");
      const { staffAccount, movedTooFastCount, ...publicUser } = user;
      const profile = {
        ...publicUser,
        // Movement infractions are moderation records, shown to staff only.
        movedTooFastCount: canSeeSecretData(viewerRole) ? movedTooFastCount : null,
        ...(canEditStaffAccountFlag(viewerRole) ? { staffAccount } : {}),
      };
      if (!canSeePvpRecord) {
        return { ...profile, pvpWins: null, pvpLosses: null };
      }
      // Return
      return profile;
    }),
  countOnlineUsers: publicProcedure
    .meta({
      mcp: { description: "Get count of currently online users" },
    })
    .query(async ({ ctx }) => {
      // Fetch
      const [current, daily, maxOnline] = await Promise.all([
        selectUserDataForCountOnlineUsers(ctx.drizzle), // 30 minutes = 1800 seconds
        countUsersActiveInLastDay(ctx.drizzle),
        getGameSetting(ctx.drizzle, "onlineUsers"),
      ]);
      // Derived
      const onlineNow = current?.[0]?.count ?? 0;
      const onlineDay = daily?.[0]?.count ?? 0;
      // Implausible jumps (e.g. a bulk write touching every row) never become the record.
      const newMax = isNewOnlineRecord(maxOnline.value, onlineNow);
      if (newMax) {
        await updateGameSetting(ctx.drizzle, "onlineUsers", onlineNow, new Date());
      }
      // Return
      return { onlineNow, onlineDay, maxOnline: newMax ? onlineNow : maxOnline.value };
    }),
  // Get public users
  getPublicUsers: publicProcedure
    .meta({
      mcp: { description: "Get paginated list of users with filters" },
    })
    .input(getPublicUsersSchema)
    .query(async ({ ctx, input }) => {
      return fetchPublicUsers({ client: ctx.drizzle, input, userId: ctx.userId });
    }),
  // The sidebar's top list, on nearly every page load. Kept apart from getPublicUsers,
  // whose rows carry real IPs for staff, so the CDN can serve it.
  getStrongestUsers: cdnCachedProcedure
    .meta({
      mcp: { description: "Get the users with the most ranked LP" },
    })
    .query(async ({ ctx }) => {
      return listUserDataForGetStrongestUsers(ctx.drizzle);
    }),

  // Get recruitment rewards for current user
  getRecruitmentRewards: protectedProcedure
    .meta({
      mcp: { description: "Get user's recruitment bonus history" },
    })
    .input(
      z.object({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(500),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { skip, cursorAfter } = offsetPage(input);
      const results = await listRecruitmentRewardsForGetRecruitmentRewards(
        ctx.drizzle,
        ctx,
        skip,
        input,
      );
      const nextCursor = cursorAfter(results);
      return { data: results, nextCursor };
    }),
  // Rank milestone eligibility and payouts for the current user's recruits
  getRecruitMilestones: protectedProcedure
    .meta({
      mcp: { description: "Get rank milestone rewards status for user's recruits" },
    })
    .query(async ({ ctx }) => {
      return await fetchRecruitMilestoneSummary(ctx.drizzle, ctx.userId);
    }),
  /**
   * Start or cancel the waiting period. Confirmation is optional for cancellation
   * and staff moderation; self-service starts require the exact phrase.
   */
  toggleDeletionTimer: protectedProcedure
    .input(z.object({ userId: z.string(), confirmation: z.string().optional() }))
    .output(userDeltaResponseSchema.extend({ affectedUserId: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, otherTarget] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        input.userId !== ctx.userId ? fetchUser(ctx.drizzle, input.userId) : undefined,
      ]);
      const target = otherTarget ?? user;
      // Guard. A running ban or silence does not block deletion: deleteUser leaves a
      // sanction tombstone that a new account inherits.
      if (ctx.userId !== input.userId && !canDeleteUsers(user.role)) {
        return errorResponse("You can't delete other users");
      }
      if (
        ctx.userId === input.userId &&
        !target.deletionAt &&
        input.confirmation !== CHARACTER_DELETION_CONFIRMATION
      ) {
        return errorResponse(
          `Type "${CHARACTER_DELETION_CONFIRMATION}" to start the deletion timer.`,
        );
      }
      // Mutate
      const deletionAt = target.deletionAt
        ? null
        : secondsFromNow(CHARACTER_DELETION_DELAY_DAYS * DAY_S);
      await updateUserDataForToggleDeletionTimer(ctx.drizzle, deletionAt, input);
      return {
        success: true,
        message: "Deletion timer toggled",
        affectedUserId: input.userId,
        ...getToggleDeletionTimerUserUpdate({
          inputUserId: input.userId,
          ctxUserId: ctx.userId,
          deletionAt,
        }),
      };
    }),
  /** Enforce the elapsed wait and self-confirmation before the deletion safeguards run. */
  confirmDeletion: protectedProcedure
    .meta({
      mcp: { description: "Confirm and execute account deletion" },
    })
    .input(z.object({ userId: z.string(), confirmation: z.string().optional() }))
    .output(baseServerResponse.extend({ affectedUserId: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, otherTarget] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        input.userId !== ctx.userId ? fetchUser(ctx.drizzle, input.userId) : undefined,
      ]);
      const target = otherTarget ?? user;
      // Guard
      if (!target.deletionAt || target.deletionAt > new Date()) {
        return errorResponse("Deletion timer not passed yet");
      }
      if (ctx.userId !== input.userId && !canDeleteUsers(user.role)) {
        return errorResponse("You can't delete other users");
      }
      if (
        ctx.userId === input.userId &&
        input.confirmation !== CHARACTER_DELETION_CONFIRMATION
      ) {
        return errorResponse(
          `Type "${CHARACTER_DELETION_CONFIRMATION}" to permanently delete your character.`,
        );
      }
      if (target.anbuId) {
        return errorResponse("Please leave ANBU first.");
      }
      if (target.clanId) {
        return errorResponse("Please leave clan or faction first.");
      }
      // Mutate
      const rejected = await deleteUser(ctx.drizzle, input.userId);
      if (rejected) return rejected;
      return { success: true, message: "User deleted", affectedUserId: input.userId };
    }),
  claimVotes: protectedProcedure
    .meta({ mcp: { description: "Claim reputation points for voting" } })
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx }) => {
      // Get user's vote record
      const userVoteRecord = await findUserVoteForClaimVotes(ctx.drizzle, ctx);
      // Guard
      if (!userVoteRecord) {
        return errorResponse("No vote record found");
      }
      const completedVotes = ACTIVE_VOTING_SITES.every((site) => userVoteRecord[site]);
      if (!completedVotes) {
        return errorResponse("Not all votes are completed");
      }
      if (userVoteRecord.claimed) {
        return errorResponse("Votes already claimed");
      }
      // Mark the votes as claimed and credit the reputation point in one guarded statement
      const claim = await executeClaimVotes(ctx.drizzle, voteSecret(), ctx);
      if (claim.rowsAffected === 0) {
        return errorResponse("Votes already claimed");
      }
      return {
        success: true,
        message: "Successfully claimed reputation points for voting",
        ...getClaimVotesUserUpdate(),
      };
    }),
  /** Load support controls on demand without publishing generation leases. */
  getPetImageGenerationForStaff: protectedProcedure
    .input(idSchema)
    .query(async ({ ctx, input }) => {
      const [actor, pets] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listUserPetForGetPetImageGenerationForStaff(ctx.drizzle, input),
      ]);
      if (actor.isBanned || !canResetPetImageGeneration(actor.role)) return [];
      return pets;
    }),
  /** Restore a companion's current-rank allowance without replacing its accepted artwork. */
  resetPetImageGeneration: protectedProcedure
    .input(resetPetImageGenerationSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [actor, pet] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findOwnedUserPet(ctx.drizzle, input.petId, input.userId),
      ]);
      if (actor.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!canResetPetImageGeneration(actor.role))
        return errorResponse(
          "You don't have permission to reset companion image attempts",
        );
      if (!pet) return errorResponse("Companion not found");
      const now = new Date();
      if (hasActiveGeneration(pet, now)) {
        return errorResponse(
          "This companion's image is still generating. Wait for it to finish before resetting attempts.",
        );
      }
      if (pet.generationAttempts === 0)
        return errorResponse("This companion has no image attempts to reset");
      // The revision guard prevents clearing a generation lease claimed after our read.
      const result = await updateUserPetForResetPetImageGeneration(
        ctx.drizzle,
        pet,
        now,
        input,
      );
      if (result.rowsAffected !== 1)
        return errorResponse("The companion changed. Refresh and try again.");
      await insertActionLogForResetPetImageGeneration(ctx.drizzle, ctx, input, pet);
      return {
        success: true,
        message: `${pet.name}'s image attempts have been reset.`,
      };
    }),
  // Read a user's Seichi Silver balance (staff only) — kept off the public profile
  // response so spendable-currency balances aren't exposed to every viewer.
  getSeichiSilverForStaff: protectedProcedure
    .meta({
      mcp: { description: "Get a user's Seichi Silver balance (staff)" },
    })
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      const [actor, target] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserDataForGetSeichiSilverForStaff(ctx.drizzle, input),
      ]);
      if (actor.isBanned || !canEditSeichiSilver(actor.role)) return 0;
      return target?.seichiSilver ?? 0;
    }),
  // Adjust Seichi Silver for a user (staff only)
  adjustSeichiSilver: protectedProcedure
    .input(adjustSeichiSilverSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [actor, target] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserById(ctx.drizzle, input.userId),
      ]);
      // Guards
      if (actor.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!canEditSeichiSilver(actor.role)) {
        return errorResponse("You don't have permission to edit Seichi Silver");
      }
      if (!target) return errorResponse("User not found");
      // Early sufficiency check: gives the admin the precise "Insufficient"
      // message and keeps the AI moderator from seeing a negative projected
      // balance. The atomic CAS in adjustSeichiSilverAtomically remains the
      // authoritative floor against a concurrent earn/spend.
      if (input.delta < 0 && target.seichiSilver + input.delta < 0) {
        return errorResponse("Insufficient Seichi Silver");
      }
      // AI moderation of reason. Log the delta only — a concurrent adjustment
      // makes any pre-mutation before/after snapshot stale.
      const change = `Adjusted Seichi Silver by ${input.delta}`;
      const aiCheck = await validateUserUpdateReason(change, input.reason);
      if (!aiCheck.allowUpdate) {
        await insertActionLogForAdjustSeichiSilver(ctx.drizzle, ctx, target, input);
        return errorResponse(aiCheck.comment);
      }
      // Mutation (atomic CAS) + audit
      const success = await adjustSeichiSilverAtomically({
        client: ctx.drizzle,
        userId: target.userId,
        delta: input.delta,
      });
      if (!success) return errorResponse("Insufficient Seichi Silver");
      await insertActionLogForAdjustSeichiSilver2(
        ctx.drizzle,
        ctx,
        change,
        target,
        input,
      );
      return { success: true, message: `Seichi Silver adjusted by ${input.delta}` };
    }),
  // Award experience to a user (staff only)
  awardExperience: protectedProcedure
    .input(experienceAwardSchema.extend({ targetUserId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [awarder, target] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findUserById(ctx.drizzle, input.targetUserId),
      ]);

      // Guards
      if (awarder.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!canAwardExperience(awarder)) {
        return errorResponse("You don't have permission to award experience");
      }
      if (!target) return errorResponse("User not found");

      // Mutation
      const result = await updateUserDataForAwardExperience(ctx.drizzle, input);

      if (result.rowsAffected === 0) {
        return errorResponse("Failed to award experience");
      }

      // Log the action
      await insertActionLogForAwardExperience(ctx.drizzle, ctx, input, target);

      return {
        success: true,
        ...getAwardExperienceUserUpdate({
          inputTargetUserId: input.targetUserId,
          ctxUserId: ctx.userId,
          target,
          inputAmount: input.amount,
        }),
        message: `Awarded ${input.amount} experience points to ${target.username}`,
      };
    }),
  // Award experience to all users (staff only)
  awardExperienceToAll: protectedProcedure
    .input(experienceAwardSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const awarder = await fetchUser(ctx.drizzle, ctx.userId);

      // Guards
      if (awarder.isBanned)
        return errorResponse("You are banned and cannot perform this action");
      if (!canAwardExperience(awarder)) {
        return errorResponse("You don't have permission to award experience");
      }

      // Mutation - update all users
      const result = await updateUserDataForAwardExperienceToAll(ctx.drizzle, input);

      if (result.rowsAffected === 0) {
        return errorResponse("Failed to award experience to users");
      }

      // Log the action
      await insertActionLogForAwardExperienceToAll(ctx.drizzle, ctx, input, awarder);

      return {
        success: true,
        message: `Awarded ${input.amount} experience points to all users`,
        ...getAwardExperienceToAllUserUpdate({ awarder, inputAmount: input.amount }),
      };
    }),
});

export const updateNindo = async (
  client: DrizzleClient,
  userId: string,
  content: string,
  type: "userNindo" | "clanOrder" | "anbuOrder" | "kageOrder",
) => {
  const nindo = await findUserNindoByUserId(client, userId);
  const sanitized = sanitize(content);
  await (nindo
    ? updateUserNindoForUpdateNindo(client, sanitized, userId)
    : insertUserNindoForUpdateNindo(client, userId, sanitized));
  deferModeration(client, {
    content: sanitized,
    userId: userId,
    relationType: type,
    relationId: userId,
  });
  return { success: true, message: "Content updated" };
};

/** Permissions and positional audit diffs share one ordering, including duplicate IDs. */
const compareContentIds = (current: string[], requested?: string[]) => {
  // Omission preserves ownership, while an explicit [] clears it.
  if (!requested) return { oldIds: current, newIds: current, changed: false };
  const oldIds = current.slice().sort();
  const newIds = requested.slice().sort();
  const changed =
    oldIds.length !== newIds.length || oldIds.some((id, i) => id !== newIds[i]);
  return { oldIds, newIds, changed };
};

/** Resolve names only for edited lists so moderation can review the diff before writes. */
const computeUserContentChanges = async (props: {
  client: DrizzleClient;
  jutsus: ReturnType<typeof compareContentIds>;
  items: ReturnType<typeof compareContentIds>;
}) => {
  const { client, jutsus, items } = props;
  const [jutsuData, itemData] = await Promise.all([
    jutsus.changed
      ? listJutsuForComputeUserContentChanges(client, jutsus.oldIds, jutsus.newIds)
      : undefined,
    items.changed
      ? listItemForComputeUserContentChanges(client, items.oldIds, items.newIds)
      : undefined,
  ]);

  const diff = (
    field: "items" | "jutsus",
    { oldIds, newIds }: ReturnType<typeof compareContentIds>,
    catalog?: { id: string; name: string }[],
  ) => {
    if (!catalog) return { changes: [], deleted: [], inserted: [] };
    const names = new Map(catalog.map((row) => [row.id, row.name]));
    return {
      changes: calculateContentDiff(
        { [field]: oldIds.map((id) => names.get(id)) },
        { [field]: newIds.map((id) => names.get(id)) },
      ),
      deleted: oldIds.filter((id) => !newIds.includes(id)),
      inserted: newIds.filter((id) => !oldIds.includes(id)),
    };
  };
  const jutsuDiff = diff("jutsus", jutsus, jutsuData);
  const itemDiff = diff("items", items, itemData);
  return {
    jutsuChanges: jutsuDiff.changes,
    itemChanges: itemDiff.changes,
    trackedIds: itemData?.filter((row) => row.trackHistory).map((row) => row.id) ?? [],
    deletedJutsuIds: jutsuDiff.deleted,
    deletedItemIds: itemDiff.deleted,
    insertedJutsuIds: jutsuDiff.inserted,
    insertedItemIds: itemDiff.inserted,
  };
};

/**
 * Apply the additions and removals from `computeUserContentChanges`. For staff edits,
 * log confirmed changes to tracked items even if another write fails.
 * Return the first write failure alongside confirmed changes for the staff audit.
 */
export const applyUserContentChanges = async (props: {
  client: DrizzleClient;
  userId: string;
  deletedJutsuIds: string[];
  deletedItemIds: string[];
  insertedJutsuIds: string[];
  insertedItemIds: string[];
  trackedIds: string[];
  /** Public profile edits supply the reviewed inventory for guarded removals. */
  editor?: {
    userId: string;
    items: Pick<UserItem, "id" | "itemId" | "quantity">[];
    reason: string;
  };
}) => {
  const {
    client,
    userId,
    deletedJutsuIds,
    deletedItemIds,
    insertedJutsuIds,
    insertedItemIds,
    trackedIds,
    editor,
  } = props;
  const removed =
    editor?.items.filter((row) => deletedItemIds.includes(row.itemId)) ?? [];
  const tracked = removed.filter((row) => trackedIds.includes(row.itemId));
  const untracked = removed.filter((row) => !trackedIds.includes(row.itemId));
  const staff = { userId, otherUserId: editor?.userId, detail: editor?.reason };
  const history: ItemHistoryEntry[] = [];
  let removedCount = 0;
  const removeReviewed = async (rows: typeof removed) => {
    const result = await deleteReviewedUserItems(client, userId, rows);
    removedCount += result.rowsAffected;
    return result;
  };
  // Each tracked stack needs its own affected-row count when edits overlap.
  const removeTracked = async (row: (typeof tracked)[number]) => {
    const result = await removeReviewed([row]);
    if (result.rowsAffected === 1 && row.quantity) {
      history.push({
        ...staff,
        itemId: row.itemId,
        referenceId: row.id,
        kind: "DELETE",
        quantity: Math.abs(row.quantity),
      });
    }
  };
  // An editor can clear the entire inventory. Start the first batch with the other writes.
  const [firstBatch = [], ...remainingBatches] = chunkArray(tracked, 10);
  const writes = await Promise.allSettled([
    insertedItemIds.length
      ? insertUserItemForApplyUserContentChanges(client, insertedItemIds, userId)
      : undefined,
    deletedJutsuIds.length
      ? deleteUserJutsuForApplyUserContentChanges(client, userId, deletedJutsuIds)
      : undefined,
    insertedJutsuIds.length
      ? insertUserJutsuForApplyUserContentChanges(client, insertedJutsuIds, userId)
      : undefined,
    !editor && deletedItemIds.length
      ? deleteUserItemForApplyUserContentChanges(client, userId, deletedItemIds)
      : undefined,
    untracked.length ? removeReviewed(untracked) : undefined,
    ...firstBatch.map(removeTracked),
  ]);
  for (const batch of remainingBatches) {
    writes.push(...(await Promise.allSettled(batch.map(removeTracked))));
  }
  const [inserted] = writes;
  const grantedItemIds =
    inserted.status === "fulfilled" &&
    inserted.value?.rowsAffected === insertedItemIds.length
      ? insertedItemIds
      : [];
  if (editor && grantedItemIds.length) {
    for (const itemId of trackedIds) {
      const quantity = insertedItemIds.filter((id) => id === itemId).length;
      if (quantity) history.push({ ...staff, itemId, kind: "STAFF_GRANT", quantity });
    }
  }
  if (history.length) await recordItemHistory(client, history);
  const failure = writes.find((result) => result.status === "rejected");
  return { removedCount, grantedItemIds, failure };
};

export const updateUserContent = async (props: {
  client: DrizzleClient;
  userId: string;
  oldJutsuIds: string[];
  newJutsuIds: string[];
  oldItemIds: string[];
  newItemIds: string[];
}) => {
  const { client, userId } = props;
  const changes = await computeUserContentChanges({
    client,
    jutsus: compareContentIds(props.oldJutsuIds, props.newJutsuIds),
    items: compareContentIds(props.oldItemIds, props.newItemIds),
  });
  const { failure } = await applyUserContentChanges({ ...changes, client, userId });
  if (failure) throw failure.reason;
  return { jutsuChanges: changes.jutsuChanges, itemChanges: changes.itemChanges };
};

/**
 * Load user relations and settle passive regeneration when due or forceRegen=true.
 * A lost snapshot CAS discards the hydrated user; at most three hydration attempts are made.
 * Passive settlement is attempted once; losing its CAS only rehydrates the winning state.
 * Repeated concurrent changes produce a conflict instead of stale user data.
 */
export const fetchUpdatedUser = async (
  props: Parameters<typeof fetchUpdatedUserOnce>[0],
) => {
  const settlement = {
    startedQueuedJobs: 0,
    craftingItemsChanged: false,
    hasRejectedPassiveRegen: false,
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await fetchUpdatedUserOnce(props, settlement);
    if (result !== null) {
      // A rejected settlement still requires client reconciliation after a successful retry.
      if (attempt > 0) {
        result.requiresUserRefresh = true;
        result.requiresProgressionRefresh = true;
      }
      if (result.user)
        result.user.requiresProgressionRefresh ||= result.requiresProgressionRefresh;
      return {
        isPyramidIsolated: false,
        failRewardsGranted: false,
        failRewardItemsGranted: false,
        ...result,
      };
    }
  }
  throw serverError("CONFLICT", "User state changed concurrently; please try again");
};

/** One snapshot/regen pass; null requests full hydration after a lost snapshot CAS. */
const fetchUpdatedUserOnce = async (
  props: {
    client: DrizzleClient;
    userId: string;
    userIp?: string;
    forceRegen?: boolean;
    /** Full profile reads awaken eligible elements without waiting for passive settlement. */
    initializeElements?: boolean;
    /** Client responses opt in; server callers need canonical locations for tracker persistence. */
    hideInformation?: boolean;
    /** Display reads may retain a loaded team snapshot; progression callers require synchronization. */
    allowQuestPartySyncFallback?: boolean;
    /**
     * Load the display-only alerts (unvoted polls, the village's shrine lobbies and raids)
     * that the profile shows. Readiness settlement never depends on them.
     */
    includeNotifications?: boolean;
    /** Callers must atomically consume pending announcements and return them before projecting. */
    includeAnnouncementsInResponse?: boolean;
    /** Reject outside actions before queue settlement, regeneration or quest consequences. */
    rejectIsolatedPyramid?: boolean;
    /**
     * Return an awake actor's due regeneration as `passiveSettlement` instead of writing it,
     * for a caller that commits it in its own `claimUserSnapshot`. The user carries the settled
     * pools with its stored `updatedAt`, so the caller writes absolute pool values. Sleeping
     * actors, queue progress, element initialization and a changed IP settle in their own write.
     */
    deferPassiveSettlement?: boolean;
  },
  settlement: {
    startedQueuedJobs: number;
    craftingItemsChanged: boolean;
    hasRejectedPassiveRegen: boolean;
  },
) => {
  // Destructure
  const {
    client,
    userId,
    userIp,
    hideInformation = false,
    includeNotifications = false,
  } = props;
  let { forceRegen } = props;
  let hasQuestPartySyncFailure = false;
  // Partial mutation responses must reconcile automatic progression beyond passive pools.
  let requiresUserRefresh = Boolean(forceRegen);
  let requiresProgressionRefresh = false;
  let passiveSettlement: ActionReadinessWrite | undefined;
  const now = new Date();
  // Shrine battle lobbies past this age are effectively dead — attackers
  // had LOBBY_SECONDS to gather, then STALE_LOBBY_SECONDS to initiate; beyond
  // that, the periodic cleanup will delete the row. Filter in the notification
  // query so alerts clear the moment a lobby ages out, not up to a minute later
  // when the cron tick actually runs.
  const shrineLobbyStaleBefore = shrineLobbyFreshAfter(now);

  const queryUpdatedUser = () => fetchProfileUser(client, userId);

  // Ensure we can fetch the user
  const achievementsRead = fetchAchievementCatalogue(client);
  const [
    achievements,
    settings,
    progressionRead,
    hasUnvotedPolls,
    allActiveWars,
    activeShrineBattles,
    activeRaids,
    bloodlineCollectionCatalogue,
    achievementObjectiveJutsus,
  ] = await Promise.all([
    achievementsRead,
    fetchAllGameSettings(client),
    // Tier/exam candidates, rolled bloodlines and alert counts are columns of the
    // opening profile read.
    fetchProgressionProfileUser(client, userId, {
      alerts: includeNotifications
        ? {
            now,
            currentDayCycleStartedAt: new Date(getWorldCyclePosition(now).cycleStart),
          }
        : undefined,
      isolation: props.rejectIsolatedPyramid,
    }),
    includeNotifications ? fetchHasUnvotedPolls(client, userId, now) : [],
    fetchAllActiveWars(client),
    includeNotifications
      ? fetchActiveShrineLobbies(client, shrineLobbyStaleBefore)
      : [],
    includeNotifications ? fetchActiveRaids(client, now) : [],
    // Collection ownership is independent of profile settlement and needed by active achievements.
    fetchBloodlineCollectionCatalogue(client),
    // Achievement jutsu targets come from the cached catalogue, so ownership needs no later wave.
    achievementsRead.then((catalogue) =>
      fetchAchievementObjectiveJutsus(client, userId, catalogue),
    ),
  ]);
  const fetchedUser = progressionRead?.user;
  const questBootstrap = progressionRead?.questBootstrap ?? [];
  const alertCounts = progressionRead?.alertCounts ?? null;
  const publishedAchievementIds = publishedAchievementsOf(achievements).map(
    (entry) => entry.id,
  );
  // Persisted history decides, as in the isolation middleware: hidden content and
  // discarded trackers leave no loaded entry.
  if (
    props.rejectIsolatedPyramid &&
    (progressionRead?.hasIsolatedPyramid || getIsolatedPyramid(fetchedUser))
  ) {
    return {
      user: undefined,
      isPyramidIsolated: true,
      settings,
      publishedAchievementIds,
      progressionQuestCandidates: [],
      questBootstrap,
      alertCounts,
      requiresProgressionRefresh: false,
      toastMessages: [],
      hasUnvotedPolls,
      trackerResults: null,
      requiresUserRefresh: false,
      startedQueuedJobs: 0,
      craftingItemsChanged: settlement.craftingItemsChanged,
    };
  }
  let user:
    | (NonNullable<typeof fetchedUser> & {
        activeWorldWarId?: string;
        regenerationWithoutTimedBuffs?: number;
        baseRegeneration?: number;
        requiresProgressionRefresh?: boolean;
      })
    | undefined = fetchedUser;

  if (user) {
    try {
      const services = await settleCraftingServices(
        client,
        [...user.serviceRequests, ...user.outgoingServiceRequests],
        now,
      );
      if (services.changed || services.failedRequestIds.length > 0) {
        requiresProgressionRefresh ||= services.failedRequestIds.length > 0;
        settlement.craftingItemsChanged = true;
        requiresUserRefresh = true;
        user = await queryUpdatedUser();
      }
    } catch (error) {
      // Committed receipts may precede a failed reread. Preserve the usable display
      // snapshot and withhold cache projections until authoritative reconciliation.
      settlement.craftingItemsChanged = true;
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
      Sentry.captureException(error, {
        level: "warning",
        tags: { source: "settleCraftingServices.profile" },
      });
    }
  }

  // Queued learning can create ownership after the opening snapshot was read.
  const hasDueJutsuQueue = hasDueTimedJob(
    user?.queue.filter((entry) => entry.kind === "JUTSU") ?? [],
    now,
  );

  // Start timed jobs (jutsu levels, crafts) whose turn has come, backdated to when it
  // came. The in-memory check keeps every other request free of extra queries. When a
  // due queue was settled, the user is read again.
  if (user && hasDueTimedJob(user.queue, now)) {
    // Crafts can insert outputs or refund materials even when no queued job starts.
    // Keep the signal across hydration retries and partially successful settlements.
    settlement.craftingItemsChanged ||= hasDueTimedJob(
      user.queue.filter((entry) => entry.kind === "CRAFT"),
      now,
    );
    try {
      settlement.startedQueuedJobs += await settleDueTimedQueues(
        client,
        [user],
        now,
        achievements,
      );
      // Drops refund resources and remove rows too; reconcile every due settlement.
      user = await queryUpdatedUser();
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
    } catch (error) {
      // Earlier queue kinds may have committed before settlement or hydration failed.
      // Keep the display snapshot usable, but withhold projections until a fresh read.
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
      Sentry.captureException(error, {
        level: "warning",
        tags: { source: "settleUserQueues" },
      });
    }
  }

  if (user) {
    try {
      if (await settleCookingExperience(client, userId, user.cookingJobs, now)) {
        requiresUserRefresh = true;
        user = await queryUpdatedUser();
      }
    } catch (error) {
      // XP may have committed before hydration failed; the loaded profile is display-only.
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
      Sentry.captureException(error, {
        level: "warning",
        tags: { source: "settleCookingExperience" },
      });
    }
  }

  // Reskin bloodline if needed
  if (user?.bloodline && user?.activeReskin) {
    user.bloodline = getReskinnedBloodline(user.bloodline, user.activeReskin);
  }

  // Add votes entry if it doesn't exist
  if (user && !user.votes) {
    await insertUserVoteForFetchUpdatedUserOnce(client, user, voteSecret);
  }

  let progressionQuestCandidates: NonNullable<typeof user>["userQuests"] = [];
  // Add in achievements (in-memory placeholders: `id === questId` until `QuestHistory` exists).
  if (user) {
    const orphanedIsolatedIds = user.userQuests
      .filter(
        (entry) => !entry.quest && entry.isolated && !entry.endAt && !entry.completed,
      )
      .map((entry) => entry.id);
    if (orphanedIsolatedIds.length > 0) {
      // Persist retirement so middleware and mutation CAS guards release deleted runs too.
      // A restored definition or a different live run must survive a stale profile read.
      await retryOnDeadlock(() =>
        updateQuestHistoryForFetchUpdatedUserOnce(
          client,
          now,
          orphanedIsolatedIds,
          userId,
        ),
      );
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
    }
    // Deleted quests can leave history behind; progression candidates need live definitions.
    user.userQuests = user.userQuests.filter((entry) => entry.quest);
    user.userQuests.push(...mockAchievementHistoryEntries(achievements, user));
    progressionQuestCandidates = [...user.userQuests];
    // Retain paused/invalid run history so isolation and abandonment stay accessible.
    user.userQuests = user.userQuests.filter(
      (q) =>
        ((q.questType === "battlepyramid" || q.isolated) && !q.endAt && !q.completed) ||
        isAvailableUserQuests({ ...q.quest, ...q }, user, true).check,
    );
    // Retired or deleted content cannot leave a player between floors indefinitely.
    // Recheck persisted isolation with the status claim so a fresh run wins the race.
    if (user.status === "BATTLE" && !user.battleId && !getIsolatedPyramid(user)) {
      const regenerationUser = {
        regeneration: calcActiveUserRegen(user, settings, false),
        regenAt: user.regenAt,
        raidBuffs: user.raidBuffs,
        titles: user.titles,
      };
      const recovery = getUserRegenerationGain(regenerationUser, now);
      const maxEnergy = calcMaxEnergy(user);
      const energy = Math.min(maxEnergy, user.curEnergy + recovery);
      const claim = await claimUserSnapshot({
        client,
        userId,
        updatedAt: user.updatedAt,
        where: [
          eq(userData.status, "BATTLE"),
          isNull(userData.battleId),
          notExists(selectQuestHistoryForWhere(client, userId)),
        ],
        set: {
          bracketImmunityLiftedUntil: resumeBracketImmunitySql(),
          bracketImmunityPausedAt: null,
          status: "AWAKE",
          curEnergy: sql`LEAST(${maxEnergy}, ${userData.curEnergy} + ${userRegenerationGainSql(regenerationUser, userData.regenAt, now)})`,
          regenAt: now,
        },
      });
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
      if (claim.success) {
        // The resumed timer depends on the committed pause duration.
        const immunity = await findUserDataForFetchUpdatedUserOnce(client, userId);
        Object.assign(user, {
          status: "AWAKE",
          updatedAt: claim.claimedAt,
          regenAt: now,
          curEnergy: energy,
          ...immunity,
        });
      } else {
        return null;
      }
    }
  }

  // Recover abandoned reservations after allowing an in-flight team creation to finish.
  // Deleted content also releases its slot through the same character snapshot guard.
  if (
    user?.questPartyId &&
    ((!user.questParty && secondsPassed(user.updatedAt) > 60) ||
      (user.questParty && !user.questParty.quest))
  ) {
    const released = await claimUserSnapshot({
      client,
      userId: user.userId,
      updatedAt: user.updatedAt,
      where: [eq(userData.questPartyId, user.questPartyId)],
      set: { questPartyId: null },
    });
    if (released.success) {
      user.updatedAt = released.claimedAt;
      user.questPartyId = null;
      user.questParty = null;
    }
  }
  if (user?.questParty) {
    try {
      user.questParty = await synchronizeQuestParty(client, user.questParty);
    } catch (error) {
      if (!props.allowQuestPartySyncFallback) throw error;
      hasQuestPartySyncFailure = true;
      Sentry.captureException(error, {
        level: "warning",
        tags: { source: "synchronizeQuestParty" },
      });
    }
    applyQuestParty(user, user.questParty);
  }

  // Filter and attach active wars (for enemy_village sector type resolution) and shrine battles
  if (user?.villageId) {
    const { villageId } = user;
    const mercenaryWarId = findMercenaryWarId(allActiveWars, userId, now);
    (user as NonNullable<UserWithRelations>).activeWars = allActiveWars
      .filter(
        (w) =>
          (!mercenaryWarId || w.id === mercenaryWarId) && !!getWarSide(w, villageId),
      )
      .map(
        ({
          rules: _rules,
          combatStartedAt: _combatStartedAt,
          endedAt: _endedAt,
          attackerWarHealth: _attackerWarHealth,
          defenderWarHealth: _defenderWarHealth,
          warMercenaries: _warMercenaries,
          ...profileWar
        }) => profileWar,
      );
    if (includeNotifications)
      (user as NonNullable<UserWithRelations>).shrineBattles =
        activeShrineBattles.filter(
          (b) => b.defenderEntityId === villageId || b.attackerEntityId === villageId,
        );
  }

  if (user) {
    // Membership and diplomacy restrictions outlast a settlement's participation in activeWars.
    const worldWar = allActiveWars.find(
      (w) => w.type === "WORLD_WAR" && w.status === "ACTIVE",
    );
    if (worldWar) user.activeWorldWarId = worldWar.id;
  }
  if (user && includeNotifications) {
    (user as NonNullable<UserWithRelations>).activeRaids = listVillageRaids(
      user,
      activeRaids,
      allActiveWars,
      now,
    );
  }

  // Retain the stored base rate separately from the derived rate for accrued ticks.
  // Settle accrued pools when a regeneration bonus crosses a boundary, even inside the normal throttle.
  if (
    user &&
    regenerationBuffs(user).some(
      (buff) =>
        buff.effects.some((effect) => effect.type === "increaseregeneration") &&
        [buff.createdAt, buff.expiresAt].some(
          (date) => date > user.regenAt && date <= now,
        ),
    )
  )
    forceRegen = true;

  const storedRegeneration = user?.regeneration;
  let regenerationAfterExpulsion: number | undefined;
  let accruedBaseRegeneration = 0;
  if (user) {
    user.baseRegeneration = storedRegeneration;
    // Add bloodline, structure, etc.  regen to regeneration
    accruedBaseRegeneration = calcActiveUserRegen(user, settings, false);
    user.regenerationWithoutTimedBuffs = accruedBaseRegeneration;
    user.regeneration = getTimedRegeneration(
      accruedBaseRegeneration,
      regenerationBuffs(user),
    );
    user.maxEnergy = calcMaxEnergy(user);
  }

  if (user && hasQuestPartySyncFailure) {
    // Render the loaded snapshot with feedback, but defer bookkeeping that could persist
    // unsynchronized quest progress or run its effects. Mutating callers never opt into this path.
    const responseUser = hideInformation ? getPublicQuestUser(user) : user;
    const trackerResults: ReturnType<typeof getNewTrackers> = {
      trackers: user.questData ?? [],
      notifications: [],
      consequences: [],
      questIdsUpdated: [],
    };
    return {
      user: { ...responseUser, effectiveMasteries: effectiveMasteries(user) },
      settings,
      publishedAchievementIds,
      progressionQuestCandidates,
      questBootstrap,
      alertCounts,
      requiresProgressionRefresh: true,
      requiresUserRefresh: true,
      toastMessages: ["Quest team progress will update on your next request."],
      hasUnvotedPolls,
      trackerResults,
      startedQueuedJobs: settlement.startedQueuedJobs,
      craftingItemsChanged: settlement.craftingItemsChanged,
    };
  }

  // Surviving memberships are durable retry markers after failed expulsion cleanup.
  if (user?.isOutlaw) {
    const [squadData, clanData] = await Promise.all([
      user.anbuId ? fetchSquad(client, user.anbuId) : null,
      user.clanId && user.clan?.villageId !== user.villageId
        ? fetchClan(client, user.clanId)
        : null,
    ]);
    // Outlaws retain factions belonging to Syndicate, hideouts and strongholds.
    const needsClanCleanup = clanData?.village?.type === "VILLAGE";
    const [removedFromSquad] = await Promise.all([
      squadData ? removeFromSquad(client, squadData, user.userId) : false,
      needsClanCleanup
        ? removeFromClan(client, clanData, user, ["Turned outlaw"])
        : null,
    ]);
    if (removedFromSquad) {
      user.anbuId = null;
      user.anbuSquad = null;
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
    }
    if (needsClanCleanup) {
      user.clanId = null;
      user.clan = null;
      requiresUserRefresh = true;
      requiresProgressionRefresh = true;
    }
  }

  // Handle village prestige situations
  if (user) {
    // If prestige below 0, reset to 0 and move to outlaw faction
    if (
      !user.isOutlaw &&
      user.villagePrestige < 0 &&
      user.village?.type === "VILLAGE"
    ) {
      // Check if we need to remove the kage
      const needNewKage =
        user.villageId &&
        user.village?.kageId === user.userId &&
        user.villagePrestige < KAGE_MIN_PRESTIGE;
      // Run queries in parallel for speed
      const [syndicate, clanData, squadData, elder] = await Promise.all([
        findVillageForFetchUpdatedUserOnce(client),
        user.clanId ? fetchClan(client, user.clanId) : null,
        user.anbuId ? fetchSquad(client, user.anbuId) : null,
        needNewKage && user.villageId
          ? fetchKageReplacement(client, user.villageId, user.userId)
          : null,
      ]);
      if (syndicate) {
        const previousVillageId = user.villageId;
        const kageReplacement =
          needNewKage && elder && previousVillageId
            ? { elder, previousVillageId }
            : null;
        // Membership and tenure change together only while prestige remains negative and the village matches.
        const kickUpdate = {
          villageId: syndicate.id,
          isOutlaw: true,
          joinedVillageAt: new Date(),
          villagePenaltyExempt: user.villagePenaltyWaivers > 0,
          villagePenaltyWaivers: Math.max(0, (user.villagePenaltyWaivers ?? 0) - 1),
          ...(kageReplacement ? { villagePrestige: KAGE_PRESTIGE_REQUIREMENT } : {}),
        };
        const expectedVillage = previousVillageId
          ? eq(userData.villageId, previousVillageId)
          : isNull(userData.villageId);
        const kickResult = await updateUserDataForFetchUpdatedUserOnce(
          client,
          kickUpdate,
          user,
          expectedVillage,
        );
        if (kickResult.rowsAffected !== 1) return null;
        Object.assign(user, kickUpdate);
        if (storedRegeneration !== undefined) {
          // Keep accrued ticks at the member rate; future ticks use the new membership.
          user.regenerationWithoutTimedBuffs = calcActiveUserRegen(
            { ...user, regeneration: storedRegeneration, village: syndicate },
            settings,
            false,
          );
          regenerationAfterExpulsion = getTimedRegeneration(
            user.regenerationWithoutTimedBuffs,
            regenerationBuffs(user),
          );
        }
        forceRegen = true;
        requiresUserRefresh = true;
        requiresProgressionRefresh = true;
        void pusher.trigger(user.userId, "event", {
          type: "userMessage",
          message: "You have been kicked out of your village due to negative prestige",
          route: "/profile",
          routeText: "To Profile",
        });
        // Complete the guarded transition before starting related membership cleanup.
        const [committedPrestige] = await Promise.all([
          // Read the SQL-flipped prestige concurrently unless Kage expulsion set it explicitly.
          kageReplacement
            ? null
            : selectUserDataPrestigeForFetchUpdatedUserOnce(client, user.userId),
          user.anbuId && squadData
            ? removeFromSquad(client, squadData, user.userId)
            : null,
          user.clanId && clanData
            ? removeFromClan(client, clanData, user, ["Turned outlaw"])
            : null,
          kageReplacement
            ? updateVillageForFetchUpdatedUserOnce(
                client,
                kageReplacement.elder,
                kageReplacement.previousVillageId,
              )
            : null,
          kageReplacement
            ? pusher.trigger(user.userId, "event", {
                type: "userMessage",
                message: `Your prestige dropped below ${KAGE_MIN_PRESTIGE} and you are no longer kage`,
                route: "/profile",
                routeText: "To Profile",
              })
            : null,
        ]);
        if (!kageReplacement) {
          user.villagePrestige =
            committedPrestige?.[0]?.villagePrestige ?? Math.abs(user.villagePrestige);
        }
      }
    }
  }

  // Ensure that we have tier & exam quests. These bootstraps only exist to hand the user their
  // next quest, and they run on every user fetch, so a transient database error here must not
  // fail the whole fetch; the next fetch retries the bootstrap.
  // They run in sequence, not in parallel: insertNextQuest mutates user.userQuests and
  // persists its own questData snapshot, so concurrent inserts overwrite each other.
  if (user) {
    for (const questType of BOOTSTRAP_QUEST_TYPES) {
      if (user.userQuests?.some((q) => q.quest.questType === questType)) continue;
      if (!canBootstrapQuestType(questBootstrap, questType, user.level)) continue;
      try {
        if (await insertNextQuest(client, user, questType)) {
          forceRegen = true;
          requiresUserRefresh = true;
          requiresProgressionRefresh = true;
        }
      } catch (e) {
        Sentry.captureException(e, {
          level: "warning",
          tags: { questBootstrap: questType },
        });
      }
    }
  }

  // Rewards, e.g. for activity streak
  const toastMessages: string[] = [];
  // Other players and background work can advance updatedAt without recording a visit.
  const activityDue = Boolean(
    userIp && user && (!user.lastActiveAt || secondsPassed(user.lastActiveAt) > 300),
  );

  // Settle passive regen, queued training and activity rewards for awake or sleeping users;
  // the conditions for persisting the result follow below.
  if (
    user &&
    !settlement.hasRejectedPassiveRegen &&
    ["AWAKE", "ASLEEP"].includes(user.status)
  ) {
    // Get activity rewards if any & update timers
    const now = new Date();
    const newDay = isDifferentDay(now, user.updatedAt);

    // Figure out if we're running update
    const sinceUpdate = secondsPassed(user.updatedAt);
    const ticks = regenTicksSince(user.regenAt);
    // Queued Energy and mastery training, settled in memory from the loaded rows.
    const regenBuffs = regenerationBuffs(user);
    const regenerationGain = (fromTick: number, toTick: number) =>
      getTimedRegenerationGain(
        accruedBaseRegeneration,
        regenBuffs,
        new Date(user.regenAt.getTime() + fromTick * REGEN_SECONDS * 1000),
        toTick - fromTick,
        REGEN_SECONDS,
      );
    const queued = settleQueuedTraining(
      user,
      user.queue,
      settings,
      ticks,
      now,
      regenerationGain,
    );
    const queuedTraining = queued.energy;
    const queuedMastery = queued.mastery;
    // Only bypass the passive-update throttle when a queued entry or away session
    // actually retires; intermediate recovery and away ticks ride the normal cadence.
    const hasQueueProgress = Boolean(queuedTraining && queuedTraining.consumed > 0);
    if (hasQueueProgress || queuedMastery) requiresUserRefresh = true;
    const masteryTrainingSession = {
      currentlyTrainingMastery: user.currentlyTrainingMastery,
      masteryTrainingStartedAt: user.masteryTrainingStartedAt,
      currentlyTrainingElement: user.currentlyTrainingElement,
      elementalTrainingStartedAt: user.elementalTrainingStartedAt,
      masteryRanks: user.masteryRanks,
      elementalMastery: user.elementalMastery,
      bloodlineId: user.bloodlineId,
      primaryElement: user.primaryElement,
      secondaryElement: user.secondaryElement,
      ...Object.fromEntries(MasteryNames.map((stat) => [stat, user[stat]])),
    };
    const rankId = UserRanks.indexOf(user.rank);
    // Graduation must awaken eligible elements even inside the passive-update throttle.
    const hasMissingElements =
      (rankId >= 1 && !user.primaryElement) || (rankId >= 2 && !user.secondaryElement);
    if (
      newDay ||
      (props.initializeElements && hasMissingElements) ||
      hasQueueProgress ||
      queuedMastery ||
      activityDue ||
      sinceUpdate > 300 || // Update user in database every 5 minutes only so as to reduce server load
      forceRegen || // Hard overwrite for e.g. debugging or simply ensuring updated user
      (user.villagePrestige < 0 && !user.isOutlaw) // To trigger getting kicked out of village
    ) {
      requiresUserRefresh = true;
      const originalUpdatedAt = user.updatedAt;
      const queuedTrainingSnapshot =
        queuedTraining || queuedMastery
          ? { ...user, questData: structuredClone(user.questData) }
          : null;
      const storedPools = {
        curHealth: user.curHealth,
        curStamina: user.curStamina,
        curChakra: user.curChakra,
        curEnergy: user.curEnergy,
        regenAt: user.regenAt,
      };
      // Sleeping recovery must persist before action readiness builds its snapshot guards.
      const defersSettlement =
        props.deferPassiveSettlement &&
        user.status === "AWAKE" &&
        !queuedTraining &&
        !queuedMastery &&
        !hasMissingElements &&
        !(userIp && user.lastIp !== userIp);
      const regen = regenerationGain(0, ticks);
      // These pools are integer columns; expose the same rounding MySQL persists.
      user.curHealth = Math.round(Math.min(user.curHealth + regen, user.maxHealth));
      user.curStamina = Math.round(Math.min(user.curStamina + regen, user.maxStamina));
      user.curChakra = Math.round(Math.min(user.curChakra + regen, user.maxChakra));
      user.curEnergy =
        queuedTraining?.curEnergy ?? Math.min(user.curEnergy + regen, user.maxEnergy);
      if (queuedTraining) {
        user.energyQueueHead = queuedTraining.head;
        const trained = queuedTraining.totalGain;
        for (const [stat, amount] of Object.entries(queuedTraining.gains)) {
          user[stat as CombatStatName] += amount;
        }
        user.experience = Math.round(user.experience + trained);
        if (trained > 0)
          user.questData = filterQuestTrackersForDbPersist(
            getNewTrackers(user, [{ task: "stats_trained", increment: trained }])
              .trackers,
            user,
          );
      }
      if (queuedMastery) {
        Object.assign(user, applyMasteryTrainingGains(user, queuedMastery.gains));
        Object.assign(user, queuedMastery.update);
        const minutes = queuedMastery.completed.reduce((sum, e) => sum + e.minutes, 0);
        if (minutes > 0)
          user.questData = filterQuestTrackersForDbPersist(
            getNewTrackers(user, [{ task: "minutes_training", increment: minutes }])
              .trackers,
            user,
          );
      }
      user.updatedAt = now;
      user.regenAt = secondsFromDate(ticks * REGEN_SECONDS, user.regenAt);

      // Ensure that the user has elements
      if (rankId >= 1 && !user.primaryElement) {
        user.primaryElement = getRandomElement(BasicElementName) ?? null;
        requiresUserRefresh = true;
        requiresProgressionRefresh = true;
      }
      if (rankId >= 2 && !user.secondaryElement) {
        const available = BasicElementName.filter((e) => e !== user.primaryElement);
        user.secondaryElement = getRandomElement(available) ?? null;
        requiresUserRefresh = true;
        requiresProgressionRefresh = true;
      }
      if (defersSettlement) {
        // The caller's claim commits the pools against the snapshot that was read.
        user.updatedAt = originalUpdatedAt;
        passiveSettlement = buildDeferredRegenSettlement({
          user,
          stored: storedPools,
          userIp,
          now,
        });
      } else {
        // Persist derived pools and quest data without overwriting village state.
        try {
          const persisted = await persistPassiveRegenToDb({
            client,
            userId,
            user,
            userIp,
            originalUpdatedAt,
            queuedTraining,
            queuedMastery: queuedMastery
              ? { ...queuedMastery, original: masteryTrainingSession }
              : null,
          });
          if (!persisted) {
            // Rebuild achievement placeholders, party projection and derived fields together.
            // Defer settlement to the next request; the winning state may have moved locations.
            settlement.hasRejectedPassiveRegen = true;
            return null;
          }
          if (user.activePetId && (queuedTraining?.totalGain ?? 0) > 0) {
            // Live companion eligibility is evaluated by SQL; the loaded pet XP bank is stale after this grant.
            // Selecting a first companion advances the guarded owner snapshot, so a missing companion grants nothing.
            user.requiresProgressionRefresh = true;
          }
        } catch (error) {
          requiresProgressionRefresh = true;
          if (queuedTrainingSnapshot) Object.assign(user, queuedTrainingSnapshot);
          // Regen is background bookkeeping and is already applied to the returned
          // in-memory user, so a database blip here must not fail the query that
          // happened to trigger it. The next request persists it instead.
          Sentry.captureException(error, {
            level: "warning",
            tags: { source: "persistPassiveRegenToDb" },
          });
        }
      }
    }
  } else if (user && activityDue) {
    // Battle, travel and hospital visits also count, without settling their passive pools.
    try {
      await updateUserActivity(client, userId, now, secondsFromDate(-300, now));
    } catch (error) {
      // Activity bookkeeping can retry on the next visit without blocking the profile.
      Sentry.captureException(error, { tags: { source: "updateUserActivity" } });
    }
  }
  if (user) {
    // Completed mastery training can unlock Energy capacity bonuses on worn gear.
    user.maxEnergy = calcMaxEnergy(user);
    const trackerUser = await hydrateQuestCollections(client, user, false, {
      catalogue: bloodlineCollectionCatalogue,
      rolledBloodlineIds: progressionRead?.rolledBloodlineIds ?? [],
      objectiveJutsus: hasDueJutsuQueue ? undefined : achievementObjectiveJutsus,
    });
    // Get the latest quest trackers
    const trackerResults = getNewTrackers(
      trackerUser,
      [{ task: "any" }],
      undefined,
      undefined,
      undefined,
      // Combat settlement owns the preloaded personal tracker until it finishes.
      user.status !== "BATTLE",
    );

    // Destructure for local usage
    const { trackers, notifications, consequences } = trackerResults;

    // Quest targets (random rolls, village-relative or authored coordinates) may sit on
    // water or obstacles of the published sector map. Check new targets and recheck those in
    // the current sector so map edits cannot strand an active mission. Published maps use the
    // shared TTL cache; unchanged targets do not trigger another tracker write. This depends
    // on the sectors rolled above, so it cannot join an earlier Promise.all.
    const targetSectors = getQuestTargetSectorsToCheck(user, trackers, true);
    if (targetSectors.length > 0) {
      const sectorMaps = await fetchPublishedSectorMaps(client, targetSectors).catch(
        (error: unknown) => {
          // Retried on the next read; the unchecked target stays usable meanwhile.
          Sentry.captureException(error, {
            level: "warning",
            tags: { source: "snapQuestTargetsToReachable" },
          });
          return null;
        },
      );
      if (sectorMaps && checkQuestTargets(user, trackers, sectorMaps)) {
        consequences.push({ type: "update_user", ids: ["location_update"] });
      }
    }

    if (consequences.length > 0) requiresUserRefresh = true;
    if (consequences.some((entry) => entry.type !== "update_user"))
      requiresProgressionRefresh = true;
    const fullTrackers = trackers;
    user.questData = filterQuestTrackersForDbPersist(trackers, user);

    // Handle any update on quest consequences
    const consequenceResult = await handleQuestConsequences(
      client,
      user,
      consequences,
      notifications,
      { claimConditions: [eq(userData.status, user.status)] },
    );
    toastMessages.push(...consequenceResult.notifications);
    if (!consequenceResult.claimed) requiresProgressionRefresh = true;

    user.questData = fullTrackers;

    // Mask response copies only: trackerResults is reused by server-side quest updates.
    const responseUser = hideInformation ? getPublicQuestUser(user) : user;
    // The full projection includes in-memory progress that the saved tracker
    // omits. Keep it, except for attempts just closed or reset by this claim.
    if (hideInformation && consequenceResult.claimed) {
      for (const { type, ids, info } of consequences) {
        if (type !== "fail_quest" && !(type === "reset_quest" && !info)) continue;
        if (type === "fail_quest") {
          responseUser.userQuests = responseUser.userQuests.filter(
            (entry) => !ids.includes(entry.questId),
          );
        }
        responseUser.questData =
          responseUser.questData?.filter((tracker) => !ids.includes(tracker.id)) ?? [];
      }
    }
    return {
      user: {
        ...responseUser,
        regeneration: regenerationAfterExpulsion ?? responseUser.regeneration,
        effectiveMasteries: effectiveMasteries(user),
      },
      settings,
      publishedAchievementIds,
      progressionQuestCandidates,
      questBootstrap,
      alertCounts,
      requiresProgressionRefresh:
        requiresProgressionRefresh ||
        toastMessages.length > 0 ||
        (!props.includeAnnouncementsInResponse &&
          Boolean(user?.unreadNotifications || user?.unreadRecruitRewards)),
      toastMessages,
      hasUnvotedPolls,
      trackerResults,
      requiresUserRefresh: requiresUserRefresh || toastMessages.length > 0,
      /** Queued jutsu levels or crafts started by this refresh */
      startedQueuedJobs: settlement.startedQueuedJobs,
      craftingItemsChanged: settlement.craftingItemsChanged,
      /** Whether a `fail_quest` objective paid authored rewards during this refresh. */
      failRewardsGranted: consequenceResult.failRewardsGranted,
      /** Whether a `fail_quest` payout inserted any inventory items during this refresh. */
      failRewardItemsGranted: consequenceResult.failRewardItemsGranted,
      /** Due regeneration left for the caller's claim under `deferPassiveSettlement`. */
      passiveSettlement,
    };
  } else {
    return {
      user,
      settings,
      publishedAchievementIds,
      progressionQuestCandidates,
      questBootstrap,
      alertCounts,
      requiresProgressionRefresh:
        requiresProgressionRefresh || toastMessages.length > 0,
      toastMessages,
      hasUnvotedPolls,
      trackerResults: null,
      requiresUserRefresh: requiresUserRefresh || toastMessages.length > 0,
      startedQueuedJobs: settlement.startedQueuedJobs,
      craftingItemsChanged: settlement.craftingItemsChanged,
    };
  }
};

/**
 * The caller's quest team invitations with their quest definitions, resolved from quest
 * revisions; a concurrent edit repeats the read with the definitions joined.
 */
const listQuestInvitations = async (client: DrizzleClient, ctx: { userId: string }) =>
  (await withQuestDefinitions(
    client,
    await listQuestPartyForGetUser(client, ctx, questRevisionRelation),
  )) ?? listQuestPartyForGetUser(client, ctx, true);

/** Project the raids listed for the user's village, as attached to the profile. */
const listVillageRaids = (
  user: Pick<NonNullable<UserWithRelations>, "villageId" | "village">,
  activeRaids: Awaited<ReturnType<typeof fetchActiveRaids>>,
  allActiveWars: Awaited<ReturnType<typeof fetchAllActiveWars>>,
  now: Date,
) => {
  // Get village-owned sectors for exclusive raid filtering
  const ownedSectorNumbers = new Set(user.village?.sectors?.map((s) => s.sector) ?? []);

  const attackerDefeatedShrineSectors = new Set(
    allActiveWars
      .filter(
        (w) =>
          w.type === "SECTOR_WAR" &&
          w.defenderShrineHp <= 0 &&
          getWarSide(w, user.villageId) === w.attackerVillageId,
      )
      .map((w) => w.sector),
  );
  return activeRaids
    .filter((raid) =>
      isRaidListedForVillage(
        raid,
        user.villageId,
        ownedSectorNumbers,
        attackerDefeatedShrineSectors,
        now,
      ),
    )
    .flatMap((raid) => {
      const raidData = getRaidObjectiveData(raid);
      return raidData
        ? [
            {
              id: raid.id,
              name: raid.name,
              description: raid.description,
              image: raid.image,
              sector: raidData.sector,
              raidType: raidData.raidType,
              raidEndsAt: raid.raidEndsAt,
            },
          ]
        : [];
    });
};

/**
 * Summarize the team-enabled quests a profile is still running: whether any is unfinished, and
 * how many await collection. Synthetic helpers keep closed receipts and advertise no payout.
 */
const summarizeTeamQuests = (
  user:
    | Pick<NonNullable<UserWithRelations>, "userQuests" | "questData" | "questPartyId">
    | undefined,
) => {
  const summary = { hasActiveTeamQuest: false, completedTeamQuests: 0 };
  for (const entry of user?.userQuests ?? []) {
    const tracker = user?.questData?.find((tracker) => tracker.id === entry.questId);
    if (!entry.quest.teamEnabled || entry.endAt || entry.completed) continue;
    if (!tracker || tracker.failed) continue;
    if (!isQuestComplete(entry.quest, tracker)) summary.hasActiveTeamQuest = true;
    else if (!isQuestPartyHelperAttempt(entry, user?.questPartyId ?? null))
      summary.completedTeamQuests += 1;
  }
  return summary;
};

/** Writes passive regen fields only while the hydrated user snapshot still matches. */
const persistPassiveRegenToDb = async ({
  client,
  userId,
  user,
  userIp,
  originalUpdatedAt,
  queuedTraining,
  queuedMastery,
}: {
  client: DrizzleClient;
  userId: string;
  user: NonNullable<UserWithRelations>;
  userIp?: string;
  originalUpdatedAt: Date;
  queuedTraining?: ReturnType<typeof settleQueuedTraining>["energy"];
  queuedMastery?:
    | (NonNullable<ReturnType<typeof settleQueuedTraining>["mastery"]> & {
        original: Pick<
          UserData,
          | "currentlyTrainingMastery"
          | "masteryTrainingStartedAt"
          | "currentlyTrainingElement"
          | "elementalTrainingStartedAt"
          | "masteryRanks"
          | "elementalMastery"
          | "bloodlineId"
          | "primaryElement"
          | "secondaryElement"
        > &
          Partial<Record<MasteryName, number>>;
      })
    | null;
}) => {
  // Persist history before appending: concurrent deletion either reads this IP or creates
  // a retained source in time for the append to preserve it before history is removed.
  if (userIp && user.lastIp !== userIp) {
    await upsertHistoricalIp(client, userId, userIp).then(() =>
      retainSanctionIps(client, userId, [userIp]),
    );
  }

  const derivedUserUpdate = buildDerivedUserRegenUpdate({
    user,
    userIp,
  });
  derivedUserUpdate.questData = filterQuestTrackersForDbPersist(
    user.questData ?? [],
    user,
  );

  if (queuedTraining) {
    derivedUserUpdate.energyQueueHead = queuedTraining.head;
    for (const stat of Object.keys(queuedTraining.gains)) {
      derivedUserUpdate[stat] = user[stat as CombatStatName];
    }
    derivedUserUpdate.experience = user.experience;
    derivedUserUpdate.petExperience = petExperienceGainSql(queuedTraining.totalGain);
  }

  if (queuedMastery) {
    Object.assign(derivedUserUpdate, queuedMastery.update);
    Object.assign(derivedUserUpdate, masteryGainUpdates(queuedMastery.gains));
    derivedUserUpdate.elementalMastery = user.elementalMastery;
  }

  // A delayed regeneration must not restore pools from before a heal or another user claim.
  // claimUserSnapshot advances updatedAt and writes the regeneration fields together.
  delete derivedUserUpdate.updatedAt;
  const claim = await claimUserSnapshot({
    client,
    userId,
    updatedAt: originalUpdatedAt,
    // Status and membership transitions can occur without advancing the snapshot timestamp.
    where: [
      eq(userData.status, user.status),
      user.villageId === null
        ? isNull(userData.villageId)
        : eq(userData.villageId, user.villageId),
      eq(userData.isOutlaw, user.isOutlaw),
      ...(queuedTraining
        ? [
            eq(userData.sector, user.sector),
            eq(userData.longitude, user.longitude),
            eq(userData.latitude, user.latitude),
            eq(userData.isBanned, user.isBanned),
            eq(userData.rank, user.rank),
          ]
        : []),
      // The settled session must still be the one that was read.
      ...(queuedMastery
        ? [
            ...MasteryNames.map((stat) =>
              eq(userData[stat], queuedMastery.original[stat] ?? 0),
            ),
            ...elementalSnapshotConditions(queuedMastery.original),
            queuedMastery.original.currentlyTrainingElement
              ? eq(
                  userData.currentlyTrainingElement,
                  queuedMastery.original.currentlyTrainingElement,
                )
              : isNull(userData.currentlyTrainingElement),
            queuedMastery.original.elementalTrainingStartedAt
              ? eq(
                  userData.elementalTrainingStartedAt,
                  queuedMastery.original.elementalTrainingStartedAt,
                )
              : isNull(userData.elementalTrainingStartedAt),
            sql`${userData.masteryRanks} = CAST(${JSON.stringify(queuedMastery.original.masteryRanks)} AS JSON)`,
            queuedMastery.original.currentlyTrainingMastery
              ? eq(
                  userData.currentlyTrainingMastery,
                  queuedMastery.original.currentlyTrainingMastery,
                )
              : isNull(userData.currentlyTrainingMastery),
            queuedMastery.original.masteryTrainingStartedAt
              ? eq(
                  userData.masteryTrainingStartedAt,
                  queuedMastery.original.masteryTrainingStartedAt,
                )
              : isNull(userData.masteryTrainingStartedAt),
          ]
        : []),
    ],
    set: derivedUserUpdate,
  });
  if (claim.success) {
    user.updatedAt = claim.claimedAt;
    const hasEnergyLogs = Boolean(queuedTraining?.completed.length);
    const hasMasteryLogs = Boolean(queuedMastery?.completed.length);
    if (hasEnergyLogs || hasMasteryLogs) {
      const writeTrainingLogs = async (flushOnError: boolean) => {
        let failed = false;
        await Promise.all([
          hasEnergyLogs && queuedTraining
            ? insertTrainingLogForPersistPassiveRegenToDb(
                client,
                queuedTraining,
                userId,
                user,
                claim,
              ).catch((error) => {
                failed = true;
                Sentry.captureException(error, {
                  tags: { source: "energyTrainingQueueLog" },
                });
              })
            : undefined,
          hasMasteryLogs && queuedMastery
            ? insertTrainingLogForPersistPassiveRegenToDb2(
                client,
                queuedMastery,
                userId,
              ).catch((error) => {
                failed = true;
                Sentry.captureException(error, {
                  tags: { source: "masteryTrainingQueueLog" },
                });
              })
            : undefined,
        ]);
        if (failed && flushOnError) await flushSafe();
      };
      // History is independent of committed gains; defer off the response path when in a request scope.
      try {
        after(() => writeTrainingLogs(true));
      } catch {
        await writeTrainingLogs(false);
      }
    }
  }
  return claim.success;
};

/** The achievements `quests.getAchievementCatalogue` publishes; see `publishedAchievementsOf`. */
export const fetchPublishedAchievements = async (client: DrizzleClient) =>
  publishedAchievementsOf(await fetchAchievementCatalogue(client));

const TUTORIAL_RELOAD =
  "The tutorial has changed since this page loaded. Reload the page to continue.";

/** Whether a tutorial step was chosen under another lesson order than the server's. */
const isOtherTutorialOrder = (fingerprint?: string) =>
  fingerprint !== undefined && fingerprint !== TUTORIAL_STEPS_FINGERPRINT;

/** A user's progress on one quest, without the static definition it belongs to. */
export type AchievementProgress = Omit<UserQuest, "quest">;

/**
 * What the tier/exam bootstrap needs before it can tell whether starting a quest is even
 * possible: every quest of those types, each carrying whether this user has a history row for it.
 *
 * Deliberately the same left join fetchUncompletedQuests itself performs — on questId and userId,
 * with `completed` selected — so the guard below can test `completed === null` and be reading the
 * identical condition rather than an argument that resembles it. Joining rather than reading the
 * two tables separately also keeps `QuestHistory.questType` out of it, which is denormalised from
 * the quest and can drift.
 *
 * fetchUpdatedUser reads the same join as a column of its profile statement
 * (`fetchProgressionProfileUser`); this standalone read serves the other callers.
 */
export const fetchQuestBootstrap = (client: DrizzleClient, userId: string) =>
  scopedRead(`questBootstrap:${userId}`, () =>
    selectQuestForFetchQuestBootstrap(client, userId),
  );

/**
 * Whether starting a quest of this type is even possible, from what fetchQuestBootstrap read.
 *
 * A strict subset of fetchUncompletedQuests' filters — quest type, level band, and that same
 * `isNull(completed)` on the join — so a `false` means that query is guaranteed to return nothing
 * and the round-trip buys nothing. Everything else it filters on (farming level, the date window,
 * quest rank, village, bloodline, sage requirements, hidden) is deliberately not checked here:
 * leaving a filter out can only let a call through that would have been skipped, never the
 * reverse. A `true` still goes to insertNextQuest, which remains the authority.
 */

/**
 * Scale an edited AI row to its level before it is saved. Changed combat stats are the
 * editor's focus weights and spread the whole AI budget; otherwise the stored experience
 * makes a save the identity at the same level and a proportional rescale on a level
 * change, and a new stats multiplier applies to the stored stats.
 */
export const scaleEditedAi = (stored: UserData, edited: UserData) => {
  const reweight = CombatStatNames.some((stat) => edited[stat] !== stored[stat]);
  if (!reweight && edited.statsMultiplier !== stored.statsMultiplier) {
    for (const stat of CombatStatNames) {
      edited[stat] = (stored[stat] / stored.statsMultiplier) * edited.statsMultiplier;
    }
  }
  scaleUserStats(edited, "ai", { reweight });
  // Keep stored HP, CP and SP within the content cap.
  clampStoredPools(edited);
};

export type UserWithRelations =
  | (UserData & {
      territoryWarBoostWindows?: import("@/libs/territoryWar").TerritoryBoostWindow[];
      /** Derived regeneration before timed bonuses, retained for pending recovery ticks. */
      regenerationWithoutTimedBuffs?: number;
      /** Persisted rate retained for status transitions without applying derived boosts twice. */
      baseRegeneration?: number;
      /** Hydration side effects require authoritative reconciliation when projecting action recovery. */
      requiresProgressionRefresh?: boolean;
      displayTitle?: string;
      dungeonsCompleted?: number;
      /** Current reservation, including a completed squad awaiting its claim. */
      activeDungeonRunId?: string | null;
      raidsCompleted?: number;
      huntingContractsCompleted?: number;
      titles?: (UserTitle & { title?: import("@/drizzle/schema").Title })[];
      raidBuffs?: TimedBuff[];
      questParty?: LoadedQuestParty | null;
      pvpBoost?: ReturnType<typeof getPvpBoost>;
      effectiveMasteries?: MasteryStatSource;
      userSkills?: NonNullable<MasterySources["userSkills"]>;
      /** Every queue entry of the user, in queue order per kind */
      queue?: UserQueue[];
      cookingJobs?: Omit<typeof userCookingJob.$inferSelect, "userId">[];
      /** Pending and active crafting services requested from this user. */
      serviceRequests?: CraftingServiceRequest[];
      bloodline?: Bloodline | null;
      sageMode?: SageMode | null;
      activeReskin?: BloodlineReskin | null;
      anbuSquad?: { name: string; id?: string; points?: number } | null;
      attributes?: { attribute: string }[];
      cosmeticSlots?: SpriteUser["cosmeticSlots"];
      clan?: Clan | null;
      items: (UserItem & {
        activeVariant?:
          | import("@/libs/characterSprites/appearance").SpriteVariant
          | null;
        item: Pick<Item, "id" | "itemType" | "maxDurability"> & Partial<Item>;
      })[];
      village?:
        | (Village & {
            structures?: ProfileVillageStructure[];
            relationshipA?: VillageAlliance[];
            relationshipB?: VillageAlliance[];
            sectors?: { sector: number }[];
          })
        | null;
      loadout?: { jutsuIds: string[] } | null;
      /** Actual equipped ownership rows, independent of saved loadout membership. */
      jutsus?: { jutsuId: string }[];
      userQuests: (UserQuest & { quest: Quest })[];
      completedQuests: {
        id: string;
        questId: string;
        completed: number;
        questType?: Quest["questType"];
        previousCompletes?: number;
      }[];
      votes?: UserVote | null;
      activeWorldWarId?: string;
      activeWars?: {
        status: string;
        id: string;
        type: string;
        attackerVillageId: string;
        defenderVillageId: string;
        sector: number;
        attackerVillage: { id: string; name: string; sector: number } | null;
        defenderVillage: { id: string; name: string; sector: number } | null;
        participants?: {
          villageId: string;
          warHealth: number;
          eliminatedAt: Date | null;
          village?: { sector: number } | null;
        }[];
        warAllies?: { villageId: string; supportVillageId: string }[];
      }[];
      shrineBattles?: {
        id: string;
        sector: number | null;
        attackerEntityId: string;
        defenderEntityId: string;
      }[];
      activeRaids?: {
        id: string;
        name: string;
        sector: number | null;
        description: string | null;
        image: string | null;
        raidEndsAt: Date | null;
        raidType: "open" | "exclusive";
      }[];
    })
  | undefined;

export type AiWithRelations = UserData & {
  jutsus: (UserJutsu & {
    jutsu: Pick<Jutsu, "id" | "name" | "target" | "range" | "method">;
  })[];
  items: (UserItem & {
    item: Pick<Item, "id" | "name" | "target" | "range" | "method">;
  })[];
};
