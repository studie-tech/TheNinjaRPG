import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  overworldAiPlacement,
  quest,
  questHistory,
  userData,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import * as socials from "@/libs/socials";
import { questsRouter } from "@/server/api/routers/quests";
import * as achievementCatalogue from "@/server/utils/caches/achievementCatalogue";
import {
  DefeatOpponents,
  QuestValidator,
  SimpleObjective,
} from "@/validators/objectives";
import {
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../../../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../../setup/testDatabase";

const revision = new Date("2026-01-01T00:00:00.000Z");

describeWithDatabase("quest content saves", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    vi.spyOn(socials, "callDiscordContent").mockResolvedValue(undefined);
    await resetTables(actionLog, questHistory, quest, overworldAiPlacement, userData);
    await insertUsers([{ userId: "editor", role: "OWNER" }]);
    await insertQuests([
      {
        id: "edited",
        updatedAt: revision,
        ...QuestValidator.parse({
          name: "Quest",
          description: "Train",
          successDescription: "Done",
          questType: "mission",
          hidden: false,
          consecutiveObjectives: false,
          tierLevel: null,
          startsAt: null,
          endsAt: null,
          content: {
            objectives: [
              SimpleObjective.parse({ id: "train", task: "stats_trained", value: 10 }),
            ],
            reward: {},
            sceneCharacters: ["character"],
          },
        }),
      },
    ]);
    await insertQuestHistory([
      {
        id: "attempt",
        userId: "editor",
        questId: "edited",
        questType: "mission",
        questVersion: revision,
      },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps identical saves read-only without publishing or invalidating content", async () => {
    const db = await getTestDatabase();
    const original = (await db.query.quest.findFirst({
      where: eq(quest.id, "edited"),
    }))!;
    const history = await db.query.questHistory.findMany();
    const invalidate = vi.spyOn(achievementCatalogue, "invalidateAchievementCatalogue");
    const saved = await recordQueries(() =>
      callerForDatabase(questsRouter, "editor", db).update({
        id: original.id,
        data: QuestValidator.parse(original),
      }),
    );

    expect(saved.result).toEqual({ success: true, message: "No changes to save" });
    expect(saved.statements.every((statement) => /^select\b/i.test(statement))).toBe(
      true,
    );
    expect(await db.query.quest.findFirst({ where: eq(quest.id, "edited") })).toEqual(
      original,
    );
    expect(await db.query.questHistory.findMany()).toEqual(history);
    expect(await db.query.actionLog.findMany()).toEqual([]);
    expect(invalidate).not.toHaveBeenCalled();
    expect(Pusher.prototype.trigger).not.toHaveBeenCalled();
    expect(socials.callDiscordContent).not.toHaveBeenCalled();
  });

  it("requires NPC templates for protected allies and every attacker wave", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "guard", username: "Guard", isAi: true }]);
    const original = (await db.query.quest.findFirst({
      where: eq(quest.id, "edited"),
    }))!;
    const caller = callerForDatabase(questsRouter, "editor", db);
    const save = (ally: string, attacker: string) =>
      caller.update({
        id: original.id,
        data: QuestValidator.parse({
          ...original,
          content: {
            ...original.content,
            objectives: [
              {
                id: "protect",
                task: "protect_ally",
                allyAIs: [{ ids: [ally] }],
                opponentAIs: [{ ids: ["guard"] }, { ids: [attacker] }],
              },
            ],
          },
        }),
      });

    const invalidRoster = {
      success: false,
      message: "Choose existing NPCs for all protected allies and attacker waves.",
    };
    expect(await save("missing", "guard")).toMatchObject(invalidRoster);
    expect(await save("guard", "editor")).toMatchObject(invalidRoster);
    expect(await db.query.actionLog.findMany()).toEqual([]);
    expect((await save("guard", "guard")).success).toBe(true);

    await db.delete(userData).where(eq(userData.userId, "guard"));
    expect(await caller.clone({ id: original.id })).toMatchObject(invalidRoster);
  });

  it("saves placement-derived opponent changes even when the submitted fields match", async () => {
    const db = await getTestDatabase();
    const original = (await db.query.quest.findFirst({
      where: eq(quest.id, "edited"),
    }))!;
    await db.insert(overworldAiPlacement).values({
      id: "placement",
      aiTemplateUserId: "current-foe",
      interactionType: "HOSTILE",
      sectorList: [],
    });
    await db
      .update(quest)
      .set({
        content: {
          ...original.content,
          objectives: [
            DefeatOpponents.parse({
              id: "fight",
              task: "defeat_opponents",
              overworldPlacementId: "placement",
              opponentAIs: [{ ids: ["previous-foe"], number: 1 }],
            }),
          ],
        },
      })
      .where(eq(quest.id, original.id));
    const submitted = (await db.query.quest.findFirst({
      where: eq(quest.id, "edited"),
    }))!;
    const result = await callerForDatabase(questsRouter, "editor", db).update({
      id: submitted.id,
      data: QuestValidator.parse(submitted),
    });
    const saved = (await db.query.quest.findFirst({ where: eq(quest.id, "edited") }))!;

    expect(result.success).toBe(true);
    expect(result.message).toStartWith("Data updated:");
    expect(saved.updatedAt.getTime()).toBeGreaterThan(revision.getTime());
    expect(saved.content.objectives[0]).toMatchObject({
      opponentAIs: [{ ids: ["current-foe"], number: 1 }],
    });
    expect(await db.query.actionLog.findMany()).toHaveLength(1);
    expect(Pusher.prototype.trigger).toHaveBeenCalled();
  });
});
