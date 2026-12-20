import { beforeEach, expect, it } from "bun:test";
import { inArray } from "drizzle-orm";
import type { BattleType } from "@/drizzle/constants";
import {
  battle,
  battleAction,
  battleHistory,
  userData,
  userRequest,
  warAlly,
} from "@/drizzle/schema";
import { PRIVATE_SPAR_MESSAGE } from "@/libs/battlePrivacy";
import { executeRowsForGET7 } from "@/queries/cleaner";
import { combatRouter } from "@/server/api/routers/combat";
import { secondsFromNow } from "@/utils/time";
import { makeCompleteBattle, makeUser } from "../../../../setup/combat";
import { insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("spar spectator consent", () => {
  beforeEach(async () => {
    await resetTables(
      battle,
      battleAction,
      battleHistory,
      userData,
      userRequest,
      warAlly,
    );
    const database = await getTestDatabase();
    await insertUsers([
      { userId: "outsider", username: "Outsider" },
      { userId: "moderator", username: "Moderator", role: "MODERATOR" },
    ]);
    await database.insert(userRequest).values([
      spar("private", false),
      spar("public", true),
      // A challenge still pending links no battle yet.
      { ...spar("unlinked", false), status: "PENDING", relatedId: null },
    ]);
    await database.insert(battleAction).values(
      ["private", "public", "arena"].map((battleId, index) => ({
        id: `action-${index}`,
        battleId,
        battleVersion: 1,
        battleRound: 1,
        userId: "challenger",
        actionId: "strike",
        description: "Strike.",
        appliedEffects: [],
      })),
    );
  });

  it("keeps a non-spectatable spar's log and replay from other players", async () => {
    const caller = await callerFor(combatRouter, "outsider");
    await expect(caller.getBattleReplay({ battleId: "private" })).rejects.toThrow(
      PRIVATE_SPAR_MESSAGE,
    );
    await expect(caller.getBattleEntries({ battleId: "private" })).rejects.toThrow(
      PRIVATE_SPAR_MESSAGE,
    );
  });

  it("shows a non-spectatable spar to its fighters and moderators", async () => {
    for (const viewer of ["challenger", "receiver", "moderator"]) {
      const caller = await callerFor(combatRouter, viewer);
      expect(
        (await caller.getBattleReplay({ battleId: "private" })).entries,
      ).toHaveLength(1);
      expect(await caller.getBattleEntries({ battleId: "private" })).toHaveLength(1);
    }
  });

  it("shows spectatable spars and battles no challenge started to everyone", async () => {
    const caller = await callerFor(combatRouter, "outsider");
    for (const battleId of ["public", "arena"]) {
      expect((await caller.getBattleReplay({ battleId })).entries).toHaveLength(1);
      expect(await caller.getBattleEntries({ battleId })).toHaveLength(1);
    }
  });

  it("keeps a private spar private until the cleaner drops its battle log", async () => {
    const database = await getTestDatabase();
    const dayOld = secondsFromNow(-3600 * 25);
    await database.insert(userRequest).values([
      { ...spar("old-logged", false), createdAt: dayOld },
      { ...spar("old-unlogged", false), createdAt: dayOld },
    ]);
    await database.insert(battleAction).values({
      id: "action-old",
      battleId: "old-logged",
      battleVersion: 1,
      battleRound: 1,
      userId: "challenger",
      actionId: "strike",
      description: "Strike.",
      appliedEffects: [],
    });
    await executeRowsForGET7(database);
    const kept = await database
      .select({ id: userRequest.id })
      .from(userRequest)
      .where(inArray(userRequest.id, ["request-old-logged", "request-old-unlogged"]));
    expect(kept.map(({ id }) => id)).toEqual(["request-old-logged"]);
    const caller = await callerFor(combatRouter, "outsider");
    await expect(caller.getBattleReplay({ battleId: "old-logged" })).rejects.toThrow(
      PRIVATE_SPAR_MESSAGE,
    );
  });

  it("keeps a private spar's fighters and results from other players", async () => {
    await seedHistory(["private", "public", "arena"]);
    const outsider = await callerFor(combatRouter, "outsider");
    await expect(
      outsider.getBattleHistoryEntry({ battleId: "private" }),
    ).rejects.toThrow(PRIVATE_SPAR_MESSAGE);
    expect(
      (await outsider.getBattleHistoryEntry({ battleId: "public" }))?.battleId,
    ).toBe("public");
    for (const viewer of ["challenger", "receiver", "moderator"]) {
      const caller = await callerFor(combatRouter, viewer);
      expect(
        (await caller.getBattleHistoryEntry({ battleId: "private" }))?.battleId,
      ).toBe("private");
    }
  });

  it("leaves other players' private spars out of a battle history", async () => {
    await seedHistory(["private", "public", "arena"]);
    const listed = async (viewer: string, userId?: string) =>
      (
        await (await callerFor(combatRouter, viewer)).getBattleHistory({ userId })
      ).data.map((row) => row.battleId);
    expect(await listed("outsider", "challenger")).toEqual(["arena", "public"]);
    expect(await listed("outsider", "receiver")).toEqual(["arena", "public"]);
    // The fighters themselves, from either side, and moderators see every battle.
    expect(await listed("challenger")).toEqual(["arena", "public", "private"]);
    expect(await listed("receiver", "challenger")).toEqual([
      "arena",
      "public",
      "private",
    ]);
    expect(await listed("moderator", "challenger")).toEqual([
      "arena",
      "public",
      "private",
    ]);
  });

  it("does not count a private Commander lookahead toward a history cursor", async () => {
    const database = await getTestDatabase();
    await database.insert(battleHistory).values(
      ["private-camp", "shrine"].map((battleId, index) => ({
        battleId,
        attackedId: "challenger",
        defenderId: "guardian",
        battleType: "SHRINE_WAR" as const,
        createdAt: new Date(1000 * index),
        privateWarCamp: index === 0,
      })),
    );
    const outsider = await callerFor(combatRouter, "outsider");
    const page = await outsider.getBattleHistory({ userId: "challenger", limit: 1 });
    expect(page.data.map((row) => row.battleId)).toEqual(["shrine"]);
    expect(page.nextCursor).toBeUndefined();
    for (const id of ["challenger", "moderator"]) {
      const viewer = await callerFor(combatRouter, id);
      expect((await viewer.getBattleHistory({ userId: "guardian" })).data).toHaveLength(
        2,
      );
      expect(
        (await viewer.getBattleHistoryEntry({ battleId: "private-camp" }))?.battleId,
      ).toBe("private-camp");
    }
  });

  it("pages another player's history without counting hidden private spars", async () => {
    const database = await getTestDatabase();
    const hidden = ["hidden-1", "hidden-2", "hidden-3"];
    await database.insert(userRequest).values(hidden.map((id) => spar(id, false)));
    // Visible and hidden battles interleave, so a page boundary falls next to hidden rows.
    await seedHistory([
      "arena-1",
      "hidden-1",
      "arena-2",
      "hidden-2",
      "hidden-3",
      "arena-3",
    ]);
    const caller = await callerFor(combatRouter, "outsider");
    const found: string[] = [];
    let cursor: Awaited<ReturnType<typeof caller.getBattleHistory>>["nextCursor"];
    do {
      const page = await caller.getBattleHistory({
        userId: "challenger",
        limit: 1,
        cursor,
      });
      expect(page.data).toHaveLength(1);
      found.push(...page.data.map((row) => row.battleId));
      cursor = page.nextCursor;
    } while (cursor);
    expect(found).toEqual(["arena-3", "arena-2", "arena-1"]);
  });

  it("handles combatTypes filtering, nullable spectatable/battleType, and hidden lookahead rows", async () => {
    const database = await getTestDatabase();
    await database
      .insert(userRequest)
      .values([
        { ...spar("null-spectatable", false), spectatable: null },
        spar("null-type-private", false),
      ]);
    await seedHistory([
      "private",
      "null-spectatable",
      { battleId: "null-type-private", battleType: null },
      "public",
      "arena",
      { battleId: "arena-2", battleType: "COMBAT" },
    ]);

    const outsider = await callerFor(combatRouter, "outsider");
    const moderator = await callerFor(combatRouter, "moderator");

    // Non-sparring filter returns non-spar rows directly.
    const combatOnly = await outsider.getBattleHistory({
      userId: "challenger",
      combatTypes: ["COMBAT"],
    });
    expect(combatOnly.data.map((row) => row.battleId)).toEqual(["arena-2", "arena"]);

    // Sparring filter still hides false and NULL spectatable spars from outsiders.
    const sparringOnly = await outsider.getBattleHistory({
      userId: "challenger",
      combatTypes: ["SPARRING"],
    });
    expect(sparringOnly.data.map((row) => row.battleId)).toEqual(["public"]);

    // Unfiltered listing hides false/NULL spectatable spars and NULL-battleType private spars.
    const unfiltered = await outsider.getBattleHistory({ userId: "challenger" });
    expect(unfiltered.data.map((row) => row.battleId)).toEqual([
      "arena-2",
      "arena",
      "public",
    ]);

    // A moderator sees every row, including private and NULL-battleType spars.
    const staffView = await moderator.getBattleHistory({ userId: "challenger" });
    expect(staffView.data.map((row) => row.battleId)).toEqual([
      "arena-2",
      "arena",
      "public",
      "null-type-private",
      "null-spectatable",
      "private",
    ]);

    // Page of non-spar rows with a non-spar lookahead keeps its cursor intact.
    const firstNonSparPage = await outsider.getBattleHistory({
      userId: "challenger",
      limit: 1,
    });
    expect(firstNonSparPage.data.map((row) => row.battleId)).toEqual(["arena-2"]);
    expect(firstNonSparPage.nextCursor).toBeDefined();

    // When the only rows older than the visible page are hidden spars, nextCursor stays undefined.
    const pageOfThree = await outsider.getBattleHistory({
      userId: "challenger",
      limit: 3,
    });
    expect(pageOfThree.data.map((row) => row.battleId)).toEqual([
      "arena-2",
      "arena",
      "public",
    ]);
    expect(pageOfThree.nextCursor).toBeUndefined();
  });

  it("refuses a live non-spectatable spar to a player outside it", async () => {
    const database = await getTestDatabase();
    await database.insert(battle).values(
      makeCompleteBattle({
        id: "private",
        battleType: "SPARRING",
        background: "arena",
        usersState: [
          makeUser({ userId: "challenger", controllerId: "challenger" }),
          makeUser({ userId: "receiver", controllerId: "receiver" }),
        ],
        extraState: {},
      }),
    );
    const caller = await callerFor(combatRouter, "outsider");
    await expect(caller.getBattle({ battleId: "private" })).rejects.toThrow(
      PRIVATE_SPAR_MESSAGE,
    );
  });
});

const spar = (battleId: string, spectatable: boolean) => ({
  id: `request-${battleId}`,
  relatedId: battleId,
  spectatable,
  status: "ACCEPTED" as const,
  type: "SPAR" as const,
  senderId: "challenger",
  receiverId: "receiver",
});

/** History rows for the challenger's battles, the last listed first (newest). */
const seedHistory = async (
  entries: (string | { battleId: string; battleType: BattleType | null })[],
) => {
  const database = await getTestDatabase();
  const start = new Date("2026-01-01T12:00:00.000Z").getTime();
  await database.insert(battleHistory).values(
    entries.map((entry, index) => {
      const battleId = typeof entry === "string" ? entry : entry.battleId;
      const battleType =
        typeof entry === "string"
          ? battleId === "arena"
            ? ("COMBAT" as const)
            : ("SPARRING" as const)
          : entry.battleType;
      return {
        createdAt: new Date(start + index * 1000),
        battleId,
        battleType,
        attackedId: "challenger",
        defenderId: "receiver",
      };
    }),
  );
};
