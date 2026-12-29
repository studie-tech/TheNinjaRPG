import { describe, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { env } from "@/env/server.mjs";
import { CHAKRA_STORM_CLAIMS_PAUSED_MESSAGE } from "@/server/utils/chakraStormClaims";
import {
  assignQuestToUser,
  upsertQuestEntries,
  upsertQuestEntry,
} from "@/server/utils/questAssignment";
import { trackerQuest } from "../../../../setup/quest";

const quest = trackerQuest("mission-1", [], "mission", {
  name: "A-rank mission",
  questRank: "A",
  retryDelay: "none",
  maxAttempts: 10,
  maxCompletes: 1,
  requiredLevel: 1,
  maxLevel: 100,
  startsAt: null,
});

const user = {
  userId: "user-1",
  role: "USER",
  rank: "JONIN",
  level: 50,
  villageId: null,
  isOutlaw: true,
  bloodlineId: null,
  occupation: "NONE",
  medicalExperience: 0,
  huntingExperience: 0,
  gatheringExperience: 0,
  completedQuests: [],
  userQuests: [],
  questData: [],
};

const objectiveQuest = {
  ...quest,
  content: {
    objectives: [
      {
        id: "obj-1",
        task: "items_crafted",
        value: 2,
        description: "",
        successDescription: "",
      },
    ],
    reward: {},
    sceneBackground: "",
    sceneCharacters: [],
  },
};

/** Write client for re-entering a quest whose history row is `entry`; `sets` records updates. */
const entryClient = (entry: object) => {
  const sets: Record<string, unknown>[] = [];
  const client = {
    update: vi.fn(() => ({
      set: (value: Record<string, unknown>) => {
        sets.push(value);
        return { where: vi.fn().mockResolvedValue({ rowsAffected: 1 }) };
      },
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        onDuplicateKeyUpdate: vi.fn().mockResolvedValue(undefined),
      })),
    })),
    query: { questHistory: { findFirst: vi.fn().mockResolvedValue(entry) } },
  } as never;
  return { client, sets };
};

/** Minimal write client for the successful upsert + daily-counter assignment path. */
const makeClient = (
  assignedQuest: { questId: string } | null = { questId: quest.id },
) => {
  const where = vi.fn().mockResolvedValue({ rowsAffected: 1 });
  // Exposed so tests can inspect the written values.
  const set = vi.fn((_update: Record<string, unknown>) => ({ where }));
  const update = vi.fn(() => ({ set }));
  const onDuplicateKeyUpdate = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn(() => ({ onDuplicateKeyUpdate }));
  const insert = vi.fn(() => ({ values }));
  const findFirst = vi.fn().mockResolvedValue(assignedQuest);
  // Farm collection catalog: seeds with their yield crops, beside the player's log.
  const findItems = vi.fn().mockResolvedValueOnce([
    {
      farmYieldItemId: "crop-1",
      farmMinLevel: 1,
      farmYieldItem: {
        id: "crop-1",
        name: "Carrot",
        image: "/carrot.png",
        hidden: false,
      },
    },
  ]);
  const findCollectionRows = vi
    .fn()
    .mockResolvedValue([
      { itemId: "crop-1", firstHarvestedAt: new Date("2026-08-01T12:00:00Z") },
    ]);
  return {
    client: {
      update,
      insert,
      query: {
        bloodline: {
          findMany: vi.fn().mockResolvedValue([
            { id: "line-1", rank: "A", hidden: false },
            { id: "line-2", rank: "A", hidden: false },
          ]),
        },
        bloodlineRolls: {
          findMany: vi.fn().mockResolvedValue([{ bloodlineId: "line-1" }]),
        },
        item: { findMany: findItems },
        farmCollectionLog: { findMany: findCollectionRows },
        overworldAiPlacementQuest: { findFirst },
      },
    } as never,
    update,
    set,
    insert,
    findFirst,
  };
};

