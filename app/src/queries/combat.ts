import { cosmeticSlotRelation } from "@/queries/cosmetic";
import { hasMinigameProtection } from "@/queries/minigame";
import { resourceSiloProgressUpdate } from "@/queries/resourceSilos";
import { matchesPublishedSectorMap } from "@/queries/worldMap";
import type { CombatLesson, QuestTrackerType } from "@/validators/objectives";
/**
 * Database access for combat; authorization and transaction scopes stay in callers.
 */

import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  gte,
  inArray,
  is,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  notInArray,
  or,
  SQL,
  sql,
} from "drizzle-orm";
import { type AnyMySqlColumn, alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import {
  ARENA_RECOVERY_COOLDOWN_SECONDS,
  ARENA_RECOVERY_IMMUNITY_SECONDS,
  BATTLE_ARENA_HEAL_COST,
  type BattleDataEntryType,
  type BattleOutcome,
  type BattleType,
  type BattleTypes,
  type CombatStatName,
  CombatStatNames,
  DAILY_PVP_SILVER_CAP,
  ELITE_JONIN_JUTSU_ADVANCED_XP_TO_LEVEL,
  ELITE_JONIN_JUTSU_LEVEL_CAP,
  ELITE_JONIN_JUTSU_XP_TO_LEVEL,
  HOSPITAL_LAT,
  HOSPITAL_LONG,
  HUNTING_REQUIRED_EXP,
  ITEM_LEVEL_CAP,
  JUTSU_TRAIN_LEVEL_CAP,
  JUTSU_XP_TO_LEVEL,
  KAGE_DEFENSE_GRACE_MINUTES,
  KAGE_MIN_DAYS_IN_VILLAGE,
  KAGE_PRESTIGE_REQUIREMENT,
  MAP_WAKE_ISLAND_SECTOR,
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
  MasteryNames,
  PoolTypes,
  STEALTH_POST_COMBAT_COOLDOWN_SECONDS,
  type TimedMasteryName,
  type TrainingSpeed,
  VILLAGE_SYNDICATE_ID,
  WAR_RECAPTURE_THRESHOLD,
  WAR_SHRINE_RECAPTURE_WARHEALTH_HEAL,
} from "@/drizzle/constants";
import {
  aiProfile,
  anbuSquad,
  type BattleAction,
  battle,
  battleAction,
  battleHistory,
  bounty,
  caravanEncounter,
  clan,
  conversation,
  dataBattleAction,
  dungeonMember,
  dungeonRun,
  huntingProgress,
  huntingSession,
  item,
  jutsu,
  kageDefendedChallenges,
  logBattleLengths,
  mpvpBattleQueue,
  mpvpBattleUser,
  notification,
  quest,
  raidParticipation,
  type SectorType,
  territoryWar,
  tournament,
  tournamentMatch,
  trainingLog,
  type UserData,
  userData,
  userItem,
  userItemImbuement,
  userJutsu,
  userPet,
  userRequest,
  village,
  villageAlliance,
  villageDutyShift,
  war,
  warCamp,
  warCypherHunt,
  warCypherHuntParticipant,
  warKill,
  warObjective,
  warParticipant,
} from "@/drizzle/schema";
import { matchBloodrightSnapshot } from "@/libs/bloodright";
import type { CaravanBattleState } from "@/libs/caravan";
import type { QueuedBattleTraining } from "@/libs/combat/initiation";
import { petsAllowedInBattle } from "@/libs/combat/pets";
import {
  canReceiveArenaRecovery,
  persistsCombatPools,
  sendsToHospital,
} from "@/libs/combat/settlement";
import type {
  ActionEffect,
  CombatResult,
  CompleteBattle,
  CypherBossInput,
  ExtraState,
} from "@/libs/combat/types";
import { getPoolKeys, getVillage } from "@/libs/combat/util";
import type { DungeonBattleState } from "@/libs/dungeon";
import { dmgConfigFromSettings, fetchDmgConfig } from "@/libs/gamesettings";
import { withMercenaryParticipation } from "@/libs/objectiveWar";
import { petExperienceGainSql } from "@/libs/pets/experience";
import {
  holdsQuickEntry,
  leaveCombatStatus,
  withoutCaravanEscort,
  withoutDungeonReservation,
  withoutQueuedEscort,
} from "@/queries/activityReservation";
import { fetchAiProfileById } from "@/queries/ai";
import { nextSnapshotSql, selectClaimedRankedQueueEntry } from "@/queries/concurrency";
import { fetchJutsuEquipLimits } from "@/queries/jutsuEquipLimit";
import { fetchSharedCooldowns } from "@/queries/sharedCooldown";
import { latestTerritoryWarId } from "@/queries/territoryWar";
import { userCardColumns } from "@/queries/userColumns";
import {
  extendWarParticipantSql,
  liftBracketImmunitySql,
  openCypherHunt,
  warMembershipGuard,
  warRaidCombatGuard,
  warSideRelations,
} from "@/queries/war";
import { activeCypherHuntSql, activeWorldWarWhere } from "@/queries/worldWar";
import type { DrizzleClient } from "@/server/db";
import {
  activityCompletionExtras,
  completedQuestHistoryRelation,
  userQuestHistoryRelation,
} from "@/server/utils/achievementObjectives";
import type {
  ActionReadiness,
  ActionReadinessWrite,
} from "@/server/utils/actionReadiness";
import {
  findHeldBattleCatalogs,
  packBattleExtraState,
  unpackHeldBattleExtraState,
} from "@/server/utils/battleStorage";
import { fetchGameSettings } from "@/server/utils/caches/gameSettings";
import { fetchPvpExperienceAverage } from "@/server/utils/caches/pvpExperienceAverage";
import { battleClaimRollbackStatus } from "@/server/utils/concurrency";
import {
  elementalSnapshotConditions,
  masteryGainUpdates,
} from "@/server/utils/masteryProgression";
import { resumeBracketImmunitySql } from "@/server/utils/objectiveWar";
import { questAttemptIsActive } from "@/server/utils/questEntry";
import { territoryWarBoostWindowsSql } from "@/server/utils/territoryWar";
import { getContentRole } from "@/utils/permissions";
import {
  getBalancePeriodStart,
  getUtcDayKey,
  periodStart,
  postCombatStealthCooldownAt,
  secondsFromDate,
  secondsFromNow,
} from "@/utils/time";
import type { EncounterWave } from "@/validators/coop";
import type { JutsuEquipLimit } from "@/validators/jutsuEquipLimit";

/** Load the complete battle state by ID or return null; the read does not advance combat. */
export const fetchBattle = async (client: DrizzleClient, battleId: string) => {
  const held = findHeldBattleCatalogs(battleId);
  const result = await client.query.battle.findFirst({
    columns: { catalogs: false },
    extras: (table) => ({
      catalogsRevision: sql<string | null>`SHA2(${table.catalogs}, 256)`.as(
        "catalogsRevision",
      ),
      // The catalogs only when they differ from the copy this instance holds.
      storedCatalogs: (held
        ? sql<Uint8Array | null>`IF(SHA2(${table.catalogs}, 256) = ${held.revision}, NULL, ${table.catalogs})`
        : sql<Uint8Array | null>`${table.catalogs}`
      ).as("storedCatalogs"),
    }),
    where: eq(battle.id, battleId),
  });
  if (!result) {
    return null;
  }
  const { catalogsRevision, storedCatalogs } = result;
  // The freshly read row is reshaped in place rather than copied.
  const row: Partial<Pick<typeof result, "catalogsRevision" | "storedCatalogs">> &
    Omit<typeof result, "catalogsRevision" | "storedCatalogs"> = result;
  delete row.catalogsRevision;
  delete row.storedCatalogs;
  row.extraState = unpackHeldBattleExtraState(
    battleId,
    row.extraState,
    { revision: catalogsRevision, catalogs: storedCatalogs },
    held,
  );
  return row as CompleteBattle;
};

/**
 * Fetch the essentials for a battle
 * @param client - The drizzle client
 * @param preloadedJutsuEquipLimits - Rules already used to clean this battle's loadouts.
 * @param warContext - Preload the local shrine (all when unbound) and open hunts for PvP.
 * @returns The essentials for a battle
 */
export const fetchBattleEssentials = async (
  client: DrizzleClient,
  preloadedJutsuEquipLimits?: JutsuEquipLimit[],
  warContext?: { battleType: "COMBAT" | "SHRINE_WAR"; sector?: number },
) => {
  const [
    defaultProfile,
    activeWars,
    gameSettings,
    villages,
    relations,
    sharedCooldownRows,
    jutsuEquipLimits,
    pvpAverage,
  ] = await Promise.all([
    // Fetch default AI profile
    fetchAiProfileById(client, "Default").then((profile) => {
      if (!profile)
        throw new Error("fetchBattleEssentials: Default AI profile not found");
      return profile;
    }),
    // Fetch active wars
    client.query.war.findMany({
      where: eq(war.status, "ACTIVE"),
      with: {
        ...warSideRelations(),
        ...(warContext && {
          warObjectives: {
            columns: { warId: false },
            where:
              warContext.sector === undefined
                ? undefined
                : eq(warObjective.sector, warContext.sector),
          },
        }),
        ...(warContext?.battleType === "COMBAT" && {
          warCypherHunts: {
            columns: { id: true },
            where: activeCypherHuntSql(),
          },
        }),
        attackerVillage: { columns: { name: true, sector: true } },
        defenderVillage: { columns: { name: true, sector: true } },
      },
    }),
    // Multipliers, war boosts and the damage formula come from the cached settings list
    fetchGameSettings(client),
    // Battles read only a village's identity, sector and PvP protection
    client
      .select({
        id: village.id,
        sector: village.sector,
        pvpDisabled: village.pvpDisabled,
      })
      .from(village),
    // Fetch village alliances
    client.select().from(villageAlliance),
    fetchSharedCooldowns(client),
    preloadedJutsuEquipLimits ?? fetchJutsuEquipLimits(client),
    fetchPvpExperienceAverage(client),
  ]);
  const settings = gameSettings.filter(({ name }) => isBattleSetting(name));
  return {
    defaultProfile,
    activeWars: withMercenaryParticipation(activeWars),
    settings: [...settings, pvpAverage],
    villages,
    relations,
    // A database without some damage settings gets their defaults inserted once.
    dmgConfig: dmgConfigFromSettings(gameSettings) ?? (await fetchDmgConfig(client)),
    jutsuEquipLimits,
    sharedCooldowns: Object.fromEntries(
      sharedCooldownRows.map(({ tag, rounds }) => [tag, rounds]),
    ),
  };
};

/** Global multipliers a battle carries for its rewards and regeneration. */
const BATTLE_MULTIPLIER_SETTINGS = new Set([
  "battleExpMultiplier",
  "jutsuExpMultiplier",
  "itemExpMultiplier",
  "regenGainMultiplier",
  "trainingGainMultiplier",
]);

/** Whether a game setting is a battle multiplier or a war training/regeneration boost. */
const isBattleSetting = (name: string) =>
  BATTLE_MULTIPLIER_SETTINGS.has(name) || /^war-.*-(train|regen)$/.test(name);

/** Table alias for defender joins, keeping its columns distinct from other participants. */
const defender = alias(userData, "defender");

/** Table alias for attacker joins, keeping its columns distinct from other participants. */
const attacker = alias(userData, "attacker");

/** Build the `battleAction` listing for `getBattleEntries`, using the configured predicates. */
export const listBattleActionForGetBattleEntries = (
  client: Pick<DrizzleClient, "query">,
  limit: number,
  input: { offset?: undefined | number },
  conditions: SQL<unknown>[],
) =>
  client.query.battleAction.findMany({
    columns: { replay: false },
    limit: limit,
    offset: input.offset ?? 0,
    where: and(...conditions),
    // Sort by round desc, then version desc for consistent ordering within rounds
    orderBy: [desc(battleAction.battleRound), desc(battleAction.battleVersion)],
  });

/** Build the `battleHistory` distinct selection for `getGraph`, using predicates on `battleType`. */
export const selectDistinctBattleHistoryForGetGraph = (
  client: Pick<DrizzleClient, "selectDistinct">,
  input: { userId: string },
  isDirectFight: undefined | SQL<unknown>,
) =>
  client
    .selectDistinct({
      userId: sql<string>`case when ${battleHistory.attackedId} = ${input.userId}
            then ${battleHistory.defenderId} else ${battleHistory.attackedId} end`,
    })
    .from(battleHistory)
    .innerJoin(attacker, eq(battleHistory.attackedId, attacker.userId))
    .innerJoin(defender, eq(battleHistory.defenderId, defender.userId))
    .where(and(eq(battleHistory.battleType, "COMBAT"), isDirectFight));

/** Build the `battleHistory` selection for `getGraph`, using predicates on `battleType`, `attackedId`, `defenderId`. */
export const selectBattleHistoryForGetGraph = (
  client: Pick<DrizzleClient, "select">,
  userIds: string[],
  isDirectFight: undefined | SQL<unknown>,
) =>
  client
    .select({
      attackerId: battleHistory.attackedId,
      defenderId: battleHistory.defenderId,
      attackerUsername: attacker.username,
      defenderUsername: defender.username,
      attackerAvatar: attacker.avatar,
      defenderAvatar: defender.avatar,
      total: count(),
    })
    .from(battleHistory)
    .innerJoin(attacker, eq(battleHistory.attackedId, attacker.userId))
    .innerJoin(defender, eq(battleHistory.defenderId, defender.userId))
    .where(
      and(
        eq(battleHistory.battleType, "COMBAT"),
        or(
          inArray(battleHistory.attackedId, userIds),
          inArray(battleHistory.defenderId, userIds),
        ),
      ),
    )
    .groupBy(battleHistory.attackedId, battleHistory.defenderId)
    .orderBy(
      desc(count()),
      // Prefer direct fights when counts tie, then use stable endpoint ordering.
      desc(sql`case when ${isDirectFight} then 1 else 0 end`),
      battleHistory.attackedId,
      battleHistory.defenderId,
    )
    .limit(100);

/** Both direct reads and paged lists respect the challenge's spectator consent. */
const privateSpar = (battleId: string | AnyMySqlColumn, viewerId: string) =>
  and(
    eq(userRequest.relatedId, battleId),
    eq(userRequest.type, "SPAR"),
    eq(userRequest.status, "ACCEPTED"),
    or(eq(userRequest.spectatable, false), isNull(userRequest.spectatable)),
    ne(userRequest.senderId, viewerId),
    ne(userRequest.receiverId, viewerId),
  );

/** Check both indexed battle links in one statement, even after the live battle expires. */
export const findBattleRestriction = (
  client: Pick<DrizzleClient, "select">,
  battleId: string,
  viewerId: string,
) =>
  client
    .select({ kind: sql<"spar" | "commander">`'spar'`.as("kind") })
    .from(userRequest)
    .where(privateSpar(battleId, viewerId))
    .unionAll(
      client
        .select({ kind: sql<"spar" | "commander">`'commander'`.as("kind") })
        .from(battleHistory)
        .where(
          and(
            eq(battleHistory.battleId, battleId),
            eq(battleHistory.privateWarCamp, true),
            ne(battleHistory.attackedId, viewerId),
          ),
        ),
    )
    .limit(1);

/** Build the `battleHistory` lookup for `getBattleHistoryEntry`, using predicates on `battleId`. */
export const findBattleHistoryForGetBattleHistoryEntry = (
  client: Pick<DrizzleClient, "query">,
  input: { battleId: string },
) =>
  client.query.battleHistory.findFirst({
    where: eq(battleHistory.battleId, input.battleId),
    with: {
      attacker: {
        columns: userCardColumns,
      },
      defender: {
        columns: userCardColumns,
      },
    },
  });

/** Apply spectator restrictions before the page limit so hidden fights never count toward a cursor. */
export const listBattleHistoryForGetBattleHistory = (
  client: Pick<DrizzleClient, "query" | "select">,
  userId: string,
  input: {
    secondsBack?: undefined | number;
    cursor?: undefined | null | Pick<SectorType, "id" | "createdAt">;
    combatTypes?: undefined | BattleType[];
    limit: number;
  },
  viewerId?: string,
) =>
  client.query.battleHistory.findMany({
    where: (history) =>
      and(
        or(eq(history.attackedId, userId), eq(history.defenderId, userId)),
        viewerId
          ? and(
              or(eq(history.privateWarCamp, false), eq(history.attackedId, viewerId)),
              notExists(
                client
                  .select({ id: userRequest.id })
                  .from(userRequest)
                  .where(privateSpar(history.battleId, viewerId)),
              ),
            )
          : undefined,
        input.secondsBack !== undefined
          ? gt(history.createdAt, secondsFromNow(-input.secondsBack))
          : undefined,
        input.cursor
          ? or(
              lt(history.createdAt, input.cursor.createdAt),
              and(
                eq(history.createdAt, input.cursor.createdAt),
                lt(history.id, input.cursor.id),
              ),
            )
          : undefined,
        ...(input.combatTypes ? [inArray(history.battleType, input.combatTypes)] : []),
      ),
    with: {
      attacker: { columns: { username: true, userId: true, avatar: true } },
      defender: { columns: { username: true, userId: true, avatar: true } },
    },
    orderBy: [desc(battleHistory.createdAt), desc(battleHistory.id)],
    limit: input.limit + 1,
  });

/** Build the `userData` update for `battleArenaHeal`, using predicates on `userId`, `status`, `money`. */
export const updateUserDataForBattleArenaHeal = (
  client: Pick<DrizzleClient, "update">,
  user: { maxHealth: number; maxStamina: number; maxChakra: number },
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      money: sql`${userData.money} - ${BATTLE_ARENA_HEAL_COST}`,
      curHealth: user.maxHealth,
      curStamina: user.maxStamina,
      curChakra: user.maxChakra,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        gte(userData.money, BATTLE_ARENA_HEAL_COST),
      ),
    );

