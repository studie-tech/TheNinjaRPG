import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { Quest } from "@/drizzle/schema";
import { useQuestEditForm } from "@/hooks/quest";
import * as toast from "@/libs/toast";
import {
  getObjectiveSchema,
  InstantStartBattleObjective,
  QuestFormSchema,
  QuestValidator,
  RaidObjective,
  SimpleObjective,
} from "@/validators/objectives";
import { letterQuest } from "../setup/quest";
import { mockUserContextValue } from "../setup/userContext";

const tickets = [{ ids: ["ticket"], number: 2 }];
const floor = InstantStartBattleObjective.parse({
  id: "floor",
  task: "start_battle",
  opponentAIs: [{ ids: ["foe"], number: 1 }],
});
const savedQuest = {
  ...QuestValidator.parse({
    name: "Ticketed Pyramid",
    description: "Enter",
    successDescription: "Done",
    questType: "battlepyramid",
    hidden: false,
    consecutiveObjectives: false,
    endsAt: null,
    startsAt: null,
    tierLevel: null,
    content: { entryItems: tickets, isolated: true, objectives: [floor], reward: {} },
  }),
  id: "pyramid",
  createdAt: new Date(),
  updatedAt: new Date(),
} as Quest;
const save = vi.fn(async (_input: unknown) => ({ success: true }));
const names = { useQuery: () => ({ data: [], isPending: false }) };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    item: { getAllNames: names },
    jutsu: { getAllNames: names },
    profile: { getAllAiNames: names },
    village: { getAllNames: names },
    title: { getAllNames: names },
    badge: { getAll: names },
    gameAsset: { getAllNames: names },
    bloodline: { getAllNames: names },
    sageMode: { getAllNames: names },
    quests: {
      getAllNames: names,
      update: { useMutation: () => ({ mutateAsync: save, isPending: false }) },
    },
  });
  mockUserContextValue({
    data: { role: "OWNER" },
  } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("quest run editor validation and payload", () => {
  it("offers and saves unlimited attempt and completion limits", async () => {
    const { result } = renderHook(() =>
      useQuestEditForm(structuredClone(savedQuest), async () => undefined),
    );
    expect(result.current.formData).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "maxAttempts", unlimitedValue: -1 }),
        expect.objectContaining({ id: "maxCompletes", unlimitedValue: -1 }),
      ]),
    );
    await act(async () => {
      result.current.form.setValue("maxAttempts", -1);
      result.current.form.setValue("maxCompletes", -1);
      await result.current.handleQuestSubmit();
    });
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      data: { maxAttempts: -1, maxCompletes: -1 },
    });
  });
  it("saves layout-only edits and reloads their shared positions", async () => {
    const positions = { floor: { x: -125.5, y: 300 } };
    const { result, unmount } = renderHook(() =>
      useQuestEditForm(structuredClone(savedQuest), async () => undefined),
    );
    await act(async () => {
      result.current.setNodePositions(positions);
    });
    expect(result.current.getSuggestionData()).toMatchObject({
      content: { nodePositions: positions },
    });
    await act(async () => {
      await result.current.handleQuestSubmit();
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      data: { content: { nodePositions: positions } },
    });
    unmount();
    const reopened = {
      ...structuredClone(savedQuest),
      content: { ...savedQuest.content, nodePositions: positions },
    };
    const next = renderHook(() => useQuestEditForm(reopened, async () => undefined));
    expect(next.result.current.currentValues.content.nodePositions).toEqual(positions);
  });

  it("retains arranged nodes when adding objectives and removes deleted coordinates", async () => {
    const quest = {
      ...structuredClone(savedQuest),
      content: { ...savedQuest.content, nodePositions: { floor: { x: 40, y: 90 } } },
    };
    const { result } = renderHook(() => useQuestEditForm(quest, async () => undefined));
    await act(async () => {
      result.current.setObjectives([floor, { ...floor, id: "copy" }]);
    });
    expect(result.current.currentValues.content.nodePositions).toEqual(
      quest.content.nodePositions,
    );
    await act(async () => {
      result.current.setObjectives([{ ...floor, id: "copy" }]);
    });
    expect(result.current.getSuggestionData()?.content.nodePositions).toEqual({});
  });

  it("undoes a deletion without reviving a greeting cleared on another objective", async () => {
    const quest = {
      ...savedQuest,
      ...QuestValidator.parse({ ...savedQuest, ...letterQuest() }),
    } as Quest;
    const { result } = renderHook(() => useQuestEditForm(quest, async () => undefined));
    // The undo toast holds the setter from the render that removed the opening.
    const { objectives, setObjectives } = result.current;
    await act(async () => setObjectives(objectives.slice(1)));
    expect(result.current.currentValues.content.postDialogue?.topics).toMatchObject([
      { objectiveId: "read" },
    ]);
    await act(async () => {
      result.current.form.setValue("content.postDialogue", { topics: [] });
    });
    await act(async () => setObjectives(objectives));
    expect(result.current.getSuggestionData()?.content.postDialogue?.topics).toEqual(
      quest.content.postDialogue?.topics.slice(0, 1),
    );
  });

  it.each(["raid", "village_mission", "achievement", "story"] as const)(
    "converts a saved ticketed isolated Pyramid to %s before validation",
    async (questType) => {
      const { result } = renderHook(() =>
        useQuestEditForm(structuredClone(savedQuest), async () => undefined),
      );
      await act(async () => {
        result.current.form.setValue("questType", questType);
        if (questType === "raid") {
          result.current.setObjectives([
            RaidObjective.parse({
              id: "raid",
              task: "open_raid",
              sector: 1,
              opponentAIs: [{ ids: ["foe"], number: 1 }],
            }),
          ]);
          result.current.form.setValue("raidBossMaxHealth", 100);
          result.current.form.setValue("raidBossCurrentHealth", 100);
        } else if (questType === "village_mission") {
          result.current.setObjectives([
            SimpleObjective.parse({
              id: "kills",
              task: "pvp_kills",
              description: "Defeat enemies",
              value: 10,
            }),
          ]);
          result.current.form.setValue("content.reward.reward_tokens", 100);
          result.current.form.setValue("reward_tokens", 100);
        }
      });
      // Validate the original form state, before either save/suggestion serializer runs.
      const parsed = QuestFormSchema.safeParse(result.current.form.getValues());
      expect(parsed.success).toBe(true);
      if (parsed.success)
        expect(parsed.data.content).toMatchObject({
          entryItems: questType === "story" ? tickets : [],
          isolated: false,
        });
      let valid = false;
      await act(async () => {
        valid = await result.current.form.trigger();
        await result.current.handleQuestSubmit();
      });
      expect(valid).toBe(true);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]?.[0]).toMatchObject({
        data: {
          questType,
          content: {
            entryItems: questType === "story" ? tickets : [],
            isolated: false,
          },
        },
      });
      expect(result.current.getSuggestionData()).toMatchObject({
        content: { entryItems: questType === "story" ? tickets : [], isolated: false },
      });
    },
  );

  it("validates newly added tickets against the edited objectives", async () => {
    const quest = structuredClone(savedQuest);
    quest.content.entryItems = [];
    quest.content.objectives = [];
    const { result } = renderHook(() => useQuestEditForm(quest, async () => undefined));
    await act(async () => {
      result.current.form.setValue("entryItems", tickets);
      await result.current.handleQuestSubmit();
    });
    expect(save).not.toHaveBeenCalled();
    expect(result.current.getSuggestionData()).toBeNull();
    await act(async () => {
      result.current.setObjectives([floor]);
    });
    await act(async () => {
      await result.current.handleQuestSubmit();
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      data: { content: { entryItems: tickets } },
    });
  });

  it("validates cleared entry items and isolation instead of the saved nested values", async () => {
    const { result } = renderHook(() =>
      useQuestEditForm(structuredClone(savedQuest), async () => undefined),
    );
    await act(async () => {
      result.current.form.setValue("entryItems", []);
      result.current.form.setValue("isolated", false);
      result.current.setObjectives([]);
    });
    const parsed = QuestFormSchema.safeParse(result.current.form.getValues());
    expect(parsed.success).toBe(true);
    if (parsed.success)
      expect(parsed.data.content).toMatchObject({ entryItems: [], isolated: false });
    await act(async () => {
      await result.current.handleQuestSubmit();
    });
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      data: { content: { entryItems: [], isolated: false } },
    });
  });

  it("keeps server validation strict for collective tickets and non-Pyramid isolation", () => {
    for (const questType of ["raid", "village_mission", "achievement"] as const) {
      const parsed = QuestValidator.safeParse({
        ...savedQuest,
        questType,
        content: { ...savedQuest.content, isolated: false },
      });
      expect(parsed.success).toBe(false);
      if (!parsed.success)
        expect(
          parsed.error.issues.some(
            (issue) => issue.path.join(".") === "content.entryItems",
          ),
        ).toBe(true);
    }
    expect(
      QuestValidator.safeParse({ ...savedQuest, questType: "story" }).success,
    ).toBe(false);
  });
});

