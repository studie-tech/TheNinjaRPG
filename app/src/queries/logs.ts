/**
 * Database access for logs; authorization and transaction scopes stay in callers.
 */
import type { SQL, SQLWrapper } from "drizzle-orm";
import { and, eq, inArray, isNotNull, like, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import type { LogType } from "@/drizzle/constants";
import { UserRoles } from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import {
  actionLog,
  bloodline,
  bloodlineRolls,
  guideArticle,
  item,
  jutsu,
  userData,
  village,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { ACTION_LOG_ACTOR_CHARACTERS, REDACTED_ACTOR } from "@/utils/actionLog";
import {
  canChangeContent,
  canSeeSecretData,
  getContentRole,
  isStaffRole,
} from "@/utils/permissions";

/** Build the `userData` lookup for `getContentChanges`, using predicates on `username`. */
export const findUserDataForGetContentChanges = (
  client: Pick<DrizzleClient, "query">,
  input: { username: string },
) =>
  client.query.userData.findFirst({
    where: like(userData.username, `%${input.username}%`),
  });

/**
 * Build the `actionLog` listing for `getContentChanges`, including predicates on `tableName`,
 * `relatedId`, `changes`. Guide entries are limited to guides that are currently published
 * unless `includeUnpublishedGuides`, so drafts never surface through their edit history.
 * Public searches match redacted text before pagination, so both results and cursors
 * are independent of hidden identities. The author is loaded for response masking.
 */
export const listActionLogForGetContentChanges = (
  client: Pick<DrizzleClient, "query" | "select">,
  input: {
    logtype: LogType;
    relatedId?: undefined | string;
    search?: undefined | string;
    username?: undefined | string;
    limit: number;
  },
  user: null | UserData,
  target: undefined | null | UserData,
  skip: number,
  includeUnpublishedGuides: boolean,
) => {
  const definition =
    input.logtype === "jutsu"
      ? jutsu
      : input.logtype === "item"
        ? item
        : input.logtype === "bloodline"
          ? bloodline
          : undefined;
  const releasedIds =
    definition && (!user || !canChangeContent(getContentRole(user)))
      ? client
          .select({ id: definition.id })
          .from(definition)
          .where(eq(definition.hidden, false))
      : undefined;
  return client.query.actionLog.findMany({
    where: (log) =>
      and(
        eq(log.tableName, input.logtype),
        // Both the global log and direct-id histories follow the current release visibility.
        releasedIds ? inArray(log.relatedId, releasedIds) : undefined,
        ...(input.relatedId ? [eq(log.relatedId, input.relatedId)] : []),
        ...(input.search
          ? [
              like(
                user && canSeeSecretData(user.role)
                  ? log.changes
                  : publicLogChanges(client, log),
                `%${input.search}%`,
              ),
            ]
          : []),
        // Username filtering if allowed
        ...(input.username && user && target && canSeeSecretData(user.role)
          ? [eq(log.userId, target.userId)]
          : []),
        ...(input.logtype === "guide" && !includeUnpublishedGuides
          ? [
              inArray(
                log.relatedId,
                client
                  .select({ id: guideArticle.id })
                  .from(guideArticle)
                  .where(eq(guideArticle.published, true)),
              ),
            ]
          : []),
      ),
    columns: {
      userId: true,
      createdAt: true,
      changes: true,
      relatedId: true,
      relatedMsg: true,
      relatedImage: true,
    },
    with: {
      user: {
        columns: {
          username: true,
          role: true,
          avatar: true,
          avatarLight: true,
        },
      },
    },
    offset: skip,
    orderBy: (table, { desc }) => desc(table.createdAt),
    limit: input.limit,
  });
};

/**
 * Build the response redactor's public JSON value before pagination. Scalar expressions
 * keep the filtering in one Vitess statement without per-element SQL iteration.
 */
const publicLogChanges = (
  client: Pick<DrizzleClient, "select">,
  log: Pick<typeof actionLog, "changes" | "userId" | "relatedId">,
) => {
  const actor = alias(userData, "logSearchActor");
  const changes = sql`${log.changes}`;
  // Self-entry exemptions use exact stored IDs, matching response redaction.
  const text = sql`CAST(${changes} AS CHAR CHARACTER SET utf8mb4)`;
  const redacted = redactJsonIdentity(
    redactJsonIdentity(text, log.userId, text),
    actor.username,
    text,
  );
  return sql`COALESCE((
    ${client
      .select({
        changes: sql`CASE WHEN ${and(
          inArray(actor.role, UserRoles.filter(isStaffRole)),
          sql`CHAR_LENGTH(${log.userId}) > 0`,
          sql`NOT (BINARY ${log.relatedId} <=> BINARY ${log.userId})`,
        )} THEN CAST(${redacted} AS JSON) ELSE ${changes} END`,
      })
      .from(actor)
      .where(eq(actor.userId, log.userId))
      .limit(1)}
  ), ${changes})`;
};

/**
 * Replace a literal identity in serialized JSON using the response's token boundaries.
 * Token starts exclude the middle of JSON escapes. Capture and retain escaped controls
 * or literal backslashes in $1, taking the earliest valid identity. \G permits the next
 * match immediately after an identity ending in an encoded non-word character.
 * ICU quoting keeps stored identities literal, including embedded \Q/\E sequences.
 */
const redactJsonIdentity = (changes: SQL, identity: SQLWrapper, source: SQL) => {
  const before = String.raw`(?:(?<![\\${ACTION_LOG_ACTOR_CHARACTERS}])|((?:(?<!\\)|\G)(?:\\\\)*?(?:\\\\|\\(?:[bfnrt]|u00[01][0-9a-fA-F]))))`;
  const start = sql`CASE WHEN REGEXP_LIKE(RIGHT(${identity}, 1),
    ${`[${ACTION_LOG_ACTOR_CHARACTERS}]`}, 'c') THEN ${before}
    ELSE ${String.raw`(?:\G|${before})`} END`;
  const after = `(?![${ACTION_LOG_ACTOR_CHARACTERS}])`;
  const escaped = sql`SUBSTRING(JSON_QUOTE(${identity}), 2, CHAR_LENGTH(JSON_QUOTE(${identity})) - 2)`;
  const quoted = sql`CONCAT(${String.raw`\Q`}, REPLACE(
    ${escaped},
    ${String.raw`\E`}, ${String.raw`\E\\E\Q`}
  ), ${String.raw`\E`})`;
  // The pattern always contains the escaped identity literally (case-sensitive). Skip the
  // regex when the original text lacks it: ICU's step limit (errno 3699) is exceeded on
  // multi-megabyte asset logs. Replacing one identity with the placeholder cannot create
  // the other, so checking the original text is exact for both passes.
  return sql`CASE WHEN CHAR_LENGTH(${identity}) = 0
    OR LOCATE(CAST(${escaped} AS BINARY), CAST(${source} AS BINARY)) = 0
    THEN ${changes} ELSE REGEXP_REPLACE(${changes}, CONCAT(${start}, ${quoted}, ${after}),
    ${`$1${REDACTED_ACTOR}`}, 1, 0, 'c') END`;
};

/** Build the `bloodline` listing for `getContentChanges`, selecting only `id` and `name`, using predicates on `id`. */
export const listBloodlineForGetContentChanges = (
  client: Pick<DrizzleClient, "query">,
  bloodlineIds: Set<string>,
) =>
  client.query.bloodline.findMany({
    where: inArray(bloodline.id, [...bloodlineIds]),
    columns: { id: true, name: true },
  });

/** Build the `village` listing for `getContentChanges`, selecting only `id` and `name`, using predicates on `id`. */
export const listVillageForGetContentChanges = (
  client: Pick<DrizzleClient, "query">,
  villageIds: Set<string>,
) =>
  client.query.village.findMany({
    where: inArray(village.id, [...villageIds]),
    columns: { id: true, name: true },
  });

/** Build the `bloodlineRolls` listing for `getBloodlineHistory`, using predicates on `userId` and `bloodlineId`. */
export const listBloodlineRollsForGetBloodlineHistory = (
  client: Pick<DrizzleClient, "query">,
  input: { userId: string },
) =>
  client.query.bloodlineRolls.findMany({
    where: and(
      eq(bloodlineRolls.userId, input.userId),
      isNotNull(bloodlineRolls.bloodlineId),
    ),
    with: { bloodline: true },
    orderBy: (table, { desc }) => desc(table.createdAt),
  });

/** Build the `actionLog` lookup, using predicates on `id`. */
export const findActionLogById = (
  client: Pick<DrizzleClient, "query">,
  receiptId: string,
) =>
  client.query.actionLog.findFirst({
    where: eq(actionLog.id, receiptId),
  });
