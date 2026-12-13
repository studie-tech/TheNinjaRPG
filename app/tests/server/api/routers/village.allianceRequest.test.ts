import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { userData, userRequest, village, villageAlliance } from "@/drizzle/schema";
import { villageRouter } from "@/server/api/routers/village";
import type { DrizzleClient } from "@/server/db";
import { insertUsers } from "../../../setup/factories";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import { beforeStatements } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const senderKage = "sender-kage";
const receiverKage = "receiver-kage";
const requestId = "alliance-ask";
const changed = { success: false, message: "Request changed. Refresh and try again" };

const seed = async () => {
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
    type: "ALLIANCE",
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
    await resetTables(userRequest, villageAlliance, userData, village);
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
    const raced = beforeStatements(database, userRequest, [
      () =>
        callerForDatabase(villageRouter, senderKage, database).cancelRequest({
          id: requestId,
        }),
    ]);
    const result = await callerForDatabase(
      villageRouter,
      receiverKage,
      raced,
    ).acceptRequest({ id: requestId });
    expect(result).toEqual(changed);
    expect(await requestStatus(database)).toBe("CANCELLED");
    expect(await database.query.villageAlliance.findMany()).toEqual([]);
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
