import { and, asc, eq, getTableColumns, inArray, is, SQL, sql } from "drizzle-orm";
import { staffAudit, userData, war } from "@/drizzle/schema";
import { liveStaffAuditParticipantJoins } from "@/queries/staffAudit";
import type { DrizzleClient } from "@/server/db";
import {
  type StaffAuditAssets,
  type StaffAuditChanges,
  staffAuditAssetsSchema,
  staffAuditChangesSchema,
} from "@/validators/staffAudit";

/** Read only auditable reward state; an existing account lock serializes capped gains and owned-definition selection. */
export const findRewardAuditState = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  lock = false,
) => {
  const query = client
    .select({
      userId: userData.userId,
      role: userData.role,
      staffAccount: userData.staffAccount,
      staffAuditTracked: userData.staffAuditTracked,
      money: userData.money,
      seichiSilver: userData.seichiSilver,
      earnedExperience: userData.earnedExperience,
      petExperience: userData.petExperience,
      reputationPoints: userData.reputationPoints,
      villagePrestige: userData.villagePrestige,
      skillPoints: userData.skillPoints,
      medicalExperience: userData.medicalExperience,
      huntingExperience: userData.huntingExperience,
      craftingExperience: userData.craftingExperience,
      gatheringExperience: userData.gatheringExperience,
      sageMasteryExperience: userData.sageMasteryExperience,
      ninjutsuMastery: userData.ninjutsuMastery,
      genjutsuMastery: userData.genjutsuMastery,
      taijutsuMastery: userData.taijutsuMastery,
      bukijutsuMastery: userData.bukijutsuMastery,
      bloodlineMastery: userData.bloodlineMastery,
      sageMastery: userData.sageMastery,
      rank: userData.rank,
      villageId: userData.villageId,
      sageModeId: userData.sageModeId,
      masteryRanks: userData.masteryRanks,
    })
    .from(userData)
    .where(eq(userData.userId, userId));
  return lock ? query.for("update") : query;
};

/** Replace pending reward facts with confirmed deltas/copies before the surrounding payout transaction publishes them. */
export const setRewardAuditFacts = (
  client: Pick<DrizzleClient, "update">,
  id: string,
  changes: StaffAuditChanges,
  assets: StaffAuditAssets,
) =>
  client
    .update(staffAudit)
    .set({
      changes: staffAuditChangesSchema.parse(changes),
      assets: staffAuditAssetsSchema.parse(assets),
      isPublic: changes.length > 0 || assets.length > 0,
    })
    .where(
      and(
        eq(staffAudit.id, id),
        eq(staffAudit.kind, "REWARD_GRANT"),
        sql`${staffAudit.appliedAt} IS NULL`,
      ),
    );

/**
 * Materialize a locking current read of the existing account, then publish its exact
 * before/after deltas and scalar payout in one statement. LIMIT prevents derived-table
 * merging; FOR UPDATE waits for earlier cap writes before evaluating the projection.
 */
export const updateScalarRewardWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  userId: string,
  data: Record<string, unknown>,
) => {
  const columns = getTableColumns(userData);
  const entries = Object.entries(data).flatMap(([key, value]) => {
    const column = columns[key as keyof typeof columns];
    if (!column || value === undefined) return [];
    const expression = is(value, SQL) ? value : sql.param(value, column);
    // Compare at storage precision, including FLOAT rewards that round away entirely.
    const after = /^(?:tinyint|smallint|mediumint|int|bigint)\b/.test(
      column.getSQLType(),
    )
      ? sql`ROUND(${expression})`
      : /^float\b/.test(column.getSQLType())
        ? sql`CAST(${expression} AS FLOAT)`
        : expression;
    return [{ key, column, after }];
  });
  const old = (key: string) =>
    sql`${sql.identifier("rewardSnapshot")}.${sql.identifier(`before_${key}`)}`;
  const next = (key: string) =>
    sql`${sql.identifier("rewardSnapshot")}.${sql.identifier(`after_${key}`)}`;
  const auditable = new Set([
    "money",
    "seichiSilver",
    "earnedExperience",
    "petExperience",
    "reputationPoints",
    "villagePrestige",
    "skillPoints",
    "medicalExperience",
    "huntingExperience",
    "craftingExperience",
    "gatheringExperience",
    "sageMasteryExperience",
    "ninjutsuMastery",
    "genjutsuMastery",
    "taijutsuMastery",
    "bukijutsuMastery",
    "bloodlineMastery",
    "sageMastery",
    "masteryRanks",
    "villageId",
    "rank",
    "isElder",
  ]);
  const changes = sql`JSON_MERGE_PRESERVE(JSON_ARRAY(), ${sql.join(
    entries
      .filter(({ key }) => auditable.has(key))
      .map(({ key }) => {
        const field = key === "earnedExperience" ? "experience" : key;
        const isSet = ["masteryRanks", "villageId", "rank", "isElder"].includes(key);
        const beforeValue =
          key === "masteryRanks"
            ? sql`CAST(${old(key)} AS CHAR)`
            : key === "isElder"
              ? sql`IF(${old(key)}, CAST('true' AS JSON), CAST('false' AS JSON))`
              : old(key);
        const afterValue =
          key === "masteryRanks"
            ? sql`CAST(${next(key)} AS CHAR)`
            : key === "isElder"
              ? sql`IF(${next(key)}, CAST('true' AS JSON), CAST('false' AS JSON))`
              : next(key);
        return sql`IF(${next(key)} <=> ${old(key)}, JSON_ARRAY(), JSON_ARRAY(JSON_OBJECT('field', ${field}, 'effect', ${isSet ? "set" : "delta"}, 'before', ${isSet ? beforeValue : sql`NULL`}, 'after', ${isSet ? afterValue : sql`${next(key)} - ${old(key)}`})))`;
      }),
    sql`, `,
  )})`;
  return client.execute(sql`UPDATE ${userData}
    INNER JOIN (SELECT ${userData.userId} AS userId, ${sql.join(
      entries.flatMap(({ key, column, after }) => [
        sql`${column} AS ${sql.identifier(`before_${key}`)}`,
        sql`${after} AS ${sql.identifier(`after_${key}`)}`,
      ]),
      sql`, `,
    )}
      FROM ${userData} WHERE ${userData.userId} = ${userId} LIMIT 1 FOR UPDATE) rewardSnapshot ON rewardSnapshot.userId = ${userData.userId}
    INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${id} AND ${staffAudit.targetId} = ${userData.userId} AND ${staffAudit.kind} = 'REWARD_GRANT' AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
    SET ${sql.join([...entries.map(({ key, column }) => sql`${column} = ${next(key)}`), sql`${staffAudit.changes} = ${changes}`, sql`${staffAudit.isPublic} = JSON_LENGTH(${changes}) > 0`, sql`${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)`], sql`, `)}
    WHERE ${userData.userId} = ${userId} AND ${sql.join(
      entries.map(({ key, column }) => sql`${column} <=> ${old(key)}`),
      sql` AND `,
    )}`);
};

/** Snapshot just the shared war pools affected by a staff reward, locking existing rows in ID order when requested. */
export const findWarRewardAuditStates = (
  client: Pick<DrizzleClient, "select">,
  ids: string[],
  lock = false,
) => {
  const query = client
    .select({
      id: war.id,
      attackerWarHealth: war.attackerWarHealth,
      defenderWarHealth: war.defenderWarHealth,
    })
    .from(war)
    .where(inArray(war.id, ids))
    .orderBy(asc(war.id));
  return lock ? query.for("update") : query;
};
