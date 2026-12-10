import {
  and,
  asc,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  like,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { staffAudit, storeUserIdAlias, userData } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import type { StaffAuditInput } from "@/server/utils/staffAudit";
import { staffAuditAssetsSchema } from "@/validators/staffAudit";

/** Snapshot participant identity and entitlement when the intent is admitted. No free text is public. */
export const insertStaffAuditIntent = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  input: StaffAuditInput,
) =>
  client.execute(sql`INSERT INTO ${staffAudit}
    (id, correlationId, kind, sourceId, actorId, targetId, actorName, targetName, actorRole, targetRole,
     actorStaffAccount, targetStaffAccount, isPublic, changes, assets, privateReason)
    SELECT ${id}, ${input.correlationId ?? id}, ${input.kind}, ${input.sourceId ?? null}, ${input.systemActor ? sql`NULL` : sql`a.userId`}, b.userId,
      ${input.systemActor ? sql`'Game system'` : sql`a.username`}, COALESCE(b.username, 'All players'), ${input.systemActor ? sql`'USER'` : sql`a.role`}, b.role, ${input.systemActor ? sql`false` : sql`a.staffAccount`}, COALESCE(b.staffAccount, false),
      (${input.systemActor ? sql`false` : sql`(a.role <> 'USER' OR a.staffAccount OR a.staffAuditTracked)`} OR COALESCE(b.role <> 'USER', false) OR COALESCE(b.staffAccount, false) OR COALESCE(b.staffAuditTracked, false)),
      CAST(${JSON.stringify(input.changes)} AS JSON), CAST(${JSON.stringify(input.assets ?? [])} AS JSON), ${input.reason ?? ""}
    FROM ${userData} a LEFT JOIN ${userData} b ON b.userId = ${input.targetId ?? null}
    WHERE a.userId = ${input.actorId} ${input.allowBannedActor ? sql`` : sql`AND a.isBanned = false`}
      ${input.actorRole ? sql`AND a.role = ${input.actorRole}` : sql``}
      ${input.targetId !== undefined && input.targetId !== null ? sql`AND b.userId IS NOT NULL` : sql``}
      AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (a.userId, b.userId))
      ${input.kind === "DEBUG_COPY" ? sql`AND EXISTS (SELECT 1 FROM ${userData} source WHERE source.userId = ${input.sourceId ?? null}) AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} = ${input.sourceId ?? null})` : sql``}`);

/** Finish only the caller's pending receipt; a duplicate receipt can never be applied twice. */
export const completeStaffAudit = (
  client: Pick<DrizzleClient, "update">,
  id: string,
  admittedSourceId?: string | null,
) =>
  client
    .update(staffAudit)
    .set({ appliedAt: new Date() })
    .where(
      and(
        eq(staffAudit.id, id),
        sql`${staffAudit.appliedAt} IS NULL`,
        sql`NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (${staffAudit.actorId}, ${staffAudit.targetId}))`,
        admittedSourceId !== undefined
          ? admittedSourceId === null
            ? isNull(staffAudit.sourceId)
            : eq(staffAudit.sourceId, admittedSourceId)
          : undefined,
        // Source retirement and renames precede their receipt scrub; publication must still see the admitted identity.
        sql`(${staffAudit.kind} <> 'DEBUG_COPY' OR (EXISTS (SELECT 1 FROM ${userData} source WHERE source.userId = ${staffAudit.sourceId}) AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} = ${staffAudit.sourceId})))`,
      ),
    );

/** Join live receipt participants and reject retirement markers in the same delivery statement. */
export const liveStaffAuditParticipantJoins = () => sql`
  INNER JOIN ${userData} auditActor ON auditActor.userId = COALESCE(${staffAudit.actorId}, ${staffAudit.targetId})
    AND (${staffAudit.actorId} IS NOT NULL OR ${staffAudit.actorName} = 'Game system')
  INNER JOIN ${userData} auditTarget ON auditTarget.userId = COALESCE(${staffAudit.targetId}, ${staffAudit.actorId})
    AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (${staffAudit.actorId}, ${staffAudit.targetId}))`;

