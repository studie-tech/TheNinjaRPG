import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { Client } from "@planetscale/database";
import * as Sentry from "@sentry/nextjs";
import { drizzle } from "drizzle-orm/planetscale-serverless";
import {
  MODERATION_ACCOUNT_CASE_LIMIT,
  MODERATION_RELATED_ACCOUNT_LIMIT,
  TERR_BOT_ID,
} from "@/drizzle/constants";
import * as schema from "@/drizzle/schema";
import {
  discordLink,
  discordLinkHistory,
  historicalIp,
  sanctionTombstone,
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
        content: `Harassment after warning. IP ${ip}, ${discordId}, private@example.com https://example.com/private`,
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
      "private@example.com",
      "https://example.com/private",
    ])
      expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain("Unverified allegation");
  });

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
