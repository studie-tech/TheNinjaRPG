import * as Sentry from "@sentry/nextjs";
import { eq, ne, notInArray, or, SQL, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { after } from "next/server";
import superjson from "superjson";
import { z } from "zod";
import * as mapData from "@/data/hexasphere.json";
import {
  getActionRecoveryActivity,
  getActionRecoveryUpdate,
} from "@/deltas/actionReadiness";
import {
  buildCombatStateUpdate,
  type CombatStateUpdate,
  captureCombatCacheSnapshot,
  captureCombatStateUpdate,
  getArenaHealUserUpdate,
  getAutoCombatPreferencePatch,
  getCombatAdmissionUserUpdate,
} from "@/deltas/combat";
import {
  getInvalidatedJutsuUserUpdate,
  getSelectJutsuLoadoutUserUpdate,
} from "@/deltas/jutsu";
import {
  AdjustableBasicActions,
  AutoBattleTypes,
  AutoCombatBattleTypes,
  BATTLE_ARENA_DAILY_LIMIT,
  BATTLE_ARENA_HEAL_COST,
  type BattleType,
  BattleTypes,
  type BattleUsageType,
  BossFightBattleTypes,
  COMBAT_BIOMES,
  type CombatBiome,
  CREATOR_TRIAL_FIRST_FORM,
  DEFAULT_PARTY_PLAYERS,
  DUNGEON_SOLO_PETS,
  ELEMENTAL_MASTERY_BOOST,
  ID_ACADEMY_BARRIER,
  IMG_AVATAR_DEFAULT,
  LobbyLoadoutBattleTypes,
  MAP_RESERVED_SECTORS,
  MAP_WAKE_ISLAND_SECTOR,
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
  MAX_PLAYER_LEVEL,
  ManualStartBattleTypes,
  NonActionItemTypes,
  PoolTypes,
  PvpBattleTypes,
  RANKS_RESTRICTED_FROM_PVP,
  RankedBattleTypes,
  REGEN_SECONDS,
  SPARRING_BATTLE_TYPES,
  TERRITORY_WAR_TEAM_SIZE,
  VILLAGE_PROTECTOR_AI_ID,
  VILLAGE_SYNDICATE_ID,
  WAKE_ISLAND_PVP_PROTECTION,
} from "@/drizzle/constants";
import type { VillageDutyShift } from "@/drizzle/schema";
import {
  type AiProfile,
  type AiTransformation,
  type BattleLogEntry,
  battleAction,
  battleHistory,
  type GameSetting,
  type Item,
  type Jutsu,
  type RankedLoadout,
  type TerritoryWar,
  type UserData,
  type UserQuest,
  userData,
  type Village,
  type VillageAlliance,
  type WarCamp,
} from "@/drizzle/schema";
import {
  ARENA_WAKE_CONFIRMATION_REQUIRED,
  actionStatusMessage,
} from "@/libs/actionReadiness";
import { getActivityBonuses } from "@/libs/activityBonuses";
import { getReskinnedBloodline } from "@/libs/bloodline";
import { buildBloodrightChanges } from "@/libs/bloodrightEffects";
import type { CaravanBattleState } from "@/libs/caravan";
import {
  anonymousSpriteAppearance,
  resolveSpriteAppearance,
  resolveSpriteEquipment,
  withCapturedSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { captureNpcOutfit } from "@/libs/characterSprites/npcEquipment";
import { prepareCombatLesson } from "@/libs/combat/academy";
import {
  availableUserActions,
  getActionPointCost,
  getDefaultBasicActions,
  isUntimedTurn,
  performBattleAction,
} from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import {
  defendAwayPlayer,
  findAwayDefender,
  findMissedAwayTurn,
  isDefendedWhileAway,
  setAutoCombat,
} from "@/libs/combat/awayTakeover";
import { withBossForms } from "@/libs/combat/bossFight";
import { compactBattleCatalogs } from "@/libs/combat/catalog";
import {
  COMBAT_LOBBY_SECONDS,
  COMBAT_SECONDS,
  RANKED_BLOODLINE_DAMAGE_TAG,
} from "@/libs/combat/constants";
import { type CreatorTrialState, isCreator } from "@/libs/combat/creatorTrial";
import { curriculum } from "@/libs/combat/curriculum";
import {
  consolidatePreBattleDamageModifiers,
  emptyPreBattleGearModifiers,
} from "@/libs/combat/damagePipeline";
import { createAction, settlementWrites, updateBattle } from "@/libs/combat/database";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import { advanceEncounterWave, prepareEncounterWaves } from "@/libs/combat/encounters";
import { protectionOutcome, stillInBattle } from "@/libs/combat/inBattle";
import {
  applyForcedLoadouts,
  buildQueuedTrainingLogs,
  buildStoredExtraState,
  getAttackRestriction,
  prepareVillageDutyDefender,
  projectQuestParty,
  rollStartingGroundEffects,
  settleQueuedBattleTraining,
  startingBarrier,
} from "@/libs/combat/initiation";
import { BATTLE_LOG_PAGE_SIZE } from "@/libs/combat/log";
import { maskBattle, maskStartedBattle } from "@/libs/combat/masking";
import { refreshMasteries, resetMasteriesToBase } from "@/libs/combat/mastery";
import {
  allocateBattleSpawnLocations,
  battlePlacementCause,
  fitsBattleUsage,
  supportsNpcAllies,
} from "@/libs/combat/participants";
import { addPetsToBattle, petsAllowedInBattle } from "@/libs/combat/pets";
import { createCombatPlaybackRecorder } from "@/libs/combat/playback";
import { applyEffects, checkFriendlyFire } from "@/libs/combat/process";
import { isActorPuppeted, puppetActionBlockedReason } from "@/libs/combat/puppet";
import { addQuestStartingEffects } from "@/libs/combat/questEffects";
import { filterCombatQuests } from "@/libs/combat/quests";
import {
  type BattleReplayAction,
  captureBattleReplay,
  captureBattleReplayAction,
  createBattleReplayRecorder,
} from "@/libs/combat/replay";
import { calcBattleResult } from "@/libs/combat/settlement";
import { applyEnemySkillEffectsToTargets } from "@/libs/combat/skillEffects";
import {
  replaceLoadoutParticipant,
  summonActionBlockedReason,
} from "@/libs/combat/summon";
import { realizePassiveEffect } from "@/libs/combat/tags";
import { alignBattle, getTurnControl } from "@/libs/combat/turn";
import { fitFirstFightHealth } from "@/libs/combat/tutorialFirstFight";
import { placeTutorialOpponentsNearby } from "@/libs/combat/tutorialPlacement";
import type {
  ActionEffect,
  BattleUserItem,
  BattleUserJutsu,
  BattleUserState,
  BattleWar,
  CombatQueryUser,
  CombatQueryVillage,
  CompleteBattle,
  CypherBossInput,
  ExtraState,
  GroundEffect,
  ProcessedItem,
  ProcessingBattleUser,
  ReturnedBattle,
  UserEffect,
} from "@/libs/combat/types";
import {
  createEmptyExtraState,
  getBattleClaimIds,
  getBattleGrid,
  getBattleSize,
  getEffectiveMaxPool,
  getHighestGenerals,
  getItemCombatLevel,
  getPoolKeys,
  inertUserItemColumns,
  mergeExtraState,
  reconcileLobbyPools,
  rollInitiative,
  syncPoolAdjustments,
} from "@/libs/combat/util";
import type { CoopEncounter } from "@/libs/coop";
import { dungeonBattleOutcome, dungeonRequirements } from "@/libs/dungeon";
import { activeTrainedElement } from "@/libs/elementalMastery";
import { fortifiedEffects } from "@/libs/fortify";
import { capturePreparedHealingStacks } from "@/libs/itemHealing";
import {
  buildJutsuEquipCaps,
  compareByLoadoutOrder,
  computeJutsuLoadoutCapAssignments,
} from "@/libs/jutsu";
import { battleJutsuGateFailure, calcJutsuEquipLimit } from "@/libs/jutsuRequirements";
import { resolveSelectableLoadout } from "@/libs/loadout";
import { effectiveMasteries, isWornGear, isWornGearDisabled } from "@/libs/mastery";
import {
  areWarObjectivesRevealed,
  findShrineAttackWar,
  getWarObjectives,
  getWarRelationship,
  getWarSide,
  isObjectiveWarActive,
  isWarMercenary,
  isWorldWar,
} from "@/libs/objectiveWar";
import { canUsePet } from "@/libs/pets/progression";
import {
  calcActiveUserRegen,
  calcCP,
  calcHP,
  calcLevelRequirements,
  calcMaxEnergy,
  calcSP,
  capUserStats,
  getEffectiveLevel,
  manuallyAssignUserStats,
  scaleUserStats,
} from "@/libs/profile";
import { getServerPusher, updateUserOnMap } from "@/libs/pusher";
import { getPvpBoost } from "@/libs/pvpExperience";
import type { QuestConsequence } from "@/libs/quest";
import {
  controlShownQuestLocationInformation,
  includeTrainingAchievements,
  mockAchievementHistoryEntries,
} from "@/libs/quest/projection";
import { hasPendingRouteChoice } from "@/libs/quest/routeChoice";
import {
  getIsolatedPyramid,
  getQuestEntryRequirements,
  isBetweenPyramidBattles,
} from "@/libs/questRun";
import { hasTrainingInProgress } from "@/libs/queue";
import { resolveNpcOutfit } from "@/libs/rendering/world3d/actorAppearance";
import { getSectorTile } from "@/libs/sector-map/validation";
import type { GlobalMapData } from "@/libs/sector-map/world-types";
import { hasRequiredSkill } from "@/libs/skillRequirements";
import { snapshotSpriteAnimations } from "@/libs/spriteAnimations";
import { isUserCurrentlyStealthed, rollStealthKeep } from "@/libs/stealth";
import { getTerritoryCompetitor } from "@/libs/territoryWar";
import {
  getTimedRegenerationGain,
  getTimedRegenerationPeriods,
} from "@/libs/timedBuffs";
import { regenerationBuffs, titleCombatTag } from "@/libs/titles";
import { isActiveEventEntrant } from "@/libs/tournament/events";
import { getBiomeFromTileType } from "@/libs/travel";
import { isTutorialGuidedBattle } from "@/libs/tutorial";
import { listAiTransformations } from "@/queries/ai";
import {
  listBattleBloodrightJutsus,
  listBloodrightJutsuIdentities,
} from "@/queries/bloodright";
import {
  buildQueuedTrainingClaim,
  deleteBattleActionsByBattleId,
  deleteBattleById,
  deleteBattleHistoryByBattleId,
  executeResultsForListOngoingBattles,
  fetchAiProfilesForUpdateCombatLoadout,
  fetchBattle,
  fetchBattleEssentials,
  findBattleHistoryForGetBattleHistoryEntry,
  findQuestForInitiateBattle,
  findUserDataForStartArenaBattle,
  findUserDataForStartArenaBattleActor,
  insertBattleForCreateBattle,
  insertBattleHistoryForCreateBattle,
  insertTrainingLogForInitiateBattle,
  listBattleActionForGetBattleEntries,
  listBattleHistoryForGetBattleHistory,
  listBattleReplay,
  listJutsuForInitiateBattle2,
  listJutsuForInitiateBattle3,
  listRaidParticipationForInitiateBattle,
  listTournamentForInitiateBattle,
  listUserDataForInitiateBattle,
  listUserDataForProcessUsersForBattle,
  listUserDataForQueryBattleUsers,
  listUserDataForStartShrineBattle,
  listUserItemForInitiateBattle,
  listUserPetForInitiateBattle,
  selectBattleHistoryForGetGraph,
  selectBattleHistoryForInitiateBattle,
  selectDistinctBattleHistoryForGetGraph,
  selectWarCypherHuntForInitiateBattle,
  updateBattleForIAmHere,
  updateBattleForToggleAutoCombat,
  updateBattleForUpdateCombatLoadout,
  updateHuntingSessionForInitiateBattle,
  updateKageDefendedChallengesForInitiateBattle,
  updateTournamentMatchForCreateBattle,
  updateUserDataForBattleArenaHeal,
  updateUserDataForCreateBattle,
  updateUserDataForInitiateBattle,
  updateUserDataForRememberPreference,
  updateUserJutsuForUpdateCombatLoadout,
  updateVillageForInitiateBattle,
} from "@/queries/combat";
import { nextSnapshotSql } from "@/queries/concurrency";
import { fetchItemLoadouts, listItemsByIds } from "@/queries/item";
import {
  fetchBloodlineJutsuReskins,
  fetchJutsuLoadouts,
  listJutsuByIds,
  selectInjectableJutsuRevisions,
} from "@/queries/jutsu";
import { selectProtectedMinigameUsers } from "@/queries/minigame";
import { fetchAllGameSettings } from "@/queries/profile";
import { listCarriedQuestItems, listVisibleRaidQuests } from "@/queries/quests";
import { findSectorWithVillage } from "@/queries/shrine";
import { fetchUserSkills } from "@/queries/skillTree";
import { fetchActiveTerritoryWar } from "@/queries/territoryWar";
import { fetchUserSectorVillageAccess } from "@/queries/village";
import {
  claimVillageDutyPatrol,
  fetchVillageDutyHome,
  listVillageDutyRoster,
  listVillageDutyVisitors,
  releaseVillageDutyPatrol,
} from "@/queries/villageDuty";
import { fetchActiveWarsForShrine } from "@/routers/war";
import {
  fetchUserItemsWithVariants,
  selectItemLoadout,
} from "@/server/api/routers/item";
import { fetchUserJutsus, selectJutsuLoadout } from "@/server/api/routers/jutsu";
import {
  createTRPCRouter,
  deferredRatelimitMiddleware,
  errorResponse,
  protectedProcedure,
  ratelimitMiddleware,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  type ActionReadiness,
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { commitBattleAdmission, runBattleWrites } from "@/server/utils/battleAdmission";
import {
  assertBattleViewable,
  privateBattlesHiddenFrom,
} from "@/server/utils/battleSpectating";
import { fetchAchievementCatalogue } from "@/server/utils/caches/achievementCatalogue";
import { fetchBattlefieldAssets } from "@/server/utils/caches/battlefieldAssets";
import { jutsuDefinitions } from "@/server/utils/caches/jutsuDefinitions";
import { announcePvpBattle } from "@/server/utils/challengeMatch";
import { combatCompletionStore } from "@/server/utils/combatCompletion";
import { settleCookingExperience } from "@/server/utils/cooking";
import {
  commitDungeonEntryBattle,
  fetchDungeonEntryData,
  getDungeonEntryCharges,
} from "@/server/utils/dungeonEntry";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import { notifyBattleDefenders } from "@/server/utils/push/combat";
import { recordOpening } from "@/server/utils/pvpArchive/snapshot";
import {
  commitQuestEntryBattle,
  getQuestEntryCharges,
} from "@/server/utils/questEntry";
import { fetchSanninRankedPlayers } from "@/server/utils/ranked";
import { fetchPublishedSectorMap } from "@/server/utils/sectorMap";
import { flushSafe } from "@/server/utils/sentry";
import { hasDueTimedJob, settleDueTimedQueues } from "@/server/utils/userQueue";
import {
  ensureVillageDutyShift,
  isVillageDutyIntruder,
  prepareVillageDutyEncounter,
  villageDutyActorId,
} from "@/server/utils/villageDuty";
import { findRelationship } from "@/utils/alliance";
import { getKageEligibility } from "@/utils/kage";
import { fedItemLoadouts, fedJutsuLoadouts } from "@/utils/paypal";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import {
  getResourceSiloWindow,
  regenTicksSince,
  secondsFromNow,
  secondsPassed,
} from "@/utils/time";
import { canAccessStructure, type StructureAccessVillage } from "@/utils/village";
import type { BaseServerResponse } from "@/validators/base";
import {
  type AssignableUserStats,
  IncreaseDamageGivenTag,
  isActivityBonus,
  statSchema,
  type ZodAllTags,
} from "@/validators/combat";
import type { HuntingBattleState } from "@/validators/hunting";
import type { JutsuEquipLimit } from "@/validators/jutsuEquipLimit";
import { dateInputSchema } from "@/validators/misc";
import type { CombatLesson } from "@/validators/objectives";
import {
  sectorIdSchema,
  sectorLatitudeSchema,
  sectorLongitudeSchema,
} from "@/validators/travel";
import type {
  UserCachePatch,
  UserDelta,
  UserDeltaResponse,
} from "@/validators/userCache";
import {
  battleStartResponseSchema,
  userDeltaResponseSchema,
} from "@/validators/userCache";
import { fetchUpdatedUser } from "./profile";

// Pusher instance
const pusher = getServerPusher();

export const combatRouter = createTRPCRouter({
  getBattle: protectedProcedure
    .meta({ mcp: { description: "Get current battle state" } })
    .input(z.object({ battleId: z.string().optional().nullable() }))
    .query(async ({ ctx, input }) => {
      // No battle ID
      if (!input.battleId) {
        return { battle: null, result: null };
      }

      // Rounds this poll has acted in
      const actionRounds: number[] = [];

      // Re-read and retry when another request claimed the battle version first
      let attempts = 0;
      while (true) {
        // Increment attempts
        attempts += 1;

        // Distinguish between public and non-public user state
        const userBattle = await fetchBattle(ctx.drizzle, input.battleId);
        if (!userBattle) {
          return (
            (await combatCompletionStore().recover(ctx.userId, input.battleId)) ?? {
              battle: null,
              result: null,
            }
          );
        }
        // Fighters poll their own battle; anyone else is a spectator.
        if (
          attempts === 1 &&
          (userBattle.extraState.privateWarCampUserId ||
            SPARRING_BATTLE_TYPES.includes(userBattle.battleType)) &&
          !userBattle.usersState.some(
            (u) => u.userId === ctx.userId || u.controllerId === ctx.userId,
          )
        ) {
          await assertBattleViewable(
            ctx.drizzle,
            ctx.userId,
            userBattle.id,
            userBattle.extraState.privateWarCampUserId,
          );
        }
        if (isProtectionSpectator(userBattle, ctx.userId)) {
          return { battle: maskBattle(userBattle, ctx.userId), result: null };
        }
        const replay = createBattleReplayRecorder(userBattle);
        const stateBaseline = captureCombatStateUpdate(userBattle);
        const fetchedWave = userBattle.extraState.encounter?.wave;

        const spawnedWave = advanceEncounterWave(
          userBattle,
          !!dungeonBattleOutcome(userBattle),
        );
        // Current state of battle
        const actId = userBattle.activeUserId;
        const activeUser = userBattle.usersState.find((u) => u.userId === actId);
        const hadActivity = userBattle.updatedAt > userBattle.roundStartAt;

        // An attacked player who never showed up is defended by their AI
        const awayDefense = defendAwayPlayer(userBattle, Date.now());

        // Update the battle to the correct activeUserId & round. Default to current user
        const fetchedVersion = userBattle.version;
        const fetchedUpdatedAt = userBattle.updatedAt;
        const {
          progressRound,
          changedActor,
          changedController,
          actionRound,
          expiredEffects,
          freedPuppets,
          idleEffects,
        } = alignBattle(
          userBattle,
          actionRounds,
          ctx.userId,
          !hadActivity ? activeUser?.userId : null,
        );
        const freedPuppetEffects: ActionEffect[] = freedPuppets.map(
          ({ targetUsername, creatorUsername }) => ({
            txt: `${targetUsername} breaks free from ${creatorUsername}'s puppet control!`,
            color: "red",
          }),
        );
        const stateChanged =
          changedActor ||
          changedController ||
          freedPuppets.length > 0 ||
          spawnedWave ||
          !!awayDefense;
        if (stateChanged) userBattle.version = userBattle.version + 1;
        advanceEncounterWave(userBattle, !!dungeonBattleOutcome(userBattle));

        if (!actionRounds.includes(actionRound)) {
          actionRounds.push(actionRound);
        }

        // Calculate if the battle is over for this user, and if so update user DB
        let result = calcBattleResult(
          userBattle,
          ctx.userId,
          userBattle.extraState.settings,
        );

        // The state this poll actually settles on. applyEffects hands back a
        // clone rather than mutating in place, so everything downstream of it
        // -- the result, the reward writes, the response -- has to read from
        // that clone or it disagrees with what was just persisted.
        let settledBattle = userBattle;

        const battleOver = result && result.friendsLeft + result.targetsLeft === 0;
        // A settlement-only poll must persist leftBattle without ticking effects again.
        const shouldTickEffects = battleOver || progressRound || changedActor;
        const appliedEffects = [...expiredEffects, ...freedPuppetEffects];
        let description = "";
        let idleUserId: string | undefined;
        if (shouldTickEffects && !hadActivity && actId && activeUser) {
          // Defense turns tick inside alignBattle, before wave and result checks.
          let actionEffects = idleEffects;
          if (actionEffects === undefined) {
            const tick = applyEffects(userBattle, actId);
            settledBattle = tick.newBattle;
            actionEffects = tick.actionEffects;
            // Lingering damage can finish the last opponent or open the next wave.
            advanceEncounterWave(settledBattle, !!dungeonBattleOutcome(settledBattle));
            result ??= calcBattleResult(
              settledBattle,
              ctx.userId,
              settledBattle.extraState.settings,
            );
          }

          // Remove expired ground effects after applyEffects has processed them
          // This ensures summon despawning logic runs before effects are removed
          settledBattle.groundEffects = settledBattle.groundEffects.filter((e) => {
            if (e.rounds !== undefined && e.rounds <= 0) {
              if (e.type === "visual" && actionRounds.includes(e.createdRound)) {
                return true;
              } else {
                return false; // Remove expired effects
              }
            }
            return true; // Keep active effects
          });

          appliedEffects.push(...actionEffects);
          description = `${activeUser.username} stands and does nothing. `;
          idleUserId = activeUser.userId;
        } else if (appliedEffects.length || changedController) {
          description =
            changedController && activeUser
              ? `Puppet control of ${activeUser.username} timed out.`
              : "Battlefield effects expire.";
        }

        // Expiry, idle damage and away defense share one history key per version.
        const defended =
          awayDefense?.takenOver ?? (result ? null : awayDefense?.missed);
        if (defended) {
          const notice = awayDefense?.takenOver
            ? `${defended.username} has not moved, so their AI takes over.`
            : `${defended.username}'s turn ran out, so it starts again.`;
          description = description ? `${description.trim()} ${notice}` : notice;
        }
        const history: Parameters<typeof createAction>[2] = [];
        if (description)
          history.push({
            battleRound: actionRound,
            appliedEffects,
            replay: replay.record(settledBattle, fetchedVersion),
            description,
            battleVersion: fetchedVersion,
            actionId: defended ? "takeover" : "wait",
            userId: defended?.userId ?? idleUserId,
          });

        const shouldSave = stateChanged || result || progressRound;
        // alignBattle stamps every poll. Preserve the actor's real activity on
        // settlement-only saves and on protection reads so both server and driver
        // recognize an idle turn by updatedAt <= roundStartAt.
        if (
          (shouldSave || settledBattle.extraState.protection) &&
          !shouldTickEffects &&
          !changedController
        )
          settledBattle.updatedAt = fetchedUpdatedAt;
        if (shouldSave) {
          if (!history.length && settledBattle.extraState.replayVersion !== undefined)
            history.push({
              battleRound: actionRound,
              battleVersion: fetchedVersion,
              appliedEffects: [],
              description: "Battlefield advances.",
              replay: replay.record(settledBattle, fetchedVersion),
            });
          runAfterResponse(() => combatCompletionStore().expect(settledBattle, result));
          const claim = await updateBattle(
            ctx.drizzle,
            result,
            ctx.userId,
            settledBattle,
            fetchedVersion,
            pusher,
            fetchedWave,
          );
          if (!claim && attempts < 3) continue;
          if (!claim) throw new Error("Battle version changed");
          const { finishBattle } = claim;
          replay.finish(settledBattle, claim.battleOver);
          const [logEntries] = await Promise.all([
            createAction(ctx.drizzle, settledBattle, history),
            finishBattle(),
            ...settlementWrites(
              ctx.drizzle,
              pusher,
              settledBattle,
              result,
              ctx.userId,
              claim.battleOver,
            ),
          ]);
          // Announce committed logs and settlement-only results so observers can
          // refresh both the action history and each fighter's recorded outcome.
          if (history.length || result) {
            notifyBattleLogs(
              pusher,
              settledBattle,
              logEntries,
              !!result,
              result ? undefined : buildCombatStateUpdate(stateBaseline, settledBattle),
            );
          }
        }

        // Hide private state of non-session user
        const newMaskedBattle = maskBattle(settledBattle, ctx.userId);

        // Cache only the settled, viewer-masked response; recovery never reruns reward writes.
        // The receipt is display-only and recovery polls for it, so it is stored after responding.
        after(() => combatCompletionStore().save(ctx.userId, newMaskedBattle, result));

        // Return the new battle + result state if applicable
        return { battle: newMaskedBattle, result: result };
      }
    }),
  getBattleReplay: protectedProcedure
    .input(
      z.object({ battleId: z.string(), cursor: z.number().int().min(-2).nullish() }),
    )
    .query(async ({ ctx, input }) => {
      const [entries] = await Promise.all([
        listBattleReplay(ctx.drizzle, input.battleId, input.cursor ?? -2),
        assertBattleViewable(ctx.drizzle, ctx.userId, input.battleId),
      ]);
      const hasMore = entries.length > 100;
      const page = entries.slice(0, 100);
      return {
        entries: page.map(({ actionImage, ...entry }) => ({
          ...entry,
          ...(actionImage ? { actionImage } : {}),
        })),
        nextCursor: hasMore ? page.at(-1)?.battleVersion : undefined,
      };
    }),
  getBattleEntries: protectedProcedure
    .meta({ mcp: { description: "Get battle action log entries" } })
    .input(
      z.object({
        battleId: z.string(),
        // Client cache keys only: a new battle version or the arrival of the result
        // re-reads the settled log.
        refreshKey: z.number().optional(),
        checkBattle: z.boolean().optional(),
        limit: z.number().optional(),
        offset: z.number().optional(),
        // Filter: "all" = no filter, "user" = only current user, "opponents" = exclude current user
        userFilter: z.enum(["all", "user", "opponents"]).optional(),
        // Whether to include basic actions (move, wait, etc.) in results
        showBasicActions: z.boolean().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const limit = input.limit ?? BATTLE_LOG_PAGE_SIZE;
      const filter = input.userFilter ?? "all";
      const showBasicActions = input.showBasicActions ?? true;

      // Basic action IDs to filter out when showBasicActions is false
      const basicActionIds = [...AdjustableBasicActions, "flee", "wait"];

      // Build where conditions
      const conditions = [
        eq(battleAction.battleId, input.battleId),
        ne(battleAction.actionId, "start"),
      ];
      if (filter === "user") {
        conditions.push(eq(battleAction.userId, ctx.userId));
      } else if (filter === "opponents") {
        conditions.push(ne(battleAction.userId, ctx.userId));
      }
      if (!showBasicActions) {
        conditions.push(notInArray(battleAction.actionId, basicActionIds));
      }

      const [entries] = await Promise.all([
        listBattleActionForGetBattleEntries(ctx.drizzle, limit, input, conditions),
        assertBattleViewable(ctx.drizzle, ctx.userId, input.battleId),
      ]);
      return entries;
    }),
  getGraph: protectedProcedure
    .meta({ mcp: { description: "Get battle history graph data" } })
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      const isDirectFight = or(
        eq(battleHistory.attackedId, input.userId),
        eq(battleHistory.defenderId, input.userId),
      );
      // Every direct opponent can expose a top second-hop edge, even when their
      // own edge is below the display limit. Fetch the complete set as IDs only.
      const neighbors = await selectDistinctBattleHistoryForGetGraph(
        ctx.drizzle,
        input,
        isDirectFight,
      );
      if (neighbors.length === 0) return [];
      // Constant ID ranges let MySQL use the participant indexes rather than
      // scanning unrelated history for membership in a subquery.
      const userIds = [
        ...new Set([input.userId, ...neighbors.map((row) => row.userId)]),
      ];
      return await selectBattleHistoryForGetGraph(ctx.drizzle, userIds, isDirectFight);
    }),
  getBattleHistoryEntry: protectedProcedure
    .meta({ mcp: { description: "Get specific battle history entry" } })
    .input(z.object({ battleId: z.string() }))
    .query(async ({ ctx, input }) => {
      // The fighters and results of a private battle are as private as its log.
      const [result] = await Promise.all([
        findBattleHistoryForGetBattleHistoryEntry(ctx.drizzle, input),
        assertBattleViewable(ctx.drizzle, ctx.userId, input.battleId),
      ]);
      return result ?? null;
    }),
  getBattleHistory: protectedProcedure
    .meta({ mcp: { description: "Get user battle history" } })
    .input(
      z.object({
        userId: z.string().optional(),
        secondsBack: z.number().nonnegative().optional(),
        combatTypes: z.array(z.enum(BattleTypes)).optional(),
        limit: z.number().int().min(1).max(100).default(20),
        cursor: z
          .object({ createdAt: dateInputSchema, id: z.number().int().positive() })
          .nullish(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const userId = input.userId || ctx.userId;
      const mayIncludePrivateBattles =
        !input.combatTypes ||
        input.combatTypes.some(
          (type) => type === "SHRINE_WAR" || SPARRING_BATTLE_TYPES.includes(type),
        );
      // Only re-read with spectator filters when the page or its lookahead may hide a fight.
      const [viewerId, unfiltered] = await Promise.all([
        mayIncludePrivateBattles
          ? privateBattlesHiddenFrom(ctx.drizzle, ctx.userId, userId)
          : undefined,
        listBattleHistoryForGetBattleHistory(ctx.drizzle, userId, input),
      ]);
      const needsFiltering =
        viewerId &&
        unfiltered.some(
          (row) =>
            row.privateWarCamp ||
            !row.battleType ||
            SPARRING_BATTLE_TYPES.includes(row.battleType),
        );
      const results = needsFiltering
        ? await listBattleHistoryForGetBattleHistory(
            ctx.drizzle,
            userId,
            input,
            viewerId,
          )
        : unfiltered;
      const hasMore = results.length > input.limit;
      // Each row's result is the listed player's own.
      const data = results.slice(0, input.limit).map((row) => ({
        ...row,
        outcome:
          row.attackedId === userId
            ? row.attackerOutcome
            : row.defenderId === userId
              ? row.defenderOutcome
              : null,
      }));
      const last = data.at(-1);
      return {
        data,
        nextCursor:
          hasMore && last ? { createdAt: last.createdAt, id: last.id } : undefined,
      };
    }),

  performAction: protectedProcedure
    .meta({
      mcp: {
        description:
          "Perform action in battle. Omit actionId to play a pending AI turn",
      },
    })
    .use(deferredRatelimitMiddleware)
    .input(
      z.object({
        battleId: z.string(),
        actionId: z.string().optional(),
        userItemId: z.string().optional(),
        longitude: z.number().optional(),
        latitude: z.number().optional(),
        version: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe(
            "Battle version from getBattle; required when actionId is provided",
          ),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Short-form
      const suid = ctx.userId;
      const db = ctx.drizzle;
      const actionRounds: number[] = [];

      // Fetch battle from database
      const [battle] = await Promise.all([
        fetchBattle(db, input.battleId),
        ctx.waitForRateLimit(),
      ]);
      if (!battle) {
        // A terminal recovery response reuses this action request; it performs no game processing or writes.
        const completed = await combatCompletionStore().recover(suid, input.battleId);
        return completed
          ? {
              updateClient: true,
              battleUpdate: completed.battle,
              result: completed.result,
              logEntries: [],
              updatedQuestIds: [],
            }
          : { updateClient: true };
      }
      // Actionless polls can drive AI turns and return playback.
      if (
        (battle.extraState.privateWarCampUserId &&
          battle.extraState.privateWarCampUserId !== suid) ||
        isProtectionSpectator(battle, suid)
      ) {
        return { updateClient: false, notification: "You are not in this battle" };
      }
      // Manual choices belong to the displayed snapshot, including requests from older tabs.
      if (input.actionId !== undefined && input.version !== battle.version) {
        return {
          updateClient: true,
          notification:
            input.version === undefined
              ? "Reload the page before choosing a battle action."
              : "Battle state changed. Choose your action again.",
        };
      }
      const replay = createBattleReplayRecorder(battle);
      const stateBaseline = captureCombatStateUpdate(battle);
      const fetchedWave = battle.extraState.encounter?.wave;
      advanceEncounterWave(battle, !!dungeonBattleOutcome(battle));
      // Create the grid for the battle
      const grid = getBattleGrid(1, battle);

      // An away player's turn must not time out here: getBattle records their defense first
      const now = Date.now();
      const awayDefender = findAwayDefender(battle, now);
      const isBackInTime =
        awayDefender?.userId === suid &&
        input.actionId !== undefined &&
        now < battle.roundStartAt.getTime() + COMBAT_SECONDS * 1000;
      if ((awayDefender && !isBackInTime) || findMissedAwayTurn(battle, now)) {
        return {
          updateClient: true,
          ...(input.actionId !== undefined && {
            notification: "Battle state changed. Choose your action again.",
          }),
        };
      }

      // Instantiate new state variables
      const history: Parameters<typeof createAction>[2] = [];

      // Actionless updates mutate the fetched object in place; retain its version for CAS.
      const fetchedVersion = battle.version;
      const originalRound = battle.round;
      const originalActiveUserId = battle.activeUserId;

      // Battle state to update during inner loop
      let newBattle: CompleteBattle = battle;
      let actionPerformed = false;
      let nActions = 0;
      const playback = createCombatPlaybackRecorder(battle);

      // INNER LOOP: Keep updating battle state until all actions have been performed
      while (true) {
        // Update the battle to the correct activeUserId & round. Default to current user
        const idleActorId =
          newBattle.updatedAt > newBattle.roundStartAt ? null : newBattle.activeUserId;
        const beforeAction = alignBattle(
          newBattle,
          actionRounds,
          suid,
          actionPerformed ? idleActorId : null,
        );
        const {
          actor,
          actionRound,
          changedController: alignChangedBefore,
        } = beforeAction;
        // Record all rounds for this endpoint call
        if (!actionRounds.includes(actionRound)) {
          actionRounds.push(actionRound);
        }

        // A skipped turn can kill a protected ally before the next actor moves.
        // Leave it to getBattle only if the stored snapshot still matches.
        const protectionEnded = !!protectionOutcome(newBattle);
        const settleProtectionTurn =
          protectionEnded ||
          (!!newBattle.extraState.protection &&
            !!idleActorId &&
            (beforeAction.changedActor || beforeAction.progressRound));
        if (settleProtectionTurn && !actionPerformed) return { updateClient: true };

        // Manual input belongs to the controller, including for piloted summons and puppets.
        const control = getTurnControl(actor, suid, newBattle);
        const wasPuppetedBefore = isActorPuppeted(newBattle, actor.userId);
        const isAITurn =
          !!battle.extraState.tournamentAiOnly ||
          !!battle.extraState.kageMatch?.ai ||
          control.isAITurn;
        // Skipping a stunned AI mid-batch can hand control to any player.
        // Save the batch and leave that turn for a fresh request.
        const needsPlayerInput = !actionPerformed && !settleProtectionTurn && !isAITurn;
        if (needsPlayerInput && !control.isUserTurn) {
          if (alignChangedBefore) {
            return {
              updateClient: true,
              battleUpdate: maskBattle(newBattle, suid),
              result: null,
              logEntries: [],
              updatedQuestIds: [],
            };
          }
          // Recover a missed handoff or let getBattle commit a skipped opponent's turn.
          if (
            input.actionId === undefined &&
            (beforeAction.changedActor ||
              (input.version !== undefined && input.version < fetchedVersion))
          )
            return { updateClient: true };
          return { notification: `Not your turn. Wait for ${actor.username}` };
        }

        // If userId, actionID, and position specified, perform user action
        const battleDescriptions: string[] = [];
        const actionEffects: ActionEffect[] = [...beforeAction.expiredEffects];
        let performedActionId: string | undefined;
        let idleUserId: string | undefined;
        let replayAction: BattleReplayAction | undefined;
        let isAiTurnOver = false;
        if (settleProtectionTurn) {
          const skipped = newBattle.usersState.find((u) => u.userId === idleActorId);
          if (skipped && beforeAction.idleEffects) {
            actionEffects.push(...beforeAction.idleEffects);
            battleDescriptions.push(`${skipped.username} stands and does nothing.`);
            idleUserId = skipped.userId;
          }
        } else if (
          needsPlayerInput &&
          input.longitude !== undefined &&
          input.latitude !== undefined &&
          input.actionId
        ) {
          /* PERFORM USER ACTION */
          // Build the action list for the acting entity: on a piloted-summon turn
          // that is the summon's own jutsu set; on the player's own turn actor.userId
          // equals suid, so behaviour is unchanged.
          const actions = availableUserActions(newBattle, actor.userId, true, true);
          const action = actions.find(
            (a) => a.id === input.actionId && a.userItemId === input.userItemId,
          );
          if (!action)
            return { notification: `Action not valid anymore. Try something else` };
          performedActionId = action.id;
          replayAction = captureBattleReplayAction(
            action,
            getActionPointCost(actor.userId, newBattle, action),
            actor.hidden,
          );
          if (AutoBattleTypes.includes(battle.battleType)) {
            throw serverError("FORBIDDEN", `Cheater`);
          }
          // Refuse a capped summon BEFORE performBattleAction, which spends
          // chakra/stamina/AP inside insertAction, so a blocked cast is free.
          const summonBlocked = summonActionBlockedReason(
            action,
            actor,
            newBattle.usersState,
          );
          if (summonBlocked) {
            return { updateClient: false, notification: summonBlocked };
          }
          const puppetBlocked = puppetActionBlockedReason(action, actor, newBattle);
          if (puppetBlocked) {
            return { updateClient: false, notification: puppetBlocked };
          }
          try {
            const newState = performBattleAction({
              battle: newBattle,
              action,
              grid,
              actorId: actor.userId,
              longitude: input.longitude,
              latitude: input.latitude,
            });
            newBattle = newState.newBattle;
            actionPerformed = true;
            actionEffects.push(...newState.actionEffects);
            battleDescriptions.push(action.battleDescription);
            const player = newBattle.usersState.find((u) => u.userId === suid);
            if (player) player.isPresent = true;
          } catch (error) {
            let notification = "Unknown Error";
            if (error instanceof Error) notification = error.message;
            return { updateClient: false, notification };
          }
        } else if (isAITurn) {
          /* PERFORM AI ACTION */
          const isOverdue =
            secondsPassed(newBattle.roundStartAt, 0, false) >= COMBAT_SECONDS;
          let repeatedFreeAction = false;
          try {
            const aiState = performAIaction(newBattle, grid, actor.userId);
            newBattle = aiState.nextBattle;
            actionEffects.push(...aiState.nextActionEffects);
            battleDescriptions.push(...aiState.aiDescriptions);
            performedActionId = aiState.nextActionId;
            repeatedFreeAction = aiState.repeatedFreeAction;
            replayAction = aiState.replayAction;
          } catch (error) {
            let notification = "Unknown Error";
            if (error instanceof Error) notification = error.message;
            // Steps and turn changes of this request are still saved. That also
            // starts the clock of the failing AI's turn, so the turn can run out.
            const hasProgress =
              history.length > 0 ||
              newBattle.round !== originalRound ||
              newBattle.activeUserId !== originalActiveUserId;
            if (!isOverdue && !hasProgress)
              return { updateClient: false, notification };
            console.error("AI turn failed:", error);
          }
          if (isOverdue) {
            if (!battleDescriptions.length) {
              const idle = applyEffects(newBattle, actor.userId);
              newBattle = idle.newBattle;
              actionEffects.push(...idle.actionEffects);
              battleDescriptions.push(`${actor.username} stands and does nothing`);
              idleUserId = actor.userId;
            }
            // A free opener can lead to a different combo step or exhaust a pool.
            // Stop only an actual repeat in this round, even across playback requests.
            isAiTurnOver = !performedActionId || repeatedFreeAction;
          }
          // An idle AI before its deadline must preserve any earlier action in this batch.
          actionPerformed ||= battleDescriptions.length > 0;
        }

        if (
          performedActionId &&
          newBattle.extraState.dungeon &&
          !actor.isAi &&
          !actor.isSummon
        )
          newBattle.extraState.dungeon.lastActionRound[actor.userId] = actionRound;
        // If no description, means no actions, just return now
        let description = battleDescriptions.join(". ");
        if (!description && actionPerformed && history.length === 0) {
          return { updateClient: false, notification: "No battle description" };
        }

        // Reset the turn deadline before post-action alignment when the puppet phase
        // just ended, so a late release cannot expire the victim's remaining turn.
        const releasedActor = newBattle.usersState.find(
          (u) => u.userId === actor.userId,
        );
        if (
          wasPuppetedBefore &&
          !isActorPuppeted(newBattle, actor.userId) &&
          releasedActor &&
          stillInBattle(releasedActor)
        ) {
          newBattle.roundStartAt = new Date();
        }

        // Check if everybody finished their action, and if so, fast-forward the battle
        // (alignBattle removes masterless summons and orphaned puppets before picking the next actor)
        const {
          actor: newActor,
          progressRound,
          changedController: alignChangedController,
          orphanedSummons,
          freedPuppets,
          expiredEffects,
        } = settleProtectionTurn
          ? beforeAction
          : alignBattle(newBattle, actionRounds, suid, null, isAiTurnOver);
        if (!settleProtectionTurn) actionEffects.push(...expiredEffects);
        // Tell players why a summon left the field, rather than having it
        // silently disappear once its summoner is dead/fled/gone.
        orphanedSummons.forEach((username) => {
          actionEffects.push({
            txt: `${username} vanishes without its summoner!`,
            color: "red",
          });
        });
        freedPuppets.forEach(({ targetUsername, creatorUsername }) => {
          actionEffects.push({
            txt: `${targetUsername} breaks free from ${creatorUsername}'s puppet control!`,
            color: "red",
          });
        });
        const puppetHandedBack =
          wasPuppetedBefore &&
          !isActorPuppeted(newBattle, actor.userId) &&
          newActor.userId === actor.userId &&
          stillInBattle(newActor);
        const changedController =
          alignChangedBefore || alignChangedController || puppetHandedBack;
        if (puppetHandedBack) {
          newBattle.roundStartAt = new Date();
          const dot = description.endsWith(".");
          description += `${dot ? "" : ". "} Control returns to ${newActor.username}.`;
        }
        if (actionPerformed && progressRound && !settleProtectionTurn) {
          const dot = description.endsWith(".");
          description += `${dot ? "" : ". "} It is now ${newActor.username}'s turn.`;
        }

        // Round expiry can change the battlefield without an action description.
        if (description || actionEffects.length) {
          history.push({
            replay: replay.record(
              newBattle,
              newBattle.version + nActions,
              replayAction,
              actionEffects,
            ),
            battleRound: actionRound,
            appliedEffects: actionEffects,
            description: description || "Battlefield effects expire.",
            battleVersion: newBattle.version + nActions,
            actionId: performedActionId ?? (idleUserId ? "wait" : "unknown"),
            userId: idleUserId ?? actor.userId,
          });
          playback.record(
            newBattle,
            newBattle.version + nActions,
            idleUserId ?? actor.userId,
            actionEffects,
            replayAction,
            actionRound,
          );
          nActions += 1;
        }

        const spawnedWave = advanceEncounterWave(
          newBattle,
          !!dungeonBattleOutcome(newBattle),
        );
        // A transformation is its own beat on the field: it gets a replay step, and the
        // new form's first action waits for the next request, after the field has caught up.
        const transformedForm = spawnedWave
          ? newBattle.usersState.find(
              (u) => u.transformation && !u.leftBattle && stillInBattle(u),
            )
          : undefined;
        if (transformedForm) {
          history.push({
            battleRound: actionRound,
            appliedEffects: [],
            replay: replay.record(newBattle, newBattle.version + nActions),
            description: transformedForm.transformation?.log ?? "",
            battleVersion: newBattle.version + nActions,
            actionId: "unknown",
            userId: transformedForm.userId,
          });
          playback.record(
            newBattle,
            newBattle.version + nActions,
            transformedForm.userId,
            [],
          );
          nActions += 1;
        }
        // Calculate if the battle is over for this user, and if so update user DB
        const result = calcBattleResult(newBattle, suid, newBattle.extraState.settings);

        // Check if we should let the inner-loop continue. Reuse getTurnControl
        // so "who acts autonomously" stays defined in exactly one place -- a
        // piloted summon is never auto-driven here for the same reason it is
        // not authorized as an AI turn at the top of the block.
        const { isAITurn: newIsAITurn } = getTurnControl(newActor, suid, newBattle);
        // Recheck after actions: a hidden animated summon template may now be
        // alive. Auto combat is watched and can be taken back at any moment, so it
        // resolves one action at a time. The actor replays a batch from its steps,
        // but other humans only receive the latest state, so each event must reach
        // them before another action overwrites it; departed participants do
        // not cap the batch.
        const fighting = newBattle.usersState.filter(
          (u) => !u.leftBattle && stillInBattle(u),
        );
        const humans = fighting.filter((u) => !u.isAi && !u.isSummon);
        const needsActionPlayback =
          humans.some((u) => u.isAutoCombat) ||
          (humans.length > 1 &&
            fighting.some((u) => Object.keys(u.spriteAnimations ?? {}).length > 0));
        const maxActions =
          AutoBattleTypes.includes(newBattle.battleType) || needsActionPlayback ? 1 : 5;
        if (
          newIsAITurn && // Continue new loop if the next actor acts autonomously
          !protectionEnded &&
          !transformedForm && // and no new form is arriving on the field
          nActions < maxActions && // and we haven't reached the playback cap
          !result && // and the battle is not over for the user
          (newActor.userId !== actor.userId || description || changedController) // and new actor, handoff, or successful attack
        ) {
          continue;
        }

        // If battle state didn't change, just return without updating battle
        // version. A battle that is already decided is the exception: it has
        // to be settled below even when nobody could act, or a player whose
        // last opponent is already dead keeps polling a fight that can never
        // end.
        if (
          !result &&
          !actionPerformed &&
          !changedController &&
          newBattle.round === originalRound &&
          newBattle.activeUserId === originalActiveUserId
        ) {
          if (input.actionId === undefined) {
            // Idle AI retries already hold this snapshot. Always reconcile a handback.
            if (
              isAITurn &&
              input.version === fetchedVersion &&
              !history.length &&
              newBattle.extraState.encounter?.wave === fetchedWave
            )
              return { updateClient: false };
            return {
              updateClient: true,
              battleUpdate: maskBattle(newBattle, suid),
              result: null,
              logEntries: [],
              updatedQuestIds: [],
            };
          }
          return { notification: `Battle state was not changed` };
        }

        // Only keep visual tags that are newer than original round
        newBattle.groundEffects = newBattle.groundEffects.filter(
          (e) => e.type !== "visual" || e.createdRound >= originalRound,
        );

        /**
         * Claim the battle version before the parallel mutation phase
         */
        try {
          // Settlement can change public state without an action or an effects tick.
          if (!history.length && newBattle.extraState.replayVersion !== undefined) {
            history.push({
              battleRound: actionRound,
              battleVersion: newBattle.version + nActions,
              appliedEffects: [],
              description: "Battlefield advances.",
              replay: replay.record(newBattle, newBattle.version + nActions),
            });
            nActions += 1;
          }
          newBattle.version = newBattle.version + nActions;
          // updateBattle returns the authoritative battleOver — it covers raid
          // boss defeats where surviving teammates exist as friends, which the
          // simple friendsLeft + targetsLeft check would miss.
          // A tab that finds the battle gone waits for this claim's receipt.
          runAfterResponse(() => combatCompletionStore().expect(newBattle, result));
          const claim = await updateBattle(
            db,
            result,
            suid,
            newBattle,
            fetchedVersion,
            pusher,
            fetchedWave,
          );
          // A version conflict is not retried: the client refetches and acts again.
          if (!claim)
            return {
              updateClient: true,
              ...(input.actionId !== undefined
                ? { notification: "Battle state changed. Choose your action again." }
                : {}),
            };
          const { battleOver, finishBattle } = claim;
          replay.finish(newBattle, battleOver);
          const [logEntries, { updatedQuestIds }] = await Promise.all([
            createAction(db, newBattle, history),
            ...settlementWrites(db, pusher, newBattle, result, suid, battleOver),
            finishBattle(),
          ]);
          const newMaskedBattle: ReturnedBattle = {
            ...maskBattle(newBattle, suid),
            playback: playback.steps,
          };

          // The receipt is display-only and recovery polls for it, so it is stored after responding.
          after(() => combatCompletionStore().save(suid, newMaskedBattle, result));

          // Notify after logs are persisted, including the terminal action.
          // Polling clients may have read the claimed state before its log insert.
          notifyBattleLogs(
            pusher,
            newBattle,
            logEntries,
            !!result,
            result ? undefined : buildCombatStateUpdate(stateBaseline, newBattle),
          );

          // Return the new battle + result state if applicable
          return {
            result: result,
            updateClient: true,
            logEntries: logEntries,
            battleUpdate: newMaskedBattle,
            updatedQuestIds: updatedQuestIds,
          };
        } catch (e) {
          console.error("Error updating battle state:", e);
          return {
            notification: "Unable to update battle. Please try again.",
            updateClient: true,
          };
        }
      }
    }),
  battleArenaHeal: protectedProcedure
    .meta({ mcp: { description: "Heal in battle arena for ryo" } })
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx }) => {
      // Query
      const [initial, settings] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchAllGameSettings(ctx.drizzle),
      ]);
      const readiness = prepareActionReadiness(initial, settings);
      if (readiness.error) return errorResponse(readiness.error);
      const user = readiness.user;
      // Guard
      if (user.money < BATTLE_ARENA_HEAL_COST)
        return errorResponse("You don't have enough money");
      if (user.isBanned) return errorResponse("You are banned");
      // Mutate with guard
      const result = await updateUserDataForBattleArenaHeal(
        ctx.drizzle,
        user,
        ctx,
        readiness,
      );
      if (result.rowsAffected === 0) {
        return errorResponse("Error trying to heal and continue. Try again.");
      } else {
        return actionReadinessResponse(
          { success: true, message: "You've healed", ...getArenaHealUserUpdate(user) },
          readiness,
          ctx.drizzle,
        );
      }
    }),
  startArenaBattle: protectedProcedure
    .meta({
      mcp: { description: "Start battle arena fight against AI" },
    })
    .use(ratelimitMiddleware)
    .input(
      z.object({
        aiId: z.string(),
        stats: statSchema.nullish(),
        autoCombat: z.boolean().nullish(),
        preventAutoWake: z.boolean().optional(),
        originSocketId: z.string().max(128).optional(),
      }),
    )
    .output(battleStartResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Get information; initiateBattle settles the participants and the actor's readiness.
      const [stored, selectedAI, sectorVillage] = await Promise.all([
        findUserDataForStartArenaBattleActor(ctx.drizzle, ctx.userId),
        findUserDataForStartArenaBattle(ctx.drizzle, input),
        fetchUserSectorVillageAccess(ctx.drizzle, ctx.userId),
      ]);
      if (!stored) return errorResponse("Attacking user not found");
      if (input.preventAutoWake && stored.status === "ASLEEP")
        return errorResponse(ARENA_WAKE_CONFIRMATION_REQUIRED);
      const { user, requiresUserRefresh } = await settleBattleGuardMembership(
        ctx.drizzle,
        stored,
      );
      // Check that user was found
      if (!user) return errorResponse("Attacking user not found");
      if (!sectorVillage) return errorResponse("Arena village not found");
      if (user.isBanned) return errorResponse("No arena while banned");
      if (!input.stats && user.dailyArenaFights >= BATTLE_ARENA_DAILY_LIMIT) {
        return errorResponse("Daily arena limit reached");
      }
      // Determine battle background
      if (selectedAI) {
        return await initiateBattle(
          {
            sector: user.sector,
            userIds: [user.userId],
            targetIds: [selectedAI.userId],
            client: ctx.drizzle,
            actionUserId: ctx.userId,
            preventAutoWake: input.preventAutoWake,
            arenaVillage: sectorVillage,
            returnBattle: true,
            requiresUserRefresh,
            originSocketId: input.originSocketId,
            targetStatDistribution: input.stats ?? undefined,
            biome: "default",
            // Callers that do not state a preference (e.g. MCP) fall back to
            // the player's stored default rather than silently to manual.
            autoCombatUserIds:
              (input.autoCombat ?? user.defaultAutoCombat) ? [user.userId] : undefined,
          },
          input.stats ? "TRAINING" : "ARENA",
        );
      } else {
        return errorResponse("No AI found");
      }
    }),
  attackUser: protectedProcedure
    .meta({
      mcp: { description: "Attack another user to initiate combat" },
    })
    .use(ratelimitMiddleware)
    .input(
      z.object({
        // Coordinate bounds are enforced here (zod), so no sector-map read is
        // needed to validate reachability: the target is another player, who can
        // only ever stand on a walkable, in-bounds tile.
        longitude: sectorLongitudeSchema,
        latitude: sectorLatitudeSchema,
        sector: sectorIdSchema,
        userId: z.string(),
        asset: z.enum(COMBAT_BIOMES).optional(),
        originSocketId: z.string().max(128).optional(),
      }),
    )
    .output(battleStartResponseSchema)
    .mutation(async ({ input, ctx }) => {
      return await initiateBattle(
        {
          longitude: input.longitude,
          latitude: input.latitude,
          sector: input.sector,
          userIds: [ctx.userId],
          targetIds: [input.userId],
          client: ctx.drizzle,
          actionUserId: ctx.userId,
          returnBattle: true,
          originSocketId: input.originSocketId,
          biome: input.asset || "default",
        },
        "COMBAT",
      );
    }),
  updateCombatLoadout: protectedProcedure
    .meta({
      mcp: { description: "Update jutsu/item loadout in combat lobby" },
    })
    .input(
      z.object({
        battleId: z.string(),
        jutsuLoadoutId: z.string().optional(),
        itemLoadoutId: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Queries
      const jId = input.jutsuLoadoutId;
      const iId = input.itemLoadoutId;
      const [
        data,
        userBattle,
        jutsuLoadouts,
        itemLoadouts,
        useritems,
        userjutsus,
        userSkills,
        loadoutAiProfiles,
      ] = await Promise.all([
        fetchBattleEssentials(ctx.drizzle),
        fetchBattle(ctx.drizzle, input.battleId),
        fetchJutsuLoadouts(ctx.drizzle, ctx.userId),
        fetchItemLoadouts(ctx.drizzle, ctx.userId),
        fetchUserItemsWithVariants(ctx.drizzle, ctx.userId),
        fetchUserJutsus(ctx.drizzle, ctx.userId, undefined, { applyReskins: false }),
        fetchUserSkills(ctx.drizzle, ctx.userId),
        fetchAiProfilesForUpdateCombatLoadout(ctx.drizzle, ctx.userId),
      ]);

      // Derived
      const user = userBattle?.usersState.find((u) => u.userId === ctx.userId);

      // Guard
      if (!userBattle) return errorResponse("You are not in a battle");
      if (!user) return errorResponse("You are not in this battle");
      if (userBattle.extraState.combatLesson)
        return errorResponse("Lessons use a fixed loadout");
      if (userBattle.extraState.tournamentAiOnly || userBattle.extraState.kageMatch?.ai)
        return errorResponse("AI match loadouts are frozen for this battle");
      if (user.iAmHere) return errorResponse("You are already marked as ready");
      if (
        !LobbyLoadoutBattleTypes.includes(userBattle.battleType) ||
        new Date() > userBattle.roundStartAt
      ) {
        return errorResponse("You can only update loadouts in the combat lobby");
      }
      if (!jId && !iId) {
        return errorResponse("No loadout IDs provided");
      }
      if (jId === user.jutsuLoadout && iId === user.itemLoadout) {
        return errorResponse("You already have this loadout selected");
      }

      // The battle copy carries this battle's mastery tags; gates start from stored values
      resetMasteriesToBase(user);
      // Rebuild title bonuses from this encounter's sources, independent of later rewards.
      const titles =
        userBattle.extraState.profileCacheSnapshots?.[user.controllerId]?.masterySources
          .titles;
      const bloodline = user.bloodlineId
        ? userBattle.extraState.bloodlines?.[user.bloodlineId]
        : null;
      const activatedSkills = userSkills.filter((us) => us.activated);
      // Skills may have been reset since battle initiation; loadout gates use the current build.
      user.activeSkillIds = activatedSkills.map((skill) => skill.skillId);
      const itemChanged = !!iId && user.itemLoadout !== iId;
      const jutsuChanged = !!jId && user.jutsuLoadout !== jId;
      // Validate both requested IDs before persisting either loadout.
      if (itemChanged && iId) {
        const selectable = resolveSelectableLoadout(
          itemLoadouts,
          iId,
          fedItemLoadouts(user),
        );
        if (!selectable.ok) return errorResponse(selectable.message);
      }
      if (jutsuChanged && jId) {
        const selectable = resolveSelectableLoadout(
          jutsuLoadouts,
          jId,
          fedJutsuLoadouts(user),
        );
        if (!selectable.ok) return errorResponse(selectable.message);
      }

      // Apply the item loadout first, then the jutsu loadout. selectItemLoadout mutates
      // `useritems` in place to the post-switch equipped state, and selectJutsuLoadout
      // validates each gated jutsu's required bloodline item against that same array.
      // Running them in parallel would validate jutsus against the pre-switch items,
      // re-equipping a gated jutsu after its required item is dropped, or wrongly
      // rejecting one the new item loadout has just equipped.
      const itemLoadoutResult =
        user.itemLoadout === iId || !iId
          ? { success: true, message: "Item loadout already selected" }
          : await selectItemLoadout(ctx.drizzle, iId, itemLoadouts, useritems, {
              ...user,
              bloodline,
              userSkills: activatedSkills,
              titles,
            });
      if (!itemLoadoutResult.success) return errorResponse(itemLoadoutResult.message);
      const gateMasteries = effectiveMasteries({
        ...user,
        bloodline,
        userSkills: activatedSkills,
        items: useritems,
        titles,
      });
      const village = user.villageId
        ? (userBattle.extraState.villages?.[user.villageId] as CombatQueryVillage)
        : null;
      const questData = userBattle.extraState.questData?.[user.controllerId];
      const aiProfile = user.aiProfileId
        ? userBattle.extraState.aiProfiles?.[user.aiProfileId]
        : userBattle.extraState.aiProfiles?.Default;
      // Relations battle state keeps apart, rebuilt from extraState and fresh skills.
      const combatant = {
        ...user,
        bloodline: bloodline ?? null,
        village: village ?? null,
        userSkills: activatedSkills,
        aiProfile: aiProfile ?? null,
        questData: questData ?? [],
        titles,
      };
      // The combatant as battle initiation sees it after the item switch.
      const gateUser = { ...combatant, items: useritems };
      // Skip jutsu combat would strip, plus hidden jutsu as the Jutsu page does, so
      // they neither fill equip slots nor persist as equipped.
      const validateLobbyJutsu = (jutsu: Jutsu) => {
        if (jutsu.hidden && !canChangeContent(getContentRole(user)))
          return `${jutsu.name} is hidden`;
        return battleJutsuGateFailure(
          jutsu,
          gateUser,
          userBattle.battleType,
          gateMasteries,
        );
      };
      // Reapply the active jutsu loadout after changing items so newly satisfied
      // equipment or mastery requirements restore jutsu skipped by an earlier selection.
      const jutsuLoadoutIdToApply = jutsuChanged
        ? jId
        : itemChanged
          ? user.jutsuLoadout
          : undefined;
      const jutsuLoadoutResult = jutsuLoadoutIdToApply
        ? await selectJutsuLoadout(
            ctx.drizzle,
            jutsuLoadoutIdToApply,
            jutsuLoadouts,
            userjutsus,
            user,
            (jutsuIds) =>
              computeJutsuLoadoutCapAssignments({
                caps: buildJutsuEquipCaps(
                  data.jutsuEquipLimits,
                  userBattle.battleType === "RANKED_PVP" ? "ranked" : "unranked",
                ),
                jutsuIds,
                userjutsus,
                maxEquip: calcJutsuEquipLimit(user),
                validateJutsu: ({ jutsu }) => validateLobbyJutsu(jutsu),
              }),
          )
        : { success: true, message: "Jutsu loadout already selected" };
      if (!jutsuLoadoutResult.success && jutsuChanged) {
        return errorResponse(jutsuLoadoutResult.message);
      }
      // A saved jutsu loadout reaches the profile, also when the lobby update fails later.
      // An item-only switch reapplies the battle's jutsu loadout, which the profile follows too.
      const appliedJutsuLoadout = jutsuLoadouts.find(
        (loadout) => loadout.id === jutsuLoadoutIdToApply,
      );
      let loadoutPatch: Pick<UserDeltaResponse, "userPatch"> =
        appliedJutsuLoadout && "aiProfileId" in jutsuLoadoutResult
          ? getSelectJutsuLoadoutUserUpdate({
              id: appliedJutsuLoadout.id,
              loadoutJutsuIds: appliedJutsuLoadout.jutsuIds,
              aiProfileId: jutsuLoadoutResult.aiProfileId,
              equippedJutsus: jutsuLoadoutResult.jutsus,
            })
          : {};

      // An item-only switch can remove a required bloodline item or a mastery buff.
      // Revalidate stored equips too: battle filtering alone leaves invalid equips
      // consuming slots on the jutsu page after the fight.
      let invalidatedJutsuIds: string[] = [];
      if (
        itemChanged &&
        !("jutsus" in jutsuLoadoutResult) &&
        "items" in itemLoadoutResult
      ) {
        invalidatedJutsuIds = userjutsus
          .filter((owned) => owned.equipped && !!validateLobbyJutsu(owned.jutsu))
          .map((owned) => owned.jutsuId);
        if (invalidatedJutsuIds.length > 0) {
          await updateUserJutsuForUpdateCombatLoadout(
            ctx.drizzle,
            ctx,
            invalidatedJutsuIds,
          );
          loadoutPatch = getInvalidatedJutsuUserUpdate(userjutsus, invalidatedJutsuIds);
        }
      }

      const replay = createBattleReplayRecorder(userBattle);
      // Mutate
      userBattle.updatedAt = new Date();
      userBattle.version = userBattle.version + 1;

      // Build a user with updated loadout data for processing
      // We need to construct this from scratch with fresh data since user is BattleUserState
      const newJutsus =
        "jutsus" in jutsuLoadoutResult && jutsuLoadoutResult.jutsus
          ? jutsuLoadoutResult.jutsus.map((uj) => ({
              ...uj,
              lastUsedRound: -uj.jutsu.cooldown,
              originalCooldown: uj.jutsu.cooldown,
              origin: "user" as const,
            }))
          : undefined;

      const newItems =
        iId && "items" in itemLoadoutResult && itemLoadoutResult.items
          ? itemLoadoutResult.items.map((ui) => {
              return {
                ...ui,
                lastUsedRound: -ui.item.cooldown,
                originalCooldown: ui.item.cooldown,
              };
            })
          : undefined;

      // Split out user from current usersState & usersEffects
      const preservedEffects = userBattle.usersEffects.filter(
        (e) =>
          e.creatorId === ctx.userId &&
          (e.fromType === "sageMode" ||
            e.fromType === "sageModeAfter" ||
            (e.fromType === "skill" && e.targetId !== ctx.userId) ||
            (e.timedBuffExpiresAt ?? 0) > Date.now()),
      );
      const otherUserEffects = userBattle.usersEffects.filter(
        (e) => e.creatorId !== ctx.userId,
      );

      // Reprocessing equipment must not regenerate pools or change turn order.
      // Direction determines friendly fire in RAID battles.
      const originalInitiative = user.initiative;
      const originalDirection = user.direction;
      const originalPools = {
        curHealth: user.curHealth,
        curChakra: user.curChakra,
        curStamina: user.curStamina,
      };

      // Hydrate jutsus and items from extraState if not using new loadouts
      // We reconstruct CombatQueryUser format from BattleUserState refs + extraState.
      // Compact catalog rows hold everything the gates below read; catalog.test.ts
      // holds them to the result full rows give.
      const now = new Date();
      const hydratedJutsus =
        newJutsus ?? hydrateBattleJutsus(userBattle, user, invalidatedJutsuIds, now);
      const hydratedItems = newItems ?? hydrateBattleItems(userBattle, user, now);

      // Build raw user for processing - hydrate from existing battle staticData and merge new data
      // We need to add back the village, bloodline, and aiProfile from extraState since CombatQueryUser requires them
      const equippedSageMode = user.sageModeId
        ? userBattle.extraState.sageModes?.[user.sageModeId]
        : null;
      // Build rawUserForProcessing from BattleUserState + extraState data
      // The jutsus/items are reconstructed from refs + static data with all required fields
      const rawUserForProcessing = {
        ...combatant,
        // The selector reads the live AI choice while saving, including item-only
        // reapplications. Rebuild combat from that confirmed choice and upfront rules.
        aiProfile:
          "aiProfileId" in jutsuLoadoutResult
            ? (loadoutAiProfiles.find(
                (profile) => profile.id === jutsuLoadoutResult.aiProfileId,
              ) ?? data.defaultProfile)
            : combatant.aiProfile,
        sageMode: equippedSageMode ?? null,
        jutsuLoadout: jId ?? user.jutsuLoadout,
        itemLoadout: iId ?? user.itemLoadout,
        jutsus: hydratedJutsus,
        items: hydratedItems,
      };

      // Process only the single user
      const processed = await processUsersForBattle(ctx.drizzle, {
        users: [rawUserForProcessing],
        settings: data.settings,
        relations: data.relations,
        // Loadout changes retain the allegiance and contribution roles captured at initiation.
        wars: Object.values(userBattle.extraState.wars),
        villages: data.villages,
        defaultProfile: data.defaultProfile,
        battleType: userBattle.battleType,
        aiEncounter: !!userBattle.extraState.aiEncounter,
        questIds: userBattle.extraState.questBattleSource
          ? [userBattle.extraState.questBattleSource.questId]
          : [],
        width: userBattle.width,
        height: userBattle.height,
        hide: false,
        isSummon: false,
      }).catch(handleSummonPreloadError);
      if (processed instanceof Error)
        return { ...errorResponse(processed.message), ...loadoutPatch };
      const { userEffects, usersState, extraState } = processed;

      const completeUserEffects = [
        ...otherUserEffects,
        ...preservedEffects,
        ...userEffects,
      ];

      // Restore pools against the full effect list, including retained incoming effects.
      if (usersState[0]) {
        reconcileLobbyPools(usersState[0], originalPools, completeUserEffects);
        usersState[0].initiative = originalInitiative;
        usersState[0].direction = originalDirection;
        // Keep initiating-team reward eligibility across loadout reconstruction.
        usersState[0].isAggressor = user.isAggressor;
        usersState[0].isPresent = true;
        // A jutsu-only switch does not reconstruct items filtered out of combat.
        if (!itemChanged && user.preparedHealingStacks)
          usersState[0].preparedHealingStacks = user.preparedHealingStacks;
      }

      // Replace the user in their original slot and insert any newly required
      // summon templates in descending initiative order (deduplicating templates
      // the battle already holds by controllerId = source AI id).
      userBattle.usersState = replaceLoadoutParticipant(
        userBattle.usersState,
        ctx.userId,
        usersState,
      );
      userBattle.usersEffects = completeUserEffects;
      refreshMasteries(userBattle.usersState, userBattle.usersEffects);

      // Merge every static lookup map the reprocessing produced (jutsus, items,
      // and the aiProfiles/bloodlines of newly loaded summon templates) so new
      // actions and summons resolve during battle.
      userBattle.extraState.preBattleGearModifiers =
        userBattle.extraState.preBattleGearModifiers || {};
      mergeExtraState(userBattle.extraState, compactBattleCatalogs(extraState));
      const updatedBattleUserId = usersState[0]?.userId;
      if (updatedBattleUserId) {
        userBattle.extraState.preBattleGearModifiers[updatedBattleUserId] =
          extraState.preBattleGearModifiers?.[updatedBattleUserId] ??
          emptyPreBattleGearModifiers();
      }

      for (const participant of usersState) {
        participant.skillLockedJutsuIds =
          participant.activeSkillIds === undefined
            ? []
            : Object.values(userBattle.extraState.jutsus)
                .filter((jutsu) => !hasRequiredSkill(jutsu, participant))
                .map((jutsu) => jutsu.id);
      }

      const replayRecord = replay.record(userBattle, userBattle.version - 1);
      // Mutate
      const result = await updateBattleForUpdateCombatLoadout(
        ctx.drizzle,
        userBattle,
        input,
      );

      if (result.rowsAffected > 0) {
        await Promise.all([
          recordOpening(ctx.drizzle, userBattle, userBattle.version - 1),
          createAction(ctx.drizzle, userBattle, [
            {
              battleVersion: userBattle.version - 1,
              battleRound: userBattle.round,
              userId: ctx.userId,
              actionId: "loadout",
              appliedEffects: [],
              description: `${user.username} changes their battle loadout.`,
              replay: replayRecord,
            },
          ]),
        ]);
        announceLobbyChange(userBattle);
        return {
          success: true,
          message: [
            ...[itemLoadoutResult, jutsuLoadoutResult]
              .filter((loadout) => loadout.message.includes("Warnings:"))
              .map((loadout) => loadout.message),
            ...(invalidatedJutsuIds.length > 0
              ? ["Jutsu with unmet loadout requirements were unequipped"]
              : []),
          ].join(". "),
          battle: maskBattle(userBattle, ctx.userId),
          ...loadoutPatch,
        };
      } else {
        return {
          ...errorResponse("Battle state could not be updated"),
          ...loadoutPatch,
        };
      }
    }),
  iAmHere: protectedProcedure
    .meta({ mcp: { description: "Mark ready in combat lobby" } })
    .input(z.object({ battleId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Maximum number of retry attempts
      const MAX_RETRIES = 3;
      let attempts = 0;
      let userBattle = await fetchBattle(ctx.drizzle, input.battleId);

      // Retry loop
      while (attempts < MAX_RETRIES) {
        attempts++;

        const user = userBattle?.usersState.find((u) => u.userId === ctx.userId);

        // Guard
        if (!userBattle) return errorResponse("You are not in a battle");
        if (!user) return errorResponse("You are not in this battle");
        if (user.leftBattle || !stillInBattle(user))
          return errorResponse("You are no longer fighting in this battle");
        const started = user.isAwayTakeover || new Date() > userBattle.roundStartAt;
        const lateMessage = "The fight has already started. You are marked as present.";
        if (started) {
          // A takeover can win the version race with Ready. Give control back
          // only when the AI started defending the player automatically.
          if (user.isAwayTakeover) setAutoCombat(userBattle, user, false);
          else if (!isDefendedWhileAway(userBattle, user))
            return user.isPresent
              ? {
                  success: true,
                  message: lateMessage,
                  battle: maskBattle(userBattle, ctx.userId),
                }
              : { success: true, message: "" };
          user.isPresent = true;
        } else {
          if (user.iAmHere)
            return {
              success: true,
              message: "",
              battle: maskBattle(userBattle, ctx.userId),
            };

          user.iAmHere = true;
          userBattle.updatedAt = new Date();
          if (userBattle.usersState.every((u) => u.iAmHere)) {
            userBattle.createdAt = new Date();
            userBattle.roundStartAt = new Date();
          }
        }
        userBattle.version += 1;

        // Mutate
        const result = await updateBattleForIAmHere(ctx.drizzle, userBattle, input);

        if (result.rowsAffected > 0) {
          // A late Ready applies the returned battle. Lobby readiness can start
          // the fight and still needs every client to refresh.
          const savedBattle = userBattle;
          after(() => announceLobbyChange(savedBattle, started));
          return {
            success: true,
            message: started ? lateMessage : "",
            battle: maskBattle(userBattle, ctx.userId),
          };
        } else {
          // If we're on the last attempt, return failure
          if (attempts >= MAX_RETRIES) {
            return errorResponse("Someone else updated the battle state");
          }

          // Check if the battle version has actually changed
          const currentBattle = await fetchBattle(ctx.drizzle, input.battleId);
          if (!currentBattle || currentBattle.version === userBattle.version - 1) {
            // If the version hasn't changed or battle no longer exists, don't retry
            return errorResponse("Battle state could not be updated");
          }
          // Retry against the conflict snapshot, rechecking all lobby guards.
          userBattle = currentBattle;
        }
      }
      return errorResponse("Failed to update battle state after multiple attempts");
    }),
  toggleAutoCombat: protectedProcedure
    .meta({
      mcp: {
        description: "Hand battle turns to own AI profile or take back control",
      },
    })
    .use(ratelimitMiddleware)
    .input(
      z.object({
        battleId: z.string(),
        enabled: z.boolean(),
        /** In a manually started (PvP) battle, also save the choice as the PvP default. */
        rememberPvpDefault: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Maximum number of retry attempts
      const MAX_RETRIES = 3;
      let attempts = 0;

      // PvP handovers belong to this encounter unless the player opts in to
      // remembering them; PvE toggles update the non-PvP default. Either is
      // saved only after the battle change succeeds. A failed save leaves the
      // battle change standing and returns no patch, so the client keeps the
      // stored default it already shows instead of reporting the toggle failed.
      const rememberPreference = async (battleType: BattleType) => {
        const patch = getAutoCombatPreferencePatch(
          battleType,
          input.enabled,
          input.rememberPvpDefault,
        );
        if (Object.keys(patch).length === 0) return patch;
        try {
          await updateUserDataForRememberPreference(ctx.drizzle, patch, ctx);
          return patch;
        } catch (error) {
          Sentry.captureException(error, {
            level: "warning",
            tags: { source: "autoCombatPreference" },
          });
          return undefined;
        }
      };
      /**
       * Flag and explain a battle change whose default was not saved, so the client
       * shows that notice even though it hides ordinary toggle confirmations.
       */
      const withPreferenceNotice = (
        message: string,
        userPatch: Awaited<ReturnType<typeof rememberPreference>>,
      ) => ({
        userPatch,
        preferenceSaveFailed: !userPatch,
        message: userPatch
          ? message
          : [
              message,
              "Your auto combat default could not be saved; set it in battle settings",
            ]
              .filter(Boolean)
              .join(". "),
      });

      // Retry loop
      while (attempts < MAX_RETRIES) {
        attempts++;

        // Fetch
        const userBattle = await fetchBattle(ctx.drizzle, input.battleId);
        const user = userBattle?.usersState.find((u) => u.userId === ctx.userId);

        // Scheduled defenses retain mutual consent; automatic battle types retain their AI rules.
        if (!userBattle) return errorResponse("You are not in a battle");
        if (!user) return errorResponse("You are not in this battle");
        if (user.isAi)
          return errorResponse("Only human players can toggle auto combat");
        if (userBattle.extraState.combatLesson)
          return errorResponse("Play this lesson manually");
        if (userBattle.extraState.kageMatch)
          return errorResponse(
            "Scheduled title fights keep the combat mode agreed before the match",
          );
        if (
          userBattle.extraState.tournamentAiOnly ||
          AutoBattleTypes.includes(userBattle.battleType)
        ) {
          return errorResponse("This battle is always fought by your AI profile");
        }
        if (user.leftBattle || user.fledBattle || user.curHealth <= 0) {
          return errorResponse("You are no longer fighting in this battle");
        }

        // Confirming an away takeover makes the AI the player's own choice.
        // Confirming manual control before takeover counts as showing up.
        const changesControl =
          !!user.isAutoCombat !== input.enabled || user.isAwayTakeover;
        if (!changesControl && !isDefendedWhileAway(userBattle, user)) {
          const userPatch = await rememberPreference(userBattle.battleType);
          return {
            success: true,
            ...withPreferenceNotice("", userPatch),
            battle: maskBattle(userBattle, ctx.userId),
          };
        }

        // A handover cannot turn an expired manual phase into a pending AI turn.
        if (
          input.enabled &&
          secondsPassed(userBattle.roundStartAt, 0, false) >= COMBAT_SECONDS
        ) {
          const actor = userBattle.usersState.find(
            (u) => u.userId === userBattle.activeUserId,
          );
          if (
            actor &&
            !isUntimedTurn(userBattle, actor) &&
            getTurnControl(actor, ctx.userId, userBattle).isUserTurn
          ) {
            return errorResponse(
              "Your turn timed out. Try enabling auto combat again after the battle refreshes.",
            );
          }
        }

        if (changesControl) {
          // A handover during protection or away defense must preserve whether
          // the actor has already ticked their effects this turn.
          if (!userBattle.extraState.protection && !user.isAwayTakeover)
            userBattle.updatedAt = new Date();
          setAutoCombat(userBattle, user, input.enabled);
        }
        user.isPresent = true;
        userBattle.version = userBattle.version + 1;

        // Mutate
        const result = await updateBattleForToggleAutoCombat(
          ctx.drizzle,
          userBattle,
          input,
        );

        if (result.rowsAffected > 0) {
          const userPatch = await rememberPreference(userBattle.battleType);
          after(() => announceLobbyChange(userBattle, true));
          return {
            success: true,
            ...withPreferenceNotice(
              input.enabled
                ? "Your AI profile has taken over the battle"
                : "You have taken back control of the battle",
              userPatch,
            ),
            battle: maskBattle(userBattle, ctx.userId),
          };
        }
        // Version conflict (e.g. an action resolved meanwhile) — refetch and retry
      }
      return errorResponse("Failed to update battle state after multiple attempts");
    }),
  startShrineBattle: protectedProcedure
    .meta({ mcp: { description: "Start battle at war shrine" } })
    .use(ratelimitMiddleware)
    .input(
      z.object({
        sector: sectorIdSchema,
        originSocketId: z.string().max(128).optional(),
      }),
    )
    .output(battleStartResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [stored, activeWars, sectorData, shrineAis, isHome] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchActiveWarsForShrine(ctx.drizzle, input.sector),
        findSectorWithVillage(ctx.drizzle, input.sector),
        listUserDataForStartShrineBattle(ctx.drizzle),
        fetchVillageDutyHome(ctx.drizzle, input.sector),
      ]);
      const { user, requiresUserRefresh } = await settleBattleGuardMembership(
        ctx.drizzle,
        stored,
      );

      // Check that user was found
      if (!user) return errorResponse("User not found");

      // Find the war the user is involved with
      const userWar = findShrineAttackWar(
        activeWars,
        user.villageId,
        user.userId,
        input.sector,
        { allowDefend: true },
      );

      // Check if this is a Village War or Raid (allows attacking home sectors)
      const isVillageWarOrRaid =
        userWar?.type === "VILLAGE_WAR" || userWar?.type === "WAR_RAID";

      if (user.isBanned) return errorResponse("Cannot attack shrine while banned");
      if (MAP_RESERVED_SECTORS.includes(input.sector) && !userWar?.rules) {
        return errorResponse("This sector is reserved and cannot be attacked");
      }
      // Home sectors can only be attacked during Village Wars or Raids
      if (isHome && !isVillageWarOrRaid) {
        return errorResponse("Cannot attack shrines in village home sectors");
      }
      if (user.sector !== input.sector)
        return errorResponse("Not in the correct sector");
      if (!userWar) return errorResponse("There is no active war for this sector");

      // Determine which village's shrine is being attacked
      // For Village Wars: if at defender's sector, attack defender; if at attacker's sector, attack attacker
      const warObjective = userWar.rules
        ? getWarObjectives(userWar).find(
            (o) => o.sector === input.sector && !o.destroyed,
          )
        : undefined;
      if (!sectorData && !(userWar.type === "WORLD_WAR" && warObjective?.isTemporary)) {
        return errorResponse("Sector data could not be found");
      }
      const shrineOwnerVillageId = userWar.rules
        ? warObjective?.villageId
        : isVillageWarOrRaid && userWar.attackerVillage?.sector === input.sector
          ? userWar.attackerVillageId
          : userWar.defenderVillageId;

      // Determine AIs to defend the shrine
      const ownerParticipantVillage =
        userWar.type === "WORLD_WAR"
          ? userWar.participants?.find((p) => p.villageId === shrineOwnerVillageId)
              ?.village
          : undefined;
      const assignedAis =
        sectorData?.village?.shrineSettings?.activeAiIds ||
        ownerParticipantVillage?.shrineSettings?.activeAiIds ||
        [];
      const validAis = shrineAis.filter((ai) => assignedAis.includes(ai.userId));
      const targetIds =
        validAis.length > 0
          ? validAis.map((ai) => ai.userId)
          : [VILLAGE_PROTECTOR_AI_ID];

      if (
        isHome &&
        isHome.id === shrineOwnerVillageId &&
        isHome.id !== user.villageId
      ) {
        const shift = await ensureVillageDutyShift(ctx.drizzle, isHome);
        const eligible = await listVillageDutyRoster(ctx.drizzle, isHome.id);
        const slot =
          shift?.patrols.findIndex(
            (patrol) =>
              !patrol.defeated &&
              !patrol.battleId &&
              eligible.some((entry) => entry.userId === patrol.userId),
          ) ?? -1;
        if (shift && slot >= 0)
          return await initiateVillageDutyBattle(
            {
              client: ctx.drizzle,
              userIds: [user.userId],
              actionUserId: ctx.userId,
              requiresUserRefresh,
              originSocketId: input.originSocketId,
              sector: input.sector,
              forceDefenderVillageId: shrineOwnerVillageId,
              shift,
              slot,
            },
            "SHRINE_WAR",
          );
      }
      // Return battle
      return await initiateBattle(
        {
          sector: input.sector,
          userIds: [user.userId],
          targetIds,
          forceDefenderVillageId: shrineOwnerVillageId,
          client: ctx.drizzle,
          actionUserId: ctx.userId,
          returnBattle: true,
          requiresUserRefresh,
          originSocketId: input.originSocketId,
          biome: "default",
        },
        "SHRINE_WAR",
      );
    }),
  /**
   * List all ongoing battles, optionally filtered by battleType.
   * Defaults to RANKED_PVP if not specified.
   */
  listOngoingBattles: protectedProcedure
    .input(
      z.object({
        battleType: z.enum(BattleTypes).prefault("RANKED_PVP"),
        limit: z.number().min(1).max(100).prefault(20),
        offset: z.number().min(0).prefault(0),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Event launch tokens precede their battles. Use that link for visibility so
      // polling never reads the large extraState catalog, even on non-sparring tabs.
      const results = await executeResultsForListOngoingBattles(ctx.drizzle, input);

      // Type the raw results from drizzle execute
      interface RawBattleRow {
        id: string;
        battleType: BattleType;
        createdAt: Date;
        round: number;
        updatedAt: Date;
        userIds: string[] | null;
        usernames: string[] | null;
        avatars: string[] | null;
        summons: boolean[] | null;
        departures: boolean[] | null;
      }

      // Map the results to the expected format with proper type safety
      const filteredBattles = (results.rows as unknown as RawBattleRow[]).map((row) => {
        // Summons and fallen boss forms stay in usersState but are not current fighters.
        // JSON paths skip missing keys, so a shorter array no longer lines up by index.
        const flags = (values: boolean[] | null) =>
          values?.length === row?.userIds?.length ? values : undefined;
        const summons = flags(row.summons);
        const departures = flags(row.departures);
        const users =
          row?.userIds?.flatMap((userId, i) =>
            summons?.[i] || departures?.[i]
              ? []
              : [
                  {
                    userId: userId ?? null,
                    username: row?.usernames?.[i] ?? null,
                    avatar: row?.avatars?.[i] ?? null,
                  },
                ],
          ) ?? [];

        return {
          id: row.id,
          battleType: row.battleType,
          createdAt: row.createdAt,
          round: row.round,
          updatedAt: row.updatedAt,
          users,
        };
      });

      return filteredBattles;
    }),
});