/** Add actual owned-copy identities after a transactional inventory write, before publication. */
export const setStaffAuditAssets = (
  client: Pick<DrizzleClient, "update">,
  id: string,
  assets: typeof staffAudit.$inferInsert.assets,
) =>
  client
    .update(staffAudit)
    .set({ assets: staffAuditAssetsSchema.parse(assets) })
    .where(and(eq(staffAudit.id, id), sql`${staffAudit.appliedAt} IS NULL`));

/** List live identities appearing as staff in committed public receipts, including former staff. */
export const listPublicStaffAuditSubjects = (client: Pick<DrizzleClient, "select">) => {
  const columns = {
    userId: userData.userId,
    username: userData.username,
    role: userData.role,
    staffAccount: userData.staffAccount,
  };
  const committed = isNotNull(staffAudit.appliedAt);
  return client
    .select(columns)
    .from(staffAudit)
    .innerJoin(userData, eq(userData.userId, staffAudit.actorId))
    .where(
      and(
        committed,
        or(
          ne(staffAudit.actorRole, "USER"),
          eq(staffAudit.actorStaffAccount, true),
          ne(userData.role, "USER"),
          eq(userData.staffAccount, true),
          eq(userData.staffAuditTracked, true),
        ),
      ),
    )
    .union(
      client
        .select(columns)
        .from(staffAudit)
        .innerJoin(userData, eq(userData.userId, staffAudit.targetId))
        .where(
          and(
            committed,
            or(
              ne(staffAudit.targetRole, "USER"),
              eq(staffAudit.targetStaffAccount, true),
              // Appointment receipts snapshot the recipient before the role is granted.
              eq(staffAudit.kind, "STAFF_APPOINTMENT"),
              ne(userData.role, "USER"),
              eq(userData.staffAccount, true),
              eq(userData.staffAuditTracked, true),
            ),
          ),
        ),
    )
    .orderBy(asc(sql`username`), asc(sql`userId`));
};