describe("quest reward saves on an event saved before newer reward fields", () => {
  const route = getObjectiveSchema("move_to_location").parse({
    id: "route",
    task: "move_to_location",
    sector: 847,
    longitude: 11,
    latitude: 12,
  });
  const win = getObjectiveSchema("win_quest").parse({ id: "win", task: "win_quest" });
  const parsed = QuestValidator.parse({
    name: "Resort in Need",
    description: "Help",
    successDescription: "Done",
    questType: "event",
    hidden: false,
    consecutiveObjectives: true,
    endsAt: null,
    startsAt: null,
    tierLevel: null,
    content: {
      objectives: [{ ...route, nextObjectiveId: "win" }, win],
      reward: {},
    },
  });
  // The stored row lacks the optional reward keys that the editor now sends as undefined.
  const {
    reward_pet_experience: _pet,
    reward_level: _level,
    reward_stats: _stats,
    reward_packages: _packages,
    ...legacyReward
  } = parsed.content.reward;
  const resort = {
    ...parsed,
    content: { ...parsed.content, reward: legacyReward },
    id: "resort",
    createdAt: new Date(),
    updatedAt: new Date(),
  } as Quest;
  const render = () =>
    renderHook(() => useQuestEditForm(structuredClone(resort), async () => undefined));

  beforeEach(() => {
    vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  });

  it("says there is nothing to save instead of saving an untouched quest", async () => {
    const { result } = render();
    await act(async () => {
      await result.current.handleQuestSubmit();
    });
    expect(save).not.toHaveBeenCalled();
    expect(result.current.saveFeedback).toEqual({
      success: true,
      message: "No unsaved changes",
    });
  });

  it("sends quest-level reward fields and packages", async () => {
    const { result } = render();
    const pack = {
      id: "attachment",
      packageId: "single-major-event",
      name: "Single Major Event",
      description: "",
      rewards: { ...parsed.content.reward, reward_money: 70000 },
    };
    await act(async () => {
      result.current.form.setValue("reward_tokens", 500, { shouldDirty: true });
      result.current.form.setValue("reward_packages", [pack] as never, {
        shouldDirty: true,
      });
      await result.current.handleQuestSubmit();
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      data: {
        content: {
          reward: { reward_tokens: 500, reward_packages: [{ id: "attachment" }] },
        },
      },
    });
  });
});

