import { isIP } from "node:net";
import * as Sentry from "@sentry/nextjs";
import {
  ActiveBanStates,
  MODERATION_ACCOUNT_CASE_LIMIT,
  MODERATION_ACCOUNT_HISTORY_DAYS,
  MODERATION_ACCOUNT_REASON_LIMIT,
  MODERATION_IDENTITY_LIMIT,
  MODERATION_NETWORK_HISTORY_DAYS,
  MODERATION_RELATED_ACCOUNT_LIMIT,
  MODERATION_RELATED_BAN_LIMIT,
  MODERATION_RESPONSE_LIMIT,
  MODERATION_SUPPORT_LIMIT,
  SupportTicketCategories,
} from "@/drizzle/constants";
import type { ModerationEvidence } from "@/libs/moderation/evidence";
import {
  findModerationAccount,
  listModerationCaseResponses,
  listModerationDiscordHistoryPeers,
  listModerationDiscordHistorySources,
  listModerationDiscordPeers,
  listModerationDiscordSources,
  listModerationNetworkPeers,
  listModerationNetworkSources,
  listModerationRetainedSanctions,
  listModerationSanctionCases,
  listModerationSupportChanges,
  listModerationSupportReplies,
  listModerationSupportSources,
} from "@/queries/moderationAccounts";
import type { DrizzleClient } from "@/server/db";
import {
  hashSanctionIdentifier,
  hashSanctionIp,
} from "@/server/utils/sanctionTombstone";
import { htmlToModerationText, stripBlockquotes } from "@/utils/sanitize";

const limitations = [
  "Identity sources are read independently; a concurrent link change can leave an association unavailable in this snapshot. Missing associations do not establish separate ownership.",
  "Account history is bounded and retained records are incomplete; omitted records are not a clean record or a complete strike count.",
  "A verified shared Discord association is not proof of the same human or misconduct; up to two accounts are permitted. Past links need not represent current ownership.",
  "Shared networks are circumstantial: households, VPNs and public connections can be shared. Observations record the latest retained use, not first use or simultaneous use. A use after the cutoff can overwrite an earlier observation and hide an earlier match; no match is not proof of separate networks.",
  "Only retained verified Discord associations and recent valid network observations are checked; verified email and other OAuth identities are not checked. Undated last-IP fields are not used.",
  "Quoted blocks are omitted from account excerpts to avoid attributing another speaker’s words to the author; excerpts can omit context and are not complete conversations.",
  "Cases revised after the observation cutoff are omitted because prior states cannot be reconstructed. Staff decision reasons are redacted excerpts, not authoritative policy or complete case files.",
  "Retained deleted-account sanctions expire and are not additional offenses when carried over. Their retained sanction end reflects current unversioned state, not a reconstruction at the cutoff. Confirm ownership, timing and the original case before concluding ban evasion.",
];

/** Enrich every decision with bounded, identifier-redacted account evidence; a failed lookup is explicitly unknown. */
export const enrichModerationEvidence = async (
  client: DrizzleClient,
  evidence: ModerationEvidence,
  options: { excludeReportId?: string } = {},
): Promise<ModerationEvidence> => {
  const asOf = evidence.observedAt ?? new Date().toISOString();
  let accountContext: ModerationAccountContext;
  try {
    accountContext = evidence.reportedAuthorId
      ? await loadModerationAccountContext(
          client,
          evidence.reportedAuthorId,
          new Date(asOf),
          options,
        )
      : { status: "subject_missing", asOf, limitations };
  } catch {
    // Query exceptions can contain raw IP/provider parameters. Keep those out of telemetry as well as model input.
    Sentry.captureException(new Error("Moderation account context unavailable"), {
      tags: { source: "moderationAccountContext" },
    });
    accountContext = {
      status: "unavailable",
      asOf,
      limitations: [
        ...limitations,
        "Account context lookup failed; do not infer no history or no associations.",
      ],
    };
  }
  return {
    ...evidence,
    accountContext,
    evidenceLimitations: evidence.evidenceLimitations.filter(
      (value) => value !== "Account investigation context has not been loaded.",
    ),
  };
};