/**
 * Renders a drizzle `sql` fragment to its statement + bound params. The bulk reset removes the
 * tracker with raw JSON surgery, so asserting on the SET payload object alone cannot tell
 * "drop this one tracker" apart from "wipe every tracker this user has".
 */
const render = (fragment: unknown) => new MySqlDialect().sqlToQuery(fragment as SQL);

/**
 * Client for the bulk reset: one LEFT JOIN select, then insert + batched updates.
 * `rowsAffected` is consumed in statement order; the removal repeats while it stays non-zero,
 * so the default models one removal, its terminating no-op pass, and the history reopen.
 */
const makeBulkClient = (
  rows: { userId: string; historyId: string | null }[],
  rowsAffected: number[] = [1, 0, 1],
) => {
  const sets: Record<string, unknown>[] = [];
  const wheres: unknown[] = [];
  const update = vi.fn(() => ({
    set: (value: Record<string, unknown>) => {
      const affected = rowsAffected[sets.length] ?? 0;
      sets.push(value);
      return {
        where: vi.fn((condition: unknown) => {
          wheres.push(condition);
          return Promise.resolve({ rowsAffected: affected });
        }),
      };
    },
  }));
  const onDuplicateKeyUpdate = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn((_rows: { userId: string }[]) => ({ onDuplicateKeyUpdate }));
  const insert = vi.fn(() => ({ values }));
  const select = vi.fn(() => ({
    from: vi.fn(() => ({
      leftJoin: vi.fn(() => ({ where: vi.fn().mockResolvedValue(rows) })),
    })),
  }));
  return {
    client: { select, update, insert } as never,
    sets,
    wheres,
    update,
    insert,
    values,
    select,
  };
};

