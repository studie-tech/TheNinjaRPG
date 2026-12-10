import { and, eq, getTableName, inArray, sql } from "drizzle-orm";
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core";
import {
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
  MINIGAME_PROTECTION_SECONDS,
  RANKS_RESTRICTED_FROM_PVP,
} from "@/drizzle/constants";
import {
  chakraStormProgress,
  kessenMatch,
  questHistory,
  silentBladeProgress,
  userData,
  warCamp,
} from "@/drizzle/schema";
import { CARD_ENGINE_VERSION } from "@/libs/kessen/rules";
import { type MinigameGame, minigameRunKey } from "@/libs/minigame";
import { withoutActivityReservation } from "@/queries/activityReservation";
import type { DrizzleClient } from "@/server/db";

// Explicit qualification also works inside correlated subqueries and relational-query aliases.
const q = (column: AnyMySqlColumn) =>
  sql`${sql.identifier(getTableName(column.table))}.${sql.identifier(column.name)}`;
type ProtectionColumns = Pick<
  typeof userData,
  | "userId"
  | "status"
  | "minigameRunId"
  | "minigameProtectionUntil"
  | "towerDefenseActiveRun"
>;

/** The recorded run is still current, or the NPC match is still active on the current rules. */
const activeProtectedRun = (u: ProtectionColumns) => sql<boolean>`COALESCE((
  ${q(u.minigameRunId)} = CONCAT('towerDefense:', ${q(u.towerDefenseActiveRun)})
  OR EXISTS (SELECT 1 FROM ${chakraStormProgress} WHERE ${q(chakraStormProgress.userId)} = ${q(u.userId)} AND ${q(u.minigameRunId)} = CONCAT('chakraStorm:', ${q(chakraStormProgress.activeRun)}))
  OR EXISTS (SELECT 1 FROM ${silentBladeProgress} WHERE ${q(silentBladeProgress.userId)} = ${q(u.userId)} AND ${q(u.minigameRunId)} = CONCAT('silentBlade:', ${q(silentBladeProgress.activeRun)}))
  OR EXISTS (SELECT 1 FROM ${kessenMatch} WHERE ${q(kessenMatch.userId)} = ${q(u.userId)} AND ${q(kessenMatch.kind)} = 'NPC' AND ${q(kessenMatch.status)} = 'ACTIVE' AND ${q(kessenMatch.engineVersion)} = ${CARD_ENGINE_VERSION} AND ${q(u.minigameRunId)} = CONCAT('kessen:', ${q(kessenMatch.id)}))
), FALSE)`;

/** A live page and its still-active run both hold protection; abandoned markers alone never do. */
export const hasMinigameProtection = (u: ProtectionColumns = userData) =>
  sql<boolean>`CASE WHEN ${q(u.status)} = 'AWAKE' AND ${q(u.minigameProtectionUntil)} > NOW(3) THEN ${activeProtectedRun(u)} ELSE FALSE END`;

/** Combat and war activity cannot be escaped by opening a solo game. Locations otherwise do not restrict play. */
const eligible = () => sql<boolean>`(
  ${q(userData.status)} = 'AWAKE' AND ${q(userData.isBanned)} = FALSE AND ${q(userData.isAi)} = FALSE
  AND ${q(userData.battleId)} IS NULL AND ${q(userData.warMission)} IS NULL
  AND ${q(userData.sector)} <> ${MAP_WAR_TORN_BATTLEGROUND_SECTOR}
  AND (${q(userData.bracketImmunityLiftedUntil)} IS NULL OR ${q(userData.bracketImmunityLiftedUntil)} <= NOW(3))
  AND (${q(userData.warParticipantUntil)} IS NULL OR ${q(userData.warParticipantUntil)} <= NOW(3))
  AND ${q(userData.rank)} NOT IN (${sql.join(
    RANKS_RESTRICTED_FROM_PVP.map((rank) => sql`${rank}`),
    sql`, `,
  )})
  AND ${withoutActivityReservation()}
  AND NOT EXISTS (SELECT 1 FROM ${questHistory} WHERE ${q(questHistory.userId)} = ${q(userData.userId)} AND ${q(questHistory.isolated)} = TRUE AND ${q(questHistory.endAt)} IS NULL AND ${q(questHistory.completed)} = 0)
  AND NOT EXISTS (SELECT 1 FROM ${warCamp} WHERE ${q(warCamp.sector)} = ${q(userData.sector)} AND ${q(warCamp.resolvedAt)} IS NULL)
)`;

/** Acquire or explicitly resume protection using an existing run, guarded against a concurrent battle. */
export const protectMinigameRun = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  game: MinigameGame,
  id: string,
  renew = false,
) => {
  const key = minigameRunKey(game, id);
  const session =
    game === "towerDefense"
      ? sql`${q(userData.towerDefenseActiveRun)} = ${id}`
      : game === "chakraStorm"
        ? sql`EXISTS (SELECT 1 FROM ${chakraStormProgress} WHERE ${q(chakraStormProgress.userId)} = ${q(userData.userId)} AND ${q(chakraStormProgress.activeRun)} = ${id})`
        : game === "silentBlade"
          ? sql`EXISTS (SELECT 1 FROM ${silentBladeProgress} WHERE ${q(silentBladeProgress.userId)} = ${q(userData.userId)} AND ${q(silentBladeProgress.activeRun)} = ${id})`
          : sql`EXISTS (SELECT 1 FROM ${kessenMatch} WHERE ${q(kessenMatch.id)} = ${id} AND ${q(kessenMatch.userId)} = ${q(userData.userId)} AND ${q(kessenMatch.kind)} = 'NPC' AND ${q(kessenMatch.status)} = 'ACTIVE' AND ${q(kessenMatch.engineVersion)} = ${CARD_ENGINE_VERSION})`;
  return client
    .update(userData)
    .set({
      updatedAt: sql`${userData.updatedAt}`,
      minigameRunId: key,
      minigameProtectionUntil: sql`NOW(3) + INTERVAL ${sql.raw(String(MINIGAME_PROTECTION_SECONDS))} SECOND`,
    })
    .where(
      and(
        eq(userData.userId, userId),
        session,
        eligible(),
        renew
          ? and(eq(userData.minigameRunId, key), hasMinigameProtection())
          : undefined,
      ),
    );
};

/** End only the named run's protection; an older tab cannot end another game's newer run. */
export const leaveMinigameRun = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  game: MinigameGame,
  id: string,
  unavailableOnly = false,
) =>
  client
    .update(userData)
    .set({
      updatedAt: sql`${userData.updatedAt}`,
      minigameRunId: null,
      minigameProtectionUntil: null,
    })
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.minigameRunId, minigameRunKey(game, id)),
        unavailableOnly
          ? sql`NOT (${hasMinigameProtection()} AND ${eligible()})`
          : undefined,
      ),
    );

/** Preload protected targets with combat's independent reads, before any patrol redirect or battle side effect. */
export const selectProtectedMinigameUsers = (
  client: Pick<DrizzleClient, "select">,
  ids: string[],
) =>
  client
    .select({ userId: userData.userId })
    .from(userData)
    .where(and(inArray(userData.userId, ids), hasMinigameProtection()));
