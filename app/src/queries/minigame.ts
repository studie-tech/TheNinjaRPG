/**
 * Statements and SQL fragments of the `MINIGAME` status: an open single-player minigame
 * page keeps its player protected from PvP while it reports in. Every fragment is NULL-safe:
 * a NULL `minigameSeenAt` never counts as live, never blocks PvP and never turns a
 * negation into NULL. Authorization and orchestration stay in callers.
 */
import { and, eq, getTableName, type SQL, sql } from "drizzle-orm";
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core";
import {
  MAP_WAKE_ISLAND_SECTOR,
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
  MINIGAME_LAPSE_MINUTES,
  MINIGAME_PVP_DELAY_SECONDS,
  RANKS_RESTRICTED_FROM_PVP,
} from "@/drizzle/constants";
import {
  chakraStormProgress,
  kessenMatch,
  questHistory,
  silentBladeProgress,
  userData,
  village,
  warCamp,
} from "@/drizzle/schema";
import { OUTLAW_SLEEP_VILLAGE_TYPES } from "@/libs/home";
import type { MinigameEligibility, MinigameGame } from "@/libs/minigame";
import { withoutActivityReservation } from "@/queries/activityReservation";
import { kessenMatchIsActive, playableKessenNpcMatch } from "@/queries/kessen";
import type { DrizzleClient } from "@/server/db";

/**
 * A column qualified with its table, also inside a select list, where Drizzle leaves columns
 * unqualified and a subquery would bind them to its own table.
 */
const q = (column: AnyMySqlColumn) =>
  sql`${sql.identifier(getTableName(column.table))}.${sql.identifier(column.name)}`;
const seenAt = q(userData.minigameSeenAt);
const LAPSE = sql.raw(`INTERVAL ${MINIGAME_LAPSE_MINUTES} MINUTE`);
const PVP_DELAY = sql.raw(`INTERVAL ${MINIGAME_PVP_DELAY_SECONDS} SECOND`);

/** The page reported in within the lapse time. */
export const minigameLive = () =>
  sql<boolean>`COALESCE(${seenAt} > NOW(3) - ${LAPSE}, FALSE)`;

/**
 * When protection ended, or ends at the latest while the row is still `MINIGAME`; NULL
 * when the player never held it.
 */
export const minigameProtectionEnd = () =>
  sql`CASE WHEN ${q(userData.status)} = 'MINIGAME' THEN ${seenAt} + ${LAPSE} ELSE ${seenAt} END`;

/**
 * The stored value of a leave: now for a live presence, the moment it lapsed for a lapsed
 * one. Either way it is when protection ended, and it reads no column a leave also sets, so
 * the SET order does not matter.
 */
export const minigameLeaveSeenAt = () => sql`LEAST(NOW(3), ${seenAt} + ${LAPSE})`;

/** Others may target this player: awake, or a `MINIGAME` presence that lapsed. */
export const minigameTargetAvailable = () =>
  sql<boolean>`(${q(userData.status)} = 'AWAKE' OR (${q(userData.status)} = 'MINIGAME' AND NOT ${minigameLive()}))`;

/**
 * This player may start PvP: they never held protection, or it ended at least the PvP delay
 * ago. It refuses while live (the end lies ahead) and right after a leave or a lapse.
 */
export const minigamePvpAllowed = () =>
  sql<boolean>`COALESCE(${seenAt} IS NULL OR ${minigameProtectionEnd()} <= NOW(3) - ${PVP_DELAY}, FALSE)`;

/**
 * The sleep-location rule of `sleepLocationError` (`libs/home.ts`): non-outlaws only in
 * their own village's sector, outlaws only where the sector's village (read as
 * `fetchSectorVillage` reads it) is an outlaw base or there is none, and never the
 * war-torn battleground.
 */
export const sleepLocationSql = () =>
  sql<boolean>`COALESCE(CASE WHEN ${q(userData.isOutlaw)} THEN COALESCE((SELECT ${q(village.type)} FROM ${village} WHERE ${q(village.sector)} = ${q(userData.sector)} ORDER BY ${sectorVillageOrder()} LIMIT 1) IN (${sql.join(
    OUTLAW_SLEEP_VILLAGE_TYPES.map((type) => sql`${type}`),
    sql`, `,
  )}), TRUE) ELSE EXISTS (SELECT 1 FROM ${village} WHERE ${q(village.id)} = ${q(userData.villageId)} AND ${q(village.sector)} = ${q(userData.sector)}) END AND ${q(userData.sector)} <> ${MAP_WAR_TORN_BATTLEGROUND_SECTOR}, FALSE)`;

