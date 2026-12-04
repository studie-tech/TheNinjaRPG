import { afterEach, beforeEach, expect, it, setSystemTime } from "bun:test";
import { eq } from "drizzle-orm";
import { FACTION_RAID_MAX_DAYS } from "@/drizzle/constants";
import { notification, territoryWar, userData, village, war } from "@/drizzle/schema";
import { incrementNotificationCounters } from "@/queries/misc";
import {
  consumeUserAnnouncements,
  deliverUserAnnouncements,
  listUserAnnouncements,
} from "@/server/utils/profile";
import { defaultWarRules } from "@/validators/war";
import { insertUsers } from "../../setup/factories";
import { aroundStatements } from "../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";

const playerId = "announcement-reader";
const otherId = "announcement-other";
const readPlayer = async (userId = playerId) => {
  const db = await getTestDatabase();
  return (await db.query.userData.findFirst({ where: eq(userData.userId, userId) }))!;
};
const publish = async (
  content: string,
  recipients: string[],
  metadata: Partial<typeof notification.$inferInsert> = {},
) => {
  const db = await getTestDatabase();
  const [row] = await db
    .insert(notification)
    .values({ userId: "announcement-author", content, ...metadata })
    .$returningId();
  await incrementNotificationCounters(db, row!.id, recipients);
  return row!.id;
};