/**
 * Build the actor lookup for `startArenaBattle`: the stored columns its guards read and
 * the home village type needed by `settleBattleGuardMembership`.
 * initiateBattle reads and settles the full participant itself.
 */
export const findUserDataForStartArenaBattleActor = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: {
      userId: true,
      sector: true,
      villageId: true,
      isOutlaw: true,
      isBanned: true,
      villagePrestige: true,
      dailyArenaFights: true,
      defaultAutoCombat: true,
      status: true,
    },
    with: { village: { columns: { type: true } } },
    where: eq(userData.userId, userId),
  });

/** Build the arena opponent lookup for `startArenaBattle`: only an arena AI's id qualifies. */
export const findUserDataForStartArenaBattle = (
  client: Pick<DrizzleClient, "query">,
  input: { aiId: string },
) =>
  client.query.userData.findFirst({
    columns: { userId: true },
    where: and(
      eq(userData.userId, input.aiId),
      eq(userData.isAi, true),
      eq(userData.isSummon, false),
      eq(userData.inArena, true),
    ),
  });

/**
 * Build the `userJutsu` update for `updateCombatLoadout`, setting `equipped`, using
 * predicates on `userId` and `jutsuId`.
 */
export const updateUserJutsuForUpdateCombatLoadout = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  invalidatedJutsuIds: string[],
) =>
  client
    .update(userJutsu)
    .set({ equipped: false })
    .where(
      and(
        eq(userJutsu.userId, ctx.userId),
        inArray(userJutsu.jutsuId, invalidatedJutsuIds),
      ),
    );

/** Build the `battle` update for `updateCombatLoadout`, using predicates on `id` and `version`. */
export const updateBattleForUpdateCombatLoadout = (
  client: Pick<DrizzleClient, "update">,
  userBattle: {
    usersState: import("@/libs/combat/types").BattleUserState[];
    usersEffects: import("@/libs/combat/types").UserEffect[];
    extraState: import("@/libs/combat/types").ExtraState;
    version: number;
    createdAt: Date;
    updatedAt: Date;
    roundStartAt: Date;
  },
  input: { battleId: string },
) =>
  client
    .update(battle)
    .set({
      usersState: userBattle.usersState,
      usersEffects: userBattle.usersEffects,
      ...packBattleExtraState(userBattle.extraState),
      version: userBattle.version,
      createdAt: userBattle.createdAt,
      updatedAt: userBattle.updatedAt,
      roundStartAt: userBattle.roundStartAt,
    })
    .where(
      and(eq(battle.id, input.battleId), eq(battle.version, userBattle.version - 1)),
    );

/** Build the `battle` update for `iAmHere`, using predicates on `id` and `version`. */
export const updateBattleForIAmHere = (
  client: Pick<DrizzleClient, "update">,
  userBattle: {
    usersState: import("@/libs/combat/types").BattleUserState[];
    version: number;
    createdAt: Date;
    updatedAt: Date;
    roundStartAt: Date;
  },
  input: { battleId: string },
) =>
  client
    .update(battle)
    .set({
      usersState: userBattle.usersState,
      version: userBattle.version,
      createdAt: userBattle.createdAt,
      updatedAt: userBattle.updatedAt,
      roundStartAt: userBattle.roundStartAt,
    })
    .where(
      and(eq(battle.id, input.battleId), eq(battle.version, userBattle.version - 1)),
    );

/** Build the `userData` update for `rememberPreference`, setting the remembered auto-combat default, using predicates on `userId`. */
export const updateUserDataForRememberPreference = (
  client: Pick<DrizzleClient, "update">,
  preference: { defaultAutoCombat?: boolean; defaultPvpAutoCombat?: boolean },
  ctx: { userId: string },
) => client.update(userData).set(preference).where(eq(userData.userId, ctx.userId));

/** Build the `battle` update for `toggleAutoCombat`, using predicates on `id` and `version`. */
export const updateBattleForToggleAutoCombat = (
  client: Pick<DrizzleClient, "update">,
  userBattle: {
    usersState: import("@/libs/combat/types").BattleUserState[];
    version: number;
    updatedAt: Date;
  },
  input: { battleId: string },
) =>
  client
    .update(battle)
    .set({
      usersState: userBattle.usersState,
      version: userBattle.version,
      updatedAt: userBattle.updatedAt,
    })
    .where(
      and(eq(battle.id, input.battleId), eq(battle.version, userBattle.version - 1)),
    );

/**
 * Build the `userData` listing for `startShrineBattle`, selecting only `userId`, using
 * predicates on `isAi` and `inShrines`.
 */
export const listUserDataForStartShrineBattle = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.userData.findMany({
    where: and(eq(userData.isAi, true), eq(userData.inShrines, true)),
    columns: { userId: true },
  });

/** Execute the database statement for `listOngoingBattles`. */
export const executeResultsForListOngoingBattles = (
  client: Pick<DrizzleClient, "execute">,
  input: {
    battleType: BattleType;
    limit: number;
    offset: number;
  },
) =>
  client.execute(
    sql`
          SELECT
            Battle.id, Battle.battleType, Battle.createdAt, Battle.round, Battle.updatedAt,
            JSON_EXTRACT(Battle.usersState, '$[*].userId') as userIds,
            JSON_EXTRACT(Battle.usersState, '$[*].username') as usernames,
            JSON_EXTRACT(Battle.usersState, '$[*].avatar') as avatars,
            JSON_EXTRACT(Battle.usersState, '$[*].isSummon') as summons,
            JSON_EXTRACT(Battle.usersState, '$[*].leftBattle') as departures
          FROM Battle
          LEFT JOIN UserRequest ON Battle.id = UserRequest.relatedId
            AND UserRequest.type = 'SPAR'
            AND UserRequest.status = 'ACCEPTED'
            AND UserRequest.relatedId IS NOT NULL
          WHERE Battle.battleType = ${input.battleType}
            ${
              input.battleType === "SHRINE_WAR"
                ? sql`AND NOT EXISTS (
              SELECT 1 FROM BattleHistory
              WHERE BattleHistory.battleId = Battle.id AND BattleHistory.privateWarCamp = true
            )`
                : sql``
            }
            AND (
              Battle.battleType NOT IN ('SPARRING', 'RANKED_SPARRING') OR
              UserRequest.spectatable = true OR
              EXISTS (
                SELECT 1 FROM TournamentMatch
                WHERE TournamentMatch.battleId = Battle.id
              )
            )
          ORDER BY Battle.createdAt DESC
          LIMIT ${input.limit} OFFSET ${input.offset}
        `,
  );

/**
 * Load battle participants and their appearance inputs at initiation.
 * Action processing uses the captured battle state instead of repeating these relation reads.
 */
export const listUserDataForQueryBattleUsers = (
  client: Pick<DrizzleClient, "query">,
  userIds: string[],
  allyAiIds: string[],
  targetIds: string[],
) =>
  client.query.userData.findMany({
    extras: (table) => ({
      ...activityCompletionExtras(table.userId),
      territoryWarBoostWindows: territoryWarBoostWindowsSql(table).as(
        "territoryWarBoostWindows",
      ),
    }),
    with: {
      cosmeticSlots: cosmeticSlotRelation,
      spriteAnimationBindings: { with: { animation: true } },
      raidBuffs: true,
      titles: true,
      attributes: true,
      cookingJobs: true,
      bloodline: { with: { bloodrightOptions: { with: { jutsu: true } } } },
      sageMode: true,
      village: {
        with: {
          structures: true,
          sectors: {
            columns: { sector: true, boostLockedUntil: true, shrineLevel: true },
          },
        },
      },
      loadout: { columns: { jutsuIds: true } },
      clan: true,
      anbuSquad: true,
      items: {
        with: {
          item: { with: { variants: true } },
          imbuements: {
            with: { item: true },
            where: (imbuements) => lt(imbuements.craftingFinishedAt, new Date()),
          },
        },
        where: (items) =>
          and(
            gt(items.quantity, 0),
            ne(items.equipped, "NONE"),
            eq(items.isInAuction, false),
            or(
              isNull(items.craftingFinishedAt),
              lt(items.craftingFinishedAt, new Date()),
            ),
          ),
        orderBy: (table, { desc }) => [desc(table.quantity)],
      },
      jutsus: {
        with: {
          jutsu: true,
          activeReskin: true,
        },
        where: (jutsus) => eq(jutsus.equipped, true),
        orderBy: (table, { desc }) => [desc(table.level)],
      },
      userSkills: {
        with: { skill: true },
        where: (userSkills) => eq(userSkills.activated, true),
      },
      userQuests: userQuestHistoryRelation,
      completedQuests: completedQuestHistoryRelation,
      aiProfile: true,
      bounties: {
        columns: { id: true, status: true, amountRyo: true },
        where: eq(bounty.status, "OPEN"),
      },
      bountySignups: {
        columns: { id: true, bountyId: true },
      },
      // Queue entries come with the user, so participants without queues cost nothing.
      queue: { orderBy: (table, { asc }) => [asc(table.position)] },
    },
    where: inArray(userData.userId, [...userIds, ...allyAiIds, ...targetIds]),
  });

/**
 * Per-participant column updates writing settled queued training back in the battle claim,
 * so the gains commit with the participant's status.
 */
