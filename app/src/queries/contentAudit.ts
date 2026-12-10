import { and, eq, getTableColumns, is, SQL, sql, type Table } from "drizzle-orm";
import {
  bloodlineRolls,
  quest,
  questHistory,
  sageModeRolls,
  staffAudit,
  storeUserIdAlias,
  userData,
  userItem,
  userJutsu,
} from "@/drizzle/schema";
import { liveStaffAuditParticipantJoins } from "@/queries/staffAudit";
import type { DrizzleClient } from "@/server/db";
import type { StaffAuditAssets, StaffAuditChanges } from "@/validators/staffAudit";

/** A definition revision and the pending receipts admitted for its current staff owners. */
export type ContentAuditReceipt = {
  correlationId: string;
  previousUpdatedAt: Date;
  updatedAt: Date;
};

export type AuditedContentType =
  | "item"
  | "jutsu"
  | "bloodline"
  | "sageMode"
  | "quest"
  | "rewardPackage"
  | "bloodlineReskin";

/** Read affected staff accounts in one indexed ownership wave, without materializing inventory histories. */
const contentOwners = (type: AuditedContentType, id: string): SQL => {
  switch (type) {
    case "item":
      return sql`SELECT ${userItem.userId} AS userId FROM ${userItem} WHERE ${userItem.itemId} = ${id} AND ${userItem.quantity} > 0`;
    case "jutsu":
      return sql`SELECT ${userJutsu.userId} AS userId FROM ${userJutsu} WHERE ${userJutsu.jutsuId} = ${id}`;
    case "bloodline":
      return sql`SELECT ${userData.userId} AS userId FROM ${userData} WHERE ${userData.bloodlineId} = ${id} UNION SELECT ${bloodlineRolls.userId} AS userId FROM ${bloodlineRolls} WHERE ${bloodlineRolls.bloodlineId} = ${id}`;
    case "bloodlineReskin":
      return sql`SELECT ${userData.userId} AS userId FROM ${userData} WHERE ${userData.bloodlineReskinId} = ${id}`;
    case "sageMode":
      return sql`SELECT ${userData.userId} AS userId FROM ${userData} WHERE ${userData.sageModeId} = ${id} UNION SELECT ${sageModeRolls.userId} AS userId FROM ${sageModeRolls} WHERE ${sageModeRolls.sageModeId} = ${id}`;
    case "quest":
      return sql`SELECT ${questHistory.userId} AS userId FROM ${questHistory} WHERE ${questHistory.questId} = ${id} AND ${questHistory.completed} = 0`;
    case "rewardPackage":
      return sql`SELECT ${questHistory.userId} AS userId FROM ${questHistory} INNER JOIN ${quest} ON ${quest.id} = ${questHistory.questId} WHERE ${questHistory.completed} = 0 AND (
      JSON_CONTAINS(COALESCE(JSON_EXTRACT(${quest.content}, '$.reward.reward_packages[*].packageId'), JSON_ARRAY()), JSON_QUOTE(${id})) = 1 OR
      JSON_CONTAINS(COALESCE(JSON_EXTRACT(${quest.content}, '$.objectives[*].reward_packages[*].packageId'), JSON_ARRAY()), JSON_QUOTE(${id})) = 1)`;
  }
};

type ContentAuditIntent = {
  correlationId: string;
  actorId: string;
  type: AuditedContentType;
  definitionId: string;
  publicSourceId: string | null;
  changes: StaffAuditChanges;
  assets: StaffAuditAssets;
};

/** Snapshot all definition edits and their affected staff owners in one pending insert. */
export const insertContentAuditIntentBatch = (
  client: Pick<DrizzleClient, "execute">,
  inputs: ContentAuditIntent[],
) =>
  client.execute(sql`INSERT INTO ${staffAudit}
  (id, correlationId, kind, sourceId, actorId, targetId, actorName, targetName, actorRole, targetRole, actorStaffAccount, targetStaffAccount, isPublic, changes, assets, privateReason)
  ${sql.join(
    inputs.map(
      (
        input,
      ) => sql`  SELECT UUID(), ${input.correlationId}, 'CONTENT_CHANGE', ${input.publicSourceId}, a.userId, b.userId,
    a.username, COALESCE(b.username, 'Shared content'), a.role, b.role, a.staffAccount, COALESCE(b.staffAccount, false), true,
    CAST(${JSON.stringify(input.changes)} AS JSON), CAST(${JSON.stringify(input.assets)} AS JSON), ''
  FROM ${userData} a
  CROSS JOIN (SELECT NULL AS userId UNION SELECT affected.userId FROM (${contentOwners(input.type, input.definitionId)}) affected
    INNER JOIN ${userData} owner ON owner.userId = affected.userId WHERE owner.userId <> ${input.actorId} AND (owner.role <> 'USER' OR owner.staffAccount = true OR owner.staffAuditTracked = true)) owners
  LEFT JOIN ${userData} b ON b.userId = owners.userId
  WHERE a.userId = ${input.actorId} AND a.isBanned = false AND (a.role <> 'USER' OR a.staffAccount = true)
    AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (a.userId, b.userId))`,
    ),
    sql` UNION ALL `,
  )}`);

/** Admit one editor receipt plus one per affected staff account; no player-only ownership is published. */
export const insertContentAuditIntents = (
  client: Pick<DrizzleClient, "execute">,
  input: ContentAuditIntent,
) => insertContentAuditIntentBatch(client, [input]);

/** Encode joined assignments with the same column encoders used by Drizzle's update builder. */
export const auditedColumnAssignments = (
  table: Table,
  data: Record<string, unknown>,
) => {
  const columns = getTableColumns(table);
  return Object.entries(data).flatMap(([key, value]) => {
    const column = columns[key];
    return column && value !== undefined
      ? [sql`${column} = ${is(value, SQL) ? value : sql.param(value, column)}`]
      : [];
  });
};

/** Commit a definition and all admitted owner receipts in one guarded statement; a stale save publishes neither. */
export const updateContentWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  table: Table,
  data: Record<string, unknown>,
  where: SQL | undefined,
  receipt: ContentAuditReceipt,
) => {
  const columns = getTableColumns(table);
  const revision = columns.updatedAt;
  if (!revision) throw new Error("Audited definitions require a revision timestamp");
  return client.execute(sql`UPDATE ${table}
    INNER JOIN ${staffAudit} ON ${staffAudit.correlationId} = ${receipt.correlationId} AND ${staffAudit.kind} = 'CONTENT_CHANGE' AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
    SET ${sql.join([...auditedColumnAssignments(table, { ...data, updatedAt: receipt.updatedAt }), sql`${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)`], sql`, `)}
    WHERE ${and(where, eq(revision, receipt.previousUpdatedAt))}`);
};

/** Publish deletion receipts inside the caller's existing deletion transaction. */
export const completeContentAudit = (
  client: Pick<DrizzleClient, "execute">,
  correlationId: string,
) =>
  client.execute(sql`UPDATE ${staffAudit} ${liveStaffAuditParticipantJoins()}
    SET ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
    WHERE ${staffAudit.correlationId} = ${correlationId} AND ${staffAudit.kind} = 'CONTENT_CHANGE' AND ${staffAudit.appliedAt} IS NULL`);
