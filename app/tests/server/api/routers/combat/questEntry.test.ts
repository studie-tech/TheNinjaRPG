import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { ITEM_LEVEL_CAP } from "@/drizzle/constants";
import {
  actionLog,
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  item,
  itemLoadout,
  quest,
  questHistory,
  userData,
  userItem,
  userItemImbuement,
} from "@/drizzle/schema";
import { rebuildBattleReplay } from "@/libs/combat/replay";
import { Pusher } from "@/libs/pusher";
import { initiateBattle } from "@/server/api/routers/combat";
import { itemRouter } from "@/server/api/routers/item";
import { DialogObjective } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertDefaultAiProfile,
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import {
  beforeTransaction,
  oneStatementPerTransaction,
} from "../../../../setup/statements";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("quest battle entry item identity", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      actionLog,
      battleAction,
      battleHistory,
      battle,
      aiProfile,
      questHistory,
      quest,
      itemLoadout,
      userItemImbuement,
      userItem,
      item,
      userData,
    );
    await insertUsers([
      {
        userId: "hero",
        status: "AWAKE",
        rank: "JONIN",
        level: 50,
        isOutlaw: true,
        regeneration: 0,
        primaryElement: "Fire",
        secondaryElement: "Water",
      },
      { userId: "foe", isAi: true },
    ]);
    await insertItems([
      { id: "ticket", itemType: "WEAPON" },
      {
        id: "evolved",
        itemType: "WEAPON",
        parentItemId: "ticket",
        requiredLevel: 1,
      },
    ]);
    await insertDefaultAiProfile();
  });
  afterEach(() => vi.restoreAllMocks());

  /** Start a non-isolated run, where evolution remains an allowed inventory action. */
  const entrySnapshot = async (
    fragmented: boolean,
    questType: "event" | "battlepyramid" = "battlepyramid",
  ) => {
    await insertQuests([
      {
        id: "pyramid",
        questType,
        hidden: false,
        content: {
          entryItems: [{ ids: ["ticket"], number: fragmented ? 3 : 1 }],
          objectives: [DialogObjective.parse({ id: "wait", task: "dialog" })],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    const client = await getTestDatabase();
    const content = (await client.query.quest.findFirst())!;
    await insertQuestHistory([
      {
        id: "run",
        userId: "hero",
        questId: "pyramid",
        questType,
        entryPaid: false,
        questVersion: content.updatedAt,
      },
    ]);
    await insertUserItems([
      ...(fragmented
        ? [{ id: "a", userId: "hero", itemId: "ticket", quantity: 2 }]
        : []),
      {
        id: "b",
        userId: "hero",
        itemId: "ticket",
        quantity: 1,
        level: ITEM_LEVEL_CAP,
      },
    ]);
    const attempt = (await client.query.questHistory.findFirst({
      with: { quest: true },
    }))!;
    return { client, attempt };
  };

  for (const questType of ["event", "battlepyramid"] as const) {
    it(`guards a prepaid ${questType} battle after an authored edit`, async () => {
      const { client, attempt } = await entrySnapshot(false, questType);
      await client
        .update(questHistory)
        .set({ entryPaid: true })
        .where(eq(questHistory.id, attempt.id));
      await client
        .update(quest)
        .set({ updatedAt: new Date(attempt.quest.updatedAt.getTime() + 1000) })
        .where(eq(quest.id, attempt.questId));
      const paid = (await client.query.questHistory.findFirst({
        with: { quest: true },
      }))!;
      const fight = (questAttempt: typeof paid) =>
        initiateBattle(
          {
            client,
            userIds: ["hero"],
            targetIds: ["foe"],
            biome: "default",
            questAttempt,
            questBattleSource: { questId: paid.questId, objectiveId: "floor" },
          },
          "QUEST",
        );
      // Neither run can start from a stale read. Only an ordinary event follows live edits.
      expect((await fight({ ...attempt, entryPaid: true })).success).toBe(false);
      expect((await fight(paid)).success).toBe(questType === "event");
      expect(await client.query.userItem.findFirst()).toMatchObject({ quantity: 1 });
      expect(await client.query.battle.findMany()).toHaveLength(
        questType === "event" ? 1 : 0,
      );
    });
  }

  for (const fragmented of [false, true]) {
    it(`rejects an evolved ticket${fragmented ? " and rolls back a prior stack debit" : ""}`, async () => {
      const { client, attempt } = await entrySnapshot(fragmented);
      const caller = await callerFor(itemRouter, "hero");
      let evolved = false;
      // The transaction begins after battle and entry inventory have been preloaded.
      const raced = beforeTransaction(client, async () => {
        expect(
          (
            await caller.evolveItem({
              userItemId: "b",
              evolutionItemId: "evolved",
            })
          ).success,
        ).toBe(true);
        expect(
          await client.query.userItem.findFirst({ where: eq(userItem.id, "b") }),
        ).toMatchObject({ itemId: "evolved", quantity: 1 });
        evolved = true;
      });
      const result = await initiateBattle(
        {
          client: raced,
          userIds: ["hero"],
          targetIds: ["foe"],
          biome: "default",
          questAttempt: attempt,
          questBattleSource: { questId: "pyramid", objectiveId: "floor" },
        },
        "QUEST",
      );
      expect(evolved).toBe(true);
      expect(result).toMatchObject({
        success: false,
        message: "Your entry items changed. Please try again.",
      });
      expect((await client.query.questHistory.findFirst())?.entryPaid).toBe(false);
      expect(
        await client.query.userItem.findFirst({ where: eq(userItem.id, "b") }),
      ).toMatchObject({ itemId: "evolved", quantity: 1 });
      if (fragmented)
        expect(
          await client.query.userItem.findFirst({ where: eq(userItem.id, "a") }),
        ).toMatchObject({ itemId: "ticket", quantity: 2 });
      expect(await client.query.battle.findMany()).toHaveLength(0);
      expect(await client.query.battleHistory.findMany()).toHaveLength(0);
      expect(
        await client.query.userData.findFirst({ where: eq(userData.userId, "hero") }),
      ).toMatchObject({ status: "AWAKE", battleId: null });
    });
  }

  it("charges unchanged matching stacks and starts the battle", async () => {
    const { client, attempt } = await entrySnapshot(true);
    const result = await initiateBattle(
      {
        client,
        userIds: ["hero"],
        targetIds: ["foe"],
        biome: "default",
        questAttempt: attempt,
        questBattleSource: { questId: "pyramid", objectiveId: "floor" },
      },
      "QUEST",
    );
    expect(result.success).toBe(true);
    expect(result).toHaveProperty("requiresUserRefresh", true);
    expect((await client.query.questHistory.findFirst())?.entryPaid).toBe(true);
    expect(await client.query.userItem.findMany()).toHaveLength(0);
    expect(await client.query.battle.findMany()).toHaveLength(1);
    expect(await client.query.battleHistory.findMany()).toHaveLength(1);
    expect(
      await client.query.userData.findFirst({ where: eq(userData.userId, "hero") }),
    ).toMatchObject({ status: "BATTLE", battleId: result.battleId });
  });

  const portrait =
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzphGdIHUCToatIj3q1EcUVmCM7KRrQ2d4ObS0";
  const avatarLight = "https://ui0arpl8sm.ufs.sh/f/thumbnail-VykZ_I33dlu2TwNm9aDiE.png";
  for (const [source, avatar] of [
    ["full portrait", portrait],
    ["thumbnail alone", null],
    ["replacement portrait", "https://example.com/another-guard.webp"],
  ] as const) {
    it(`keeps the quest guard's identity in admission and replay with ${source}`, async () => {
      const { client, attempt } = await entrySnapshot(false);
      await client
        .update(userData)
        .set({ avatar, avatarLight })
        .where(eq(userData.userId, "foe"));
      const result = await initiateBattle(
        {
          client,
          userIds: ["hero"],
          targetIds: ["foe"],
          actionUserId: "hero",
          returnBattle: true,
          questAttempt: attempt,
          questBattleSource: { questId: "pyramid", objectiveId: "floor" },
        },
        "QUEST",
      );
      expect(result.success).toBe(true);
      const replay = rebuildBattleReplay(await client.query.battleAction.findMany());
      const guard = replay?.[0]?.usersState.find((user) => user.isAi);
      if (!guard) throw new Error("Missing quest guard");
      expect(guard.avatar).toBe(avatar ?? avatarLight);
      expect(result).toMatchObject({
        battle: {
          usersState: expect.arrayContaining([
            expect.objectContaining({
              userId: guard.userId,
              avatar: guard.avatar,
              ...(guard.spriteAppearance && {
                spriteAppearance: guard.spriteAppearance,
              }),
            }),
          ]),
        },
      });
      if (avatar && avatar !== portrait) {
        expect(guard.spriteAppearance).toBeUndefined();
        return;
      }
      expect(guard.spriteAppearance?.npcOutfit).toBe(true);
      expect(guard.spriteAppearance?.layers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slot: "HAND_1", profile: "patrol-leaf-spear" }),
          expect.objectContaining({
            slot: "HAND_2",
            profile: "riveted-roundshield",
            mirror: true,
          }),
        ]),
      );
    });
  }

  it("sends the entry transaction's battle writes one at a time", async () => {
    const { client, attempt } = await entrySnapshot(false);
    // PlanetScale aborts a statement sent while another runs on the same transaction.
    const serial = oneStatementPerTransaction(client);
    const result = await initiateBattle(
      {
        client: serial.client,
        userIds: ["hero"],
        targetIds: ["foe"],
        biome: "default",
        questAttempt: attempt,
        questBattleSource: { questId: "pyramid", objectiveId: "floor" },
      },
      "QUEST",
    );
    expect(serial.overlaps).toEqual([]);
    expect(result.success).toBe(true);
    expect(await client.query.battle.findMany()).toHaveLength(1);
    expect(await client.query.battleHistory.findMany()).toHaveLength(1);
    expect(await client.query.battleAction.findMany()).toMatchObject([
      { battleId: result.battleId, actionId: "start" },
    ]);
  });
});
