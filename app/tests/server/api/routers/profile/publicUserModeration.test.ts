import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { clan, userData, village } from "@/drizzle/schema";
import { profileRouter } from "@/server/api/routers/profile";
import { insertClans, insertUsers } from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const DELETION_AT = new Date("2030-01-01T00:00:00.000Z");

describeWithDatabase("public profile moderation and faction records", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(clan, village, userData);
    await (await getTestDatabase()).insert(village).values({
      id: "village",
      name: "Leaf",
      sector: 1,
      kageId: "owner",
      tokens: 777,
    });
    await insertClans([
      { id: "clan", name: "Kin", leaderId: "owner", points: 4321, bank: 9876 },
    ]);
    await insertUsers([
      {
        userId: "owner",
        username: "Owner",
        role: "USER",
        villageId: "village",
        clanId: "clan",
        movedTooFastCount: 7,
        deletionAt: DELETION_AT,
        avatarLight: "",
      },
      { userId: "viewer", username: "Viewer", role: "USER", avatarLight: "" },
      { userId: "staff", username: "Staff", role: "OWNER", avatarLight: "" },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(["viewer", "signed-out"])(
    "hides infractions and the deletion schedule from %s",
    async (viewer) => {
      const profile = await (await callerFor(profileRouter, viewer)).getPublicUser({
        userId: "owner",
      });
      expect(profile?.movedTooFastCount).toBeNull();
      expect(profile?.deletionAt).toBeNull();
    },
  );

  it("shows the owner their deletion schedule but not their infractions", async () => {
    const profile = await (await callerFor(profileRouter, "owner")).getPublicUser({
      userId: "owner",
    });
    expect(profile?.deletionAt?.getTime()).toBe(DELETION_AT.getTime());
    expect(profile?.movedTooFastCount).toBeNull();
  });

  it("shows staff the infractions and deletion schedule", async () => {
    const profile = await (await callerFor(profileRouter, "staff")).getPublicUser({
      userId: "owner",
    });
    expect(profile?.movedTooFastCount).toBe(7);
    expect(profile?.deletionAt?.getTime()).toBe(DELETION_AT.getTime());
  });

  it("returns only the public fields of the clan and village", async () => {
    const profile = await (await callerFor(profileRouter, "viewer")).getPublicUser({
      userId: "owner",
    });
    expect(profile?.village).toEqual({ id: "village", name: "Leaf" });
    expect(profile?.clan).toEqual({ id: "clan", name: "Kin" });
  });
});
