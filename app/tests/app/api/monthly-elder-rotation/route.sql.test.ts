import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { GET } from "@/app/api/monthly-elder-rotation/route";
import { actionLog, clan, userData, village } from "@/drizzle/schema";
import * as gamesettings from "@/libs/gamesettings";
import * as elderQueries from "@/queries/elder";
import { insertClans, insertUsers } from "../../../setup/factories";
import { timerClaimFixture } from "../../../setup/gameTimers";
import { resetServerModuleStubs, stubCronAuth } from "../../../setup/serverModules";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const now = new Date("2026-10-28T12:00:00.000Z");
const request = () => new Request("https://example.com/api/monthly-elder-rotation");

describeWithDatabase("monthly elder rotation log", () => {
  beforeEach(async () => {
    setSystemTime(now);
    await resetTables(actionLog, clan, userData, village);
    stubCronAuth(() => null);
    vi.spyOn(gamesettings, "lockWithMonthlyTimer").mockResolvedValue({
      ...timerClaimFixture(),
      isNewMonth: true,
      prevTime: new Date(0),
      response: Response.json("Ready"),
    });
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: "rotation-village",
      name: "Rotation village",
      kageId: "rotation-kage",
    });
    await insertClans(
      [
        {
          id: "kept",
          leaderId: "stays-leader",
          elderNomineeId: "renominated",
          rank: 1,
        },
        {
          id: "banned",
          leaderId: "stays-leader",
          elderNomineeId: "banned-nominee",
          rank: 2,
        },
        { id: "anbu", leaderId: "anbu-leader", elderNomineeId: null, rank: 3 },
      ].map(({ rank, ...entry }) => ({
        ...entry,
        name: `Clan ${entry.id}`,
        founderId: entry.leaderId,
        villageId: "rotation-village",
        elderCutoffRank: rank,
        activityPoints: 10,
      })),
    );
    await insertUsers(
      [
        {
          userId: "renominated",
          rank: "JONIN" as const,
          isElder: true,
          clanId: "kept",
        },
        { userId: "retiring", rank: "JONIN" as const, isElder: true, clanId: "kept" },
        {
          userId: "banned-nominee",
          rank: "JONIN" as const,
          clanId: "banned",
          isBanned: true,
        },
        {
          userId: "anbu-leader",
          rank: "JONIN" as const,
          clanId: "anbu",
          anbuId: "squad",
        },
      ].map((user) => ({
        ...user,
        username: user.userId,
        villageId: "rotation-village",
      })),
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    resetServerModuleStubs();
    setSystemTime();
  });

  it("skips a nominee who becomes Kage after the village snapshot and records the lost appointment", async () => {
    const db = await getTestDatabase();
    const readVillages = elderQueries.listVillageForHandleCutoff;
    vi.spyOn(elderQueries, "listVillageForHandleCutoff").mockImplementation(((client) =>
      (async () => {
        const villages = await readVillages(client);
        await db
          .update(village)
          .set({ kageId: "renominated" })
          .where(eq(village.id, "rotation-village"));
        return villages;
      })()) as typeof readVillages);
    expect((await GET(request())).status).toBe(200);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "renominated") }),
    ).toMatchObject({ isElder: false });
    const logs = await db.query.actionLog.findMany({
      where: eq(actionLog.userId, "renominated"),
    });
    expect(logs.some((log) => log.relatedMsg?.includes("promoted"))).toBe(false);
    expect(logs.find((log) => log.relatedMsg?.includes("skipped"))?.changes).toContain(
      "Reason: Eligibility changed before appointment",
    );
  });

  it("logs demotions, promotions and skipped nominees with the rank changes", async () => {
    expect((await GET(request())).status).toBe(200);
    const db = await getTestDatabase();
    const users = await db.query.userData.findMany({
      columns: { userId: true, rank: true, isElder: true },
    });
    expect(Object.fromEntries(users.map((user) => [user.userId, user.rank]))).toEqual({
      renominated: "JONIN",
      retiring: "JONIN",
      "banned-nominee": "JONIN",
      "anbu-leader": "JONIN",
    });
    expect(users.filter((user) => user.isElder).map((user) => user.userId)).toEqual([
      "renominated",
    ]);
    const rows = await db.query.actionLog.findMany({
      where: eq(actionLog.tableName, "village"),
    });
    expect(rows.every((row) => row.relatedId === "rotation-village")).toBe(true);
    expect(rows.map((row) => `${row.userId}: ${row.relatedMsg}`).sort()).toEqual([
      "anbu-leader: anbu-leader skipped as elder nominee",
      "banned-nominee: banned-nominee skipped as elder nominee",
      "renominated: renominated demoted from elder",
      "renominated: renominated promoted to elder",
      "retiring: retiring demoted from elder",
    ]);
    const skipped = rows.filter(
      (row) => row.userId === "anbu-leader" || row.userId === "banned-nominee",
    );
    expect(
      skipped
        .flatMap((row) => row.changes as string[])
        .filter((line) => line.startsWith("Reason: "))
        .sort(),
    ).toEqual(["Reason: Banned", "Reason: In ANBU"]);
    const clans = await db.query.clan.findMany({
      where: inArray(clan.id, ["kept", "banned", "anbu"]),
    });
    expect(
      clans.every(
        (entry) => entry.elderNomineeId === null && entry.activityPoints === 0,
      ),
    ).toBe(true);
  });
});
