import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { userData, userRequest, village, villageAlliance, war } from "@/drizzle/schema";
import { selectAllVillagesForUpdate } from "@/queries/worldWar";
import { villageRouter } from "@/server/api/routers/village";
import type { DrizzleClient } from "@/server/db";
import { insertUsers } from "../../../setup/factories";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import {
  beforeStatements,
  beforeTransaction,
  withoutTransactions,
} from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  lockWaitObserved,
  resetTables,
} from "../../../setup/testDatabase";

const senderKage = "sender-kage";
const receiverKage = "receiver-kage";
const requestId = "alliance-ask";
const changed = { success: false, message: "Request changed. Refresh and try again" };

const seed = async (type: "ALLIANCE" | "SURRENDER" = "ALLIANCE") => {
  const database = await getTestDatabase();
  await database.insert(village).values([
    { id: "sender", name: "sender", sector: 101, kageId: senderKage },
    { id: "receiver", name: "receiver", sector: 102, kageId: receiverKage },
  ]);
  await insertUsers([
    { userId: senderKage, username: senderKage, villageId: "sender" },
    { userId: receiverKage, username: receiverKage, villageId: "receiver" },
  ]);
  await database.insert(userRequest).values({
    id: requestId,
    senderId: senderKage,
    receiverId: receiverKage,
    status: "PENDING",
    type,
  });
  if (type === "SURRENDER")
    await database.insert(villageAlliance).values({
      id: "relation",
      villageIdA: "receiver",
      villageIdB: "sender",
      status: "ENEMY",
    });
  stubProfile(
    "fetchUpdatedUser",
    async ({ client, userId }: { client: DrizzleClient; userId: string }) => ({
      user: await client.query.userData.findFirst({
        where: eq(userData.userId, userId),
        with: { village: true },
      }),
      requiresUserRefresh: false,
    }),
  );
  return database;
};

const requestStatus = async (database: DrizzleClient) =>
  (await database.query.userRequest.findFirst({ where: eq(userRequest.id, requestId) }))
    ?.status;

describeWithDatabase("village alliance requests", () => {
  beforeEach(async () => {
    await resetTables(war, userRequest, villageAlliance, userData, village);
  });
  afterEach(resetServerModuleStubs);

  it("allies both villages when a pending request is accepted", async () => {
    const database = await seed();
    const result = await callerForDatabase(
      villageRouter,
      receiverKage,
      database,
    ).acceptRequest({ id: requestId });
    expect(result).toEqual({ success: true, message: "Request accepted" });
    expect(await requestStatus(database)).toBe("ACCEPTED");
    expect(await database.query.villageAlliance.findMany()).toMatchObject([
      { villageIdA: "sender", villageIdB: "receiver", status: "ALLY" },
    ]);
  });

  it("leaves diplomacy unchanged when the request is cancelled during acceptance", async () => {
    const database = await seed();
    const raced = beforeTransaction(database, () =>
      callerForDatabase(villageRouter, senderKage, database).cancelRequest({
        id: requestId,
      }),
    );
    const result = await callerForDatabase(
      villageRouter,
      receiverKage,
      raced,
    ).acceptRequest({ id: requestId });
    expect(result).toEqual(changed);
    expect(await requestStatus(database)).toBe("CANCELLED");
    expect(await database.query.villageAlliance.findMany()).toEqual([]);
  });

  it("accepts a surrender on the reversed relationship without opening a transaction", async () => {
    const database = await seed("SURRENDER");
    const receiver = callerForDatabase(
      villageRouter,
      receiverKage,
      withoutTransactions(database),
    );
    expect(await receiver.acceptRequest({ id: requestId })).toMatchObject({
      success: true,
    });
    expect(await requestStatus(database)).toBe("ACCEPTED");
    expect(await database.query.villageAlliance.findMany()).toMatchObject([
      { id: "relation", status: "NEUTRAL" },
    ]);
  });

  it("keeps enemies at war if a surrender is cancelled before the joined write", async () => {
    const database = await seed("SURRENDER");
    const sender = callerForDatabase(villageRouter, senderKage, database);
    const raced = beforeStatements(database, userRequest, [
      () => sender.cancelRequest({ id: requestId }),
    ]);
    const receiver = callerForDatabase(villageRouter, receiverKage, raced);
    expect(await receiver.acceptRequest({ id: requestId })).toEqual(changed);
    expect(await requestStatus(database)).toBe("CANCELLED");
    expect((await database.query.villageAlliance.findFirst())?.status).toBe("ENEMY");
  });

  it("leaves the request pending if a World War starts while waiting on the village", async () => {
    const database = await seed("SURRENDER");
    const receiver = callerForDatabase(
      villageRouter,
      receiverKage,
      withoutTransactions(database),
    );
    const { write, waited } = await database.transaction(async (tx) => {
      await selectAllVillagesForUpdate(tx);
      const write = receiver.acceptRequest({ id: requestId });
      const waited = await lockWaitObserved({ table: "Village" });
      await tx.insert(war).values({ id: "world", type: "WORLD_WAR", status: "ACTIVE" });
      return { write, waited };
    });
    expect(await write).toEqual(changed);
    expect(waited).toBe(true);
    expect(await requestStatus(database)).toBe("PENDING");
    expect((await database.query.villageAlliance.findFirst())?.status).toBe("ENEMY");
  });

  it("does not claim the request after a concurrent relationship change", async () => {
    const database = await seed("SURRENDER");
    const raced = beforeStatements(database, villageAlliance, [
      () => database.update(villageAlliance).set({ status: "ALLY" }),
    ]);
    const receiver = callerForDatabase(villageRouter, receiverKage, raced);
    expect(await receiver.acceptRequest({ id: requestId })).toEqual(changed);
    expect(await requestStatus(database)).toBe("PENDING");
    expect((await database.query.villageAlliance.findFirst())?.status).toBe("ALLY");
  });

  it("refuses to cancel or reject a request that was already accepted", async () => {
    const database = await seed();
    await callerForDatabase(villageRouter, receiverKage, database).acceptRequest({
      id: requestId,
    });
    expect(
      await callerForDatabase(villageRouter, senderKage, database).cancelRequest({
        id: requestId,
      }),
    ).toEqual(changed);
    expect(
      await callerForDatabase(villageRouter, receiverKage, database).rejectRequest({
        id: requestId,
      }),
    ).toEqual(changed);
    expect(await requestStatus(database)).toBe("ACCEPTED");
  });
});