/***********************************************
 * CONVENIENCE FUNCTIONS USED ON COMBAT ENDPOINTS
 ***********************************************/
/** Only the quest's defender can settle the survival deadline when a turn advances. */
const isProtectionSpectator = (battle: CompleteBattle, userId: string) =>
  !!battle.extraState.protection &&
  !battle.usersState.some((u) => !u.isAi && u.userId === userId);

/**
 * Battle-start guards read the stored profile. A pending negative-prestige expulsion
 * changes village membership, so that actor is settled through the full profile pipeline
 * first; every other settlement runs in initiateBattle's participant preload.
 */
const settleBattleGuardMembership = async <
  Stored extends Pick<UserData, "userId" | "isOutlaw" | "villagePrestige"> & {
    village?: Pick<Village, "type"> | null;
  },
>(
  client: DrizzleClient,
  user: Stored,
) => {
  if (user.isOutlaw || user.villagePrestige >= 0 || user.village?.type !== "VILLAGE")
    return { user, requiresUserRefresh: false };
  const settled = await fetchUpdatedUser({
    client,
    userId: user.userId,
    includeNotifications: false,
  });
  return { user: settled.user, requiresUserRefresh: true };
};

/** Start work that must not delay or fail the response; it finishes after the response is sent. */
const runAfterResponse = (task: () => Promise<unknown>) => {
  const work = task();
  try {
    after(work);
  } catch {
    // Outside a request scope (scripts, tests) there is nothing to defer to.
  }
};