describe("quest assignment", () => {
  it("keeps scouting attempts and slots free while daily payouts are paused", async () => {
    const configured = env.CHAKRA_STORM_CLAIMS_ENABLED;
    const start = async (
      id: string,
      type: "starter" | "story",
      task: string,
      previous?: "active" | "spent",
    ) => {
      const { client, update, insert } = makeClient();
      const offered = trackerQuest(
        id,
        [
          {
            id: "d1",
            task: "dialog",
            nextObjectiveId: [{ text: "Go", nextObjectiveId: "c1" }],
          },
          { id: "c1", task, value: 1 },
        ],
        type,
        {
          consecutiveObjectives: true,
          maxAttempts: 1,
          retryDelay: "none",
          questRank: "D",
        },
      );
      const result = await assignQuestToUser({
        client,
        user: {
          ...user,
          village: { sector: 42 },
          userQuests:
            previous === "active" ? [{ questId: id, quest: offered, endAt: null }] : [],
        } as never,
        quest: offered as never,
        source: "ui",
        sectorVillage: { sector: 42, structures: [{ route: "/academy" }] } as never,
        prevAttempt:
          previous === "spent"
            ? ({ previousAttempts: 1, endAt: new Date() } as never)
            : undefined,
      });
      return { result, update, insert };
    };
    try {
      for (const [id, type] of [
        ["blacksteel-ch13-sick-pup", "starter"],
        ["blacksteel-lead-violet-glow", "story"],
      ] as const) {
        for (const setting of [undefined, "false"]) {
          Object.assign(env, { CHAKRA_STORM_CLAIMS_ENABLED: setting });
          const { result, update, insert } = await start(
            id,
            type,
            "chakra_storm_scout",
          );
          expect(result).toMatchObject({
            success: false,
            message: CHAKRA_STORM_CLAIMS_PAUSED_MESSAGE,
          });
          expect(insert).not.toHaveBeenCalled();
          expect(update).not.toHaveBeenCalled();
        }
        for (const [previous, message] of [
          ["active", "already on this quest"],
          ["spent", "attempted too many times"],
        ] as const) {
          const { result, update, insert } = await start(
            id,
            type,
            "chakra_storm_scout",
            previous,
          );
          expect(result.message).toContain(message);
          expect(insert).not.toHaveBeenCalled();
          expect(update).not.toHaveBeenCalled();
        }
        const other = await start(id, type, "cook_meal");
        expect(other.result.success).toBe(true);
        env.CHAKRA_STORM_CLAIMS_ENABLED = "true";
        const enabled = await start(id, type, "chakra_storm_scout");
        expect(enabled.result.success).toBe(true);
        expect(enabled.insert).toHaveBeenCalledTimes(1);
      }
    } finally {
      Object.assign(env, { CHAKRA_STORM_CLAIMS_ENABLED: configured });
    }
  });

  it("initializes a collection objective from bloodlines owned before quest acceptance", async () => {
    const { client, set } = makeClient();
    const collector = { ...user, bloodlineId: "line-2", userQuests: [] };
    const collectionQuest = {
      ...quest,
      content: {
        ...quest.content,
        objectives: [
          { id: "collect", task: "bloodline_collection", bloodlineRanks: ["A"] },
        ],
      },
    };
    await upsertQuestEntry(
      client,
      collector as never,
      collectionQuest as never,
      "ui",
      null,
    );
    expect(set.mock.calls[0]?.[0].questData).toMatchObject([
      { id: quest.id, goals: [{ id: "collect", value: 2, target: 2, done: true }] },
    ]);
  });

  it("starts a UI mission with a history upsert, tracker write and counter", async () => {
    const { client, update, insert } = makeClient();

    const result = await assignQuestToUser({
      client,
      user: { ...user, userQuests: [] } as never,
      quest: quest as never,
      source: "ui",
      sectorVillage: null,
      prevAttempt: undefined,
    });

    expect(result).toMatchObject({
      success: true,
      message: "Quest started: A-rank mission",
    });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("rejects a concurrent mission before issuing any writes", async () => {
    const { client, update, insert } = makeClient();
    const activeMission = {
      id: "history-active",
      questId: "other-mission",
      questType: "mission",
      endAt: null,
      quest: { ...quest, id: "other-mission", name: "Other mission" },
    };

    const result = await assignQuestToUser({
      client,
      user: { ...user, userQuests: [activeMission] } as never,
      quest: quest as never,
      source: "ui",
      sectorVillage: null,
      prevAttempt: undefined,
    });

    expect(result.success).toBe(false);
    expect(result.message).toContain("Already active mission");
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps structure/occupation-gated quest types out of the NPC source", async () => {
    const { client, update, insert } = makeClient();

    const result = await assignQuestToUser({
      client,
      user: { ...user, occupation: "HUNTER", userQuests: [] } as never,
      quest: { ...quest, questType: "hunting", questRank: "B" } as never,
      source: "overworld_npc",
      prevAttempt: undefined,
    });

    expect(result).toEqual({
      success: false,
      message:
        "New hunts are available on the Hunter contract board. Existing hunting quests can still be completed.",
    });
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects a direct UI start for an NPC-only overworld quest without writes", async () => {
    const { client, update, insert } = makeClient();

    const result = await assignQuestToUser({
      client,
      user: { ...user, userQuests: [] } as never,
      quest: { ...quest, questType: "overworld" } as never,
      source: "ui",
      sectorVillage: null,
      prevAttempt: undefined,
    });

    expect(result).toEqual({
      success: false,
      message: "This quest can only be accepted from its assigned overworld NPC.",
    });
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("grants an overworld quest when it belongs to the interacting NPC placement", async () => {
    const { client, update, insert, findFirst } = makeClient({ questId: quest.id });

    const result = await assignQuestToUser({
      client,
      user: { ...user, userQuests: [] } as never,
      quest: { ...quest, questType: "overworld" } as never,
      source: "overworld_npc",
      overworldPlacementId: "placement-1",
      prevAttempt: undefined,
    });

    expect(result).toMatchObject({
      success: true,
      message: "Quest started: A-rank mission",
    });
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("rejects an overworld quest that is not assigned to the interacting NPC", async () => {
    const { client, update, insert } = makeClient(null);

    const result = await assignQuestToUser({
      client,
      user: { ...user, userQuests: [] } as never,
      quest: { ...quest, questType: "overworld" } as never,
      source: "overworld_npc",
      overworldPlacementId: "placement-2",
      prevAttempt: undefined,
    });

    expect(result).toEqual({
      success: false,
      message: "This quest is not assigned to this overworld NPC.",
    });
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("blocks objective and bulk assignment bypasses at the write boundary", async () => {
    const { client, update, insert } = makeClient();
    const overworldQuest = { ...quest, questType: "overworld" } as never;

    await expect(
      upsertQuestEntry(
        client,
        { ...user, userQuests: [] } as never,
        overworldQuest,
        "quest_objective",
      ),
    ).rejects.toThrow("Overworld quests can only be accepted from their assigned NPC.");
    await expect(
      upsertQuestEntries(client, overworldQuest, undefined as never),
    ).rejects.toThrow("Overworld quests cannot be assigned to users in bulk.");
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("clears reused daily tracker progress during bulk reassignment", async () => {
    const daily = { ...quest, questType: "daily" };
    const { client, sets, wheres, update, select, insert } = makeBulkClient([
      { userId: user.userId, historyId: "history-1" },
    ]);

    await upsertQuestEntries(client, daily as never, undefined as never);

    // Both branches share the one LEFT JOIN pass; nobody is missing a history row here.
    expect(select).toHaveBeenCalledTimes(1);
    expect(insert).not.toHaveBeenCalled();

    // The tracker must be gone before the quest reopens, or the window in between hands out a
    // free daily: the quest is active while last run's fully-done tracker still reads resolved.
    const reopenIndex = sets.findIndex((set) => "completed" in set);
    expect(reopenIndex).toBeGreaterThan(0);
    expect(sets.slice(0, reopenIndex).every((set) => "questData" in set)).toBe(true);
    expect(reopenIndex).toBe(sets.length - 1);

    const removal = render(sets[0]?.questData);
    expect(removal.sql).toContain("JSON_REMOVE");
    // Scoped to this one tracker, not the whole document, and matched on the top-level id only.
    expect(removal.sql).toContain("JSON_SEARCH");
    expect(removal.sql).toContain("$[*].id");
    expect(removal.params).toContain(daily.id);
    // JSON_SEARCH matches with LIKE semantics and nanoid ids contain `_`, so the id has to be
    // escaped or the reset drops some other quest's tracker.
    expect(removal.sql).toContain(
      "REPLACE(REPLACE(REPLACE(?, '#', '##'), '%', '#%'), '_', '#_')",
    );
    // Rows with no tracker for this quest are skipped rather than written with a NULL document.
    expect(render(wheres[0]).sql).toContain("IS NOT NULL");

    expect(sets[reopenIndex]).toMatchObject({ completed: 0, endAt: null });
  });

  it("repeats the removal until a pass finds no tracker left to drop", async () => {
    // JSON_SEARCH 'one' drops a single tracker per statement; with duplicate ids in questData,
    // stopping after one pass leaves the survivor for getNewTrackers to reuse.
    const { client, sets } = makeBulkClient(
      [{ userId: user.userId, historyId: "history-1" }],
      [1, 1, 0, 1],
    );

    await upsertQuestEntries(
      client,
      { ...quest, questType: "daily" } as never,
      undefined as never,
    );

    const reopenIndex = sets.findIndex((set) => "completed" in set);
    expect(reopenIndex).toBe(3);
    expect(sets.slice(0, 3).every((set) => "questData" in set)).toBe(true);
  });

  it("leaves the quest shut when the removal never finishes clearing a batch", async () => {
    // questData has no length limit, so a batch can in principle outlast the pass cap. Reopening
    // then would produce exactly what the removal prevents: an active quest whose tracker still
    // reads complete.
    const { client, sets, update } = makeBulkClient(
      [{ userId: user.userId, historyId: "history-1" }],
      Array.from({ length: 80 }, () => 1),
    );

    await upsertQuestEntries(
      client,
      { ...quest, questType: "daily" } as never,
      undefined as never,
    );

    expect(sets.every((set) => "questData" in set)).toBe(true);
    expect(sets.some((set) => "completed" in set)).toBe(false);
    expect(update).toHaveBeenCalledTimes(50);
  });

  it("reruns a reset statement that InnoDB picked as a deadlock victim", async () => {
    // The reset shares midnight with crons that update every UserData row; a deadlock rolls
    // back only the losing statement, so the guarded statement can simply run again.
    const { client, sets, wheres } = makeBulkClient(
      [{ userId: user.userId, historyId: "history-1" }],
      [0, 1, 0, 1],
    );
    const update = (client as unknown as { update: ReturnType<typeof vi.fn> }).update;
    const realUpdate = update.getMockImplementation()!;
    update.mockImplementationOnce(() => ({
      set: (value: Record<string, unknown>) => {
        sets.push(value);
        return {
          where: vi.fn(() =>
            Promise.reject(
              new Error("Deadlock found when trying to get lock (errno 1213)"),
            ),
          ),
        };
      },
    }));
    update.mockImplementation(realUpdate);

    await upsertQuestEntries(
      client,
      { ...quest, questType: "daily" } as never,
      undefined as never,
    );

    // deadlocked removal, its rerun, the terminating no-op pass, then the reopen
    expect(sets.map((set) => ("questData" in set ? "remove" : "reopen"))).toEqual([
      "remove",
      "remove",
      "remove",
      "reopen",
    ]);
    expect(wheres).toHaveLength(3);
  });

  it("stops before the next batch once the deadline has passed", async () => {
    // Two batches of users; the clock crosses the deadline after the first one, so the second
    // stays untouched for the caller to pick up on its next invocation.
    const rows = Array.from({ length: 150 }, (_, i) => ({
      userId: `user-${i}`,
      historyId: `history-${i}`,
    }));
    const { client, sets } = makeBulkClient(rows, [0, 0]);
    const ticks = [1_000, 10_000];
    const clock = vi
      .spyOn(Date, "now")
      .mockImplementation(() => ticks.shift() ?? 10_000);
    try {
      const finished = await upsertQuestEntries(
        client,
        { ...quest, questType: "daily" } as never,
        undefined as never,
        5_000,
      );

      expect(finished).toBe(false);
      expect(sets.filter((set) => "completed" in set)).toHaveLength(1);
    } finally {
      clock.mockRestore();
    }
  });

  it("reports a finished reset when every batch ran inside the deadline", async () => {
    const { client } = makeBulkClient([
      { userId: user.userId, historyId: "history-1" },
    ]);

    const finished = await upsertQuestEntries(
      client,
      { ...quest, questType: "daily" } as never,
      undefined as never,
      Date.now() + 60_000,
    );

    expect(finished).toBe(true);
  });

  it("batches distinct users when a quest has duplicate history rows", async () => {
    const daily = { ...quest, questType: "daily" };
    const { client, wheres } = makeBulkClient([
      { userId: "user-1", historyId: "history-1" },
      { userId: "user-1", historyId: "history-2" },
      { userId: "user-2", historyId: "history-3" },
    ]);

    await upsertQuestEntries(client, daily as never, undefined as never);

    const params = render(wheres[0]).params;
    expect(params.filter((param) => param === "user-1")).toHaveLength(1);
    expect(params).toContain("user-2");
  });

  it("reuses one history row lookup and inserts only for users missing a row", async () => {
    const daily = { ...quest, questType: "daily" };
    const { client, select, insert, values } = makeBulkClient([
      { userId: "user-1", historyId: "history-1" },
      { userId: "user-2", historyId: null },
    ]);

    await upsertQuestEntries(client, daily as never, undefined as never);

    expect(select).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(values.mock.calls[0]?.[0]).toMatchObject([
      { userId: "user-2", questId: daily.id, questType: "daily" },
    ]);
  });

  it("leaves existing runs alone when only missing players are assigned", async () => {
    const event = { ...quest, questType: "event" };
    const { client, values, sets, wheres } = makeBulkClient([
      { userId: "user-1", historyId: "history-1" },
      { userId: "user-2", historyId: null },
    ]);

    await upsertQuestEntries(client, event as never, undefined as never, undefined, {
      onlyMissing: true,
    });

    expect(values.mock.calls[0]?.[0]).toMatchObject([{ userId: "user-2" }]);
    // Every reset statement is scoped to the new player only.
    expect(sets.some((set) => "completed" in set)).toBe(true);
    for (const where of wheres) {
      const params = render(where).params;
      expect(params).toContain("user-2");
      expect(params).not.toContain("user-1");
    }
  });

  it("touches nobody when every selected player already has a run", async () => {
    const { client, insert, update } = makeBulkClient([
      { userId: "user-1", historyId: "history-1" },
    ]);

    await upsertQuestEntries(
      client,
      { ...quest, questType: "event" } as never,
      undefined as never,
      undefined,
      { onlyMissing: true },
    );

    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps tracker progress when re-entering a quest attempt that is still open", async () => {
    // A `start_quest` objective consequence can name a quest the player is already working
    // through. Restart semantics would silently throw that progress away.
    const openTracker = {
      id: objectiveQuest.id,
      goals: [{ id: "obj-1", done: false, value: 1 }],
      startAt: new Date().toISOString(),
    };
    const openEntry = {
      id: "history-1",
      userId: user.userId,
      questId: objectiveQuest.id,
      questType: objectiveQuest.questType,
      completed: 0,
      endAt: null,
      previousAttempts: 1,
    };

    const { client, sets } = entryClient(openEntry);

    await upsertQuestEntry(
      client,
      {
        ...user,
        questData: [openTracker],
        userQuests: [{ ...openEntry, quest: objectiveQuest }],
      } as never,
      objectiveQuest as never,
      "quest_objective",
      openEntry as never,
    );

    const questDataWrite = sets.find((set) => "questData" in set);
    const trackers = (questDataWrite?.questData ?? []) as {
      id: string;
      goals: { id: string; value?: number }[];
    }[];
    const goal = trackers
      .find((tracker) => tracker.id === objectiveQuest.id)
      ?.goals.find((g) => g.id === "obj-1");
    expect(goal?.value).toBe(1);
  });

  it("resets stale tracker state when restarting an already-attempted quest", async () => {
    const staleTracker = {
      id: objectiveQuest.id,
      goals: [{ id: "obj-1", done: true, value: 2 }],
      startAt: new Date().toISOString(),
    };
    const existingEntry = {
      id: "history-1",
      userId: user.userId,
      questId: objectiveQuest.id,
      questType: objectiveQuest.questType,
      completed: 1,
      endAt: new Date(),
      previousAttempts: 1,
    };

    const { client, sets } = entryClient(existingEntry);

    await upsertQuestEntry(
      client,
      {
        ...user,
        questData: [staleTracker],
        userQuests: [{ ...existingEntry, quest: objectiveQuest }],
      } as never,
      objectiveQuest as never,
      "system",
      existingEntry as never,
    );

    const questDataWrite = sets.find((set) => "questData" in set);
    expect(questDataWrite).toBeTruthy();
    const trackers = (questDataWrite?.questData ?? []) as {
      id: string;
      goals: { id: string; done?: boolean; value?: number }[];
    }[];
    const tracker = trackers.find((t) => t.id === objectiveQuest.id);
    const goal = tracker?.goals.find((g) => g.id === "obj-1");
    expect(goal?.done).toBe(false);
    expect(goal?.value).toBe(0);
  });

  it("rejects a quest above the user's farming level before issuing writes", async () => {
    const { client, update, insert } = makeClient();

    const result = await assignQuestToUser({
      client,
      user: { ...user, userQuests: [] } as never,
      quest: { ...quest, requiredFarmingLevel: 2 } as never,
      source: "ui",
      sectorVillage: null,
      prevAttempt: undefined,
    });

    expect(result.success).toBe(false);
    expect(result.message).toContain("farming level 2");
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("hydrates collection progress when the quest is accepted", async () => {
    const { client, set } = makeClient();
    const collectionQuest = {
      ...quest,
      id: "farm-collection",
      content: {
        ...quest.content,
        objectives: [
          {
            id: "collection-goal",
            task: "farming_collection_log",
            value: 1,
            description: "",
            successDescription: "",
          },
        ],
      },
    };

    await upsertQuestEntry(
      client,
      { ...user, userQuests: [] } as never,
      collectionQuest as never,
      "system",
      null,
    );

    const trackerWrite = set.mock.calls
      .map(([update]) => update)
      .find((update) => "questData" in update);
    expect(trackerWrite?.questData).toBeInstanceOf(Array);
    const questData = trackerWrite?.questData as
      | { goals: { id: string; value: number; done: boolean }[] }[]
      | undefined;
    expect(questData?.[0]?.goals[0]).toMatchObject({
      id: "collection-goal",
      value: 1,
      done: true,
    });
  });

  it.each(["ui", "pet_task", "overworld_npc"] as const)(
    "rejects Special quests from %s without writes",
    async (source) => {
      const { client, update, insert } = makeClient();
      expect(
        await assignQuestToUser({
          client,
          user: { ...user } as never,
          quest: { ...quest, questType: "special" } as never,
          source,
          prevAttempt: undefined,
        }),
      ).toMatchObject({
        success: false,
        message: expect.stringContaining("consuming an item"),
      });
      expect(update).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it.each([
    "ui",
    "pet_task",
    "overworld_npc",
    "random_assignment",
    "system",
    "quest_objective",
  ] as const)("blocks Special quest upserts from %s", async (source) => {
    const { client, update, insert } = makeClient();
    await expect(
      upsertQuestEntry(
        client,
        { ...user } as never,
        { ...quest, questType: "special" } as never,
        source,
      ),
    ).rejects.toThrow("consuming an item");
    expect(update).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("blocks bulk Special grants", async () => {
    const { client, update, insert } = makeClient();
    await expect(
      upsertQuestEntries(
        client,
        { ...quest, questType: "special" } as never,
        undefined as never,
      ),
    ).rejects.toThrow("consuming an item");
    expect(update).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([
    { startsAt: "2999-01-01" },
    { endsAt: "2000-01-01" },
    { questRank: "S" as const },
  ])(
    "rejects an item grant outside its date or player rank requirements: %j",
    async (change) => {
      const { client, update, insert } = makeClient();
      const result = await assignQuestToUser({
        client,
        user: { ...user, rank: "CHUNIN", userQuests: [] } as never,
        quest: { ...quest, questType: "special", questRank: "D", ...change } as never,
        source: "item",
        inTransaction: true,
        prevAttempt: undefined,
      });
      expect(result.success).toBe(false);
      expect(update).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it("starts a Special quest through the item transaction without incrementing daily quotas", async () => {
    const { client, set } = makeClient();
    const result = await assignQuestToUser({
      client,
      user: { ...user, userQuests: [] } as never,
      quest: {
        ...quest,
        questType: "special",
        maxAttempts: 0,
        maxCompletes: 0,
        retryDelay: "daily",
      } as never,
      source: "item",
      inTransaction: true,
      prevAttempt: undefined,
    });
    expect(result).toMatchObject({
      success: true,
      message: expect.stringContaining("Quest started"),
    });
    expect(set.mock.calls.some(([update]) => "dailyMissions" in update)).toBe(false);
  });
});
