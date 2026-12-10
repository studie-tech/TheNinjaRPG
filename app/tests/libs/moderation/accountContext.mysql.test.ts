import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { Client } from "@planetscale/database";
import * as Sentry from "@sentry/nextjs";
import { drizzle } from "drizzle-orm/planetscale-serverless";
import {
  MODERATION_ACCOUNT_CASE_LIMIT,
  MODERATION_ACCOUNT_REASON_LIMIT,
  MODERATION_RELATED_ACCOUNT_LIMIT,
  MODERATION_RESPONSE_LIMIT,
  TERR_BOT_ID,
} from "@/drizzle/constants";
import * as schema from "@/drizzle/schema";
import {
  conversation,
  conversationComment,
  discordLink,
  discordLinkHistory,
  historicalIp,
  sanctionTombstone,
  supportTicket,
  supportTicketActivity,
  userData,
  userReport,
  userReportComment,
} from "@/drizzle/schema";
import {
  enrichModerationEvidence,
  loadModerationAccountContext,
} from "@/libs/moderation/accountContext";
import { buildModerationEvidence } from "@/libs/moderation/evidence";
import { listModerationRetainedSanctions } from "@/queries/moderationAccounts";
import {
  hashSanctionIdentifier,
  hashSanctionIp,
} from "@/server/utils/sanctionTombstone";
import { buildQuoteBlock } from "@/utils/sanitize";
import { insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const until = new Date("2026-12-09T12:00:00Z");
const earlier = new Date(+until - 86400_000);
const later = new Date(+until + 86400_000);
const discordId = "123456789012345678";
const ip = "192.0.2.10";
const report = (id: string, extra: Partial<typeof userReport.$inferInsert> = {}) => ({
  id,
  reportedUserId: "subject",
  reporterUserId: "reporter",
  system: "forumPost",
  infraction: {},
  reason: "Unverified allegation",
  aiInterpretation: "Prediction is not a sanction",
  createdAt: earlier,
  updatedAt: earlier,
  ...extra,
});
const link = (id: string, userId: string, slot: number) => ({
  id,
  userId,
  discordId,
  discordUsername: "private-provider-name",
  discordCreatedAt: earlier,
  linkedAt: earlier,
  scopes: "identify",
  accessToken: "private-token",
  slot,
});

describeWithDatabase("moderation account investigation", () => {
  beforeEach(async () => {
    await resetTables(
      conversation,
      conversationComment,
      supportTicket,
      supportTicketActivity,
      discordLink,
      discordLinkHistory,
      historicalIp,
      sanctionTombstone,
      userReportComment,
      userReport,
      userData,
    );
    await insertUsers(
      ["subject", "peer", "network-peer", "reporter", "staff"].map((userId) => ({
        userId,
        createdAt: new Date(+earlier - 86400_000),
      })),
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it("includes one dated case per sanction, distinguishes clears and expiry, and excludes predictions, the current case and future revisions", async () => {
    const db = await getTestDatabase();
    await db.insert(userReport).values([
      report("active", { status: "BAN_ACTIVATED", banEnd: later }),
      report("expired", { status: "SILENCE_ACTIVATED", banEnd: earlier }),
      report("cleared", { status: "REPORT_CLEARED" }),
      report("pending", { predictedStatus: "BAN_ACTIVATED" }),
      report("current", { status: "BAN_ACTIVATED", banEnd: later }),
      report("future", { status: "BAN_ACTIVATED", updatedAt: later, banEnd: later }),
      report("old", {
        status: "OFFICIAL_WARNING",
        updatedAt: new Date("2020-01-01"),
        createdAt: new Date("2020-01-01"),
      }),
    ]);
    await db.insert(userReportComment).values([
      {
        id: "active-1",
        reportId: "active",
        userId: "staff",
        decision: "OFFICIAL_WARNING",
        content: "First decision",
        createdAt: new Date(+earlier - 1),
      },
      {
        id: "active-2",
        reportId: "active",
        userId: "staff",
        decision: "BAN_ACTIVATED",
        content: `Harassment after warning. IP ${ip}, IP:${ip}:443, IP:[2001:db8::1]:443, IP:2001:db8::1, IPv6:2001:db8::2, 2001:db8::3, dead:beef:1:2:3:4:5:6, invalid IP:2001:db8::gg, ${discordId}, private@example.com https://example.com/private`,
        createdAt: earlier,
      },
      {
        id: "active-future",
        reportId: "active",
        userId: "staff",
        decision: "REPORT_CLEARED",
        content: "Future",
        createdAt: later,
      },
      {
        id: "clear",
        reportId: "cleared",
        userId: "staff",
        decision: "REPORT_CLEARED",
        content: "Handled",
        createdAt: earlier,
      },
      {
        id: "prediction",
        reportId: "pending",
        userId: TERR_BOT_ID,
        decision: "BAN_ACTIVATED",
        content: "AI prediction",
        createdAt: earlier,
      },
    ]);
    const result = await loadModerationAccountContext(db, "subject", until, {
      excludeReportId: "current",
    });
    expect(result.status).toBe("available");
    expect(result.cases?.map((row) => row.caseId).sort()).toEqual([
      "active",
      "cleared",
      "expired",
    ]);
    expect(result.cases?.find((row) => row.caseId === "active")).toMatchObject({
      latestStaffDecision: "BAN_ACTIVATED",
      isActiveBan: true,
      provenance: "staff_decision",
      endsAt: later.toISOString(),
    });
    expect(result.cases?.find((row) => row.caseId === "expired")?.state).toBe(
      "expired_or_no_active_end",
    );
    expect(result.cases?.find((row) => row.caseId === "cleared")?.state).toBe(
      "cleared_by_staff",
    );
    expect(
      result.cases?.find((row) => row.caseId === "active")?.staffReason?.text,
    ).toContain("Harassment after warning");
    for (const secret of [
      ip,
      discordId,
      `${ip}:443`,
      "2001:db8::1",
      "2001:db8::2",
      "2001:db8::3",
      "dead:beef:1:2:3:4:5:6",
      "private@example.com",
      "https://example.com/private",
    ])
      expect(JSON.stringify(result)).not.toContain(secret);
    expect(result.cases?.[0]?.staffReason?.text).toContain(
      "IP:[network address removed]",
    );
    expect(result.cases?.[0]?.staffReason?.text).toContain(
      "IPv6:[network address removed]",
    );
    expect(result.cases?.[0]?.staffReason?.text).toContain("invalid IP:2001:db8::gg");
    expect(JSON.stringify(result)).not.toContain("Unverified allegation");
  });

  it.each([
    [
      "Network 2001:db8::1: permission denied. IP:2001:db8::2: please verify.",
      "Network [network address removed]: permission denied. IP:[network address removed]: please verify.",
    ],
    [
      "Network [IP]:2001:db8::1: permission denied.",
      "Network [IP]:[network address removed]: permission denied.",
    ],
    [
      "Network [IP]:2001:db8::1 permission denied.",
      "Network [IP]:[network address removed] permission denied.",
    ],
    [
      "Network [IP]:2001:db8::: permission denied.",
      "Network [IP]:[network address removed]: permission denied.",
    ],
    [
      "Network [IP]:dead:: permission denied.",
      "Network [IP]:[network address removed] permission denied.",
    ],
    [
      "Network [IP]:dead::: permission denied.",
      "Network [IP]:[network address removed]: permission denied.",
    ],
    [
      "Network [IP]:::: permission denied.",
      "Network [IP]:[network address removed]: permission denied.",
    ],
    [
      "Network [IP]:2001:db8::gg: permission denied.",
      "Network [IP]:2001:db8::gg: permission denied.",
    ],
    ["2001:db8::1", "[network address removed]"],
    ["IP:2001:db8::1", "IP:[network address removed]"],
    ["IPv6:2001:db8::1:", "IPv6:[network address removed]:"],
    ["2001:db8::", "[network address removed]"],
    ["2001:db8:::", "[network address removed]:"],
    ["IP:2001:db8::", "IP:[network address removed]"],
    ["IP:2001:db8:::", "IP:[network address removed]:"],
    ["::", "[network address removed]"],
    [":::", "[network address removed]:"],
    ["IP:::", "IP:[network address removed]"],
    ["dead::", "[network address removed]"],
    ["dead:::", "[network address removed]:"],
    ["dead:beef:1:2:3:4:5:6", "[network address removed]"],
    ["dead:beef:1:2:3:4:5:6:", "[network address removed]:"],
    ["dead:beef::", "[network address removed]"],
    ["dead:beef:::", "[network address removed]:"],
    ["192.0.2.10", "[network address removed]"],
    ["IP:192.0.2.10:443", "IP:[network address removed]"],
    ["IP:[192.0.2.10]:443", "IP:[network address removed]"],
    ["[2001:db8::1]:443", "[network address removed]"],
    ["IP:[2001:db8::1]:443:", "IP:[network address removed]:"],
    ["[::ffff:192.0.2.10]", "[network address removed]"],
    ["fe80::1%eth0:", "[network address removed]"],
    ["IP:2001:db8::gg:", "IP:2001:db8::gg:"],
    ["2001:db8:::1:", "2001:db8:::1:"],
    ["999.0.2.10:", "999.0.2.10:"],
    ["Permission:denied:", "Permission:denied:"],
  ])(
    "redacts validated addresses in authored loader excerpts: %s",
    async (input, expected) => {
      const db = await getTestDatabase();
      await db
        .insert(userReport)
        .values(report("network-review", { status: "OFFICIAL_WARNING" }));
      await db.insert(userReportComment).values({
        id: "network-decision",
        reportId: "network-review",
        userId: "staff",
        decision: "OFFICIAL_WARNING",
        content: `Start marker. ${input} End marker; permission denied; please verify.`,
        createdAt: earlier,
      });
      const result = await loadModerationAccountContext(db, "subject", until);
      expect(result.status).toBe("available");
      expect(result.cases?.[0]?.staffReason).toEqual({
        text: `Start marker. ${expected} End marker; permission denied; please verify.`,
        isExcerpt: true,
      });
    },
  );

  it.each([
    ["normal address", "person+tag@example.test", "[email removed]"],
    ["long local part", `${"x".repeat(5000)}@example.test`, "[email removed]"],
    ["long domain", `person@${"x".repeat(5000)}.test`, "[email removed]"],
    ["multiple at signs", "prefix@person@example.test", "[email removed]"],
    ["trailing at sign", "person@example.test@tail", "[email removed]"],
    ["non-email", "person@localhost", "person@localhost"],
    ["long non-email", "x".repeat(5000), "x".repeat(5000)],
  ])(
    "redacts the complete email-like token while preserving surrounding loader prose: %s",
    async (_label, input, expected) => {
      const db = await getTestDatabase();
      await db
        .insert(userReport)
        .values(report("email-review", { status: "OFFICIAL_WARNING" }));
      await db.insert(userReportComment).values({
        id: "email-decision",
        reportId: "email-review",
        userId: "staff",
        decision: "OFFICIAL_WARNING",
        content: `Start marker. ${input} End marker; please verify.`,
        createdAt: earlier,
      });
      const result = await loadModerationAccountContext(db, "subject", until);
      expect(result.cases?.[0]?.staffReason).toEqual({
        text: `Start marker. ${expected} End marker; please verify.`.slice(
          0,
          MODERATION_ACCOUNT_REASON_LIMIT,
        ),
        isExcerpt: true,
      });
    },
  );

  it("preserves verified association chronology and treats shared networks as circumstantial without exporting identifiers", async () => {
    const db = await getTestDatabase();
    await db
      .insert(discordLink)
      .values([link("subject-link", "subject", 1), link("peer-link", "peer", 2)]);
    await db.insert(discordLinkHistory).values({
      id: "past",
      userId: "network-peer",
      discordId,
      discordUsername: "old-private-name",
      linkedAt: new Date(+earlier - 86400_000),
      unlinkedAt: earlier,
      reason: "USER",
    });
    await db.insert(historicalIp).values([
      { userId: "subject", ip, usedAt: earlier },
      { userId: "network-peer", ip, usedAt: earlier },
      { userId: "subject", ip: "unknown", usedAt: earlier },
      { userId: "reporter", ip: "unknown", usedAt: earlier },
      { userId: "reporter", ip, usedAt: later },
    ]);
    await db.insert(userReport).values([
      report("peer-ban", {
        reportedUserId: "peer",
        status: "BAN_ACTIVATED",
        banEnd: later,
      }),
      report("peer-expired", {
        reportedUserId: "peer",
        status: "BAN_ACTIVATED",
        banEnd: earlier,
      }),
    ]);
    const result = await loadModerationAccountContext(db, "subject", until);
    const peer = result.relatedAccounts?.find((row) => row.accountId === "peer");
    expect(peer?.signals[0]).toMatchObject({
      kind: "shared_verified_discord_association",
      strength: "verified_association",
      linkedAt: earlier.toISOString(),
    });
    expect(peer?.activeBans.map((row) => row.caseId)).toEqual(["peer-ban"]);
    expect(
      result.relatedAccounts?.find((row) => row.accountId === "network-peer")?.signals,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "shared_recent_network",
          strength: "circumstantial",
          sharedNetworks: 1,
          lastObservedAt: earlier.toISOString(),
        }),
        expect.objectContaining({
          kind: "shared_verified_discord_association",
          unlinkedAt: earlier.toISOString(),
        }),
      ]),
    );
    expect(result.relatedAccounts?.some((row) => row.accountId === "reporter")).toBe(
      false,
    );
    const serialized = JSON.stringify(result);
    for (const secret of [
      ip,
      discordId,
      "private-provider-name",
      "private-token",
      "old-private-name",
    ])
      expect(serialized).not.toContain(secret);
  });

  it("prefers an earlier overlapping Discord interval when the subject relinks", async () => {
    const db = await getTestDatabase();
    const oldLink = new Date("2026-01-01T00:00:00Z");
    const oldUnlink = new Date("2026-02-01T00:00:00Z");
    await db.insert(discordLink).values(link("subject-current", "subject", 1));
    await db.insert(discordLinkHistory).values([
      {
        id: "subject-past",
        userId: "subject",
        discordId,
        discordUsername: "Old",
        linkedAt: oldLink,
        unlinkedAt: oldUnlink,
        reason: "USER",
      },
      {
        id: "peer-past",
        userId: "peer",
        discordId,
        discordUsername: "Peer",
        linkedAt: oldLink,
        unlinkedAt: oldUnlink,
        reason: "USER",
      },
    ]);
    const result = await loadModerationAccountContext(db, "subject", until);
    expect(
      result.relatedAccounts?.find((row) => row.accountId === "peer")?.signals,
    ).toContainEqual({
      kind: "shared_verified_discord_association",
      strength: "verified_association",
      subjectLinkedAt: oldLink.toISOString(),
      subjectUnlinkedAt: oldUnlink.toISOString(),
      linkedAt: oldLink.toISOString(),
      unlinkedAt: oldUnlink.toISOString(),
    });
  });

  it("retains pre-cutoff support replies without supplying later mutable ticket fields", async () => {
    const db = await getTestDatabase();
    await db
      .insert(conversation)
      .values({ id: "changed-ticket-conversation", title: "Account question" });
    await db.insert(supportTicket).values({
      id: "changed-ticket",
      conversationId: "changed-ticket-conversation",
      createdByUserId: "subject",
      category: "ACCOUNT_ISSUE",
      title: "Future mutable title",
      description: "Future mutable description",
      status: "RESOLVED",
      createdAt: earlier,
      updatedAt: later,
    });
    await db.insert(conversationComment).values([
      {
        id: "before-cutoff",
        conversationId: "changed-ticket-conversation",
        userId: "staff",
        authorId: "staff",
        content: "Earlier retained explanation",
        createdAt: earlier,
      },
      {
        id: "after-cutoff",
        conversationId: "changed-ticket-conversation",
        userId: "staff",
        authorId: "staff",
        content: "Future reply",
        createdAt: later,
      },
    ]);
    await db.insert(supportTicketActivity).values({
      id: "priority-change",
      ticketId: "changed-ticket",
      authorId: "staff",
      action: "PRIORITY_CHANGED",
      oldValue: "LOW",
      newValue: "HIGH",
      createdAt: later,
    });
    const result = await loadModerationAccountContext(db, "subject", until);
    const ticket = result.exculpatoryContext?.supportTickets[0];
    expect(ticket?.status).toBe("unavailable_at_cutoff");
    expect(ticket?.replies.map((row) => row.id)).toEqual(["before-cutoff"]);
    expect(JSON.stringify(ticket)).not.toContain("Future");
    expect(ticket?.title.text).toContain("changed after");
  });

  it("marks retained sanction matches and carryovers without double-counting them or disclosing hashes", async () => {
    const db = await getTestDatabase();
    await db.insert(discordLink).values(link("subject-link", "subject", 1));
    await db.insert(historicalIp).values({ userId: "subject", ip, usedAt: earlier });
    const oauthHash = hashSanctionIdentifier("oauth", `discord:${discordId}`);
    const networkHash = hashSanctionIp(ip)!;
    await db.insert(sanctionTombstone).values([
      {
        userId: "deleted-account",
        sourceId: "original-ban",
        sanction: "BAN",
        sanctionEndsAt: later,
        createdAt: earlier,
        accountHashes: [oauthHash],
        ipHashes: [networkHash],
        carryoverReportIds: ["inherited", "other-user-case"],
      },
      {
        userId: "expired-deleted",
        sourceId: "expired-ban",
        sanction: "BAN",
        sanctionEndsAt: earlier,
        createdAt: earlier,
        accountHashes: [oauthHash],
      },
      {
        userId: "subject",
        sourceId: "same-account",
        sanction: "SILENCE",
        sanctionEndsAt: later,
        createdAt: earlier,
        accountHashes: [],
      },
    ]);
    await db.insert(userReport).values(
      report("inherited", {
        system: "sanction_carryover",
        status: "BAN_ACTIVATED",
        banEnd: later,
      }),
    );
    const result = await loadModerationAccountContext(db, "subject", until);
    expect(result.retainedSanctions).toHaveLength(2);
    expect(
      result.retainedSanctions?.find((row) => row.sourceCaseId === "original-ban"),
    ).toMatchObject({
      matchingSignals: ["verified_discord_association", "shared_network"],
      subjectCarryoverCaseIds: ["inherited"],
    });
    expect(
      result.retainedSanctions?.find((row) => row.sourceCaseId === "same-account")
        ?.matchingSignals,
    ).toEqual(["same_account_id"]);
    expect(result.cases?.[0]?.provenance).toBe("server_carryover");
    for (const secret of [oauthHash, networkHash, "other-user-case"])
      expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("bounds history and related accounts and reports the gaps", async () => {
    const db = await getTestDatabase();
    await db
      .insert(userReport)
      .values(
        Array.from({ length: MODERATION_ACCOUNT_CASE_LIMIT + 1 }, (_, index) =>
          report(`warning-${index}`, { status: "OFFICIAL_WARNING" }),
        ),
      );
    const peers = Array.from(
      { length: MODERATION_RELATED_ACCOUNT_LIMIT + 1 },
      (_, index) => `peer-${index}`,
    );
    await insertUsers(
      peers.map((userId) => ({ userId, username: userId, createdAt: earlier })),
    );
    await db
      .insert(historicalIp)
      .values(["subject", ...peers].map((userId) => ({ userId, ip, usedAt: earlier })));
    const result = await loadModerationAccountContext(db, "subject", until);
    expect(result.cases).toHaveLength(MODERATION_ACCOUNT_CASE_LIMIT);
    expect(result.relatedAccounts).toHaveLength(MODERATION_RELATED_ACCOUNT_LIMIT);
    expect(result.coverage).toMatchObject({
      ownCasesTruncated: true,
      relatedAccountsTruncated: true,
    });
  });

  it("retains the current appeal when newer historical replies fill the response budget", async () => {
    const db = await getTestDatabase();
    await db
      .insert(userReport)
      .values([
        report("current"),
        report("historical", { status: "OFFICIAL_WARNING" }),
      ]);
    await db.insert(userReportComment).values([
      {
        id: "current-appeal",
        reportId: "current",
        userId: "subject",
        content: "Current defense",
        createdAt: earlier,
      },
      ...Array.from({ length: MODERATION_RESPONSE_LIMIT + 1 }, (_, index) => ({
        id: `history-${index}`,
        reportId: "historical",
        userId: "subject",
        content: "Historical reply",
        createdAt: new Date(+earlier + 1000),
      })),
    ]);
    const result = await loadModerationAccountContext(db, "subject", until, {
      excludeReportId: "current",
    });
    expect(result.exculpatoryContext?.responses[0]?.id).toBe("current-appeal");
    expect(result.exculpatoryContext?.responses).toHaveLength(
      MODERATION_RESPONSE_LIMIT,
    );
    expect(result.exculpatoryContext?.truncated).toBe(true);
  });

  it("reconstructs support category at the cutoff and omits unavailable or contradictory changes", async () => {
    const db = await getTestDatabase();
    const ids = [
      "billing-reclassified",
      "account-reclassified",
      "unknown-history",
      "contradictory-history",
    ];
    await db.insert(conversation).values(ids.map((id) => ({ id, title: "Support" })));
    await db.insert(supportTicket).values(
      ids.map((id) => ({
        id,
        conversationId: id,
        createdByUserId: "subject",
        title: id,
        description: "Details",
        category:
          id === "account-reclassified"
            ? ("PAYMENT_ISSUE" as const)
            : ("ACCOUNT_ISSUE" as const),
        createdAt: earlier,
        updatedAt: later,
      })),
    );
    await db.insert(supportTicketActivity).values([
      {
        id: "billing-change",
        ticketId: "billing-reclassified",
        authorId: "staff",
        action: "CATEGORY_CHANGED",
        oldValue: "PAYMENT_ISSUE",
        newValue: "ACCOUNT_ISSUE",
        createdAt: later,
      },
      {
        id: "account-change",
        ticketId: "account-reclassified",
        authorId: "staff",
        action: "CATEGORY_CHANGED",
        oldValue: "ACCOUNT_ISSUE",
        newValue: "PAYMENT_ISSUE",
        createdAt: later,
      },
      {
        id: "contradictory-change",
        ticketId: "contradictory-history",
        authorId: "staff",
        action: "CATEGORY_CHANGED",
        oldValue: "PAYMENT_ISSUE",
        newValue: "MODERATION_SUPPORT",
        createdAt: later,
      },
    ]);
    await db.insert(conversationComment).values(
      ids.map((id) => ({
        id: `reply-${id}`,
        conversationId: id,
        userId: "subject",
        authorId: "subject",
        content: `retained-${id}`,
        createdAt: earlier,
      })),
    );
    const result = await loadModerationAccountContext(db, "subject", until);
    expect(
      result.exculpatoryContext?.supportTickets.map((ticket) => ticket.id),
    ).toEqual(["account-reclassified"]);
    expect(result.exculpatoryContext?.supportTickets[0]?.replies[0]?.excerpt.text).toBe(
      "retained-account-reclassified",
    );
    expect(JSON.stringify(result)).not.toContain("retained-billing-reclassified");
    expect(result.exculpatoryContext?.limitations.join(" ")).toContain(
      "category history",
    );
  });

  it("includes a declared household, subject appeal and staff reversal while keeping allegations and permissions distinguishable", async () => {
    const db = await getTestDatabase();
    await db
      .insert(userReport)
      .values([report("current"), report("overturned", { status: "REPORT_CLEARED" })]);
    await db.insert(userReportComment).values([
      {
        id: "defense",
        reportId: "current",
        userId: "subject",
        content: `My sibling uses ${ip}; we disclosed this.`,
        createdAt: earlier,
      },
      {
        id: "appeal",
        reportId: "overturned",
        userId: "subject",
        content: "That sentence was quoted, not my threat.",
        decision: "BAN_ESCALATED",
        createdAt: earlier,
      },
      {
        id: "reversal",
        reportId: "overturned",
        userId: "staff",
        content: "Cleared: original attribution was wrong.",
        decision: "REPORT_CLEARED",
        createdAt: earlier,
      },
      {
        id: "late-defense",
        reportId: "current",
        userId: "subject",
        content: "Future explanation",
        createdAt: later,
      },
    ]);
    await db.insert(conversation).values([
      { id: "household-thread", title: "Account question" },
      { id: "billing-thread", title: "Billing" },
      { id: "other-thread", title: "Private" },
    ]);
    await db.insert(supportTicket).values([
      {
        id: "disclosure",
        title: "Shared household",
        description: `My sibling and I share ${ip}`,
        category: "ACCOUNT_ISSUE",
        createdByUserId: "subject",
        conversationId: "household-thread",
        status: "RESOLVED",
        createdAt: earlier,
        updatedAt: earlier,
      },
      {
        id: "billing",
        title: "Payment details",
        description: "Unrelated payment secret",
        category: "PAYMENT_ISSUE",
        createdByUserId: "subject",
        conversationId: "billing-thread",
        createdAt: earlier,
        updatedAt: earlier,
      },
      {
        id: "other-ticket",
        title: "Private identity",
        description: "Another player's private disclosure",
        category: "ACCOUNT_ISSUE",
        createdByUserId: "peer",
        conversationId: "other-thread",
        createdAt: earlier,
        updatedAt: earlier,
      },
    ]);
    await db.insert(conversationComment).values([
      {
        id: "staff-reply",
        conversationId: "household-thread",
        authorId: "staff",
        userId: "staff",
        content: "Disclosure recorded; separate owners still follow the account rules.",
        createdAt: earlier,
      },
      {
        id: "internal-note",
        conversationId: "household-thread",
        authorId: "staff",
        userId: "staff",
        content: "Confidential fixture marker",
        isStaffOnly: true,
        createdAt: earlier,
      },
    ]);
    const result = await loadModerationAccountContext(db, "subject", until, {
      excludeReportId: "current",
    });
    expect(result.cases?.map((row) => row.caseId)).toEqual(["overturned"]);
    expect(result.exculpatoryContext?.responses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "defense", author: "subject" }),
        expect.objectContaining({
          id: "reversal",
          author: "recorded_decision",
          decision: "REPORT_CLEARED",
        }),
      ]),
    );
    expect(result.exculpatoryContext?.supportTickets).toHaveLength(1);
    expect(
      result.exculpatoryContext?.supportTickets[0]?.replies[0]?.excerpt.text,
    ).toContain("Disclosure recorded");
    for (const privateText of [
      ip,
      "Future explanation",
      "Unrelated payment secret",
      "Another player's private disclosure",
      "Confidential fixture marker",
    ])
      expect(JSON.stringify(result)).not.toContain(privateText);
    expect(result.exculpatoryContext?.limitations.join(" ")).toContain(
      "not automatically verified",
    );
  });

  it("omits long quoted allegations before clipping authored account excerpts", async () => {
    const db = await getTestDatabase();
    const quoted = buildQuoteBlock({
      id: "accusation",
      username: "Another player",
      createdAt: earlier,
      content: `<p>Quoted accusation ${"x".repeat(2500)}</p>`,
    });
    const authored = (text: string) =>
      `${quoted}<p>${text}</p><blockquote>Another quoted allegation</blockquote>`;
    const reply = `That was someone else's accusation; I deny it. ${"y".repeat(MODERATION_ACCOUNT_REASON_LIMIT)}`;
    await db
      .insert(userReport)
      .values(report("reviewed", { status: "REPORT_CLEARED" }));
    await db.insert(userReportComment).values([
      {
        id: "quoted-appeal",
        reportId: "reviewed",
        userId: "subject",
        content: authored("I deny the quoted allegation."),
        createdAt: earlier,
      },
      {
        id: "quoted-decision",
        reportId: "reviewed",
        userId: "staff",
        decision: "REPORT_CLEARED",
        content: authored("The quoted allegation is unsubstantiated."),
        createdAt: earlier,
      },
    ]);
    await db.insert(conversation).values({ id: "quoted-thread", title: "Support" });
    await db.insert(supportTicket).values({
      id: "quoted-ticket",
      title: "Account question",
      description: authored("I disclosed our shared household."),
      category: "ACCOUNT_ISSUE",
      createdByUserId: "subject",
      conversationId: "quoted-thread",
      createdAt: earlier,
      updatedAt: earlier,
    });
    await db.insert(conversationComment).values([
      {
        id: "quoted-reply",
        conversationId: "quoted-thread",
        authorId: "subject",
        userId: "subject",
        content: authored(reply),
        createdAt: earlier,
      },
      {
        id: "quote-only",
        conversationId: "quoted-thread",
        authorId: "subject",
        userId: "subject",
        content: quoted,
        createdAt: earlier,
      },
    ]);
    const result = await loadModerationAccountContext(db, "subject", until);
    expect(result.cases?.[0]?.staffReason?.text).toBe(
      "The quoted allegation is unsubstantiated.",
    );
    expect(
      result.exculpatoryContext?.responses.find(
        (entry) => entry.id === "quoted-appeal",
      ),
    ).toMatchObject({
      author: "subject",
      excerpt: { text: "I deny the quoted allegation.", isExcerpt: true },
    });
    const ticket = result.exculpatoryContext?.supportTickets[0];
    expect(ticket?.description.text).toBe("I disclosed our shared household.");
    expect(ticket?.replies.find((entry) => entry.id === "quoted-reply")).toMatchObject({
      author: "subject",
      excerpt: {
        text: reply.slice(0, MODERATION_ACCOUNT_REASON_LIMIT),
        isExcerpt: true,
      },
    });
    expect(
      ticket?.replies.find((entry) => entry.id === "quote-only")?.excerpt.text,
    ).toBe("");
    expect(JSON.stringify(result)).not.toContain("Quoted accusation");
    expect(JSON.stringify(result)).not.toContain("Another quoted allegation");
    expect(result.limitations.join(" ")).toContain("Quoted blocks are omitted");
  });

  it("retains staff-cleared cases separately when active sanctions fill the history budget", async () => {
    const db = await getTestDatabase();
    await db
      .insert(userReport)
      .values([
        ...Array.from({ length: MODERATION_ACCOUNT_CASE_LIMIT + 1 }, (_, index) =>
          report(`active-${index}`, { status: "BAN_ACTIVATED", banEnd: later }),
        ),
        report("exonerated", { status: "REPORT_CLEARED" }),
      ]);
    await db.insert(userReportComment).values({
      id: "exoneration",
      reportId: "exonerated",
      userId: "staff",
      decision: "REPORT_CLEARED",
      content: "The alleged behavior belonged to a different person.",
      createdAt: earlier,
    });
    const result = await loadModerationAccountContext(db, "subject", until);
    expect(result.cases?.some((entry) => entry.caseId === "exonerated")).toBe(false);
    expect(result.exculpatoryContext?.clearedCases).toEqual([
      expect.objectContaining({ caseId: "exonerated", state: "cleared_by_staff" }),
    ]);
    expect(
      result.exculpatoryContext?.responses.some((entry) => entry.id === "exoneration"),
    ).toBe(true);
  });

  it("reports missing subjects and unavailable context without leaking query parameters or blocking triage", async () => {
    const db = await getTestDatabase();
    expect((await loadModerationAccountContext(db, "missing", until)).status).toBe(
      "subject_missing",
    );
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    const failed = {
      ...db,
      query: {
        ...db.query,
        userData: {
          findFirst: () => {
            throw new Error(`Sensitive query ${ip} ${discordId}`);
          },
        },
      },
    } as unknown as typeof db;
    const evidence = buildModerationEvidence({
      system: "forumPost",
      reportedUserId: "subject",
      infraction: { content: "Primary evidence" },
      observedAt: until,
    });
    const result = await enrichModerationEvidence(failed, evidence);
    expect(result.target.content).toBe("Primary evidence");
    expect(result.accountContext?.status).toBe("unavailable");
    expect(String(capture.mock.calls[0]?.[0])).not.toContain(ip);
  });
});

it("decodes string-valued PlanetScale match flags without promoting a network match to verified identity", async () => {
  const transport = new Client({
    host: "fixture.invalid",
    username: "fixture",
    password: "fixture",
  });
  const execute = vi.spyOn(transport, "execute").mockResolvedValue({
    rows: [
      [
        "deleted",
        "case",
        "BAN",
        "2026-12-10 12:00:00.000",
        "2026-12-08 12:00:00.000",
        [],
        "0",
        "0",
        "1",
      ],
    ],
  } as never);
  try {
    const db = drizzle(transport, { schema });
    const result = await listModerationRetainedSanctions(
      db,
      "subject",
      [],
      ["fixture-hash"],
      until,
    );
    expect(result[0]).toMatchObject({
      sameAccount: false,
      identityMatch: false,
      networkMatch: true,
    });
  } finally {
    execute.mockRestore();
  }
});