export const buildQueuedTrainingClaim = (
  queuedParticipants: QueuedBattleTraining[],
  energyCapacity: Record<string, number>,
  settlePoolRecovery: boolean,
) => {
  const queueUpdate: Record<string, SQL<unknown>> = {};
  if (queuedParticipants.length === 0) return queueUpdate;
  const queueCase = (
    column: keyof typeof userData.$inferSelect,
    entries: typeof queuedParticipants,
    value: (entry: (typeof queuedParticipants)[number]) => unknown,
  ) =>
    sql`CASE ${sql.join(
      entries.map(
        (entry) =>
          sql`WHEN ${userData.userId} = ${entry.user.userId} THEN ${value(entry)}`,
      ),
      sql` `,
    )} ELSE ${userData[column]} END`;
  // A recovery-only claim has no tracker changes. Leave concurrent quest receipts alone.
  const training = queuedParticipants.filter((entry) => entry.energy || entry.mastery);
  if (training.length)
    queueUpdate.questData = queueCase("questData", training, (entry) =>
      JSON.stringify(entry.user.questData),
    );
  queueUpdate.updatedAt = sql`CASE WHEN ${inArray(
    userData.userId,
    queuedParticipants.map((entry) => entry.user.userId),
  )} THEN ${nextSnapshotSql(userData.updatedAt)} ELSE ${userData.updatedAt} END`;
  const energyParticipants = queuedParticipants.filter((entry) => entry.energy);
  const recoveryParticipants = settlePoolRecovery
    ? queuedParticipants
    : energyParticipants;
  if (recoveryParticipants.length) {
    queueUpdate.curEnergy = queueCase(
      "curEnergy",
      recoveryParticipants,
      (entry) =>
        entry.energy?.curEnergy ??
        Math.min(
          entry.original.curEnergy + entry.regen,
          energyCapacity[entry.original.userId] ?? entry.original.maxEnergy,
        ),
    );
    for (const pool of PoolTypes) {
      const { cur, max } = getPoolKeys(pool);
      // Round integer pools like a profile refresh before binding the CASE parameter.
      queueUpdate[cur] = queueCase(cur, recoveryParticipants, (entry) =>
        Math.round(Math.min(entry.original[cur] + entry.regen, entry.original[max])),
      );
    }
    queueUpdate.regenAt = queueCase(
      "regenAt",
      recoveryParticipants,
      (entry) => entry.regenAt,
    );
  }
  if (energyParticipants.length) {
    // Advancing the head consumes the settled rows in this same statement.
    queueUpdate.energyQueueHead = queueCase(
      "energyQueueHead",
      energyParticipants,
      (entry) => entry.energy?.head,
    );
    queueUpdate.experience = queueCase(
      "experience",
      energyParticipants,
      (entry) => sql`${userData.experience} + ${entry.amount}`,
    );
    queueUpdate.petExperience = queueCase(
      "petExperience",
      energyParticipants,
      (entry) => petExperienceGainSql(entry.amount),
    );
    for (const stat of CombatStatNames) {
      queueUpdate[stat] = queueCase(
        stat,
        energyParticipants,
        (entry) => sql`${userData[stat]} + ${entry.energy?.gains[stat] ?? 0}`,
      );
    }
  }
  const masteryParticipants = queuedParticipants.filter((entry) => entry.mastery);
  if (masteryParticipants.length) {
    for (const column of [
      "masteryQueueHead",
      "elementalQueueHead",
      "currentlyTrainingElement",
      "elementalTrainingStartedAt",
      "elementalTrainingSpeed",
      "currentlyTrainingMastery",
      "masteryTrainingStartedAt",
      "trainingSpeed",
      "dailyTrainings",
    ] as const) {
      const participants = masteryParticipants.filter(
        (entry) => entry.mastery && column in entry.mastery.update,
      );
      if (!participants.length) continue;
      queueUpdate[column] = queueCase(
        column,
        participants,
        (entry) => entry.user[column],
      );
    }
    queueUpdate.elementalMastery = queueCase(
      "elementalMastery",
      masteryParticipants,
      (entry) => JSON.stringify(entry.user.elementalMastery),
    );
    for (const stat of MasteryNames) {
      queueUpdate[stat] = queueCase(
        stat,
        masteryParticipants,
        (entry) =>
          masteryGainUpdates(entry.mastery?.gains ?? {})[stat] ??
          sql`${userData[stat]}`,
      );
    }
  }
  return queueUpdate;
};

/**
 * Build the `battleHistory` selection for `initiateBattle`, including predicates on
 * `attackedId`, `defenderId`, `createdAt`.
 */
export const selectBattleHistoryForInitiateBattle = (
  client: Pick<DrizzleClient, "select">,
  userIds: string[],
  targetIds: string[],
) =>
  client
    .select({
      count: count(),
      quickMatches:
        sql<number>`COUNT(CASE WHEN ${battleHistory.battleType} = 'QUICK_PVP' THEN 1 END)`.mapWith(
          Number,
        ),
    })
    .from(battleHistory)
    .where(
      and(
        or(
          and(
            inArray(battleHistory.attackedId, userIds),
            inArray(battleHistory.defenderId, targetIds),
          ),
          and(
            inArray(battleHistory.attackedId, targetIds),
            inArray(battleHistory.defenderId, userIds),
          ),
        ),
        gt(battleHistory.createdAt, secondsFromDate(-60 * 60, new Date())),
        // Exhibition history remains viewable without reducing ordinary PvP rewards.
        notExists(
          client
            .select({ id: tournamentMatch.id })
            .from(tournamentMatch)
            .innerJoin(tournament, eq(tournament.id, tournamentMatch.tournamentId))
            .where(
              and(
                eq(tournamentMatch.userId1, battleHistory.attackedId),
                eq(tournamentMatch.battleId, battleHistory.battleId),
                eq(tournament.type, "EVENT"),
              ),
            ),
        ),
      ),
    );

/** Build the `userItem` listing for `initiateBattle`, including predicates on `userId`, `itemId`, `quantity`. */
export const listUserItemForInitiateBattle = (
  client: Pick<DrizzleClient, "query">,
  userIds: string[],
  targetIds: string[],
  itemIds: string[],
) =>
  client.query.userItem.findMany({
    where: and(
      or(inArray(userItem.userId, userIds), inArray(userItem.userId, targetIds)),
      inArray(userItem.itemId, itemIds),
      gt(userItem.quantity, 0),
      eq(userItem.isInAuction, false),
      or(
        isNull(userItem.craftingFinishedAt),
        lt(userItem.craftingFinishedAt, new Date()),
      ),
    ),
    columns: {
      id: true,
      userId: true,
      itemId: true,
      level: true,
      experience: true,
      activeVariantId: true,
      fortification: true,
      equipped: true,
    },
    with: {
      item: {
        columns: { id: true },
        with: { variants: true },
      },
    },
  });

/**
 * Build the `jutsu` listing for `initiateBattle`, using predicates on `injectableInBattle`,
 * when a concurrent edit prevents hydrating them from `jutsuDefinitions`.
 */
export const listJutsuForInitiateBattle2 = (client: Pick<DrizzleClient, "query">) =>
  client.query.jutsu.findMany({ where: eq(jutsu.injectableInBattle, true) });

/** Preload the starting side's persistent boss HP and the hunt window. */
export const selectWarCypherHuntForInitiateBattle = (
  client: Pick<DrizzleClient, "select">,
  boss: CypherBossInput,
) => {
  const timing = { endsAt: warCypherHunt.endsAt, resolvedAt: warCypherHunt.resolvedAt };
  const hunt = eq(warCypherHunt.id, boss.huntId);
  if (boss.isWorldWar) {
    return client
      .select({
        ...timing,
        decryptedAt: warCypherHuntParticipant.decryptedAt,
        bossCurrentHealth: warCypherHuntParticipant.bossCurrentHealth,
        bossMaxHealth: warCypherHuntParticipant.bossMaxHealth,
      })
      .from(warCypherHunt)
      .innerJoin(
        warCypherHuntParticipant,
        and(
          eq(warCypherHuntParticipant.huntId, warCypherHunt.id),
          eq(warCypherHuntParticipant.villageId, boss.sideVillageId),
        ),
      )
      .where(hunt);
  }
  const side = boss.isAttacker ? "attacker" : "defender";
  return client
    .select({
      ...timing,
      decryptedAt: warCypherHunt[`${side}DecryptedAt`],
      bossCurrentHealth: warCypherHunt[`${side}BossCurrentHealth`],
      bossMaxHealth: warCypherHunt[`${side}BossMaxHealth`],
    })
    .from(warCypherHunt)
    .where(hunt);
};

/**
 * Build the `quest` lookup for `initiateBattle`, selecting only
 * `raidBossCurrentHealth` and `raidBossMaxHealth`, using predicates on `id`.
 */
export const findQuestForInitiateBattle = (
  client: Pick<DrizzleClient, "query">,
  info: { raidQuestId: string },
) =>
  client.query.quest.findFirst({
    where: eq(quest.id, info.raidQuestId),
    columns: { raidBossCurrentHealth: true, raidBossMaxHealth: true },
  });

/**
 * Build the `raidParticipation` listing for `initiateBattle`, selecting only `userId`
 * and `battleCount`, using predicates on `questId` and `userId`.
 */
export const listRaidParticipationForInitiateBattle = (
  client: Pick<DrizzleClient, "query">,
  info: { raidQuestId: string },
  userIds: string[],
  targetIds: string[],
) =>
  client.query.raidParticipation.findMany({
    where: and(
      eq(raidParticipation.questId, info.raidQuestId),
      inArray(raidParticipation.userId, [...new Set([...userIds, ...targetIds])]),
    ),
    columns: { userId: true, battleCount: true },
  });

/**
 * Build the `tournament` listing for `initiateBattle`, selecting only `eventData`,
 * using predicates on `type` and `status`.
 */
export const listTournamentForInitiateBattle = (client: Pick<DrizzleClient, "query">) =>
  client.query.tournament.findMany({
    where: and(
      eq(tournament.type, "EVENT"),
      inArray(tournament.status, ["OPEN", "IN_PROGRESS"]),
    ),
    columns: { eventData: true },
    limit: 100,
  });

/** Build the `userPet` listing for `initiateBattle`, using predicates on `userId`. */
export const listUserPetForInitiateBattle = (
  client: Pick<DrizzleClient, "query">,
  userIds: string[],
  targetIds: string[],
) =>
  client.query.userPet.findMany({
    where: inArray(userPet.userId, [...userIds, ...targetIds]),
    with: { species: true },
  });

/** Build the `jutsu` listing for `initiateBattle`, using predicates on `userId` and `jutsuIds`. */
export const listJutsuForInitiateBattle3 = (
  client: Pick<DrizzleClient, "query" | "select">,
  userIds: string[],
  targetIds: string[],
) =>
  client.query.jutsu.findMany({
    where: (table) =>
      and(
        eq(table.jutsuType, "PETS"),
        eq(table.hidden, false),
        exists(
          client
            .select({ one: sql`1` })
            .from(userPet)
            .where(
              and(
                inArray(userPet.userId, [...userIds, ...targetIds]),
                sql`JSON_CONTAINS(${userPet.jutsuIds}, JSON_QUOTE(${table.id}))`,
              ),
            ),
        ),
      ),
  });

/**
 * Build the `battle` insert for `createBattle`, from the battle exactly as it is stored:
 * its extraState already holds the shared catalogs (see `buildStoredExtraState`).
 */
export const insertBattleForCreateBattle = (
  client: Pick<DrizzleClient, "insert">,
  stored: CompleteBattle,
) =>
  client.insert(battle).values({
    id: stored.id,
    battleType: stored.battleType,
    background: stored.background,
    usersState: stored.usersState,
    usersEffects: stored.usersEffects,
    groundEffects: stored.groundEffects,
    width: stored.width,
    height: stored.height,
    ...packBattleExtraState(stored.extraState),
    rewardScaling: stored.rewardScaling,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
    roundStartAt: stored.roundStartAt,
    activeUserId: stored.activeUserId,
    forceKeepPools: stored.forceKeepPools,
  });

/**
 * Build the `battleHistory` update recording how a battle ended for one fighter, on their
 * side of each history row of that battle; the other side keeps its own record.
 */
export const updateBattleHistoryForUpdateUser = (
  client: Pick<DrizzleClient, "update">,
  battleId: string,
  userId: string,
  outcome: BattleOutcome,
) =>
  client
    .update(battleHistory)
    .set({
      attackerOutcome: sql`IF(${battleHistory.attackedId} = ${userId}, ${outcome}, ${battleHistory.attackerOutcome})`,
      defenderOutcome: sql`IF(${battleHistory.defenderId} = ${userId}, ${outcome}, ${battleHistory.defenderOutcome})`,
    })
    .where(
      and(
        eq(battleHistory.battleId, battleId),
        or(eq(battleHistory.attackedId, userId), eq(battleHistory.defenderId, userId)),
      ),
    );

/** Build the `battleHistory` insert for `createBattle`. */
export const insertBattleHistoryForCreateBattle = (
  client: Pick<DrizzleClient, "insert">,
  userIds: string[],
  targetIds: string[],
  battleId: string,
  battleType: BattleType,
  privateWarCamp: boolean,
) =>
  client.insert(battleHistory).values(
    userIds.flatMap((i) =>
      targetIds.map((t) => ({
        battleId,
        battleType,
        privateWarCamp,
        attackedId: i,
        defenderId: t,
        createdAt: new Date(),
      })),
    ),
  );

/** A heal or a change to any Cypher participant's eligibility rejects the whole group. */
const matchBattleParticipants = (
  participantIds: string[],
  snapshots: Pick<UserData, "userId" | "curHealth">[],
  cypherBoss: { huntId: string; warId: string; sideVillageId: string } | undefined,
  ...entryConditions: (SQL | undefined)[]
) => {
  const expectedRows = participantIds.length;
  if (!snapshots[0] || snapshots.length !== expectedRows) return sql`false`;
  const cypherEntry =
    cypherBoss &&
    and(
      openCypherHunt(cypherBoss.huntId, cypherBoss.sideVillageId),
      warMembershipGuard(cypherBoss.warId, cypherBoss.sideVillageId),
    );
  // Only claim the non-AI rows used to derive the expected count.
  const participants = inArray(userData.userId, participantIds);
  const eligible = and(...entryConditions);
  if (expectedRows === 1)
    return and(
      participants,
      eligible,
      eq(userData.curHealth, snapshots[0].curHealth),
      cypherEntry,
    );

  const matches = or(
    ...snapshots.map(({ userId, curHealth }) =>
      and(eq(userData.userId, userId), eq(userData.curHealth, curHealth)),
    ),
  );
  // COUNT forces MySQL to materialize and lock the matching rows before the UPDATE.
  // A Cypher player can leave a claimed lobby. Check every entry condition here so
  // a lost seat cannot claim only the remaining players and wake them on rollback.
  const counted = and(matches, cypherEntry, cypherBoss && eligible);
  return and(
    participants,
    cypherBoss ? undefined : eligible,
    sql`(SELECT matched FROM (
      SELECT COUNT(*) AS matched FROM ${userData} WHERE ${counted} FOR UPDATE
    ) AS battleHealth) = ${expectedRows}`,
  );
};

