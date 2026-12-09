import { beforeEach, expect, it } from "bun:test";
import { eq, type SQL, sql } from "drizzle-orm";
import { MAP_WAKE_ISLAND_SECTOR, type SECTOR_TYPES } from "@/drizzle/constants";
import { userData, village, warCamp } from "@/drizzle/schema";
import { sleepLocationError } from "@/libs/home";
import {
  minigameEligibility,
  minigameLeaveSeenAt,
  minigameLive,
  minigamePvpAllowed,
  minigameTargetAvailable,
  sleepLocationSql,
  sweepLapsedMinigame,
} from "@/queries/minigame";
import { fetchSectorVillage } from "@/queries/village";
import { insertUsers } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  queryRawSql,
  resetTables,
} from "../setup/testDatabase";

const userId = "mg-player";

/** Evaluate one fragment for the test player. */
const evaluate = async (fragment: SQL) => {
  const db = await getTestDatabase();
  const [row] = await db
    .select({ value: fragment })
    .from(userData)
    .where(eq(userData.userId, userId));
  return row?.value === null ? null : Boolean(Number(row?.value));
};

/** Set the player's status and the age of their presence in seconds (null: none). */
const presence = async (status: "AWAKE" | "MINIGAME", ageSeconds: number | null) => {
  const db = await getTestDatabase();
  await db
    .update(userData)
    .set({
      status,
      minigameSeenAt:
        ageSeconds === null ? null : sql`NOW(3) - INTERVAL ${ageSeconds} SECOND`,
    })
    .where(eq(userData.userId, userId));
};

/** Seconds between the stored presence and now (positive: in the past). */
const storedAge = async () => {
  const [row] = await queryRawSql<{ age: string | number }>(
    `SELECT TIMESTAMPDIFF(SECOND, minigameSeenAt, NOW(3)) AS age FROM UserData WHERE userId = '${userId}'`,
  );
  return Number(row?.age);
};

