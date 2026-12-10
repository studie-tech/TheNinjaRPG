import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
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

/** Start from tracked staff identities so subject discovery does not scan the receipt history. */
export const listPublicStaffAuditSubjects = (client: Pick<DrizzleClient, "select">) => {
  const committedPublic = and(
    eq(staffAudit.isPublic, true),
    isNotNull(staffAudit.appliedAt),
  );
  return client
    .select({
      userId: userData.userId,
      username: userData.username,
      role: userData.role,
      staffAccount: userData.staffAccount,
    })
    .from(userData)
    .where(
      and(
        eq(userData.staffAuditTracked, true),
        or(
          exists(
            client
              .select({ id: staffAudit.id })
              .from(staffAudit)
              .where(and(eq(staffAudit.actorId, userData.userId), committedPublic)),
          ),
          exists(
            client
              .select({ id: staffAudit.id })
              .from(staffAudit)
              .where(and(eq(staffAudit.targetId, userData.userId), committedPublic)),
          ),
        ),
      ),
    )
    .orderBy(asc(userData.username), asc(userData.userId));
};

/**
 * Page public receipt keys before loading complete facts, keeping owned-copy JSON out of the SQL sort.
 * The public projection excludes private reasons, account linkage, balances and credentials.
 */
export const listPublicStaffAudit = async (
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
  const searchedReceipt = alias(staffAudit, "searchedReceipt");
  const page = await client
    .select({ id: staffAudit.id, appliedAt: staffAudit.appliedAt })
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
                or(
                  ne(staffAudit.kind, "CONTENT_CHANGE"),
                  isNull(staffAudit.targetRole),
                ),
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
              // A scalar PK lookup keeps JSON used by the predicate out of MySQL's sort fields too.
              sql`(${client
                .select({
                  match: sql`JSON_SEARCH(${searchedReceipt.assets}, 'one', ${searchPattern}, ${"\\"}, '$[*].definitionId', '$[*].instanceId', '$[*].sourceInstanceId')`,
                })
                .from(searchedReceipt)
                .where(eq(searchedReceipt.id, staffAudit.id))}) IS NOT NULL`,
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
  if (page.length === 0) return [];

  // This read depends on the bounded page: sorting complete JSON receipts can exceed MySQL's
  // sort buffer, while loading payloads first would scan participant history unnecessarily.
  const rows = await client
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
        inArray(
          staffAudit.id,
          page.map((row) => row.id),
        ),
        eq(staffAudit.isPublic, true),
        isNotNull(staffAudit.appliedAt),
      ),
    );
  // Read current identities after any deletion or rename, then restore the database's exact key order
  // without applying another SQL sort to the wide JSON projection.
  const byId = new Map(rows.map((row) => [row.id, row]));
  return page.flatMap(({ id }) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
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