/** Build the `userData` update for `createBattle`, including predicates on `userId`, `activePetId`, `petTask`. */
export const updateUserDataForCreateBattle = (
  client: DrizzleClient,
  queueUpdate: Record<string, SQL<unknown>>,
  battleId: string,
  info: {
    villageDuty?: {
      startedAt: string;
      slot: number;
      villageId: string;
      battleId: string;
      passive?: boolean;
    };
    actionReadiness?: ActionReadiness;
    combatLesson?: CombatLesson;
    tournamentGame?: undefined | { id: string; battleId: string; aiOnly: false | true };
    hunting?: undefined | import("@/validators/hunting").HuntingBattleState;
    questAttempt?: undefined | import("@/drizzle/schema").UserQuest;
    questPostUpdatedAt?: Date;
    kageMatch?:
      | undefined
      | {
          id: string;
          villageId: string;
          kageId: string;
          tenure: string;
          battleId: string;
          ai: false | true;
          instantRequest?: undefined | { id: string; scheduledAt: string };
        };
    territoryWar?: undefined | import("@/drizzle/schema").TerritoryWar;
    clanBattle?: undefined | { queueId: string; battleId: string };
    quickEntryIds?: string[];
    raidQueueClaim?: { teamId: string; claimId: string };
    cypherBoss?: { huntId: string; warId: string; sideVillageId: string };
    questBattleSource?: { questId: undefined | string } | undefined;
    caravan?: CaravanBattleState;
  },
  battleType: BattleType,
  userIds: string[],
  stealthBreakUserIds: string[],
  warAggressorIds: string[],
  bracketImmunityAggressorIds: string[],
  allParticipantIds: string[],
  fetchedUsers: Pick<
    UserData,
    | "userId"
    | "curHealth"
    | "activePetId"
    | "petTask"
    | "stealthActive"
    | "stealthActivatedAt"
    | "stealth"
  >[],
  sector: undefined | number,
  huntingEquipment: Pick<
    import("@/drizzle/schema").UserItem,
    "id" | "quantity" | "equipped" | "durability"
  >[],
  partyQuestSnapshots: Pick<
    import("@/drizzle/schema").BattleAction,
    "updatedAt" | "userId"
  >[],
  users: Pick<
    UserData,
    | "userId"
    | "role"
    | "playsAsPlayer"
    | "rank"
    | "isAi"
    | "isOutlaw"
    | "clanId"
    | "villageId"
    | "bloodlineId"
    | "bloodright"
  >[],
  queuedParticipants: { original: import("@/drizzle/schema").UserData }[],
  questEncounter:
    | undefined
    | {
        kind: "quest";
        battleId: string;
        id: string;
        quest: import("@/drizzle/schema").Quest;
        tracker: import("@/validators/objectives").QuestTrackerType;
      },
  dungeonEncounter:
    | undefined
    | (Omit<DungeonBattleState, "lastActionRound"> & {
        kind: "dungeon";
        battleId: string;
        waves: EncounterWave[];
      }),
  longitude: undefined | number,
  latitude: undefined | number,
) =>
  client
    .update(userData)
    .set({
      ...queueUpdate,
      status: "BATTLE",
      battleId: battleId,
      ...(!info.tournamentGame &&
      ["SPARRING", "QUICK_PVP", "COMBAT"].includes(battleType)
        ? { pvpFights: sql`${userData.pvpFights} + 1` }
        : {}),
      ...(!info.tournamentGame &&
      !info.combatLesson &&
      !["SPARRING", "QUICK_PVP", "COMBAT"].includes(battleType)
        ? { pveFights: sql`${userData.pveFights} + 1` }
        : {}),
      ...(!info.tournamentGame &&
      ["SPARRING", "QUICK_PVP", "COMBAT", "SHRINE_WAR"].includes(battleType)
        ? {
            immunityUntil: sql`CASE WHEN ${inArray(userData.userId, userIds)} THEN NOW(3) ELSE ${userData.immunityUntil} END`,
          }
        : {}),
      // Break stealth when entering combat
      // Defenders (being attacked) always lose stealth
      // Attackers roll to keep stealth based on their stealth stat
      ...(stealthBreakUserIds.length > 0
        ? {
            stealthActive: sql`CASE WHEN ${inArray(userData.userId, stealthBreakUserIds)} THEN false ELSE ${userData.stealthActive} END`,
            stealthActivatedAt: sql`CASE WHEN ${inArray(userData.userId, stealthBreakUserIds)} THEN NULL ELSE ${userData.stealthActivatedAt} END`,
          }
        : {}),
      // Stamp war aggressors AND bracket-immunity aggressors in the same update so the WHERE guard
      // (status/sector match) gates both the battle entry and these timers atomically. GREATEST never
      // shortens an existing longer stamp; any leak on the rollback path is bounded (war ~2h, bracket
      // immunity ~30m) and fail-safe — a lingering bracket lift only makes the aggressor more attackable.
      ...(warAggressorIds.length > 0
        ? {
            warParticipantUntil: sql`CASE WHEN ${inArray(userData.userId, warAggressorIds)} THEN ${extendWarParticipantSql()} ELSE ${userData.warParticipantUntil} END`,
          }
        : {}),
      ...(bracketImmunityAggressorIds.length > 0
        ? {
            bracketImmunityLiftedUntil: sql`CASE WHEN ${inArray(userData.userId, bracketImmunityAggressorIds)} THEN ${liftBracketImmunitySql()} ELSE ${userData.bracketImmunityLiftedUntil} END`,
          }
        : {}),
      bracketImmunityPausedAt: sql`CASE WHEN ${userData.bracketImmunityLiftedUntil} > NOW(3) THEN NOW(3) ELSE NULL END`,
      minigameRunId: null,
      minigameProtectionUntil: null,
    })
    .where(
      matchBattleParticipants(
        allParticipantIds,
        fetchedUsers
          .filter((user) => allParticipantIds.includes(user.userId))
          .map((user) => {
            const recovering = info.actionReadiness?.initial;
            return recovering?.userId === user.userId
              ? recovering
              : (queuedParticipants.find(
                  ({ original }) => original.userId === user.userId,
                )?.original ?? user);
          }),
        info.cypherBoss,
        // A rotated or released patrol lease must not admit a stale encounter.
        info.villageDuty
          ? sql`EXISTS (SELECT 1 FROM ${villageDutyShift} WHERE ${villageDutyShift.villageId} = ${info.villageDuty.villageId} AND ${villageDutyShift.startedAt} = ${new Date(info.villageDuty.startedAt)} AND JSON_UNQUOTE(JSON_EXTRACT(${villageDutyShift.patrols}, ${`$[${info.villageDuty.slot}].battleId`})) = ${info.villageDuty.battleId})`
          : undefined,
        // Protection granted after preload must also prevent the final incoming PvP claim.
        battleType === "COMBAT"
          ? or(
              inArray(userData.userId, userIds),
              and(
                lte(userData.immunityUntil, sql`NOW(3)`),
                sql`NOT ${hasMinigameProtection()}`,
              ),
            )
          : undefined,
        // Stealth activation during preload must win over a passive patrol's stale visibility snapshot.
        ...(info.villageDuty?.passive
          ? fetchedUsers
              .filter((user) => allParticipantIds.includes(user.userId))
              .map((user) =>
                or(
                  ne(userData.userId, user.userId),
                  and(
                    eq(userData.stealthActive, user.stealthActive),
                    user.stealthActivatedAt
                      ? eq(userData.stealthActivatedAt, user.stealthActivatedAt)
                      : isNull(userData.stealthActivatedAt),
                    eq(userData.stealth, user.stealth),
                  ),
                ),
              )
          : []),
        info.actionReadiness?.notice
          ? or(
              ne(userData.userId, info.actionReadiness.initial.userId),
              info.actionReadiness.where,
            )
          : undefined,
        // A companion swap during preload must not claim a battle with a stale active pet.
        ...(petsAllowedInBattle(battleType)
          ? fetchedUsers
              .filter((user) => allParticipantIds.includes(user.userId))
              .map((user) =>
                or(
                  ne(userData.userId, user.userId),
                  and(
                    user.activePetId
                      ? eq(userData.activePetId, user.activePetId)
                      : isNull(userData.activePetId),
                    user.petTask
                      ? sql`JSON_CONTAINS(${userData.petTask}, ${JSON.stringify(user.petTask)})`
                      : isNull(userData.petTask),
                  ),
                ),
              )
          : []),
        ...(info.hunting
          ? [
              info.actionReadiness?.where ?? eq(userData.status, "AWAKE"),
              isNull(userData.battleId),
              eq(userData.occupation, "HUNTER"),
              eq(userData.isBanned, false),
              eq(userData.isAi, false),
              eq(userData.sector, sector ?? -1),
              ...(info.hunting.mapId
                ? [
                    eq(userData.longitude, longitude ?? -1),
                    eq(userData.latitude, latitude ?? -1),
                    matchesPublishedSectorMap(info.hunting.mapId, sector ?? -1),
                  ]
                : []),
              gte(
                userData.huntingExperience,
                HUNTING_REQUIRED_EXP[info.hunting.contract.rank],
              ),
              ...huntingEquipment.map((snapshot) =>
                exists(
                  client
                    .select({ one: sql`1` })
                    .from(userItem)
                    .where(
                      and(
                        eq(userItem.id, snapshot.id),
                        eq(userItem.userId, userData.userId),
                        eq(userItem.isInAuction, false),
                        eq(userItem.equipped, snapshot.equipped),
                        eq(userItem.quantity, snapshot.quantity),
                        eq(userItem.durability, snapshot.durability),
                      ),
                    ),
                ),
              ),
              // A merge can hide equipment during the positive-only preload. Reject
              // unpreloaded rows even if the merge has published before admission.
              notExists(
                client
                  .select({ one: sql`1` })
                  .from(userItem)
                  .where(
                    and(
                      eq(userItem.userId, userData.userId),
                      ne(userItem.equipped, "NONE"),
                      ne(userItem.quantity, 0),
                      eq(userItem.isInAuction, false),
                      or(
                        isNull(userItem.craftingFinishedAt),
                        lt(userItem.craftingFinishedAt, new Date()),
                      ),
                      notInArray(
                        userItem.id,
                        huntingEquipment.map((snapshot) => snapshot.id),
                      ),
                    ),
                  ),
              ),
            ]
          : []),
        ...(info.tournamentGame
          ? [
              eq(userData.status, "AWAKE"),
              isNull(userData.battleId),
              eq(userData.sector, MAP_WAKE_ISLAND_SECTOR),
              exists(
                client
                  .select({ one: sql`1` })
                  .from(tournamentMatch)
                  .where(
                    and(
                      eq(tournamentMatch.id, info.tournamentGame.id),
                      eq(tournamentMatch.battleId, battleId),
                      eq(tournamentMatch.state, "WAITING"),
                    ),
                  ),
              ),
            ]
          : []),
        ...partyQuestSnapshots.map((snapshot) =>
          or(
            ne(userData.userId, snapshot.userId),
            eq(userData.updatedAt, snapshot.updatedAt),
          ),
        ),
        info.questAttempt
          ? questAttemptIsActive(
              client,
              info.questAttempt,
              getContentRole(
                users.find((u) => u.userId === info.questAttempt?.userId) ?? {
                  role: "USER",
                  playsAsPlayer: false,
                },
              ),
            )
          : undefined,
        // Queue spending must match its preload even if movement or another claim raced us.
        ...queuedParticipants.map(({ original }) =>
          or(
            ne(userData.userId, original.userId),
            and(
              eq(userData.updatedAt, original.updatedAt),
              eq(userData.status, original.status),
              queueUpdate.regenAt
                ? and(
                    eq(userData.regenAt, original.regenAt),
                    eq(userData.curChakra, original.curChakra),
                    eq(userData.curStamina, original.curStamina),
                    eq(userData.curEnergy, original.curEnergy),
                  )
                : undefined,
              eq(userData.sector, original.sector),
              eq(userData.longitude, original.longitude),
              eq(userData.latitude, original.latitude),
              eq(userData.rank, original.rank),
              ...MasteryNames.map((stat) => eq(userData[stat], original[stat])),
              ...elementalSnapshotConditions(original),
              sql`${userData.masteryRanks} = CAST(${JSON.stringify(original.masteryRanks)} AS JSON)`,
              eq(userData.isBanned, original.isBanned),
              eq(userData.isOutlaw, original.isOutlaw),
              original.villageId
                ? eq(userData.villageId, original.villageId)
                : isNull(userData.villageId),
            ),
          ),
        ),
        // A refund or swap may finish after preload but before the participant status claim.
        or(
          ...users
            .filter((user) => allParticipantIds.includes(user.userId))
            .map(matchBloodrightSnapshot),
        ),
        // Never move an AI into a battle: its row is shared by everyone
        // fighting it, and the battle state clones it under a fresh id anyway.
        // Redundant with the claim list above, but kept so a drifting AI
        // classification fails the CAS guard instead of claiming a shared row.
        eq(userData.isAi, false),
        // The team roster and awake status must survive preload until the atomic claim.
        ...(questEncounter
          ? [
              eq(userData.questPartyId, questEncounter.id),
              or(
                eq(userData.status, "AWAKE"),
                info.actionReadiness?.notice
                  ? and(
                      eq(userData.userId, info.actionReadiness.initial.userId),
                      info.actionReadiness.where,
                    )
                  : undefined,
              ),
            ]
          : []),
        ...(info.kageMatch
          ? [
              or(
                eq(userData.status, "AWAKE"),
                info.actionReadiness?.notice
                  ? and(
                      eq(userData.userId, info.actionReadiness.initial.userId),
                      info.actionReadiness.where,
                    )
                  : undefined,
              ),
              eq(userData.villageId, info.kageMatch.villageId),
              ...users
                .filter((u) => userIds.includes(u.userId))
                .map((u) =>
                  or(
                    ne(userData.userId, u.userId),
                    and(
                      isNull(userData.anbuId),
                      gte(userData.villagePrestige, KAGE_PRESTIGE_REQUIREMENT),
                      eq(userData.rank, u.rank),
                      eq(userData.isBanned, false),
                      eq(userData.isOutlaw, false),
                      lt(
                        userData.joinedVillageAt,
                        secondsFromNow(-KAGE_MIN_DAYS_IN_VILLAGE * 86400 + 1),
                      ),
                    ),
                  ),
                ),
            ]
          : []),
        ...(info.territoryWar
          ? [
              eq(userData.sector, info.territoryWar.sector),
              eq(userData.isBanned, false),
              exists(
                client
                  .select({ one: sql`1` })
                  .from(territoryWar)
                  .where(
                    and(
                      eq(territoryWar.id, info.territoryWar.id),
                      isNull(territoryWar.resolvedAt),
                      gt(territoryWar.endsAt, new Date()),
                    ),
                  ),
              ),
              ...users
                .filter((user) => !user.isAi)
                .map((user) =>
                  or(
                    ne(userData.userId, user.userId),
                    and(
                      eq(userData.isOutlaw, user.isOutlaw),
                      user.clanId
                        ? eq(userData.clanId, user.clanId)
                        : isNull(userData.clanId),
                      user.villageId
                        ? eq(userData.villageId, user.villageId)
                        : isNull(userData.villageId),
                    ),
                  ),
                ),
            ]
          : []),
        info.raidQueueClaim &&
          and(
            eq(userData.status, "QUEUED"),
            exists(
              client
                .select({ one: sql`1` })
                .from(mpvpBattleUser)
                .innerJoin(
                  mpvpBattleQueue,
                  eq(mpvpBattleQueue.id, mpvpBattleUser.clanBattleId),
                )
                .where(
                  and(
                    eq(mpvpBattleUser.userId, userData.userId),
                    eq(mpvpBattleQueue.id, info.raidQueueClaim.teamId),
                    eq(mpvpBattleQueue.battleId, info.raidQueueClaim.claimId),
                  ),
                ),
            ),
          ),
        ["CLAN_BATTLE", "TERRITORY_WAR"].includes(battleType) && info.clanBattle
          ? and(
              eq(userData.status, "QUEUED"),
              exists(
                client
                  .select({ one: sql`1` })
                  .from(mpvpBattleUser)
                  .innerJoin(
                    mpvpBattleQueue,
                    eq(mpvpBattleUser.clanBattleId, mpvpBattleQueue.id),
                  )
                  .where(
                    and(
                      eq(mpvpBattleUser.userId, userData.userId),
                      eq(mpvpBattleQueue.id, info.clanBattle.queueId),
                      eq(mpvpBattleQueue.battleId, battleId),
                    ),
                  ),
              ),
            )
          : battleType === "QUICK_PVP"
            ? and(
                eq(userData.status, "QUEUED"),
                info.quickEntryIds?.length === 2
                  ? holdsQuickEntry(userData.userId, info.quickEntryIds)
                  : sql`false`,
              )
            : battleType === "RANKED_PVP"
              ? // Ranked participants are claimed straight from the queue, so require
                // QUEUED specifically: a player who just left the queue (now AWAKE)
                // must not be pulled into a ranked battle by a poll whose snapshot
                // predated their leave.
                and(
                  eq(userData.status, "QUEUED"),
                  exists(selectClaimedRankedQueueEntry(client, userData.userId)),
                )
              : or(
                  info.actionReadiness?.notice
                    ? and(
                        eq(userData.userId, info.actionReadiness.initial.userId),
                        info.actionReadiness.where,
                      )
                    : undefined,
                  eq(userData.status, "AWAKE"),
                  eq(userData.status, "QUEUED"),
                  info.questAttempt?.isolated &&
                    battleType === "QUEST" &&
                    info.questBattleSource?.questId === info.questAttempt.questId
                    ? and(
                        eq(userData.userId, info.questAttempt.userId),
                        eq(userData.status, "BATTLE"),
                        isNull(userData.battleId),
                      )
                    : undefined,
                ),
        ...(dungeonEncounter
          ? [
              eq(userData.status, "QUEUED"),
              sql`EXISTS (SELECT 1 FROM ${dungeonMember} WHERE ${dungeonMember.runId} = ${dungeonEncounter.runId} AND ${dungeonMember.activeUserId} = ${userData.userId})`,
              exists(
                client
                  .select({ one: sql`1` })
                  .from(dungeonRun)
                  .where(
                    and(
                      eq(dungeonRun.id, dungeonEncounter.runId),
                      eq(dungeonRun.version, dungeonEncounter.runVersion),
                      eq(dungeonRun.battleId, battleId),
                      eq(dungeonRun.status, "FIGHTING"),
                      gt(dungeonRun.expiresAt, new Date()),
                    ),
                  ),
              ),
            ]
          : []),
        // Escorts fight their caravan's battles from its queue; no other battle claims them.
        ...(info.caravan
          ? [
              withoutDungeonReservation(),
              sql`EXISTS (SELECT 1 FROM ${caravanEncounter} WHERE ${caravanEncounter.id} = ${info.caravan.encounterId} AND ${caravanEncounter.battleId} = ${battleId} AND ${caravanEncounter.status} = 'STARTING')`,
              info.caravan.guardIds.length > 0
                ? or(
                    and(
                      inArray(userData.userId, info.caravan.guardIds),
                      eq(userData.status, "QUEUED"),
                      sql`NOT ${withoutCaravanEscort()}`,
                    ),
                    and(
                      notInArray(userData.userId, info.caravan.guardIds),
                      eq(userData.status, "AWAKE"),
                      withoutCaravanEscort(),
                    ),
                  )
                : and(eq(userData.status, "AWAKE"), withoutCaravanEscort()),
            ]
          : !dungeonEncounter
            ? [withoutDungeonReservation(), withoutQueuedEscort()]
            : []),
        battleType !== "QUICK_PVP" ? sql`NOT ${holdsQuickEntry()}` : undefined,
        // A post action must still belong to the same active goal after combat preload.
        info.questPostUpdatedAt
          ? and(
              eq(userData.updatedAt, info.questPostUpdatedAt),
              info.actionReadiness?.where ?? eq(userData.status, "AWAKE"),
            )
          : undefined,
        // Team members and solo post visitors must still occupy the launch tile.
        ...(battleType === "COMBAT" ||
        battleType === "VILLAGE_PROTECTOR" ||
        info.questPostUpdatedAt ||
        questEncounter
          ? [
              and(
                ...(sector !== undefined ? [eq(userData.sector, sector)] : []),
                ...(longitude !== undefined ? [eq(userData.longitude, longitude)] : []),
                ...(latitude !== undefined ? [eq(userData.latitude, latitude)] : []),
              ),
            ]
          : []),
      ),
    );

