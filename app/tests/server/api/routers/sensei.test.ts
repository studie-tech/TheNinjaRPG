import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { SENSEI_MAX_ACTIVE_STUDENTS } from "@/drizzle/constants";
import { userData, userRequest } from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { senseiRouter } from "@/server/api/routers/sensei";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const students = Array.from(
  { length: SENSEI_MAX_ACTIVE_STUDENTS },
  (_, i) => `student-${i}`,
);

describeWithDatabase("sensei students", () => {
  beforeEach(async () => {
    await resetTables(userRequest, userData);
    await insertUsers([
      { userId: "sensei", rank: "JONIN", level: 60 },
      { userId: "applicant", rank: "GENIN", level: 10 },
      ...students.map((userId) => ({
        userId,
        rank: "GENIN" as const,
        level: 10,
        senseiId: "sensei",
        lastIp: "203.0.113.7",
      })),
    ]);
    await (await getTestDatabase()).insert(userRequest).values({
      id: "ask",
      senderId: "applicant",
      receiverId: "sensei",
      status: "PENDING",
      type: "SENSEI",
    });
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("refuses another active student once the cap is reached", async () => {
    const sensei = await callerFor(senseiRouter, "sensei");
    expect(await sensei.acceptRequest({ id: "ask" })).toMatchObject({
      success: false,
      message: `Can only have ${SENSEI_MAX_ACTIVE_STUDENTS} active students`,
    });
    expect(
      await (await getTestDatabase()).query.userData.findFirst({
        where: eq(userData.userId, "applicant"),
      }),
    ).toMatchObject({ senseiId: null });
  });

  it("lists only public student fields", async () => {
    const applicant = await callerFor(senseiRouter, "applicant");
    const listed = await applicant.getStudents({ userId: "sensei" });
    expect(listed).toHaveLength(SENSEI_MAX_ACTIVE_STUDENTS);
    for (const student of listed)
      expect(Object.keys(student).sort()).toEqual([
        "avatar",
        "isElder",
        "level",
        "rank",
        "userId",
        "username",
      ]);
  });
});

describeWithDatabase("sensei rank requirements", () => {
  beforeEach(async () => {
    await resetTables(userRequest, userData);
    await insertUsers([
      { userId: "chunin", rank: "CHUNIN", level: 30 },
      { userId: "jonin", rank: "JONIN", level: 60 },
      { userId: "genin", rank: "GENIN", level: 10 },
    ]);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  const senseiOf = async (userId: string) =>
    (
      await (
        await getTestDatabase()
      ).query.userData.findFirst({
        where: eq(userData.userId, userId),
      })
    )?.senseiId;

  it("refuses a sensei request from a rank below Jonin", async () => {
    const chunin = await callerFor(senseiRouter, "chunin");
    expect(await chunin.createRequest({ targetId: "genin" })).toMatchObject({
      success: false,
      message: "Genin can only learn from Jonin and higher",
    });
    expect(await (await getTestDatabase()).query.userRequest.findMany()).toEqual([]);
  });

  it("refuses to accept a pending request from a rank below Jonin", async () => {
    await (await getTestDatabase()).insert(userRequest).values({
      id: "below-rank",
      senderId: "chunin",
      receiverId: "genin",
      status: "PENDING",
      type: "SENSEI",
    });
    const genin = await callerFor(senseiRouter, "genin");
    expect(await genin.acceptRequest({ id: "below-rank" })).toMatchObject({
      success: false,
      message: "Genin can only learn from Jonin and higher",
    });
    expect(await senseiOf("genin")).toBeNull();
  });

  it("refuses to accept a student who is no longer Genin", async () => {
    const database = await getTestDatabase();
    await database.insert(userRequest).values({
      id: "promoted",
      senderId: "genin",
      receiverId: "jonin",
      status: "PENDING",
      type: "SENSEI",
    });
    await database
      .update(userData)
      .set({ rank: "CHUNIN" })
      .where(eq(userData.userId, "genin"));
    const jonin = await callerFor(senseiRouter, "jonin");
    expect(await jonin.acceptRequest({ id: "promoted" })).toMatchObject({
      success: false,
      message: "Can only teach Genin",
    });
    expect(await senseiOf("genin")).toBeNull();
  });

  it("accepts a Genin student for a Jonin sensei", async () => {
    await (await getTestDatabase()).insert(userRequest).values({
      id: "valid",
      senderId: "genin",
      receiverId: "jonin",
      status: "PENDING",
      type: "SENSEI",
    });
    const jonin = await callerFor(senseiRouter, "jonin");
    expect(await jonin.acceptRequest({ id: "valid" })).toMatchObject({ success: true });
    expect(await senseiOf("genin")).toBe("jonin");
  });
});