/**
 * Send committed public changes to everyone on the battle's channel, solo fights included,
 * since Colosseum spectators follow them; oversized payloads retain log or version recovery
 * signals.
 */
const notifyBattleLogs = (
  pusher: ReturnType<typeof getServerPusher>,
  battle: Pick<CompleteBattle, "id" | "version" | "extraState">,
  logEntries: BattleLogEntry[],
  finished: boolean,
  stateUpdate?: CombatStateUpdate,
) => {
  const state = { version: battle.version, ...(finished ? { finished: true } : {}) };
  // Public socket channels may only signal a refresh for a private fight.
  if (battle.extraState.privateWarCampUserId) {
    void pusher.trigger(battle.id, "event", { ...state, logEntries: null });
    return;
  }
  const update = {
    ...state,
    ...(logEntries.length ? { logEntries: superjson.serialize(logEntries) } : {}),
  };
  const withState = {
    ...update,
    ...(stateUpdate ? { stateUpdate: superjson.serialize(stateUpdate) } : {}),
  };
  // Keep the Pusher-compatible event below its payload limit; never truncate a log.
  void pusher.trigger(
    battle.id,
    "event",
    Buffer.byteLength(JSON.stringify(withState)) <= 10_000
      ? withState
      : Buffer.byteLength(JSON.stringify(update)) <= 10_000
        ? update
        : { ...state, logEntries: null },
  );
};