/**
 * Build the `tournamentMatch` update for `createBattle`, setting `battleId`, using
 * predicates on `userId1` and `userId2`.
 */
export const updateTournamentMatchForCreateBattle = (
  client: Pick<DrizzleClient, "update">,
  battleId: string,
  userIds: string[],
  targetIds: string[],
) =>
  client
    .update(tournamentMatch)
    .set({ battleId })
    .where(
      or(
        and(
          inArray(tournamentMatch.userId1, userIds),
          inArray(tournamentMatch.userId2, targetIds),
        ),
        and(
          inArray(tournamentMatch.userId2, userIds),
          inArray(tournamentMatch.userId1, targetIds),
        ),
      ),
    );

/**
 * Build the `village` update for `initiateBattle`, setting `kageScheduleVersion`,
 * including predicates on `id`, `kageId`, `leaderUpdatedAt`.
 */
export const updateVillageForInitiateBattle = (
  client: Pick<DrizzleClient, "update" | "select">,
  m: {
    instantRequest?: { id: undefined | string } | undefined;
    villageId: string;
    kageId: string;
    tenure: string;
    id: string;
    ai: false | true;
  },
  launchAt: Date,
) =>
  client
    .update(village)
    .set({
      kageScheduleVersion: sql`${village.kageScheduleVersion} + 1`,
      ...(m.instantRequest?.id && {
        kageSchedule: sql`JSON_REMOVE(${village.kageSchedule}, '$.instantChallenge')`,
      }),
    })
    .where(
      and(
        eq(village.id, m.villageId),
        eq(village.kageId, m.kageId),
        eq(village.leaderUpdatedAt, new Date(m.tenure)),
        ...(m.instantRequest?.id
          ? [
              sql`JSON_UNQUOTE(JSON_EXTRACT(${village.kageSchedule}, '$.instantChallenge.id')) = ${m.instantRequest?.id}`,
              sql`JSON_UNQUOTE(JSON_EXTRACT(${village.kageSchedule}, '$.instantChallenge.matchId')) = ${m.id}`,
              sql`JSON_UNQUOTE(JSON_EXTRACT(${village.kageSchedule}, '$.instantChallenge.expiresAt')) > ${launchAt.toISOString()}`,
              sql`JSON_UNQUOTE(JSON_EXTRACT(${village.kageSchedule}, '$.instantChallenge.ai')) = ${String(m.ai)}`,
            ]
          : []),
        notExists(
          client
            .select({ id: war.id })
            .from(war)
            .where(
              and(
                eq(war.status, "ACTIVE"),
                or(
                  and(
                    eq(war.type, "VILLAGE_WAR"),
                    or(
                      eq(war.attackerVillageId, m.villageId),
                      eq(war.defenderVillageId, m.villageId),
                    ),
                  ),
                  and(
                    eq(war.type, "WORLD_WAR"),
                    isNull(war.endedAt),
                    sql`EXISTS (SELECT 1 FROM ${warParticipant} wp WHERE wp.warId = ${war.id} AND wp.villageId = ${m.villageId} AND wp.eliminatedAt IS NULL AND wp.warHealth > 0)`,
                  ),
                ),
              ),
            ),
        ),
      ),
    );

/** Build the `kageDefendedChallenges` update for `initiateBattle`, including predicates on `id`, `status`, `kageId`. */
export const updateKageDefendedChallengesForInitiateBattle = (
  client: Pick<DrizzleClient, "update">,
  battleId: string,
  launchAt: Date,
  m: {
    id: string;
    kageId: string;
    tenure: string;
    instantRequest?: { id: undefined | string; scheduledAt: string } | undefined;
    ai: false | true;
  },
) =>
  client
    .update(kageDefendedChallenges)
    .set({ status: "BATTLE", battleId, startedAt: launchAt })
    .where(
      and(
        eq(kageDefendedChallenges.id, m.id),
        eq(kageDefendedChallenges.status, "SCHEDULED"),
        eq(kageDefendedChallenges.kageId, m.kageId),
        eq(kageDefendedChallenges.tenure, new Date(m.tenure)),
        eq(kageDefendedChallenges.hospitalDeferred, false),
        ...(m.instantRequest?.id
          ? [
              eq(
                kageDefendedChallenges.scheduledAt,
                new Date(m.instantRequest.scheduledAt),
              ),
            ]
          : [
              isNotNull(kageDefendedChallenges.checkedInAt),
              lte(kageDefendedChallenges.scheduledAt, launchAt),
              gte(
                kageDefendedChallenges.scheduledAt,
                secondsFromDate(-KAGE_DEFENSE_GRACE_MINUTES * 60, launchAt),
              ),
            ]),
        m.ai
          ? and(
              eq(kageDefendedChallenges.aiRequested, true),
              eq(kageDefendedChallenges.aiAccepted, true),
            )
          : or(
              eq(kageDefendedChallenges.aiRequested, false),
              eq(kageDefendedChallenges.aiAccepted, false),
            ),
      ),
    );

/**
 * Build the `huntingSession` update for `initiateBattle`, setting `battleId` and
 * `version`, including predicates on `userId`, `id`, `version`.
 */
export const updateHuntingSessionForInitiateBattle = (
  client: Pick<DrizzleClient, "update" | "select">,
  battleId: string,
  meta: {
    userId: string;
    sessionId: string;
    sessionVersion: number;
    contract: { id: string };
    habitatId: string;
    progressVersion: number;
  },
  sector: undefined | number,
) =>
  client
    .update(huntingSession)
    .set({ battleId, version: sql`${huntingSession.version} + 1` })
    .where(
      and(
        eq(huntingSession.userId, meta.userId),
        eq(huntingSession.id, meta.sessionId),
        eq(huntingSession.version, meta.sessionVersion),
        isNull(huntingSession.battleId),
        eq(huntingSession.contractId, meta.contract.id),
        eq(huntingSession.sector, sector ?? -1),
        eq(huntingSession.habitatId, meta.habitatId),
        exists(
          client
            .select({ userId: huntingProgress.userId })
            .from(huntingProgress)
            .where(
              and(
                eq(huntingProgress.userId, meta.userId),
                eq(huntingProgress.contractId, meta.contract.id),
                eq(huntingProgress.version, meta.progressVersion),
              ),
            ),
        ),
      ),
    );

/** Build the `userData` listing for `initiateBattle`, selecting only `userId`, using predicates on `battleId`. */
export const listUserDataForInitiateBattle = (
  client: Pick<DrizzleClient, "query">,
  battleId: string,
) =>
  client.query.userData.findMany({
    columns: { userId: true },
    where: eq(userData.battleId, battleId),
  });

/** Build the `trainingLog` insert for `initiateBattle`. */
export const insertTrainingLogForInitiateBattle = (
  client: Pick<DrizzleClient, "insert">,
  logs: (
    | {
        userId: string;
        stat: CombatStatName;
        amount: number;
        speed: TrainingSpeed;
        trainingFinishedAt: Date;
      }
    | {
        userId: string;
        stat: TimedMasteryName;
        amount: number;
        speed: TrainingSpeed;
        trainingFinishedAt: Date;
      }
  )[],
) => client.insert(trainingLog).values(logs);

/** Restore this battle's participant claims; optional actor scope gives recovery its own write receipt. */
export const updateUserDataForInitiateBattle = (
  client: DrizzleClient,
  info: {
    questAttempt?: { isolated?: undefined | false | true; userId: string } | undefined;
    clanBattle?: undefined | { queueId: string; battleId: string };
  },
  battleType: BattleType,
  battleId: string,
  condition?: SQL,
) =>
  client
    .update(userData)
    .set({
      status: info.questAttempt?.isolated
        ? sql`CASE WHEN ${userData.userId} = ${info.questAttempt.userId} THEN 'BATTLE' ELSE ${battleClaimRollbackStatus(client, battleType, info.clanBattle)} END`
        : battleClaimRollbackStatus(client, battleType, info.clanBattle),
      bracketImmunityLiftedUntil: resumeBracketImmunitySql(),
      bracketImmunityPausedAt: null,
      battleId: null,
    })
    .where(and(eq(userData.battleId, battleId), condition));

/** Build the `battle` deletion, using predicates on `id`. */
export const deleteBattleById = (
  client: Pick<DrizzleClient, "delete">,
  battleId: string,
) => client.delete(battle).where(eq(battle.id, battleId));

/** Build the `battleHistory` deletion, using predicates on `battleId`. */
export const deleteBattleHistoryByBattleId = (
  client: Pick<DrizzleClient, "delete">,
  battleId: string,
) => client.delete(battleHistory).where(eq(battleHistory.battleId, battleId));

/** Build the `userData` listing for `processUsersForBattle`, using predicates on `userId`. */
export const listUserDataForProcessUsersForBattle = (
  client: Pick<DrizzleClient, "query">,
  missingSummonIds: string[],
) =>
  client.query.userData.findMany({
    with: {
      cosmeticSlots: cosmeticSlotRelation,
      spriteAnimationBindings: { with: { animation: true } },
      bloodline: { with: { bloodrightOptions: { with: { jutsu: true } } } },
      sageMode: true,
      village: true,
      items: {
        with: {
          item: { with: { variants: true } },
          imbuements: {
            with: { item: true },
            where: (imbuements) => lt(imbuements.craftingFinishedAt, new Date()),
          },
        },
        where: (items) => and(gt(items.quantity, 0), isNotNull(items.equipped)),
      },
      jutsus: {
        with: { jutsu: true },
        where: (jutsus) => eq(jutsus.equipped, true),
      },
      userSkills: {
        with: { skill: true },
      },
      aiProfile: true,
    },
    where: inArray(userData.userId, missingSummonIds),
  });

