/**
 * Database access for war; authorization and transaction scopes stay in callers.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import {
  BRACKET_IMMUNITY_LIFT_SECS,
  FACTION_RAID_BOOST_HOURS,
  FACTION_RAID_FAILURE_COOLDOWN_HOURS,
  FACTION_RAID_MAX_DAYS,
  FACTION_RAID_STRUCTURE_HP,
  FACTION_RAID_TARGET_COOLDOWN_HOURS,
  IMG_AVATAR_DEFAULT,
  OBJECTIVE_WAR_ATTACKER_COOLDOWN_DAYS,
  OBJECTIVE_WAR_DEFAULTS,
  OBJECTIVE_WAR_DEFEAT_PENALTY_LEVELS,
  OBJECTIVE_WAR_DEFENDER_COOLDOWN_DAYS,
  TERR_BOT_ID,
  WAR_CAMP_SCORE_PER_WIN,
  WAR_DECLARATION_COOLDOWN_HOURS,
  WAR_DECLARATION_COST,
  WAR_DEFEAT_STRUCTURE_PENALTY_LEVELS,
  WAR_DRAW_PENALTY_LEVELS,
  WAR_ESPIONAGE_TARGET,
  WAR_MERCENARY_RYO_PER_TOKEN,
  WAR_PARTICIPANT_SECS,
  WAR_POINT_CONVERSION_DAYS,
  WAR_POINT_PRESTIGE_RATE,
  WAR_PURCHASE_SHRINE_TOKEN_COST,
  WAR_RAID_SHRINE_HP,
  WAR_RESERVE_LOCKOUT_DAYS,
  WAR_SECTOR_LOSS_TOWNHALL_DAMAGE,
  WAR_VICTORY_BOOSTED_STRUCTURES,
  WAR_VICTORY_STRUCTURE_BOOST_LEVELS,
  WAR_WINNING_BOOST_REGEN_PERC,
  WAR_WINNING_BOOST_TRAINING_PERC,
  type WarType,
} from "@/drizzle/constants";
import {
  actionLog,
  clan,
  gameSetting,
  mpvpBattleQueue,
  mpvpBattleUser,
  notification,
  quest,
  questHistory,
  sector,
  userData,
  userRequest,
  type Village,
  village,
  villageElderVote,
  villageStructure,
  type War,
  type WarAlly,
  type WarParticipant,
  war,
  warActionReceipt,
  warAlly,
  warCamp,
  warContribution,
  warCypherHunt,
  warCypherHuntParticipant,
  warKill,
  warMercenary,
  warObjective,
  warParticipant,
} from "@/drizzle/schema";
import { questAvailabilityUserColumns } from "@/libs/quest/availability";
import { getShrineHpByLevel, isVillageInvolvedInAnyWar } from "@/libs/war";
import { withoutActivityReservation } from "@/queries/activityReservation";
import { insertValuesWhere, staleBattleClaim } from "@/queries/concurrency";
import {
  ANNOUNCEMENT_SELECT_BATCH_SIZE,
  announcementDeliverySet,
  listAnnouncementRecipientBatch,
} from "@/queries/notifications";
import {
  activeCypherHuntSql,
  activeWorldWarWhere,
  cypherHuntTargetSql,
  livingWorldWarParticipantWhere,
  pendingWarStep,
  stepReceipt,
  villageExists,
  villageNotFrozenByWorldWar,
  worldWarDayKills,
} from "@/queries/worldWar";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { DAY_S, secondsFromDate, secondsFromNow } from "@/utils/time";
import { defaultWarRules, type WarMissionAttempt } from "@/validators/war";

/**
 * Build the guarded daily health drain of a running war. A war that keeps going records
 * its reduction time; one about to settle leaves it alone.
 */
export const updateWarForDailyDecay = (
  client: Pick<DrizzleClient, "update">,
  totalHealthDrain: number,
  activeWar: { id: string },
  lastTokenReductionAt?: Date,
) =>
  client
    .update(war)
    .set({
      ...(lastTokenReductionAt ? { lastTokenReductionAt } : {}),
      attackerWarHealth: sql`GREATEST(${war.attackerWarHealth} - ${totalHealthDrain}, 0)`,
      defenderWarHealth: sql`GREATEST(${war.defenderWarHealth} - ${totalHealthDrain}, 0)`,
    })
    .where(and(eq(war.id, activeWar.id), isNull(war.endedAt)));

/** Build a village token decrement for war decay, floored at zero. */
export const updateWarVillageTokens = (
  client: Pick<DrizzleClient, "update">,
  decay: number,
  villageId: string,
) =>
  client
    .update(village)
    .set({ tokens: sql`GREATEST(${village.tokens} - ${decay}, 0)` })
    .where(eq(village.id, villageId));

/** Build a war declaration approval guarded by its pending status. */
export const approvePendingWarDeclaration = (
  client: Pick<DrizzleClient, "update">,
  voteId: string,
) =>
  client
    .update(villageElderVote)
    .set({ status: "APPROVED" })
    .where(
      and(eq(villageElderVote.id, voteId), eq(villageElderVote.status, "PENDING")),
    );

/** Build the `gameSetting` listing for `fetchWarRules`, using predicates on `name`. */
export const listGameSettingForFetchWarRules = (client: Pick<DrizzleClient, "query">) =>
  client.query.gameSetting.findMany({
    where: inArray(
      gameSetting.name,
      Object.keys(defaultWarRules).map((key) => `OBJECTIVE_WAR_${key}`),
    ),
  });

/** Claim a war action once, including its applied deltas when calculated under lock. */
export const insertWarActionReceiptForApplyObjectiveWarAction = (
  client: Pick<DrizzleClient, "insert">,
  action: { id: string },
  activeWar: { id: string },
  values?: Omit<typeof warActionReceipt.$inferInsert, "id" | "warId">,
) =>
  client
    .insert(warActionReceipt)
    .ignore()
    .values({ ...values, id: action.id, warId: activeWar.id });

/** Release this transaction's unused receipt when another raid already closed the hunt. */
export const deleteUnappliedCypherReceipt = (
  client: Pick<DrizzleClient, "delete">,
  id: string,
) =>
  client
    .delete(warActionReceipt)
    .where(and(eq(warActionReceipt.id, id), eq(warActionReceipt.applied, false)));

/** Build the `warContribution` insert for `applyObjectiveWarAction`, updating duplicate keys. */
export const insertWarContributionForApplyObjectiveWarAction = (
  client: Pick<DrizzleClient, "insert">,
  activeWar: { id: string },
  action: { userId: string },
) =>
  client
    .insert(warContribution)
    .values({ warId: activeWar.id, userId: action.userId })
    .onDuplicateKeyUpdate({ set: { userId: sql`${warContribution.userId}` } });

/** Execute the database statement for `applyObjectiveWarAction`. */
export const executeClaimedForApplyObjectiveWarAction = (
  client: Pick<DrizzleClient, "execute" | "select">,
  action: {
    id: string;
    camp?: undefined | import("@/drizzle/schema").WarCamp;
    shrineDamage?: undefined | number;
    userId: string;
    sideVillageId: string;
    hasMercenarySnapshot?: undefined | false | true;
    damage?: undefined | number;
  },
  objective: undefined | import("@/validators/war").WarObjectiveState,
  damage: SQL<unknown>,
  recovery: SQL<unknown>,
  willDestroy: SQL<unknown>,
  canDamageShrine: SQL<unknown>,
  hp: SQL<unknown>,
  activeWar: { id: string },
  rules: { durationDays: number },
) =>
  client.execute(sql`
      UPDATE ${war} INNER JOIN ${warActionReceipt} ON ${warActionReceipt.id} = ${action.id}
      ${objective ? sql`LEFT JOIN ${sector} ON ${sector.sector} = ${objective.sector} AND ${sector.villageId} = ${objective.villageId}` : sql``}
      ${action.camp ? sql`INNER JOIN ${warCamp} ON ${warCamp.id} = ${action.camp.id} AND ${warCamp.warId} = ${war.id}` : sql``}
      SET ${war.id} = ${war.id}, ${warActionReceipt.applied} = TRUE,
          ${warActionReceipt.damage} = ${damage}, ${warActionReceipt.recovery} = ${recovery},
          ${warActionReceipt.captured} = ${willDestroy}
          ${objective ? sql`, ${sector.sector} = ${sector.sector}, ${warActionReceipt.shrineDamage} = CASE WHEN ${canDamageShrine} THEN LEAST(${hp}, ${action.shrineDamage ?? 0}) ELSE 0 END` : sql``}
      WHERE ${war.id} = ${activeWar.id} AND ${war.endedAt} IS NULL AND ${war.status} = 'ACTIVE'
        AND SYSDATE(3) < DATE_ADD(${war.combatStartedAt}, INTERVAL ${rules.durationDays} DAY)
        AND ${war.attackerWarHealth} > 0 AND ${war.defenderWarHealth} > 0
        AND ${actorMayAct(client, action)}
        AND ${warActionReceipt.applied} = FALSE
        AND ${objectiveWarCombatGuard()}
        ${objective && action.damage === undefined ? sql`AND ${canDamageShrine}` : sql``}
        ${action.camp ? sql`AND ${warCamp.resolvedAt} IS NULL AND ${warCamp.startsAt} <= SYSDATE(3) AND ${warCamp.endsAt} > SYSDATE(3)` : sql``}
    `);

/**
 * The acting player is a live, unbanned human on the action's side: from that village, an
 * accepted ally of it, or a hired mercenary (a mercenary snapshot from battle entry stands in).
 */
const actorMayAct = (
  client: Pick<DrizzleClient, "select">,
  action: { userId: string; sideVillageId: string; hasMercenarySnapshot?: boolean },
) =>
  exists(
    client
      .select({ userId: userData.userId })
      .from(userData)
      .where(
        and(
          eq(userData.userId, action.userId),
          eq(userData.isAi, false),
          eq(userData.isBanned, false),
          action.hasMercenarySnapshot
            ? undefined
            : or(
                eq(userData.villageId, action.sideVillageId),
                exists(
                  client
                    .select({ id: warAlly.id })
                    .from(warAlly)
                    .where(
                      and(
                        eq(warAlly.warId, war.id),
                        eq(warAlly.villageId, userData.villageId),
                        eq(warAlly.supportVillageId, action.sideVillageId),
                        activeWarAllyWhere(),
                      ),
                    ),
                ),
                exists(
                  client
                    .select({ id: warMercenary.id })
                    .from(warMercenary)
                    .where(
                      and(
                        eq(warMercenary.warId, war.id),
                        eq(warMercenary.userId, userData.userId),
                        eq(warMercenary.sideVillageId, action.sideVillageId),
                        activeWarMercenaryWhere(),
                      ),
                    ),
                ),
              ),
        ),
      ),
  );

/** Bind two-sided war actions and Cypher Boss rewards to the acting side's columns. */
export const getObjectiveWarColumns = (isAttacker: boolean) => {
  const own = isAttacker ? "attacker" : "defender";
  const enemy = isAttacker ? "defender" : "attacker";
  return {
    ownHp: war[`${own}WarHealth`],
    ownMax: war[`${own}WarHealthMax`],
    enemyHp: war[`${enemy}WarHealth`],
    spyPath: `$.${own}Espionage`,
    campScore: warCamp[`${own}Score`],
    progress: warCypherHunt[`${own}Progress`],
    decryptedAt: warCypherHunt[`${own}DecryptedAt`],
    bossHp: warCypherHunt[`${own}BossCurrentHealth`],
    enemyDecryptedAt: warCypherHunt[`${enemy}DecryptedAt`],
    enemyBossHp: warCypherHunt[`${enemy}BossCurrentHealth`],
    enemyBossMaxHp: warCypherHunt[`${enemy}BossMaxHealth`],
  } as const;
};

/** Apply the claimed war deltas and any camp or Cypher Hunt progress in one update. */
export const executeRowsForApplyObjectiveWarAction = (
  client: Pick<DrizzleClient, "execute">,
  action: {
    id: string;
    userId: string;
    camp?: undefined | import("@/drizzle/schema").WarCamp;
    espionage?: undefined | number;
    cypherHuntId?: undefined | string;
    cypherProgress?: undefined | number;
    cypherEnemyBossHealPercent?: undefined | number;
  },
  objective: undefined | import("@/validators/war").WarObjectiveState,
  columns: ReturnType<typeof getObjectiveWarColumns>,
  path: string,
  hp: SQL<unknown>,
  activeWar: { id: string },
) => {
  const { enemyHp, ownHp, ownMax, spyPath, campScore } = columns;
  const { progress, decryptedAt, enemyDecryptedAt, enemyBossHp, enemyBossMaxHp } =
    columns;
  return client.execute(sql`
      UPDATE ${war} INNER JOIN ${warActionReceipt} ON ${warActionReceipt.id} = ${action.id}
      INNER JOIN ${warContribution} ON ${warContribution.warId} = ${war.id} AND ${warContribution.userId} = ${action.userId}
      ${objective ? sql`LEFT JOIN ${sector} ON ${sector.sector} = ${objective.sector} AND ${sector.villageId} = ${objective.villageId}` : sql``}
      ${action.camp ? sql`INNER JOIN ${warCamp} ON ${warCamp.id} = ${action.camp.id} AND ${warCamp.warId} = ${war.id}` : sql``}
      ${action.cypherHuntId ? sql`LEFT JOIN ${warCypherHunt} ON ${warCypherHunt.id} = ${action.cypherHuntId} AND ${warCypherHunt.warId} = ${war.id}` : sql``}
      SET ${warContribution.damage} = ${warContribution.damage} + ${warActionReceipt.damage},
          ${warContribution.recovery} = ${warContribution.recovery} + ${warActionReceipt.recovery},
          ${enemyHp} = GREATEST(${enemyHp} - ${warActionReceipt.damage}, 0),
          ${ownHp} = LEAST(${ownHp} + ${warActionReceipt.recovery}, ${ownMax})
          ${
            objective
              ? sql`,
            ${sector.boostLockedUntil} = CASE WHEN ${warActionReceipt.captured} AND ${objective.isReserve} THEN DATE_ADD(SYSDATE(3), INTERVAL ${WAR_RESERVE_LOCKOUT_DAYS} DAY) ELSE ${sector.boostLockedUntil} END,
            ${war.objectiveState} = JSON_SET(${war.objectiveState}, ${`${path}.destroyed`}, IF(${warActionReceipt.captured}, CAST('true' AS JSON), JSON_EXTRACT(${war.objectiveState}, ${`${path}.destroyed`})), ${`${path}.hp`}, GREATEST(${hp} - ${warActionReceipt.shrineDamage}, 0))`
              : sql``
          }
          ${action.espionage ? sql`, ${war.objectiveState} = JSON_SET(${war.objectiveState}, ${spyPath}, LEAST(${WAR_ESPIONAGE_TARGET}, CAST(JSON_EXTRACT(${war.objectiveState}, ${spyPath}) AS UNSIGNED) + ${action.espionage}))` : sql``}
          ${action.camp ? sql`, ${campScore} = ${campScore} + ${WAR_CAMP_SCORE_PER_WIN}` : sql``}
          ${action.cypherHuntId && action.cypherProgress ? sql`, ${progress} = CASE WHEN ${activeCypherHuntSql()} AND ${decryptedAt} IS NULL THEN LEAST(${cypherHuntTargetSql()}, ${progress} + ${action.cypherProgress}) ELSE ${progress} END` : sql``}
          ${action.cypherHuntId && action.cypherEnemyBossHealPercent ? sql`, ${enemyBossHp} = CASE WHEN ${activeCypherHuntSql()} AND ${enemyDecryptedAt} IS NOT NULL AND ${enemyBossHp} > 0 THEN LEAST(${enemyBossMaxHp}, ${enemyBossHp} + CEIL(${enemyBossMaxHp} * ${action.cypherEnemyBossHealPercent} / 100)) ELSE ${enemyBossHp} END` : sql``}
      WHERE ${war.id} = ${activeWar.id} AND ${warActionReceipt.applied} = TRUE
    `);
};

/** Execute the database statement for `applyObjectiveWarAction`. */
export const executeRowsForApplyObjectiveWarAction2 = (
  client: Pick<DrizzleClient, "execute">,
  action: { id: string },
  objective: { sector: number; villageId: string },
) =>
  client.execute(sql`
        DELETE ${sector} FROM ${sector}
        INNER JOIN ${warActionReceipt} ON ${warActionReceipt.id} = ${action.id} AND ${warActionReceipt.captured} = TRUE
        WHERE ${sector.sector} = ${objective.sector} AND ${sector.villageId} = ${objective.villageId}
      `);