/** Rebuild a combatant's jutsu rows from its battle refs and the battle's static data. */
const hydrateBattleJutsus = (
  battle: CompleteBattle,
  user: BattleUserState,
  excludedJutsuIds: string[],
  now: Date,
) =>
  user.jutsus
    .filter((ref) => !excludedJutsuIds.includes(ref.jutsuId))
    .map((ref) => {
      const jutsu = battle.extraState.jutsus?.[ref.jutsuId] as Jutsu | undefined;
      if (!jutsu) return null;
      // Add missing UserJutsu fields needed for CombatQueryUserJutsu
      return {
        ...ref,
        reskinId: ref.reskinId ?? null, // Ensure non-undefined
        jutsu,
        activeReskin: ref.reskinId
          ? (battle.extraState.jutsuReskins?.[ref.reskinId] ?? null)
          : null,
        userId: user.controllerId,
        createdAt: now,
        updatedAt: now,
        trainingStartedAt: null,
        finishTraining: null,
      };
    })
    .filter((j): j is NonNullable<typeof j> => j !== null);

/** Rebuild a combatant's item rows from its battle refs and the battle's static data. */
const hydrateBattleItems = (battle: CompleteBattle, user: BattleUserState, now: Date) =>
  user.items
    .map((ref) => {
      const item = battle.extraState.items?.[ref.itemId] as Item | undefined;
      if (!item) return null;
      // Add missing UserItem fields needed for CombatQueryUserItem
      return {
        ...ref,
        ...inertUserItemColumns(user.controllerId, now),
        item,
        imbuements: [],
        imbuementEffects: ref.imbuementEffects ?? [],
        fortification: ref.fortification ?? null,
        activeVariantId: ref.activeVariantId ?? null,
        variantBattleDescription: ref.variantBattleDescription ?? null,
        variantImage: ref.variantImage ?? null,
        variantName: ref.variantName ?? null,
      };
    })
    .filter((i): i is NonNullable<typeof i> => i !== null);

/**
 * Preload combat relations and create a battle from independently cloned participants.
 * NPC allies are supported only in authored quest fights; repeated template IDs
 * create separate combatants, even when the same template appears on both teams.
 * Reject unavailable allies and teams exceeding spawn capacity before battle writes.
 * Allied copies do not increase enemy reward scaling.
 */
export const initiateBattle = async (
  info: {
    longitude?: number;
    latitude?: number;
    sector?: number;
    userIds: string[];
    targetIds: string[];
    /** NPC template IDs on the initiating team; repeated IDs request separate copies. */
    allyAiIds?: string[];
    protection?: QuestConsequence["protection"];
    client: DrizzleClient;
    /** Session actor whose bounded admission update may be returned to the caller. */
    cacheUserId?: string;
    /**
     * Return the battle masked for the action actor, so the caller's client enters combat
     * without reading it again. Only for callers whose session user is that actor.
     */
    returnBattle?: boolean;
    /** Explicit actor eligible for recovery, prepared from the existing participant preload. */
    actionUserId?: string;
    /** Check arena access against the active wars loaded with the combatants. */
    arenaVillage?: StructureAccessVillage;
    /** Refuse an arena start if its client has yet to confirm waking. */
    preventAutoWake?: boolean;
    /** The initiating tab reconciles its mutation response; other tabs still receive admission. */
    originSocketId?: string;
    /** A spar's spectator consent and the public conversation it was challenged from. */
    sparAnnouncement?: {
      spectatable: boolean;
      conversationId: string | null;
      challengerId: string;
    };
    /** A caller plan opts this actor into recovery; admission revalidates the fresh snapshot. */
    actionReadiness?: ActionReadiness;
    /** Prior hydration can settle effects outside the bounded battle admission projection. */
    requiresUserRefresh?: boolean;
    /** Shared launch contract; each activity keeps its own progress and settlement policy. */
    coop?: CoopEncounter;
    /** Current rules, guarded session/allowance versions and rewards preloaded for settlement. */
    hunting?: HuntingBattleState;
    userStatDistribution?: AssignableUserStats;
    targetStatDistribution?: AssignableUserStats;
    scaleTarget?: boolean;
    quickEntryIds?: string[];
    forceLoadouts?: RankedLoadout[];
    /** Shared rules snapshot used for ranked loadout cleanup and battle admission. */
    jutsuEquipLimits?: JutsuEquipLimit[];
    forceDefenderVillageId?: string;
    /** Enrolled owner loaded with the participants and converted to an isolated AI copy. */
    villageDuty?: {
      userId: string;
      actorId: string;
      villageId: string;
      startedAt: string;
      slot: number;
      battleId: string;
      /** Only passive travel interception yields to stealth at admission and atomic claim. */
      passive?: boolean;
    };
    biome?: CombatBiome;
    combatLesson?: CombatLesson;
    forceKeepPools?: boolean;
    /** Replace the initiating players' HP/CP/SP with this percentage of effective maxima. */
    givePools?: number;
    /** Full authored tags applied only to initiating human players, including the opening round. */
    startingEffects?: ZodAllTags[];
    /** Open run whose version, receipt and inventory are guarded at battle creation. */
    questAttempt?: UserQuest;
    /** Account snapshot on which the village post and active goal were verified. */
    questPostUpdatedAt?: Date;
    /** Every boss link, once read: each lone enemy then fights with its later forms. */
    aiTransformations?: AiTransformation[];
    /** The attacked creator, whom a win credits and whose name the first form takes. */
    creatorTrial?: CreatorTrialState;
    /** Attribute battle progress to its owning objective instead of unrelated matching kills. */
    questBattleSource?: { questId: string; objectiveId: string };
    /** Camp identity and guardian snapshot used by combat's final strategic mutation phase. */
    warCamp?: WarCamp;
    /** Active Cypher Hunt boss metadata preloaded for persistent HP & race settlement. */
    cypherBoss?: CypherBossInput;
    /** Guardian lobby's event; preload political identities and guard its live window at admission. */
    territoryWar?: TerritoryWar;
    /** Caravan or marker fight; escorts are claimed from their caravan's queue. */
    caravan?: CaravanBattleState;
    raidQuestId?: string;
    /** Live raid roster reservation checked when combat claims the participants. */
    raidQueueClaim?: { teamId: string; claimId: string };
    topPlayersLP?: number[];
    /** Reserved lobby/combat IDs used to reject participants after lobby deletion. */
    clanBattle?: { queueId: string; battleId: string };
    /** Human users whose turns should be driven by their own AI profile (auto combat) */
    autoCombatUserIds?: string[];
    /**
     * Start every initiating human whose stored defaultAutoCombat is on with auto
     * combat, read from the user rows initiateBattle already loads. For group
     * battles whose callers do not hold the members' settings. Caravan fights apply
     * it to defending humans too, since escorts may be away when attacked.
     */
    autoCombatFromDefaults?: boolean;
    /** Stable event launch identity; participant claims require its WAITING recovery token. */
    tournamentGame?: { id: string; battleId: string; aiOnly: boolean };
    /** Scheduled receipt and tenure revalidated after preload; AI mode requires mutual consent. */
    kageMatch?: {
      id: string;
      villageId: string;
      kageId: string;
      tenure: string;
      battleId: string;
      ai: boolean;
      /** The viewed invitation and original appointment must still match at atomic launch. */
      instantRequest?: { id: string; scheduledAt: string };
    };
  },
  battleType: BattleType,
  scaleGains = 1,
): Promise<
  BaseServerResponse & {
    battleId?: string;
    battle?: ReturnedBattle;
    requiresUserRefresh?: boolean;
    userPatch?: UserCachePatch;
    userDelta?: UserDelta;
  }