/** Public projection never selects private reasons, account linkage, balances or credentials. */
export const listPublicStaffAudit = (
  client: Pick<DrizzleClient, "select">,
  input: {
    participantId?: string;
    search?: string;
    kind?: string;
    start?: Date;
    end?: Date;
    cursor?: { at: Date; id: string };
    limit: number;
  },
) => {
  const searchPattern = input.search?.replace(/[\\%_]/g, "\\$&");
  return client
    .select({
      id: staffAudit.id,
      correlationId: staffAudit.correlationId,
      kind: staffAudit.kind,
      sourceId: staffAudit.sourceId,
      actorId: staffAudit.actorId,
      targetId: staffAudit.targetId,
      actorName: staffAudit.actorName,
      targetName: staffAudit.targetName,
      actorRole: staffAudit.actorRole,
      targetRole: staffAudit.targetRole,
      actorStaffAccount: staffAudit.actorStaffAccount,
      targetStaffAccount: staffAudit.targetStaffAccount,
      policyVersion: staffAudit.policyVersion,
      changes: staffAudit.changes,
      assets: staffAudit.assets,
      appliedAt: staffAudit.appliedAt,
    })
    .from(staffAudit)
    .where(
      and(
        eq(staffAudit.isPublic, true),
        isNotNull(staffAudit.appliedAt),
        input.participantId
          ? or(
              and(
                eq(staffAudit.actorId, input.participantId),
                // Content edits have a summary plus affected-owner receipts; show the editor once.
                or(ne(staffAudit.kind, "CONTENT_CHANGE"), isNull(staffAudit.targetId)),
              ),
              eq(staffAudit.targetId, input.participantId),
            )
          : undefined,
        input.kind ? eq(staffAudit.kind, input.kind) : undefined,
        input.start ? gte(staffAudit.appliedAt, input.start) : undefined,
        input.end ? lt(staffAudit.appliedAt, input.end) : undefined,
        input.search
          ? or(
              like(staffAudit.actorName, `%${searchPattern}%`),
              like(staffAudit.targetName, `%${searchPattern}%`),
              eq(staffAudit.sourceId, input.search),
              eq(staffAudit.correlationId, input.search),
              sql`JSON_SEARCH(${staffAudit.assets}, 'one', ${searchPattern}, ${"\\"}, '$[*].definitionId', '$[*].instanceId', '$[*].sourceInstanceId') IS NOT NULL`,
            )
          : undefined,
        input.cursor
          ? or(
              lt(staffAudit.appliedAt, input.cursor.at),
              and(
                eq(staffAudit.appliedAt, input.cursor.at),
                lt(staffAudit.id, input.cursor.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(staffAudit.appliedAt), desc(staffAudit.id))
    .limit(input.limit + 1);
};

/** Delete account associations without erasing the committed gameplay facts. */
export const unlinkStaffAuditUser = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
) =>
  client.execute(sql`UPDATE ${staffAudit} SET
    actorName = IF(actorId = ${userId}, 'Deleted player', actorName),
    targetName = IF(targetId = ${userId}, 'Deleted player', targetName),
    privateReason = '',
    sourceId = IF(kind IN ('PROFILE_EDIT','DEBUG_COPY') AND sourceId = ${userId}, NULL, sourceId),
    actorId = IF(actorId = ${userId}, NULL, actorId),
    targetId = IF(targetId = ${userId}, NULL, targetId)
    WHERE actorId = ${userId} OR targetId = ${userId} OR (kind IN ('PROFILE_EDIT','DEBUG_COPY') AND sourceId = ${userId})`);

/** Follow a character rename while retaining the participant names and roles seen at the event. */
export const renameStaffAuditUser = (
  client: Pick<DrizzleClient, "execute">,
  from: string,
  to: string,
) =>
  client.execute(sql`UPDATE ${staffAudit} SET
    sourceId = IF(kind IN ('PROFILE_EDIT','DEBUG_COPY') AND sourceId = ${from}, ${to}, sourceId), actorId = IF(actorId = ${from}, ${to}, actorId), targetId = IF(targetId = ${from}, ${to}, targetId)
    WHERE actorId = ${from} OR targetId = ${from} OR (kind IN ('PROFILE_EDIT','DEBUG_COPY') AND sourceId = ${from})`);

/** Snapshot every batch recipient in one statement, keeping transaction round trips independent of recipient count. */
export const insertCurrencyAwardAuditIntents = (
  client: Pick<DrizzleClient, "execute">,
  input: {
    actorId: string;
    actorRole: NonNullable<StaffAuditInput["actorRole"]>;
    correlationId: string;
    reputationAmount: number;
    moneyAmount: number;
    reason: string;
    receipts: { id: string; sourceId: string; targetId: string }[];
  },
) =>
  client.execute(sql`INSERT INTO ${staffAudit}
 (id,correlationId,kind,sourceId,actorId,targetId,actorName,targetName,actorRole,targetRole,actorStaffAccount,targetStaffAccount,isPublic,changes,assets,privateReason)
 SELECT intent.id,${input.correlationId},'CURRENCY_AWARD',intent.sourceId,a.userId,b.userId,a.username,b.username,a.role,b.role,a.staffAccount,b.staffAccount,
 (a.role <> 'USER' OR a.staffAccount OR a.staffAuditTracked OR b.role <> 'USER' OR b.staffAccount OR b.staffAuditTracked),
 CAST(${JSON.stringify([
   {
     field: "reputationPoints",
     effect: "delta",
     before: null,
     after: input.reputationAmount,
   },
   { field: "money", effect: "delta", before: null, after: input.moneyAmount },
 ])} AS JSON),JSON_ARRAY(),${input.reason}
 FROM ${userData} a
 JOIN (${sql.join(
   input.receipts.map(
     (row) =>
       sql`SELECT ${row.id} AS id,${row.sourceId} AS sourceId,${row.targetId} AS targetId`,
   ),
   sql` UNION ALL `,
 )}) intent ON true
 JOIN ${userData} b ON b.userId = intent.targetId
 WHERE a.userId = ${input.actorId} AND a.role = ${input.actorRole} AND a.isBanned = false
 AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (a.userId, b.userId))`);

/** Publish exactly one committed batch; missing receipts make the caller roll back the reward writes. */
export const completeCurrencyAwardAudits = (
  client: Pick<DrizzleClient, "update">,
  correlationId: string,
  actorId: string,
) =>
  client
    .update(staffAudit)
    .set({ appliedAt: new Date() })
    .where(
      and(
        eq(staffAudit.correlationId, correlationId),
        eq(staffAudit.actorId, actorId),
        eq(staffAudit.kind, "CURRENCY_AWARD"),
        sql`NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (${staffAudit.actorId}, ${staffAudit.targetId}))`,
        sql`${staffAudit.appliedAt} IS NULL`,
      ),
    );

/**
 * Publish escrow refunds within their settlement transaction in one statement.
 * Participant bans do not prevent returning funds already reserved in escrow.
 */
export const insertAuctionRefundAudits = (
  client: Pick<DrizzleClient, "execute">,
  input: {
    actorId: string;
    sourceId: string;
    correlationId: string;
    field: "bank" | "reputationPoints";
    refunds: { id: string; targetId: string; amount: number }[];
  },
) =>
  client.execute(sql`INSERT INTO ${staffAudit}
 (id,correlationId,kind,sourceId,actorId,targetId,actorName,targetName,actorRole,targetRole,actorStaffAccount,targetStaffAccount,isPublic,changes,assets,privateReason,appliedAt)
 SELECT refund.id,${input.correlationId},'AUCTION_REFUND',${input.sourceId},a.userId,b.userId,a.username,b.username,a.role,b.role,a.staffAccount,b.staffAccount,
 (a.role <> 'USER' OR a.staffAccount OR a.staffAuditTracked OR b.role <> 'USER' OR b.staffAccount OR b.staffAuditTracked),
 JSON_ARRAY(JSON_OBJECT('field',${input.field},'effect','delta','party','target','before',NULL,'after',refund.amount)),JSON_ARRAY(),'',CURRENT_TIMESTAMP(3)
 FROM ${userData} a
 JOIN (${sql.join(
   input.refunds.map(
     (row) =>
       sql`SELECT ${row.id} AS id,${row.targetId} AS targetId,${row.amount} AS amount`,
   ),
   sql` UNION ALL `,
 )}) refund ON true
 JOIN ${userData} b ON b.userId = refund.targetId
 WHERE a.userId = ${input.actorId}
 AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (a.userId, b.userId))`);

/** Resolve an ambiguous lineage write without undoing an already-published receipt. */
export const findAppliedStaffAudit = (
  client: Pick<DrizzleClient, "query">,
  id: string,
) =>
  client.query.staffAudit.findFirst({
    where: and(eq(staffAudit.id, id), isNotNull(staffAudit.appliedAt)),
    columns: { id: true },
  });

/** Mark prior receipts when privileges activate, including pending deliveries that may commit afterward. */
export const staffAuditHistoryJoin = (
  accountId: SQL,
  gainsTracking: SQL,
  currentReceiptId: SQL,
) => sql`
  LEFT JOIN ${staffAudit} auditHistory ON ${gainsTracking}
    AND (auditHistory.actorId = ${accountId} OR auditHistory.targetId = ${accountId})
    AND auditHistory.id <> ${currentReceiptId} AND auditHistory.isPublic = false
    AND (auditHistory.appliedAt IS NULL OR auditHistory.kind <> 'REWARD_GRANT' OR JSON_LENGTH(auditHistory.changes) > 0 OR JSON_LENGTH(auditHistory.assets) > 0)`;