/** Build the `warKill` insert for `applyObjectiveWarAction`. */
export const insertWarKillForApplyObjectiveWarAction = (
  client: Pick<DrizzleClient, "insert">,
  action: {
    kills: (typeof warKill.$inferInsert)[];
  },
) => client.insert(warKill).values(action.kills);

/** Build the `war` update for `applyObjectiveWarDecay`, including predicates on `id`, `endedAt`, `lastTokenReductionAt`. */
export const updateWarForApplyObjectiveWarDecay = (
  client: Pick<DrizzleClient, "update">,
  decay: number,
  activeWar: { lastTokenReductionAt: Date; id: string },
  interval: number,
  previous: Date,
) =>
  client
    .update(war)
    .set({
      attackerWarHealth: sql`GREATEST(${war.attackerWarHealth} - ${decay}, 0)`,
      defenderWarHealth: sql`GREATEST(${war.defenderWarHealth} - ${decay}, 0)`,
      lastTokenReductionAt: new Date(
        activeWar.lastTokenReductionAt.getTime() + interval * 86400000,
      ),
    })
    .where(
      and(
        eq(war.id, activeWar.id),
        isNull(war.endedAt),
        eq(war.lastTokenReductionAt, previous),
        gt(war.attackerWarHealth, 0),
        gt(war.defenderWarHealth, 0),
      ),
    );

/** Build the `warCamp` listing for `settleObjectiveWarSchedule`, using predicates on `warId`, `resolvedAt`, `endsAt`. */
export const listWarCampForSettleObjectiveWarSchedule = (
  client: Pick<DrizzleClient, "query">,
  activeWar: { id: string },
  cutoff: number,
) =>
  client.query.warCamp.findMany({
    where: and(
      eq(warCamp.warId, activeWar.id),
      isNull(warCamp.resolvedAt),
      lte(warCamp.endsAt, new Date(cutoff)),
    ),
  });

/** Build the `warCamp` listing for `syncWarCamps`, using predicates on `resolvedAt`. */
export const listWarCampForSyncWarCamps = (client: Pick<DrizzleClient, "query">) =>
  client.query.warCamp.findMany({ where: isNull(warCamp.resolvedAt) });

/** List when each given war's latest camp closes, so `syncWarCamps` can schedule the next event. */
export const listLatestWarCampEnds = (
  client: Pick<DrizzleClient, "select">,
  warIds: string[],
) =>
  client
    .select({
      warId: warCamp.warId,
      endsAt: sql<Date>`MAX(${warCamp.endsAt})`.mapWith(warCamp.endsAt),
    })
    .from(warCamp)
    .where(inArray(warCamp.warId, warIds))
    .groupBy(warCamp.warId);

/** List when each given war's latest Cypher Hunt closes, so `syncWarCamps` can schedule the next event. */
export const listLatestWarCypherHuntEnds = (
  client: Pick<DrizzleClient, "select">,
  warIds: string[],
) =>
  client
    .select({
      warId: warCypherHunt.warId,
      // A boss kill closes the hunt early. Delayed expiry cleanup cannot extend it.
      endsAt:
        sql<Date>`MAX(LEAST(${warCypherHunt.endsAt}, COALESCE(${warCypherHunt.resolvedAt}, ${warCypherHunt.endsAt})))`.mapWith(
          warCypherHunt.endsAt,
        ),
    })
    .from(warCypherHunt)
    .where(inArray(warCypherHunt.warId, warIds))
    .groupBy(warCypherHunt.warId);

/** Load sector ownership for War Camp and Cypher Hunt placement. */
export const listSectorForSyncWarCamps = (client: Pick<DrizzleClient, "query">) =>
  client.query.sector.findMany({ columns: { sector: true, villageId: true } });

/** Build the `userData` listing, selecting only `userId`, using predicates on `isAi` and `isWarCamp`. */
export const listWarCampAiUserIds = (client: Pick<DrizzleClient, "query">) =>
  client.query.userData.findMany({
    columns: { userId: true },
    where: and(eq(userData.isAi, true), eq(userData.isWarCamp, true)),
  });

/** The hourly and minute schedulers can race for a war window or a destination. */
const warEventAvailable = (startsAt: Date, endsAt: Date, sectors: number[]) => {
  const camp = alias(warCamp, "existingCamp");
  const hunt = alias(warCypherHunt, "existingCypher");
  return sql`NOT EXISTS (
    SELECT 1 FROM ${warCamp} existingCamp
    WHERE ${camp.startsAt} < ${endsAt} AND ${camp.endsAt} > ${startsAt}
      AND (${camp.warId} = ${war.id}
        OR (${camp.resolvedAt} IS NULL AND ${inArray(camp.sector, sectors)}))
  ) AND NOT EXISTS (
    SELECT 1 FROM ${warCypherHunt} existingCypher
    WHERE ${hunt.startsAt} < ${endsAt} AND ${hunt.endsAt} > ${startsAt}
      AND (${hunt.resolvedAt} IS NULL OR ${hunt.resolvedAt} > ${startsAt})
      AND (${hunt.warId} = ${war.id}
        OR (${hunt.resolvedAt} IS NULL
          AND (${inArray(hunt.attackerSector, sectors)} OR ${inArray(hunt.defenderSector, sectors)})))
  )`;
};

/** Insert a camp only while combat is active and its sector is available. */
export const executeRowsForSyncWarCamps = (
  client: Pick<DrizzleClient, "execute">,
  w: { id: string },
  dueAt: Date,
  selectedSector: number,
  guardianId: string,
  startsAt: Date,
  endsAt: Date,
) => {
  return client.execute(sql`
          INSERT IGNORE INTO ${warCamp} (id, warId, sector, guardianId, startsAt, endsAt)
          SELECT ${`${w.id}:${dueAt.getTime()}`}, ${war.id}, ${selectedSector}, ${guardianId}, ${startsAt}, ${endsAt}
          FROM ${war} WHERE ${war.id} = ${w.id} AND ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
            AND ${objectiveWarCombatGuard()}
            AND ${warEventAvailable(startsAt, endsAt, [selectedSector])}
        `);
};

/** Build the `userData` listing of Cypher Boss AIs with their max health. */
export const listCypherBossAis = (client: Pick<DrizzleClient, "query">) =>
  client.query.userData.findMany({
    columns: { userId: true, maxHealth: true },
    where: and(eq(userData.isAi, true), eq(userData.isCypherBoss, true)),
  });

/** Build the `village` sector listing so timed events avoid village home sectors. */
export const listVillageSectorsForSyncWarEvents = (
  client: Pick<DrizzleClient, "query">,
) => client.query.village.findMany({ columns: { sector: true } });

const recoverableCypherQueue = () =>
  and(
    eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
    or(isNull(mpvpBattleQueue.battleId), staleBattleClaim()),
  );

/** Include closed hunts with stranded lobbies so failed cleanup is retried on the next tick. */
export const listWarCypherHuntForSync = (
  client: Pick<DrizzleClient, "query" | "select">,
) =>
  client.query.warCypherHunt.findMany({
    where: or(
      isNull(warCypherHunt.resolvedAt),
      inArray(
        warCypherHunt.id,
        client
          .select({ huntId: mpvpBattleQueue.attackerEntityId })
          .from(mpvpBattleQueue)
          .where(recoverableCypherQueue()),
      ),
    ),
  });

/** Insert at most one Cypher Hunt per war and due time, never overlapping an existing event. */
export const executeRowsForSyncWarCypherHunts = (
  client: Pick<DrizzleClient, "execute">,
  w: { id: string },
  dueAt: Date,
  attackerSector: number,
  defenderSector: number,
  attackerBoss: { userId: string; maxHealth: number },
  defenderBoss: { userId: string; maxHealth: number },
  startsAt: Date,
  endsAt: Date,
) => {
  const attackerHp = Math.max(1, Math.round(attackerBoss.maxHealth));
  const defenderHp = Math.max(1, Math.round(defenderBoss.maxHealth));
  return client.execute(sql`
          INSERT IGNORE INTO ${warCypherHunt} (
            id, warId, startsAt, endsAt,
            attackerSector, defenderSector,
            attackerBossId, defenderBossId,
            attackerBossMaxHealth, attackerBossCurrentHealth,
            defenderBossMaxHealth, defenderBossCurrentHealth
          )
          SELECT ${`${w.id}:${dueAt.getTime()}`}, ${war.id}, ${startsAt}, ${endsAt},
            ${attackerSector}, ${defenderSector},
            ${attackerBoss.userId}, ${defenderBoss.userId},
            ${attackerHp}, ${attackerHp},
            ${defenderHp}, ${defenderHp}
          FROM ${war} WHERE ${war.id} = ${w.id} AND ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
            AND ${objectiveWarCombatGuard()}
            AND ${warEventAvailable(startsAt, endsAt, [attackerSector, defenderSector])}
        `);
};

/** World War hunt sectors live on participant rows, so the shell reserves only the war window. */
export const insertWorldWarCypherHunt = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
  startsAt: Date,
  endsAt: Date,
  dueAt = startsAt,
) =>
  client.execute(sql`
    INSERT IGNORE INTO ${warCypherHunt} (id, warId, startsAt, endsAt)
    SELECT ${`${warId}:${dueAt.getTime()}`}, ${war.id}, ${startsAt}, ${endsAt}
    FROM ${war}
    WHERE ${war.id} = ${warId}
      AND ${war.type} = 'WORLD_WAR'
      AND ${objectiveWarOpenSql()}
      AND ${warEventAvailable(startsAt, endsAt, [])}
  `);

/** Close expired Cypher Hunts without awarding a winner. */
export const executeRowsForResolveDueCypherHunts = (
  client: Pick<DrizzleClient, "execute">,
  huntIds: string[],
) =>
  client.execute(sql`
    UPDATE ${warCypherHunt}
    SET ${warCypherHunt.resolvedAt} = SYSDATE(3)
    WHERE ${inArray(warCypherHunt.id, huntIds)}
      AND ${warCypherHunt.resolvedAt} IS NULL
      AND ${warCypherHunt.endsAt} <= SYSDATE(3)
  `);

/** Atomically unveil a side's Cypher Boss sector once its encryption reaches the target. */
export const executeRowsForDecryptCypherHunt = (
  client: Pick<DrizzleClient, "execute">,
  huntId: string,
  warId: string,
  isAttacker: boolean,
) => {
  const { progress, decryptedAt } = getObjectiveWarColumns(isAttacker);
  return client.execute(sql`
    UPDATE ${warCypherHunt} INNER JOIN ${war} ON ${war.id} = ${warCypherHunt.warId}
    SET ${decryptedAt} = SYSDATE(3)
    WHERE ${warCypherHunt.id} = ${huntId}
      AND ${war.id} = ${warId}
      AND ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
      AND ${objectiveWarCombatGuard()}
      AND ${activeCypherHuntSql()}
      AND ${progress} >= ${cypherHuntTargetSql()}
      AND ${decryptedAt} IS NULL
  `);
};

/**
 * Freeze clamped Cypher Boss kill rewards while holding the war and hunt locks.
 * Captures `captured = TRUE` only when this battle's damage drops the side's boss to 0 HP.
 */
export const executeClaimCypherBossBattleResult = (
  client: Pick<DrizzleClient, "execute">,
  receiptId: string,
  huntId: string,
  warId: string,
  isAttacker: boolean,
  totalDamage: number,
) => {
  const { enemyHp, ownHp, ownMax, bossHp, decryptedAt } =
    getObjectiveWarColumns(isAttacker);
  const willKill = sql`(${bossHp} <= ${totalDamage})`;
  const cypherDamage = sql`COALESCE(CAST(JSON_EXTRACT(${war.rules}, '$.cypherHuntDamage') AS UNSIGNED), ${OBJECTIVE_WAR_DEFAULTS.cypherHuntDamage})`;
  const cypherHealing = sql`COALESCE(CAST(JSON_EXTRACT(${war.rules}, '$.cypherHuntHealing') AS UNSIGNED), ${OBJECTIVE_WAR_DEFAULTS.cypherHuntHealing})`;
  const rewardDamage = sql`CASE WHEN ${willKill} THEN LEAST(${enemyHp}, ${cypherDamage}) ELSE 0 END`;
  const rewardHealing = sql`CASE WHEN ${willKill} THEN LEAST(${ownMax} - ${ownHp}, ${cypherHealing}) ELSE 0 END`;
  return client.execute(sql`
    UPDATE ${war}
    INNER JOIN ${warActionReceipt} ON ${warActionReceipt.id} = ${receiptId}
    INNER JOIN ${warCypherHunt} ON ${warCypherHunt.id} = ${huntId} AND ${warCypherHunt.warId} = ${war.id}
    SET ${war.id} = ${war.id},
        ${warActionReceipt.applied} = TRUE,
        ${warActionReceipt.damage} = ${rewardDamage},
        ${warActionReceipt.recovery} = ${rewardHealing},
        ${warActionReceipt.captured} = ${willKill}
    WHERE ${war.id} = ${warId}
      AND ${war.endedAt} IS NULL AND ${war.status} = 'ACTIVE'
      AND ${objectiveWarCombatGuard()}
      AND ${warActionReceipt.applied} = FALSE
      AND ${activeCypherHuntSql()}
      AND ${decryptedAt} IS NOT NULL
      AND ${bossHp} > 0
  `);
};

/** Apply the claimed Cypher Boss HP deduction and, on killing blow, close the race and pay war HP. */
export const executeApplyCypherBossBattleResult = (
  client: Pick<DrizzleClient, "execute">,
  receiptId: string,
  huntId: string,
  warId: string,
  sideVillageId: string,
  isAttacker: boolean,
  totalDamage: number,
) => {
  const { enemyHp, ownHp, ownMax, bossHp } = getObjectiveWarColumns(isAttacker);
  return client.execute(sql`
    UPDATE ${war}
    INNER JOIN ${warActionReceipt} ON ${warActionReceipt.id} = ${receiptId}
    INNER JOIN ${warCypherHunt} ON ${warCypherHunt.id} = ${huntId} AND ${warCypherHunt.warId} = ${war.id}
    SET ${bossHp} = GREATEST(${bossHp} - ${totalDamage}, 0),
        ${warCypherHunt.winnerVillageId} = CASE WHEN ${warActionReceipt.captured} THEN ${sideVillageId} ELSE ${warCypherHunt.winnerVillageId} END,
        ${warCypherHunt.resolvedAt} = CASE WHEN ${warActionReceipt.captured} THEN SYSDATE(3) ELSE ${warCypherHunt.resolvedAt} END,
        ${enemyHp} = GREATEST(${enemyHp} - ${warActionReceipt.damage}, 0),
        ${ownHp} = LEAST(${ownHp} + ${warActionReceipt.recovery}, ${ownMax})
    WHERE ${war.id} = ${warId} AND ${warActionReceipt.applied} = TRUE
  `);
};

/** Read the frozen Cypher Boss kill receipt so contribution shares conserve the exact applied totals. */
export const findWarActionReceiptById = (
  client: Pick<DrizzleClient, "query">,
  receiptId: string,
) =>
  client.query.warActionReceipt.findFirst({
    where: eq(warActionReceipt.id, receiptId),
    columns: { damage: true, recovery: true, captured: true },
  });

/** Add each participant's applied damage and recovery, including first-time zero totals. */
export const upsertWarContributionDeltas = (
  client: Pick<DrizzleClient, "insert">,
  rows: { warId: string; userId: string; damage: number; recovery: number }[],
) =>
  client
    .insert(warContribution)
    .values(rows)
    .onDuplicateKeyUpdate({
      set: {
        damage: sql`${warContribution.damage} + VALUES(damage)`,
        recovery: sql`${warContribution.recovery} + VALUES(recovery)`,
      },
    });

/** Close unconverted balances after the postwar window while retaining historical damage. */
export const expireWarPoints = (client: DrizzleClient) =>
  client.execute(sql`
  UPDATE ${warContribution} INNER JOIN ${war} ON ${war.id} = ${warContribution.warId}
  SET ${warContribution.expiredAt} = SYSDATE(3)
  WHERE ${warContribution.expiredAt} IS NULL AND ${warContribution.convertedAt} IS NULL
    AND ${war.endedAt} IS NOT NULL AND DATE_ADD(${war.endedAt}, INTERVAL ${WAR_POINT_CONVERSION_DAYS} DAY) <= SYSDATE(3)
`);