/** Fetch independent sources together, then related accounts and their active bans without per-account queries. */
export const loadModerationAccountContext = async (
  client: DrizzleClient,
  userId: string,
  until: Date,
  options: { excludeReportId?: string } = {},
): Promise<ModerationAccountContext> => {
  const since = new Date(+until - MODERATION_ACCOUNT_HISTORY_DAYS * 86400_000);
  const networkSince = new Date(+until - MODERATION_NETWORK_HISTORY_DAYS * 86400_000);
  const [subject, cases, networks, currentLinks, pastLinks, tickets, clearedCases] =
    await Promise.all([
      findModerationAccount(client, userId),
      listModerationSanctionCases(client, [userId], since, until, options),
      listModerationNetworkSources(client, userId, networkSince, until),
      listModerationDiscordSources(client, userId, until),
      listModerationDiscordHistorySources(client, userId, since, until),
      listModerationSupportSources(client, userId, since, until),
      listModerationSanctionCases(client, [userId], since, until, {
        ...options,
        clearedOnly: true,
      }),
    ]);
  const asOf = until.toISOString();
  if (!subject || subject.createdAt > until)
    return { status: "subject_missing", asOf, limitations };
  const sourceLinks = [
    ...currentLinks
      .slice(0, MODERATION_IDENTITY_LIMIT)
      .map((link) => ({ ...link, unlinkedAt: null as Date | null })),
    ...pastLinks.slice(0, MODERATION_IDENTITY_LIMIT),
  ];
  const discordIds = [...new Set(sourceLinks.map((link) => link.discordId))];
  const validNetworks = networks
    .slice(0, MODERATION_IDENTITY_LIMIT)
    .filter((row) => isIP(row.ip));
  const ips = [...new Set(validNetworks.map((row) => row.ip))];
  const [currentPeers, pastPeers, networkPeers, retained, responses, ticketChanges] =
    await Promise.all([
      discordIds.length
        ? listModerationDiscordPeers(client, userId, discordIds, until)
        : [],
      discordIds.length
        ? listModerationDiscordHistoryPeers(client, userId, discordIds, since, until)
        : [],
      ips.length
        ? listModerationNetworkPeers(client, userId, ips, networkSince, until)
        : [],
      listModerationRetainedSanctions(
        client,
        userId,
        discordIds.map((id) => hashSanctionIdentifier("oauth", `discord:${id}`)),
        ips.map(hashSanctionIp).filter((hash) => hash !== null),
        until,
      ),
      cases.length || clearedCases.length || options.excludeReportId
        ? listModerationCaseResponses(
            client,
            userId,
            [
              ...[
                ...cases.slice(0, MODERATION_ACCOUNT_CASE_LIMIT),
                ...clearedCases.slice(0, MODERATION_ACCOUNT_CASE_LIMIT),
              ].map((entry) => entry.caseId),
              ...(options.excludeReportId ? [options.excludeReportId] : []),
            ],
            until,
            options.excludeReportId,
          )
        : [],
      tickets.length
        ? listModerationSupportChanges(
            client,
            tickets.slice(0, MODERATION_SUPPORT_LIMIT).map((ticket) => ticket.id),
            until,
          )
        : [],
    ]);
  const eligibleTickets = tickets
    .slice(0, MODERATION_SUPPORT_LIMIT)
    .filter((ticket) => {
      const changes = ticketChanges.filter((change) => change.ticketId === ticket.id);
      // A changed ticket without retained activities cannot establish its earlier category.
      if (
        ticket.updatedAt > until &&
        (!changes.length || ticketChanges.length > MODERATION_RESPONSE_LIMIT)
      )
        return false;
      let category: string = ticket.category;
      let previousAt: number | undefined;
      for (const change of changes.filter(
        (change) => change.action === "CATEGORY_CHANGED",
      )) {
        if (
          !change.oldValue ||
          !SupportTicketCategories.some((value) => value === change.oldValue) ||
          change.newValue !== category ||
          previousAt === +change.createdAt
        )
          return false;
        category = change.oldValue;
        previousAt = +change.createdAt;
      }
      return ["MODERATION_SUPPORT", "ACCOUNT_ISSUE"].includes(category);
    });
  const related = new Map<string, RelatedAccount>();
  const add = (accountId: string, createdAt: Date | null, signal: AccountSignal) => {
    let entry = related.get(accountId);
    if (!entry) {
      entry = {
        accountId,
        createdAt: createdAt?.toISOString() ?? null,
        signals: [],
        activeBans: [],
      };
      related.set(accountId, entry);
    }
    const encoded = JSON.stringify(signal);
    if (!entry.signals.some((value) => JSON.stringify(value) === encoded))
      entry.signals.push(signal);
  };
  for (const peer of [
    ...currentPeers
      .slice(0, MODERATION_RELATED_ACCOUNT_LIMIT)
      .map((link) => ({ ...link, unlinkedAt: null as Date | null })),
    ...pastPeers.slice(0, MODERATION_RELATED_ACCOUNT_LIMIT),
  ]) {
    const matchingLinks = sourceLinks.filter(
      (link) => link.discordId === peer.discordId,
    );
    // Prefer a retained overlap when a Discord identity was unlinked and later linked again.
    const subjectLink =
      matchingLinks.find(
        (link) =>
          link.linkedAt <= (peer.unlinkedAt ?? until) &&
          peer.linkedAt <= (link.unlinkedAt ?? until),
      ) ?? matchingLinks[0];
    if (!subjectLink) continue;
    add(peer.userId, peer.createdAt, {
      kind: "shared_verified_discord_association",
      strength: "verified_association",
      subjectLinkedAt: subjectLink.linkedAt.toISOString(),
      subjectUnlinkedAt: beforeCutoff(subjectLink.unlinkedAt, until),
      linkedAt: peer.linkedAt.toISOString(),
      unlinkedAt: beforeCutoff(peer.unlinkedAt, until),
    });
  }
  for (const peer of networkPeers.slice(0, MODERATION_RELATED_ACCOUNT_LIMIT))
    add(peer.userId, peer.createdAt, {
      kind: "shared_recent_network",
      strength: "circumstantial",
      sharedNetworks: Number(peer.sharedNetworks),
      lastObservedAt: peer.lastObservedAt
        ? new Date(peer.lastObservedAt).toISOString()
        : null,
    });
  // Verified associations are inserted first so high-volume shared networks cannot crowd them out.
  const accounts = [...related.values()].slice(0, MODERATION_RELATED_ACCOUNT_LIMIT);
  const [relatedBans, ticketReplies] = await Promise.all([
    accounts.length
      ? listModerationSanctionCases(
          client,
          accounts.map((account) => account.accountId),
          since,
          until,
          { ...options, activeBansOnly: true },
        )
      : [],
    eligibleTickets.length
      ? listModerationSupportReplies(
          client,
          eligibleTickets.map((ticket) => ticket.conversationId),
          until,
        )
      : [],
  ]);
  for (const ban of relatedBans.slice(0, MODERATION_RELATED_BAN_LIMIT))
    if (ban.userId) related.get(ban.userId)?.activeBans.push(summarizeCase(ban, until));
  const ownCases = cases.slice(0, MODERATION_ACCOUNT_CASE_LIMIT);
  return {
    status: "available",
    asOf,
    subject: { accountId: userId, createdAt: subject.createdAt.toISOString() },
    cases: ownCases.map((entry) => summarizeCase(entry, until)),
    exculpatoryContext: {
      clearedCases: clearedCases
        .slice(0, MODERATION_ACCOUNT_CASE_LIMIT)
        .map((entry) => summarizeCase(entry, until)),
      responses: responses.slice(0, MODERATION_RESPONSE_LIMIT).map((entry) => ({
        id: entry.id,
        caseId: entry.caseId,
        author:
          entry.authorId === userId
            ? "subject"
            : entry.decision
              ? "recorded_decision"
              : "other_party",
        currentRole: entry.role,
        decision: entry.decision,
        at: entry.createdAt.toISOString(),
        excerpt: redactStaffReason(entry.text),
      })),
      supportTickets: eligibleTickets.map((ticket) => ({
        id: ticket.id,
        createdAt: ticket.createdAt.toISOString(),
        status: ticket.updatedAt <= until ? ticket.status : "unavailable_at_cutoff",
        title: redactStaffReason(
          ticket.updatedAt <= until
            ? ticket.title
            : "Ticket details changed after the observation cutoff.",
        ),
        description: redactStaffReason(
          ticket.updatedAt <= until
            ? ticket.description
            : "Prior mutable fields cannot be reconstructed; retained earlier replies follow.",
        ),
        replies: ticketReplies
          .slice(0, MODERATION_RESPONSE_LIMIT)
          .filter((entry) => entry.conversationId === ticket.conversationId)
          .map((entry) => ({
            id: entry.id,
            author: entry.authorId === userId ? "subject" : "other_party",
            currentRole: entry.role,
            at: entry.createdAt.toISOString(),
            excerpt: redactStaffReason(entry.text),
          })),
      })),
      limitations: [
        "Disclosures, appeal arguments and support replies can support or contradict allegations; they are not automatically verified facts or blanket permission. Ticket resolution alone does not establish approval.",
        "Current author roles do not verify their role at the time of a reply. Internal staff-only notes and external Discord tickets are not supplied.",
        "Approved household arrangements, individual exceptions and strike removals have no structured registry in these sources. Missing disclosure or approval is unknown, not evidence against the subject.",
        "Replies arriving after this snapshot are not yet visible. A new report reply schedules a separate reassessment; the original prediction remains unchanged.",
        "Support eligibility uses retained category changes at the cutoff. Tickets with unavailable or contradictory category history are omitted; missing tickets do not establish that no disclosure exists.",
      ],
      truncated:
        clearedCases.length > MODERATION_ACCOUNT_CASE_LIMIT ||
        responses.length > MODERATION_RESPONSE_LIMIT ||
        tickets.length > MODERATION_SUPPORT_LIMIT ||
        ticketReplies.length > MODERATION_RESPONSE_LIMIT ||
        ticketChanges.length > MODERATION_RESPONSE_LIMIT,
    },
    relatedAccounts: accounts,
    retainedSanctions: retained
      .slice(0, MODERATION_ACCOUNT_CASE_LIMIT)
      .map((entry) => ({
        accountId: entry.userId,
        sourceCaseId: entry.caseId,
        sanction: entry.sanction,
        endsAt: entry.endsAt.toISOString(),
        recordedAt: entry.createdAt.toISOString(),
        matchingSignals: [
          ...(entry.sameAccount ? ["same_account_id"] : []),
          ...(entry.identityMatch ? ["verified_discord_association"] : []),
          ...(entry.networkMatch ? ["shared_network"] : []),
        ],
        subjectCarryoverCaseIds: ownCases
          .filter(
            (report) =>
              report.system === "sanction_carryover" &&
              entry.carryoverCaseIds.includes(report.caseId),
          )
          .map((report) => report.caseId),
      })),
    coverage: {
      caseHistoryDays: MODERATION_ACCOUNT_HISTORY_DAYS,
      networkHistoryDays: MODERATION_NETWORK_HISTORY_DAYS,
      ownCasesTruncated: cases.length > MODERATION_ACCOUNT_CASE_LIMIT,
      identityObservationsTruncated:
        pastLinks.length > MODERATION_IDENTITY_LIMIT ||
        currentLinks.length > MODERATION_IDENTITY_LIMIT,
      networkObservationsTruncated: networks.length > MODERATION_IDENTITY_LIMIT,
      relatedAccountsTruncated:
        related.size > accounts.length ||
        currentPeers.length > MODERATION_RELATED_ACCOUNT_LIMIT ||
        pastPeers.length > MODERATION_RELATED_ACCOUNT_LIMIT ||
        networkPeers.length > MODERATION_RELATED_ACCOUNT_LIMIT,
      relatedBansTruncated: relatedBans.length > MODERATION_RELATED_BAN_LIMIT,
      retainedSanctionsTruncated: retained.length > MODERATION_ACCOUNT_CASE_LIMIT,
    },
    limitations,
  };
};