describe("default location guard", () => {
  const edited = (patch: object) =>
    getObjectiveSchema("move_to_location").parse({
      id: "route",
      task: "move_to_location",
      sector: 847,
      longitude: 11,
      latitude: 12,
      ...patch,
    });
  const located = (objective: ReturnType<typeof edited>) =>
    ({
      ...savedQuest,
      questType: "story",
      content: {
        ...savedQuest.content,
        entryItems: [],
        isolated: false,
        objectives: [objective],
      },
    }) as Quest;

  it.each([
    ["sector 0", {}, { sector: 0 }, "Objective 1 (move_to_location) uses sector 0"],
    [
      "sector 0 on a task without placement support",
      {},
      { sector: 0, overworldPlacementId: "npc-placement" },
      "Objective 1 (move_to_location) uses sector 0",
    ],
    [
      "tile 0,0 in a random sector",
      {},
      { sectorType: "random", longitude: 0, latitude: 0 },
      "Objective 1 (move_to_location) uses tile 0,0 (the unset default) in a random sector",
    ],
    [
      "tile 0,0 in an existing sector 0",
      { sector: 0 },
      { sector: 0, longitude: 0, latitude: 0 },
      "Objective 1 (move_to_location) uses tile 0,0",
    ],
    [
      "sector 0 with an existing tile 0,0",
      { longitude: 0, latitude: 0 },
      { sector: 0, longitude: 0, latitude: 0 },
      "Objective 1 (move_to_location) uses sector 0",
    ],
  ])(
    "asks before saving a new %s and saves nothing when declined",
    async (_, savedPatch, patch, text) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const { result } = renderHook(() =>
        useQuestEditForm(located(edited(savedPatch)), async () => undefined),
      );
      await act(async () => {
        result.current.setObjectives([edited(patch)]);
      });
      await act(async () => {
        await result.current.handleQuestSubmit();
      });
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining(text));
      expect(save).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      await act(async () => {
        await result.current.handleQuestSubmit();
      });
      expect(save).toHaveBeenCalledTimes(1);
    },
  );

  it("does not ask again for a location that was already saved at the origin", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const origin = edited({ sector: 0, longitude: 0, latitude: 0 });
    const { result } = renderHook(() =>
      useQuestEditForm(located(origin), async () => undefined),
    );
    await act(async () => {
      result.current.form.setValue("name", "Renamed", { shouldDirty: true });
      await result.current.handleQuestSubmit();
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each(["defeat_opponents", "deliver_item"])(
    "uses the placement destination for a newly bound %s objective",
    async (task) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const objective = getObjectiveSchema(task).parse({
        id: "route",
        task,
        overworldPlacementId: "npc-placement",
        opponentAIs: [{ ids: ["foe"], number: 1 }],
      });
      const { result } = renderHook(() =>
        useQuestEditForm(located(edited({})), async () => undefined),
      );
      await act(async () => {
        result.current.setObjectives([objective]);
      });
      await act(async () => {
        await result.current.handleQuestSubmit();
      });
      expect(confirm).not.toHaveBeenCalled();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]?.[0]).toMatchObject({
        data: { content: { objectives: [{ overworldPlacementId: "npc-placement" }] } },
      });
    },
  );

  it("asks about default coordinates after removing a placement binding", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const objective = getObjectiveSchema("deliver_item").parse({
      id: "route",
      task: "deliver_item",
      overworldPlacementId: "npc-placement",
    });
    const { result } = renderHook(() =>
      useQuestEditForm(located(objective), async () => undefined),
    );
    await act(async () => {
      result.current.setObjectives([{ ...objective, overworldPlacementId: undefined }]);
    });
    await act(async () => {
      await result.current.handleQuestSubmit();
    });
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("uses sector 0"));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("uses tile 0,0"));
    expect(save).not.toHaveBeenCalled();
  });
});