> => {
  const { longitude, latitude, sector, userIds, client } = info;
  const dungeonEncounter = info.coop?.kind === "dungeon" ? info.coop : undefined;
  const questEncounter = info.coop?.kind === "quest" ? info.coop : undefined;
  const allyAiIds = info.allyAiIds ?? [];
  // Bosses fight alone, and only in battle types that carry their forms. See `withBossForms`.
  const canBeBoss = BossFightBattleTypes.includes(battleType) && !allyAiIds.length;
  const protection = info.protection;
  if (
    protection &&
    (battleType !== "QUEST" ||
      !info.questBattleSource ||
      !allyAiIds.length ||
      !protection.waves.length ||
      info.coop ||
      userIds.length !== 1)
  )
    return errorResponse("Invalid protection encounter");
  const authoredFight = {
    targetIds: protection?.waves.flatMap((wave) => wave.aiIds) ?? info.targetIds,
    waves: protection?.waves ?? dungeonEncounter?.waves,
  };
  const bossFight =
    canBeBoss && info.aiTransformations
      ? withBossForms(authoredFight, info.aiTransformations)
      : authoredFight;
  const { targetIds, waves: encounterWaves } = bossFight;
  if (dungeonEncounter) {
    const { content, runState } = dungeonEncounter;
    const capacity = runState.pets ? 1 : (content.maxPlayers ?? DEFAULT_PARTY_PLAYERS);
    const roster = new Set(userIds);
    if (
      roster.size !== userIds.length ||
      roster.size < 1 ||
      roster.size > capacity ||
      roster.size !== runState.memberIds.length ||
      runState.memberIds.some((id) => !roster.has(id))
    ) {
      return errorResponse("The dungeon roster changed or exceeds the player limit.");
    }
  }

  if (allyAiIds.length > 0 && !supportsNpcAllies(battleType)) {
    return errorResponse("NPC allies are only supported in quest battles");
  }

  // Pre-process loadouts if they exist
  const jutsusIds = [
    ...new Set(info.forceLoadouts?.flatMap((l) => l.loadout.jutsuIds) || []),
  ];
  const itemIds = [
    ...new Set([
      ...(info.forceLoadouts?.flatMap((l) => l.loadout.weaponIds) || []),
      ...(info.forceLoadouts?.flatMap((l) => l.loadout.consumableIds) || []),
    ]),
  ];

  /** Rebuild eligible duty copies from owner loadouts on every participant read, including settlement reloads. */
  const queryBattleUsers = async () => {
    const duty = info.villageDuty;
    const participants = await listUserDataForQueryBattleUsers(
      client,
      userIds,
      allyAiIds,
      duty
        ? targetIds.map((id) => (id === duty.actorId ? duty.userId : id))
        : targetIds,
    );
    if (!duty) return participants;
    return participants.flatMap((participant) => {
      if (participant.userId !== duty.userId) return [participant];
      const copy = prepareVillageDutyDefender(
        participant,
        duty.villageId,
        duty.actorId,
      );
      return copy ? [copy] : [];
    });
  };

  // Use Promise.all to fetch all independent data in parallel
  const [
    territoryWarEvent,
    {
      defaultProfile,
      activeWars,
      settings,
      villages,
      relations,
      dmgConfig,
      sharedCooldowns,
      jutsuEquipLimits,
    },
    assets,
    achievements,
    preloadedUsers,
    protectedMinigameTargets,
    previousBattleResults,
    loadoutJutsus,
    loadoutItems,
    forceLoadoutItemProgression,
    injectableJutsus,
    raidQuest,
    sectorExclusiveRaids,
    raidParticipations,
    rankedTopPlayersLP,
    entryInventory,
    activeEventTournaments,
    pets,
    petJutsus,
    dungeonEntryData,
    aiTransformations,
    patrolHome,
    postMap,
    bloodrightJutsuIdentities,
    bloodrightJutsus,
    [cypherHuntRow],
  ] = await Promise.all([
    info.territoryWar ??
      (battleType === "COMBAT" && sector !== undefined
        ? fetchActiveTerritoryWar(client, sector)
        : null),
    // Essentials
    fetchBattleEssentials(
      client,
      info.jutsuEquipLimits,
      battleType === "COMBAT" || battleType === "SHRINE_WAR"
        ? { battleType, sector }
        : undefined,
    ),
    // Battlefield obstacle assets
    fetchBattlefieldAssets(client),
    // Fetch achievements
    fetchAchievementCatalogue(client),
    // Fetch user data
    queryBattleUsers(),
    battleType === "COMBAT" ? selectProtectedMinigameUsers(client, targetIds) : [],
    PvpBattleTypes.includes(battleType) ||
    battleType === "SHRINE_WAR" ||
    info.villageDuty
      ? selectBattleHistoryForInitiateBattle(client, userIds, targetIds)
      : null,
    jutsusIds.length > 0 ? listJutsuByIds(client, jutsusIds) : [],
    itemIds.length > 0 ? listItemsByIds(client, itemIds) : [],
    // Ownership progression for forced loadouts (includes unequipped copies).
    // Kept separate from user.items so unequipped rows are not treated as usable battle items.
    info.forceLoadouts && itemIds.length > 0
      ? listUserItemForInitiateBattle(client, userIds, targetIds, itemIds)
      : [],
    // Fetch all jutsus that can be injected in battle
    fetchInjectableJutsus(client),
    // Fetch raid quest data for boss HP (if applicable)
    battleType === "RAID" && info.raidQuestId
      ? findQuestForInitiateBattle(client, { raidQuestId: info.raidQuestId })
      : null,
    // Fetch exclusive raids for SHRINE_WAR battles (needed for raid activation when shrine is defeated)
    battleType === "SHRINE_WAR" ? listVisibleRaidQuests(client) : [],
    // Preload these participants' battleCount guards for settlement.
    battleType === "RAID" && info.raidQuestId
      ? listRaidParticipationForInitiateBattle(
          client,
          { raidQuestId: info.raidQuestId },
          userIds,
          targetIds,
        )
      : [],
    battleType === "RANKED_PVP"
      ? (info.topPlayersLP ?? fetchSanninRankedPlayers(client))
      : [],
    info.questAttempt &&
    !info.questAttempt.entryPaid &&
    info.questAttempt.quest.content.entryItems?.length
      ? listCarriedQuestItems(
          client,
          info.questAttempt.userId,
          getQuestEntryRequirements(info.questAttempt.quest.content).map(
            ({ itemId }) => itemId,
          ),
        )
      : [],
    // Open-world attacks must not pull waiting event entrants out of their ready checks
    battleType === "COMBAT" ? listTournamentForInitiateBattle(client) : [],
    // Preload the bounded collection so parallel reads remain complete across selection swaps.
    petsAllowedInBattle(battleType)
      ? listUserPetForInitiateBattle(client, userIds, targetIds)
      : [],
    petsAllowedInBattle(battleType)
      ? listJutsuForInitiateBattle3(client, userIds, targetIds)
      : [],
    dungeonEncounter && !dungeonEncounter.runState.entryPaidAt
      ? fetchDungeonEntryData(client, userIds)
      : null,
    // A lone enemy or a dungeon wave may open a boss, as may a lone attack on the creator.
    !info.aiTransformations &&
    ((canBeBoss && (!!dungeonEncounter || targetIds.length === 1)) ||
      (battleType === "COMBAT" && targetIds.length === 1))
      ? listAiTransformations(client)
      : null,
    battleType === "COMBAT" && sector !== undefined
      ? fetchVillageDutyHome(client, sector)
      : undefined,
    // A village can span several biomes. Use the same cached map that located the
    // quest post and snapshot its battle terrain once for combat and replay.
    info.questPostUpdatedAt && sector !== undefined
      ? fetchPublishedSectorMap(client, sector).catch(() => null)
      : null,
    // Bloodright inheritance is resolved during initiation, including injected and lobby jutsu.
    !RankedBattleTypes.includes(battleType)
      ? listBloodrightJutsuIdentities(client)
      : [],
    !RankedBattleTypes.includes(battleType)
      ? listBattleBloodrightJutsus(client, [
          ...userIds,
          ...targetIds,
          ...(info.villageDuty ? [info.villageDuty.userId] : []),
        ])
      : [],
    battleType === "RAID" && info.cypherBoss
      ? selectWarCypherHuntForInitiateBattle(client, info.cypherBoss)
      : [],
  ]);

  if (protectedMinigameTargets.length)
    return errorResponse("That player is protected while playing a minigame.");

  // All map PvP paths share this barrier, including failed robbery battles and scripted callers.
  const rawIntruder = preloadedUsers.find(
    (user) => user.userId === userIds[0] && !user.isAi,
  );
  const intruderReadiness =
    battleType === "COMBAT" &&
    patrolHome &&
    rawIntruder &&
    rawIntruder.villageId !== patrolHome.id &&
    info.actionUserId === rawIntruder.userId
      ? prepareActionReadiness(rawIntruder, settings)
      : undefined;
  // Automatic waking must not let an invader bypass the same patrol an awake visitor faces.
  const intruder =
    intruderReadiness && !intruderReadiness.error
      ? intruderReadiness.user
      : rawIntruder;
  if (
    battleType === "COMBAT" &&
    userIds.length === 1 &&
    patrolHome &&
    intruder &&
    isVillageDutyIntruder(patrolHome, intruder, activeWars)
  ) {
    const [roster, presence, map] = await Promise.all([
      listVillageDutyRoster(client, patrolHome.id),
      listVillageDutyVisitors(client, patrolHome.sector, new Date()),
      fetchPublishedSectorMap(client, patrolHome.sector).catch(() => null),
    ]);
    const interception = await prepareVillageDutyEncounter({
      client,
      userId: intruder.userId,
      sector: patrolHome.sector,
      force: true,
      preload: {
        user: intruder,
        home: patrolHome,
        map,
        roster,
        presence,
        wars: activeWars,
      },
    });
    if (interception?.blocked)
      return errorResponse("The village patrol is updating. Please try again.");
    if (interception?.remaining) {
      if (interception.slot < 0)
        return errorResponse(
          "Village protectors are defending. Defeat the remaining patrol before attacking players here.",
        );
      return await initiateVillageDutyBattle(
        {
          client,
          userIds: [intruder.userId],
          actionUserId: info.actionUserId,
          actionReadiness: intruderReadiness,
          originSocketId: info.originSocketId,
          sector: intruder.sector,
          longitude: intruder.longitude,
          latitude: intruder.latitude,
          forceDefenderVillageId: patrolHome.id,
          shift: interception.shift,
          slot: interception.slot,
          force: true,
          autoCombatFromDefaults: true,
        },
        "VILLAGE_PROTECTOR",
      );
    }
  }

  const dutyEnrollment = info.villageDuty;
  if (
    dutyEnrollment &&
    (!["SHRINE_WAR", "VILLAGE_PROTECTOR"].includes(battleType) ||
      userIds.includes(dutyEnrollment.userId) ||
      !preloadedUsers.some(
        (user) => user.userId === dutyEnrollment.actorId && user.isAi,
      ))
  )
    return errorResponse(
      "This protector has stood down or changed villages. Try again.",
    );

  // Protection waves supply their own targets, so a trial redirect would select the creator again.
  if (protection) {
    const missingNpc = (id: string) =>
      !preloadedUsers.some((user) => user.userId === id && user.isAi);
    if (allyAiIds.some(missingNpc))
      return errorResponse("One of the ally AIs is unavailable");
    if (targetIds.some(missingNpc)) return errorResponse("An attacker is unavailable");
  }

  // A fight with the creator never reaches their account: an open-world attack, or quest
  // content naming them, opens the trial against their stand-in forms. An attack stays bound
  // to their position, as any attack is; quest fights keep their type and objective credit.
  const creator =
    battleType === "COMBAT" ||
    battleType === "QUEST" ||
    battleType === "RANDOM_ENCOUNTER"
      ? preloadedUsers.find(
          (user) =>
            targetIds.includes(user.userId) &&
            !userIds.includes(user.userId) &&
            isCreator(user),
        )
      : undefined;
  if (creator) {
    if (
      battleType === "COMBAT" &&
      (creator.sector !== sector ||
        creator.longitude !== longitude ||
        creator.latitude !== latitude)
    )
      return errorResponse("Attack failed, did the target move?");
    return await initiateBattle(
      {
        ...info,
        targetIds: [CREATOR_TRIAL_FIRST_FORM],
        creatorTrial: { creatorId: creator.userId, username: creator.username },
        aiTransformations: aiTransformations ?? undefined,
      },
      battleType === "COMBAT" ? "OVERWORLD" : battleType,
      scaleGains,
    );
  }

  // A boss's later forms join the fight, so start over to read them with the rest.
  if (
    canBeBoss &&
    aiTransformations &&
    withBossForms(bossFight, aiTransformations) !== bossFight
  ) {
    return await initiateBattle({ ...info, aiTransformations }, battleType, scaleGains);
  }
  if (info.creatorTrial && !encounterWaves) {
    return { success: false, message: "The trial is unavailable" };
  }

  // Start due jutsu levels and crafts before the participants are read for the fight,
  // e.g. an offline opponent's queued jutsu level. Rare, so the participants are read
  // again after due settlement.
  let fetchedUsers = preloadedUsers;
  const queueOwners = fetchedUsers.filter(
    (user) => !user.isAi && hasDueTimedJob(user.queue),
  );
  // Settlement can change resources and receipts outside the combat cache projection,
  // including partial writes before an optional settlement failure.
  let requiresUserRefresh =
    queueOwners.length > 0 ||
    !!info.requiresUserRefresh ||
    !!info.actionReadiness?.userRecovery?.requiresUserRefresh;
  if (queueOwners.length > 0) {
    try {
      await settleDueTimedQueues(client, queueOwners, new Date(), achievements);
      // Dropped jobs also change balances, items and queue rows.
      fetchedUsers = await queryBattleUsers();
    } catch (error) {
      // The fight goes ahead; the queues settle on the next refresh.
      Sentry.captureException(error, {
        level: "warning",
        tags: { source: "battleQueueSettlement" },
      });
    }
  }

  const cookingOwners = fetchedUsers.filter(
    (user) =>
      !user.isAi && user.cookingJobs.some((job) => job.finishesAt <= new Date()),
  );
  if (cookingOwners.length) {
    requiresUserRefresh = true;
    try {
      await Promise.all(
        cookingOwners.map((user) =>
          settleCookingExperience(client, user.userId, user.cookingJobs),
        ),
      );
      fetchedUsers = await queryBattleUsers();
    } catch (error) {
      // Completion receipts remain retryable; Cooking XP does not block combat.
      Sentry.captureException(error, {
        level: "warning",
        tags: { source: "battleCookingSettlement" },
      });
    }
  }

  // Check the final participant snapshot so settlement reloads cannot admit a hidden visitor.
  if (
    dutyEnrollment?.passive &&
    fetchedUsers.some(
      (user) => userIds.includes(user.userId) && isUserCurrentlyStealthed(user),
    )
  )
    return errorResponse("Stealth keeps you hidden from this patrol.");

  // Settlement reloads can observe a cancelled enrollment. Reject before writing battle rows or claims.
  if (
    dutyEnrollment &&
    !fetchedUsers.some((user) => user.userId === dutyEnrollment.actorId && user.isAi)
  )
    return errorResponse(
      "This protector has stood down or changed villages. Try again.",
    );

  if (info.arenaVillage) {
    const actor = fetchedUsers.find((user) => user.userId === info.actionUserId);
    if (
      !actor ||
      (!actor.isOutlaw &&
        !canAccessStructure(
          { ...actor, activeWars },
          "/battlearena",
          info.arenaVillage,
        ))
    )
      return errorResponse("Must be in your allied village to go to arena");
  }

  // Arena selection overlaps readiness, so recheck its rules on the fresh combat
  // participants. Shared AI templates are excluded from the final player claim.
  // Only a boss's opening form was selected; its later forms need no arena listing.
  if (
    (battleType === "ARENA" || battleType === "TRAINING") &&
    (encounterWaves?.[0]?.aiIds ?? targetIds).some((id) => {
      const target = fetchedUsers.find((user) => user.userId === id);
      return !target?.isAi || target.isSummon || !target.inArena;
    })
  ) {
    return errorResponse("No AI found");
  }

  // A newly adopted selection may not exist in the earlier collection snapshot.
  // Reject it before battle writes; the final participant CAS guards later swaps.
  if (
    petsAllowedInBattle(battleType) &&
    fetchedUsers.some(
      (user) =>
        !user.isAi &&
        user.activePetId &&
        !pets.some((pet) => pet.userId === user.userId && pet.id === user.activePetId),
    )
  ) {
    return errorResponse("A companion selection changed. Please try again.");
  }

  if (dungeonEncounter?.runState.pets) {
    const owner = fetchedUsers.find((user) => user.userId === userIds[0]);
    const chosen = dungeonEncounter.runState.pets;
    if (
      !owner ||
      chosen.length !== DUNGEON_SOLO_PETS ||
      new Set(chosen.map((pet) => pet.id)).size !== DUNGEON_SOLO_PETS ||
      chosen.some((selected) => {
        const pet = pets.find(
          (pet) => pet.id === selected.id && pet.userId === owner.userId,
        );
        return (
          !pet?.species ||
          pet.generationStatus !== "READY" ||
          owner.petTask?.petId === pet.id ||
          !canUsePet(pet, owner)
        );
      })
    )
      return errorResponse(
        "Your selected dungeon companions must be fully generated, battle-ready and free of tasks.",
      );
  }
  // Consumed tickets must not contribute equipment stats to the first floor.
  if (dungeonEntryData && dungeonEncounter) {
    const requirements = dungeonRequirements(dungeonEncounter.content);
    for (const owner of fetchedUsers.filter((user) => userIds.includes(user.userId))) {
      const charges = getDungeonEntryCharges(
        requirements,
        dungeonEntryData.inventory.filter((row) => row.userId === owner.userId),
      );
      if (!charges)
        return errorResponse(
          `${owner.username} does not have the required dungeon entry items.`,
        );
      requiresUserRefresh ||= charges.length > 0;
      owner.items = owner.items
        .map((row) => ({
          ...row,
          quantity:
            row.quantity -
            (charges.find((charge) => charge.id === row.id)?.quantity ?? 0),
        }))
        .filter((row) => row.quantity > 0);
    }
  }

  const entryCharges = info.questAttempt
    ? getQuestEntryCharges(info.questAttempt, entryInventory)
    : [];
  if (!entryCharges)
    return errorResponse("You do not have the required entry items in your inventory.");
  const hasEntryCharges = entryCharges.length > 0;
  // Entry receipts and consumed equipment extend beyond the bounded combat cache patch.
  requiresUserRefresh ||= hasEntryCharges;
  // Consumed equipment/consumables must not contribute stats or remain usable in battle.
  for (const player of fetchedUsers.filter(
    (u) => u.userId === info.questAttempt?.userId,
  )) {
    player.items = player.items
      .map((row) => ({
        ...row,
        quantity:
          row.quantity -
          (entryCharges.find((charge) => charge.id === row.id)?.quantity ?? 0),
      }))
      .filter((row) => row.quantity > 0);
  }

  const cacheActor = fetchedUsers.find(
    (user) =>
      user.userId ===
        (info.cacheUserId ??
          info.actionUserId ??
          info.actionReadiness?.initial.userId) &&
      !user.isAi &&
      !user.isSummon,
  );

  const participantsWithTraining = new Set(
    fetchedUsers
      .filter((user) => !user.isAi && !user.isSummon && hasTrainingInProgress(user))
      .map((user) => user.userId),
  );

  // Hunting settlement writes the battle's item quantities and durability back.
  // Preserve the real equipment before combat processing mutates its snapshot.
  const huntingEquipment = info.hunting
    ? (
        fetchedUsers.find((user) => user.userId === info.hunting?.userId)?.items ?? []
      ).map(({ id, quantity, equipped, durability }) => ({
        id,
        quantity,
        equipped,
        durability,
      }))
    : [];

  // Team receipts, solo detachment and route choices must survive until the battle claim.
  // Capture before projection/training mutates the preloaded trackers in memory.
  const questSnapshots = fetchedUsers
    .filter(
      (user) =>
        !user.isAi &&
        (user.questPartyId ||
          hasPendingRouteChoice(user) ||
          user.questData?.some((tracker) =>
            tracker.goals.some((goal) => goal.partyEffectsApplied !== undefined),
          )),
    )
    .map(({ userId, updatedAt }) => ({ userId, updatedAt }));

  if (questEncounter) {
    const failure = projectQuestParty(
      fetchedUsers.filter((user) => userIds.includes(user.userId)),
      questEncounter,
      { sector, longitude, latitude },
    );
    if (failure) return errorResponse(failure);
  }

  // Auto-wake and admission can both settle training before battle quests are projected.
  for (const participant of fetchedUsers) {
    if (
      !participant.isAi &&
      (participant.currentlyTrainingMastery || participant.currentlyTrainingElement)
    ) {
      includeTrainingAchievements(participant, achievements);
    }
  }

  // Recovery is explicit to the requesting actor; opponents and scheduled participants retain strict status checks.
  const actionActorId = info.actionUserId ?? info.actionReadiness?.initial.userId;
  const actionActor =
    actionActorId && [...userIds, ...targetIds].includes(actionActorId)
      ? fetchedUsers.find((user) => user.userId === actionActorId && !user.isAi)
      : undefined;
  if (info.preventAutoWake && actionActor?.status === "ASLEEP")
    return errorResponse(ARENA_WAKE_CONFIRMATION_REQUIRED);
  const actionReadiness =
    actionActor && ["AWAKE", "ASLEEP", "HOSPITALIZED"].includes(actionActor.status)
      ? prepareActionReadiness(
          { ...actionActor, maxEnergy: calcMaxEnergy(actionActor) },
          settings,
        )
      : undefined;
  if (actionReadiness?.error) return errorResponse(actionReadiness.error);

  // Capture real awake recovery before combat normalizes stats or changes loadouts.
  const energyRegeneration = Object.fromEntries(
    fetchedUsers.map((user) => [
      user.userId,
      calcActiveUserRegen({ ...user, status: "AWAKE" }, settings, false),
    ]),
  );

  const energyRegenerationPeriods = Object.fromEntries(
    fetchedUsers.map((user) => [
      user.userId,
      getTimedRegenerationPeriods(
        energyRegeneration[user.userId] ?? 0,
        regenerationBuffs(user).filter((buff) => buff.expiresAt > user.regenAt),
      ),
    ]),
  );

  const energyCapacity = Object.fromEntries(
    fetchedUsers.map((user) => [user.userId, calcMaxEnergy(user)]),
  );

  // Settle authorized pre-combat training from the already loaded participant snapshots.
  // Battle claims commit these gains with status; ordinary partial claims retain earned training.
  // The same settlement as an account refresh (`settleQueuedTraining`), written back in
  // bulk with the battle claim below. Temporary combat pools are discarded on release,
  // so store any recovery earned before admission without applying the encounter's effects.
  const recoverQuestPools =
    !!info.forceKeepPools &&
    !info.combatLesson &&
    ["QUEST", "OVERWORLD", "RANDOM_ENCOUNTER"].includes(battleType) &&
    fetchedUsers.some((user) => !user.isAi && regenTicksSince(user.regenAt) > 0);
  const settlePoolRecovery =
    !!info.tournamentGame || !!info.combatLesson || recoverQuestPools;
  const queuedTraining = settleQueuedBattleTraining(
    fetchedUsers,
    settings,
    energyCapacity,
    settlePoolRecovery,
  );

  if (actionActor && actionReadiness?.notice) {
    // Queue settlement owns spent Energy; recovery must not refund training completed in this admission.
    const queued = queuedTraining.find(
      (entry) => entry.user.userId === actionActor.userId,
    );
    if (queued?.energy) actionReadiness.set.curEnergy = queued.energy.curEnergy;
    if (queued && actionReadiness.initial.status === "HOSPITALIZED") {
      // Hospital recovery preserves the queue gains committed by the participant claim.
      if (queued.energy || settlePoolRecovery) {
        for (const pool of PoolTypes) {
          const { cur, max } = getPoolKeys(pool);
          actionActor[cur] = Math.round(
            Math.min(queued.original[cur] + queued.regen, queued.original[max]),
          );
        }
      }
      Object.assign(actionActor, actionReadiness.set);
      actionActor.maxEnergy = calcMaxEnergy(actionActor);
      actionReadiness.set.maxEnergy = actionActor.maxEnergy;
      actionReadiness.user = { ...actionActor };
      actionReadiness.userRecovery = getActionRecoveryUpdate(
        actionReadiness.initial,
        actionReadiness.user,
        [
          ...Object.keys(actionReadiness.set),
          ...Object.keys(queued.mastery?.update ?? {}),
          ...(queued.amount > 0 ? ["petExperience"] : []),
        ] as (keyof UserData)[],
        settings,
        actionActor.regenAt,
      );
    } else {
      Object.assign(actionActor, actionReadiness.user);
    }
  }

  // Settlement starts from committed recovery before combat normalizes stats or loadouts.
  const profileCacheSnapshots = Object.fromEntries(
    fetchedUsers
      .filter((user) => !user.isAi && !user.isSummon)
      .map((user) => [
        user.userId,
        {
          ...captureCombatCacheSnapshot(user),
          ...(battleType === "QUICK_PVP"
            ? {
                quickPools: {
                  maxHealth: user.maxHealth,
                  maxStamina: user.maxStamina,
                  maxChakra: user.maxChakra,
                },
              }
            : {}),
          hadTrainingQueue: participantsWithTraining.has(user.userId),
        },
      ]),
  );

  // Completed training can unlock worn gear; capture yield before combat mutates its sources.
  if (info.hunting) {
    const hunter = fetchedUsers.find((user) => user.userId === info.hunting?.userId);
    info.hunting.huntingBonusQuantity = hunter
      ? getActivityBonuses(hunter).huntingBonusQuantity
      : 0;
  }

  // If we have forced loadouts, overwrite user items and jutsus appropriately
  if (info.forceLoadouts && info.forceLoadouts.length > 0) {
    applyForcedLoadouts(
      fetchedUsers,
      info.forceLoadouts,
      loadoutItems,
      loadoutJutsus,
      forceLoadoutItemProgression,
    );
  }

  let background: CombatBiome = info.biome ?? "default";
  if (
    background === "default" &&
    postMap &&
    longitude !== undefined &&
    latitude !== undefined
  ) {
    background =
      getSectorTile(postMap, { x: longitude, y: latitude })?.battleBiome ?? "default";
  }

  // If background is default and we have a sector, determine biome from the global tile
  if (background === "default" && sector !== undefined) {
    const map = mapData as unknown as GlobalMapData;
    const tile = map.tiles[sector];
    if (tile) {
      background = getBiomeFromTileType(tile.t);
    }
  }

  // Allies must be NPC templates, never extra player accounts.
  if (allyAiIds.some((id) => !fetchedUsers.find((u) => u.userId === id)?.isAi)) {
    return errorResponse("One of the ally AIs is unavailable");
  }

  // Clone each occurrence: one NPC template may appear repeatedly or on both teams.
  const users = [...userIds, ...allyAiIds, ...targetIds]
    .map((id) => structuredClone(fetchedUsers.find((u) => u.userId === id)))
    .filter((u): u is NonNullable<typeof u> => u !== undefined);

  if (
    encounterWaves &&
    (users.length !== userIds.length + allyAiIds.length + targetIds.length ||
      users.slice(userIds.length).some((u) => !u.isAi))
  )
    return errorResponse(
      protection
        ? "An attacker is unavailable"
        : dungeonEncounter
          ? "A dungeon enemy is unavailable"
          : "The trial is unavailable",
    );

  if (
    info.combatLesson &&
    (battleType !== "QUEST" ||
      userIds.length !== 1 ||
      allyAiIds.length ||
      targetIds.length !== 1 ||
      users.length !== 2 ||
      users[0]?.isAi ||
      !users[1]?.isAi)
  )
    return errorResponse("Combat lessons require one student and one AI opponent");

  // The trial opens against the creator themself; only later forms carry a machine's name.
  const openingForm = info.creatorTrial && users[userIds.length];
  if (openingForm && info.creatorTrial)
    openingForm.username = info.creatorTrial.username;

  // Recheck pre-existing shrine parties too: approval may have selected their sector later.
  if (battleType === "SHRINE_WAR" && !info.warCamp) {
    for (const activeWar of activeWars.filter((w) => w.rules)) {
      const objective = getWarObjectives(activeWar).find(
        (o) => o.sector === info.sector,
      );
      if (!objective) continue;
      for (const attacker of users.filter(
        (u) => userIds.includes(u.userId) && !u.isAi,
      )) {
        const side = getWarSide(activeWar, attacker.villageId, attacker.userId);
        if (
          !side ||
          side === objective.villageId ||
          objective.destroyed ||
          !isObjectiveWarActive(activeWar) ||
          !areWarObjectivesRevealed(activeWar, side)
        )
          return errorResponse(
            "This objective shrine is unavailable until active combat and completed espionage",
          );
      }
    }
  }

  // Political identity is independent of battle teams and stays fixed through result collection.
  const territoryCompetitors = Object.fromEntries(
    users
      .filter((user) => !user.isAi)
      .map((user) => [user.userId, getTerritoryCompetitor(user)]),
  );
  if (battleType === "TERRITORY_WAR") {
    if (
      !territoryWarEvent ||
      territoryWarEvent.resolvedAt ||
      territoryWarEvent.endsAt <= new Date() ||
      userIds.length < 1 ||
      userIds.length > TERRITORY_WAR_TEAM_SIZE ||
      targetIds.length !== 1 ||
      targetIds[0] !== territoryWarEvent.guardianId ||
      !info.clanBattle
    )
      return errorResponse("This Territory War is no longer available");
    const competitors = userIds.map((id) => territoryCompetitors[id]?.id);
    if (
      competitors.some((id) => !id || id !== competitors[0]) ||
      users.some(
        (user) =>
          !user.isAi &&
          (user.sector !== territoryWarEvent.sector ||
            user.status !== "QUEUED" ||
            user.isBanned),
      )
    )
      return errorResponse(
        "All teammates must represent the same village or faction and be queued in the event sector",
      );
  }

  // Hide some information from quests
  users.forEach((user) => {
    user.userQuests?.forEach((q) => {
      controlShownQuestLocationInformation(q.quest, user);
    });
  });
  // The ordered input keeps the initiating player first and each ally before the targets.
  const leftSideUserCount = [...userIds, ...allyAiIds].filter((id) =>
    fetchedUsers.some((u) => u.userId === id),
  ).length;

  // Dress only the cloned defender’s opening form. Keep the AI identity for loadout and
  // quest credit. The encounter snapshot also gives replay the same look without a map read.
  const source = info.questBattleSource;
  if (
    source &&
    battleType === "QUEST" &&
    !info.creatorTrial &&
    info.targetIds.length === 1
  ) {
    const opponent = users[leftSideUserCount];
    const encounter = users[0]?.userQuests.find((q) => q.questId === source.questId)
      ?.quest?.content.encounter;
    const step = encounter?.steps.find((s) => s.objectiveId === source.objectiveId);
    if (opponent?.isAi && step?.opponentName) {
      opponent.username = step.opponentName;
      const avatar = step.opponentPortrait;
      const outfit = avatar && resolveNpcOutfit({ avatar });
      // Template cosmetics could cover the resident’s clothes. Snapshot the map outfit
      // itself, falling back to the template if the portrait is no longer registered.
      if (outfit) {
        Object.assign(opponent, {
          avatar,
          spriteAppearance: { ...outfit.appearance, npcOutfit: true },
        } satisfies Pick<BattleUserState, "avatar" | "spriteAppearance">);
      }
    }
  }

  // Check if the villageData is in a pvp enabled zone
  const sectorData = villages.find((v) => v.sector === sector);

  // Wake Island blanket PvP protection, toggled by WAKE_ISLAND_PVP_PROTECTION
  if (
    WAKE_ISLAND_PVP_PROTECTION &&
    sector === MAP_WAKE_ISLAND_SECTOR &&
    battleType === "COMBAT"
  ) {
    return errorResponse("Cannot attack players in Wake Island");
  }

  // Surviving entrants in running tournaments wait for their ready checks
  if (
    battleType === "COMBAT" &&
    users.some(
      (u) =>
        targetIds.includes(u.userId) &&
        !u.isAi &&
        activeEventTournaments.some(
          (t) => t.eventData && isActiveEventEntrant(t.eventData, u.userId),
        ),
    )
  ) {
    return errorResponse(
      "This player is registered for an ongoing tournament and can't be attacked",
    );
  }

  if (sectorData?.pvpDisabled && battleType === "COMBAT") {
    // Check if any non-protected users are trying to attack protected village members
    const protectedVillageId = sectorData.id;
    const attackers = users.filter((u) => userIds.includes(u.userId) && !u.isAi);
    const defenders = users.filter((u) => targetIds.includes(u.userId) && !u.isAi);

    // Check if any defender is from the protected village
    const hasProtectedDefender = defenders.some(
      (user) => user.villageId === protectedVillageId,
    );

    // Check if any attacker is NOT from the protected village
    const hasNonProtectedAttacker = attackers.some(
      (user) => user.villageId !== protectedVillageId,
    );

    // Block if non-protected users are trying to attack protected village members
    if (hasProtectedDefender && hasNonProtectedAttacker) {
      return errorResponse("Cannot attack members of this protected village");
    }
  }

  // Calculate battle width and height
  const rightSideUserCount = encounterWaves
    ? Math.max(...encounterWaves.map((wave) => wave.aiIds.length))
    : users.length - leftSideUserCount;
  const gridSize = getBattleSize(
    battleType,
    users[0]?.level ?? 0,
    leftSideUserCount,
    rightSideUserCount,
    !!info.coop || !!info.raidQuestId || !!protection || !!info.cypherBoss,
  );
  if (!gridSize) return errorResponse("Too many NPCs for this battlefield");
  if (info.combatLesson)
    gridSize.width = Math.max(
      gridSize.width,
      (curriculum[info.combatLesson].distance ?? 1) + 5,
    );

  const balanceParticipants = Object.fromEntries(
    users
      .filter((u) => !u.isAi)
      .map((u) => [u.userId, { level: u.level, rank: u.rank, turnOrder: 0 }]),
  );

  // Team bracket eligibility uses the initiating player; village and activity guards still apply to every member.
  const now = new Date();
  const nonAiTargets = users.filter((u) => targetIds.includes(u.userId) && !u.isAi);

  // AI rows are excluded from the battle-start claim below (one shared row backs
  // every fight against a given AI), so the update's location predicate does not
  // verify an AI target's position. Enforce the COMBAT proximity rule against
  // the fetched snapshot instead, mirroring the SQL predicate applied to players.
  if (battleType === "COMBAT") {
    const movedAiTarget = users.find(
      (u) =>
        u.isAi &&
        targetIds.includes(u.userId) &&
        ((sector !== undefined && u.sector !== sector) ||
          (longitude !== undefined && u.longitude !== longitude) ||
          (latitude !== undefined && u.latitude !== latitude)),
    );
    if (movedAiTarget) {
      return errorResponse("Attack failed, did the target move?");
    }
  }

  const QUEUED_BATTLES = [
    "TERRITORY_WAR",
    "RANKED_PVP",
    "QUICK_PVP",
    "CLAN_BATTLE",
    "KAGE_PVP",
    "RAID",
  ];
  const isQueuedBattle = QUEUED_BATTLES.includes(battleType);
  const isAutoBattle = AutoBattleTypes.includes(battleType);
  const isShrineBattle = battleType === "SHRINE_WAR";

  // Loop through each user
  for (const i of users.keys()) {
    // Get the user
    const user = users[i];
    if (!user) return errorResponse("Could not find expected user");

    if (info.kageMatch && userIds.includes(user.userId)) {
      const reason = getKageEligibility(user, info.kageMatch.villageId);
      if (reason) return errorResponse(reason);
    }

    // If user is banned
    if (user.isBanned) return errorResponse(`${user.username} is banned`);

    // Force defender village id
    if (info.forceDefenderVillageId && targetIds.includes(user.userId)) {
      user.villageId = info.forceDefenderVillageId;
    }

    // Check if user is asleep
    // Scheduled title fights claim both participants directly from ordinary play.
    if (battleType === "KAGE_PVP") {
      if (!user.isAi && user.status !== "AWAKE")
        return errorResponse(
          `${user.username} must be awake and free of other activities`,
        );
    } else if (!isAutoBattle && !user.isAi) {
      // For other battles, check if user status is appropriate (skip AI users)
      const isOk = dungeonEncounter
        ? user.status === "QUEUED"
        : info.caravan
          ? user.status ===
            (info.caravan.guardIds.includes(user.userId) ? "QUEUED" : "AWAKE")
          : isQueuedBattle
            ? user.status === "QUEUED"
            : isShrineBattle
              ? ["AWAKE", "QUEUED"].includes(user.status)
              : user.status === "AWAKE" ||
                (battleType === "QUEST" &&
                  isBetweenPyramidBattles(user) &&
                  info.questAttempt?.isolated &&
                  getIsolatedPyramid(user)?.id === info.questAttempt.id &&
                  info.questBattleSource?.questId === info.questAttempt.questId);
      if (!isOk) {
        return errorResponse(
          actionStatusMessage(
            user.status,
            userIds.includes(user.userId) ? "You" : user.username,
          ),
        );
      }
    }

    // Rank restrictions
    if (battleType === "COMBAT") {
      if (userIds.includes(user.userId)) {
        if (RANKS_RESTRICTED_FROM_PVP.includes(user.rank)) {
          return errorResponse("Need to rank up to do PvP combat");
        }
      } else {
        if (RANKS_RESTRICTED_FROM_PVP.includes(user.rank) && !user.isAi) {
          return errorResponse("Cannot attack students & genin");
        }
      }
    }

    // XP Bracket restrictions — same bracket, higher, or one below; immunity lift and war exemptions
    if (battleType === "COMBAT" && userIds.includes(user.userId)) {
      const restriction = getAttackRestriction({
        user,
        isLeadAttacker: user.userId === userIds[0],
        targets: nonAiTargets,
        activeWars,
        relations,
        now,
      });
      if (restriction) return errorResponse(restriction);
    }

    // Scale targets
    if (info.scaleTarget && i >= leftSideUserCount && users[0]) {
      user.level = users[0].level;
      scaleUserStats(user, user.isAi ? "ai" : "player");
    }

    // Manually Assign Stats
    if (info.targetStatDistribution && i >= leftSideUserCount) {
      manuallyAssignUserStats(user, info.targetStatDistribution);
    }
    if (info.userStatDistribution && userIds.includes(user.userId)) {
      manuallyAssignUserStats(user, info.userStatDistribution);
    }

    // Both Arena PvP queues use endgame caps independently of earned rank.
    const isRankedBattle = RankedBattleTypes.includes(battleType);
    capUserStats(
      user,
      isRankedBattle || battleType === "QUICK_PVP" ? "ELITE JONIN" : user.rank,
    );

    // Add achievements to users for tracking
    user.userQuests.push(...mockAchievementHistoryEntries(achievements, user));
  }

  // Check immunity on defenders
  if (
    battleType === "COMBAT" &&
    users
      .filter((u) => targetIds.includes(u.userId))
      .some((u) => u.immunityUntil > new Date())
  ) {
    return errorResponse("One of the targets is immune from combat.");
  }

  // Repeat PvP fights within 60 minutes divide reward scaling (and human shrine-war XP)
  // Friendly NPCs do not increase the reward for defeating the authored enemies.
  // Timed defenses can end before any attacker falls. Pay the single-fight rate
  // regardless of how many enemies the author schedules for later waves.
  let rewardScaling = protection?.survivalRounds
    ? scaleGains
    : (scaleGains * (users.length - allyAiIds.length)) / 2;
  const repeatOpponentScaling =
    rewardScaling / ((previousBattleResults?.[0]?.count ?? 0) + 1);
  if (PvpBattleTypes.includes(battleType)) {
    rewardScaling = repeatOpponentScaling;
  }
  // Human shrine fights and duty copies share repeat-opponent PvP XP scaling without reducing shrine rewards.
  const pvpExperienceScaling =
    info.villageDuty ||
    (battleType === "SHRINE_WAR" &&
      users.some((user) => !user.isAi && userIds.includes(user.userId)) &&
      users.some((user) => !user.isAi && targetIds.includes(user.userId)))
      ? repeatOpponentScaling
      : undefined;

  const openingUsers = encounterWaves
    ? users.slice(0, leftSideUserCount + (encounterWaves[0]?.aiIds.length ?? 0))
    : users;
  const summonSourceIds = protection ? new Set<string>() : undefined;
  const waveOptions = {
    settings,
    relations,
    wars: activeWars,
    villages,
    defaultProfile,
    battleType,
    aiEncounter: !!info.warCamp,
    width: gridSize.width,
    height: gridSize.height,
    hide: false,
    isSummon: false,
    // Share raw summon reads across the opening wave and concurrent future waves.
    summonTemplateCache: new Map<string, Promise<CombatQueryUser[]>>(),
    summonSourceIds,
  };
  const processed = await processUsersForBattle(client, {
    ...waveOptions,
    isCypherRaid: battleType === "RAID" && !!info.cypherBoss,
    users: openingUsers,
    leftSideUserIds: userIds,
    leftSideUserCount,
    questIds: [
      info.questBattleSource?.questId,
      info.questAttempt?.questId,
      questEncounter?.quest.id,
    ].filter((id): id is string => !!id),
    petPreload: {
      pets,
      selectedPetIdsByOwner: dungeonEncounter?.runState.pets
        ? { [userIds[0]!]: dungeonEncounter.runState.pets.map((pet) => pet.id) }
        : undefined,
      ownerRanks: Object.fromEntries(
        fetchedUsers
          .filter((user) => !user.isAi)
          .map((user) => [user.userId, user.rank]),
      ),
      abilitiesByOwner: Object.fromEntries(
        fetchedUsers
          .filter((user) => !user.isAi)
          .map((user) => [
            user.userId,
            {
              jutsus: petJutsus,
              skills: user.userSkills,
            },
          ]),
      ),
    },
  }).catch(handleSummonPreloadError);
  if (processed instanceof Error) return errorResponse(processed.message);
  const { userEffects, usersState, extraState, initialDurability, groundEffects } =
    processed;

  if (
    dungeonEncounter?.runState.pets &&
    usersState.filter((user) => user.petId && user.controllerId === userIds[0])
      .length !== DUNGEON_SOLO_PETS
  )
    return errorResponse(
      "Both selected dungeon companions must be able to join the battlefield.",
    );
  if (protection) {
    const allyIds = usersState
      .filter((u) => u.direction === "left" && u.isAi && !u.isSummon)
      .map((u) => u.userId);
    if (allyIds.length !== allyAiIds.length)
      return errorResponse("A protected ally is unavailable");
    extraState.protection = {
      allyIds,
      waves: protection.waves.length,
      survivalRounds: protection.survivalRounds,
    };
  }
  if (encounterWaves) {
    // Jutsus granted mid-battle can summon fighters from any wave.
    if (summonSourceIds) {
      for (const jutsu of injectableJutsus)
        for (const effect of jutsu.effects)
          if (effect.type === "summon") summonSourceIds.add(effect.aiId);
    }
    let offset = openingUsers.length;
    const encounter = await prepareEncounterWaves(
      encounterWaves,
      processed,
      (wave) => {
        // Reserve each slice before concurrent preparation can yield.
        const waveUsers = users.slice(offset, offset + wave.aiIds.length);
        offset += wave.aiIds.length;
        return processUsersForBattle(client, {
          ...waveOptions,
          users: waveUsers,
          leftSideUserCount: 0,
        });
      },
      summonSourceIds,
    ).catch(handleSummonPreloadError);
    if (encounter instanceof Error) return errorResponse(encounter.message);
    extraState.encounter = encounter;
  }
  if (info.creatorTrial) extraState.creatorTrial = info.creatorTrial;
  if (dungeonEncounter) {
    extraState.dungeon = {
      runId: dungeonEncounter.runId,
      runVersion: dungeonEncounter.runVersion,
      runState: {
        ...dungeonEncounter.runState,
        battlePublished: true,
        ...(dungeonEntryData ? { entryPaidAt: Date.now() } : {}),
      },
      totalFloors: dungeonEncounter.totalFloors,
      roomKind: dungeonEncounter.roomKind,
      expiresAt: dungeonEncounter.expiresAt,
      lastActionRound: Object.fromEntries(userIds.map((id) => [id, 0])),
    };
  }

  if (info.kageMatch) extraState.kageMatch = info.kageMatch;
  if (info.caravan) extraState.caravan = info.caravan;
  if (info.villageDuty) {
    const { villageId, userId, actorId, startedAt, slot } = info.villageDuty;
    extraState.villageDuty = { villageId, userId, actorId, startedAt, slot };
  }

  if (info.tournamentGame) {
    extraState.tournamentGameId = info.tournamentGame.id;
    extraState.tournamentAiOnly = info.tournamentGame.aiOnly;
  }

  // Hand requested users' turns to their own AI profile (auto combat). Gated on
  // AutoCombatBattleTypes so callers cannot enable it for unsupported battles.
  // The tutorial's fights teach manual control, so a player still in the
  // tutorial fights them by hand whatever their stored default or the caller says.
  const tutorialGuidedUserIds = users
    .filter((u) =>
      isTutorialGuidedBattle(u, {
        opponentIds: info.targetIds,
        questId: info.questBattleSource?.questId,
      }),
    )
    .map((u) => u.userId);
  if (!info.combatLesson && tutorialGuidedUserIds.length > 0) {
    extraState.tutorialGuided = true;
    // The first fights open within reach, so the lesson is one move and a strike.
    placeTutorialOpponentsNearby(
      usersState,
      tutorialGuidedUserIds,
      gridSize.width,
      gridSize.height,
    );
  }
  const autoCombatUserIds = [
    ...(info.autoCombatUserIds ?? []),
    ...(info.autoCombatFromDefaults
      ? users
          .filter(
            (u) =>
              !u.isAi &&
              u.defaultAutoCombat &&
              (userIds.includes(u.userId) ||
                (!!info.caravan && info.targetIds.includes(u.userId))),
          )
          .map((u) => u.userId)
      : []),
  ].filter((userId) => !tutorialGuidedUserIds.includes(userId));
  // A ManualStartBattleTypes battle starts on auto for every human participant,
  // on either side, who opted in with defaultPvpAutoCombat. Scheduled title
  // fights keep the mode agreed before the match.
  const pvpAutoCombatUserIds =
    ManualStartBattleTypes.includes(battleType) && !info.kageMatch
      ? users
          .filter(
            (u) =>
              !u.isAi &&
              u.defaultPvpAutoCombat &&
              !tutorialGuidedUserIds.includes(u.userId),
          )
          .map((u) => u.userId)
      : [];
  const startingAutoUserIds = [
    ...(AutoCombatBattleTypes.includes(battleType) ||
    info.tournamentGame ||
    info.kageMatch?.ai
      ? autoCombatUserIds
      : []),
    ...pvpAutoCombatUserIds,
  ];
  if (startingAutoUserIds.length) {
    usersState.forEach((user) => {
      if (
        !user.isAi &&
        !user.isSummon &&
        startingAutoUserIds.includes(user.controllerId)
      ) {
        user.isAutoCombat = true;
      }
    });
  }

  for (const user of usersState.filter(
    (u) => !u.isAi && userIds.includes(u.controllerId),
  )) {
    addQuestStartingEffects(
      user,
      userEffects,
      info.startingEffects ?? [],
      `quest-${info.questAttempt?.questId ?? "battle"}`,
    );
  }

  // Apply pool adjustments to base values for all users with pool effects at battle start
  syncPoolAdjustments(usersState, userEffects);

  if (info.givePools !== undefined) {
    for (const user of usersState.filter(
      (u) => !u.isAi && userIds.includes(u.controllerId),
    )) {
      user.curHealth =
        (getEffectiveMaxPool(user, userEffects, "Health") * info.givePools) / 100;
      user.curChakra =
        (getEffectiveMaxPool(user, userEffects, "Chakra") * info.givePools) / 100;
      user.curStamina =
        (getEffectiveMaxPool(user, userEffects, "Stamina") * info.givePools) / 100;
    }
  }

  // Mastery tags from the bloodline, skills and gear count from the first action
  refreshMasteries(usersState, userEffects);

  // The first fight falls to the strikes of one turn, before the double acts.
  if (extraState.tutorialGuided) {
    fitFirstFightHealth({
      usersState,
      usersEffects: userEffects,
      playerIds: tutorialGuidedUserIds,
      preBattleGearModifiers: extraState.preBattleGearModifiers ?? {},
      config: dmgConfig,
    });
  }

  if (info.combatLesson) {
    const player = usersState.find((u) => u.userId === userIds[0]);
    const opponent = usersState.find(
      (u) => u.controllerId === targetIds[0] && !u.isSummon,
    );
    if (!player || !opponent?.isAi)
      return errorResponse("The lesson opponent is unavailable");
    usersState.splice(0, usersState.length, player, opponent);
    prepareCombatLesson(
      info.combatLesson,
      player,
      opponent,
      extraState,
      userEffects,
      dmgConfig,
      !info.questBattleSource,
    );
  }

  // Set attacker to be the agressor
  if (usersState[0]) usersState[0].isAggressor = true;

  // Handle RAID battle boss HP
  let raidInitialBossHp: number | undefined;
  if (battleType === "RAID" && info.raidQuestId && raidQuest) {
    // Fall back to max health if current health is null/undefined
    const raidBossCurrent =
      raidQuest.raidBossCurrentHealth ?? raidQuest.raidBossMaxHealth;
    if (raidBossCurrent !== undefined && raidBossCurrent !== null) {
      // Find the boss (the target AI) and set their HP to the raid's current boss HP
      const boss = usersState.find((u) => targetIds.includes(u.controllerId) && u.isAi);
      if (boss) {
        raidInitialBossHp = raidBossCurrent;
        // Set boss maxHealth first (use higher of AI max and raid max), then curHealth
        const raidMaxHp = raidQuest.raidBossMaxHealth ?? boss.maxHealth;
        boss.maxHealth = Math.max(boss.maxHealth, raidMaxHp);
        boss.curHealth = Math.min(boss.maxHealth, raidBossCurrent);
        // Set chakra and stamina equal to max health for raid bosses
        boss.maxChakra = boss.maxHealth;
        boss.curChakra = boss.maxHealth;
        boss.maxStamina = boss.maxHealth;
        boss.curStamina = boss.maxHealth;
      }
    }
  }

  // Handle Cypher Hunt persistent boss HP
  let cypherBossState: CompleteBattle["extraState"]["cypherBoss"];
  if (battleType === "RAID" && info.cypherBoss) {
    if (
      !cypherHuntRow?.decryptedAt ||
      cypherHuntRow.resolvedAt ||
      cypherHuntRow.endsAt <= new Date() ||
      cypherHuntRow.bossCurrentHealth <= 0
    ) {
      return errorResponse("This Cypher Hunt boss is no longer active");
    }
    const boss = usersState.find((u) => targetIds.includes(u.controllerId) && u.isAi);
    if (boss) {
      boss.maxHealth = Math.max(boss.maxHealth, cypherHuntRow.bossMaxHealth);
      boss.curHealth = Math.min(boss.maxHealth, cypherHuntRow.bossCurrentHealth);
      boss.maxChakra = boss.maxHealth;
      boss.curChakra = boss.maxHealth;
      boss.maxStamina = boss.maxHealth;
      boss.curStamina = boss.maxHealth;
      cypherBossState = {
        ...info.cypherBoss,
        initialBossHp: boss.curHealth,
        queueClaim: info.raidQueueClaim,
      };
    }
  }

  // Starting ground effects
  if (info.combatLesson) {
    groundEffects.length = 0;
    if (info.combatLesson === "Crossing")
      groundEffects.push(startingBarrier(ID_ACADEMY_BARRIER, 3, 2));
  } else groundEffects.push(...rollStartingGroundEffects(assets, gridSize, usersState));

  // Figure out who starts in the battle
  const attackerFirst = !info.combatLesson && !PvpBattleTypes.includes(battleType);
  const activeUser = usersState
    .sort((a, b) => b.initiative - a.initiative)
    .filter((u) => u.curHealth > 0);
  const activeUserId = attackerFirst ? users[0]?.userId : activeUser[0]?.userId;
  // Only head-to-head human battles have an unambiguous first/second player cohort.
  if (
    users.length === 2 &&
    users.every((u) => !u.isAi) &&
    activeUserId &&
    balanceParticipants[activeUserId]
  ) {
    for (const [id, snapshot] of Object.entries(balanceParticipants)) {
      snapshot.turnOrder = id === activeUserId ? 1 : 2;
    }
  }
  extraState.balanceParticipants = balanceParticipants;

  // When to start the battle
  const startTime = !PvpBattleTypes.includes(battleType)
    ? new Date()
    : secondsFromNow(COMBAT_LOBBY_SECONDS);

  // Insert battle entry into DB
  const battleId =
    info.coop?.battleId ??
    info.clanBattle?.battleId ??
    info.tournamentGame?.battleId ??
    info.kageMatch?.battleId ??
    info.villageDuty?.battleId ??
    info.caravan?.battleId ??
    nanoid();

  // Rows the status update below is expected to claim, used as the CAS guard
  const allParticipantIds = getBattleClaimIds({
    battleType,
    userIds,
    targetIds,
    participants: users,
  });
  const expectedRows = allParticipantIds.length;

  // Handle stealth breaking for combat
  // Defenders always have stealth broken (force break)
  // Attackers roll to keep stealth based on their stealth stat
  const stealthBreakUserIds: string[] = [];

  // Defenders always lose stealth
  if (!info.tournamentGame && !AutoBattleTypes.includes(battleType)) {
    stealthBreakUserIds.push(...targetIds);
  }

  // Attackers roll to see if they keep stealth
  for (const userId of userIds) {
    const user = users.find((u) => u.userId === userId);
    if (!info.combatLesson && !info.tournamentGame && user?.stealthActive) {
      const keepStealth = rollStealthKeep(user.stealth);
      if (!keepStealth) {
        stealthBreakUserIds.push(userId);
      }
    }
  }

  // Identify COMBAT aggressors against preloaded human war enemies, including enemy war allies.
  // Stamp participation in the guarded battle-start update so the claim and timer are atomic.
  const warAggressorIds =
    battleType === "COMBAT" || battleType === "QUICK_PVP"
      ? userIds.filter((uid) => {
          const attacker = users.find((u) => u.userId === uid);
          return (
            !!attacker &&
            !attacker.isAi &&
            nonAiTargets.some(
              (target) => getWarRelationship(activeWars, attacker, target) === "ENEMY",
            )
          );
        })
      : battleType === "SHRINE_WAR"
        ? userIds
        : [];

  // Initiating PvP or a shrine attack lifts the attacker's bracket immunity for the 30-minute
  // retaliation window, so anyone from any bracket can hit them back. Stamped here at attack initiation
  // (not battle end) so the window starts when the attack lands and abandoned/lost fights still expose
  // the aggressor. The window pauses while the aggressor is in combat.
  const combatTargetsRealPlayer =
    battleType === "COMBAT" &&
    targetIds.some((tid) => {
      const target = users.find((u) => u.userId === tid);
      return !!target && !target.isAi;
    });
  const bracketImmunityAggressorIds =
    combatTargetsRealPlayer || battleType === "SHRINE_WAR" ? userIds : [];

  const queuedParticipants = queuedTraining.filter((entry) =>
    allParticipantIds.includes(entry.user.userId),
  );
  const queueUpdate = buildQueuedTrainingClaim(
    queuedParticipants,
    energyCapacity,
    settlePoolRecovery,
  );

  if (actionReadiness?.notice && actionActor) {
    // The existing participant claim commits recovery together with BATTLE; no standalone wake can overwrite it.
    for (const [key, value] of Object.entries(actionReadiness.set)) {
      if (key === "status") continue;
      const column = userData[key as keyof UserData];
      const fallback = queueUpdate[key] ?? column;
      queueUpdate[key] =
        sql`CASE WHEN ${userData.userId} = ${actionActor.userId} THEN ${value instanceof SQL ? value : sql.param(value, column)} ELSE ${fallback} END`;
    }
    queueUpdate.updatedAt = sql`CASE WHEN ${userData.userId} = ${actionActor.userId} THEN ${nextSnapshotSql(userData.updatedAt)} ELSE ${queueUpdate.updatedAt ?? userData.updatedAt} END`;
  }

  // Actor-specific copies keep one player's purchases out of every other loadout.
  if (!RankedBattleTypes.includes(battleType)) {
    extraState.bloodrightChanges = {};
    const catalog = [
      ...bloodrightJutsus,
      ...Object.values(extraState.jutsus),
      ...injectableJutsus,
    ];
    for (const user of users) {
      const actors = usersState.filter(
        (actor) =>
          actor.controllerId === user.userId &&
          !actor.isSummon &&
          ((actor.isOriginal && (!actor.isAi || actor.isVillageDutyCopy)) ||
            (!user.isAi && AutoBattleTypes.includes(battleType))),
      );
      if (!actors.length) continue;
      const options = (user.bloodline?.bloodrightOptions ?? []).filter(
        (option) =>
          option.bloodlineId === user.bloodlineId &&
          option.jutsu?.bloodlineId === user.bloodlineId &&
          user.bloodright.some((entry) => entry.optionId === option.id),
      );
      if (options.length) {
        const changes = buildBloodrightChanges(
          catalog,
          options,
          bloodrightJutsuIdentities,
        );
        for (const actor of actors)
          extraState.bloodrightChanges[actor.userId] = changes;
      }
    }
  }

  // Capture injectable jutsu availability for the controller's action prediction.
  for (const user of usersState) {
    user.skillLockedJutsuIds =
      user.activeSkillIds === undefined
        ? []
        : injectableJutsus
            .filter((jutsu) => !hasRequiredSkill(jutsu, user))
            .map((jutsu) => jutsu.id);
  }

  // Only a real payment creates a receipt; paid floors retain their preloaded receipt.
  if (info.questAttempt && hasEntryCharges) {
    const entry = extraState.userQuests[info.questAttempt.userId]?.find(
      (row) => row.questId === info.questAttempt?.questId,
    );
    if (entry) entry.entryPaid = true;
  }
  const equipCaps = buildJutsuEquipCaps(
    jutsuEquipLimits,
    RankedBattleTypes.includes(battleType) ? "ranked" : "unranked",
  );
  for (const participant of usersState) {
    if (participant.isAi && !participant.isVillageDutyCopy) continue;
    const selected = participant.jutsus.filter((entry) => entry.equipped);
    const accepted = computeJutsuLoadoutCapAssignments({
      caps: equipCaps,
      jutsuIds: selected.map((entry) => entry.jutsuId),
      userjutsus: selected.flatMap((entry) => {
        // Catalogs stay complete until the battle row is written.
        const definition = extraState.jutsus[entry.jutsuId] as Jutsu | undefined;
        return definition ? [{ jutsuId: entry.jutsuId, jutsu: definition }] : [];
      }),
      maxEquip: selected.length,
    }).equipIds;
    participant.jutsus = participant.jutsus.filter(
      (entry) => !entry.equipped || accepted.includes(entry.jutsuId),
    );
  }
  // Settlement uses this admission key in its existing account CAS without another database read.
  const siloWindow = getResourceSiloWindow(startTime);
  if (
    battleType === "COMBAT" &&
    sector === MAP_WAR_TORN_BATTLEGROUND_SECTOR &&
    siloWindow.active
  )
    extraState.resourceSiloWindowId = siloWindow.id;

  // Freeze consent for this fight so sharing a later clear cannot expose an earlier one.
  const privateWarCampUserId =
    info.warCamp && actionActor?.hideWarCommanderBattles
      ? actionActor.userId
      : undefined;

  // The battle as stored; a start that requests it returns it masked for its actor.
  let startedBattle: CompleteBattle | undefined;
  /**
   * Persist the preloaded battle and return the participant claim and any settled failure.
   * Dungeon floors, first payments, event launches and hunts pass their transaction, whose
   * writes run one at a time in order (see `runBattleWrites`); a failure there throws and
   * rolls back. Other battles send independent writes together and settle all siblings
   * before cleanup.
   */
  const createBattle = async (client: DrizzleClient) => {
    extraState.replayVersion = -1;
    extraState.replayCapturedAt = Date.now();
    const initialBattle: CompleteBattle = {
      id: battleId,
      battleType,
      background,
      usersState,
      usersEffects: userEffects,
      groundEffects,
      width: gridSize.width,
      height: gridSize.height,
      extraState,
      version: 1,
      round: 1,
      activeUserId: activeUserId ?? null,
      createdAt: startTime,
      updatedAt: startTime,
      roundStartAt: startTime,
      rewardScaling,
      forceKeepPools: info.forceKeepPools ?? false,
    };
    const storedBattle: CompleteBattle = {
      ...initialBattle,
      extraState: buildStoredExtraState(
        extraState,
        {
          profileCacheSnapshots,
          pvpExperienceScaling,
          ...(battleType === "QUICK_PVP" && {
            quickPvpMissionEligible: previousBattleResults?.[0]?.quickMatches === 0,
          }),
          energyRewardEligible: (previousBattleResults?.[0]?.count ?? 0) === 0,
          energyRegeneration,
          energyRegenerationPeriods,
          energyCapacity,
          dmgConfig,
          sharedCooldowns,
          settings,
          initialDurability,
          hunting: info.hunting,
          questBattleSource: info.questBattleSource,
          lessonAtPost: info.combatLesson && info.questPostUpdatedAt ? true : undefined,
          warCamp: info.warCamp,
          privateWarCampUserId,
          aiEncounter: info.warCamp ? true : undefined,
          cypherBoss: cypherBossState,
          territoryWar: territoryWarEvent
            ? { id: territoryWarEvent.id, competitors: territoryCompetitors }
            : undefined,
          raidQuestId: info.raidQuestId,
          raidInitialBossHp,
          raidStartBattleCount: Object.fromEntries(
            raidParticipations.map((p) => [p.userId, p.battleCount]),
          ),
          sectorExclusiveRaids,
          topPlayersLP: rankedTopPlayersLP,
        },
        injectableJutsus,
      ),
    };
    startedBattle = storedBattle;
    // Each write is started by its runner: an async helper such as createAction sends its
    // statement as soon as it is called, which would overlap the others on a transaction.
    const results = await runBattleWrites(client, [
      () => insertBattleForCreateBattle(client, storedBattle),
      () =>
        insertBattleHistoryForCreateBattle(
          client,
          userIds,
          targetIds,
          battleId,
          battleType,
          !!privateWarCampUserId,
        ),
      () =>
        updateUserDataForCreateBattle(
          client,
          queueUpdate,
          battleId,
          { ...info, actionReadiness },
          battleType,
          userIds,
          stealthBreakUserIds,
          warAggressorIds,
          bracketImmunityAggressorIds,
          allParticipantIds,
          fetchedUsers,
          sector,
          huntingEquipment,
          questSnapshots,
          users,
          queuedParticipants,
          questEncounter,
          dungeonEncounter,
          longitude,
          latitude,
        ),
      () =>
        createAction(client, initialBattle, [
          {
            battleRound: 0,
            battleVersion: -1,
            description: "Battle begins.",
            appliedEffects: [],
            actionId: "start",
            replay: {
              format: 2,
              kind: "start",
              state: captureBattleReplay(initialBattle, extraState.replayCapturedAt),
            },
          },
        ]),
      ...(battleType === "TOURNAMENT"
        ? [
            () =>
              updateTournamentMatchForCreateBattle(
                client,
                battleId,
                userIds,
                targetIds,
              ),
          ]
        : []),
    ]);
    // Carry failures through training settlement and compensation after every sibling finishes.
    const failed = results.find((result) => result.status === "rejected");
    const claimedUsers = results[2];
    return {
      claimedUsers:
        claimedUsers.status === "fulfilled" ? claimedUsers.value : undefined,
      failed,
    };
  };
  const claimedEveryone = (created: Awaited<ReturnType<typeof createBattle>>) =>
    created.claimedUsers?.rowsAffected === expectedRows;
  const attempt = info.questAttempt;
  let result: Awaited<ReturnType<typeof createBattle>>;
  // Every dungeon floor commits its playable battle with the publication/recovery fence.
  // First entry additionally commits all ticket stacks and its attempt receipt in that commit.
  if (dungeonEncounter && extraState.dungeon) {
    const committed = await commitDungeonEntryBattle({
      client,
      data: dungeonEntryData,
      runId: dungeonEncounter.runId,
      dungeonId: dungeonEncounter.dungeonId,
      battleId,
      version: dungeonEncounter.runVersion,
      state: extraState.dungeon.runState,
      content: dungeonEncounter.content,
      users: fetchedUsers.filter((user) => userIds.includes(user.userId)),
      createBattle,
      didClaim: (result) => !result.failed && claimedEveryone(result),
    });
    if (!committed.success) return errorResponse(committed.message);
    result = committed.result;
  } else if (attempt && hasEntryCharges) {
    const player = users.find((u) => u.userId === attempt.userId);
    const committed = await commitQuestEntryBattle({
      client,
      attempt,
      items: entryInventory,
      role: player ? getContentRole(player) : "USER",
      createBattle,
      didClaim: claimedEveryone,
    });
    if (!committed.success) return errorResponse(committed.message);
    result = committed.result;
  } else if (info.kageMatch) {
    // The match receipt, battle and both participant claims commit together. A failed
    // preload or write consumes neither the slot nor a daily/weekly challenge allowance.
    // A single guarded UPDATE cannot also insert the battle/history; throwing on a
    // partial participant claim rolls back all writes instead of publishing half a fight.
    const m = info.kageMatch;
    const changed = "Match admission changed. Refresh the schedule and try again.";
    const committed = await commitBattleAdmission({
      client,
      createBattle,
      didClaim: claimedEveryone,
      claimFailedMessage: changed,
      admit: async (tx, reject) => {
        const launchAt = new Date();
        // Consume consent with the receipt and participant claims so a rejected
        // launch restores the invitation rather than publishing half a fight.
        const leader = await updateVillageForInitiateBattle(tx, m, launchAt);
        if (leader.rowsAffected !== 1) reject(changed);
        const receipt = await updateKageDefendedChallengesForInitiateBattle(
          tx,
          battleId,
          launchAt,
          m,
        );
        if (receipt.rowsAffected !== 1) reject(changed);
      },
    });
    if (!committed.success) return errorResponse(committed.message);
    result = committed.result;
  } else if (info.hunting) {
    // The session reservation, battle/history inserts and guarded character claim must
    // commit together. The character claim also settles queued training and recovery;
    // a single CAS cannot cover those rows or undo them after a partial admission.
    const meta = info.hunting;
    const changed = "Your hunting session changed. Refresh the board and try again.";
    const committed = await commitBattleAdmission({
      client,
      createBattle,
      didClaim: claimedEveryone,
      claimFailedMessage: changed,
      admit: async (tx, reject) => {
        // Reserve only while the accepted session and allowance remain unchanged.
        const session = await updateHuntingSessionForInitiateBattle(
          tx,
          battleId,
          meta,
          sector,
        );
        if (session.rowsAffected !== 1) reject(changed);
      },
    });
    if (!committed.success) return errorResponse(committed.message);
    result = committed.result;
  } else if (info.tournamentGame || privateWarCampUserId || info.cypherBoss) {
    // A failed Cypher start reopens its queue. The group UPDATE cannot also insert
    // the battle, history and replay, so roll back the claims and fight counts together.
    // A private camp's opening replay must never become readable without its history
    // restriction. A single UPDATE cannot publish both inserts and the participant claims.
    // For tournaments, compensating a partial claim cannot undo the training and
    // pool recovery already applied to the first participant.
    const committed = await commitBattleAdmission({
      client,
      createBattle,
      didClaim: claimedEveryone,
      claimFailedMessage: "Attack failed, did the target move?",
    });
    if (!committed.success) return errorResponse(committed.message);
    result = committed.result;
  } else {
    result = await createBattle(client);
  }

  if (
    queuedParticipants.some(
      (entry) => entry.energy?.completed.length || entry.mastery?.completed.length,
    )
  ) {
    // A partial multi-participant claim still legitimately settles the rows it claimed.
    const claimedIds =
      result.claimedUsers?.rowsAffected === expectedRows
        ? allParticipantIds
        : (await listUserDataForInitiateBattle(client, battleId)).map(
            (row) => row.userId,
          );
    const claimed = queuedParticipants.filter((entry) =>
      claimedIds.includes(entry.user.userId),
    );
    const logs = buildQueuedTrainingLogs(claimed);
    if (logs.length) {
      try {
        await insertTrainingLogForInitiateBattle(client, logs);
      } catch (error) {
        Sentry.captureException(error, { tags: { source: "energyTrainingQueueLog" } });
      }
    }
  }

  // Undo only this battle's claims and rows, including successful siblings of a failed write.
  if (result.failed || result.claimedUsers?.rowsAffected !== expectedRows) {
    const recoveryActorId = actionReadiness?.userRecovery?.userId;
    // A separate actor receipt proves recovery committed and compensation still owns its activity.
    const [actorCompensation] = await Promise.all([
      updateUserDataForInitiateBattle(
        client,
        info,
        battleType,
        battleId,
        recoveryActorId ? eq(userData.userId, recoveryActorId) : undefined,
      ),
      recoveryActorId
        ? updateUserDataForInitiateBattle(
            client,
            info,
            battleType,
            battleId,
            ne(userData.userId, recoveryActorId),
          )
        : undefined,
      deleteBattleById(client, battleId),
      deleteBattleHistoryByBattleId(client, battleId),
      deleteBattleActionsByBattleId(client, battleId),
    ]);
    if (result.failed) throw result.failed.reason;
    const failure = errorResponse("Attack failed, did the target move?");
    if (!recoveryActorId || !actionReadiness) return failure;
    if (actorCompensation.rowsAffected !== 1) {
      // Neither an aggregate claim nor a lost compensation guard proves the actor recovered.
      return {
        ...failure,
        userRecovery: { userId: recoveryActorId, requiresUserRefresh: true },
      };
    }
    const isolatedActor =
      info.questAttempt?.isolated && info.questAttempt.userId === recoveryActorId;
    const activity =
      !isolatedActor &&
      (battleType === "QUICK_PVP" ||
        battleType === "RANKED_PVP" ||
        (battleType === "TERRITORY_WAR" && info.clanBattle))
        ? null
        : getActionRecoveryActivity(actionReadiness.user, {
            status: isolatedActor ? "BATTLE" : "AWAKE",
            battleId: null,
          });
    return actionReadinessResponse(
      failure,
      {
        ...actionReadiness,
        // Participant claims publish training history and can settle fields beyond recovery.
        trainingLogs: [],
        userRecovery: { userId: recoveryActorId, requiresUserRefresh: true },
      },
      client,
      activity,
    );
  }

  if (actionReadiness?.userRecovery) {
    actionReadiness.userRecovery.activity = getActionRecoveryActivity(
      actionReadiness.user,
      { status: "BATTLE", battleId },
    );
  }
  if (startedBattle && PvpBattleTypes.includes(battleType)) {
    const admitted = startedBattle;
    runAfterResponse(() => recordOpening(client, admitted, -1));
  }
  announcePvpBattle(client, {
    battleId,
    battleType,
    users: usersState,
    playerIds: fetchedUsers.filter((user) => !user.isAi).map((user) => user.userId),
    spar: info.sparAnnouncement,
    tournament: !!info.tournamentGame,
  });
  // Push websockets message to target
  notifyBattleDefenders(client, {
    battleId,
    battleType,
    initiatorIds: info.userIds,
    users,
  });
  // Keep human fighters on the sector map as combat markers so nearby players
  // can see who is fighting. AI templates are not sector-map entities and must
  // not be broadcast. Auto-battles stay off this broadcast. The battle is committed,
  // so the fan-out runs after the response and a failed publication never reports
  // it as failed: battle polling restores navigation for a client that missed it.
  if (!AutoBattleTypes.includes(battleType)) {
    const userRecovery = actionReadiness?.userRecovery
      ? superjson.serialize(actionReadiness.userRecovery)
      : undefined;
    runAfterResponse(async () => {
      try {
        await Promise.all(
          users
            .filter((user) => !user.isAi)
            .map(async (user) => {
              await Promise.all([
                pusher.trigger(user.userId, "event", {
                  type: "battle",
                  battleId,
                  // Match push recipients; initiating fighters stay silent across their tabs.
                  isDefender: !info.userIds.includes(user.userId),
                  ...(user.userId === actionActorId && info.originSocketId
                    ? { originSocketId: info.originSocketId }
                    : {}),
                  ...(user.userId === actionActorId && userRecovery
                    ? { userRecovery }
                    : {}),
                }),
                updateUserOnMap(pusher, user.sector, {
                  ...user,
                  stealthActive:
                    user.stealthActive && !stealthBreakUserIds.includes(user.userId),
                  status: "BATTLE",
                  battleId,
                }),
              ]);
            }),
        );
      } catch (error) {
        Sentry.captureException(error, { tags: { source: "battlePublication" } });
        await flushSafe();
      }
    });
  }

  const userUpdate = getCombatAdmissionUserUpdate({
    cacheActor,
    requiresUserRefresh,
    allParticipantIds,
    queuedParticipants,
    battleType,
    warAggressorIds,
    bracketImmunityAggressorIds,
    now,
    battleId,
    stealthBreakUserIds,
    isTournament: !!info.tournamentGame || !!info.combatLesson,
    hasRecoveryProjection: !!actionReadiness?.userRecovery?.userPatch,
    recoveredEnergy:
      typeof actionReadiness?.set.curEnergy === "number"
        ? actionReadiness.set.curEnergy
        : undefined,
    isAttacker: userIds.includes(cacheActor?.userId ?? ""),
  });
  return actionReadinessResponse(
    {
      success: true,
      message: "You have attacked",
      battleId,
      ...(info.returnBattle && actionActor && startedBattle
        ? { battle: maskStartedBattle(startedBattle, actionActor.userId) }
        : {}),
      requiresUserRefresh,
      ...userUpdate,
    },
    // Participant settlement publishes training history; recovery only ends the hospital activity here.
    actionReadiness ? { ...actionReadiness, trainingLogs: [] } : undefined,
    client,
    actionReadiness?.userRecovery?.activity,
  );
};