describeWithDatabase("addressed announcement delivery", () => {
  const reset = () => resetTables(notification, territoryWar, war, village, userData);
  beforeEach(async () => {
    await reset();
    await insertUsers([{ userId: playerId }, { userId: otherId }]);
  });
  afterEach(reset);

  it("delivers exact recipient IDs despite intervening global feed rows", async () => {
    const db = await getTestDatabase();
    const intended = await publish("Your village's war", [playerId]);
    await publish("Another village's war", [otherId]);
    await publish("Private council result", [otherId]);
    expect((await readPlayer()).unreadNotificationIds).toEqual([intended]);
    const snapshot = await readPlayer();
    const read = await recordQueries(() => consumeUserAnnouncements(db, snapshot));
    expect(read.result?.announcements.map((entry) => entry.name)).toEqual([
      "Your village's war",
    ]);
    expect(read.statements).toHaveLength(2);
    expect((await readPlayer()).unreadNotificationIds).toEqual([]);
    expect((await readPlayer(otherId)).unreadNotifications).toBe(2);
  });

  it("summarizes an offline backlog once, including recruitment feedback", async () => {
    const db = await getTestDatabase();
    await publish("First result", [playerId]);
    await publish("Second result", [playerId]);
    await db
      .update(userData)
      .set({ unreadRecruitRewards: 1 })
      .where(eq(userData.userId, playerId));
    const snapshot = await readPlayer();
    const receipts = await Promise.all([
      consumeUserAnnouncements(db, snapshot),
      consumeUserAnnouncements(db, snapshot),
    ]);
    expect(receipts.filter(Boolean)).toHaveLength(1);
    const announcements = receipts.find(Boolean)?.announcements;
    expect(announcements).toHaveLength(1);
    expect(announcements?.[0]?.name).toContain("2 new announcements");
    expect(announcements?.[0]?.name).toContain("1 recruit milestone reward");
    expect(announcements?.[0]?.toastId).toBeTruthy();
    expect(await consumeUserAnnouncements(db, await readPlayer())).toEqual({
      announcements: [],
    });
  });

  it("keeps new arrivals pending and rejects stale claims even when counts match again", async () => {
    const db = await getTestDatabase();
    await publish("Old result", [playerId]);
    const stale = await readPlayer();
    const loaded = await listUserAnnouncements(db, stale);
    await publish("New result", [playerId]);
    expect(await deliverUserAnnouncements(db, stale, loaded)).toBeUndefined();
    expect((await readPlayer()).unreadNotifications).toBe(2);
    await consumeUserAnnouncements(db, await readPlayer());
    const newest = await publish("Newest result", [playerId]);
    expect((await readPlayer()).unreadNotifications).toBe(1);
    expect(await deliverUserAnnouncements(db, stale, loaded)).toBeUndefined();
    expect((await readPlayer()).unreadNotificationIds).toEqual([newest]);
  });

  it("checks expiry after a delayed counter claim while preserving its receipt time", async () => {
    const db = await getTestDatabase();
    const startedAt = new Date("2026-12-01T00:00:00.000Z");
    await publish("Expiring invitation", [playerId], {
      expiresAt: new Date(startedAt.getTime() + 100),
    });
    const snapshot = await readPlayer();
    try {
      setSystemTime(startedAt);
      const loaded = await listUserAnnouncements(db, snapshot);
      expect(loaded).toHaveLength(1);
      const delayed = aroundStatements(db, userData, async (run) => {
        const result = await run();
        setSystemTime(startedAt.getTime() + 200);
        return result;
      });
      const receipt = await deliverUserAnnouncements(delayed, snapshot, loaded);
      expect(receipt?.claimedAt).toEqual(startedAt);
      expect(receipt?.announcements).toEqual([]);
      expect(await readPlayer()).toMatchObject({
        unreadNotifications: 0,
        unreadNotificationIds: [],
        updatedAt: startedAt,
      });
    } finally {
      setSystemTime();
    }
  });

  it("appends concurrent deliveries atomically without dropping either ID", async () => {
    const db = await getTestDatabase();
    const rows = await db
      .insert(notification)
      .values([
        { userId: otherId, content: "First" },
        { userId: otherId, content: "Second" },
      ])
      .$returningId();
    await Promise.all(
      rows.map((row) => incrementNotificationCounters(db, row.id, [playerId])),
    );
    expect((await readPlayer()).unreadNotificationIds.sort()).toEqual(
      rows.map((row) => row.id).sort(),
    );
    expect((await readPlayer()).unreadNotifications).toBe(2);
  });

  it("clears unidentified backlog without guessing recipients from the global feed", async () => {
    const db = await getTestDatabase();
    await publish("Not for this player", [otherId]);
    await db
      .update(userData)
      .set({ unreadNotifications: 20 })
      .where(eq(userData.userId, playerId));
    expect(
      (await consumeUserAnnouncements(db, await readPlayer()))?.announcements,
    ).toEqual([]);
    expect((await readPlayer()).unreadNotifications).toBe(0);
  });

  it("suppresses expired, resolved and deleted battle invitations while retaining live ones", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "a", name: "Attacker", sector: 1, kageId: otherId, tokens: 1 },
      { id: "b", name: "Defender", sector: 2, kageId: otherId, tokens: 1 },
    ]);
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 3600_000);
    await db.insert(territoryWar).values([
      {
        id: "live",
        predecessorId: "initial",
        sector: 1,
        guardianId: otherId,
        startsAt: past,
        endsAt: future,
      },
      {
        id: "expired",
        sector: 2,
        guardianId: otherId,
        startsAt: past,
        endsAt: past,
        predecessorId: "live",
      },
      {
        id: "resolved",
        sector: 3,
        guardianId: otherId,
        startsAt: past,
        endsAt: future,
        resolvedAt: past,
        predecessorId: "expired",
      },
    ]);
    await db.insert(war).values([
      {
        id: "war-live",
        attackerVillageId: "a",
        defenderVillageId: "b",
        status: "ACTIVE",
        type: "SECTOR_WAR",
      },
      {
        id: "war-ended",
        attackerVillageId: "c",
        defenderVillageId: "d",
        status: "ACTIVE",
        type: "SECTOR_WAR",
        endedAt: past,
      },
    ]);
    await db.insert(war).values([
      {
        id: "war-deadline",
        attackerVillageId: "a",
        defenderVillageId: "b",
        status: "ACTIVE",
        type: "VILLAGE_WAR",
        rules: { ...defaultWarRules, durationDays: 1 },
        combatStartedAt: new Date(Date.now() - 2 * 86400_000),
      },
      {
        id: "raid-deadline",
        attackerVillageId: "a",
        defenderVillageId: "b",
        status: "ACTIVE",
        type: "WAR_RAID",
        startedAt: new Date(Date.now() - (FACTION_RAID_MAX_DAYS + 1) * 86400_000),
      },
      {
        id: "war-defeated",
        attackerVillageId: "a",
        defenderVillageId: "b",
        status: "ACTIVE",
        type: "SECTOR_WAR",
        defenderWarHealth: 0,
      },
    ]);
    for (const id of ["live", "expired", "resolved", "deleted"])
      await publish(`Territory ${id}`, [playerId], {
        territoryWarId: id,
        expiresAt: future,
      });
    for (const id of [
      "war-live",
      "war-ended",
      "war-deleted",
      "war-deadline",
      "raid-deadline",
      "war-defeated",
    ])
      await publish(id, [playerId], { invitationWarId: id });
    await publish("Expired timed invitation", [playerId], { expiresAt: past });
    const snapshot = await readPlayer();
    expect(
      (await listUserAnnouncements(db, snapshot)).map((row) => row.content).sort(),
    ).toEqual(["Territory live", "war-live"]);
    const receipt = await consumeUserAnnouncements(db, snapshot);
    expect(receipt?.announcements).toHaveLength(1);
    expect(receipt?.announcements[0]?.name).toContain("2 new announcements");
    expect(await readPlayer()).toMatchObject({
      unreadNotifications: 0,
      unreadNotificationIds: [],
    });
  });

  it("suppresses treasury defeats only for wars without objective rules", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "funded", name: "Funded", sector: 1, kageId: otherId, tokens: 1 },
      { id: "empty", name: "Empty", sector: 2, kageId: otherId, tokens: 0 },
      { id: "indebted", name: "Indebted", sector: 3, kageId: otherId, tokens: -1 },
    ]);
    for (const type of ["VILLAGE_WAR", "SECTOR_WAR"] as const) {
      for (const side of ["attacker", "defender"] as const) {
        const id = `${type}-${side}-empty`;
        await db.insert(war).values({
          id,
          attackerVillageId: side === "attacker" ? "empty" : "funded",
          defenderVillageId: side === "defender" ? "empty" : "funded",
          status: "ACTIVE",
          type,
        });
        await publish(id, [playerId], { invitationWarId: id });
      }
    }
    await db.insert(war).values([
      {
        id: "negative-treasury",
        attackerVillageId: "indebted",
        defenderVillageId: "funded",
        status: "ACTIVE",
        type: "VILLAGE_WAR",
      },
      {
        id: "raid-empty-treasuries",
        attackerVillageId: "empty",
        defenderVillageId: "indebted",
        status: "ACTIVE",
        type: "WAR_RAID",
      },
      {
        id: "objective-empty-treasuries",
        attackerVillageId: "empty",
        defenderVillageId: "indebted",
        status: "ACTIVE",
        type: "VILLAGE_WAR",
        rules: defaultWarRules,
        combatStartedAt: new Date(),
      },
    ]);
    for (const id of [
      "negative-treasury",
      "raid-empty-treasuries",
      "objective-empty-treasuries",
    ])
      await publish(id, [playerId], { invitationWarId: id });
    await publish("War result", [playerId]);

    const snapshot = await readPlayer();
    const read = await recordQueries(() => listUserAnnouncements(db, snapshot));
    expect(read.result.map((row) => row.content).sort()).toEqual([
      "War result",
      "objective-empty-treasuries",
      "raid-empty-treasuries",
    ]);
    expect(read.statements).toHaveLength(1);
    await consumeUserAnnouncements(db, snapshot);
    expect(await readPlayer()).toMatchObject({
      unreadNotifications: 0,
      unreadNotificationIds: [],
    });
  });
});