/** Combat usage counters recorded for an action, including its optional related bloodline. */
export type DataBattleAction = {
  type: (typeof BattleDataEntryType)[number];
  contentId: string;
  battleType: (typeof BattleTypes)[number];
  battleWon: number;
  relatedBloodlineId?: string;
  userLevel?: number;
  userRank?: typeof dataBattleAction.$inferInsert.userRank;
  turnOrder?: number;
};

/** Build a version-guarded battle deletion so settlement cannot remove a newer battle snapshot. */
export const deleteBattleIfVersionMatches = (
  client: Pick<DrizzleClient, "delete">,
  newBattle: { id: string },
  fetchedVersion: number,
) =>
  client
    .delete(battle)
    .where(and(eq(battle.id, newBattle.id), eq(battle.version, fetchedVersion)));

/** Build the `battle` update for `updateBattleState`, using predicates on `id` and `version`. */
export const updateBattleForUpdateBattleState = (
  client: Pick<DrizzleClient, "update">,
  newBattle: CompleteBattle,
  fetchedVersion: number,
  fetchedWave?: number,
) =>
  client
    .update(battle)
    .set({
      version: newBattle.version,
      createdAt: newBattle.createdAt,
      updatedAt: newBattle.updatedAt,
      usersState: newBattle.usersState,
      usersEffects: newBattle.usersEffects,
      groundEffects: newBattle.groundEffects,
      ...turnExtraStateUpdate(newBattle.extraState, fetchedWave),
      activeUserId: newBattle.activeUserId,
      roundStartAt: newBattle.roundStartAt,
      round: newBattle.round,
    })
    .where(and(eq(battle.id, newBattle.id), eq(battle.version, fetchedVersion)));

/**
 * Rewrite only what a turn changes, within the same version-guarded write; catalogs make
 * the rest of this column far larger. Revealed definitions outlive a despawned summon, and
 * dungeon floors carry their run and pending waves between turns.
 */
const turnExtraStateUpdate = (extraState: ExtraState, fetchedWave?: number) => {
  const changes = (
    [
      "revealedActions",
      "groundEffectTimeTrackers",
      "lessonProgress",
      "dungeon",
      "encounter",
      "replayVersion",
      "replayCapturedAt",
    ] as const
  ).flatMap((key) => {
    // Only advancing the wave changes its preloaded combatants and effects.
    if (
      key === "encounter" &&
      fetchedWave !== undefined &&
      extraState.encounter?.wave === fetchedWave
    )
      return [];
    return extraState[key]
      ? [sql`${`$.${key}`}, CAST(${JSON.stringify(extraState[key])} AS JSON)`]
      : [];
  });
  return changes.length
    ? { extraState: sql`JSON_SET(${battle.extraState}, ${sql.join(changes, sql`, `)})` }
    : {};
};

/** Build the `logBattleLengths` insert for `finishBattle`, updating duplicate keys. */
export const insertLogBattleLengthsForFinishBattle = (
  client: Pick<DrizzleClient, "insert">,
  newBattle: {
    battleType: BattleType;
    round: number;
  },
  user: { level: number },
  other: { level: number },
) =>
  client
    .insert(logBattleLengths)
    .values({
      battleType: newBattle.battleType,
      winnerLevel: user?.level ?? 0,
      loserLevel: other?.level ?? 0,
      rounds: newBattle.round,
      count: 1,
    })
    .onDuplicateKeyUpdate({
      set: { count: sql`${logBattleLengths.count} + 1` },
    });

/** Build the `mpvpBattleUser` deletion for `finishBattle`, using predicates on `clanBattleId`, `id`, `battleId`. */
export const deleteMpvpBattleUserForFinishBattle = (
  client: Pick<DrizzleClient, "delete" | "select">,
  newBattle: { id: string },
) =>
  client
    .delete(mpvpBattleUser)
    .where(
      inArray(
        mpvpBattleUser.clanBattleId,
        client
          .select({ id: mpvpBattleQueue.id })
          .from(mpvpBattleQueue)
          .where(eq(mpvpBattleQueue.battleId, newBattle.id)),
      ),
    );

/** Build the `userData` update for `finishBattle`, using predicates on `userId` and `battleId`. */
export const updateUserDataForFinishBattle = (
  client: Pick<DrizzleClient, "update" | "execute">,
  combatEnergyRecoverySql: (
    snapshot?: CompleteBattle,
    userId?: string,
    reward?: number,
    settledAt?: Date,
  ) => SQL<unknown>,
  newBattle: import("@/libs/combat/types").CompleteBattle,
  teammate: {
    userId: string;
    curHealth: number;
    curStamina: number;
    curChakra: number;
    allyVillage: false | true;
    sector: number;
    villageId: null | string;
  },
  sendToHospital: false | true,
  jutsuXp?: { experience: number; groups: Map<number, string[]> },
) => {
  const values = {
    bracketImmunityLiftedUntil: resumeBracketImmunitySql(),
    bracketImmunityPausedAt: null,
    battleId: null,
    updatedAt: nextSnapshotSql(userData.updatedAt),
    curEnergy: combatEnergyRecoverySql(newBattle, teammate.userId),
    // Only Energy recovers in combat; reset the shared clock for other pools.
    regenAt: sql`NOW(3)`,
    curHealth: teammate.curHealth,
    curStamina: teammate.curStamina,
    curChakra: teammate.curChakra,
    stealthActive: false,
    stealthActivatedAt: null,
    stealthCooldownAt: sql`NOW() + INTERVAL ${STEALTH_POST_COMBAT_COOLDOWN_SECONDS} SECOND`,
    ...(sendToHospital
      ? hospitalPlacement(newBattle, teammate)
      : { status: leaveCombatStatus(newBattle.battleType) }),
  };
  const guard = and(
    eq(userData.userId, teammate.userId),
    eq(userData.battleId, newBattle.id),
  );
  if (!jutsuXp || jutsuXp.experience <= 0 || jutsuXp.groups.size === 0)
    return client.update(userData).set(values).where(guard);

  const groups = [...jutsuXp.groups];
  const eligible = or(
    ...groups.map(([cap, ids]) =>
      and(inArray(userJutsu.jutsuId, ids), lt(userJutsu.level, cap)),
    ),
  );
  const xpToLevel = sql`CASE ${sql.join(
    groups.map(
      ([cap, ids]) =>
        sql`WHEN ${inArray(userJutsu.jutsuId, ids)} THEN ${jutsuXpToLevelSql(cap)}`,
    ),
    sql` `,
  )} END`;
  const fields = Object.entries(values).filter(([, value]) => value !== undefined);
  const releaseValues = fields.map(([key, value]) => {
    const column = userData[key as keyof typeof values];
    return sql`${is(value, SQL) ? value : sql.param(value, column)} AS ${sql.identifier(key)}`;
  });
  const assignments = fields.map(
    ([key]) =>
      sql`${userData[key as keyof typeof values]} = released.${sql.identifier(key)}`,
  );
  // Materialize the complete release and XP rowset before updating either table. A
  // separate single-row release snapshot can stop the joined XP scan after one award.
  // Lock current rows and keep the battle guard inside the snapshot so recovery clocks,
  // XP thresholds and eligibility cannot change as the multi-table update runs.
  return client.execute(sql`
    UPDATE ${userData}
    INNER JOIN (
      SELECT ${userData.userId} AS userId, ${sql.join(releaseValues, sql`, `)},
             ${userJutsu.id} AS jutsuRowId, ${userJutsu.experience} AS experience,
             ${userJutsu.level} AS level, ${xpToLevel} AS xpToLevel
      FROM ${userData}
      LEFT JOIN ${userJutsu} ON ${userJutsu.userId} = ${userData.userId} AND ${eligible}
      WHERE ${guard}
      LIMIT 18446744073709551615 FOR UPDATE
    ) AS released ON ${userData.userId} = released.userId
    LEFT JOIN ${userJutsu} ON ${userJutsu.id} = released.jutsuRowId
    SET ${sql.join(assignments, sql`, `)},
        ${userJutsu.experience} = IF(released.experience + ${jutsuXp.experience} >= released.xpToLevel, 0, released.experience + ${jutsuXp.experience}),
        ${userJutsu.level} = released.level + (released.experience + ${jutsuXp.experience} >= released.xpToLevel)
  `);
};

/** Build the `mpvpBattleQueue` deletion for `finishBattle`, using predicates on `battleId`. */
export const deleteMpvpBattleQueueForFinishBattle = (
  client: Pick<DrizzleClient, "delete">,
  newBattle: { id: string },
) => client.delete(mpvpBattleQueue).where(eq(mpvpBattleQueue.battleId, newBattle.id));

/** Build the `dataBattleAction` insert for `saveUsage`, updating duplicate keys. */
export const insertDataBattleActionForSaveUsage = (
  client: Pick<DrizzleClient, "insert">,
  uniqueData: DataBattleAction[],
  periodStart = getBalancePeriodStart(),
) =>
  client
    .insert(dataBattleAction)
    // MySQL UNIQUE indexes treat NULL values as distinct. Normalize the
    // absent bloodline dimension so repeated AI/bloodline aggregates hit
    // the existing row and increment it atomically.
    .values(
      uniqueData.map((entry) => ({
        ...entry,
        periodStart,
        relatedBloodlineId: entry.relatedBloodlineId ?? "",
      })),
    )
    .onDuplicateKeyUpdate({
      set: {
        count: sql`${dataBattleAction.count} + 1`,
        updatedAt: new Date(),
      },
    });

/** Build the `mpvpBattleQueue` selection for `createAction`, using predicates on `battleId` and `battleType`. */
export const selectMpvpBattleQueueForCreateAction = (
  client: Pick<DrizzleClient, "select">,
  entry: BattleAction,
  newBattle: { id: string },
) =>
  client
    .select({
      id: sql<string>`${entry.id}`.as("id"),
      createdAt: sql<Date>`${entry.createdAt}`.as("createdAt"),
      updatedAt: sql<Date>`${entry.updatedAt}`.as("updatedAt"),
      battleId: sql<string>`${entry.battleId}`.as("battleId"),
      battleVersion: sql<number>`${entry.battleVersion}`.as("battleVersion"),
      battleRound: sql<number>`${entry.battleRound}`.as("battleRound"),
      actionId: sql<string>`${entry.actionId}`.as("actionId"),
      userId: sql<string>`${entry.userId}`.as("userId"),
      description: sql<string>`${entry.description}`.as("description"),
      appliedEffects: sql<
        ActionEffect[]
      >`CAST(${JSON.stringify(entry.appliedEffects)} AS JSON)`.as("appliedEffects"),
      replay: sql`CAST(${JSON.stringify(entry.replay)} AS JSON)`.as("replay"),
    })
    .from(mpvpBattleQueue)
    .where(
      and(
        eq(mpvpBattleQueue.battleId, newBattle.id),
        eq(mpvpBattleQueue.battleType, "CLAN_BATTLE"),
      ),
    )
    .$dynamic();

/** Build the `battleAction` insert from the supplied selections for `createAction`, updating duplicate keys. */
export const insertBattleActionForCreateAction = (
  client: Pick<DrizzleClient, "insert">,
  selections: ReturnType<typeof selectMpvpBattleQueueForCreateAction>[],
) =>
  client
    .insert(battleAction)
    .select(selections.reduce((combined, next) => combined.unionAll(next)))
    .onDuplicateKeyUpdate({ set: { id: sql`${battleAction.id}` } });

/** Build the `battleAction` insert for `createAction`, updating duplicate keys. */
export const insertBattleActionForCreateAction2 = (
  client: Pick<DrizzleClient, "insert">,
  actions: import("@/drizzle/schema").BattleAction[],
) =>
  client
    .insert(battleAction)
    .values(actions)
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Build the `kageDefendedChallenges` update for `completeKageDefense`, using predicates on `id`, `status`, `battleId`. */
export const updateKageDefendedChallengesForCompleteKageDefense = (
  client: Pick<DrizzleClient, "update">,
  won: false | true,
  curBattle: { round: number; id: string },
  match: { id: string },
) =>
  client
    .update(kageDefendedChallenges)
    .set({
      status: "COMPLETED",
      didWin: won ? 1 : 0,
      rounds: curBattle.round,
      resolvedAt: new Date(),
      outcome: won ? "Challenger won the title fight" : "Kage defended the title",
    })
    .where(
      and(
        eq(kageDefendedChallenges.id, match.id),
        eq(kageDefendedChallenges.status, "BATTLE"),
        eq(kageDefendedChallenges.battleId, curBattle.id),
      ),
    );

/**
 * Move the defeated tenure and remove the challenger's Elder office atomically.
 * Drizzle's MySQL update builder cannot update both joined tables in one statement.
 */
export const updateVillageForUpdateKage = (
  client: Pick<DrizzleClient, "execute">,
  challenger: { userId: string; villageId: string },
  match: { kageId: string; tenure: string },
) =>
  client.execute(sql`
  UPDATE ${village}
  INNER JOIN ${userData} ON ${userData.userId} = ${challenger.userId}
  SET ${village.kageId} = ${challenger.userId},
      ${village.leaderUpdatedAt} = ${new Date()},
      ${village.kageSchedule} = NULL,
      ${userData.isElder} = false
  WHERE ${village.id} = ${challenger.villageId}
    AND ${village.kageId} = ${match.kageId}
    AND ${village.leaderUpdatedAt} = ${new Date(match.tenure)}
    AND ${userData.villageId} = ${challenger.villageId}
`);

/** Build the `userItemImbuement` deletion for `updateKage`, using predicates on `userItemId`. */
export const deleteUserItemImbuementForUpdateKage = (
  client: Pick<DrizzleClient, "delete">,
  deleteItems: string[],
) =>
  client
    .delete(userItemImbuement)
    .where(inArray(userItemImbuement.userItemId, deleteItems));

/** Build the `userItem` update for `updateKage`, setting `quantity`, using predicates on `id` and `quantity`. */
export const updateUserItemForUpdateKage = (
  client: Pick<DrizzleClient, "update">,
  ui: { quantity: number; id: string },
) =>
  client
    .update(userItem)
    .set({ quantity: ui.quantity })
    .where(and(eq(userItem.id, ui.id), gt(userItem.quantity, 0)));

/** A challenge can finish after the World War trigger locks the village.
 * Claim both leadership roles together and recheck the freeze at write time. */
