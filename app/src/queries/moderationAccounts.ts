import {
  and,
  countDistinct,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lte,
  max,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import {
  ActiveBanStates,
  MODERATION_ACCOUNT_CASE_LIMIT,
  MODERATION_ACCOUNT_REASON_LIMIT,
  MODERATION_IDENTITY_LIMIT,
  MODERATION_RELATED_ACCOUNT_LIMIT,
  MODERATION_RELATED_BAN_LIMIT,
  TERR_BOT_ID,
} from "@/drizzle/constants";
import {
  discordLink,
  discordLinkHistory,
  historicalIp,
  sanctionTombstone,
  userData,
  userReport,
  userReportComment,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/** Read account chronology without login identifiers, balances or provider credentials. */
export const findModerationAccount = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: { userId: true, createdAt: true },
  });

/** Select bounded source network observations; only validated matches leave the server as aggregate signals. */
export const listModerationNetworkSources = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  since: Date,
  until: Date,
) =>
  client
    .select({ ip: historicalIp.ip, usedAt: historicalIp.usedAt })
    .from(historicalIp)
    .where(
      and(
        eq(historicalIp.userId, userId),
        gte(historicalIp.usedAt, since),
        lte(historicalIp.usedAt, until),
      ),
    )
    .orderBy(desc(historicalIp.usedAt), desc(historicalIp.id))
    .limit(MODERATION_IDENTITY_LIMIT + 1);

/** Current verified Discord associations, with no token or Discord profile fields. */
export const listModerationDiscordSources = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  until: Date,
) =>
  client
    .select({ discordId: discordLink.discordId, linkedAt: discordLink.linkedAt })
    .from(discordLink)
    .where(and(eq(discordLink.userId, userId), lte(discordLink.linkedAt, until)));

/** Retained past verified Discord associations, bounded by the investigation window. */
export const listModerationDiscordHistorySources = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  since: Date,
  until: Date,
) =>
  client
    .select({
      discordId: discordLinkHistory.discordId,
      linkedAt: discordLinkHistory.linkedAt,
      unlinkedAt: discordLinkHistory.unlinkedAt,
    })
    .from(discordLinkHistory)
    .where(
      and(
        eq(discordLinkHistory.userId, userId),
        lte(discordLinkHistory.linkedAt, until),
        gte(discordLinkHistory.unlinkedAt, since),
      ),
    )
    .orderBy(desc(discordLinkHistory.linkedAt), desc(discordLinkHistory.id))
    .limit(MODERATION_IDENTITY_LIMIT + 1);

/** Related current Discord associations; internal character ids are sufficient for model provenance. */
export const listModerationDiscordPeers = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  ids: string[],
  until: Date,
) =>
  client
    .select({
      userId: discordLink.userId,
      createdAt: userData.createdAt,
      discordId: discordLink.discordId,
      linkedAt: discordLink.linkedAt,
    })
    .from(discordLink)
    .leftJoin(userData, eq(userData.userId, discordLink.userId))
    .where(
      and(
        ne(discordLink.userId, userId),
        inArray(discordLink.discordId, ids),
        lte(discordLink.linkedAt, until),
      ),
    )
    .orderBy(desc(discordLink.linkedAt), discordLink.userId)
    .limit(MODERATION_RELATED_ACCOUNT_LIMIT + 1);

/** Related archived associations retain chronology without claiming current ownership. */
export const listModerationDiscordHistoryPeers = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  ids: string[],
  since: Date,
  until: Date,
) =>
  client
    .select({
      userId: discordLinkHistory.userId,
      createdAt: userData.createdAt,
      discordId: discordLinkHistory.discordId,
      linkedAt: discordLinkHistory.linkedAt,
      unlinkedAt: discordLinkHistory.unlinkedAt,
    })
    .from(discordLinkHistory)
    .leftJoin(userData, eq(userData.userId, discordLinkHistory.userId))
    .where(
      and(
        ne(discordLinkHistory.userId, userId),
        inArray(discordLinkHistory.discordId, ids),
        lte(discordLinkHistory.linkedAt, until),
        gte(discordLinkHistory.unlinkedAt, since),
      ),
    )
    .orderBy(desc(discordLinkHistory.linkedAt), discordLinkHistory.userId)
    .limit(MODERATION_RELATED_ACCOUNT_LIMIT + 1);

/** Aggregate exact retained network matches; neither addresses nor their hashes are selected. */
export const listModerationNetworkPeers = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  ips: string[],
  since: Date,
  until: Date,
) =>
  client
    .select({
      userId: historicalIp.userId,
      createdAt: userData.createdAt,
      sharedNetworks: countDistinct(historicalIp.ip),
      lastObservedAt: max(historicalIp.usedAt),
    })
    .from(historicalIp)
    .innerJoin(userData, eq(userData.userId, historicalIp.userId))
    .where(
      and(
        ne(historicalIp.userId, userId),
        inArray(historicalIp.ip, ips),
        gte(historicalIp.usedAt, since),
        lte(historicalIp.usedAt, until),
        lte(userData.createdAt, until),
      ),
    )
    .groupBy(historicalIp.userId, userData.createdAt)
    .orderBy(desc(max(historicalIp.usedAt)), historicalIp.userId)
    .limit(MODERATION_RELATED_ACCOUNT_LIMIT + 1);