const beforeCutoff = (date: Date | null, until: Date) =>
  date && date <= until ? date.toISOString() : null;

const summarizeCase = (
  entry: Awaited<ReturnType<typeof listModerationSanctionCases>>[number],
  until: Date,
) => ({
  caseId: entry.caseId,
  source: entry.system,
  status: entry.status,
  latestStaffDecision: entry.decision,
  staffReason: entry.staffReason ? redactStaffReason(entry.staffReason) : undefined,
  createdAt: entry.createdAt.toISOString(),
  updatedAt: entry.updatedAt.toISOString(),
  decidedAt: entry.decidedAt?.toISOString() ?? null,
  endsAt: entry.endsAt?.toISOString() ?? null,
  state:
    entry.status === "REPORT_CLEARED"
      ? entry.decision === "REPORT_CLEARED"
        ? "cleared_by_staff"
        : "cleared_or_expired"
      : entry.status === "OFFICIAL_WARNING"
        ? "recorded_warning"
        : entry.status === "UNVIEWED"
          ? "pending_or_unresolved"
          : entry.endsAt && entry.endsAt > until
            ? "active"
            : "expired_or_no_active_end",
  isActiveBan:
    ActiveBanStates.includes(entry.status) && !!entry.endsAt && entry.endsAt > until,
  provenance:
    entry.system === "sanction_carryover"
      ? "server_carryover"
      : entry.decision
        ? "staff_decision"
        : "sanction_record_without_retained_decision",
});

