import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { battle, userData, userRequest } from "@/drizzle/schema";
import { SPAR_EXPIRY_SECONDS } from "@/libs/combat/constants";
import { sparringRouter } from "@/server/api/routers/sparring";
import { secondsFromNow } from "@/utils/time";
import { insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("sparring.acceptChallenge", () => {
  beforeEach(async () => {
    await resetTables(battle, userData, userRequest);
    await insertUsers([
      { userId: "challenger", username: "Challenger" },
      { userId: "receiver", username: "Receiver" },
    ]);
  });

  it("refuses an expired challenge, marks it expired and leaves the sender free", async () => {
    const database = await getTestDatabase();
    await database.insert(userRequest).values({
      id: "stale",
      senderId: "challenger",
      receiverId: "receiver",
      type: "SPAR",
      status: "PENDING",
      createdAt: secondsFromNow(-SPAR_EXPIRY_SECONDS - 1),
    });
    const caller = await callerFor(sparringRouter, "receiver");
    const result = await caller.acceptChallenge({ id: "stale" });
    expect(result).toMatchObject({
      success: false,
      message: "This challenge has expired",
    });
    const [request, sender, battles] = await Promise.all([
      database.query.userRequest.findFirst({ where: eq(userRequest.id, "stale") }),
      database.query.userData.findFirst({
        where: eq(userData.userId, "challenger"),
        columns: { status: true, battleId: true },
      }),
      database.select({ id: battle.id }).from(battle),
    ]);
    expect(request?.status).toBe("EXPIRED");
    expect(request?.relatedId).toBeNull();
    expect(sender).toEqual({ status: "AWAKE", battleId: null });
    expect(battles).toEqual([]);
  });
});