export const claimClanChallengeLeadership = (
  client: Pick<DrizzleClient, "execute">,
  user: { userId: string; clanId: string; villageId: string | null },
  leaderId: string,
) =>
  client.execute(sql`
  UPDATE ${village}
  STRAIGHT_JOIN ${clan} ON ${clan.villageId} = ${village.id}
  LEFT JOIN ${war} ON ${activeWorldWarWhere()}
  SET ${clan.leaderId} = ${user.userId},
      ${clan.coLeader1} = NULLIF(${clan.coLeader1}, ${user.userId}),
      ${clan.coLeader2} = NULLIF(${clan.coLeader2}, ${user.userId}),
      ${clan.coLeader3} = NULLIF(${clan.coLeader3}, ${user.userId}),
      ${village.kageId} = IF(${village.type} IN ('HIDEOUT', 'STRONGHOLD'), ${user.userId}, ${village.kageId})
  WHERE ${village.id} = ${user.villageId ?? VILLAGE_SYNDICATE_ID}
    AND ${clan.id} = ${user.clanId} AND ${clan.leaderId} = ${leaderId}
    AND (${war.id} IS NULL OR (${village.type} = 'VILLAGE' AND ${village.id} <> ${VILLAGE_SYNDICATE_ID} AND ${clan.hasHideout} = FALSE))
`);

/** Build the `warKill` insert for `updateWars`. */
export const insertWarKillForUpdateWars = (
  client: Pick<DrizzleClient, "insert">,
  w: { id: string },
  user: { userId: string; villageId: null | string; sector: number },
  warResult: { target: { userId: string; villageId: null | string } },
  logShrineHpChange: number,
  result: { warHealthChange: number },
) =>
  client.insert(warKill).values({
    id: nanoid(),
    warId: w.id,
    killerId: user.userId,
    victimId: warResult.target.userId,
    killerVillageId: user.villageId || "unknown",
    victimVillageId: warResult.target.villageId || "unknown",
    sector: user.sector,
    shrineHpChange: logShrineHpChange,
    townhallHpChange: result.warHealthChange,
    killedAt: new Date(),
  });

/** Build the `war` update for `updateWars`, setting `defenderShrineHp`, using predicates on `id` and `endedAt`. */
export const updateWarForUpdateWars = (
  client: Pick<DrizzleClient, "update">,
  result: { shrineChangeHp: number },
  w: { id: string },
) =>
  client
    .update(war)
    .set({
      defenderShrineHp: sql`GREATEST(LEAST(defenderShrineHp + ${result.shrineChangeHp}, defenderShrineMaxHp), 0)`,
    })
    .where(and(eq(war.id, w.id), isNull(war.endedAt), warRaidCombatGuard()));

/** Build the `war` update for `updateWars`, setting one side's war health, using predicates on `id` and `endedAt`. */
export const updateWarHealthForUpdateWars = (
  client: Pick<DrizzleClient, "update">,
  columns: {
    warHealth: "attackerWarHealth" | "defenderWarHealth";
    warHealthMax: "attackerWarHealthMax" | "defenderWarHealthMax";
  },
  result: { warHealthChange: number },
  w: { id: string },
) =>
  client
    .update(war)
    .set({
      [columns.warHealth]: sql`GREATEST(LEAST(${war[columns.warHealth]} + ${result.warHealthChange}, ${war[columns.warHealthMax]}), 0)`,
    })
    .where(and(eq(war.id, w.id), isNull(war.endedAt), warRaidCombatGuard()));

/** Build the `quest` update for `updateWars`, using predicates on `id`. */
export const updateQuestForUpdateWars = (
  client: Pick<DrizzleClient, "update">,
  m: {
    raidEndsAt: Date;
    raidCaptureDeadline: Date;
    raidBossCurrentHealth: number;
    raidId: string;
  },
) =>
  client
    .update(quest)
    .set({
      raidEndsAt: m.raidEndsAt,
      raidCaptureDeadline: m.raidCaptureDeadline,
      raidGracePeriodEnd: null,
      raidBossCurrentHealth: m.raidBossCurrentHealth,
    })
    .where(eq(quest.id, m.raidId));

/** Build the `war` update for `recoverWarShrine`, setting `` and ``, using the configured predicates. */
export const updateWarForRecoverWarShrine = (
  client: Pick<DrizzleClient, "update">,
  columns: {
    hp: "attackerShrineHp" | "defenderShrineHp";
    status: "attackerShrineStatus" | "defenderShrineStatus";
  },
  recoveredHp: SQL<unknown>,
  activeWar: undefined | SQL<unknown>,
  status:
    | typeof import("@/drizzle/schema").war["attackerShrineStatus"]
    | typeof import("@/drizzle/schema").war["defenderShrineStatus"],
  hp:
    | typeof import("@/drizzle/schema").war["attackerShrineHp"]
    | typeof import("@/drizzle/schema").war["defenderShrineHp"],
  change: number,
  maxHp:
    | typeof import("@/drizzle/schema").war["attackerShrineMaxHp"]
    | typeof import("@/drizzle/schema").war["defenderShrineMaxHp"],
) =>
  client
    .update(war)
    .set({ [columns.hp]: recoveredHp, [columns.status]: "ACTIVE" })
    .where(
      and(
        activeWar,
        eq(status, "CAPTURED"),
        sql`${hp} + ${change} > ${maxHp} * ${WAR_RECAPTURE_THRESHOLD}`,
      ),
    );

/** Build the `war` update for `recoverWarShrine`, setting ``, using the configured predicates. */
export const updateWarForRecoverWarShrine2 = (
  client: Pick<DrizzleClient, "update">,
  columns: {
    warHealth: "attackerWarHealth" | "defenderWarHealth";
    warHealthMax: "attackerWarHealthMax" | "defenderWarHealthMax";
  },
  activeWar: undefined | SQL<unknown>,
) =>
  client
    .update(war)
    .set({
      [columns.warHealth]: sql`LEAST(${war[columns.warHealth]} + ${WAR_SHRINE_RECAPTURE_WARHEALTH_HEAL}, ${war[columns.warHealthMax]})`,
    })
    .where(activeWar);

/** Build the `war` update for `recoverWarShrine`, setting ``, using the configured predicates. */
export const updateWarForRecoverWarShrine3 = (
  client: Pick<DrizzleClient, "update">,
  columns: { hp: "attackerShrineHp" | "defenderShrineHp" },
  recoveredHp: SQL<unknown>,
  activeWar: undefined | SQL<unknown>,
) =>
  client
    .update(war)
    .set({ [columns.hp]: recoveredHp })
    .where(activeWar);

/**
 * Build the `tournamentMatch` update for `updateTournament`, setting `state` and
 * `winnerId`, using predicates on `id`, `battleId`, `state`.
 */
export const updateTournamentMatchForUpdateTournament = (
  client: Pick<DrizzleClient, "update">,
  result: { outcome: "Draw" | "Won" | "Lost" | "Fled"; didWin: number },
  user: { userId: string },
  target: { userId: string },
  curBattle: { extraState: { tournamentGameId: string }; id: string },
) =>
  client
    .update(tournamentMatch)
    .set({
      state: "PLAYED",
      winnerId:
        result.outcome === "Draw" ? null : result.didWin ? user.userId : target.userId,
    })
    .where(
      and(
        eq(tournamentMatch.id, curBattle.extraState.tournamentGameId),
        eq(tournamentMatch.battleId, curBattle.id),
        eq(tournamentMatch.state, "WAITING"),
      ),
    );

/** Build the `tournamentMatch` update for `updateTournament`, setting `winnerId`, using predicates on `battleId`. */
export const updateTournamentMatchForUpdateTournament2 = (
  client: Pick<DrizzleClient, "update">,
  result: { didWin: number },
  user: { userId: string },
  target: { userId: string },
  curBattle: { id: string },
) =>
  client
    .update(tournamentMatch)
    .set({ winnerId: result.didWin ? user.userId : target.userId })
    .where(eq(tournamentMatch.battleId, curBattle.id));

/** Build the `anbuSquad` update for `updateVillageAnbuClan`, setting `pvpActivity`, using predicates on `id`. */
export const updateAnbuSquadForUpdateVillageAnbuClan = (
  client: Pick<DrizzleClient, "update">,
  user: { anbuId: string },
) =>
  client
    .update(anbuSquad)
    .set({ pvpActivity: sql`${anbuSquad.pvpActivity} + 1` })
    .where(eq(anbuSquad.id, user.anbuId));

/** Build the `clan` update for `updateVillageAnbuClan`, using predicates on `id`. */
export const updateClanForUpdateVillageAnbuClan = (
  client: Pick<DrizzleClient, "update">,
  result: { clanPoints: number },
  user: { clanId: string },
) =>
  client
    .update(clan)
    .set({
      pvpActivity: sql`${clan.pvpActivity} + 1`,
      points: sql`${clan.points} + ${result.clanPoints}`,
      activityPoints: sql`${clan.activityPoints} + ${result.clanPoints}`,
    })
    .where(eq(clan.id, user.clanId));

/** Build the `raidParticipation` insert for `updateRaidProgress`. */
export const insertRaidParticipationForUpdateRaidProgress = (
  client: Pick<DrizzleClient, "insert">,
  raidQuestId: string,
  userId: string,
  userDamage: number,
) =>
  client.insert(raidParticipation).values({
    id: nanoid(),
    questId: raidQuestId,
    userId: userId,
    damageDealt: userDamage,
    battleCount: 1,
    rewardsClaimed: [],
  });

/** Build the `raidParticipation` update for `updateRaidProgress`, using predicates on `questId`, `userId`, `battleCount`. */
export const updateRaidParticipationForUpdateRaidProgress = (
  client: Pick<DrizzleClient, "update">,
  userDamage: number,
  raidQuestId: string,
  userId: string,
  startBattleCount: number,
) =>
  client
    .update(raidParticipation)
    .set({
      damageDealt: sql`${raidParticipation.damageDealt} + ${userDamage}`,
      battleCount: sql`${raidParticipation.battleCount} + 1`,
      updatedAt: sql`NOW()`,
    })
    .where(
      and(
        eq(raidParticipation.questId, raidQuestId),
        eq(raidParticipation.userId, userId),
        eq(raidParticipation.battleCount, startBattleCount),
      ),
    );

/**
 * Build the `quest` update for `updateRaidProgress`, setting `raidBossCurrentHealth`,
 * using predicates on `id` and `questType`.
 */
export const updateQuestForUpdateRaidProgress = (
  client: Pick<DrizzleClient, "update">,
  userDamage: number,
  raidQuestId: string,
) =>
  client
    .update(quest)
    .set({
      raidBossCurrentHealth: sql`GREATEST(0, ${quest.raidBossCurrentHealth} - ${userDamage})`,
    })
    .where(and(eq(quest.id, raidQuestId), eq(quest.questType, "raid")));

/**
 * Build the `quest` lookup for `updateRaidProgress`, selecting only
 * `raidBossCurrentHealth` and `name`, using predicates on `id`.
 */
export const findQuestForUpdateRaidProgress = (
  client: Pick<DrizzleClient, "query">,
  raidQuestId: string,
) =>
  client.query.quest.findFirst({
    where: eq(quest.id, raidQuestId),
    columns: { raidBossCurrentHealth: true, name: true },
  });

/** Build the `notification` insert for `updateRaidProgress`. */
export const insertNotificationForUpdateRaidProgress = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  raidName: string,
) =>
  client.insert(notification).values([
    {
      userId,
      content: `The boss in ${raidName} has been defeated! Check if you've earned any rewards.`,
    },
  ]);

/** Build the `userData` update for `updateUser`, using predicates on `userId` and `battleId`. */
export const updateUserDataForUpdateUser = (
  client: Pick<DrizzleClient, "update">,
  settledAt: Date,
  combatEnergyRecoverySql: (
    snapshot?: CompleteBattle,
    userId?: string,
    reward?: number,
    settledAt?: Date,
  ) => SQL<unknown>,
  curBattle: import("@/libs/combat/types").CompleteBattle,
  userId: string,
  lessonTrackers?: QuestTrackerType[],
) =>
  client
    .update(userData)
    .set({
      questData: lessonTrackers,
      status: "AWAKE",
      bracketImmunityLiftedUntil: resumeBracketImmunitySql(),
      bracketImmunityPausedAt: null,
      battleId: null,
      regenAt: settledAt,
      curEnergy: combatEnergyRecoverySql(curBattle, userId, 0, settledAt),
      updatedAt: nextSnapshotSql(userData.updatedAt),
    })
    .where(and(eq(userData.userId, userId), eq(userData.battleId, curBattle.id)));

/** Build the `bounty` update for `updateUser`, using predicates on `id` and `status`. */
export const updateBountyForUpdateUser = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  result: {
    bountiesClaimed: { bountyId: string; hunterId: string; amountRyo: number }[];
  },
) =>
  client
    .update(bounty)
    .set({
      status: "CLAIMED",
      claimedAt: new Date(),
      claimedByUserId: userId,
    })
    .where(
      and(
        inArray(
          bounty.id,
          result.bountiesClaimed.map((b) => b.bountyId),
        ),
        eq(bounty.status, "OPEN"),
      ),
    );

/**
 * Build the `userItem` update for `updateUser`, setting `quantity` and `durability`,
 * using predicates on `userId`, `id`, `quantity`.
 */
export const updateUserItemForUpdateUser = (
  client: Pick<DrizzleClient, "update">,
  updateItems: import("@/libs/combat/types").BattleUserItem[],
  settlingHunt: false | true,
  userId: string,
) =>
  client
    .update(userItem)
    .set({
      quantity: sql`CASE ${userItem.id} ${sql.join(
        updateItems.map((ui) => sql`WHEN ${ui.id} THEN ${ui.quantity}`),
        sql` `,
      )} ELSE ${userItem.quantity} END`,
      durability: sql`CASE ${userItem.id} ${sql.join(
        updateItems.map((ui) => sql`WHEN ${ui.id} THEN ${ui.durability}`),
        sql` `,
      )} ELSE ${userItem.durability} END`,
      // Hunting requires a changed-row acknowledgement even for unchanged carried items.
      ...(settlingHunt
        ? {
            updatedAt: nextSnapshotSql(userItem.updatedAt),
          }
        : {}),
    })
    .where(
      and(
        eq(userItem.userId, userId),
        inArray(
          userItem.id,
          updateItems.map((ui) => ui.id),
        ),
        gt(userItem.quantity, 0),
      ),
    );

