import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  aiProfile,
  jutsu,
  jutsuEquipLimit,
  jutsuLoadout,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import { exportJutsuLoadout } from "@/libs/loadout";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { insertJutsus, insertUsers } from "../../../../setup/factories";
import { equipLimitFixture } from "../../../../setup/jutsuEquipLimits";
import { aroundStatements, beforeStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const USER = "jutsu-sharing-recipient";
const text = exportJutsuLoadout(["sharing-b", "sharing-a"]);

describeWithDatabase("jutsu loadout sharing atomic SQL", () => {
  beforeEach(async () => {
    await resetTables(jutsuEquipLimit);
    await (await getTestDatabase()).insert(jutsuEquipLimit).values(equipLimitFixture);
    await resetTables(aiProfile, jutsuLoadout, userJutsu, jutsu, userData);
    await insertUsers([
      {
        userId: USER,
        username: USER,
        rank: "GENIN",
        level: 20,
        federalStatus: "GOLD",
        isOutlaw: true,
      },
    ]);
    const database = await getTestDatabase();
    await insertJutsus(
      ["sharing-a", "sharing-b", "sharing-old"].map((id) => ({
        id,
        requiredRank: "GENIN" as const,
      })),
    );
    await database.insert(userJutsu).values(
      ["sharing-a", "sharing-b", "sharing-old"].map((jutsuId) => ({
        id: `owned-${jutsuId}`,
        userId: USER,
        jutsuId,
        level: 10,
        equipped: jutsuId === "sharing-old",
      })),
    );
    await database.insert(jutsuLoadout).values([
      {
        id: "sharing-active",
        userId: USER,
        name: "Keep name",
        jutsuIds: ["sharing-old"],
        createdAt: new Date(0),
      },
      {
        id: "sharing-inactive",
        userId: USER,
        name: "Other",
        jutsuIds: ["sharing-old"],
        createdAt: new Date(1),
      },
    ]);
    await database
      .update(userData)
      .set({ jutsuLoadout: "sharing-active" })
      .where(eq(userData.userId, USER));
  });

  /** Obtain a real server preview for the existing recipient slot. */
  const previewInput = async (loadoutId = "sharing-active", sharedText = text) => {
    const caller = await callerFor(jutsuRouter, USER);
    const result = await caller.previewJutsuLoadout({ loadoutId, text: sharedText });
    if (!result.success) throw new Error(result.message);
    return { loadoutId, text: sharedText, previewToken: result.preview.token };
  };
  /** Read slots and inventory with stable ordering for before/after comparisons. */
  const snapshot = async () => {
    const database = await getTestDatabase();
    const [loadouts, owned] = await Promise.all([
      database.query.jutsuLoadout.findMany({ where: eq(jutsuLoadout.userId, USER) }),
      database.query.userJutsu.findMany({ where: eq(userJutsu.userId, USER) }),
    ]);
    owned.sort((left, right) => left.jutsuId.localeCompare(right.jutsuId));
    return {
      loadouts,
      owned,
      equipped: owned
        .filter((entry) => entry.equipped)
        .map((entry) => entry.jutsuId)
        .sort(),
    };
  };

  it("replaces active saved IDs and equipped flags together, preserving names and training", async () => {
    const input = await previewInput();
    const before = await snapshot();
    const caller = await callerFor(jutsuRouter, USER);
    const result = await caller.importJutsuLoadout(input);
    expect(result.success).toBe(true);
    expect(result.userPatch).toMatchObject({
      jutsuLoadout: "sharing-active",
      loadout: { jutsuIds: ["sharing-b", "sharing-a"] },
    });
    const after = await snapshot();
    expect(after.loadouts.find((entry) => entry.id === input.loadoutId)).toMatchObject({
      name: "Keep name",
      jutsuIds: ["sharing-b", "sharing-a"],
    });
    expect(after.equipped).toEqual(["sharing-a", "sharing-b"]);
    expect(after.owned.map(({ equipped: _, ...entry }) => entry)).toEqual(
      before.owned.map(({ equipped: _, ...entry }) => entry),
    );
  });

  it("updates only the saved IDs for an inactive destination", async () => {
    const input = await previewInput("sharing-inactive");
    const before = await snapshot();
    const caller = await callerFor(jutsuRouter, USER);
    const result = await caller.importJutsuLoadout(input);
    expect(result.success).toBe(true);
    expect(result.userPatch?.loadout).toBeUndefined();
    expect(result.userPatch?.jutsuLoadout).toBeUndefined();
    const after = await snapshot();
    expect(after.loadouts.find((entry) => entry.id === input.loadoutId)).toMatchObject({
      name: "Other",
      jutsuIds: ["sharing-b", "sharing-a"],
    });
    expect(after.owned).toEqual(before.owned);
  });

  const changedOrder = { jutsuIds: ["sharing-old", "sharing-a"] };
  it.each([
    { loadoutId: "sharing-active", edit: changedOrder },
    { loadoutId: "sharing-inactive", edit: changedOrder },
    { loadoutId: "sharing-active", edit: { hotkeys: { "sharing-old": "q" } } },
    { loadoutId: "sharing-inactive", edit: { customAi: true } },
  ])("rejects a concurrent edit to $loadoutId ($edit)", async ({ loadoutId, edit }) => {
    const input = await previewInput(loadoutId);
    const database = await getTestDatabase();
    const interleaved = beforeStatements(database, jutsuLoadout, [
      () =>
        database.update(jutsuLoadout).set(edit).where(eq(jutsuLoadout.id, loadoutId)),
    ]);
    const caller = callerForDatabase(jutsuRouter, USER, interleaved);
    const result = await caller.importJutsuLoadout(input);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Preview again");
    const after = await snapshot();
    expect(after.loadouts.find((entry) => entry.id === loadoutId)).toMatchObject({
      jutsuIds: ["sharing-old"],
      ...edit,
    });
    expect(after.equipped).toEqual(["sharing-old"]);
  });

  it("does not change saved IDs or equipment after a concurrent active selection", async () => {
    const input = await previewInput();
    const database = await getTestDatabase();
    const interleaved = beforeStatements(database, jutsuLoadout, [
      () =>
        database
          .update(userData)
          .set({ jutsuLoadout: "sharing-inactive" })
          .where(eq(userData.userId, USER)),
    ]);
    const caller = callerForDatabase(jutsuRouter, USER, interleaved);
    expect((await caller.importJutsuLoadout(input)).success).toBe(false);
    const after = await snapshot();
    expect(
      after.loadouts.find((entry) => entry.id === "sharing-active")?.jutsuIds,
    ).toEqual(["sharing-old"]);
    expect(after.equipped).toEqual(["sharing-old"]);
  });

  it.each(["sharing-active", "sharing-inactive"])(
    "confirms a matching %s without changing it",
    async (loadoutId) => {
      const input = await previewInput(loadoutId, exportJutsuLoadout(["sharing-old"]));
      const before = await snapshot();
      const caller = await callerFor(jutsuRouter, USER);
      const result = await caller.importJutsuLoadout(input);
      expect(result).toMatchObject({
        success: true,
        message: "Loadout already matches",
      });
      expect(result.userPatch?.loadout).toEqual(
        loadoutId === "sharing-active" ? { jutsuIds: ["sharing-old"] } : undefined,
      );
      expect(await snapshot()).toEqual(before);
    },
  );

  it.each([
    "destination",
    "AI profile",
    "active selection",
    "missing equipment",
    "extra equipment",
    "ownership",
    "allowance",
  ])("rejects a stale no-op after concurrent %s changes", async (change) => {
    const input = await previewInput(
      "sharing-active",
      exportJutsuLoadout(["sharing-old"]),
    );
    const database = await getTestDatabase();
    let concurrentState: Awaited<ReturnType<typeof snapshot>> | undefined;
    // Interleave at no-op SELECT execution, after all preparation reads.
    const interleaved = aroundStatements(
      database,
      jutsuLoadout,
      async (run) => {
        if (change === "destination")
          await database
            .update(jutsuLoadout)
            .set({ jutsuIds: ["sharing-a"] })
            .where(eq(jutsuLoadout.id, input.loadoutId));
        if (change === "AI profile")
          await database.insert(aiProfile).values({
            id: "sharing-rules",
            userId: USER,
            jutsuLoadoutId: input.loadoutId,
            rules: [],
          });
        if (change === "active selection")
          await database
            .update(userData)
            .set({ jutsuLoadout: "sharing-inactive" })
            .where(eq(userData.userId, USER));
        if (change === "missing equipment")
          await database
            .update(userJutsu)
            .set({ equipped: false })
            .where(eq(userJutsu.id, "owned-sharing-old"));
        if (change === "extra equipment")
          await database
            .update(userJutsu)
            .set({ equipped: true })
            .where(eq(userJutsu.id, "owned-sharing-a"));
        if (change === "ownership")
          await database.delete(userJutsu).where(eq(userJutsu.id, "owned-sharing-old"));
        if (change === "allowance")
          await database
            .update(userData)
            .set({ federalStatus: "NONE" })
            .where(eq(userData.userId, USER));
        concurrentState = await snapshot();
        return run();
      },
      { operations: ["select"] },
    );
    const caller = callerForDatabase(jutsuRouter, USER, interleaved);
    const result = await caller.importJutsuLoadout(input);
    if (!concurrentState)
      throw new Error("No-op confirmation did not read current state");
    expect(result.success).toBe(false);
    expect(result.message).toContain("Preview again");
    expect(await snapshot()).toEqual(concurrentState);
  });
});