/** `fetchSectorVillage`'s order of the villages in one sector. */
const sectorVillageOrder = () =>
  sql`FIELD(${q(village.type)}, 'SAFEZONE', 'HIDEOUT', 'STRONGHOLD', 'OUTLAW')`;

/** Each named eligibility condition of a minigame presence, as a NULL-safe boolean. */
export const minigameEligibility = (): Record<MinigameEligibility, SQL<boolean>> => ({
  notBanned: sql`COALESCE(${q(userData.isBanned)} = FALSE, FALSE)`,
  notInBattle: sql`(${q(userData.battleId)} IS NULL)`,
  notInIsolatedPyramid: sql`NOT EXISTS (SELECT 1 FROM ${questHistory} WHERE ${q(questHistory.userId)} = ${q(userData.userId)} AND ${q(questHistory.isolated)} = TRUE AND ${q(questHistory.endAt)} IS NULL AND ${q(questHistory.completed)} = 0)`,
  noActivityReservation: sql`${withoutActivityReservation()}`,
  sleepLocation: sql`(${sleepLocationSql()} OR ${q(userData.sector)} = ${MAP_WAKE_ISLAND_SECTOR})`,
  // Unresolved camps are found through `WarCamp_unresolved_idx`, then by sector.
  noWarCamp: sql`NOT EXISTS (SELECT 1 FROM ${warCamp} WHERE ${q(warCamp.resolvedAt)} IS NULL AND ${q(warCamp.sector)} = ${q(userData.sector)})`,
  noWarMission: sql`(${q(userData.warMission)} IS NULL)`,
  notAggressor: sql`((${q(userData.bracketImmunityLiftedUntil)} IS NULL OR ${q(userData.bracketImmunityLiftedUntil)} <= NOW(3)) AND (${q(userData.warParticipantUntil)} IS NULL OR ${q(userData.warParticipantUntil)} <= NOW(3)))`,
  attackableRank: sql`(${q(userData.rank)} NOT IN (${sql.join(
    RANKS_RESTRICTED_FROM_PVP.map((rank) => sql`${rank}`),
    sql`, `,
  )}))`,
});

/** Every eligibility condition holds. */
export const minigameEligible = () =>
  sql<boolean>`COALESCE(${sql.join(Object.values(minigameEligibility()), sql` AND `)}, FALSE)`;

/**
 * The caller's session is still active: the run games' active nonce equals the signed
 * token's, and a Kessen match is one of the caller's playable NPC matches.
 */
export const minigameSession = (game: MinigameGame, id: string): SQL<boolean> => {
  switch (game) {
    case "towerDefense":
      return sql`COALESCE(${q(userData.towerDefenseActiveRun)} = ${id}, FALSE)`;
    case "chakraStorm":
      return sql`EXISTS (SELECT 1 FROM ${chakraStormProgress} WHERE ${q(chakraStormProgress.userId)} = ${q(userData.userId)} AND ${q(chakraStormProgress.activeRun)} = ${id})`;
    case "silentBlade":
      return sql`EXISTS (SELECT 1 FROM ${silentBladeProgress} WHERE ${q(silentBladeProgress.userId)} = ${q(userData.userId)} AND ${q(silentBladeProgress.activeRun)} = ${id})`;
    case "kessen":
      return sql`EXISTS (SELECT 1 FROM ${kessenMatch} WHERE ${q(kessenMatch.id)} = ${id} AND ${playableKessenNpcMatch(q(userData.userId))})`;
  }
};

/** A session of one game: the run nonce, or the Kessen match id. */
export type MinigameSession = { game: MinigameGame; id: string };

/** Protect the caller for an active session in an eligible place. */
export const enterMinigame = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  session: MinigameSession,
) =>
  client
    .update(userData)
    .set({ status: "MINIGAME", minigameSeenAt: sql`NOW(3)` })
    .where(
      and(
        eq(userData.userId, userId),
        sql`${userData.status} IN ('AWAKE', 'MINIGAME')`,
        minigameSession(session.game, session.id),
        minigameEligible(),
      ),
    );