/**
 * Jutsu that can be injected in battle, with definitions from `jutsuDefinitions`. Each
 * call decodes its own copies, so battle state may merge them freely. A definition edited
 * between the revision read and hydration falls back to reading the complete rows.
 */
const fetchInjectableJutsus = async (client: DrizzleClient) => {
  const revisions = await selectInjectableJutsuRevisions(client);
  const definitions = await jutsuDefinitions.hydrate(client, revisions);
  return definitions
    ? revisions.map((revision) => definitions(revision))
    : await listJutsuForInitiateBattle2(client);
};

const summonCycleCause = Symbol("summonCycle");

/** Expected content failures use the mutation response contract; other failures still propagate. */
const handleSummonPreloadError = (error: unknown) => {
  if (
    error instanceof Error &&
    (error.cause === summonCycleCause || error.cause === battlePlacementCause)
  )
    return error;
  throw error;
};

/** Check recursive loads; references satisfied within a batch already terminate. */
const assertAcyclicSummons = (dependencies: Map<string, Set<string>>) => {
  const visited = new Set<string>();
  const path: string[] = [];
  const stack = new Map<string, number>();
  const visit = (id: string) => {
    const cycleStart = stack.get(id);
    if (cycleStart !== undefined) {
      throw new Error(
        `Cannot start battle: cyclic summon definitions (${[...path.slice(cycleStart), id].join(" → ")}). Please report this to staff.`,
        { cause: summonCycleCause },
      );
    }
    if (visited.has(id)) return;
    visited.add(id);
    stack.set(id, path.length);
    path.push(id);
    for (const target of dependencies.get(id) ?? []) visit(target);
    path.pop();
    stack.delete(id);
  };
  for (const id of dependencies.keys()) visit(id);
};

