import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { KAGE_DEFAULT_PRESTIGE } from "@/drizzle/constants";
import { actionLog, staffAudit, userData, village } from "@/drizzle/schema";
import { kageRouter } from "@/server/api/routers/kage";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const OUTGOING_KAGE_PRESTIGE = 700_000;

describeWithDatabase("staff kage takeover", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(async () => {
    await resetTables(staffAudit, actionLog, userData, village);
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: "takeover-village",
      name: "Takeover village",
      kageId: "outgoing-kage",
      type: "VILLAGE",
    });
    await insertUsers([
      {
        userId: "outgoing-kage",
        villageId: "takeover-village",
        rank: "JONIN",
        villagePrestige: OUTGOING_KAGE_PRESTIGE,
      },
      {
        userId: "staff",
        villageId: "takeover-village",
        rank: "JONIN",
        isElder: true,
        role: "CONTENT",
        villagePrestige: 0,
      },
    ]);
  });

  it("keeps the sitting kage's tenure, schedule and ledger unchanged", async () => {
    const db = await getTestDatabase();
    const leaderUpdatedAt = new Date("2020-01-01T00:00:00Z");
    const kageSchedule = {
      kageId: "staff",
      tenure: leaderUpdatedAt.toISOString(),
      windows: [{ day: 1, hour: 12 }],
      publishedAt: leaderUpdatedAt.toISOString(),
      missedStarts: 0,
      paused: false,
      observedAt: leaderUpdatedAt.toISOString(),
    };
    await db.update(village).set({ kageId: "staff", leaderUpdatedAt, kageSchedule });
    const before = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    const result = await (await callerFor(kageRouter, "staff")).takeKage({
      reason: "Keep the current appointment",
    });
    expect(result).toMatchObject({
      success: false,
      message: "You are already the kage",
    });
    expect(await db.query.village.findFirst()).toMatchObject({
      leaderUpdatedAt,
      kageSchedule,
    });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }),
    ).toEqual(before);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
  });

  it("seats the staff member without touching the outgoing kage's prestige", async () => {
    const caller = await callerFor(kageRouter, "staff");
    const result = await caller.takeKage({ reason: "Testing village wars" });
    expect(result.success).toBe(true);

    const db = await getTestDatabase();
    const [storedVillage, outgoing, staff, logs] = await Promise.all([
      db.query.village.findFirst({ where: eq(village.id, "takeover-village") }),
      db.query.userData.findFirst({ where: eq(userData.userId, "outgoing-kage") }),
      db.query.userData.findFirst({ where: eq(userData.userId, "staff") }),
      db.query.actionLog.findMany(),
    ]);
    expect(storedVillage?.kageId).toBe("staff");
    expect(outgoing?.villagePrestige).toBe(OUTGOING_KAGE_PRESTIGE);
    expect(staff?.rank).toBe("JONIN");
    expect(staff?.isElder).toBe(false);
    expect(staff?.villagePrestige).toBe(KAGE_DEFAULT_PRESTIGE);
    expect(logs).toHaveLength(1);
    expect(await db.query.staffAudit.findFirst()).toMatchObject({
      kind: "KAGE_APPOINTMENT",
      actorId: "staff",
      targetId: "staff",
      isPublic: true,
      appliedAt: expect.any(Date),
      changes: expect.arrayContaining([
        { field: "isKage", before: false, after: true },
        { field: "villagePrestige", before: 0, after: KAGE_DEFAULT_PRESTIGE },
      ]),
    });
  });

  it("accepts fractional stored prestige without weakening its snapshot guard", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ villagePrestige: 0.1 })
      .where(eq(userData.userId, "staff"));
    expect(
      (
        await (
          await callerFor(kageRouter, "staff")
        ).takeKage({ reason: "Testing village wars" })
      ).success,
    ).toBe(true);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))
        ?.villagePrestige,
    ).toBe(KAGE_DEFAULT_PRESTIGE);
    expect((await db.query.staffAudit.findFirst())?.changes).toContainEqual({
      field: "villagePrestige",
      before: 0.1,
      after: KAGE_DEFAULT_PRESTIGE,
    });
  });

  it("uses canonical recovery for the incoming Kage office", async () => {
    const db = await getTestDatabase();
    await fetchUpdatedUser({ client: db, userId: "staff" });
    const result = await (await callerFor(kageRouter, "staff")).takeKage({
      reason: "Testing village wars",
    });
    expect(result.success).toBe(true);
    expect(result).not.toHaveProperty("userPatch");
    expect(result).not.toHaveProperty("userDelta");
    expect(await db.query.village.findFirst()).toMatchObject({ kageId: "staff" });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }),
    ).toMatchObject({ rank: "JONIN", villagePrestige: KAGE_DEFAULT_PRESTIGE });
    expect(await db.query.actionLog.findMany()).toHaveLength(1);
  });
});