/** A stamp that confirms live, eligible protection for the session; never revives a lapse. */
export const stampMinigame = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  session: MinigameSession,
) =>
  client
    .update(userData)
    .set({ minigameSeenAt: sql`NOW(3)` })
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.status, "MINIGAME"),
        minigameSession(session.game, session.id),
        minigameLive(),
        minigameEligible(),
      ),
    );

/** A stamp that ends the session's protection because it lapsed or is no longer eligible. */
export const demoteMinigame = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  session: MinigameSession,
) =>
  client
    .update(userData)
    .set({ status: "AWAKE", minigameSeenAt: minigameLeaveSeenAt() })
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.status, "MINIGAME"),
        minigameSession(session.game, session.id),
        sql`NOT (${minigameLive()} AND ${minigameEligible()})`,
      ),
    );

/** The player's explicit leave, whatever session armed it. */
export const leaveMinigame = (client: Pick<DrizzleClient, "update">, userId: string) =>
  client
    .update(userData)
    .set({ status: "AWAKE", minigameSeenAt: minigameLeaveSeenAt() })
    .where(and(eq(userData.userId, userId), eq(userData.status, "MINIGAME")));

/**
 * End protection when the session that armed it is claimed. A replaced or already claimed
 * run no longer matches the session, so it leaves a newer session's protection alone.
 */
export const restoreFromMinigame = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  session: MinigameSession,
) =>
  client
    .update(userData)
    .set({ status: "AWAKE", minigameSeenAt: minigameLeaveSeenAt() })
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.status, "MINIGAME"),
        minigameSession(session.game, session.id),
      ),
    );

/**
 * End protection when a Kessen match ends, guarded on the match still being ACTIVE at its
 * version. It deliberately ignores the engine version, so a match expired for retired rules
 * restores too.
 */
export const restoreKessenMinigame = (
  client: Pick<DrizzleClient, "update" | "select">,
  match: { id: string; userId: string; version: number },
) =>
  client
    .update(userData)
    .set({ status: "AWAKE", minigameSeenAt: minigameLeaveSeenAt() })
    .where(
      and(
        eq(userData.userId, match.userId),
        eq(userData.status, "MINIGAME"),
        kessenMatchIsActive(client, match),
      ),
    );

/** The hourly sweep of lapsed presences, recording the moment each lapsed. */
export const sweepLapsedMinigame = (client: Pick<DrizzleClient, "update">) =>
  client
    .update(userData)
    .set({ status: "AWAKE", minigameSeenAt: minigameLeaveSeenAt() })
    .where(and(eq(userData.status, "MINIGAME"), sql`NOT ${minigameLive()}`));

/**
 * The reason lookup after a refused `enter` or a stamp: the caller's status, whether the
 * session is active and each eligibility condition, read through `toMinigameLookup`. It
 * never reads `live`, because a stamp that demoted stores a leave time that may still look
 * live.
 */
export const selectMinigameLookup = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  session: MinigameSession,
) =>
  client
    .select({
      status: userData.status,
      session: minigameSession(session.game, session.id),
      ...minigameEligibility(),
    })
    .from(userData)
    .where(eq(userData.userId, userId))
    .limit(1);

/** Build the selection of what a sector broadcast of the player's status shows. */
export const findMinigameBroadcastUser = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({
      userId: userData.userId,
      sector: userData.sector,
      longitude: userData.longitude,
      latitude: userData.latitude,
      location: userData.location,
      villageId: userData.villageId,
      battleId: userData.battleId,
      status: userData.status,
      level: userData.level,
      experience: userData.experience,
      rank: userData.rank,
      isElder: userData.isElder,
      stealthActive: userData.stealthActive,
      stealthActivatedAt: userData.stealthActivatedAt,
      stealth: userData.stealth,
    })
    .from(userData)
    .where(eq(userData.userId, userId))
    .limit(1);

/** Build the selection of the player's status, to explain a refused write. */
export const selectPlayerStatus = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ status: userData.status })
    .from(userData)
    .where(eq(userData.userId, userId))
    .limit(1);