/** Execute the database statement for `resolveDueWarCamps`. */
export const executeRowsForResolveDueWarCamps = (
  client: Pick<DrizzleClient, "execute">,
  camp: { id: string },
) => {
  const warLive = sql`${war.endedAt} IS NULL AND ${war.attackerWarHealth} > 0 AND ${war.defenderWarHealth} > 0 AND ${war.rules} IS NOT NULL AND ${warCamp.endsAt} <= DATE_ADD(${war.combatStartedAt}, INTERVAL CAST(JSON_EXTRACT(${war.rules}, '$.durationDays') AS UNSIGNED) DAY)`;
  const campDamage = sql`CAST(JSON_EXTRACT(${war.rules}, '$.campDamage') AS UNSIGNED)`;
  return client.execute(sql`
    UPDATE ${warCamp} INNER JOIN ${war} ON ${war.id} = ${warCamp.warId}
    SET ${war.attackerWarHealth} = GREATEST(${war.attackerWarHealth} - CASE WHEN ${warLive} AND ${warCamp.defenderScore} > ${warCamp.attackerScore} THEN ${campDamage} ELSE 0 END, 0),
        ${war.defenderWarHealth} = GREATEST(${war.defenderWarHealth} - CASE WHEN ${warLive} AND ${warCamp.attackerScore} > ${warCamp.defenderScore} THEN ${campDamage} ELSE 0 END, 0),
        ${warCamp.resolvedAt} = SYSDATE(3)
    WHERE ${warCamp.id} = ${camp.id} AND ${warCamp.resolvedAt} IS NULL AND ${warCamp.endsAt} <= SYSDATE(3)
  `);
};

/** Table alias for membership joins, keeping its columns distinct from other participants. */
const membership = alias(warAlly, "wa");

/** Table alias for raid structure joins, keeping its columns distinct from other participants. */
const raidStructure = alias(villageStructure, "raid_structure");

/** Table alias for unlisted joins, keeping its columns distinct from other participants. */
const unlisted = alias(war, "unlisted");

/** Table alias for related joins, keeping its columns distinct from other participants. */
const related = alias(war, "related");

/** Table alias for recipient joins, keeping its columns distinct from other participants. */
const recipient = alias(village, "recipient");

/** Table alias for defender joins, keeping its columns distinct from other participants. */
const defender = alias(village, "defender");

/** Table alias for attacker joins, keeping its columns distinct from other participants. */
const attacker = alias(village, "attacker");

/** Build the `war` listing for `handleWarEnd`, using predicates on `sector`, `type`, `status`. */
export const listWarForHandleWarEnd = (
  client: Pick<DrizzleClient, "query">,
  current: { sector: number },
) =>
  client.query.war.findMany({
    where: and(
      eq(war.sector, current.sector),
      eq(war.type, "SECTOR_WAR"),
      eq(war.status, "ACTIVE"),
    ),
    with: { warAllies: { where: activeWarAllyWhere() } },
  });

/** Execute the database statement for `handleWarEnd`. */
export const executeClaimedForHandleWarEnd = (
  client: Pick<DrizzleClient, "execute">,
  villageIds: string[],
  isSector: false | true,
  loserId: string,
  sectorWars: (import("@/drizzle/schema").War & {
    warAllies: import("@/drizzle/schema").WarAlly[];
  })[],
  settlement: import("@/validators/war").WarSettlement,
  isRaid: false | true,
  current: {
    targetStructureRoute: string;
    attackerVillageId: string;
    defenderVillageId: string;
    rules: null | import("@/validators/war").WarRules;
    id: string;
    attackerWarHealth: number;
    defenderWarHealth: number;
    attackerVillage: { tokens: number };
    defenderVillage: { tokens: number };
    warAllies: (WarAlly & { village: Village })[];
  },
  status: "ATTACKER_VICTORY" | "DEFENDER_VICTORY" | "DRAW",
  endedAt: Date,
  options: { shrineBuilderId?: undefined | string },
  winningVillageIds: string[],
  winnerId: string,
  winnerTokens: number,
  share: number,
  attackerCooldown: Date,
  defenderCooldown: Date,
  losingVillageId: undefined | string,

  rosterMatches: SQL<unknown>,
) =>
  client.execute(sql`
      UPDATE ${war}
      INNER JOIN ${village} AS attacker ON ${attacker.id} = ${war.attackerVillageId}
      INNER JOIN ${village} AS defender ON ${defender.id} = ${war.defenderVillageId}
      INNER JOIN ${village} AS recipient ON ${inArray(recipient.id, villageIds)}
      ${
        isSector
          ? sql`
        INNER JOIN ${sector} ON ${sector.sector} = ${war.sector}
        LEFT JOIN ${villageStructure} ON ${villageStructure.villageId} = ${loserId} AND ${villageStructure.route} = '/townhall'
        LEFT JOIN ${war} AS related ON ${related.id} != ${war.id} AND ${inArray(
          related.id,
          sectorWars.map((other) => other.id),
        )}
          AND ${related.status} = 'ACTIVE' AND ${related.endedAt} IS NULL
        LEFT JOIN ${war} AS unlisted ON ${unlisted.sector} = ${war.sector}
          AND ${unlisted.type} = 'SECTOR_WAR' AND ${unlisted.status} = 'ACTIVE' AND ${unlisted.endedAt} IS NULL
          AND ${notInArray(unlisted.id, settlement.warIds)}
      `
          : sql``
      }
      ${isRaid ? sql`LEFT JOIN ${villageStructure} AS raid_structure ON ${raidStructure.villageId} = ${recipient.id} AND ${raidStructure.route} = ${current.targetStructureRoute}` : sql``}
      SET ${war.status} = ${status}, ${war.endedAt} = ${endedAt},
          ${war.settlement} = JSON_SET(${JSON.stringify(settlement)}, '$.cleanupCutoff', CAST(UNIX_TIMESTAMP(SYSDATE(3)) * 1000 AS UNSIGNED)), ${war.settlementPending} = TRUE,
          ${recipient.tokens} = ${recipient.tokens} + ${
            isSector
              ? sql`CASE WHEN ${recipient.id} = ${current.attackerVillageId} THEN ${options.shrineBuilderId ? -WAR_PURCHASE_SHRINE_TOKEN_COST : 0} ELSE 0 END`
              : winningVillageIds.length
                ? sql`CASE WHEN ${recipient.id} = ${winnerId} THEN ${winnerTokens} WHEN ${inArray(recipient.id, winningVillageIds)} THEN ${share} ELSE 0 END`
                : sql`0`
          }
          ${
            isRaid
              ? sql`,
              ${raidStructure.raidProtectedUntil} = CASE WHEN ${raidStructure.villageId} = ${current.defenderVillageId} THEN ${secondsFromDate(FACTION_RAID_TARGET_COOLDOWN_HOURS * 3600, endedAt)} ELSE ${raidStructure.raidProtectedUntil} END,
              ${raidStructure.raidBoostExpiresAt} = CASE WHEN ${raidStructure.villageId} = ${winnerId} AND (${raidStructure.raidBoostExpiresAt} IS NULL OR ${raidStructure.raidBoostExpiresAt} <= ${endedAt}) THEN ${secondsFromDate(FACTION_RAID_BOOST_HOURS * 3600, endedAt)} ELSE ${raidStructure.raidBoostExpiresAt} END,
              ${recipient.raidRetryCooldowns} = CASE WHEN ${status === "DEFENDER_VICTORY"} AND ${recipient.id} = ${current.attackerVillageId} THEN JSON_SET(${recipient.raidRetryCooldowns}, ${`$.${JSON.stringify(current.defenderVillageId)}`}, ${secondsFromDate(FACTION_RAID_FAILURE_COOLDOWN_HOURS * 3600, endedAt).toISOString()}) ELSE ${recipient.raidRetryCooldowns} END`
              : !isSector
                ? sql`, ${recipient.warExhaustionEndedAt} = CASE
            WHEN ${recipient.id} = ${current.attackerVillageId} THEN ${attackerCooldown}
            WHEN ${recipient.id} = ${current.defenderVillageId} THEN ${defenderCooldown}
            ELSE ${recipient.warExhaustionEndedAt} END,
            ${recipient.lastWarEndedAt} = CASE WHEN ${inArray(recipient.id, current.rules ? villageIds : [winnerId, loserId])} THEN GREATEST(COALESCE(${recipient.lastWarEndedAt}, ${endedAt}), ${endedAt}) ELSE ${recipient.lastWarEndedAt} END`
                : sql`,
            ${winnerId !== current.defenderVillageId ? sql`${sector.villageId} = ${winnerId}, ${sector.shrineLevel} = 1, ${sector.capturedAt} = ${endedAt},` : sql``}
            ${villageStructure.curSp} = GREATEST(${villageStructure.curSp} - ${WAR_SECTOR_LOSS_TOWNHALL_DAMAGE}, 0),
            ${related.status} = 'DEFENDER_VICTORY', ${related.endedAt} = ${endedAt}`
          }
      WHERE ${war.id} = ${current.id} AND ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
        AND ${war.attackerWarHealth} = ${current.attackerWarHealth} AND ${war.defenderWarHealth} = ${current.defenderWarHealth}
        AND ${attacker.tokens} = ${current.attackerVillage.tokens} AND ${defender.tokens} = ${current.defenderVillage.tokens}
        ${isRaid && losingVillageId ? sql`AND ${warRaidCombatGuard()}` : sql``}
        ${options.shrineBuilderId ? sql`AND ${attacker.kageId} = ${options.shrineBuilderId} AND ${attacker.tokens} >= ${WAR_PURCHASE_SHRINE_TOKEN_COST} AND ${war.defenderShrineHp} <= 0` : sql``}
        ${isSector ? sql`AND ${sector.villageId} = ${current.defenderVillageId} AND ${unlisted.id} IS NULL` : sql``}
        AND (SELECT COUNT(*) FROM ${warAlly} wa WHERE ${membership.warId} = ${war.id} AND ${membership.acceptedAt} IS NOT NULL AND ${membership.endedAt} IS NULL) = ${current.warAllies.length}
        AND NOT EXISTS (SELECT 1 FROM ${warAlly} wa WHERE ${membership.warId} = ${war.id} AND ${membership.acceptedAt} IS NOT NULL AND ${membership.endedAt} IS NULL AND NOT (${rosterMatches}))
    `);

/** Build the war lookup with involved villages and allies for settlement processing. */
export const fetchSettlementWar = (client: DrizzleClient, warId: string) =>
  client.query.war.findFirst({
    where: eq(war.id, warId),
    with: settlementWarRelations(),
  });

/** Build the `war` listing for `resumePendingWarSettlements`, using predicates on `settlementPending`. */
export const listWarForResumePendingWarSettlements = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.war.findMany({
    where: eq(war.settlementPending, true),
  });

/** Seed absent boost names in one statement, preserving values and expiry on existing rows. */
export const insertGameSettingForFinishWarSettlement = (
  client: Pick<DrizzleClient, "insert" | "select">,
  names: string[],
) => {
  // Settings can have generated IDs; names are indexed but are not unique.
  const existing = alias(gameSetting, "existingBoost");
  const name = sql<string>`candidate.name`;
  return client
    .insert(gameSetting)
    .ignore()
    .select(
      client
        .select({
          id: name.as("id"),
          name: name.as("name"),
          time: sql<Date>`${sql.param(new Date(0), gameSetting.time)}`.as("time"),
          value: sql<number>`0`.as("value"),
        })
        .from(
          sql`(${sql.join(
            names.map((name) => sql`SELECT ${name} AS name`),
            sql` UNION ALL `,
          )}) candidate`,
        )
        .leftJoin(existing, eq(existing.name, name))
        .where(isNull(existing.id)),
    );
};

/**
 * Build the `warMercenary` update for `finishWarSettlement` and `adminEndWar`, setting
 * `endedAt`, using predicates on `warId` and `endedAt`.
 */
export const updateWarMercenaryForFinishWarSettlement = (
  client: Pick<DrizzleClient, "update">,
  endedAt: Date,
  endedWar: { id: string },
) =>
  client
    .update(warMercenary)
    .set({ endedAt })
    .where(and(eq(warMercenary.warId, endedWar.id), isNull(warMercenary.endedAt)));

/**
 * A locking scan of the unindexed mission JSON can deadlock with ordinary player
 * writes. Find holders with a plain read, then recheck the war IDs by primary key.
 */
export const clearWarMissionsForWars = async (
  client: Pick<DrizzleClient, "update" | "select">,
  warIds: string[],
) => {
  const onWar = inArray(
    sql`JSON_UNQUOTE(JSON_EXTRACT(${userData.warMission}, '$.warId'))`,
    warIds,
  );
  const holders = await client
    .select({ userId: userData.userId })
    .from(userData)
    .where(onWar);
  if (holders.length === 0) return;
  await client
    .update(userData)
    .set({ warMission: null })
    .where(
      and(
        inArray(
          userData.userId,
          holders.map((h) => h.userId),
        ),
        onWar,
      ),
    );
};

/** Execute the database statement for `finishWarSettlement`. */
export const executeRowsForFinishWarSettlement = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
  boostNames: string[],
  trainBoostNames: string[],
  boostEnd: Date,
) =>
  client.execute(sql`
        UPDATE ${war} LEFT JOIN ${gameSetting} ON ${inArray(gameSetting.name, boostNames)}
        SET ${gameSetting.value} = CASE WHEN ${gameSetting.time} < ${boostEnd}
          THEN CASE WHEN ${inArray(gameSetting.name, trainBoostNames)} THEN ${WAR_WINNING_BOOST_TRAINING_PERC} ELSE ${WAR_WINNING_BOOST_REGEN_PERC} END ELSE ${gameSetting.value} END,
            ${gameSetting.time} = GREATEST(${gameSetting.time}, ${boostEnd}),
            ${war.settlement} = ${stepReceipt("boostsDelivered")}
        WHERE ${pendingWarStep(warId, "boostsDelivered")}
      `);

/** Execute the database statement for `finishWarSettlement`. */
export const executeRowsForFinishWarSettlement2 = (
  client: Pick<DrizzleClient, "execute">,
  loserId: string,
  endedWar: Pick<War, "id" | "type" | "targetStructureRoute" | "rules">,
  isDraw: boolean,
  winningIds: string[],
  winnerId: string,
  endedAt: Date,
  penaltyEnd: Date,
  structureEnd: Date,
) =>
  client.execute(sql`
        UPDATE ${war} LEFT JOIN ${villageStructure} ON
          ((${villageStructure.villageId} = ${loserId} ${endedWar.type === "WAR_RAID" ? sql`AND ${villageStructure.route} = ${endedWar.targetStructureRoute}` : sql``})
          OR (${endedWar.rules && !isDraw ? inArray(villageStructure.villageId, winningIds) : eq(villageStructure.villageId, winnerId)} ${isDraw ? (endedWar.type === "WAR_RAID" ? sql`AND ${villageStructure.route} = ${endedWar.targetStructureRoute}` : sql``) : endedWar.rules ? sql`` : sql`AND ${inArray(villageStructure.route, [...WAR_VICTORY_BOOSTED_STRUCTURES])}`}))
        LEFT JOIN ${village} ON ${village.id} = ${villageStructure.villageId}
        SET ${villageStructure.temporaryLevelBonus} = CASE
              WHEN ${village.lastWarEndedAt} IS NULL OR ${village.lastWarEndedAt} <= ${endedAt}
              THEN CASE WHEN ${isDraw} OR ${villageStructure.villageId} = ${loserId} THEN ${-(endedWar.rules ? (isDraw ? WAR_DRAW_PENALTY_LEVELS : OBJECTIVE_WAR_DEFEAT_PENALTY_LEVELS) : WAR_DEFEAT_STRUCTURE_PENALTY_LEVELS)} ELSE ${WAR_VICTORY_STRUCTURE_BOOST_LEVELS} END
              ELSE ${villageStructure.temporaryLevelBonus} END,
            ${villageStructure.temporaryLevelCap} = CASE
              WHEN ${village.lastWarEndedAt} IS NULL OR ${village.lastWarEndedAt} <= ${endedAt}
              THEN NULL
              ELSE ${villageStructure.temporaryLevelCap} END,
            ${villageStructure.temporaryLevelBonusExpiresAt} = CASE
              WHEN ${village.lastWarEndedAt} IS NULL OR ${village.lastWarEndedAt} <= ${endedAt}
              THEN CASE WHEN ${isDraw} OR ${villageStructure.villageId} = ${loserId} THEN ${penaltyEnd} ELSE ${structureEnd} END
              ELSE ${villageStructure.temporaryLevelBonusExpiresAt} END,
            ${war.settlement} = ${stepReceipt("structuresDelivered")}
        WHERE ${pendingWarStep(endedWar.id, "structuresDelivered")}
      `);

