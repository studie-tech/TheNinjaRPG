import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  battle,
  overworldAiPlacement,
  overworldAiPlacementQuest,
  quest,
  questHistory,
  questParty,
  sector,
  userData,
  village,
  villageStructure,
  war,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { questsRouter } from "@/server/api/routers/quests";
import { travelRouter } from "@/server/api/routers/travel";
import { MoveToObjective } from "@/validators/objectives";
import {
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../../../setup/factories";
import {
  formQuestTeam,
  insertQuestTeamWorld,
  insertTeamQuest,
} from "../../../../setup/questParty";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { failStatements } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const SECTOR = 50;

describeWithDatabase("sector quest NPC visibility", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      battle,
      overworldAiPlacementQuest,
      overworldAiPlacement,
      questParty,
      questHistory,
      quest,
      sector,
      userData,
      villageStructure,
      village,
      war,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    stubRateLimitTransport();
    await insertQuestTeamWorld();
    await insertUsers([
      { userId: "editor", role: "OWNER" },
      { userId: "npc", isAi: true },
    ]);
    const client = await getTestDatabase();
    await client.insert(overworldAiPlacement).values({
      id: "giver",
      aiTemplateUserId: "npc",
      interactionType: "FRIENDLY",
      sectorList: [],
      sector: SECTOR,
      longitude: 4,
      latitude: 5,
    });
    await insertQuests([{ id: "hidden", hidden: true }]);
    await client.insert(overworldAiPlacementQuest).values({
      placementId: "giver",
      questId: "hidden",
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const visibleNpcIds = async () => {
    const client = await getTestDatabase();
    const result = await callerForDatabase(
      travelRouter,
      "helper",
      client,
    ).getSectorData({
      sector: SECTOR,
    });
    return result.overworldAis?.map((npc) => npc.npcPlacementId);
  };

  it("keeps a completed helper's team-bound NPC visible without reopening its history", async () => {
    const client = await getTestDatabase();
    await client.insert(overworldAiPlacement).values({
      id: "unrelated",
      aiTemplateUserId: "npc",
      interactionType: "FRIENDLY",
      sectorList: [],
      sector: SECTOR,
      longitude: 8,
      latitude: 6,
    });
    await client.insert(overworldAiPlacementQuest).values({
      placementId: "unrelated",
      questId: "hidden",
    });
    await insertTeamQuest(
      [
        MoveToObjective.parse({
          id: "STARTING",
          task: "move_to_location",
          overworldPlacementId: "giver",
          structureAssetId: "shrine",
        }),
      ],
      { hidden: false, maxAttempts: 2, maxCompletes: 2 },
    );
    await insertQuestHistory([
      {
        id: "receipt",
        userId: "helper",
        questId: "team-quest",
        questType: "event",
        completed: 0,
        previousCompletes: 1,
        previousAttempts: 1,
        endAt: new Date("2026-10-01T00:00:00Z"),
      },
    ]);
    expect(await visibleNpcIds()).toEqual([]);
    const { party } = await formQuestTeam();
    const receipt = await client.query.questHistory.findFirst({
      where: eq(questHistory.id, "receipt"),
    });
    expect(receipt).toMatchObject({
      completed: 0,
      previousCompletes: 1,
      endAt: new Date("2026-10-01T00:00:00Z"),
    });
    expect(await visibleNpcIds()).toEqual(["giver"]);
    expect(await visibleNpcIds()).toEqual(["giver"]);
    expect(
      await client.query.questHistory.findFirst({
        where: eq(questHistory.id, "receipt"),
      }),
    ).toEqual(receipt);
    await client
      .update(questParty)
      .set({ memberIds: ["leader"] })
      .where(eq(questParty.id, party.id));
    expect(await visibleNpcIds()).toEqual([]);
  });

  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    "refreshes NPC visibility after deleting a pool quest (published=%s, cleanup fails=%s)",
    async (published, cleanupFails) => {
      const client = await getTestDatabase();
      const questId = published ? "published" : "hidden";
      if (published) {
        await insertQuests([{ id: questId, hidden: false }]);
        await client.insert(overworldAiPlacementQuest).values({
          placementId: "giver",
          questId,
        });
      }
      // Warm the same placement cache the next sector poll reads.
      expect(await visibleNpcIds()).toEqual(published ? ["giver"] : []);
      const editor = callerForDatabase(
        questsRouter,
        "editor",
        cleanupFails ? failStatements(client, actionLog) : client,
      );
      const deletion = editor.delete({ id: questId });
      if (cleanupFails) {
        await expect(deletion).rejects.toThrow("Statement failed on purpose");
      } else {
        expect(await deletion).toMatchObject({ success: true });
      }
      expect(await client.query.overworldAiPlacementQuest.findMany()).toHaveLength(
        published ? 1 : 0,
      );
      expect(await visibleNpcIds()).toEqual(published ? [] : ["giver"]);
    },
  );
});
