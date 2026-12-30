import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  JUTSU_TRANSFER_COST,
  JUTSU_TRANSFER_FREE,
  JUTSU_TRANSFER_MINIMUM_LEVEL,
} from "@/drizzle/constants";
import { actionLog, jutsu, userData, userJutsu, userQueue } from "@/drizzle/schema";
import { filterFreeJutsuTransfers, JUTSU_FREE_TRANSFER_MARKER } from "@/libs/jutsu";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { insertJutsus, insertUsers, jutsuRow } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const USER = "transfer-quota-owner";
const REPUTATION = 100;
const transferInput = { fromJutsuId: "source", toJutsuId: "target", transferLevels: 1 };

/** A free transfer log, as another request of the same player writes it. */
const freeTransferLog = () => ({
  id: nanoid(),
  userId: USER,
  tableName: "userjutsu",
  changes: [`Transferred 1 level(s). ${JUTSU_FREE_TRANSFER_MARKER}`],
  relatedId: USER,
  relatedMsg: "JutsuLevelTransfer",
});

const transferLogs = async () =>
  (await getTestDatabase()).query.actionLog.findMany({
    where: eq(actionLog.userId, USER),
  });

const reputation = async () =>
  (await (
    await getTestDatabase()
  ).query.userData.findFirst({
    where: eq(userData.userId, USER),
  }))!.reputationPoints;

describeWithDatabase("jutsu transfer free quota", () => {
  beforeEach(async () => {
    await resetTables(userQueue, userJutsu, jutsu, actionLog, userData);
    await insertUsers([
      {
        userId: USER,
        username: USER,
        rank: "JONIN",
        level: 50,
        role: "USER",
        federalStatus: "NONE",
        status: "AWAKE",
        reputationPoints: REPUTATION,
      },
    ]);
    await insertJutsus([
      jutsuRow("source", { jutsuRank: "A" }),
      jutsuRow("target", { jutsuRank: "A" }),
    ]);
    await (await getTestDatabase()).insert(userJutsu).values([
      {
        id: "owned-source",
        userId: USER,
        jutsuId: "source",
        level: JUTSU_TRANSFER_MINIMUM_LEVEL + 5,
      },
      { id: "owned-target", userId: USER, jutsuId: "target", level: 1 },
    ]);
  });

  it("records a free transfer while the quota lasts", async () => {
    const caller = await callerFor(jutsuRouter, USER);
    const result = await caller.transferLevel(transferInput);
    expect(result).toMatchObject({
      success: true,
      message: "Level transferred for free",
    });
    expect(filterFreeJutsuTransfers(await transferLogs())).toHaveLength(1);
    expect(await reputation()).toBe(REPUTATION);
  });

  it("refuses a free transfer whose last free slot another transfer claimed first", async () => {
    const db = await getTestDatabase();
    await db
      .insert(actionLog)
      .values(
        Array.from({ length: JUTSU_TRANSFER_FREE.NONE - 1 }, () => freeTransferLog()),
      );
    const raced = beforeStatements(db, actionLog, [
      () => db.insert(actionLog).values(freeTransferLog()),
    ]);
    const result = await callerForDatabase(jutsuRouter, USER, raced).transferLevel(
      transferInput,
    );
    expect(result).toMatchObject({ success: false });
    expect(filterFreeJutsuTransfers(await transferLogs())).toHaveLength(
      JUTSU_TRANSFER_FREE.NONE,
    );
    const levels = await db.query.userJutsu.findMany({
      where: eq(userJutsu.userId, USER),
    });
    expect(levels.find((row) => row.id === "owned-target")?.level).toBe(1);
    expect(await reputation()).toBe(REPUTATION);
  });

  it("charges reputation once the free quota is used", async () => {
    const db = await getTestDatabase();
    await db
      .insert(actionLog)
      .values(
        Array.from({ length: JUTSU_TRANSFER_FREE.NONE }, () => freeTransferLog()),
      );
    const result = await (await callerFor(jutsuRouter, USER)).transferLevel(
      transferInput,
    );
    expect(result).toMatchObject({ success: true });
    expect(await reputation()).toBe(REPUTATION - JUTSU_TRANSFER_COST);
  });

  it("moves nothing at another price than the player agreed to", async () => {
    const db = await getTestDatabase();
    await db
      .insert(actionLog)
      .values(
        Array.from({ length: JUTSU_TRANSFER_FREE.NONE }, () => freeTransferLog()),
      );
    const caller = await callerFor(jutsuRouter, USER);
    expect(
      await caller.transferLevel({ ...transferInput, expectedCost: 0 }),
    ).toMatchObject({ success: false, message: expect.stringMatching(/price/) });
    expect(await reputation()).toBe(REPUTATION);
    expect(await transferLogs()).toHaveLength(JUTSU_TRANSFER_FREE.NONE);
    expect(
      await caller.transferLevel({
        ...transferInput,
        expectedCost: JUTSU_TRANSFER_COST,
      }),
    ).toMatchObject({ success: true });
    expect(await reputation()).toBe(REPUTATION - JUTSU_TRANSFER_COST);
  });

  it("withdraws the transfer record when the levels do not move", async () => {
    const db = await getTestDatabase();
    const raced = beforeStatements(
      db,
      userJutsu,
      [
        () =>
          db
            .update(userJutsu)
            .set({ level: 2 })
            .where(eq(userJutsu.id, "owned-target")),
      ],
      { operations: ["execute"] },
    );
    const result = await callerForDatabase(jutsuRouter, USER, raced).transferLevel(
      transferInput,
    );
    expect(result).toMatchObject({ success: false });
    expect(await transferLogs()).toEqual([]);
  });
});