/**
 * Transform preloaded combat participants into battle state and shared static data.
 * An ordered `leftSideUserCount` takes precedence over ID-based team membership,
 * allowing copies of the same NPC template on opposite sides. Lobby and summon
 * callers may use `leftSideUserIds` instead. Spawn cells are allocated without reuse;
 * initiation validates capacity before calling this function.
 * Companion species summons join initiation's preload so their effect dispatch needs no reads.
 * Ranked players normalize to endgame levels; other Elite players retain earned milestone levels.
 * Recursive summon loads reject cycles; references satisfied by the same batch remain valid.
 * Animation relations become rendering-only snapshots; reprocessed combatants keep
 * their existing snapshots so live assignment edits cannot change an ongoing battle.
 *
 * @param client - Database client for participant processing that requires persisted state.
 * @param info - Preloaded users, combat relations, team boundary and battlefield dimensions.
 * @returns User and ground effects, combatant states, durability and static `extraState` data.
 */
export const processUsersForBattle = async (
  client: DrizzleClient,
  info: {
    users: CombatQueryUser[];
    settings: GameSetting[];
    relations: VillageAlliance[];
    wars: BattleWar[];
    villages: Pick<Village, "id" | "sector">[];
    defaultProfile: AiProfile;
    battleType: BattleType;
    /** PvE-only content is allowed: a War Camp commander fight (content filter only). */
    aiEncounter?: boolean;
    isCypherRaid?: boolean;
    hide: boolean;
    leftSideUserIds?: string[];
    /** Ordered team boundary, allowing the same AI template on opposing teams. */
    leftSideUserCount?: number;
    isSummon: boolean;
    /** Owning attempts must remain available even when authored as achievements. */
    questIds?: string[];
    /** Raw rows shared only within one preparation; every transformation receives a clone. */
    summonTemplateCache?: Map<string, Promise<CombatQueryUser[]>>;
    /** Collect references across all protection waves and their nested summons. */
    summonSourceIds?: Set<string>;
    width: number;
    height: number;
    petPreload?: Pick<
      Parameters<typeof addPetsToBattle>[0],
      "pets" | "ownerRanks" | "abilitiesByOwner" | "selectedPetIdsByOwner"
    >;
  },
  summonDependencies = new Map<string, Set<string>>(),
) => {
  // Destructure
  const {
    users,
    settings,
    relations,
    battleType,
    hide,
    leftSideUserIds,
    leftSideUserCount,
    width,
    height,
  } = info;
  // Snapshot owner-specific variants before building battle state. Action processing
  // subsequently resolves cosmetics entirely from extraState, without database reads.
  const linkedJutsuReskins = await fetchBloodlineJutsuReskins(
    client,
    users
      .filter((user) => !user.isAi && user.bloodlineReskinId)
      .map((user) => user.userId),
  );
  for (const user of users) {
    user.jutsus = user.jutsus.map((owned) => ({
      ...owned,
      linkedReskin:
        linkedJutsuReskins.find(
          (row) =>
            row.userId === user.userId &&
            row.jutsu.reskinParentJutsuId === owned.jutsuId,
        )?.jutsu ?? null,
    }));
  }
  const isRankedBattle = RankedBattleTypes.includes(battleType);
  // Collect user effects here
  const userEffects: UserEffect[] = [];
  const groundEffects: GroundEffect[] = [];
  const enemySkills: NonNullable<ExtraState["enemySkills"]> = {};
  const pendingSkillEffects: {
    creatorId: string;
    skillId: string;
    effects: UserEffect[];
    level: number;
  }[] = [];
  const spawnLocations =
    !hide && (leftSideUserCount !== undefined || leftSideUserIds?.length)
      ? allocateBattleSpawnLocations(
          users,
          (index) =>
            leftSideUserCount !== undefined
              ? index < leftSideUserCount
                ? "left"
                : "right"
              : leftSideUserIds?.includes(users[index]?.userId ?? "")
                ? "left"
                : "right",
          width,
          height,
        )
      : new Map<number, { x: number; y: number }>();

  const batchUserIds = new Set(users.map((user) => user.userId));
  const requestedSummonIds = new Set<string>();
  const collectSummons = (
    effects: readonly ZodAllTags[],
    dependencies?: Set<string>,
  ) => {
    for (const effect of effects) {
      if (effect.type !== "summon") continue;
      const { aiId } = effect;
      // Same-batch actors are summon sources but need no recursive preload.
      info.summonSourceIds?.add(aiId);
      if (batchUserIds.has(aiId)) continue;
      requestedSummonIds.add(aiId);
      dependencies?.add(aiId);
    }
  };
  // Companion skills share the summon preload pipeline with character abilities.
  for (const pet of info.petPreload?.pets ?? []) {
    collectSummons(pet.species?.effects ?? []);
  }

  const worldWars = info.wars.filter(isWorldWar);
  // Loop through users and transform to ProcessingBattleUser
  const usersState: ProcessingBattleUser[] = users.map((inputUser, index) => {
    const { isVillageDutyCopy } = inputUser;
    const usesPlayerLoadout = !inputUser.isAi || !!isVillageDutyCopy;
    const dependencies = summonDependencies.get(inputUser.userId) ?? new Set<string>();
    // Build the processing user object with all required fields
    const user: ProcessingBattleUser = {
      ...inputUser,
      // Only avatar reaches public battle state. Preserve a light-only NPC portrait
      // before masking, without exposing extra player fields or changing template matching.
      avatar: usesPlayerLoadout
        ? inputUser.avatar
        : inputUser.avatar || inputUser.avatarLight,
      // Capture existence before use gates remove unavailable replacements. Reprocessing
      // retains the snapshot even when its equipped record was filtered out.
      hasBasicAttackReplacement:
        inputUser.hasBasicAttackReplacement ??
        (!!inputUser.basicAttackJutsuId &&
          inputUser.jutsus.some(
            (owned) =>
              owned.jutsuId === inputUser.basicAttackJutsuId &&
              owned.equipped &&
              !!owned.jutsu,
          )),
      // Freeze the choice before bloodline processing and later profile edits, including ranked battles.
      preferredDamageElement: getPreferredDamageElement(inputUser),
      spriteAnimations: inputUser.spriteAnimationBindings
        ? snapshotSpriteAnimations(inputUser.spriteAnimationBindings)
        : (inputUser.spriteAnimations ?? {}),
      // Set controllerID and mark this user as the original
      controllerId: inputUser.userId,
      enemySkillIds: [],
      userId: inputUser.isAi ? nanoid() : inputUser.userId,
      // The ordered boundary distinguishes duplicate templates on opposing teams.
      direction: (
        leftSideUserCount !== undefined
          ? index < leftSideUserCount
          : leftSideUserIds?.includes(inputUser.userId)
      )
        ? "left"
        : "right",
      // Set the updated at to now, so that action bar starts at 0
      updatedAt: new Date(),
      // If no village, set to syndicate
      villageId: inputUser.villageId || VILLAGE_SYNDICATE_ID,
      // Set all users to not be agressors by default
      isAggressor: false,
      // Initialize processing-specific fields (will be set below)
      highestGenerals: [],
      round: 0,
      iAmHere: false,
      originalLevel: inputUser.level,
      originalLongitude: inputUser.longitude,
      originalLatitude: inputUser.latitude,
      actionPoints: 100,
      isOriginal: true,
      isSummon: info.isSummon,
      usedGenerals: { strength: 0, intelligence: 0, willpower: 0, speed: 0 },
      usedStats: {
        offence: 0,
        defence: 0,
      },
      leftBattle: false,
      fledBattle: false,
      moneyStolen: 0,
      allyVillage: false,
      usedActions: [],
      usedTagTypes: [],
      damageDealt: 0,
      enmity: 0,
      initiative: 0,
      basicActions: [],
      sageModeActivated: inputUser.sageModeActivated ?? false,
      sageModeActivatedRound: inputUser.sageModeActivatedRound ?? null,
      sageModeExpiresRound: inputUser.sageModeExpiresRound ?? null,
      sageModeUsedThisBattle: inputUser.sageModeUsedThisBattle ?? false,
      // Add default AI profile if not set
      aiProfile: inputUser.aiProfile ?? info.defaultProfile,
      // Compatibility fields for ReturnedUserState (populated later during conversion)
      relationIds: [],
      // Initialize jutsus and items (will be processed below)
      jutsus: inputUser.jutsus
        .filter((uj) => {
          if (!uj.jutsu) {
            console.error(`Jutsu not found for UserJutsu ${uj.id}`);
            return false;
          }
          return true;
        })
        .map((uj) => ({
          ...uj,
          lastUsedRound: -uj.jutsu.cooldown,
          originalCooldown: uj.jutsu.cooldown,
        })),
      items: inputUser.items
        .filter((ui) => {
          if (!ui.item) {
            console.error(`Item not found for UserItem ${ui.id}`);
            return false;
          }
          return true;
        })
        .map((ui) => ({
          ...ui,
          lastUsedRound: -ui.item.cooldown,
          originalCooldown: ui.item.cooldown,
        })),
    };

    // Add regen to pools. Pools are not updated "live" in the database, but rather are calculated on the frontend
    // Therefore we need to calculate the current pools here, before inserting the user into battle
    const baseRegen = calcActiveUserRegen(user, settings, false);
    const restored =
      inputUser.status === "BATTLE"
        ? 0
        : getTimedRegenerationGain(
            baseRegen,
            regenerationBuffs(inputUser),
            // Lobby reconstruction reads this timestamp from battle JSON.
            new Date(user.regenAt),
            regenTicksSince(user.regenAt),
            REGEN_SECONDS,
          );
    user.curHealth = Math.min(user.curHealth + restored, user.maxHealth);
    user.curChakra = Math.min(user.curChakra + restored, user.maxChakra);
    user.curStamina = Math.min(user.curStamina + restored, user.maxStamina);

    // Reskin bloodline if needed
    if (user.bloodline && inputUser.activeReskin) {
      user.bloodline = getReskinnedBloodline(user.bloodline, inputUser.activeReskin);
    }

    // For kage challenges, set health/chakra/stamina to full
    if (["KAGE_AI", "KAGE_PVP"].includes(battleType)) {
      user.curHealth = user.maxHealth;
      user.curChakra = user.maxChakra;
      user.curStamina = user.maxStamina;
    }

    // Ranked and Quick PvP players use the endgame level and pools regardless of their progression.
    if ((isRankedBattle || battleType === "QUICK_PVP") && !user.isAi) {
      user.maxHealth = calcHP(MAX_PLAYER_LEVEL);
      user.maxChakra = calcCP(MAX_PLAYER_LEVEL);
      user.maxStamina = calcSP(MAX_PLAYER_LEVEL);
      user.curHealth = user.maxHealth;
      user.curChakra = user.maxChakra;
      user.curStamina = user.maxStamina;
      user.level = MAX_PLAYER_LEVEL;
      user.experience = calcLevelRequirements(MAX_PLAYER_LEVEL);
      user.rank = "ELITE JONIN";
      user.medicalExperience = 100000;
    }

    // Add highest generals to user
    user.highestGenerals = getHighestGenerals(user);

    // Fight at the XP-derived effective level, not the stored level, since some things scale
    // with level. This raises level holders and, by design, lags a user who just leveled up.
    // Arena PvP queues keep their normalized level.
    if (!isRankedBattle && battleType !== "QUICK_PVP") {
      user.level = getEffectiveLevel(user);
    }

    // Default locaton
    if (hide) {
      user.longitude = 0;
      user.latitude = 0;
      user.curHealth = 0;
    } else if (leftSideUserCount !== undefined || leftSideUserIds?.length) {
      const location = spawnLocations.get(index);
      if (!location) throw new Error("No free battle spawn locations");

      user.longitude = location.x;
      user.latitude = location.y;
    }

    if (
      (battleType === "COMBAT" || battleType === "SHRINE_WAR" || info.isCypherRaid) &&
      isWarMercenary(info.wars, user.userId)
    ) {
      user.isMasked = true;
      user.username = "Mercenary";
      user.spriteAppearance = anonymousSpriteAppearance();
      user.avatar = IMG_AVATAR_DEFAULT;
      user.avatarLight = IMG_AVATAR_DEFAULT;
    }

    // Hide ANBU members who are being attacked (defenders)
    if (
      !user.isMasked &&
      user.anbuId &&
      user.anbuSquad &&
      battleType === "COMBAT" &&
      !leftSideUserIds?.includes(user.userId)
    ) {
      user.username = "ANBU Member";
      user.spriteAppearance = anonymousSpriteAppearance(true);
      user.avatar = user.anbuSquad.image;
      user.avatarLight = user.anbuSquad.image;
    }

    // For ally village check later
    const ownSector = user.sector === user.village?.sector;

    const fitsBattle = (usage: BattleUsageType) =>
      fitsBattleUsage(battleType, usage, info.aiEncounter);

    const requirementSkills = user.userSkills;
    user.activeSkillIds = usesPlayerLoadout
      ? requirementSkills
          .filter((skill) => skill.activated)
          .map((skill) => skill.skillId)
      : undefined;
    // Furniture never enters battle, even when old inventory rows still have an
    // equipment slot or drop chance. Cards enter only as an AI's droppable loot, so the
    // settlement can roll them; as non-action items they are never usable. Filter before
    // mastery and jutsu item gates.
    user.items = user.items.filter(
      (ui) =>
        ui.item.itemType !== "FURNITURE" &&
        ui.item.itemType !== "COSMETIC" &&
        (ui.item.itemType !== "CARD" ||
          (!usesPlayerLoadout && ui.dropChancePerc > 0)) &&
        (!usesPlayerLoadout ||
          hasRequiredSkill(ui.item, { userSkills: requirementSkills })),
    );

    // The mastery sources this battle applies; ranked battles skip bloodline and skills
    const wearer = {
      ...user,
      isAi: !usesPlayerLoadout,
      bloodline: isRankedBattle ? null : user.bloodline,
      userSkills: isRankedBattle ? [] : user.userSkills,
      titles: isRankedBattle ? [] : inputUser.titles,
      items: user.items.filter((ui) => fitsBattle(ui.item.battleUsageType)),
    };
    // Unequip worn gear that cannot work this battle before the jutsu filter and the
    // keystone read the equipped state; left equipped, it would lose durability for nothing.
    // Never saved, so repairing it or training the mastery restores it.
    user.items
      .filter(
        (ui) =>
          ui.equipped !== "NONE" &&
          isWornGear(ui.item) &&
          isWornGearDisabled(ui, wearer, isRankedBattle),
      )
      .forEach((ui) => {
        ui.equipped = "NONE";
      });
    const gateMasteries = effectiveMasteries(wearer);

    // Capture the unlocked element's passive once; action processing uses only battle state.
    const trainedElement = activeTrainedElement(user);
    if (trainedElement && !isRankedBattle) {
      userEffects.push(
        realizePassiveEffect({
          tag: IncreaseDamageGivenTag.parse({
            power: ELEMENTAL_MASTERY_BOOST,
            elements: [trainedElement],
            target: "SELF",
          }) as UserEffect,
          user,
          actionId: "elemental-mastery",
          level: user.level,
          fromType: "elementalMastery",
        }),
      );
    }

    // Ranked replaces unique bloodline effects with a uniform, sealable damage bonus.
    if (user.bloodline) {
      const effects = isRankedBattle
        ? user.isAi
          ? []
          : [{ ...RANKED_BLOODLINE_DAMAGE_TAG }]
        : (user.bloodline.effects ?? []).filter((effect) => !isActivityBonus(effect));
      effects.forEach((effect: unknown) => {
        userEffects.push(
          realizePassiveEffect({
            tag: effect as UserEffect,
            user,
            actionId: user.bloodline?.id ?? "initial",
            level: user.level,
            fromType: "bloodline",
          }),
        );
      });
    }

    // Add skill tree effects
    if (user.userSkills && user.userSkills.length > 0 && !isRankedBattle) {
      user.userSkills.forEach(
        (userSkill: {
          skillId: string;
          skill: { target?: string; effects?: unknown[] };
        }) => {
          const skill = {
            ...userSkill.skill,
            effects: (userSkill.skill.effects as UserEffect[] | undefined)?.filter(
              (effect) => !isActivityBonus(effect),
            ),
          };
          if (!skill?.effects || skill.effects.length === 0) return;

          // Self-targeted effects can be applied immediately
          if (!skill.target || skill.target === "SELF") {
            skill.effects.forEach((effect: unknown) => {
              userEffects.push(
                realizePassiveEffect({
                  tag: effect as UserEffect,
                  user: user,
                  actionId: userSkill.skillId,
                  level: user.level,
                  fromType: "skill",
                }),
              );
            });
          } else if (skill.target === "ENEMIES") {
            user.enemySkillIds ??= [];
            user.enemySkillIds.push(userSkill.skillId);
            enemySkills[userSkill.skillId] = structuredClone(skill.effects);
            collectSummons(skill.effects, dependencies);
          } else if (skill.target === "ALLIES") {
            pendingSkillEffects.push({
              creatorId: user.userId,
              skillId: userSkill.skillId,
              effects: skill.effects as unknown as UserEffect[],
              level: user.level,
            });
          }
        },
      );
      user.userSkills = []; // Reset to avoid storing in battle table
    }

    if (!isRankedBattle) {
      for (const owned of inputUser.titles ?? []) {
        for (const effect of owned.effects) {
          if (effect.type !== "increasemastery") continue;
          userEffects.push(
            realizePassiveEffect({
              tag: titleCombatTag(effect) as UserEffect,
              user,
              actionId: owned.titleId,
              level: 0,
              // Clear cannot remove permanent ownership bonuses; reuse the protected skill source.
              fromType: "skill",
            }),
          );
        }
      }
    }
    // Ownership was resolved at initiation; actions only consume realized battle effects.
    delete user.titles;

    for (const buff of inputUser.raidBuffs ?? []) {
      if (buff.expiresAt <= new Date()) continue;
      for (const effect of buff.effects) {
        if (effect.type === "increaseregeneration" || isActivityBonus(effect)) continue;
        const realized = realizePassiveEffect({
          tag: { ...effect, rounds: undefined, powerPerLevel: 0 } as UserEffect,
          user,
          actionId: buff.id,
          level: 0,
          fromType: "item",
        });
        realized.timedBuffExpiresAt = buff.expiresAt.getTime();
        userEffects.push(realized);
      }
    }
    user.raidBuffs = undefined;

    // Add users effects to the battle
    if (user.effects.length > 0) {
      user.effects.forEach((effect: unknown) => {
        userEffects.push(
          realizePassiveEffect({
            tag: effect as UserEffect,
            user: user,
            actionId: "initial",
            level: user.level,
            fromType: "bloodline",
          }),
        );
      });
      user.effects = []; // Reset to avoid storing in battle table
    }

    // Filter and process jutsus - DO NOT apply reskins here, they are applied dynamically
    // in userJutsuToAction to ensure each user sees their own reskin.
    // user.userSkills was cleared for storage above; gates read the captured skills.
    const gateUser = {
      ...user,
      isAi: !usesPlayerLoadout,
      userSkills: requirementSkills,
    };
    const processedJutsus = user.jutsus.filter((userjutsu) => {
      if (!fitsBattle(userjutsu.jutsu.battleUsageType)) {
        return false;
      }
      // Shared with the combat lobby so loadout switches never keep jutsu dropped here.
      if (
        battleJutsuGateFailure(userjutsu.jutsu, gateUser, battleType, gateMasteries)
      ) {
        return false;
      }
      collectSummons(userjutsu.jutsu.effects, dependencies);
      return true;
    });
    user.jutsus = processedJutsus;

    // Eligibility consumes the owner's quest history; copies cannot carry reward tracking.
    if (isVillageDutyCopy) {
      user.userQuests = [];
      user.completedQuests = [];
      user.questData = [];
    }

    // Add basic actions to user for tracking cooldowns
    user.basicActions = Object.values(getDefaultBasicActions(user));

    // Sort if we have a loadout
    if (user?.loadout?.jutsuIds) {
      user.jutsus.sort(compareByLoadoutOrder(user.loadout.jutsuIds));
    }

    // Determine equipped keystone item name for quick display later
    const keystoneItem = user.items.find(
      (useritem) =>
        useritem.item.itemType === "KEYSTONE" && useritem.equipped === "KEYSTONE",
    );
    user.keystoneName = keystoneItem?.item.name ?? null;
    user.keystoneItem = keystoneItem?.item ?? null;

    // The result shortcut can use equipped heals that cannot be cast in this fight.
    if (battleType === "COMBAT" && !user.isAi && !user.isSummon)
      user.preparedHealingStacks = capturePreparedHealingStacks(user.items);

    // Add item effects
    const items: ProcessedItem[] = [];
    user.items
      .filter((ui) => {
        if (!fitsBattle(ui.item.battleUsageType)) return false;
        // Always include equipment (ARMOR, ACCESSORY, KEYSTONE) and consumables (WEAPON, CONSUMABLE) as they need to be processed for effects
        if (
          ["ARMOR", "ACCESSORY", "KEYSTONE", "WEAPON", "CONSUMABLE"].includes(
            ui.item.itemType,
          )
        )
          return true;
        // For other items, include if they don't prevent battle usage or are droppable
        return !ui.item.preventBattleUsage || ui.dropChancePerc > 0;
      })
      .forEach((ui) => {
        // Add imbuement effects only when the item still allows imbuing
        // (legacy crystals on canBeImbued=false items stay in inventory but not combat).
        // Rows rebuilt from battle state carry them as imbuementEffects.
        const imbuementEffects = ui.item.canBeImbued
          ? (ui.imbuementEffects ??
            ui.imbuements?.flatMap(
              (imbuement) => imbuement.item.effects as UserEffect[],
            ) ??
            [])
          : [];
        // Imbuements belong to this user item, not to the shared item template in
        // extraState.items, so they are stored on the row rather than merged into it.
        ui.imbuementEffects = structuredClone(imbuementEffects);
        ui.imbuements = []; // Reset to avoid storing in battle table
        // Parse item
        const effects = [
          ...(fortifiedEffects(ui.item.effects, ui.fortification) as UserEffect[]),
          ...imbuementEffects,
        ].filter((effect) => !isActivityBonus(effect));
        const itemType = ui.item.itemType;
        collectSummons(effects, dependencies);
        // Add item effects to user
        if (
          itemType === "ARMOR" ||
          itemType === "ACCESSORY" ||
          itemType === "KEYSTONE"
        ) {
          // Add item effects to user (only if user has required bloodline)
          if (
            ui.equipped !== "NONE" &&
            (!ui.item.bloodlineId || ui.item.bloodlineId === user.bloodlineId)
          ) {
            effects.forEach((effect) => {
              userEffects.push(
                realizePassiveEffect({
                  tag: effect,
                  user: user,
                  actionId: ui.itemId,
                  level: getItemCombatLevel(ui, user),
                  fromType:
                    itemType === "ACCESSORY"
                      ? "accessory"
                      : itemType === "KEYSTONE"
                        ? "keystone"
                        : "armor",
                }),
              );
            });
          }
        }
        // If droppable, action type, or equipment/consumable type (ARMOR/ACCESSORY/KEYSTONE/WEAPON/CONSUMABLE), keep in battle row (only if user has required bloodline)
        if (
          ui.dropChancePerc > 0 ||
          !NonActionItemTypes.includes(itemType) ||
          ["ARMOR", "ACCESSORY", "KEYSTONE", "WEAPON", "CONSUMABLE"].includes(itemType)
        ) {
          // Check bloodline requirement for weapons and other action items; a card's
          // bloodline only names the clan it depicts.
          if (
            !ui.item.bloodlineId ||
            ui.item.bloodlineId === user.bloodlineId ||
            itemType === "CARD"
          ) {
            items.push({
              ...ui,
              lastUsedRound: -ui.item.cooldown,
              originalCooldown: ui.item.cooldown,
            });
          }
        }
      });
    user.items = items;

    // Roll initiative
    user.initiative = rollInitiative(user, users, user.village?.sector);

    // Add relevant relations to usersState
    user.relations = relations.filter(
      (r) => r.villageIdA === user.villageId || r.villageIdB === user.villageId,
    );

    // A permanent alliance grants hospital access unless the villages are World War enemies.
    if (!ownSector) {
      const sector = info.villages.find((v) => v.sector === user.sector);
      if (sector) {
        const relationship = findRelationship(relations, user.villageId, sector.id);
        user.allyVillage =
          relationship?.status === "ALLY" &&
          getWarRelationship(worldWars, user, { userId: "", villageId: sector.id }) !==
            "ENEMY";
      }
    }

    if (!user.isSummon && AutoBattleTypes.includes(info.battleType)) {
      user.curHealth = user.maxHealth;
      user.curChakra = user.maxChakra;
      user.curStamina = user.maxStamina;
      user.isAi = true;
      user.isOriginal = false;
    }

    summonDependencies.set(inputUser.userId, dependencies);
    // Capture visual inputs during initiation/loadout processing, never during performAction.
    // An unmasked patrol copy wears its player's look, so its gear is redrawn like theirs.
    const wearsOwnLook =
      !inputUser.isAi || (!!inputUser.isVillageDutyCopy && !inputUser.anbuId);
    if (wearsOwnLook && !user.isMasked && user.username !== "ANBU Member") {
      user.spriteBaseAppearance ??= resolveSpriteAppearance({
        ...inputUser,
        items: [],
      });
      user.spriteEquipment = resolveSpriteEquipment(
        user.items,
        inputUser.cosmeticSlots,
      );
      user.spriteAppearance = withCapturedSpriteEquipment(
        user.spriteBaseAppearance,
        user.items,
        user.spriteEquipment,
      );
    } else if (
      !usesPlayerLoadout &&
      !user.spriteAppearance &&
      !user.isMasked &&
      user.username !== "ANBU Member"
    ) {
      const costume = captureNpcOutfit(inputUser);
      if (costume) user.spriteAppearance = costume;
    }
    return user;
  });

  assertAcyclicSummons(summonDependencies);

  const summonTemplateCache =
    info.summonTemplateCache ?? new Map<string, Promise<CombatQueryUser[]>>();

  // Track summon data to merge later
  let summonUsersState: BattleUserState[] = [];
  let summonExtraState: ExtraState | null = null;

  // If there are any summonAIs defined, then add them to usersState, but disable them.
  if (requestedSummonIds.size > 0) {
    const summonsToProcess = [...requestedSummonIds];
    const missingSummonIds = summonsToProcess.filter(
      (id) => !summonTemplateCache.has(id),
    );
    if (missingSummonIds.length > 0) {
      // Cache a real promise: awaiting a Drizzle thenable again would execute another query.
      const pending = (async () => {
        const rows = await listUserDataForProcessUsersForBattle(
          client,
          missingSummonIds,
        );
        return rows;
      })();
      for (const id of missingSummonIds) {
        summonTemplateCache.set(id, pending);
      }
    }
    // Preserve database row order within each cached batch, including its first use.
    const summons = structuredClone(
      (
        await Promise.all(
          new Set(summonsToProcess.map((id) => summonTemplateCache.get(id))),
        )
      ).flatMap(
        (rows) => rows?.filter((row) => requestedSummonIds.has(row.userId)) ?? [],
      ),
    );
    if (summons.length > 0) {
      const {
        userEffects: summonEffects,
        usersState: summonState,
        extraState: summonSD,
      } = await processUsersForBattle(
        client,
        {
          users: summons,
          summonTemplateCache,
          summonSourceIds: info.summonSourceIds,
          settings: info.settings,
          relations: info.relations,
          wars: info.wars,
          villages: info.villages,
          defaultProfile: info.defaultProfile,
          battleType: info.battleType,
          aiEncounter: info.aiEncounter,
          width: info.width,
          height: info.height,
          hide: true,
          isSummon: true,
        },
        summonDependencies,
      );
      summonState.forEach((u) => {
        u.iAmHere = true;
        u.isSummonTemplate = true; // mark hidden clone-source templates
      });
      userEffects.push(...summonEffects);
      summonUsersState = summonState;
      summonExtraState = summonSD;
    }
  }

  // Compute initial durability before conversion (needs item.item access)
  const initialDurability = Object.fromEntries(
    usersState.map((user) => [
      user.userId,
      Object.fromEntries(
        user.items
          .filter((ui) => ui.item.maxDurability > 0)
          .map((ui) => [ui.id, ui.durability]),
      ),
    ]),
  );

  // Build extraState from all users
  const extraState: ExtraState = {
    ...createEmptyExtraState(),
    enemySkills,
    wars: Object.fromEntries(info.wars.map((w) => [w.id, w])),
    relations: Object.fromEntries(info.relations.map((r) => [r.id, r])),
  };

  // Add default AI profile
  extraState.aiProfiles.Default = info.defaultProfile;

  // Process each user to extract static data
  for (const user of usersState) {
    // Add jutsus
    for (const uj of user.jutsus) {
      if (uj.linkedReskin) extraState.jutsus[uj.linkedReskin.id] = uj.linkedReskin;
      if (uj.jutsu && !extraState.jutsus[uj.jutsuId]) {
        extraState.jutsus[uj.jutsuId] = uj.jutsu;
      }
      if (uj.activeReskin && !extraState.jutsuReskins[uj.activeReskin.id]) {
        extraState.jutsuReskins[uj.activeReskin.id] = uj.activeReskin;
      }
    }

    // Add items
    for (const ui of user.items) {
      if (ui.item && !extraState.items[ui.itemId]) {
        extraState.items[ui.itemId] = ui.item;
      }
    }

    // Add village
    if (user.village && user.villageId && !extraState.villages[user.villageId]) {
      extraState.villages[user.villageId] = user.village;
    }

    // Add anbuSquad
    if (user.anbuSquad && user.anbuId && !extraState.anbuSquads[user.anbuId]) {
      extraState.anbuSquads[user.anbuId] = user.anbuSquad;
    }

    // Add clan
    if (user.clan && user.clanId && !extraState.clans[user.clanId]) {
      extraState.clans[user.clanId] = user.clan;
    }

    // Add bloodline
    if (
      user.bloodline &&
      user.bloodlineId &&
      !extraState.bloodlines[user.bloodlineId]
    ) {
      const { bloodrightOptions: _options, ...bloodline } = user.bloodline;
      extraState.bloodlines[user.bloodlineId] = bloodline;
    }

    // Add sage mode definition (user carries sageModeId + sageMasteryExperience on state)
    if (user.sageMode && user.sageModeId && !extraState.sageModes[user.sageModeId]) {
      extraState.sageModes[user.sageModeId] = user.sageMode;
    }

    // Add keystone item
    if (user.keystoneItem && !extraState.keystoneItems[user.keystoneItem.id]) {
      extraState.keystoneItems[user.keystoneItem.id] = user.keystoneItem;
    }

    // Add AI profile (keyed by profile id, not controllerId)
    if (user.aiProfile && !extraState.aiProfiles[user.aiProfile.id]) {
      extraState.aiProfiles[user.aiProfile.id] = user.aiProfile;
    }

    // Add userQuests (static - don't change during battle)
    if (user.userQuests && user.userQuests.length > 0) {
      extraState.userQuests[user.controllerId] = filterCombatQuests(user.userQuests, [
        ...(info.questIds ?? []),
        ...(user.questData ?? [])
          .filter((tracker) => tracker.party)
          .map((tracker) => tracker.id),
      ]);
    }

    // Add completedQuests (static - don't change during battle)
    if (user.completedQuests && user.completedQuests.length > 0) {
      extraState.completedQuests[user.controllerId] = user.completedQuests;
    }

    // Add questData (quest progress trackers)
    if (user.questData && user.questData.length > 0) {
      extraState.questData[user.controllerId] = user.questData;
    }

    // Add bounties (static - don't change during battle)
    if (user.bounties && user.bounties.length > 0) {
      extraState.bounties[user.controllerId] = user.bounties;
    }

    // Add bountySignups (static - don't change during battle)
    if (user.bountySignups && user.bountySignups.length > 0) {
      extraState.bountySignups[user.controllerId] = user.bountySignups;
    }
  }

  // Convert each user to BattleUserState format with references
  const convertedUsersState: BattleUserState[] = usersState.map((user) => {
    // Get IDs for relations that apply to this user's village
    const relationIds = (user.relations ?? []).map((r: { id: string }) => r.id);

    // Convert jutsus to reference format
    const jutsusRef: BattleUserJutsu[] = user.jutsus.map((uj) => ({
      id: uj.id,
      jutsuId: uj.jutsuId,
      level: uj.level,
      experience: uj.experience,
      equipped: uj.equipped,
      origin: "user" as const,
      lastUsedRound: uj.lastUsedRound,
      originalCooldown: uj.originalCooldown,
      reskinId: uj.reskinId ?? null,
      linkedReskinId: uj.linkedReskin?.id ?? null,
    }));

    // Convert items to reference format
    const itemsRef: BattleUserItem[] = user.items.map((ui) => {
      // Pre-resolve variant fields if the user has an active variant
      let variantBattleDescription: string | null = null;
      let variantImage: string | null = null;
      let variantName: string | null = null;
      if (ui.activeVariantId && ui.item?.variants) {
        const activeVariant = ui.item.variants.find((v) => v.id === ui.activeVariantId);
        variantBattleDescription = activeVariant?.battleDescription ?? null;
        variantImage = activeVariant?.image ?? null;
        variantName = activeVariant?.name ?? null;
      }
      return {
        id: ui.id,
        itemId: ui.itemId,
        progressionRowId: ui.progressionRowId ?? null,
        quantity: ui.quantity,
        level: ui.level,
        experience: ui.experience,
        durability: ui.durability,
        equipped: ui.equipped,
        lastUsedRound: ui.lastUsedRound,
        originalCooldown: ui.originalCooldown,
        dropChancePerc: ui.dropChancePerc,
        imbuementEffects: ui.imbuementEffects ?? [],
        fortification: ui.fortification ?? null,
        activeVariantId: ui.activeVariantId ?? null,
        variantBattleDescription,
        variantImage,
        variantName,
      };
    });

    // Destructure to remove full objects that should become references
    // These fields are either stored in extraState or not needed in BattleUserState
    const {
      jutsus: _jutsus,
      items: _items,
      village: _village,
      anbuSquad: _anbuSquad,
      clan: _clan,
      bloodline: _bloodline,
      sageMode: _sageMode,
      userSkills: _userSkills,
      relations: _relations,
      aiProfile,
      keystoneItem,
      // These are stored in extraState, not on the user
      userQuests: _userQuests,
      completedQuests: _completedQuests,
      questData: _questData,
      bounties: _bounties,
      bountySignups: _bountySignups,
      activeReskin: _activeReskin,
      cookingJobs: _cookingJobs,
      spriteAnimationBindings: _spriteAnimationBindings,
      ...rest
    } = user;

    // Construct BattleUserState with slim references
    const battleUserState: BattleUserState = {
      ...rest,
      pvpBoostPercent: getPvpBoost(user, info.settings).totalPercent,
      jutsus: jutsusRef,
      items: itemsRef,
      relationIds,
      // Convert full CombatAction[] to slim BattleBasicAction[] (only tracking data)
      basicActions: user.basicActions.map((ba) => ({
        id: ba.id,
        lastUsedRound: ba.lastUsedRound ?? 0,
      })),
      aiProfileId: aiProfile?.id ?? "Default",
      keystoneItemId: keystoneItem?.id ?? null,
      keystoneName: keystoneItem?.name ?? null,
      isSummon: user.isSummon ?? false,
    };

    return battleUserState;
  });

  // Merge summon users and extraState if any
  if (summonUsersState.length > 0) {
    convertedUsersState.push(...summonUsersState);
  }
  mergeExtraState(extraState, summonExtraState);

  if (info.petPreload) {
    addPetsToBattle({
      ...info.petPreload,
      usersState: convertedUsersState,
      usersEffects: userEffects,
      groundEffects,
      extraState,
      battleType,
      width,
      height,
    });
  }

  // Apply ally passives after every participant, including companions, has been assigned a team.
  for (const pending of pendingSkillEffects) {
    const creator = convertedUsersState.find((u) => u.userId === pending.creatorId);
    if (!creator) continue;
    const targets = convertedUsersState.filter(
      (u) =>
        !u.isSummonTemplate && stillInBattle(u) && u.direction === creator.direction,
    );
    for (const target of targets) {
      for (const effect of pending.effects) {
        const realized = realizePassiveEffect({
          tag: structuredClone(effect),
          user: creator,
          actionId: pending.skillId,
          level: pending.level,
          targetId: target.userId,
          fromType: "skill",
        });
        if (checkFriendlyFire(realized, target, convertedUsersState)) {
          userEffects.push(realized);
        }
      }
    }
  }

  // Apply enemy-targeted skill passives once at battle start (skipping immune AIs and
  // deduplicating per (targetId, skillId) across multi-combat allies).
  applyEnemySkillEffectsToTargets({
    creators: convertedUsersState,
    targets: convertedUsersState,
    enemySkills: extraState.enemySkills,
    usersState: convertedUsersState,
    usersEffects: userEffects,
    groundEffects,
  });

  const userIds = convertedUsersState.map((u) => u.userId);
  const { preBattleGearModifiers, filteredEffects } =
    consolidatePreBattleDamageModifiers(userEffects, userIds);
  extraState.preBattleGearModifiers = preBattleGearModifiers;

  return {
    userEffects: filteredEffects,
    groundEffects,
    usersState: convertedUsersState,
    extraState,
    initialDurability,
  };
};