/** Jutsu rank selects its ownership XP threshold at the persisted level. */
export const jutsuXpToLevelSql = (cap: number) =>
  cap === ELITE_JONIN_JUTSU_LEVEL_CAP
    ? sql`IF(${userJutsu.level} < ${JUTSU_TRAIN_LEVEL_CAP}, ${ELITE_JONIN_JUTSU_XP_TO_LEVEL}, ${ELITE_JONIN_JUTSU_ADVANCED_XP_TO_LEVEL})`
    : sql`${JUTSU_XP_TO_LEVEL}`;

/** Execute the database statement for `updateUser`. */
export const executeRowsForUpdateUser = (
  client: Pick<DrizzleClient, "execute">,
  jExp: number,
  xpToLevel: SQL<unknown>,
  user: { userId: string },
  cap: number,
  ids: string[],
  battleId?: string,
) =>
  client.execute(sql`
              UPDATE ${userJutsu}
              SET ${userJutsu.experience} = IF(${userJutsu.experience} + ${jExp} >= ${xpToLevel}, 0, ${userJutsu.experience} + ${jExp}),
                  ${userJutsu.level} = ${userJutsu.level} + (${userJutsu.experience} = 0)
              WHERE ${userJutsu.userId} = ${user.userId}
                AND ${userJutsu.level} < ${cap}
                AND ${inArray(userJutsu.jutsuId, ids)}
                ${battleId ? sql`AND EXISTS (SELECT 1 FROM ${userData} WHERE ${eq(userData.userId, user.userId)} AND ${eq(userData.battleId, battleId)})` : sql``}
            `);

/** Build the `userItem` update for `updateUser`, using predicates on `userId`, `level`, `id`. */
export const updateUserItemForUpdateUser2 = (
  client: Pick<DrizzleClient, "update">,

  xpToLevel: number,
  iExp: number,
  user: { userId: string },
  ids: Set<string>,
) =>
  client
    .update(userItem)
    .set(xpGainOrLevelUpSet(userItem, xpToLevel, iExp))
    .where(
      and(
        eq(userItem.userId, user.userId),
        lt(userItem.level, ITEM_LEVEL_CAP),
        inArray(userItem.id, [...ids]),
      ),
    );

/** Reuse the expired immunity deadline as a cooldown without shortening any existing protection. */
const arenaRecoveryImmunitySql = (
  client: Pick<DrizzleClient, "select">,
  settledAt: Date,
) => {
  const eligible = and(
    lte(
      userData.immunityUntil,
      secondsFromDate(-ARENA_RECOVERY_COOLDOWN_SECONDS, settledAt),
    ),
    lte(userData.warParticipantUntil, settledAt),
    sql`${resumeBracketImmunitySql()} <= ${settledAt}`,
    isNull(userData.warMission),
    ne(userData.sector, MAP_WAR_TORN_BATTLEGROUND_SECTOR),
    notExists(
      client
        .select({ id: warCamp.id })
        .from(warCamp)
        .where(
          and(
            eq(warCamp.sector, userData.sector),
            isNull(warCamp.resolvedAt),
            lte(warCamp.startsAt, settledAt),
            gt(warCamp.endsAt, settledAt),
          ),
        ),
    ),
    notExists(
      client
        .select({ id: territoryWar.id })
        .from(territoryWar)
        .where(
          and(
            // The scheduler opens one event at a time, so only its latest window can be active.
            eq(territoryWar.id, latestTerritoryWarId(client)),
            eq(territoryWar.sector, userData.sector),
            isNull(territoryWar.resolvedAt),
            lte(territoryWar.startsAt, settledAt),
            gt(territoryWar.endsAt, settledAt),
          ),
        ),
    ),
  );
  return sql`CASE WHEN ${eligible} THEN ${secondsFromDate(ARENA_RECOVERY_IMMUNITY_SECONDS, settledAt)} ELSE ${userData.immunityUntil} END`;
};

/** Build the `userData` update for `updateUser`, using predicates on `userId` and `battleId`. */
export const updateUserDataForUpdateUser2 = (
  client: Pick<DrizzleClient, "update" | "select">,
  combatEnergyRecoverySql: (
    snapshot?: CompleteBattle,
    userId?: string,
    reward?: number,
    settledAt?: Date,
  ) => SQL<unknown>,
  curBattle: import("@/libs/combat/types").CompleteBattle,
  userId: string,
  result: CombatResult,
  settledAt: Date,
  hasPvpRewardOpponent: boolean,
  user: {
    pvpSilverDay: string | null;
    sageModeUsedThisBattle?: undefined | false | true;
    allyVillage: false | true;
    sector: number;
    villageId: null | string;
  },
  updatedQuestData: import("@/validators/objectives").QuestTrackerType[],
  isIsolated: boolean,
  confirmPetReward = false,
) =>
  client
    .update(userData)
    .set({
      ...resourceSiloProgressUpdate(curBattle, userId, result, settledAt),
      // Settlement invalidates delayed passive-regeneration snapshots.
      updatedAt: nextSnapshotSql(userData.updatedAt),
      curEnergy: combatEnergyRecoverySql(
        curBattle,
        userId,
        result.energyReward,
        settledAt,
      ),
      experience: sql`experience + ${result.experience}`,
      earnedExperience: sql`earnedExperience + ${result.earnedExperience}`,
      petExperience: petExperienceGainSql(
        Math.round(result.experience) + Math.round(result.earnedExperience),
        curBattle.extraState.petIdsByOwner?.[userId] ?? null,
      ),
      ...(curBattle.extraState.hunting && result.outcome === "Won"
        ? {
            huntingExperience: sql`${userData.huntingExperience} + ${curBattle.extraState.hunting.contract.experience}`,
          }
        : {}),
      pvpStreak: result.pvpStreak,
      ...((["COMBAT", "QUICK_PVP"].includes(curBattle.battleType) ||
        curBattle.extraState.villageDuty) &&
      hasPvpRewardOpponent
        ? {
            pvpWins: sql`${userData.pvpWins} + ${result.outcome === "Won" ? 1 : 0}`,
            pvpLosses: sql`${userData.pvpLosses} + ${result.outcome === "Lost" || result.outcome === "Fled" ? 1 : 0}`,
          }
        : {}),
      pvpExperience: sql`${userData.pvpExperience} + ${result.pvpExperience ?? 0}`,
      ...((result.weeklyPvpKills ?? 0) > 0
        ? {
            weeklyPvpKills: sql`CASE WHEN ${userData.weeklyPvpKillsAt} >= ${periodStart("weekly", settledAt)} THEN ${userData.weeklyPvpKills} ELSE 0 END + ${result.weeklyPvpKills ?? 0}`,
            weeklyPvpKillsAt: settledAt,
          }
        : {}),
      ...(persistsCombatPools(curBattle)
        ? {
            curHealth: result.curHealth,
            curStamina: result.curStamina,
            curChakra: result.curChakra,
          }
        : {}),
      strength: sql`strength + ${result.strength}`,
      intelligence: sql`intelligence + ${result.intelligence}`,
      willpower: sql`willpower + ${result.willpower}`,
      speed: sql`speed + ${result.speed}`,
      ...(result.money ? { money: sql`money + ${result.money}` } : {}),
      ...(result.seichiSilver
        ? {
            seichiSilver: sql`seichiSilver + ${result.seichiSilver}`,
            dailyPvpSilver:
              user.pvpSilverDay === getUtcDayKey(settledAt)
                ? sql`dailyPvpSilver + ${result.seichiSilver}`
                : result.seichiSilver,
            pvpSilverDay: getUtcDayKey(settledAt),
          }
        : {}),
      // Preserve stored over-cap entitlement; concurrent gains cannot exceed the cap.
      ...masteryGainUpdates(result.masteryGains ?? {}),
      offence: sql`offence + ${result.offence}`,
      defence: sql`defence + ${result.defence}`,
      villagePrestige: sql`villagePrestige + ${result.villagePrestige}`,
      ...(canReceiveArenaRecovery(curBattle, result, isIsolated)
        ? { immunityUntil: arenaRecoveryImmunitySql(client, settledAt) }
        : {}),
      dailyArenaFights: sql`dailyArenaFights + ${curBattle.battleType === "ARENA" ? 1 : 0}`,
      dailySageActivations: sql`dailySageActivations + ${user.sageModeUsedThisBattle ? 1 : 0}`,
      questData: updatedQuestData,
      bracketImmunityLiftedUntil: resumeBracketImmunitySql(),
      bracketImmunityPausedAt: null,
      battleId: null,
      // Only Energy recovers in combat; reset the shared clock for other pools.
      regenAt: settledAt,
      // War participation is stamped when starting a war action; winning an unrelated
      // battle or defending against an attack must not start or extend that window.
      ...(curBattle.battleType === "RANKED_PVP"
        ? {
            rankedLp: sql`GREATEST(rankedLp + ${result.lpDiff}, 0)`,
            rankedStreak: result.didWin ? sql`${userData.rankedStreak} + 1` : 0,
            rankedWins: sql`rankedWins + ${result.didWin ? 1 : 0}`,
            rankedBattles: sql`rankedBattles + 1`,
          }
        : {}),
      ...(!isIsolated && sendsToHospital(curBattle, result.curHealth)
        ? {
            ...hospitalPlacement(curBattle, user),
            ...(["COMBAT", "QUICK_PVP"].includes(curBattle.battleType)
              ? { immunityUntil: sql`NOW() + INTERVAL 1 MINUTE` }
              : {}),
          }
        : { status: isIsolated ? "BATTLE" : leaveCombatStatus(curBattle.battleType) }),
      // Deactivate stealth and set cooldown after leaving combat (20 seconds)
      stealthActive: false,
      stealthActivatedAt: null,
      stealthCooldownAt: postCombatStealthCooldownAt(settledAt),
    })
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.battleId, curBattle.id),
        // Clearing battleId consumes this user's receipt. Only this guarded write can
        // change the PvP counter while the player is in battle.
        result.seichiSilver
          ? sql`IF(pvpSilverDay = ${getUtcDayKey(settledAt)}, dailyPvpSilver, 0) + ${result.seichiSilver} <= ${DAILY_PVP_SILVER_CAP}`
          : undefined,
        // Reuse the exact payout expression: this match proves the live companion
        // receives its positive XP grant in the same atomic account update.
        confirmPetReward
          ? gt(
              petExperienceGainSql(
                Math.round(result.experience) + Math.round(result.earnedExperience),
                curBattle.extraState.petIdsByOwner?.[userId] ?? null,
              ),
              userData.petExperience,
            )
          : undefined,
      ),
    );

/** Build the `conversation` insert for `joinCoopChat`, updating duplicate keys. */
export const insertConversationForJoinCoopChat = (
  client: Pick<DrizzleClient, "insert">,
  partyId: string,
  title: string,
  userId: string,
) =>
  client
    .insert(conversation)
    .values({
      id: partyId,
      title,
      createdById: userId,
      isPublic: false,
      isEnabled: true,
    })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Build the `userData` update for `cleanupCoopBattleStart`, using predicates on `userId` and `battleId`. */
export const updateUserDataForCleanupCoopBattleStart = (
  client: Pick<DrizzleClient, "update">,
  memberIds: string[],
  battleId: string,
) =>
  client
    .update(userData)
    .set({
      status: "AWAKE",
      battleId: null,
      bracketImmunityLiftedUntil: resumeBracketImmunitySql(),
      bracketImmunityPausedAt: null,
      updatedAt: new Date(),
    })
    .where(and(inArray(userData.userId, memberIds), eq(userData.battleId, battleId)));

/**
 * Single-statement battle XP grant for item ownership leveling:
 * rows at/over the level-up threshold gain a level and reset XP to 0, all other
 * rows gain `gain` XP. One atomic UPDATE keeps level and XP writes together.
 * The threshold must be independent of level. MySQL applies SET assignments
 * left to right, so `level` must be assigned
 * before `experience` to read the pre-update XP value.
 */
const xpGainOrLevelUpSet = (
  table: { level: AnyMySqlColumn; experience: AnyMySqlColumn },
  xpToLevel: number,
  gain: number,
) => {
  const threshold = xpToLevel - gain;
  return {
    level: sql`${table.level} + (${table.experience} >= ${threshold})`,
    experience: sql`IF(${table.experience} >= ${threshold}, 0, ${table.experience} + ${gain})`,
  };
};

/** Preserve ordinary hospital placement while offering defeated War-Torn fighters a separate revival. */
const hospitalPlacement = (
  battle: CompleteBattle,
  fighter: { allyVillage: boolean; sector: number; villageId: null | string },
) => ({
  status: "HOSPITALIZED" as const,
  warTornRespawn: fighter.sector === MAP_WAR_TORN_BATTLEGROUND_SECTOR,
  longitude: HOSPITAL_LONG,
  latitude: HOSPITAL_LAT,
  sector:
    fighter.allyVillage && fighter.sector !== MAP_WAR_TORN_BATTLEGROUND_SECTOR
      ? fighter.sector
      : getVillage(battle, fighter.villageId)?.sector,
});

/** Preload the player's loadout AI rules so a lobby selection can use its confirmed saved choice. */
export const fetchAiProfilesForUpdateCombatLoadout = (
  client: DrizzleClient,
  userId: string,
) =>
  client.query.aiProfile.findMany({
    where: eq(aiProfile.userId, userId),
  });

/**
 * Read a bounded recording and resolve public artwork for actions without saved images.
 * The forced unique key already orders rows by version and round, so MySQL never filesorts
 * them: one step's replay can exceed the sort buffer and fail the read with "Out of sort memory".
 */
export const listBattleReplay = (
  client: Pick<DrizzleClient, "select">,
  battleId: string,
  afterVersion: number,
) =>
  client
    .select({
      ...getTableColumns(battleAction),
      actionImage: sql<string | null>`coalesce(${jutsu.image}, ${item.image})`,
    })
    .from(battleAction, { forceIndex: "BattleAction_round_key" })
    .leftJoin(jutsu, and(eq(jutsu.id, battleAction.actionId), eq(jutsu.hidden, false)))
    .leftJoin(item, and(eq(item.id, battleAction.actionId), eq(item.hidden, false)))
    .where(
      and(
        eq(battleAction.battleId, battleId),
        gt(battleAction.battleVersion, afterVersion),
      ),
    )
    .orderBy(asc(battleAction.battleVersion), asc(battleAction.battleRound))
    .limit(101);

/** Remove this battle's log and recording when admission is compensated. */
export const deleteBattleActionsByBattleId = (
  client: Pick<DrizzleClient, "delete">,
  battleId: string,
) => client.delete(battleAction).where(eq(battleAction.battleId, battleId));