/** Build the `notification` insert for `finishWarSettlement`, updating duplicate keys. */
export const insertNotificationForFinishWarSettlement = (
  client: Pick<DrizzleClient, "insert">,
  endedWar: { id: string },
  receipt: { notificationContent: string },
) =>
  client
    .insert(notification)
    .values({
      warId: endedWar.id,
      userId: TERR_BOT_ID,
      content: receipt.notificationContent,
    })
    .onDuplicateKeyUpdate({ set: { warId: sql`${notification.warId}` } });

/** Build the `userRequest` deletion for `finishWarSettlement`, using predicates on `type`, `createdAt`, `relatedId`. */
export const deleteUserRequestForFinishWarSettlement = (
  client: Pick<DrizzleClient, "delete">,
  cleanupCutoff: Date,
  receipt: { warIds: string[] },
) =>
  client
    .delete(userRequest)
    .where(
      and(
        eq(userRequest.type, "WAR_ALLY"),
        lte(userRequest.createdAt, cleanupCutoff),
        inArray(userRequest.relatedId, receipt.warIds),
      ),
    );

/**
 * Mission Hall attempts have no war ID. Immediate cleanup uses the database
 * time after waiting on locks. Retried settlement keeps its original cutoff
 * so a quest accepted in a subsequent war survives.
 */
export const deleteUnfinishedWarQuests = (
  client: Pick<DrizzleClient, "execute" | "select">,
  scope: { villageIds: string[]; includeActiveAlliesOf?: string[] },
  cleanupCutoff?: Date,
) => {
  const members = inArray(userData.villageId, scope.villageIds);
  const allies = scope.includeActiveAlliesOf
    ? client
        .select({ villageId: warAlly.villageId })
        .from(warAlly)
        .where(
          and(
            inArray(warAlly.warId, scope.includeActiveAlliesOf),
            activeWarAllyWhere(),
          ),
        )
    : undefined;
  return client.execute(sql`
    DELETE qh FROM QuestHistory qh INNER JOIN ${userData} ON qh.userId = ${userData.userId}
    WHERE qh.questType = 'war' AND qh.completed = 0
      AND qh.startedAt <= ${cleanupCutoff ?? sql`CURRENT_TIMESTAMP(3)`}
      AND ${allies ? or(members, inArray(userData.villageId, allies)) : members}
  `);
};

/** Read only the boundary key. Ranges cover all rows so even nonmembers scanned by a write stay bounded. */
export const findWarAnnouncementRangeEnd = (
  client: Pick<DrizzleClient, "select">,
  afterUserId?: string,
) =>
  listAnnouncementRecipientBatch(client, afterUserId ?? "", false, 1).offset(
    ANNOUNCEMENT_SELECT_BATCH_SIZE - 1,
  );

type WarAnnouncementRange = {
  afterUserId?: string;
  throughUserId?: string;
};

const warAnnouncementRecipients = (
  villageIds: string[],
  range?: WarAnnouncementRange,
) =>
  and(
    inArray(userData.villageId, villageIds),
    range?.afterUserId !== undefined
      ? gt(userData.userId, range.afterUserId)
      : undefined,
    range?.throughUserId !== undefined
      ? lte(userData.userId, range.throughUserId)
      : undefined,
  );

/** Advance the settlement receipt with each delivery, including a final range with no recipients. */
export const markWarSettlementNotified = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
  villageIds: string[],
  range?: WarAnnouncementRange,
) => {
  const receipt =
    range?.throughUserId !== undefined
      ? sql`JSON_SET(${war.settlement}, '$.notificationCursor', ${range.throughUserId})`
      : sql`JSON_REMOVE(${stepReceipt("notified")}, '$.notificationCursor')`;
  return client.execute(sql`
      UPDATE ${war} INNER JOIN ${notification} ON ${notification.warId} = ${war.id}
      LEFT JOIN ${userData} ON ${warAnnouncementRecipients(villageIds, range)}
      SET ${userData.unreadNotifications} = ${userData.unreadNotifications} + 1,
          ${userData.unreadNotificationIds} = JSON_ARRAY_APPEND(${userData.unreadNotificationIds}, '$', ${notification.id}),
          ${war.settlement} = ${receipt}
      WHERE ${pendingWarStep(warId, "notified")}
        AND CAST(JSON_UNQUOTE(JSON_EXTRACT(${war.settlement}, '$.notificationCursor')) AS BINARY) <=> ${range?.afterUserId ?? null}
    `);
};

/** Expire active participation only when the village has no other ongoing war. */
export const updateUserDataForFinishWarSettlement2 = (
  client: Pick<DrizzleClient, "update" | "select">,
  receipt: { villageIds: string[] },
) =>
  client
    .update(userData)
    .set({ warParticipantUntil: new Date(0) })
    .where(
      and(
        inArray(userData.villageId, receipt.villageIds),
        gt(userData.warParticipantUntil, sql`NOW(3)`),
        notExists(
          client
            .select({ id: war.id })
            .from(war)
            .where(
              and(
                isNull(war.endedAt),
                or(
                  eq(war.attackerVillageId, userData.villageId),
                  eq(war.defenderVillageId, userData.villageId),
                ),
              ),
            ),
        ),
        notExists(
          client
            .select({ id: warAlly.id })
            .from(warAlly)
            .innerJoin(war, eq(warAlly.warId, war.id))
            .where(
              and(
                isNull(war.endedAt),
                activeWarAllyWhere(),
                eq(warAlly.villageId, userData.villageId),
              ),
            ),
        ),
        notExists(
          client
            .select({ id: warParticipant.id })
            .from(warParticipant)
            .innerJoin(war, eq(warParticipant.warId, war.id))
            .where(
              and(
                isNull(war.endedAt),
                livingWorldWarParticipantWhere(),
                eq(warParticipant.villageId, userData.villageId),
              ),
            ),
        ),
      ),
    );

/** Wake queued players while the lobby seats still identify them. */
export const wakeWarQueueUsers = (
  client: Pick<DrizzleClient, "execute">,
  queueMatch: undefined | SQL<unknown>,
) =>
  client.execute(sql`
        UPDATE ${userData} INNER JOIN ${mpvpBattleUser} ON ${userData.userId} = ${mpvpBattleUser.userId}
        INNER JOIN ${mpvpBattleQueue} ON ${mpvpBattleUser.clanBattleId} = ${mpvpBattleQueue.id}
        SET ${userData.status} = 'AWAKE' WHERE ${queueMatch} AND ${userData.status} = 'QUEUED'
          AND ${withoutActivityReservation()}
      `);

/** Remove only the ineligible seats from a claimed Cypher lobby. */
export const deleteInvalidCypherSeats = (
  client: Pick<DrizzleClient, "execute">,
  queueMatch: undefined | SQL<unknown>,
) =>
  client.execute(sql`
      DELETE ${mpvpBattleUser} FROM ${mpvpBattleUser} INNER JOIN ${mpvpBattleQueue} ON ${mpvpBattleUser.clanBattleId} = ${mpvpBattleQueue.id}
      WHERE ${queueMatch}
    `);

/** Delete matching lobbies and all their seats, including empty lobbies. */
export const deleteWarQueuesAndSeats = (
  client: Pick<DrizzleClient, "execute">,
  queueMatch: SQL | undefined,
) =>
  client.execute(sql`
    DELETE ${mpvpBattleQueue}, ${mpvpBattleUser} FROM ${mpvpBattleQueue}
    LEFT JOIN ${mpvpBattleUser} ON ${eq(mpvpBattleUser.clanBattleId, mpvpBattleQueue.id)}
    WHERE ${queueMatch}
  `);

/** Close the admitted Cypher group whether or not its launcher published the battle. */
export const deleteCypherBattleQueueForFinishBattle = (
  client: Pick<DrizzleClient, "execute">,
  battleId: string,
  claim: { teamId: string; claimId: string },
) =>
  deleteWarQueuesAndSeats(
    client,
    and(
      eq(mpvpBattleQueue.id, claim.teamId),
      eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
      inArray(mpvpBattleQueue.battleId, [battleId, claim.claimId]),
    ),
  );

/** Build the `war` update for `finishWarSettlement`, setting `settlementPending`, using predicates on `id`. */
export const updateWarForFinishWarSettlement = (
  client: Pick<DrizzleClient, "update">,
  endedWar: { id: string },
) =>
  client.update(war).set({ settlementPending: false }).where(eq(war.id, endedWar.id));

/**
 * Build village row locks in sorted ID order on the caller transaction, keeping
 * opposing declarations in the same lock order.
 */
export const selectVillageForStartSectorWar = (
  client: Pick<DrizzleClient, "select">,
  villageIds: string[],
) =>
  client
    .select()
    .from(village)
    .where(inArray(village.id, villageIds))
    .orderBy(asc(village.id))
    .for("update");

/** Declarations check active sides and contested sectors. Any World War blocks them outright. */
export const listActiveWarsForDeclaration = (
  client: Pick<DrizzleClient, "query">,
  includeSectorWars: boolean,
) =>
  client.query.war.findMany({
    columns: {
      type: true,
      attackerVillageId: true,
      defenderVillageId: true,
      sector: true,
    },
    where: and(
      eq(war.status, "ACTIVE"),
      includeSectorWars ? undefined : ne(war.type, "SECTOR_WAR"),
    ),
    with: {
      warAllies: { where: activeWarAllyWhere(), columns: { villageId: true } },
    },
  });

/** Build the `village` update for `startSectorWar`, setting `tokens`, using predicates on `id` and `tokens`. */
export const updateVillageForStartSectorWar = (
  client: Pick<DrizzleClient, "update">,
  attacker: { id: string },
) =>
  client
    .update(village)
    .set({ tokens: sql`${village.tokens} - ${WAR_DECLARATION_COST}` })
    .where(and(eq(village.id, attacker.id), gte(village.tokens, WAR_DECLARATION_COST)));

/** Build the `war` insert for `startSectorWar`. */
export const insertWarForStartSectorWar = (
  client: Pick<DrizzleClient, "insert">,
  declaration: { id: string; defenderVillageId: string; sectorId: number },
  attacker: { id: string },
  targetSector: { shrineLevel: undefined | number } | undefined,
) =>
  client.insert(war).values({
    id: declaration.id,
    attackerVillageId: attacker.id,
    defenderVillageId: declaration.defenderVillageId,
    status: "ACTIVE",
    type: "SECTOR_WAR",
    sector: declaration.sectorId,
    attackerShrineHp: 0,
    attackerShrineMaxHp: 0,
    attackerShrineStatus: "CAPTURED",
    defenderShrineHp: getShrineHpByLevel(targetSector?.shrineLevel),
    defenderShrineMaxHp: getShrineHpByLevel(targetSector?.shrineLevel),
    defenderShrineStatus: "ACTIVE",
  });

/** Build the `sector` insert for `startSectorWar`. */
export const insertSectorForStartSectorWar = (
  client: Pick<DrizzleClient, "insert">,
  declaration: { sectorId: number; defenderVillageId: string },
) =>
  client.insert(sector).values({
    sector: declaration.sectorId,
    villageId: declaration.defenderVillageId,
  });

/** Build the `sector` listing for `startDeclaredWar`, using predicates on `villageId`. */
export const listSectorForStartDeclaredWar = (
  client: Pick<DrizzleClient, "query">,
  villageIds: string[],
) =>
  client.query.sector.findMany({
    where: inArray(sector.villageId, villageIds),
  });

/** Build the `villageStructure` selection for `startDeclaredWar`, using predicates on `villageId`. */
export const selectVillageStructureForStartDeclaredWar = (
  client: Pick<DrizzleClient, "select">,
  villageIds: string[],
) =>
  client
    .select()
    .from(villageStructure)
    .where(inArray(villageStructure.villageId, villageIds));

/** Build the `village` update for `startDeclaredWar`, setting `tokens`, using predicates on `id` and `tokens`. */
export const updateVillageForStartDeclaredWar = (
  client: Pick<DrizzleClient, "update">,
  cost: number,
  declaration: { attackerVillageId: string },
) =>
  client
    .update(village)
    .set({ tokens: sql`${village.tokens} - ${cost}` })
    .where(
      and(eq(village.id, declaration.attackerVillageId), gte(village.tokens, cost)),
    );

/** Build the `war` insert for `startDeclaredWar`. */
export const insertWarForStartDeclaredWar = (
  client: Pick<DrizzleClient, "insert">,
  warId: string,
  declaration: {
    attackerVillageId: string;
    defenderVillageId: string;
    warType: WarType;
    targetStructureRoute: string;
  },
  rules: null | import("@/validators/war").WarRules,
  combatStartedAt: null | Date,
  objectives: import("@/validators/war").WarObjectiveState[],
  isRaid: false | true,
) =>
  client.insert(war).values({
    id: warId,
    attackerVillageId: declaration.attackerVillageId,
    defenderVillageId: declaration.defenderVillageId,
    status: "ACTIVE",
    type: declaration.warType,
    rules,
    combatStartedAt,
    ...(rules
      ? {
          attackerWarHealth: rules.townhallHp,
          defenderWarHealth: rules.townhallHp,
          attackerWarHealthMax: rules.townhallHp,
          defenderWarHealthMax: rules.townhallHp,
          lastTokenReductionAt: combatStartedAt!,
          objectiveState: {
            objectives,
            attackerEspionage: 0,
            defenderEspionage: 0,
          },
        }
      : {}),
    targetStructureRoute: rules ? "/townhall" : declaration.targetStructureRoute,
    ...(isRaid
      ? {
          attackerWarHealth: FACTION_RAID_STRUCTURE_HP,
          defenderWarHealth: FACTION_RAID_STRUCTURE_HP,
          attackerWarHealthMax: FACTION_RAID_STRUCTURE_HP,
          defenderWarHealthMax: FACTION_RAID_STRUCTURE_HP,
        }
      : {}),
    attackerShrineHp: WAR_RAID_SHRINE_HP,
    attackerShrineMaxHp: WAR_RAID_SHRINE_HP,
    attackerShrineStatus: "ACTIVE",
    defenderShrineHp: WAR_RAID_SHRINE_HP,
    defenderShrineMaxHp: WAR_RAID_SHRINE_HP,
    defenderShrineStatus: "ACTIVE",
  });

/** Build the `notification` insert for `startDeclaredWar`: one feed row authored by the declaring Kage. */
export const insertNotificationForStartDeclaredWar = (
  client: Pick<DrizzleClient, "insert">,
  authorId: string,
  warContent: string,
  invitationWarId: string,
) =>
  client
    .insert(notification)
    .values({ userId: authorId, content: warContent, invitationWarId });

/**
 * Build the `villageElderVote` update for `startApprovedVoteWar`, setting `status`,
 * using predicates on `id` and `status`.
 */
export const updateVillageElderVoteForStartApprovedVoteWar = (
  client: Pick<DrizzleClient, "update">,
  voteId: string,
) =>
  client
    .update(villageElderVote)
    .set({ status: "PENDING" })
    .where(
      and(eq(villageElderVote.id, voteId), eq(villageElderVote.status, "APPROVED")),
    );

/** Build the `war` update for `applyRaidHealthDecay`, using predicates on `id`, `endedAt`, `lastTokenReductionAt`. */
export const updateWarForApplyRaidHealthDecay = (
  client: Pick<DrizzleClient, "update">,
  drain: number,
  raid: { lastTokenReductionAt: Date; id: string },
  intervals: number,
) =>
  client
    .update(war)
    .set({
      attackerWarHealth: sql`GREATEST(${war.attackerWarHealth} - ${drain}, 0)`,
      defenderWarHealth: sql`GREATEST(${war.defenderWarHealth} - ${drain}, 0)`,
      lastTokenReductionAt: new Date(
        raid.lastTokenReductionAt.getTime() + intervals * DAY_S * 1000,
      ),
    })
    .where(
      and(
        eq(war.id, raid.id),
        isNull(war.endedAt),
        eq(war.lastTokenReductionAt, raid.lastTokenReductionAt),
        warRaidCombatGuard(),
      ),
    );