/**
 * Tell a battle's clients a lobby change landed. The announced version is one past the
 * saved one so every client, the requester included, refetches getBattle. A requester
 * that applies the returned battle is announced the saved version, so only clients
 * still holding an older one refetch. Returning delivery keeps deferred tasks alive
 * until the broadcast finishes.
 */
const announceLobbyChange = (
  userBattle: { id: string; version: number },
  requesterHasBattle = false,
) => {
  return pusher.trigger(userBattle.id, "event", {
    version: requesterHasBattle ? userBattle.version : userBattle.version + 1,
  });
};

/** Reserve one shared copy and compensate rejected admission without claiming its owner or using a transaction. */
export const initiateVillageDutyBattle = async (
  info: Omit<Parameters<typeof initiateBattle>[0], "targetIds" | "villageDuty"> & {
    shift: VillageDutyShift;
    slot: number;
    force?: boolean;
  },
  battleType: "VILLAGE_PROTECTOR" | "SHRINE_WAR",
) => {
  const { shift, slot, force = false, ...battleInfo } = info;
  const patrol = shift.patrols[slot];
  if (!patrol || patrol.defeated || patrol.battleId)
    return errorResponse("This protector is no longer available.");
  const battleId = nanoid();
  const actorId = villageDutyActorId(patrol.userId);
  const reference = {
    villageId: shift.villageId,
    startedAt: shift.startedAt.toISOString(),
    slot,
    battleId,
  };
  const claim = await claimVillageDutyPatrol(info.client, shift, slot, battleId);
  if (claim.rowsAffected !== 1)
    return errorResponse("The patrol changed. Please try again.");
  // A process interrupted before compensation quarantines this reversible slot until rotation;
  // keeping the reservation prevents two enemies from fighting the same copy.
  try {
    const result = await initiateBattle(
      {
        ...battleInfo,
        targetIds: [actorId],
        villageDuty: {
          ...reference,
          userId: patrol.userId,
          actorId,
          passive: battleType === "VILLAGE_PROTECTOR" && !force,
        },
      },
      battleType,
    );
    if (!result.success)
      await releaseVillageDutyPatrol(info.client, reference, false, true);
    return result;
  } catch (error) {
    await releaseVillageDutyPatrol(info.client, reference, false, true);
    throw error;
  }
};