/** Remove quoted speakers and common private identifiers before clipping untrusted authored account prose. */
const redactStaffReason = (value: string) => {
  const text = htmlToModerationText(stripBlockquotes(value))
    .replace(/https?:\/\/[^\s]+/gi, "[link removed]")
    // Scan each complete token once; an unbounded email regex rescans long non-address runs.
    .replace(/\S+/g, (token) => {
      const parts = token.split("@");
      return parts.some(
        (domain, index) =>
          index > 0 && parts[index - 1] && domain.slice(1, -1).includes("."),
      )
        ? "[email removed]"
        : token;
    })
    .replace(/\b\d{15,22}\b/g, "[external id removed]")
    .replace(
      /\[[a-fA-F0-9:.%_-]+\](?::\d+)?|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?/g,
      (candidate) => {
        const address = candidate.startsWith("[")
          ? candidate.slice(1, candidate.indexOf("]"))
          : (candidate.split(":")[0] ?? "");
        return isIP(address.split("%")[0] ?? "")
          ? "[network address removed]"
          : candidate;
      },
    )
    .replace(/[a-zA-Z0-9:.%_-]+/g, (candidate) => {
      const address = candidate.replace(/^\.+|\.+$/g, "");
      // Validate complete candidates before stripping labels so compressed endings and bare leading hextets stay intact.
      const addresses = [{ token: address, prefix: "", suffix: "" }];
      if (address.endsWith(":"))
        addresses.push({ token: address.slice(0, -1), prefix: "", suffix: ":" });
      if (address.startsWith(":"))
        addresses.push(
          ...addresses.map(({ token, suffix }) => ({
            token: token.slice(1),
            prefix: ":",
            suffix,
          })),
        );
      for (const { token, prefix, suffix } of addresses) {
        if (isIP(token.split("%")[0] ?? ""))
          return `${prefix}[network address removed]${suffix}`;
      }
      for (const { token, prefix, suffix } of addresses) {
        const labeled = /^([a-zA-Z][a-zA-Z0-9_-]*:)(.+)$/.exec(token);
        if (labeled && isIP(labeled[2]?.split("%")[0] ?? "") === 6)
          return `${prefix}${labeled[1]}[network address removed]${suffix}`;
      }
      return candidate;
    });
  return { text: text.slice(0, MODERATION_ACCOUNT_REASON_LIMIT), isExcerpt: true };
};