describeWithDatabase("minigame SQL fragments", () => {
  beforeEach(async () => {
    await resetTables(userData, village, warCamp);
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home", name: "Home", sector: 5, kageId: "k", type: "VILLAGE" },
      { id: "other", name: "Other", sector: 6, kageId: "k", type: "VILLAGE" },
      { id: "hideout", name: "Hideout", sector: 7, kageId: "k", type: "HIDEOUT" },
      {
        id: "wake",
        name: "Wake",
        sector: MAP_WAKE_ISLAND_SECTOR,
        kageId: "k",
        type: "SAFEZONE",
      },
    ]);
    await insertUsers([
      {
        userId,
        username: userId,
        status: "AWAKE",
        rank: "CHUNIN",
        villageId: "home",
        sector: 5,
      },
    ]);
  });

  it("matches toggleSleep's location rule, with Wake Island for minigames only", async () => {
    const db = await getTestDatabase();
    const homes: Record<
      string,
      { sector: number; type: (typeof SECTOR_TYPES)[number] }
    > = {
      5: { sector: 5, type: "VILLAGE" },
      6: { sector: 6, type: "VILLAGE" },
      7: { sector: 7, type: "HIDEOUT" },
      [MAP_WAKE_ISLAND_SECTOR]: { sector: MAP_WAKE_ISLAND_SECTOR, type: "SAFEZONE" },
    };
    const cases = [
      { isOutlaw: false, sector: 5, name: "own village" },
      { isOutlaw: false, sector: 6, name: "another village" },
      { isOutlaw: true, sector: 40, name: "outlaw in the wilderness" },
      { isOutlaw: true, sector: 7, name: "outlaw at a hideout" },
      { isOutlaw: true, sector: 6, name: "outlaw in a village" },
      { isOutlaw: false, sector: MAP_WAKE_ISLAND_SECTOR, name: "Wake Island" },
      { isOutlaw: true, sector: MAP_WAKE_ISLAND_SECTOR, name: "outlaw on Wake Island" },
      { isOutlaw: true, sector: 335, name: "war-torn battleground" },
    ];
    for (const entry of cases) {
      await db
        .update(userData)
        .set({ isOutlaw: entry.isOutlaw, sector: entry.sector })
        .where(eq(userData.userId, userId));
      const expected =
        sleepLocationError(
          { isOutlaw: entry.isOutlaw, sector: entry.sector, village: { sector: 5 } },
          homes[entry.sector]?.type,
        ) === null;
      expect({ name: entry.name, value: await evaluate(sleepLocationSql()) }).toEqual({
        name: entry.name,
        value: expected,
      });
      expect({
        name: entry.name,
        value: await evaluate(minigameEligibility().sleepLocation),
      }).toEqual({
        name: entry.name,
        value: expected || entry.sector === MAP_WAKE_ISLAND_SECTOR,
      });
    }
  });

  it("agrees with toggleSleep's village lookup for outlaws by sector type", async () => {
    // `Village_sector_key` keeps one village per sector.
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "o", name: "O", sector: 50, kageId: "k", type: "OUTLAW" },
      { id: "s", name: "S", sector: 51, kageId: "k", type: "STRONGHOLD" },
      { id: "v", name: "V", sector: 52, kageId: "k", type: "VILLAGE" },
    ]);
    for (const sector of [50, 51, 52, 53]) {
      await db
        .update(userData)
        .set({ isOutlaw: true, sector })
        .where(eq(userData.userId, userId));
      const first = await fetchSectorVillage(db, sector);
      const expected =
        sleepLocationError({ isOutlaw: true, sector }, first?.type) === null;
      expect({ sector, value: await evaluate(sleepLocationSql()) }).toEqual({
        sector,
        value: expected,
      });
    }
  });

  it("refuses eligibility in a sector with an unresolved war camp", async () => {
    const db = await getTestDatabase();
    expect(await evaluate(minigameEligibility().noWarCamp)).toBe(true);
    await db.insert(warCamp).values({
      id: "camp",
      warId: "w",
      sector: 5,
      guardianId: "g",
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3_600_000),
    });
    expect(await evaluate(minigameEligibility().noWarCamp)).toBe(false);
    await db.update(warCamp).set({ resolvedAt: new Date() });
    expect(await evaluate(minigameEligibility().noWarCamp)).toBe(true);
  });

  it("is NULL-safe for a missing presence and missing timers", async () => {
    await presence("MINIGAME", null);
    expect(await evaluate(minigameLive())).toBe(false);
    expect(await evaluate(sql`NOT ${minigameLive()}`)).toBe(true);
    expect(await evaluate(minigameTargetAvailable())).toBe(true);
    expect(await evaluate(minigamePvpAllowed())).toBe(true);
    expect(await evaluate(minigameEligibility().notAggressor)).toBe(true);
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ bracketImmunityLiftedUntil: new Date(Date.now() + 60_000) })
      .where(eq(userData.userId, userId));
    expect(await evaluate(minigameEligibility().notAggressor)).toBe(false);
  });

  it("stores now for a live leave and the lapse moment for a lapsed one", async () => {
    const db = await getTestDatabase();
    const leave = () =>
      db
        .update(userData)
        .set({ status: "AWAKE", minigameSeenAt: minigameLeaveSeenAt() })
        .where(eq(userData.userId, userId));
    await presence("MINIGAME", 60);
    await leave();
    expect(await storedAge()).toBe(0);
    await presence("MINIGAME", 20 * 60);
    await leave();
    expect(await storedAge()).toBe(12 * 60);
  });

  it("refuses PvP 1 s after a leave or a lapse and allows it after 61 s", async () => {
    await presence("MINIGAME", 60);
    expect(await evaluate(minigamePvpAllowed())).toBe(false);
    expect(await evaluate(minigameTargetAvailable())).toBe(false);
    await presence("AWAKE", 1);
    expect(await evaluate(minigamePvpAllowed())).toBe(false);
    await presence("AWAKE", 61);
    expect(await evaluate(minigamePvpAllowed())).toBe(true);
    await presence("MINIGAME", 8 * 60 + 1);
    expect(await evaluate(minigameTargetAvailable())).toBe(true);
    expect(await evaluate(minigamePvpAllowed())).toBe(false);
    await presence("MINIGAME", 8 * 60 + 61);
    expect(await evaluate(minigamePvpAllowed())).toBe(true);
  });

  it("sweeps lapsed presences only, recording the lapse moment", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "mg-live", username: "mg-live", status: "MINIGAME" }]);
    await db
      .update(userData)
      .set({ minigameSeenAt: sql`NOW(3)` })
      .where(eq(userData.userId, "mg-live"));
    await presence("MINIGAME", 10 * 60);
    await sweepLapsedMinigame(db);
    const rows = await db
      .select({ userId: userData.userId, status: userData.status })
      .from(userData);
    expect(Object.fromEntries(rows.map((row) => [row.userId, row.status]))).toEqual({
      [userId]: "AWAKE",
      "mg-live": "MINIGAME",
    });
    expect(await storedAge()).toBe(2 * 60);
  });

  it("keeps the rollback statement idempotent", async () => {
    await presence("MINIGAME", 60);
    const rollback = "UPDATE UserData SET status='AWAKE' WHERE status='MINIGAME'";
    await queryRawSql(rollback);
    await queryRawSql(rollback);
    const db = await getTestDatabase();
    const [row] = await db
      .select({ status: userData.status })
      .from(userData)
      .where(eq(userData.userId, userId));
    expect(row?.status).toBe("AWAKE");
  });
});
