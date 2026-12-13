import { beforeEach, expect, it } from "bun:test";
import { inArray } from "drizzle-orm";
import { battle, battleAction, userData, userRequest, warAlly } from "@/drizzle/schema";
import { executeRowsForGET7 } from "@/queries/cleaner";
import { combatRouter } from "@/server/api/routers/combat";
import { PRIVATE_SPAR_MESSAGE } from "@/server/utils/sparSpectating";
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
    await resetTables(battle, battleAction, userData, userRequest, warAlly);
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