/** Table alias for request joins, keeping its columns distinct from other participants. */
const request = alias(userRequest, "r");

/** Table alias for supporting joins, keeping its columns distinct from other participants. */
const supporting = alias(village, "supporting");

/** Table alias for joining joins, keeping its columns distinct from other participants. */
const joining = alias(village, "joining");

/** Table alias for active war joins, keeping its columns distinct from other participants. */
const activeWar = alias(war, "w");

/** Table alias for withdrawing joins, keeping its columns distinct from other participants. */
const withdrawing = alias(village, "v");

/** The World War trigger locks active wars before cancelling their pending offers. */
export const insertWarAllyOffer = (
  client: Pick<DrizzleClient, "execute" | "select">,
  senderId: string,
  receiverId: string,
  input: { warId: string; tokenOffer: number },
) =>
  insertValuesWhere(
    client,
    userRequest,
    {
      id: nanoid(),
      senderId,
      receiverId,
      status: "PENDING",
      type: "WAR_ALLY",
      value: input.tokenOffer,
      relatedId: input.warId,
    },
    exists(
      client
        .select({ id: war.id })
        .from(war)
        .where(
          and(eq(war.id, input.warId), eq(war.status, "ACTIVE"), isNull(war.endedAt)),
        )
        .for("share"),
    ),
  );

/** Execute the database statement for `closeWarAllyOffer`. */
export const executeClosedForCloseWarAllyOffer = (
  client: Pick<DrizzleClient, "execute">,
  status: "CANCELLED" | "REJECTED",
  offerId: string,
  userId: string,
) =>
  client.execute(sql`
    UPDATE ${userRequest} r
    LEFT JOIN ${warAlly} wa ON ${membership.id} = ${request.id} AND ${membership.acceptedAt} IS NULL AND ${membership.endedAt} IS NULL
    SET ${request.status} = ${status}, ${membership.endedAt} = CURRENT_TIMESTAMP(3)
    WHERE ${request.id} = ${offerId} AND ${request.type} = 'WAR_ALLY' AND ${request.status} = 'PENDING'
      AND ${status === "CANCELLED" ? request.senderId : request.receiverId} = ${userId}
  `);

/** Execute the database statement for `acceptWarAllyOffer`. */
export const executeRowsForAcceptWarAllyOffer = (
  client: Pick<DrizzleClient, "execute">,
  offer: {
    villageId: string;
    supportVillageId: string;
    offerId: string;
    userId: string;
    warId: string;
  },
) =>
  client.execute(sql`
    INSERT IGNORE INTO ${warAlly} (id, warId, villageId, supportVillageId, tokensPaid, acceptedAt)
    SELECT ${request.id}, ${activeWar.id}, ${joining.id}, ${supporting.id}, 0, NULL
    FROM ${userRequest} r
    INNER JOIN ${war} w ON ${activeWar.id} = ${request.relatedId}
    INNER JOIN ${village} joining ON ${joining.id} = ${offer.villageId} AND ${joining.kageId} = ${request.receiverId}
    INNER JOIN ${village} supporting ON ${supporting.id} = ${offer.supportVillageId} AND ${supporting.kageId} = ${request.senderId}
    WHERE ${request.id} = ${offer.offerId} AND ${request.type} = 'WAR_ALLY' AND ${request.status} = 'PENDING'
      AND ${request.receiverId} = ${offer.userId} AND ${request.value} >= 0
      AND ${activeWar.id} = ${offer.warId} AND ${activeWar.status} = 'ACTIVE' AND ${activeWar.endedAt} IS NULL
      AND ${supporting.id} IN (${activeWar.attackerVillageId}, ${activeWar.defenderVillageId})
  `);

/** Execute the database statement for `acceptWarAllyOffer`. */
export const executeDeliveredForAcceptWarAllyOffer = (
  client: Pick<DrizzleClient, "execute">,
  offer: {
    offerId: string;
    userId: string;
    villageId: string;
    supportVillageId: string;
  },
) =>
  client.execute(sql`
    UPDATE ${userRequest} r
    INNER JOIN ${warAlly} wa ON ${membership.id} = ${request.id} AND ${membership.warId} = ${request.relatedId}
    INNER JOIN ${war} w ON ${activeWar.id} = ${membership.warId}
    INNER JOIN ${village} joining ON ${joining.id} = ${membership.villageId} AND ${joining.kageId} = ${request.receiverId}
    INNER JOIN ${village} supporting ON ${supporting.id} = ${membership.supportVillageId} AND ${supporting.kageId} = ${request.senderId}
    SET ${request.status} = 'ACCEPTED', ${membership.acceptedAt} = CURRENT_TIMESTAMP(3), ${membership.tokensPaid} = ${request.value},
        ${joining.tokens} = ${joining.tokens} + ${request.value}, ${supporting.tokens} = ${supporting.tokens} - ${request.value}
    WHERE ${request.id} = ${offer.offerId} AND ${request.type} = 'WAR_ALLY' AND ${request.status} = 'PENDING'
      AND ${request.receiverId} = ${offer.userId} AND ${request.value} >= 0 AND ${supporting.tokens} >= ${request.value}
      AND ${membership.villageId} = ${offer.villageId} AND ${membership.supportVillageId} = ${offer.supportVillageId}
      AND ${membership.acceptedAt} IS NULL AND ${membership.endedAt} IS NULL
      AND ${activeWar.status} = 'ACTIVE' AND ${activeWar.endedAt} IS NULL
  `);

/** Build the `warAlly` lookup for `acceptWarAllyOffer`, including predicates on `id`, `warId`, `villageId`. */
export const findWarAllyForAcceptWarAllyOffer = (
  client: Pick<DrizzleClient, "query">,
  offer: {
    offerId: string;
    warId: string;
    villageId: string;
    supportVillageId: string;
  },
) =>
  client.query.warAlly.findFirst({
    where: and(
      eq(warAlly.id, offer.offerId),
      eq(warAlly.warId, offer.warId),
      eq(warAlly.villageId, offer.villageId),
      eq(warAlly.supportVillageId, offer.supportVillageId),
    ),
  });

/** Build the `warAlly` deletion for `acceptWarAllyOffer`, using predicates on `id` and `acceptedAt`. */
export const deleteWarAllyForAcceptWarAllyOffer = (
  client: Pick<DrizzleClient, "delete">,
  offer: { offerId: string },
) =>
  client
    .delete(warAlly)
    .where(and(eq(warAlly.id, offer.offerId), isNull(warAlly.acceptedAt)));

/** Execute the database statement for `withdrawWarAlly`. */
export const executeWithdrawnForWithdrawWarAlly = (
  client: Pick<DrizzleClient, "execute">,
  endedAt: Date,
  cooldown: Date,
  warId: string,
  villageId: string,
  userId: string,
) =>
  client.execute(sql`
    UPDATE ${warAlly} wa
    INNER JOIN ${war} w ON ${activeWar.id} = ${membership.warId}
    INNER JOIN ${village} v ON ${withdrawing.id} = ${membership.villageId}
    SET ${membership.endedAt} = ${endedAt}, ${withdrawing.warExhaustionEndedAt} = CASE WHEN ${activeWar.rules} IS NOT NULL THEN DATE_ADD(${endedAt}, INTERVAL (CASE WHEN ${membership.supportVillageId} = ${activeWar.attackerVillageId} THEN ${OBJECTIVE_WAR_ATTACKER_COOLDOWN_DAYS} ELSE ${OBJECTIVE_WAR_DEFENDER_COOLDOWN_DAYS} END) DAY) ELSE ${cooldown} END, ${withdrawing.lastWarEndedAt} = ${endedAt}
    WHERE ${membership.warId} = ${warId} AND ${membership.villageId} = ${villageId}
      AND ${membership.acceptedAt} IS NOT NULL AND ${membership.endedAt} IS NULL
      AND ${activeWar.status} = 'ACTIVE' AND ${activeWar.endedAt} IS NULL AND ${withdrawing.kageId} = ${userId}
  `);

/** Build the `warMercenary` selection for `fetchMercenaryWarId`, including predicates on `userId`, `status`, `endedAt`. */
export const selectWarMercenaryForFetchMercenaryWarId = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ warId: warMercenary.warId })
    .from(warMercenary)
    .innerJoin(war, eq(war.id, warMercenary.warId))
    .where(
      and(
        eq(warMercenary.userId, userId),
        activeWarMercenaryWhere(),
        objectiveWarOpenSql(),
      ),
    );

/** Execute the database statement for `acceptWarMercenary`. */
export const executeRowsForAcceptWarMercenary = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
) =>
  client.execute(sql`UPDATE ${warMercenary} INNER JOIN ${war} ON ${war.id} = ${warMercenary.warId}
    SET ${warMercenary.endedAt} = COALESCE(${war.endedAt}, SYSDATE(3))
    WHERE ${warMercenary.userId} = ${userId} AND ${warMercenary.endedAt} IS NULL AND NOT ${objectiveWarOpenSql()}`);

/** Execute the database statement for `acceptWarMercenary`. */
export const executeResultForAcceptWarMercenary = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  userId: string,
) =>
  client.execute(sql`
      UPDATE ${warMercenary}
      INNER JOIN ${war} ON ${war.id} = ${warMercenary.warId}
      INNER JOIN ${village} ON ${village.id} = ${warMercenary.sideVillageId}
      INNER JOIN ${userData} ON ${userData.userId} = ${warMercenary.userId}
      SET ${village.tokens} = ${village.tokens} - ${warMercenary.tokens},
        ${userData.money} = ${userData.money} + ${warMercenary.tokens} * ${WAR_MERCENARY_RYO_PER_TOKEN},
        ${warMercenary.acceptedAt} = SYSDATE(3)
      WHERE ${warMercenary.id} = ${id} AND ${warMercenary.userId} = ${userId} AND ${warMercenary.acceptedAt} IS NULL AND ${warMercenary.endedAt} IS NULL
        AND ${war.rules} IS NOT NULL AND ${objectiveWarOpenSql()}
        AND ${village.kageId} = ${warMercenary.invitedById} AND ${village.tokens} >= ${warMercenary.tokens}
        AND ${village.id} IN (${war.attackerVillageId}, ${war.defenderVillageId})
        AND NOT EXISTS (SELECT 1 FROM ${war} ${otherWar} WHERE ${otherWar.id} != ${war.id} AND ${otherWar.status} = 'ACTIVE' AND ${otherWar.endedAt} IS NULL AND (${userData.villageId} IN (${otherWar.attackerVillageId}, ${otherWar.defenderVillageId}) OR EXISTS (SELECT 1 FROM ${warAlly} WHERE ${warAlly.warId} = ${otherWar.id} AND ${warAlly.villageId} = ${userData.villageId} AND ${warAlly.acceptedAt} IS NOT NULL AND ${warAlly.endedAt} IS NULL)))
        AND ${userData.isBanned} = FALSE AND ${userData.isAi} = FALSE AND ${userData.status} != 'BATTLE' AND ${userData.warMission} IS NULL
        AND (${userData.villageId} IS NULL OR ${userData.villageId} != ${village.id})
        AND (${userData.villageId} IS NULL OR ${userData.villageId} != IF(${village.id} = ${war.attackerVillageId}, ${war.defenderVillageId}, ${war.attackerVillageId}))
        AND NOT EXISTS (SELECT 1 FROM ${warAlly} WHERE ${warAlly.warId} = ${war.id} AND ${warAlly.villageId} = ${userData.villageId}
          AND ${warAlly.supportVillageId} != ${village.id} AND ${warAlly.acceptedAt} IS NOT NULL AND ${warAlly.endedAt} IS NULL)
    `);

/** Another war the hired player's village fights in, which makes the contract ineligible. */
const otherWar = alias(war, "otherWar");

/** Restrict destination checks for camps and decrypted Cypher sectors to active wars. */
export const listWarForFetchWarCampEntry = (
  client: Pick<DrizzleClient, "query" | "select">,
  destination: number,
) =>
  client.query.war.findMany({
    where: and(
      eq(war.status, "ACTIVE"),
      isNull(war.endedAt),
      or(
        inArray(
          war.id,
          client
            .select({ warId: warCamp.warId })
            .from(warCamp)
            .where(
              and(
                eq(warCamp.sector, destination),
                isNull(warCamp.resolvedAt),
                sql`${warCamp.startsAt} <= SYSDATE(3) AND ${warCamp.endsAt} > SYSDATE(3)`,
              ),
            ),
        ),
        inArray(
          war.id,
          client
            .select({ warId: warCypherHunt.warId })
            .from(warCypherHunt)
            .where(
              and(
                activeCypherHuntSql(),
                or(
                  and(
                    eq(warCypherHunt.attackerSector, destination),
                    isNotNull(warCypherHunt.attackerDecryptedAt),
                  ),
                  and(
                    eq(warCypherHunt.defenderSector, destination),
                    isNotNull(warCypherHunt.defenderDecryptedAt),
                  ),
                  inArray(
                    warCypherHunt.id,
                    client
                      .select({ huntId: warCypherHuntParticipant.huntId })
                      .from(warCypherHuntParticipant)
                      .where(
                        and(
                          eq(warCypherHuntParticipant.sector, destination),
                          isNotNull(warCypherHuntParticipant.decryptedAt),
                        ),
                      ),
                  ),
                ),
              ),
            ),
        ),
      ),
    ),
    with: warEventSideRelations(client),
  });

/**
 * Fetch an active war's standings for administration and settlement.
 * @param client - The database client
 * @param warId - The ID of the war
 * @returns The war
 */
export const fetchActiveWar = async (client: DrizzleClient, warId: string) => {
  return await client.query.war.findFirst({
    where: and(eq(war.id, warId), eq(war.status, "ACTIVE")),
    with: warSummaryRelations(),
  });
};

/** Settlement standings shared by war reads. Only the reset needs the full UTC score history. */
const warParticipantColumns = {
  id: true,
  warId: true,
  villageId: true,
  warHealth: true,
  warHealthMax: true,
  espionage: true,
  eliminatedAt: true,
  penaltyAppliedAt: true,
  placement: true,
} as const;
export type WarParticipantSummary = Pick<
  WarParticipant,
  keyof typeof warParticipantColumns
>;

/** A pending delivery's last scanned user ID is private to the settlement worker. */
const publicWarReceipt = {
  columns: { settlement: false },
  extras: {
    settlement: sql<
      War["settlement"]
    >`JSON_REMOVE(${war.settlement}, '$.notificationCursor')`.as("settlement"),
  },
} as const;

/**
 * Fetch ended wars for a village
 * @param client - The database client
 * @param villageId - The ID of the village
 * @returns The ended wars
 */
export const fetchEndedWars = async (client: DrizzleClient, villageId?: string) => {
  const endedWars = await client.query.war.findMany({
    ...publicWarReceipt,
    where: and(ne(war.status, "ACTIVE"), ne(war.status, "CANCELLED")),
    with: warSummaryRelations(),
    orderBy: [desc(war.endedAt)],
  });
  return endedWars.filter((warRow) => {
    if (villageId) {
      if (warRow.type === "WORLD_WAR") {
        return warRow.participants.some((p) => p.villageId === villageId);
      }
      return isVillageInvolvedInAnyWar([warRow], villageId);
    }
    return true;
  });
};

/** Build the `warMercenary` listing for `getMercenaryOffers`, using predicates on `userId`, `endedAt`, `warId`. */
export const listWarMercenaryForGetMercenaryOffers = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.warMercenary.findMany({
    where: and(
      eq(warMercenary.userId, ctx.userId),
      isNull(warMercenary.endedAt),
      sql`EXISTS (SELECT 1 FROM War w WHERE w.id = ${warMercenary.warId} AND ${objectiveWarOpenSql("w")})`,
    ),
    with: {
      village: { columns: { name: true } },
      war: {
        columns: { id: true },
        with: {
          attackerVillage: { columns: { name: true } },
          defenderVillage: { columns: { name: true } },
        },
      },
    },
  });

/** Build the `war` lookup for `getMercenaries`, using predicates on `id`. */
export const findWarForGetMercenaries = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
) => client.query.war.findFirst({ where: eq(war.id, input.warId) });

