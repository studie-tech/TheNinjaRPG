import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { anbuSquad, userData, userNindo, village } from "@/drizzle/schema";
import * as moderation from "@/libs/moderation/defer";
import { anbuRouter } from "@/server/api/routers/anbu";
import { profileRouter } from "@/server/api/routers/profile";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("ANBU orders", () => {
  beforeEach(async () => {
    vi.spyOn(moderation, "deferModeration").mockImplementation(() => {});
    stubRateLimitTransport();
    await resetTables(anbuSquad, userData, userNindo, village);
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home-village", name: "Home", kageId: "home-kage", sector: 1 },
      { id: "rival-village", name: "Rival", kageId: "rival-kage", sector: 2 },
    ]);
    await db.insert(anbuSquad).values({
      id: "squad",
      image: "/squad.webp",
      name: "Squad",
      villageId: "home-village",
      leaderId: "leader",
      kageOrderId: "kage-order",
      leaderOrderId: "leader-order",
    });
    await db.insert(userNindo).values([
      { id: "kage-order-row", userId: "kage-order", content: "Secret kage order" },
      { id: "outsider-nindo", userId: "outsider", content: "My nindo" },
    ]);
    await insertUsers([
      { userId: "home-kage", username: "homekage", villageId: "home-village" },
      { userId: "rival-kage", username: "rivalkage", villageId: "rival-village" },
      {
        userId: "rival-elder",
        username: "rivalelder",
        villageId: "rival-village",
        isElder: true,
      },
      {
        userId: "leader",
        username: "leader",
        villageId: "home-village",
        anbuId: "squad",
      },
      { userId: "outsider", username: "outsider", villageId: "home-village" },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  const storedOrder = async (orderId: string) =>
    (await getTestDatabase()).query.userNindo.findFirst({
      where: eq(userNindo.userId, orderId),
    });

  it("refuses kage orders from another village's kage or elder", async () => {
    for (const userId of ["rival-kage", "rival-elder"]) {
      const caller = await callerFor(anbuRouter, userId);
      const result = await caller.upsertNotice({
        squadId: "squad",
        type: "KAGE",
        content: "Replaced order",
      });
      expect(result).toEqual({ success: false, message: "Not allowed" });
    }
    expect((await storedOrder("kage-order"))?.content).toBe("Secret kage order");
  });

  it("lets the squad village's kage replace its kage order", async () => {
    const caller = await callerFor(anbuRouter, "home-kage");
    const result = await caller.upsertNotice({
      squadId: "squad",
      type: "KAGE",
      content: "New order",
    });
    expect(result.success).toBe(true);
    expect((await storedOrder("kage-order"))?.content).toContain("New order");
  });

  it("serves only characters' own nindos through the public lookup", async () => {
    const caller = await callerFor(profileRouter, "outsider");
    expect(await caller.getNindo({ userId: "kage-order" })).toBe("");
    expect(await caller.getNindo({ userId: "outsider" })).toBe("My nindo");
  });
});
