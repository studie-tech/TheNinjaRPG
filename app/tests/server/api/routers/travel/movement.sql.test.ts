import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { questHistory, type UserData, userData } from "@/drizzle/schema";
import { findFootingOwner, updateUserDataForMoveInSector } from "@/queries/travel";
import { prepareActionReadiness } from "@/server/utils/actionReadiness";
import { QuestTracker } from "@/validators/objectives";
import { insertQuestHistory, insertUsers } from "../../../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const USER = "movement-guard";
const initialTime = new Date("2026-01-01T00:00:00.000Z");
const laterTime = new Date("2026-01-01T00:00:01.000Z");

describeWithDatabase("sector movement claims", () => {
  beforeEach(async () => {
    await resetTables(userData, questHistory);
    await insertUsers([
      {
        userId: USER,
        username: USER,
        status: "AWAKE",
        sector: 612,
        longitude: 5,
        latitude: 6,
        villageId: "home",
        updatedAt: initialTime,
      },
    ]);
  });

  afterEach(() => resetTables(questHistory));

  const snapshot = async () => {
    const db = await getTestDatabase();
    return (await db.query.userData.findFirst({ where: eq(userData.userId, USER) }))!;
  };
  const move = async (user: UserData) =>
    updateUserDataForMoveInSector(
      await getTestDatabase(),
      612,
      user,
      { x: 7, y: 8 },
      "",
      USER,
      612,
      { curLongitude: 5, curLatitude: 6 },
      "home",
      prepareActionReadiness(user, []),
    );

  it("authorizes visual placement only for the awake player on their own tile outside combat", async () => {
    const db = await getTestDatabase();
    const cell = { sector: 612, col: 5, row: 6 };
    const before = await snapshot();
    expect(Number((await findFootingOwner(db, USER, cell))?.ownsCell)).toBe(1);
    expect(await findFootingOwner(db, "other", cell)).toBeUndefined();
    for (const patch of [{ sector: 613 }, { col: 4 }, { row: 7 }])
      expect(
        Number((await findFootingOwner(db, USER, { ...cell, ...patch }))?.ownsCell),
      ).toBe(0);
    expect(await snapshot()).toEqual(before);
    await db
      .update(userData)
      .set({ battleId: "active" })
      .where(eq(userData.userId, USER));
    expect(Number((await findFootingOwner(db, USER, cell))?.ownsCell)).toBe(0);
    await db
      .update(userData)
      .set({ battleId: null, status: "ASLEEP" })
      .where(eq(userData.userId, USER));
    expect(Number((await findFootingOwner(db, USER, cell))?.ownsCell)).toBe(0);
  });

  it("reads only the owner's open isolated runs, even for stale footing", async () => {
    const db = await getTestDatabase();
    const cell = { sector: 612, col: 5, row: 6 };
    await insertQuestHistory([
      { userId: "other", isolated: true },
      { userId: USER, questId: "ended", isolated: true, endAt: initialTime },
      { userId: USER, questId: "finished", isolated: true, completed: 1 },
    ]);
    expect(Number((await findFootingOwner(db, USER, cell))?.hasIsolatedPyramid)).toBe(
      0,
    );
    await insertQuestHistory([
      { userId: USER, isolated: true, questType: "battlepyramid" },
    ]);
    const stale = await findFootingOwner(db, USER, { ...cell, col: 4 });
    expect(Number(stale?.ownsCell)).toBe(0);
    expect(Number(stale?.hasIsolatedPyramid)).toBe(1);
  });

  it("claims the exact field timer and profile revision before walking", async () => {
    const db = await getTestDatabase();
    const field = (id: string) =>
      QuestTracker.parse({
        id: "copper",
        fieldWork: {
          historyId: "attempt",
          startedAt: 1,
          mapId: "mine",
          revision: 1,
          timer: { id, start: 1, deadline: 12001, bonus: 0 },
        },
      });
    const timer = field("work_1");
    const replacement = field("workX1");
    await db.update(userData).set({ occupation: "GATHERING", questData: [timer] });
    const user = await snapshot();
    await db
      .update(userData)
      .set({ questData: [replacement], updatedAt: user.updatedAt });
    expect((await move(user)).rowsAffected).toBe(0);
    expect((await snapshot()).questData).toEqual([replacement]);
    await db.update(userData).set({ questData: [timer], updatedAt: laterTime });
    expect((await move(user)).rowsAffected).toBe(0);
    expect((await snapshot()).questData).toEqual([timer]);
    expect((await move(await snapshot())).rowsAffected).toBe(1);
    expect((await snapshot()).questData?.[0]?.fieldWork?.timer).toBeUndefined();
  });

  it("accepts walking after an unrelated profile update changes the timestamp", async () => {
    const user = await snapshot();
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ unreadNotifications: 1, updatedAt: laterTime })
      .where(eq(userData.userId, USER));
    expect((await move(user)).rowsAffected).toBe(1);
    expect(await snapshot()).toMatchObject({
      longitude: 7,
      latitude: 8,
      unreadNotifications: 1,
    });
  });

  it.each([
    { longitude: 9 },
    { latitude: 9 },
    { sector: 613 },
    { status: "BATTLE" as const },
    { villageId: "other" },
  ])("rejects movement after relevant state changes: %j", async (patch) => {
    const user = await snapshot();
    const db = await getTestDatabase();
    await db.update(userData).set(patch).where(eq(userData.userId, USER));
    expect((await move(user)).rowsAffected).toBe(0);
    expect(await snapshot()).toMatchObject(patch);
  });

  it("retains the snapshot guard when a move also wakes the character", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ status: "ASLEEP", autoWakeUp: true, updatedAt: initialTime })
      .where(eq(userData.userId, USER));
    const user = await snapshot();
    await db
      .update(userData)
      .set({ updatedAt: laterTime })
      .where(eq(userData.userId, USER));
    expect((await move(user)).rowsAffected).toBe(0);
    expect(await snapshot()).toMatchObject({ status: "ASLEEP", longitude: 5 });
  });
});