/** Build the `warMercenary` listing for `getMercenaries`, using predicates on `warId` and `endedAt`. */
export const listWarMercenaryForGetMercenaries = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
) =>
  client.query.warMercenary.findMany({
    where: and(eq(warMercenary.warId, input.warId), isNull(warMercenary.endedAt)),
    with: { user: { columns: { username: true } } },
  });

/** Build the ID-only lookup for the village led by a user. */
export const findLedVillageId = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.village.findFirst({
    where: eq(village.kageId, userId),
    columns: { id: true },
  });

/** Build the `war` lookup for `inviteMercenary`, using predicates on `id`. */
export const findWarForInviteMercenary = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
) =>
  client.query.war.findFirst({
    where: eq(war.id, input.warId),
    with: { warAllies: { where: activeWarAllyWhere() } },
  });

/** Build the `village` lookup for `inviteMercenary`, using predicates on `kageId`. */
export const findVillageForInviteMercenary = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) => client.query.village.findFirst({ where: eq(village.kageId, ctx.userId) });

/** Build the `warMercenary` listing for `inviteMercenary`, using predicates on `warId` and `endedAt`. */
export const listWarMercenaryForInviteMercenary = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
) =>
  client.query.warMercenary.findMany({
    where: and(eq(warMercenary.warId, input.warId), isNull(warMercenary.endedAt)),
  });

/** Execute the database statement for `inviteMercenary`. */
export const executeSavedForInviteMercenary = (
  client: Pick<DrizzleClient, "execute">,
  input: { userId: string; tokens: number; warId: string },
  ctx: { userId: string },
  slot: number,
  payer: { id: string },
) =>
  client.execute(sql`
        INSERT INTO WarMercenary (id, warId, sideVillageId, userId, invitedById, tokens, slot)
        SELECT ${nanoid()}, w.id, payer.id, ${input.userId}, ${ctx.userId}, ${input.tokens}, ${slot}
        FROM War w INNER JOIN Village payer ON payer.id IN (w.attackerVillageId, w.defenderVillageId)
        WHERE w.id = ${input.warId} AND w.rules IS NOT NULL AND ${objectiveWarOpenSql("w")}
          AND payer.id = ${payer.id} AND payer.kageId = ${ctx.userId} AND payer.tokens >= ${input.tokens}
      `);

/** Execute the database statement for `leaveMercenary`. */
export const executeSavedForLeaveMercenary = (
  client: Pick<DrizzleClient, "execute">,
  input: { contractId: string },
  ctx: { userId: string },
) =>
  client.execute(sql`
      UPDATE WarMercenary m INNER JOIN Village v ON v.id = m.sideVillageId
      INNER JOIN UserData participant ON participant.userId = m.userId
      SET m.endedAt = SYSDATE(3), participant.warMission = CASE
        WHEN m.acceptedAt IS NOT NULL
          AND JSON_UNQUOTE(JSON_EXTRACT(participant.warMission, '$.warId')) = m.warId
          AND JSON_UNQUOTE(JSON_EXTRACT(participant.warMission, '$.sideVillageId')) = m.sideVillageId
        THEN NULL ELSE participant.warMission END
      WHERE m.id = ${input.contractId} AND m.endedAt IS NULL
        AND (m.userId = ${ctx.userId} OR v.kageId = ${ctx.userId})
    `);

/** Build the `gameSetting` insert for `setRules`, updating duplicate keys. */
export const insertGameSettingForSetRules = (
  client: Pick<DrizzleClient, "insert">,
  input: import("@/validators/war").WarRules,
) =>
  client
    .insert(gameSetting)
    .values(
      Object.entries(input)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => ({
          id: `OBJECTIVE_WAR_${key}`,
          name: `OBJECTIVE_WAR_${key}`,
          value: typeof value === "boolean" ? Number(value) : (value as number),
          time: new Date(),
        })),
    )
    .onDuplicateKeyUpdate({
      set: { value: sql`VALUES(value)`, time: sql`VALUES(time)` },
    });

/** Build the `war` lookup for `getObjectiveWarInfo`, using predicates on `id`. */
export const findWarForGetObjectiveWarInfo = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
  day: string,
) =>
  client.query.war.findFirst({
    ...publicWarReceipt,
    where: eq(war.id, input.warId),
    with: {
      warAllies: warSideRelations().warAllies,
      warMercenaries: {
        where: isNotNull(warMercenary.acceptedAt),
        columns: { userId: true, sideVillageId: true, endedAt: true },
      },
      warCamps: { where: isNull(warCamp.resolvedAt), with: { scores: true } },
      warObjectives: true,
      attackerVillage: { columns: { name: true, sector: true } },
      defenderVillage: { columns: { name: true, sector: true } },
      winnerVillage: { columns: { id: true, name: true } },
      participants: {
        columns: warParticipantColumns,
        extras: { killsToday: worldWarDayKills(day).as("killsToday") },
        with: {
          village: { columns: { id: true, name: true, sector: true, type: true } },
        },
      },
    },
  });

/** Join at most one completed prerequisite per mission on the viewer's unique user/quest key. */
export const listQuestForGetObjectiveWarInfo = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({
      mission: quest,
      prerequisite: {
        id: questHistory.id,
        questId: questHistory.questId,
        completed: questHistory.completed,
      },
    })
    .from(quest)
    .leftJoin(
      questHistory,
      and(
        eq(questHistory.userId, userId),
        eq(questHistory.questId, quest.prerequisiteQuestId),
        eq(questHistory.completed, 1),
      ),
    )
    .where(and(eq(quest.questType, "war"), eq(quest.hidden, false)));

/** Build the current `warCypherHunt` listing for `getObjectiveWarInfo` (unresolved or active window). */
export const listWarCypherHuntForGetObjectiveWarInfo = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
) =>
  client.query.warCypherHunt.findMany({
    where: and(
      eq(warCypherHunt.warId, input.warId),
      or(isNull(warCypherHunt.resolvedAt), sql`${warCypherHunt.endsAt} > SYSDATE(3)`),
    ),
    with: { participants: true },
    orderBy: [desc(warCypherHunt.startsAt)],
    limit: 2,
  });

/** Load the Cypher Hunt and the sides eligible to act on it. */
export const findWarCypherHuntById = (
  client: Pick<DrizzleClient, "query" | "select">,
  huntId: string,
) =>
  client.query.warCypherHunt.findFirst({
    where: eq(warCypherHunt.id, huntId),
    with: {
      participants: true,
      war: { with: warEventSideRelations(client) },
    },
  });

/** Load one side’s groups for the concurrent limit, including claims and battles. */
export const listCypherQueuesForSide = (
  client: Pick<DrizzleClient, "query">,
  huntIds: string[],
  sideVillageId: string,
) =>
  huntIds.length === 0
    ? Promise.resolve([])
    : client.query.mpvpBattleQueue.findMany({
        where: and(
          eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
          inArray(mpvpBattleQueue.attackerEntityId, huntIds),
          eq(mpvpBattleQueue.defenderEntityId, sideVillageId),
        ),
        columns: {
          id: true,
          battleId: true,
          raidClaimedAt: true,
          attackerEntityId: true,
          createdAt: true,
          raidMaxPlayers: true,
        },
        with: {
          queue: {
            columns: { userId: true },
            with: { user: { columns: { username: true, status: true } } },
            orderBy: [asc(mpvpBattleUser.slot)],
          },
        },
        orderBy: [asc(mpvpBattleQueue.createdAt)],
      });

/** Check the launcher before claiming a group. Combat loads the roster at initiation. */
export const findCypherBattleActor = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: { isBanned: true },
    where: eq(userData.userId, userId),
  });

/** Lookup a Cypher Hunt lobby queue and its members for battle start. */
export const findCypherQueueForStartBattle = (
  client: Pick<DrizzleClient, "query">,
  teamId: string,
) =>
  client.query.mpvpBattleQueue.findFirst({
    where: and(
      eq(mpvpBattleQueue.id, teamId),
      eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
    ),
    with: { queue: { orderBy: [asc(mpvpBattleUser.slot)] } },
  });

/** Revalidate every seat after the group claim has closed admission to new members. */
export const listCypherQueueMembers = (
  client: Pick<DrizzleClient, "select">,
  teamId: string,
  warId: string,
  side: string,
) =>
  client
    .select({
      id: mpvpBattleUser.id,
      userId: mpvpBattleUser.userId,
      isEligible: sql`IF(${warMembershipGuard(warId, side)}, 1, 0)`.mapWith(Number),
    })
    .from(mpvpBattleUser)
    .leftJoin(userData, eq(userData.userId, mpvpBattleUser.userId))
    .where(eq(mpvpBattleUser.clanBattleId, teamId));

/** Atomically transition a ready user in the boss sector to QUEUED with no other reservations. */
export const updateUserDataToQueuedForCypher = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  sectorNum: number,
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({ ...readiness?.set, status: "QUEUED" })
    .where(
      and(
        eq(userData.userId, userId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        eq(userData.isBanned, false),
        eq(userData.sector, sectorNum),
        isNull(userData.battleId),
        withoutActivityReservation(),
      ),
    );

/** Hold off resolution and elimination during admission. Only group creation serializes the cap check. */
export const openCypherHunt = (
  huntId: string,
  sideVillageId?: string,
  strength: "share" | "update" = "share",
) => sql`EXISTS (
  SELECT 1 FROM ${warCypherHunt}
  INNER JOIN ${war} ON ${war.id} = ${warCypherHunt.warId}
  WHERE ${warCypherHunt.id} = ${huntId}
    AND ${activeCypherHuntSql()}
    AND ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
    AND ${objectiveWarCombatGuard("event")}
    ${
      sideVillageId === undefined
        ? sql``
        : sql`AND (${war.type} != 'WORLD_WAR' OR EXISTS (
            SELECT 1 FROM ${warParticipant}
            WHERE ${warParticipant.warId} = ${war.id}
              AND ${warParticipant.villageId} = ${sideVillageId}
              AND ${livingWorldWarParticipantWhere()}
            FOR SHARE
          ))`
    }
  ${strength === "update" ? sql`FOR UPDATE` : sql`FOR SHARE`}
)`;

/** Recheck the hunt after releasing a failed lobby claim. */
export const selectOpenCypherHunt = (
  client: Pick<DrizzleClient, "select">,
  huntId: string,
) =>
  client
    .select({ id: warCypherHunt.id })
    .from(warCypherHunt)
    .where(and(eq(warCypherHunt.id, huntId), openCypherHunt(huntId)));

/** Create a new Cypher Hunt group lobby while enforcing the per-side concurrent team cap. */
export const executeCreateCypherQueue = (
  client: Pick<DrizzleClient, "execute">,
  teamId: string,
  huntId: string,
  sideVillageId: string,
  sectorNum: number,
  maxPlayers: number,
  maxConcurrentTeams: number,
) =>
  client.execute(sql`
    INSERT INTO ${mpvpBattleQueue} (id, battleType, attackerEntityId, defenderEntityId, sector, raidMaxPlayers)
    SELECT ${teamId}, 'CYPHER_HUNT', ${huntId}, ${sideVillageId}, ${sectorNum}, ${maxPlayers}
    FROM (SELECT 1) AS dummy
    WHERE ${openCypherHunt(huntId, sideVillageId, "update")} AND (
      SELECT COUNT(*)
      FROM ${mpvpBattleQueue} AS mq
      WHERE mq.battleType = 'CYPHER_HUNT'
        AND mq.attackerEntityId = ${huntId}
        AND mq.defenderEntityId = ${sideVillageId}
        FOR UPDATE
    ) < ${maxConcurrentTeams}
  `);

/** List open lobbies and timed-out launches for resolved or expired hunts. */
export const listRecoverableCypherQueuesForHunts = (
  client: Pick<DrizzleClient, "query">,
  huntIds: string[],
) =>
  client.query.mpvpBattleQueue.findMany({
    where: and(
      recoverableCypherQueue(),
      inArray(mpvpBattleQueue.attackerEntityId, huntIds),
    ),
    columns: { id: true, battleId: true },
  });

/** Admission can commit before the launcher publishes the battle ID on the queue. */
export const releaseStaleCypherClaims = (
  client: Pick<DrizzleClient, "update" | "select">,
  queueIds: string[],
) =>
  client
    .update(mpvpBattleQueue)
    .set({ battleId: null, raidClaimedAt: null })
    .where(
      and(
        inArray(mpvpBattleQueue.id, queueIds),
        eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
        staleBattleClaim(),
        notExists(
          client
            .select({ id: mpvpBattleUser.id })
            .from(mpvpBattleUser)
            .innerJoin(userData, eq(userData.userId, mpvpBattleUser.userId))
            .where(
              and(
                eq(mpvpBattleUser.clanBattleId, mpvpBattleQueue.id),
                or(eq(userData.status, "BATTLE"), isNotNull(userData.battleId)),
              ),
            )
            .for("share"),
        ),
      ),
    );

/** Restrict each Cypher Hunt cleanup write to the same unclaimed queues. */
export const cypherHuntQueueMatch = (huntIds: string[], queueIds: string[]) =>
  and(
    eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
    inArray(mpvpBattleQueue.attackerEntityId, huntIds),
    inArray(mpvpBattleQueue.id, queueIds),
    isNull(mpvpBattleQueue.battleId),
  );

/** Active memberships and hunt participants are unique per viewer, yielding one notice per hunt. */
export const listWarCypherHuntForNotices = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select({
      id: warCypherHunt.id,
      endsAt: warCypherHunt.endsAt,
      warType: war.type,
      attackerVillageId: war.attackerVillageId,
      defenderVillageId: war.defenderVillageId,
      rules: war.rules,
      userVillageId: userData.villageId,
      mercenarySideVillageId: warMercenary.sideVillageId,
      allySupportVillageId: warAlly.supportVillageId,
      attacker: {
        progress: warCypherHunt.attackerProgress,
        sector: warCypherHunt.attackerSector,
        decryptedAt: warCypherHunt.attackerDecryptedAt,
      },
      defender: {
        progress: warCypherHunt.defenderProgress,
        sector: warCypherHunt.defenderSector,
        decryptedAt: warCypherHunt.defenderDecryptedAt,
      },
      participant: {
        progress: warCypherHuntParticipant.progress,
        sector: warCypherHuntParticipant.sector,
        decryptedAt: warCypherHuntParticipant.decryptedAt,
      },
    })
    .from(warCypherHunt)
    .innerJoin(war, eq(war.id, warCypherHunt.warId))
    .innerJoin(userData, eq(userData.userId, ctx.userId))
    .leftJoin(
      warMercenary,
      and(
        eq(warMercenary.warId, war.id),
        eq(warMercenary.userId, ctx.userId),
        activeWarMercenaryWhere(),
      ),
    )
    .leftJoin(
      warAlly,
      and(
        eq(warAlly.warId, war.id),
        eq(warAlly.villageId, userData.villageId),
        activeWarAllyWhere(),
      ),
    )
    .leftJoin(
      warParticipant,
      and(
        eq(warParticipant.warId, war.id),
        eq(warParticipant.villageId, userData.villageId),
        livingWorldWarParticipantWhere(),
      ),
    )
    .leftJoin(
      warCypherHuntParticipant,
      and(
        eq(warCypherHuntParticipant.huntId, warCypherHunt.id),
        eq(warCypherHuntParticipant.villageId, warParticipant.villageId),
      ),
    )
    .where(
      and(
        isNull(war.endedAt),
        notExclusiveMercenaryElsewhere(ctx.userId, war.id),
        objectiveWarActiveSql("War", "event"),
        activeCypherHuntSql(),
        or(
          eq(war.attackerVillageId, userData.villageId),
          eq(war.defenderVillageId, userData.villageId),
          isNotNull(warMercenary.id),
          isNotNull(warAlly.id),
          isNotNull(warParticipant.id),
        ),
      ),
    );

/** Build the `warContribution` selection for `getObjectiveWarInfo`, using predicates on `warId`. */
export const selectWarContributionForGetObjectiveWarInfo = (
  client: Pick<DrizzleClient, "select">,
  input: { warId: string },
) =>
  client
    .select({
      userId: warContribution.userId,
      username: userData.username,
      damage: warContribution.damage,
      recovery: warContribution.recovery,
      convertedAt: warContribution.convertedAt,
      expiredAt: warContribution.expiredAt,
    })
    .from(warContribution)
    .leftJoin(userData, eq(userData.userId, warContribution.userId))
    .where(eq(warContribution.warId, input.warId));

/** Membership and leadership fields used to decide which war objectives the viewer can see. */
export const warViewer = {
  columns: { userId: true, villageId: true, isElder: true },
  with: {
    village: { columns: { id: true, kageId: true, type: true } },
    clan: { columns: { coLeader1: true, coLeader2: true, coLeader3: true } },
  },
} as const;

/** Read the viewer and their leadership permissions from the same membership snapshot. */
export const findWarViewer = (client: Pick<DrizzleClient, "query">, userId: string) =>
  client.query.userData.findFirst({
    ...warViewer,
    where: eq(userData.userId, userId),
  });

/** The objective panel checks mission eligibility and mercenary assignments across wars. */
export const findObjectiveWarViewer = (
  client: Pick<DrizzleClient, "query" | "select">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: {
      ...warViewer.columns,
      ...questAvailabilityUserColumns,
      warMission: true,
    },
    extras: {
      mercenaryWarId: sql<
        string | null
      >`${selectWarMercenaryForFetchMercenaryWarId(client, userId)}`.as(
        "mercenaryWarId",
      ),
    },
    with: warViewer.with,
    where: eq(userData.userId, userId),
  });

