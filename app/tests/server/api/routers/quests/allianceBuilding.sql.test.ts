import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { item, quest, questHistory, userData, userItem } from "@/drizzle/schema";
import { getQuestRewardSummary } from "@/libs/objectives";
import { questsRouter } from "@/server/api/routers/quests";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertItems,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("allianceBuilding entry stock", () => {
  beforeEach(async () => {
    await resetTables(questHistory, quest, userItem, item, userData);
    await insertUsers([{ userId: "hero", status: "AWAKE", rank: "CHUNIN", level: 50 }]);
    await insertItems([{ id: "ticket", name: "Event Ticket" }]);
    await insertQuests([
      {
        id: "paid",
        name: "Paid Event",
        questType: "event",
        questRank: "D",
        hidden: false,
        maxAttempts: 10,
        maxCompletes: 10,
        content: {
          objectives: [],
          reward: ObjectiveReward.parse({ reward_money: 100 }),
          entryItems: [{ ids: ["ticket"], number: 2 }],
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
  });

  it("counts only carried stacks, as the entry charge does", async () => {
    await insertUserItems([
      { id: "pack", userId: "hero", itemId: "ticket", quantity: 1 },
      { id: "pouch", userId: "hero", itemId: "ticket", quantity: 2 },
      { id: "home", userId: "hero", itemId: "ticket", quantity: 9, storedAtHome: true },
      { id: "sold", userId: "hero", itemId: "ticket", quantity: 9, isInAuction: true },
    ]);
    const quests = await callerFor(questsRouter, "hero");
    const hall = await quests.allianceBuilding({ level: 50, rank: ["D"] });
    expect(hall.map((entry) => entry.entryRequirements)).toEqual([
      [{ itemId: "ticket", quantity: 2, name: "Event Ticket", owned: 3 }],
    ]);
  });

  it("lists quests without their objectives, keeping the reward they summarize", async () => {
    const db = await getTestDatabase();
    const stored = await db.query.quest.findFirst({ where: eq(quest.id, "paid") });
    const quests = await callerFor(questsRouter, "hero");
    const [listed] = await quests.allianceBuilding({ level: 50, rank: ["D"] });
    expect(listed?.content).not.toHaveProperty("objectives");
    expect(listed?.content.reward).toEqual(stored!.content.reward);
    expect(listed?.rewardSummary).toEqual(getQuestRewardSummary(stored!.content));
    expect(listed?.rewardSummary).not.toBeUndefined();
  });

  it("reports a missing item as zero owned, named from the catalogue", async () => {
    const quests = await callerFor(questsRouter, "hero");
    const hall = await quests.allianceBuilding({ level: 50, rank: ["D"] });
    expect(hall[0]?.entryRequirements).toEqual([
      { itemId: "ticket", quantity: 2, name: "Event Ticket", owned: 0 },
    ]);
  });

  it("names a hidden entry item the player does not carry", async () => {
    // Players don't get hidden items from item.getAllNames, so the server names them.
    const db = await getTestDatabase();
    await db.update(item).set({ hidden: true }).where(eq(item.id, "ticket"));
    const quests = await callerFor(questsRouter, "hero");
    const hall = await quests.allianceBuilding({ level: 50, rank: ["D"] });
    expect(hall[0]?.entryRequirements).toEqual([
      { itemId: "ticket", quantity: 2, name: "Event Ticket", owned: 0 },
    ]);
  });
});