type ExculpatoryContext = {
  clearedCases: CaseSummary[];
  responses: {
    id: string;
    caseId: string;
    author: string;
    currentRole: string | null;
    decision: string | null;
    at: string;
    excerpt: { text: string; isExcerpt: boolean };
  }[];
  supportTickets: {
    id: string;
    createdAt: string;
    status: string;
    title: { text: string; isExcerpt: boolean };
    description: { text: string; isExcerpt: boolean };
    replies: {
      id: string;
      author: string;
      currentRole: string | null;
      at: string;
      excerpt: { text: string; isExcerpt: boolean };
    }[];
  }[];
  limitations: string[];
  truncated: boolean;
};

type CaseSummary = ReturnType<typeof summarizeCase>;
type AccountSignal =
  | {
      kind: "shared_verified_discord_association";
      strength: "verified_association";
      subjectLinkedAt: string;
      subjectUnlinkedAt: string | null;
      linkedAt: string;
      unlinkedAt: string | null;
    }
  | {
      kind: "shared_recent_network";
      strength: "circumstantial";
      sharedNetworks: number;
      lastObservedAt: string | null;
    };
type RelatedAccount = {
  accountId: string;
  createdAt: string | null;
  signals: AccountSignal[];
  activeBans: CaseSummary[];
};
export type ModerationAccountContext = {
  status: "available" | "unavailable" | "subject_missing";
  asOf: string;
  limitations: string[];
  subject?: { accountId: string; createdAt: string };
  cases?: CaseSummary[];
  exculpatoryContext?: ExculpatoryContext;
  relatedAccounts?: RelatedAccount[];
  retainedSanctions?: {
    accountId: string;
    sourceCaseId: string;
    sanction: "BAN" | "SILENCE";
    endsAt: string;
    recordedAt: string;
    matchingSignals: string[];
    subjectCarryoverCaseIds: string[];
  }[];
  coverage?: {
    caseHistoryDays: number;
    networkHistoryDays: number;
    ownCasesTruncated: boolean;
    identityObservationsTruncated: boolean;
    networkObservationsTruncated: boolean;
    relatedAccountsTruncated: boolean;
    relatedBansTruncated: boolean;
    retainedSanctionsTruncated: boolean;
  };
};