/** Group each side of the combat record before joining names, including deleted players. */
export const selectWarCombatContributions = (
  client: Pick<DrizzleClient, "select">,
  input: { warId: string },
) => {
  const counts = (role: "killer" | "victim") => {
    const userId = role === "killer" ? warKill.killerId : warKill.victimId;
    return client
      .select({
        userId,
        kills: (role === "killer" ? count() : sql<number>`0`).as("kills"),
        losses: (role === "victim" ? count() : sql<number>`0`).as("losses"),
      })
      .from(warKill)
      .where(eq(warKill.warId, input.warId))
      .groupBy(userId);
  };
  const records = counts("killer").unionAll(counts("victim")).as("records");
  return client
    .select({
      userId: records.userId,
      username: userData.username,
      kills: sql<number>`SUM(${records.kills})`.mapWith(Number),
      losses: sql<number>`SUM(${records.losses})`.mapWith(Number),
    })
    .from(records)
    .leftJoin(userData, eq(userData.userId, records.userId))
    .groupBy(records.userId, userData.username);
};

/** Build the `warMercenary` listing of every contract a war ever accepted, selecting `userId`. */
export const listAcceptedWarMercenaries = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
) =>
  client.query.warMercenary.findMany({
    columns: { userId: true },
    where: and(eq(warMercenary.warId, input.warId), isNotNull(warMercenary.acceptedAt)),
  });

/** Resolve the player's sector inside the war read so it can run alongside the profile read. */
const warMissionSector = (client: Pick<DrizzleClient, "select">, userId: string) =>
  client
    .select({ sector: userData.sector })
    .from(userData)
    .where(eq(userData.userId, userId));

/** Load the mission's sides, enemy home sectors and the local World War shrine. */
export const findWarForStartWarMission = (
  client: Pick<DrizzleClient, "query" | "select">,
  input: { warId: string },
  userId: string,
) =>
  client.query.war.findFirst({
    where: eq(war.id, input.warId),
    with: {
      ...warMissionWarRelations(warMissionSector(client, userId)),
      attackerVillage: { columns: { sector: true } },
      defenderVillage: { columns: { sector: true } },
    },
  });

/** Build the `userData` update for `startWarMission`, including predicates on `userId`, `status`, `warMission`. */
export const updateUserDataForStartWarMission = (
  client: Pick<DrizzleClient, "update">,
  attempt: WarMissionAttempt,
  ctx: { userId: string },
  user: { villageId: null | string; sector: number },
  activeWar: { id: string },
  side: string,
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      warMission: attempt,
      // Retain the cancellation time so an arena recovery cooldown cannot be reset.
      immunityUntil: sql`NOW(3)`,
      bracketImmunityLiftedUntil: liftBracketImmunitySql(),
      warParticipantUntil: extendWarParticipantSql(),
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        isNull(userData.warMission),
        user.villageId
          ? eq(userData.villageId, user.villageId)
          : isNull(userData.villageId),
        eq(userData.sector, user.sector),
        eq(userData.isBanned, false),
        sql`EXISTS (SELECT 1 FROM War currentWar WHERE currentWar.id = ${activeWar.id}
              AND ${objectiveWarActiveSql("currentWar")}
              AND ${warMembershipGuard(activeWar.id, side, ctx.userId)} FOR SHARE)`,
      ),
    );

/** Resolve the validated attempt's war and sector if the parallel read missed it. */
export const findWarForCompleteWarMission = (
  client: Pick<DrizzleClient, "query">,
  attempt: Pick<WarMissionAttempt, "warId" | "sector">,
) =>
  client.query.war.findFirst({
    where: eq(war.id, attempt.warId),
    with: warMissionWarRelations(attempt.sector),
  });

/**
 * Resolve the stored mission's war and local shrine alongside the player read.
 * A replacement in the same war can target another sector, so match the attempt too.
 */