const latestDecision = alias(userReportComment, "moderationLatestDecision");
const decisionChoice = alias(userReportComment, "moderationDecisionChoice");
const recordedDecisions = [
  "OFFICIAL_WARNING",
  "BAN_ACTIVATED",
  "SILENCE_ACTIVATED",
  "TIMEOUT_ACTIVATED",
  "TRADE_BAN_ACTIVATED",
  "REPORT_CLEARED",
] as const;
const sanctionStates = [
  ...ActiveBanStates,
  "SILENCE_ACTIVATED",
  "SILENCE_ESCALATED",
  "TIMEOUT_ACTIVATED",
  "OFFICIAL_WARNING",
  "TRADE_BAN_ACTIVATED",
] as const;

/** One retained case per row with its latest staff decision; predictions and appeal comments are not sanctions. */
export const listModerationSanctionCases = (
  client: Pick<DrizzleClient, "select">,
  userIds: string[],
  since: Date,
  until: Date,
  options: { excludeReportId?: string; activeBansOnly?: boolean } = {},
) => {
  const latest = client
    .select({ id: decisionChoice.id })
    .from(decisionChoice)
    .where(
      and(
        eq(decisionChoice.reportId, userReport.id),
        ne(decisionChoice.userId, TERR_BOT_ID),
        inArray(decisionChoice.decision, recordedDecisions),
        lte(decisionChoice.createdAt, until),
      ),
    )
    .orderBy(desc(decisionChoice.createdAt), desc(decisionChoice.id))
    .limit(1);
  return client
    .select({
      caseId: userReport.id,
      userId: userReport.reportedUserId,
      system: userReport.system,
      status: userReport.status,
      createdAt: userReport.createdAt,
      updatedAt: userReport.updatedAt,
      endsAt: userReport.banEnd,
      decision: latestDecision.decision,
      decidedAt: latestDecision.createdAt,
      staffReason: sql<
        string | null
      >`LEFT(${latestDecision.content}, ${MODERATION_ACCOUNT_REASON_LIMIT * 4})`,
    })
    .from(userReport)
    .leftJoin(latestDecision, eq(latestDecision.id, latest))
    .where(
      and(
        inArray(userReport.reportedUserId, userIds),
        lte(userReport.createdAt, until),
        lte(userReport.updatedAt, until),
        options.excludeReportId
          ? ne(userReport.id, options.excludeReportId)
          : undefined,
        options.activeBansOnly
          ? and(
              inArray(userReport.status, ActiveBanStates),
              gt(userReport.banEnd, until),
            )
          : and(
              or(gte(userReport.updatedAt, since), gt(userReport.banEnd, until)),
              or(
                inArray(userReport.status, sanctionStates),
                isNotNull(latestDecision.id),
              ),
            ),
      ),
    )
    .orderBy(desc(userReport.banEnd), desc(userReport.updatedAt), desc(userReport.id))
    .limit(
      (options.activeBansOnly
        ? MODERATION_RELATED_BAN_LIMIT
        : MODERATION_ACCOUNT_CASE_LIMIT) + 1,
    );
};

/** Match retained deleted-account sanctions inside SQL; sensitive retained identifiers are never selected. */
export const listModerationRetainedSanctions = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  identityHashes: string[],
  networkHashes: string[],
  until: Date,
) => {
  const identityMatch =
    or(
      ...identityHashes.map(
        (hash) =>
          sql`JSON_CONTAINS(${sanctionTombstone.accountHashes}, JSON_QUOTE(${hash}))`,
      ),
    ) ?? sql`FALSE`;
  const networkMatch =
    or(
      ...networkHashes.map(
        (hash) =>
          sql`JSON_CONTAINS(${sanctionTombstone.ipHashes}, JSON_QUOTE(${hash}))`,
      ),
    ) ?? sql`FALSE`;
  return client
    .select({
      userId: sanctionTombstone.userId,
      caseId: sanctionTombstone.sourceId,
      sanction: sanctionTombstone.sanction,
      endsAt: sanctionTombstone.sanctionEndsAt,
      createdAt: sanctionTombstone.createdAt,
      carryoverCaseIds: sanctionTombstone.carryoverReportIds,
      sameAccount: sql<boolean>`${sanctionTombstone.userId} = ${userId}`.mapWith(
        (value) => Number(value) === 1,
      ),
      identityMatch: sql<boolean>`${identityMatch}`.mapWith(
        (value) => Number(value) === 1,
      ),
      networkMatch: sql<boolean>`${networkMatch}`.mapWith(
        (value) => Number(value) === 1,
      ),
    })
    .from(sanctionTombstone)
    .where(
      and(
        lte(sanctionTombstone.createdAt, until),
        gt(sanctionTombstone.sanctionEndsAt, until),
        or(eq(sanctionTombstone.userId, userId), identityMatch, networkMatch),
      ),
    )
    .orderBy(
      desc(sql`${sanctionTombstone.userId} = ${userId}`),
      desc(identityMatch),
      desc(sanctionTombstone.sanctionEndsAt),
      sanctionTombstone.sourceId,
    )
    .limit(MODERATION_ACCOUNT_CASE_LIMIT + 1);
};