export const findWarForUserWarMission = (
  client: DrizzleClient,
  userId: string,
  attemptId: string,
) =>
  client.query.war.findFirst({
    where: inArray(
      war.id,
      client
        .select({
          warId: sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${userData.warMission}, '$.warId'))`,
        })
        .from(userData)
        .where(
          and(
            eq(userData.userId, userId),
            sql`JSON_UNQUOTE(JSON_EXTRACT(${userData.warMission}, '$.id')) = ${attemptId}`,
          ),
        ),
    ),
    with: warMissionWarRelations(warMissionSector(client, userId)),
  });

/** World War settles sabotage by sector. Two-sided wars keep their full objectiveState indices. */
const warMissionWarRelations = (shrineSector: number | SQLWrapper) => {
  const sides = warSideRelations();
  return {
    ...sides,
    participants: {
      ...sides.participants,
      with: { village: { columns: { sector: true } } },
    },
    warObjectives: { where: eq(warObjective.sector, shrineSector) },
  } as const;
};

/**
 * Build the `userData` update for `claim`, setting `warMission`, including predicates
 * on `userId`, `status`, `villageId`.
 */
export const updateUserDataForClaim = (
  client: Pick<DrizzleClient, "update">,
  user: { userId: string },
  attempt: {
    villageId: null | string;
    sector: number;
    id: string;
    endsAt: string;
    sideVillageId: string;
  },
  activeWar: { id: string },
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      warMission: null,
    })
    .where(
      and(
        eq(userData.userId, user.userId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        attempt.villageId
          ? eq(userData.villageId, attempt.villageId)
          : isNull(userData.villageId),
        eq(userData.sector, attempt.sector),
        sql`JSON_UNQUOTE(JSON_EXTRACT(${userData.warMission}, '$.id')) = ${attempt.id}`,
        sql`SYSDATE(3) >= ${new Date(attempt.endsAt)}`,
        warMembershipGuard(activeWar.id, attempt.sideVillageId, ctx.userId),
      ),
    );

/**
 * Build the `userData` update for `cancelWarMission`, setting `warMission`, using
 * predicates on `userId` and `warMission`.
 */
export const updateUserDataForCancelWarMission = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  input: { attemptId: string },
) =>
  client
    .update(userData)
    .set({ warMission: null })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        sql`JSON_UNQUOTE(JSON_EXTRACT(${userData.warMission}, '$.id')) = ${input.attemptId}`,
      ),
    );

/** Load the camp and the sides eligible to attack it. */
export const findWarCampForAttackWarCamp = (
  client: Pick<DrizzleClient, "query" | "select">,
  input: { campId: string },
) =>
  client.query.warCamp.findFirst({
    where: eq(warCamp.id, input.campId),
    with: { war: { with: warEventSideRelations(client) } },
  });

/** Build the `warCamp` selection for `getWarCampNotices`, including predicates on `endedAt`, `id`, `status`. */
export const selectWarCampForGetWarCampNotices = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select({
      id: warCamp.id,
      sector: warCamp.sector,
      endsAt: warCamp.endsAt,
      warType: war.type,
    })
    .from(warCamp)
    .innerJoin(war, eq(war.id, warCamp.warId))
    .innerJoin(userData, eq(userData.userId, ctx.userId))
    .where(
      and(
        isNull(war.endedAt),
        notExclusiveMercenaryElsewhere(ctx.userId, war.id),
        objectiveWarActiveSql("War", "event"),
        isNull(warCamp.resolvedAt),
        sql`${warCamp.startsAt} <= SYSDATE(3) AND ${warCamp.endsAt} > SYSDATE(3)`,
        or(
          eq(war.attackerVillageId, userData.villageId),
          eq(war.defenderVillageId, userData.villageId),
          exists(
            client
              .select({ id: warParticipant.id })
              .from(warParticipant)
              .where(
                and(
                  eq(warParticipant.warId, war.id),
                  eq(warParticipant.villageId, userData.villageId),
                  livingWorldWarParticipantWhere(),
                ),
              ),
          ),
          exists(
            client
              .select({ id: warMercenary.id })
              .from(warMercenary)
              .where(
                and(
                  eq(warMercenary.warId, war.id),
                  eq(warMercenary.userId, ctx.userId),
                  activeWarMercenaryWhere(),
                ),
              ),
          ),
          exists(
            client
              .select({ id: warAlly.id })
              .from(warAlly)
              .where(
                and(
                  eq(warAlly.warId, war.id),
                  eq(warAlly.villageId, userData.villageId),
                  activeWarAllyWhere(),
                ),
              ),
          ),
        ),
      ),
    );

/**
 * Build the `warContribution` selection for `getWarPointClaims`, including predicates
 * on `userId`, `damage`, `convertedAt`.
 */
export const selectWarContributionForGetWarPointClaims = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select({
      warId: warContribution.warId,
      points: warContribution.damage,
      endedAt: war.endedAt,
    })
    .from(warContribution)
    .innerJoin(war, eq(war.id, warContribution.warId))
    .where(
      and(
        eq(warContribution.userId, ctx.userId),
        gt(warContribution.damage, 0),
        isNull(warContribution.convertedAt),
        isNull(warContribution.expiredAt),
        sql`${war.endedAt} IS NOT NULL AND DATE_ADD(${war.endedAt}, INTERVAL ${WAR_POINT_CONVERSION_DAYS} DAY) > SYSDATE(3)`,
      ),
    );

/** Execute the database statement for `convertWarPoints`. */
export const executeSavedForConvertWarPoints = (
  client: Pick<DrizzleClient, "execute">,
  input: { warId: string },
  ctx: { userId: string },
) =>
  client.execute(sql`
      UPDATE ${warContribution} INNER JOIN ${war} ON ${war.id} = ${warContribution.warId}
      INNER JOIN ${userData} ON ${userData.userId} = ${warContribution.userId}
      SET ${userData.villagePrestige} = ${userData.villagePrestige} + ${warContribution.damage} * ${WAR_POINT_PRESTIGE_RATE},
        ${warContribution.convertedAt} = SYSDATE(3)
      WHERE ${warContribution.warId} = ${input.warId} AND ${warContribution.userId} = ${ctx.userId}
        AND ${warContribution.damage} > 0 AND ${warContribution.convertedAt} IS NULL AND ${warContribution.expiredAt} IS NULL
        AND ${war.endedAt} IS NOT NULL AND DATE_ADD(${war.endedAt}, INTERVAL ${WAR_POINT_CONVERSION_DAYS} DAY) > SYSDATE(3)
    `);

/** Build the `war` deletion for `adminEndWar`, using predicates on `id`. */
export const deleteWarForAdminEndWar = (
  client: Pick<DrizzleClient, "delete">,
  input: { warId: string },
) => client.delete(war).where(eq(war.id, input.warId));

/** Build the `warKill` deletion for `adminEndWar`, using predicates on `warId`. */
export const deleteWarKillForAdminEndWar = (
  client: Pick<DrizzleClient, "delete">,
  input: { warId: string },
) => client.delete(warKill).where(eq(warKill.warId, input.warId));

/** Build the `warAlly` deletion for `adminEndWar`, using predicates on `warId`. */
export const deleteWarAllyForAdminEndWar = (
  client: Pick<DrizzleClient, "delete">,
  input: { warId: string },
) => client.delete(warAlly).where(eq(warAlly.warId, input.warId));

/** Build the `actionLog` insert for `adminEndWar`. */
export const insertActionLogForAdminEndWar = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  activeWar: { attackerVillage: { name: string }; defenderVillage: { name: string } },
  input: { warId: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "war",
    changes: [
      `Ended war between ${activeWar.attackerVillage?.name ?? "Unknown"} and ${activeWar.defenderVillage?.name ?? "Unknown"}`,
    ],
    relatedId: input.warId,
    relatedMsg: `Ended war`,
    relatedImage: IMG_AVATAR_DEFAULT,
  });

/** Build the `notification` insert for `declareSectorWar`. */
export const insertNotificationForDeclareSectorWar = (
  client: Pick<DrizzleClient, "insert">,
  user: { userId: string },
  attackerVillage: { name: string },
  input: { sectorId: number },
  invitationWarId: string,
) =>
  client.insert(notification).values({
    userId: user.userId,
    invitationWarId,
    content: `${attackerVillage?.name} has declared a sector war in sector ${input.sectorId}`,
  });

/** Deliver an announcement to all members of the participating villages. */
export const incrementUnreadNotificationsForVillages = (
  client: Pick<DrizzleClient, "update">,
  notificationId: number,
  villageIds: string[],
  range?: WarAnnouncementRange,
) =>
  client
    .update(userData)
    .set(announcementDeliverySet(notificationId))
    .where(warAnnouncementRecipients(villageIds.filter(Boolean), range));

/**
 * Build the `villageElderVote` lookup for `declareVillageWarOrRaid`, selecting only
 * `endsAt`, including predicates on `villageId`, `type`, `status`.
 */
export const findVillageElderVoteForDeclareVillageWarOrRaid = (
  client: Pick<DrizzleClient, "query">,
  input: { userVillageId: string },
) =>
  client.query.villageElderVote.findFirst({
    columns: { endsAt: true },
    where: and(
      eq(villageElderVote.villageId, input.userVillageId),
      eq(villageElderVote.type, "WAR_DECLARATION"),
      eq(villageElderVote.status, "REJECTED"),
      gte(
        villageElderVote.endsAt,
        secondsFromNow(-WAR_DECLARATION_COOLDOWN_HOURS * 3600),
      ),
    ),
    orderBy: desc(villageElderVote.endsAt),
  });

/**
 * Build the `villageElderVote` lookup for `declareVillageWarOrRaid`, selecting only
 * `id`, using predicates on `villageId`, `type`, `status`.
 */
export const findVillageElderVoteForDeclareVillageWarOrRaid2 = (
  client: Pick<DrizzleClient, "query">,
  input: { userVillageId: string },
) =>
  client.query.villageElderVote.findFirst({
    columns: { id: true },
    where: and(
      eq(villageElderVote.villageId, input.userVillageId),
      eq(villageElderVote.type, "WAR_DECLARATION"),
      eq(villageElderVote.status, "PENDING"),
    ),
  });

/**
 * Build the `userData` listing for `declareVillageWarOrRaid`, selecting only `userId`,
 * using predicates on `villageId`, `rank`, `isAi`.
 */
export const listUserDataForDeclareVillageWarOrRaid = (
  client: Pick<DrizzleClient, "query">,
  input: { userVillageId: string },
) =>
  client.query.userData.findMany({
    columns: { userId: true },
    where: and(
      eq(userData.villageId, input.userVillageId),
      eq(userData.isElder, true),
      eq(userData.isAi, false),
    ),
  });

/** Submit a declaration vote only when no World War is active. */
export const insertVillageElderVoteForDeclareVillageWarOrRaid = (
  client: Pick<DrizzleClient, "execute" | "select">,
  voteId: string,
  user: { villageId: string; userId: string },
  input: { targetVillageId: string },
  warType: "VILLAGE_WAR" | "WAR_RAID",
  structure: { route: string },
  endsAt: Date,
) =>
  insertValuesWhere(
    client,
    villageElderVote,
    {
      id: voteId,
      villageId: user.villageId,
      type: "WAR_DECLARATION",
      initiatedByUserId: user.userId,
      targetId: input.targetVillageId,
      warType,
      targetStructureRoute: structure.route,
      status: "PENDING",
      endsAt,
    },
    villageNotFrozenByWorldWar(client, user.villageId),
  );

/** Build the `notification` insert for `declareVillageWarOrRaid`: one feed row authored by the Kage. */
export const insertNotificationForDeclareVillageWarOrRaid = (
  client: Pick<DrizzleClient, "insert">,
  user: { userId: string },
  content: string,
  expiresAt: Date,
) => client.insert(notification).values({ userId: user.userId, content, expiresAt });

/** Build the `warKill` listing for `getWarKills`, using predicates on `warId`. */
export const listWarKillForGetWarKills = (
  client: Pick<DrizzleClient, "query">,
  input: { warId: string },
) =>
  client.query.warKill.findMany({
    where: eq(warKill.warId, input.warId),
    with: {
      killer: { columns: { userId: true, avatar: true, username: true } },
      victim: { columns: { userId: true, avatar: true, username: true } },
      killerVillage: { columns: { id: true, name: true } },
      victimVillage: { columns: { id: true, name: true } },
    },
    orderBy: [desc(warKill.killedAt)],
  });

/** Build the `warKill` selection for `getWarKillStats`, using predicates on `warId`. */
export const selectWarKillForGetWarKillStats = (
  client: Pick<DrizzleClient, "select">,
  aggregate: SQL<number>,
  input: { warId: string },
) =>
  client
    .select({
      killerId: warKill.killerId,
      killerUsername: userData.username,
      villageId: userData.villageId,
      villageName: village.name,
      killerAvatar: userData.avatar,
      count: aggregate,
    })
    .from(warKill)
    .leftJoin(userData, eq(warKill.killerId, userData.userId))
    .leftJoin(village, eq(userData.villageId, village.id))
    .where(eq(warKill.warId, input.warId))
    .groupBy(warKill.killerId)
    .orderBy(desc(aggregate));

/** Build the `userData` selection for `cancelWarDeclaration`, using predicates on `villageId` and `rank`. */
export const selectUserDataForCancelWarDeclaration = (
  client: Pick<DrizzleClient, "select">,
  input: { userVillageId: string },
) =>
  client
    .select({ userId: userData.userId })
    .from(userData)
    .where(
      and(eq(userData.villageId, input.userVillageId), eq(userData.isElder, true)),
    );

/**
 * Build the `villageElderVote` update for `cancelWarDeclaration`, setting `status` and
 * `endsAt`, using predicates on `id` and `status`.
 */
export const updateVillageElderVoteForCancelWarDeclaration = (
  client: Pick<DrizzleClient, "update">,
  input: { voteId: string },
) =>
  client
    .update(villageElderVote)
    .set({ status: "REJECTED", endsAt: new Date() })
    .where(
      and(
        eq(villageElderVote.id, input.voteId),
        eq(villageElderVote.status, "PENDING"),
      ),
    );

/** Build the `notification` insert for `cancelWarDeclaration`: one feed row authored by the Kage. */
export const insertNotificationForCancelWarDeclaration = (
  client: Pick<DrizzleClient, "insert">,
  user: { userId: string; username: string },
) =>
  client.insert(notification).values({
    userId: user.userId,
    content: `${user.username} has cancelled the war declaration. No war will be started.`,
  });

/** Build the `userData` selection for `voteOnWarDeclaration`, using predicates on `villageId`, `rank`, `isAi`. */
export const selectUserDataForVoteOnWarDeclaration = (
  client: Pick<DrizzleClient, "select">,
  input: { userVillageId: string },
) =>
  client
    .select({ count: count() })
    .from(userData)
    .where(
      and(
        eq(userData.villageId, input.userVillageId),
        eq(userData.isElder, true),
        eq(userData.isAi, false),
      ),
    );

/** Build the `village` lookup for `voteOnWarDeclaration`, selecting only `name` and `kageId`, using predicates on `id`. */
export const findVillageForVoteOnWarDeclaration = (
  client: Pick<DrizzleClient, "query">,
  voteRecord: { targetId: string },
) =>
  client.query.village.findFirst({
    columns: { name: true, kageId: true },
    where: eq(village.id, voteRecord.targetId),
  });

/** Build the `village` lookup for `voteOnWarDeclaration`, selecting only `name`, using predicates on `id`. */
export const findVillageForVoteOnWarDeclaration2 = (
  client: Pick<DrizzleClient, "query">,
  voteRecord: { targetId: string },
) =>
  client.query.village.findFirst({
    columns: { name: true },
    where: eq(village.id, voteRecord.targetId),
  });

export type ShrineTarget = number | { shrineBattleId: string };

/** Load active and settling wars, resolving the lobby's objective in the same statement. */
export const listWarForFetchActiveWars = (
  client: Pick<DrizzleClient, "query" | "select">,
  isSummary = false,
  shrine?: ShrineTarget,
) => {
  const shrineSector =
    typeof shrine === "object"
      ? client
          .select({ sector: mpvpBattleQueue.sector })
          .from(mpvpBattleQueue)
          .where(eq(mpvpBattleQueue.id, shrine.shrineBattleId))
      : shrine;
  return client.query.war.findMany({
    where: or(eq(war.status, "ACTIVE"), eq(war.settlementPending, true)),
    with: activeWarRelations(isSummary, shrineSector),
  });
};

/** Build the count of non-AI clan members belonging to a village. */
export const selectClanMemberCountForVillage = (
  client: Pick<DrizzleClient, "select">,
  villageId: string,
) =>
  client
    .select({ count: count() })
    .from(userData)
    .innerJoin(clan, eq(clan.id, userData.clanId))
    .where(and(eq(clan.villageId, villageId), eq(userData.isAi, false)));

/** Build the `userData` selection for `getVillageMemberCount`, using predicates on `villageId`. */
export const selectUserDataForGetVillageMemberCount2 = (
  client: Pick<DrizzleClient, "select">,
  villageId: string,
) =>
  client
    .select({ count: count() })
    .from(userData)
    .where(eq(userData.villageId, villageId));

/** Build the `village` selection for `getVillageMemberCount`, using predicates on `id`. */
export const selectVillageForGetVillageMemberCount = (
  client: Pick<DrizzleClient, "select">,
  factionMembers: ReturnType<typeof selectClanMemberCountForVillage>,
  residents: ReturnType<typeof selectUserDataForGetVillageMemberCount2>,
  villageId: string,
) =>
  client
    .select({
      count:
        sql`CASE WHEN ${village.type} IN ('HIDEOUT', 'STRONGHOLD') THEN (${factionMembers}) ELSE (${residents}) END`.mapWith(
          Number,
        ),
    })
    .from(village)
    .where(eq(village.id, villageId));

/** Load the schedules for replay before choosing any new camp or hunt locations. */
export const listActiveWarsWithRules = (client: Pick<DrizzleClient, "query">) =>
  client.query.war.findMany({
    where: and(eq(war.status, "ACTIVE"), isNotNull(war.rules)),
  });

/** Event placement and admission can precede the next disbandment sweep. */
const worldWarEventParticipants = (client: Pick<DrizzleClient, "select">) =>
  ({
    where: (participant: Pick<typeof warParticipant, "villageId">) =>
      villageExists(client, participant.villageId),
    columns: { villageId: true, warHealth: true, eliminatedAt: true },
  }) as const;

/** Sector entry, camp attacks and Cypher admission use the same surviving sides. */
const warEventSideRelations = (client: Pick<DrizzleClient, "select">) => ({
  ...warSideRelations(),
  participants: worldWarEventParticipants(client),
});

/** Place due events using the settlements and shrine locations left after replay. */
export const listWorldWarsForEventPlacement = (
  client: Pick<DrizzleClient, "query" | "select">,
  warIds: string[],
) =>
  client.query.war.findMany({
    where: and(activeWorldWarWhere(), inArray(war.id, warIds)),
    columns: { id: true },
    with: {
      participants: worldWarEventParticipants(client),
      warObjectives: { columns: { sector: true, destroyed: true } },
    },
  });

/**
 * Close raid combat at the deadline or first defeated structure before settlement runs.
 * Accept a joined alias so atomic multi-table rewards use this same live eligibility gate.
 */
export const warRaidCombatGuard = (
  table: Record<
    "type" | "startedAt" | "attackerWarHealth" | "defenderWarHealth",
    SQLWrapper
  > = war,
) =>
  // SYSDATE reevaluates wall time after a row-lock wait; NOW freezes it at statement start.
  sql`(${table.type} != 'WAR_RAID' OR (${table.startedAt} > SYSDATE(3) - INTERVAL ${FACTION_RAID_MAX_DAYS * 24} HOUR AND ${table.attackerWarHealth} > 0 AND ${table.defenderWarHealth} > 0))`;

/**
 * SQL fragment that extends `userData.warParticipantUntil` to the larger of its current
 * value and `NOW() + WAR_PARTICIPANT_SECS`, so an existing longer stamp is never shortened.
 */
export const extendWarParticipantSql = () =>
  sql`GREATEST(${userData.warParticipantUntil}, NOW() + INTERVAL ${WAR_PARTICIPANT_SECS} SECOND)`;

/**
 * SQL fragment that lifts `userData.bracketImmunityLiftedUntil` to the larger of its current
 * value and `NOW() + BRACKET_IMMUNITY_LIFT_SECS`, so an existing longer lift is never shortened.
 */
export const liftBracketImmunitySql = () =>
  sql`GREATEST(${userData.bracketImmunityLiftedUntil}, NOW() + INTERVAL ${BRACKET_IMMUNITY_LIFT_SECS} SECOND)`;

/** Match accepted war-ally memberships that have not ended. */
export const activeWarAllyWhere = () =>
  and(isNotNull(warAlly.acceptedAt), isNull(warAlly.endedAt));

/** Accepted contracts are loaded with the parent war, then frozen into battle state. */
export const activeWarMercenaryWhere = () =>
  and(isNotNull(warMercenary.acceptedAt), isNull(warMercenary.endedAt));

/** Side membership and espionage for scouting, war actions and combat. */
export const warSideRelations = () =>
  ({
    participants: {
      columns: {
        villageId: true,
        warHealth: true,
        warHealthMax: true,
        espionage: true,
        eliminatedAt: true,
      },
    },
    warMercenaries: {
      where: activeWarMercenaryWhere(),
      columns: { userId: true, sideVillageId: true },
    },
    warAllies: {
      where: activeWarAllyWhere(),
      columns: { villageId: true, supportVillageId: true },
    },
  }) as const;

/** How a statement names the War table; raw names stay valid inside relational queries. */
type WarTableName = "War" | "w" | "exclusiveWar" | "currentWar";

/** SQL twin of `getObjectiveWarDeadline`. */
const objectiveWarDeadlineSql = (table: WarTableName) => {
  const w = sql.identifier(table);
  return sql`DATE_ADD(${w}.combatStartedAt, INTERVAL CAST(JSON_EXTRACT(${w}.rules, '$.durationDays') AS UNSIGNED) DAY)`;
};

/** SQL twin of `isObjectiveWarOpen`. World Wars have no durationDays cap and stay open while >=2 participants live. */
const objectiveWarOpenSql = (table: WarTableName = "War", scope?: "event") => {
  const w = sql.identifier(table);
  // Limit the live village check to events. Mercenary acceptance updates
  // Village and MySQL forbids reading its target in a subquery (1093).
  const settlements =
    scope === "event" ? sql`INNER JOIN Village v ON v.id = wp.villageId` : sql``;
  return sql`(${w}.status = 'ACTIVE' AND ${w}.endedAt IS NULL AND (
    (${w}.type = 'WORLD_WAR' AND (
      SELECT COUNT(*) FROM WarParticipant wp ${settlements}
      WHERE wp.warId = ${w}.id AND wp.eliminatedAt IS NULL AND wp.warHealth > 0
    ) >= 2) OR (${w}.type != 'WORLD_WAR' AND ${w}.attackerWarHealth > 0 AND ${w}.defenderWarHealth > 0 AND SYSDATE(3) < ${objectiveWarDeadlineSql(table)})))`;
};

/** Suppress invitations once a war meets its health, treasury or deadline end condition. */
export const warInvitationOpenWhere = (client: Pick<DrizzleClient, "select">) =>
  and(
    eq(war.status, "ACTIVE"),
    isNull(war.endedAt),
    gt(war.attackerWarHealth, 0),
    gt(war.defenderWarHealth, 0),
    warRaidCombatGuard(),
    or(isNull(war.rules), objectiveWarOpenSql()),
    or(
      eq(war.type, "WAR_RAID"),
      isNotNull(war.rules),
      and(
        exists(
          client
            .select({ id: village.id })
            .from(village)
            .where(and(eq(village.id, war.attackerVillageId), gt(village.tokens, 0))),
        ),
        exists(
          client
            .select({ id: village.id })
            .from(village)
            .where(and(eq(village.id, war.defenderVillageId), gt(village.tokens, 0))),
        ),
      ),
    ),
  );

/** SQL twin of `isObjectiveWarActive`. */
const objectiveWarActiveSql = (table: WarTableName = "War", scope?: "event") =>
  sql`(${objectiveWarOpenSql(table, scope)} AND ${sql.identifier(table)}.combatStartedAt <= SYSDATE(3))`;

/** An accepted contract in another open war excludes the user from every other war. */
const notExclusiveMercenaryElsewhere = (
  userId: string | SQLWrapper,
  warId: string | SQLWrapper,
) =>
  sql`NOT EXISTS (SELECT 1 FROM WarMercenary exclusiveMerc INNER JOIN War exclusiveWar ON exclusiveWar.id = exclusiveMerc.warId
      WHERE exclusiveMerc.userId = ${userId} AND exclusiveMerc.warId != ${warId} AND exclusiveMerc.acceptedAt IS NOT NULL AND exclusiveMerc.endedAt IS NULL
      AND ${objectiveWarOpenSql("exclusiveWar")})`;

/** Recheck the player's side on mission and Cypher claims, including racing dismissals and eliminations. */
export const warMembershipGuard = (
  warId: string,
  side: string,
  userId: string | SQLWrapper = userData.userId,
) => sql`
  ${notExclusiveMercenaryElsewhere(userId, warId)}
  AND NOT EXISTS (SELECT 1 FROM WarParticipant eliminatedWp WHERE eliminatedWp.warId = ${warId} AND eliminatedWp.villageId = ${side} AND (eliminatedWp.eliminatedAt IS NOT NULL OR eliminatedWp.warHealth <= 0))
  AND ((${userData.villageId} = ${side} OR EXISTS (SELECT 1 FROM ${warAlly} WHERE ${warAlly.warId} = ${warId}
      AND ${warAlly.villageId} = ${userData.villageId} AND ${warAlly.supportVillageId} = ${side} AND ${activeWarAllyWhere()}))
   OR EXISTS (SELECT 1 FROM ${warMercenary} WHERE ${warMercenary.warId} = ${warId} AND ${warMercenary.userId} = ${userId}
     AND ${warMercenary.sideVillageId} = ${side} AND ${activeWarMercenaryWhere()}))`;

/** Reevaluate the deadline after row-lock waits rather than using the battle snapshot. */
const objectiveWarCombatGuard = (scope?: "event") =>
  sql`(${war.rules} IS NULL OR ${objectiveWarActiveSql("War", scope)})`;

/** Two-sided war cards show both target structures. World War winners only need a label. */
const warVillageRelations = () =>
  ({
    attackerVillage: { with: { structures: true } },
    defenderVillage: { with: { structures: true } },
    winnerVillage: { columns: { id: true, name: true } },
    warAllies: { where: activeWarAllyWhere(), with: { village: true } },
  }) as const;

/** War lists need standings. The World War panel loads objective locations separately. */
const warSummaryRelations = () =>
  ({
    ...warVillageRelations(),
    participants: {
      columns: warParticipantColumns,
      with: { village: { columns: { name: true, sector: true } } },
    },
  }) as const;

/** A schedule refresh can return a still-active war used to choose shrine defenders. */
const settlementWarRelations = (shrineSector?: number | SQLWrapper) =>
  ({
    ...warVillageRelations(),
    participants: {
      columns: warParticipantColumns,
      with: {
        village: { columns: { name: true, sector: true, shrineSettings: true } },
      },
    },
    warObjectives: {
      where:
        shrineSector === undefined ? undefined : eq(warObjective.sector, shrineSector),
    },
  }) as const;

/** Active reads also resolve each player's mercenary allegiance. */
const activeWarRelations = (isSummary = false, shrineSector?: number | SQLWrapper) => ({
  ...(isSummary ? warSummaryRelations() : settlementWarRelations(shrineSector)),
  warMercenaries: { where: activeWarMercenaryWhere() },
});
