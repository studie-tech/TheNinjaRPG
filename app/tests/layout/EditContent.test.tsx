import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { zodResolver } from "@hookform/resolvers/zod";
import * as useSize from "@radix-ui/react-use-size";
import {
  InfiniteQueryObserver,
  QueryClient,
  QueryClientProvider,
  type UseQueryOptions,
  useQuery,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render as renderWithoutChangeNote,
  waitFor,
  within,
} from "@testing-library/react";
import * as navigation from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import type { Item, Quest } from "@/drizzle/schema";
import { useItemEditForm } from "@/hooks/item";
import { useQuestEditForm } from "@/hooks/quest";
import * as ContentImageSelector from "@/layout/ContentImageSelector";
import { EffectFormWrapper, FORM_LABEL_MAP } from "@/layout/EditContent";
import { FormErrorSummary } from "@/layout/FormErrorSummary";
import {
  draftFieldsOutside,
  EffectFieldInputGeneric,
  MassEffectEditor,
} from "@/layout/MassEffectEditor";
import { ObjectiveFormWrapper } from "@/layout/ObjectiveFormWrapper";
import { PublicChangeNote } from "@/layout/PublicChangeNote";
import { RewardEditor, RewardFormWrapper } from "@/layout/RewardEditor";
import { packCharacterDesigns } from "@/libs/characterSprites/transport";
import { JUTSU_EFFECT_COSMETICS } from "@/libs/jutsu/reskins";
import { KESSEN_PACK_IDS } from "@/libs/kessen/packs";
import * as toastHelpers from "@/libs/toast";
import * as errorUtils from "@/utils/error";
import {
  activityBonusTypes,
  DamageTag,
  getItemActivityBonusTypes,
  getTagSchema,
  HealTag,
  IncreaseJutsuSlots,
  IncreasePetSlots,
  ItemValidator,
  JutsuValidatorRawSchema,
  NonCombatConsumeRewardTag,
  NonCombatQuestTag,
  tagTypes,
  UnlockItemVariantTag,
  UnlockRecipeTag,
  type ZodAllTags,
} from "@/validators/combat";
import {
  type AllObjectivesType,
  getObjectiveSchema,
  QuestValidator,
} from "@/validators/objectives";
import {
  MAX_REWARD_PACKAGES,
  QuestReward,
  type QuestRewardType,
} from "@/validators/rewardPackages";
import { ObjectiveReward } from "@/validators/rewards";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { spyOnToasts } from "../setup/toastMock";
import { mockUserContextValue } from "../setup/userContext";

// Save scenarios supply a public explanation just as an editor must before committing.
const render = (...args: Parameters<typeof renderWithoutChangeNote>) => {
  const view = renderWithoutChangeNote(...args);
  const note = view.queryByLabelText("Public change note");
  if (note)
    fireEvent.change(note, {
      target: { value: "Tune effect power so the affected builds retain counterplay." },
    });
  return view;
};

const packedAssetPage = <T extends { data: { id: string }[] }>(page: T) => ({
  ...page,
  data: packCharacterDesigns(
    page.data.map((asset) => ({ ...asset, characterConfig: null })),
  ),
});

const save = vi.fn(async (_input: { id: string; data: { effects: ZodAllTags[] } }) => ({
  success: true,
  message: "Saved",
}));
const pending = vi.fn();
const toast = vi.fn();
const saveQuest = vi.fn(async (_input: unknown) => ({ success: true }));
const names = { useQuery: () => ({ data: [] }) };
let rewardCatalog:
  | { packages: []; nodes: { id: string; name: string; fields: string[] }[] }
  | undefined;
const rewardCatalogQuery = {
  useQuery: (
    _input?: unknown,
    _options?: { enabled: boolean; retryOnMount?: boolean },
  ) => ({
    data: rewardCatalog,
    isFetched: !!rewardCatalog,
    isError: false,
    refetch: vi.fn(),
  }),
};
const update: {
  useMutation: (options?: { meta?: Record<string, unknown> }) => {
    mutateAsync: (...args: Parameters<typeof save>) => ReturnType<typeof save>;
    isPending?: boolean;
  };
} = { useMutation: () => ({ mutateAsync: save }) };

const api = {
  useUtils: () => ({
    item: {
      getAllNames: { invalidate: async () => undefined },
      getVariantNames: { invalidate: async () => undefined },
    },
  }),
  profile: {
    getAllAiNames: { ...names },
    getUser: { useQuery: () => ({ data: undefined }) },
  },
  occupation: {
    getCraftableItems: {
      useQuery: () => ({
        data: [
          {
            id: "scroll",
            name: "Scroll",
            craftingRequirements: [{}],
            requiresRecipe: true,
          },
          {
            id: "sword",
            name: "Sword",
            craftingRequirements: [{}],
            requiresRecipe: true,
          },
          { id: "fan", name: "Fan", craftingRequirements: [{}], requiresRecipe: false },
        ],
      }),
    },
  },
  item: { getVariantNames: names, getAllNames: names, update },
  jutsu: { getAllNames: names, update },
  bloodline: { getAllNames: names, update },
  sageMode: { getAllNames: names },
  petSpecies: { getAll: names },
  skillTree: { getAllNames: names },
  badge: { getAll: names },
  mapAsset: { getAll: names },
  title: { getAllNames: names },
  misc: { getAllGameAssetNames: names },
  village: { getAllNames: names },
  quests: {
    getAllNames: names,
    getPublicLocations: names,
    update: { useMutation: () => ({ mutateAsync: saveQuest }) },
  },
  worldMap: { getPackedSectorWindow: { useQuery: () => ({ data: undefined }) } },
  mapTerrain: { getAll: names },
  overworldAi: { getAllPlacementNames: names },
  rewardPackages: {
    getCatalog: rewardCatalogQuery,
  },
  gameAsset: {
    getAllNames: names,
    getAllFolders: { useQuery: () => ({ data: [], isPending: false }) },
    getNameTags: { useQuery: () => ({ data: undefined }) },
    getSceneAssets: names,
    getAll: { useQuery: () => ({ data: { data: [] } }) },
  },
};
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(vi.spyOn(client, "api" as never), api);
  vi.spyOn(navigation, "useRouter").mockImplementation(
    () => ({ push: vi.fn() }) as never,
  );
  spyOnToasts();
  vi.spyOn(toastHelpers, "showMutationToast").mockImplementation(toast);
  vi.spyOn(ContentImageSelector, "default").mockImplementation(() => null);
  vi.spyOn(useSize, "useSize").mockReturnValue({ width: 0, height: 0 });
  rewardCatalog = { packages: [], nodes: [] };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Render real form controls to verify quest-specific and generic-package material visibility. */
const MaterialRewardForm = ({
  questType,
  allowPackages = true,
}: {
  questType: string;
  allowPackages?: boolean;
}) => {
  const form = useForm({
    defaultValues: {
      ...ObjectiveReward.parse({
        reward_hunter_items: true,
        reward_hunter_items_ids: ["hunter-material"],
        reward_gathering_items: true,
        reward_gathering_items_ids: ["gathering-material"],
      }),
      questType,
    },
  });
  return (
    <RewardEditor
      type="quest"
      form={form}
      allowPackages={allowPackages}
      formData={[
        { id: "reward_hunter_items", label: "Hunting material drops", type: "boolean" },
        {
          id: "reward_hunter_items_ids",
          label: "Hunting materials",
          type: "db_values",
          multiple: true,
          values: [{ id: "hunter-material", name: "Hunter Feather" }],
        },
        {
          id: "reward_gathering_items",
          label: "Gathering material drops",
          type: "boolean",
        },
        {
          id: "reward_gathering_items_ids",
          label: "Gathering materials",
          type: "db_values",
          multiple: true,
          values: [{ id: "gathering-material", name: "Gathered Herb" }],
        },
      ]}
    />
  );
};

describe("grouped material rewards", () => {
  it.each([
    [
      "hunting",
      "Hunting material drops",
      "Hunting materials",
      "Gathering material drops",
    ],
    [
      "gathering",
      "Gathering material drops",
      "Gathering materials",
      "Hunting material drops",
    ],
  ])(
    "preserves direct material controls for %s quests",
    (questType, label, materials, otherLabel) => {
      const view = render(<MaterialRewardForm questType={questType!} />);
      const toggle = view.getByRole("switch", { name: label! });
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(view.getByText(materials!)).toBeDefined();
      expect(view.queryByRole("switch", { name: otherLabel! })).toBeNull();
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-checked")).toBe("false");
    },
  );

  it("keeps quest material restrictions and the package editor's material allowance", () => {
    const view = render(<MaterialRewardForm questType="mission" />);
    expect(view.queryByRole("switch", { name: "Hunting material drops" })).toBeNull();
    expect(view.queryByRole("switch", { name: "Gathering material drops" })).toBeNull();
    view.rerender(<MaterialRewardForm questType="mission" allowPackages={false} />);
    expect(view.getByRole("switch", { name: "Hunting material drops" })).toBeDefined();
    expect(
      view.getByRole("switch", { name: "Gathering material drops" }),
    ).toBeDefined();
  });
});

/** Exercise saved groups through the shared editor used by quests and package payloads. */
const SavedRewardForm = ({
  allowPackages = true,
  optionalExperience,
  rewardPackages,
}: {
  allowPackages?: boolean;
  optionalExperience?: number;
  rewardPackages?: QuestRewardType["reward_packages"];
}) => {
  const form = useForm({
    defaultValues: QuestReward.parse({
      reward_money: 100,
      reward_tokens: 10,
      reward_prestige: 20,
      reward_ninjutsu_experience: optionalExperience,
      reward_packages: rewardPackages,
    }),
  });
  return (
    <RewardEditor
      form={form}
      allowPackages={allowPackages}
      formData={[
        { id: "reward_money", label: "Ryo", type: "number" },
        { id: "reward_tokens", label: "Tokens", type: "number" },
        { id: "reward_prestige", label: "Prestige", type: "number" },
        { id: "reward_exp", label: "Experience", type: "number" },
        {
          id: "reward_ninjutsu_experience",
          label: "Ninjutsu Experience",
          type: "number",
        },
      ]}
    />
  );
};

/** Keep nested snapshot edits in the same parent form and validation lifecycle as quests. */
const SnapshotRewardForm = ({
  packageId,
  onUpdate,
  onSave,
  onInvalid,
}: {
  packageId?: string;
  onUpdate: () => void;
  onSave: (data: QuestRewardType) => void;
  onInvalid: () => void;
}) => {
  const form = useForm<any>({
    defaultValues: QuestReward.parse({
      reward_packages: [
        {
          id: "snapshot",
          packageId,
          name: "Saved rewards",
          rewards: { reward_money: 100, reward_ninjutsu_experience: 100 },
        },
      ],
    }),
    resolver: zodResolver(QuestReward),
  });
  const values = useWatch({ control: form.control });
  return (
    <>
      <FormErrorSummary form={form} />
      <RewardEditor
        form={{
          ...form,
          setValue: (...args) => {
            onUpdate();
            form.setValue(...args);
          },
        }}
        formData={[]}
      />
      <output data-testid="snapshot-money">
        {String(values.reward_packages?.[0]?.rewards?.reward_money)}
      </output>
      <output data-testid="snapshot-experience">
        {String(values.reward_packages?.[0]?.rewards?.reward_ninjutsu_experience)}
      </output>
      <button type="button" onClick={() => void form.handleSubmit(onSave, onInvalid)()}>
        Save rewards
      </button>
    </>
  );
};

const savedObjectiveQuest = {
  ...QuestValidator.parse({
    name: "Objective rewards",
    description: "Complete the objective",
    successDescription: "Done",
    questType: "story",
    hidden: false,
    consecutiveObjectives: false,
    endsAt: null,
    startsAt: null,
    tierLevel: null,
    content: {
      objectives: [
        getObjectiveSchema("pvp_kills").parse({
          id: "objective",
          task: "pvp_kills",
          reward_money: 100,
          reward_ninjutsu_experience: 100,
        }),
      ],
      reward: {},
    },
  }),
  id: "quest",
  createdAt: new Date(),
  updatedAt: new Date(),
} as Quest;

/** Exercise direct objectives through the quest editor's real content setter and save validator. */
const ObjectiveRewardForm = ({ onUpdate }: { onUpdate: () => void }) => {
  const { form, objectives, setObjectives, handleQuestSubmit } = useQuestEditForm(
    savedObjectiveQuest,
    async () => undefined,
  );
  return (
    <>
      <FormErrorSummary form={form} />
      <ObjectiveFormWrapper
        idx={0}
        quest={savedObjectiveQuest}
        availableTags={["pvp_kills"]}
        hideTagType
        objective={objectives[0]!}
        objectives={objectives}
        setObjectives={(next) => {
          onUpdate();
          setObjectives(next);
        }}
      />
      <output data-testid="objective-money">
        {String(objectives[0]?.reward_money)}
      </output>
      <output data-testid="objective-experience">
        {String(objectives[0]?.reward_ninjutsu_experience)}
      </output>
      <button type="button" onClick={() => void handleQuestSubmit()}>
        Save objective
      </button>
    </>
  );
};

const savedStructureQuest = {
  ...savedObjectiveQuest,
  content: {
    ...savedObjectiveQuest.content,
    objectives: [
      getObjectiveSchema("move_to_location").parse({
        id: "structure",
        task: "move_to_location",
        structureAssetId: "tower",
        locationName: "Watchtower",
        locationDescription: "An old tower",
        structureScale: 1,
      }),
    ],
  },
} as Quest;

const StructureObjectiveForm = ({ quest = savedStructureQuest }: { quest?: Quest }) => {
  const { form, objectives, setObjectives, handleQuestSubmit } = useQuestEditForm(
    quest,
    async () => undefined,
  );
  return (
    <>
      <FormErrorSummary form={form} />
      <ObjectiveFormWrapper
        idx={0}
        quest={quest}
        availableTags={[quest.content.objectives[0]!.task]}
        hideTagType
        objective={objectives[0]!}
        objectives={objectives}
        setObjectives={setObjectives}
      />
      <button type="button" onClick={() => void handleQuestSubmit()}>
        Save objective
      </button>
    </>
  );
};

describe("objective walking routes", () => {
  withRadixBrowserGlobals();
  const toggle = "Guide the player on foot in World Centric";

  it.each(["dialog", "minutes_passed"])(
    "adds a local destination to an unbound %s walk",
    async (task) => {
      const quest = {
        ...savedObjectiveQuest,
        content: {
          ...savedObjectiveQuest.content,
          objectives: [getObjectiveSchema(task).parse({ id: "walk", task })],
        },
      };
      const view = render(<StructureObjectiveForm quest={quest} />);
      fireEvent.click(view.getByLabelText(toggle));
      fireEvent.input(view.getByLabelText("Walking directions"), {
        target: { value: "Pass through the gate." },
      });
      const stop = within(view.getByRole("group", { name: "Destination" }));
      fireEvent.input(stop.getByLabelText("latitude"), { target: { value: "5" } });
      fireEvent.click(view.getByRole("button", { name: "Save objective" }));
      await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
      const saved = saveQuest.mock.lastCall?.[0] as { data: Quest };
      expect(saved.data.content.objectives[0]?.journey?.destination).toEqual({
        longitude: 0,
        latitude: 5,
      });
    },
  );

  it("links invalid walking coordinates to their own ranges and clears them on correction", async () => {
    const task = "minutes_passed";
    const objective = getObjectiveSchema(task).parse({
      id: "walk",
      task,
      journey: {
        label: "Walk home.",
        via: { label: "Meet the convoy.", longitude: 1, latitude: 2 },
        destination: { longitude: 3, latitude: 4 },
      },
    });
    const quest = {
      ...savedObjectiveQuest,
      content: { ...savedObjectiveQuest.content, objectives: [objective] },
    };
    const view = render(<StructureObjectiveForm quest={quest} />);
    const via = within(view.getByRole("group", { name: "Meeting point" }));
    const destination = within(view.getByRole("group", { name: "Destination" }));
    const latitude = destination.getByLabelText("latitude");
    fireEvent.input(latitude, { target: { value: "-1" } });
    expect(via.queryByRole("alert")).toBeNull();
    const longitude = via.getByLabelText("longitude");
    const sector = via.getByLabelText("Sector");
    fireEvent.input(longitude, { target: { value: "" } });
    fireEvent.input(sector, { target: { value: "-1" } });
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() =>
      expect(view.getByText("Please check these fields:")).toBeDefined(),
    );
    expect(view.container.textContent).not.toContain("NaN");
    for (const input of [longitude, sector, latitude]) {
      expect(input.getAttribute("aria-invalid")).toBe("true");
      const message = document.getElementById(input.getAttribute("aria-describedby")!);
      expect(message?.textContent).toContain(
        `from ${input.getAttribute("min")} to ${input.getAttribute("max")}`,
      );
    }
    fireEvent.input(longitude, { target: { value: "5" } });
    fireEvent.input(sector, { target: { value: "" } });
    fireEvent.input(latitude, { target: { value: "0" } });
    expect(via.queryByRole("alert")).toBeNull();
    expect(destination.queryByRole("alert")).toBeNull();
  });

  it("removes a conflicting destination without losing directions", async () => {
    const quest = {
      ...savedStructureQuest,
      content: {
        ...savedStructureQuest.content,
        objectives: [
          {
            ...savedStructureQuest.content.objectives[0]!,
            journey: {
              label: "Visit the watchtower.",
              destination: { longitude: 1, latitude: 2 },
            },
          },
        ],
      },
    };
    const view = render(<StructureObjectiveForm quest={quest} />);
    fireEvent.click(view.getByRole("button", { name: "Remove separate destination" }));
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    const saved = saveQuest.mock.lastCall?.[0] as { data: Quest };
    expect(saved.data.content.objectives[0]?.journey).toEqual({
      label: "Visit the watchtower.",
    });
  });

  it("restores automatic pickup when an action is cleared", async () => {
    const via = { longitude: 3, latitude: 0, label: "Meet the guide." };
    const quest = {
      ...savedStructureQuest,
      content: {
        ...savedStructureQuest.content,
        objectives: [
          {
            ...savedStructureQuest.content.objectives[0]!,
            journey: {
              label: "Visit the watchtower.",
              via: { ...via, action: "Greet the guide" },
            },
          },
        ],
      },
    };
    const view = render(<StructureObjectiveForm quest={quest} />);
    const action = view.getByLabelText("Meeting point action (optional)");
    expect(action.getAttribute("maxlength")).toBe("40");
    fireEvent.input(action, { target: { value: "" } });
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    const saved = saveQuest.mock.lastCall?.[0] as { data: Quest };
    expect(saved.data.content.objectives[0]?.journey?.via).toEqual(via);
  });

  it("saves the meeting point and transfers the lead without duplicating a cart", async () => {
    const view = render(<StructureObjectiveForm />);
    expect(view.container.querySelector('[name="journey"]')).toBeNull();
    fireEvent.click(view.getByLabelText(toggle));
    const directions = view.getByLabelText("Walking directions");
    expect(directions.getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(directions.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("Enter walking directions.");
    fireEvent.input(directions, { target: { value: "Walk home." } });
    expect(view.queryByLabelText("Meeting point action (optional)")).toBeNull();
    fireEvent.click(view.getByLabelText("Start at a meeting point"));
    expect(view.getByText("Enter directions to the meeting point.")).toBeDefined();
    expect(
      view.getByText(
        "Choose a meeting point on a different tile from the destination.",
      ),
    ).toBeDefined();
    fireEvent.input(view.getByLabelText("Meeting point action (optional)"), {
      target: { value: "Join the convoy" },
    });
    fireEvent.input(view.getByLabelText("Directions to the meeting point"), {
      target: { value: "Meet the convoy." },
    });
    const via = within(view.getByRole("group", { name: "Meeting point" }));
    fireEvent.input(via.getByLabelText("longitude"), { target: { value: "5" } });
    for (const [index, name] of ["Mira", "Ren"].entries()) {
      fireEvent.click(view.getByRole("button", { name: "Add companion" }));
      const actor = within(view.getByRole("group", { name: `Companion ${index + 1}` }));
      expect(actor.getByRole("alert").textContent).toBe(`Name companion ${index + 1}.`);
      fireEvent.input(actor.getByLabelText("Character name"), {
        target: { value: name },
      });
      fireEvent.click(actor.getByLabelText("Lead the walk"));
      if (!index) fireEvent.click(actor.getByLabelText("Pull a cart"));
    }
    expect(view.getAllByLabelText("Pull a cart")).toHaveLength(1);
    expect(view.container.querySelector('[aria-invalid="true"]')).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    const saved = saveQuest.mock.lastCall?.[0] as { data: Quest };
    const objective = saved.data.content.objectives[0]!;
    expect(objective).toMatchObject({
      id: "structure",
      structureAssetId: "tower",
      journey: {
        label: "Walk home.",
        via: {
          label: "Meet the convoy.",
          longitude: 5,
          latitude: 0,
          action: "Join the convoy",
        },
        companions: [{ name: "Mira" }, { name: "Ren", lead: true }],
      },
    });
    expect(objective.journey?.companions?.[0]?.cart).toBeUndefined();
    expect(objective.journey?.companions?.[0]?.lead).toBeUndefined();
  });

  it("keeps an invalid draft visible until the route is removed", async () => {
    const quest = {
      ...savedStructureQuest,
      content: {
        ...savedStructureQuest.content,
        objectives: [
          {
            ...savedStructureQuest.content.objectives[0]!,
            journey: { label: "Visit the watchtower." },
          },
        ],
      },
    };
    const view = render(<StructureObjectiveForm quest={quest} />);
    fireEvent.input(view.getByLabelText("Walking directions"), {
      target: { value: "" },
    });
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain("Please check these fields:"),
    );
    expect(saveQuest).not.toHaveBeenCalled();
    fireEvent.click(view.getByLabelText(toggle));
    expect(view.queryByLabelText("Walking directions")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    const saved = saveQuest.mock.lastCall?.[0] as { data: Quest };
    expect(saved.data.content.objectives[0]?.journey).toBeUndefined();
  });
});

describe("quest structure drafts", () => {
  withRadixBrowserGlobals();
  it("sets and clears a prop without replacing a story item's name or marker", async () => {
    const objective = getObjectiveSchema("collect_item").parse({
      id: "find",
      task: "collect_item",
      sector: 5,
      longitude: 3,
      latitude: 4,
      item_name: "Metal shard",
      image: "https://uploadthing.b-cdn.net/f/shard.webp",
    });
    const quest = {
      ...savedObjectiveQuest,
      content: { ...savedObjectiveQuest.content, objectives: [objective] },
    };
    const view = render(<StructureObjectiveForm quest={quest} />);
    fireEvent.click(view.getByRole("combobox", { name: "Collection prop (optional)" }));
    fireEvent.click(
      await view.findByRole("option", { name: "Blacksteel shard in split stone" }),
    );
    expect(await view.findByDisplayValue("Metal shard")).toBeTruthy();
    for (const collectProp of ["blacksteelShard", ""]) {
      if (!collectProp) {
        await setField(view, "item_name", "M");
        fireEvent.click(
          view.getByRole("button", { name: "Clear Collection prop (optional)" }),
        );
        const input = view.getByLabelText("Collection item name");
        await act(async () => {
          input.focus();
        });
        for (const value of ["Me", "Met", "Meta", "Metal shard"]) {
          await act(async () => {
            fireEvent.input(input, { target: { value } });
          });
          expect(view.queryByLabelText("Collection item name") === input).toBe(true);
          expect(document.activeElement === input).toBe(true);
        }
        fireEvent.blur(input);
      }
      fireEvent.click(view.getByRole("button", { name: "Save objective" }));
      await waitFor(() =>
        expect(saveQuest.mock.lastCall?.[0]).toMatchObject({
          data: { content: { objectives: [{ ...objective, collectProp }] } },
        }),
      );
    }
  });
  it.each([
    ["structureScale", "6", "2"],
    ["locationName", "N".repeat(101), "Repaired tower"],
    ["locationDescription", "D".repeat(2001), "Repaired description"],
  ])(
    "keeps an invalid %s draft repairable after clearing artwork",
    async (field, invalid, repaired) => {
      const view = render(<StructureObjectiveForm />);
      const input = view.container.querySelector<
        HTMLInputElement | HTMLTextAreaElement
      >(`[name="${field}"]`)!;
      await act(async () => {
        fireEvent.input(input, { target: { value: invalid } });
      });
      fireEvent.click(
        view.getByRole("button", { name: "Clear Map structure (optional)" }),
      );
      await waitFor(() =>
        expect(view.container.querySelector(`[name="${field}"]`)).toBe(input),
      );
      fireEvent.click(view.getByRole("button", { name: "Save objective" }));
      await waitFor(() =>
        expect(document.body.textContent).toContain("Please check these fields:"),
      );
      expect(saveQuest).not.toHaveBeenCalled();
      await act(async () => {
        input.focus();
        fireEvent.input(input, { target: { value: repaired } });
      });
      expect(view.container.querySelector(`[name="${field}"]`)).toBe(input);
      expect(document.activeElement).toBe(input);
      fireEvent.blur(input);
      fireEvent.click(view.getByRole("button", { name: "Save objective" }));
      await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
      expect(saveQuest.mock.calls[0]?.[0]).toMatchObject({
        data: {
          content: {
            objectives: [
              {
                structureAssetId: "",
                [field!]: field === "structureScale" ? Number(repaired) : repaired,
              },
            ],
          },
        },
      });
    },
  );

  it("keeps valid cleared artwork drafts compact and preserves their values on save", async () => {
    const view = render(<StructureObjectiveForm />);
    fireEvent.click(
      view.getByRole("button", { name: "Clear Map structure (optional)" }),
    );
    await waitFor(() =>
      expect(view.queryByLabelText("Structure size multiplier")).toBeNull(),
    );
    expect(view.queryByLabelText("Location name")).toBeNull();
    expect(view.queryByLabelText("Location description (Inspect)")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    expect(saveQuest.mock.calls[0]?.[0]).toMatchObject({
      data: {
        content: {
          objectives: [
            {
              structureAssetId: "",
              locationName: "Watchtower",
              locationDescription: "An old tower",
              structureScale: 1,
            },
          ],
        },
      },
    });
  });
});

/** A saved quest holding one minigame challenge objective at sector 5, position [3, 4]. */
const savedChallengeQuest = (
  task: "win_tower_defense" | "win_chakra_storm" | "win_silent_blade",
) =>
  ({
    ...savedObjectiveQuest,
    content: {
      ...savedObjectiveQuest.content,
      objectives: [
        getObjectiveSchema(task).parse({
          id: "challenge",
          task,
          sector: 5,
          longitude: 3,
          latitude: 4,
        }),
      ],
    },
  }) as Quest;

const ChallengeObjectiveForm = (props: {
  task: "win_tower_defense" | "win_chakra_storm" | "win_silent_blade";
}) => {
  const quest = savedChallengeQuest(props.task);
  const { form, objectives, setObjectives, handleQuestSubmit } = useQuestEditForm(
    quest,
    async () => undefined,
  );
  return (
    <>
      <FormErrorSummary form={form} />
      <ObjectiveFormWrapper
        idx={0}
        quest={quest}
        availableTags={[props.task]}
        hideTagType
        objective={objectives[0]!}
        objectives={objectives}
        setObjectives={setObjectives}
      />
      <button type="button" onClick={() => void handleQuestSubmit()}>
        Save objective
      </button>
    </>
  );
};

/** Type into a numeric objective field and leave it, as an editor would. */
const setField = async (
  view: ReturnType<typeof render>,
  field: string,
  value: string,
) => {
  const input = view.container.querySelector<HTMLInputElement>(`[name="${field}"]`)!;
  await act(async () => {
    fireEvent.input(input, { target: { value } });
  });
  fireEvent.blur(input);
};

describe("tower defense challenge objectives", () => {
  it("lets content staff set the challenge's waves and enemy strength", async () => {
    const view = render(<ChallengeObjectiveForm task="win_tower_defense" />);
    for (const label of [
      "Tower defense start wave",
      "Waves to clear (counting the start wave)",
      "Enemy health (% of a normal run)",
      "Enemy damage (% of a normal run)",
    ])
      expect(view.getByText(label)).toBeTruthy();
    await setField(view, "startWave", "40");
    await setField(view, "waves", "5");
    await setField(view, "enemyHealth", "250");
    await setField(view, "enemyDamage", "75");
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    expect(saveQuest.mock.calls[0]?.[0]).toMatchObject({
      data: {
        content: {
          objectives: [
            {
              task: "win_tower_defense",
              startWave: 40,
              waves: 5,
              enemyHealth: 250,
              enemyDamage: 75,
              sector: 5,
            },
          ],
        },
      },
    });
  });
});

describe("chakra storm challenge objectives", () => {
  it("lets content staff set the region and survival time", async () => {
    const view = render(<ChallengeObjectiveForm task="win_chakra_storm" />);
    for (const label of [
      "Chakra Storm region (sets the difficulty)",
      "Minutes to survive",
    ])
      expect(view.getByText(label)).toBeTruthy();
    await setField(view, "surviveMinutes", "7");
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    expect(saveQuest.mock.calls[0]?.[0]).toMatchObject({
      data: {
        content: {
          objectives: [
            {
              task: "win_chakra_storm",
              stage: "horizon",
              surviveMinutes: 7,
              sector: 5,
            },
          ],
        },
      },
    });
  });
});

describe("silent blade challenge objectives", () => {
  it("lets content staff set the region, contract and whether it must stay unseen", async () => {
    const view = render(<ChallengeObjectiveForm task="win_silent_blade" />);
    for (const label of [
      "Silent Blade region",
      "Silent Blade contract (1 to 8; 8 is the captain's)",
      "Must stay unseen (no alarm raised)",
    ])
      expect(view.getByText(label)).toBeTruthy();
    await setField(view, "contract", "8");
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    expect(saveQuest.mock.calls[0]?.[0]).toMatchObject({
      data: {
        content: {
          objectives: [
            {
              task: "win_silent_blade",
              region: "horizon",
              contract: 8,
              ghost: false,
              sector: 5,
            },
          ],
        },
      },
    });
  });
});

describe("reward node editing", () => {
  withRadixBrowserGlobals();

  it.each(["button", "selector"])(
    "validates drafts before copying a reward group via the %s",
    async (control) => {
      const view = render(<SavedRewardForm />);
      const ryo = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_money"]',
      )!;
      const currency = ryo.closest("details")!;
      const initialOrder = [...view.container.querySelectorAll("summary")].map(
        (node) => node.textContent,
      );
      const copy = async () =>
        control === "button"
          ? fireEvent.click(
              within(currency).getByRole("button", { name: "Add Another Node" }),
            )
          : await pickRewardNode(view, /^Currency/);
      await act(async () => {
        ryo.focus();
        fireEvent.input(ryo, { target: { value: "" } });
      });
      await copy();
      await waitFor(() => expect(document.body.textContent).toContain("reward_money"));
      expect(document.body.textContent).toContain("reward_money");
      expect(document.body.textContent).toContain("number");
      expect(view.queryByRole("button", { name: "Remove Node" })).toBeNull();
      expect(view.container.querySelector('input[name="reward_money"]')).toBe(ryo);
      expect(ryo.value).toBe("");
      expect(
        [...view.container.querySelectorAll("summary")].map((node) => node.textContent),
      ).toEqual(initialOrder);
      await act(async () => {
        fireEvent.input(ryo, { target: { value: "350" } });
      });
      await copy();
      await waitFor(() =>
        expect(view.getAllByRole("button", { name: "Remove Node" })).toHaveLength(1),
      );
      const snapshot = view
        .getByRole("button", { name: "Remove Node" })
        .closest("details")!;
      const copiedRyo = snapshot.querySelector<HTMLInputElement>(
        'input[name="reward_money"]',
      )!;
      expect(copiedRyo.value).toBe("350");
      expect(copiedRyo).not.toBe(ryo);
      fireEvent.input(ryo, { target: { value: "400" } });
      expect(copiedRyo.value).toBe("350");
      expect(view.queryByRole("alert")).toBeNull();
    },
  );
  it("keeps direct objective drafts editable and validates the current values on save", async () => {
    const onUpdate = vi.fn(() => {
      // Bound a reset/update regression before it can hang the test process.
      if (onUpdate.mock.calls.length > 20)
        throw new Error("Repeated objective updates");
    });
    const view = render(<ObjectiveRewardForm onUpdate={onUpdate} />);
    const initialOrder = [...view.container.querySelectorAll("summary")].map(
      (node) => node.textContent,
    );
    const ryo = view.container.querySelector<HTMLInputElement>(
      'input[name="reward_money"]',
    )!;
    await act(async () => {
      ryo.focus();
      fireEvent.input(ryo, { target: { value: "" } });
    });
    await waitFor(() =>
      expect(view.getByTestId("objective-money").textContent).toBe("NaN"),
    );
    expect(ryo.value).toBe("");
    expect(document.activeElement).toBe(ryo);
    expect(view.container.querySelector('input[name="reward_money"]')).toBe(ryo);
    expect(onUpdate.mock.calls.length).toBeLessThan(10);
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain("Please check these fields:"),
    );
    expect(saveQuest).not.toHaveBeenCalled();
    const experience = view.container.querySelector<HTMLInputElement>(
      'input[name="reward_ninjutsu_experience"]',
    )!;
    await act(async () => {
      experience.focus();
      fireEvent.input(experience, { target: { value: "" } });
    });
    await waitFor(() =>
      expect(view.getByTestId("objective-experience").textContent).toBe("undefined"),
    );
    expect(experience.value).toBe("");
    expect(document.activeElement).toBe(experience);
    expect(
      view.container.querySelector('input[name="reward_ninjutsu_experience"]'),
    ).toBe(experience);
    await act(async () => {
      ryo.focus();
      fireEvent.input(ryo, { target: { value: "300" } });
    });
    await waitFor(() =>
      expect(view.getByTestId("objective-money").textContent).toBe("300"),
    );
    expect(document.activeElement).toBe(ryo);
    expect(view.container.querySelector('input[name="reward_money"]')).toBe(ryo);
    expect(
      [...view.container.querySelectorAll("summary")].map((node) => node.textContent),
    ).toEqual(initialOrder);
    expect(onUpdate.mock.calls.length).toBeLessThan(10);
    fireEvent.click(view.getByRole("button", { name: "Save objective" }));
    await waitFor(() => expect(saveQuest).toHaveBeenCalledTimes(1));
    expect(saveQuest.mock.calls[0]?.[0]).toMatchObject({
      data: {
        content: {
          objectives: [
            {
              id: "objective",
              task: "pvp_kills",
              reward_money: 300,
              reward_ninjutsu_experience: undefined,
            },
          ],
        },
      },
    });
  });
  it.each([undefined, "catalog-package"])(
    "retains invalid and optional drafts in a nested snapshot (package: %s)",
    async (packageId) => {
      const onSave = vi.fn();
      const onInvalid = vi.fn();
      const onUpdate = vi.fn(() => {
        // Bound a regression before React's repeated reset/update cycle can hang the suite.
        if (onUpdate.mock.calls.length > 20)
          throw new Error("Repeated snapshot updates");
      });
      const view = render(
        <SnapshotRewardForm
          packageId={packageId}
          onUpdate={onUpdate}
          onSave={onSave}
          onInvalid={onInvalid}
        />,
      );
      const input = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_money"]',
      )!;
      input.focus();
      fireEvent.input(input, { target: { value: "" } });
      await waitFor(() =>
        expect(view.getByTestId("snapshot-money").textContent).toBe("NaN"),
      );
      expect(input.value).toBe("");
      expect(document.activeElement).toBe(input);
      expect(view.container.querySelector('input[name="reward_money"]')).toBe(input);
      expect(onUpdate.mock.calls.length).toBeLessThan(10);
      fireEvent.click(view.getByRole("button", { name: "Save rewards" }));
      await waitFor(() => expect(onInvalid).toHaveBeenCalledTimes(1));
      expect(onSave).not.toHaveBeenCalled();
      const experience = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_ninjutsu_experience"]',
      )!;
      fireEvent.input(experience, { target: { value: "" } });
      await waitFor(() =>
        expect(view.getByTestId("snapshot-experience").textContent).toBe("undefined"),
      );
      expect(experience.value).toBe("");
      fireEvent.input(input, { target: { value: "300" } });
      await waitFor(() =>
        expect(view.getByTestId("snapshot-money").textContent).toBe("300"),
      );
      fireEvent.click(view.getByRole("button", { name: "Save rewards" }));
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
      expect(onSave.mock.calls[0]?.[0].reward_packages[0].rewards).toMatchObject({
        reward_money: 300,
        reward_ninjutsu_experience: undefined,
      });
    },
  );
  it("preserves an optional saved number when cleared and replaced", () => {
    const view = render(<SavedRewardForm optionalExperience={100} />);
    const input = view.container.querySelector<HTMLInputElement>(
      'input[name="reward_ninjutsu_experience"]',
    )!;
    fireEvent.input(input, { target: { value: "" } });
    expect(input.value).toBe("");
    expect(
      view.container.querySelector('input[name="reward_ninjutsu_experience"]'),
    ).toBe(input);
    fireEvent.input(input, { target: { value: "250" } });
    expect(input.value).toBe("250");
  });
  it.each([undefined, "CONTENT-ADMIN"])(
    "waits for custom catalog groups before exposing saved controls (role: %s)",
    async (role) => {
      let profile: unknown = { data: role ? { role } : undefined };
      mockUserContextValue(() => profile);
      try {
        rewardCatalog = undefined;
        const view = render(<SavedRewardForm optionalExperience={100} />);
        expect(view.getByText("Loading rewards")).toBeDefined();
        expect(view.queryByRole("spinbutton")).toBeNull();
        expect(view.queryByRole("combobox", { name: "Add reward node" })).toBeNull();
        profile = { data: { role: "CONTENT-ADMIN" } };
        rewardCatalog = {
          packages: [],
          nodes: [
            { id: "custom-money", name: "Custom Money", fields: ["reward_money"] },
          ],
        };
        view.rerender(<SavedRewardForm optionalExperience={100} />);
        expect(view.queryByText("Loading rewards")).toBeNull();
        expect(
          [...view.container.querySelectorAll("summary")].map(
            (node) => node.textContent,
          ),
        ).toEqual(["Organization", "Custom Money", "Progression"]);
        const ryo = view.container.querySelector<HTMLInputElement>(
          'input[name="reward_money"]',
        )!;
        await act(async () => {
          ryo.focus();
          fireEvent.input(ryo, { target: { value: "0" } });
        });
        expect(view.container.querySelector('input[name="reward_money"]')).toBe(ryo);
        expect(document.activeElement).toBe(ryo);
        const experience = view.container.querySelector<HTMLInputElement>(
          'input[name="reward_ninjutsu_experience"]',
        )!;
        await act(async () => {
          experience.focus();
          fireEvent.input(experience, { target: { value: "" } });
        });
        expect(
          view.container.querySelector('input[name="reward_ninjutsu_experience"]'),
        ).toBe(experience);
        expect(document.activeElement).toBe(experience);
      } finally {
        vi.restoreAllMocks();
      }
    },
  );
  it("keeps a failed catalog stable with nested snapshots and recovers on explicit retry", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const read = vi.fn(async (): Promise<NonNullable<typeof rewardCatalog>> => {
      // Bound a mount/refetch regression before repeated nested mounts can hang the suite.
      if (read.mock.calls.length > 3) return new Promise(() => {});
      throw new Error("Catalog unavailable");
    });
    const query = vi.spyOn(rewardCatalogQuery, "useQuery").mockImplementation(
      (_input, options) =>
        useQuery({
          queryKey: ["reward-catalog"],
          queryFn: read,
          ...options,
        }) as never,
    );
    mockUserContextValue({ data: { role: "CONTENT-ADMIN" } });
    try {
      const view = render(
        <QueryClientProvider client={client}>
          <SnapshotRewardForm onUpdate={vi.fn()} onSave={vi.fn()} onInvalid={vi.fn()} />
        </QueryClientProvider>,
      );
      await waitFor(() => expect(view.getAllByRole("alert")).toHaveLength(2));
      expect(read).toHaveBeenCalledTimes(1);
      expect(view.getAllByRole("alert")[0]!.textContent).toContain(
        "Could not load reward packages and nodes.",
      );
      const ryo = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_money"]',
      )!;
      await act(async () => {
        ryo.focus();
        fireEvent.input(ryo, { target: { value: "0" } });
      });
      expect(view.container.querySelector('input[name="reward_money"]')).toBe(ryo);
      expect(document.activeElement).toBe(ryo);
      const experience = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_ninjutsu_experience"]',
      )!;
      await act(async () => {
        experience.focus();
        fireEvent.input(experience, { target: { value: "" } });
      });
      expect(
        view.container.querySelector('input[name="reward_ninjutsu_experience"]'),
      ).toBe(experience);
      expect(document.activeElement).toBe(experience);
      expect(read).toHaveBeenCalledTimes(1);
      let resolveCatalog: (catalog: NonNullable<typeof rewardCatalog>) => void =
        () => {};
      read.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveCatalog = resolve;
          }),
      );
      await act(async () => {
        fireEvent.click(view.getAllByRole("button", { name: "Retry" })[0]!);
      });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      expect(view.queryByText("Loading rewards")).toBeNull();
      expect(
        view.container.querySelector('input[name="reward_ninjutsu_experience"]'),
      ).toBe(experience);
      await act(async () => {
        resolveCatalog({ packages: [], nodes: [] });
      });
      await waitFor(() =>
        expect(client.getQueryState(["reward-catalog"])?.status).toBe("success"),
      );
      expect(view.queryByRole("alert")).toBeNull();
      expect(read).toHaveBeenCalledTimes(2);
      expect(
        view.container.querySelector('input[name="reward_ninjutsu_experience"]'),
      ).toBe(experience);
      expect(experience.value).toBe("");
      expect(view.container.querySelector('input[name="reward_money"]')).toBe(ryo);
      expect(ryo.value).toBe("0");
    } finally {
      cleanup();
      query.mockRestore();
      vi.restoreAllMocks();
      client.clear();
    }
  });
  it.each([true, false])(
    "keeps saved nodes mounted and ordered while editing (packages: %s)",
    (allowPackages) => {
      const view = render(<SavedRewardForm allowPackages={allowPackages} />);
      const ryo = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_money"]',
      )!;
      const tokens = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_tokens"]',
      )!;
      const prestige = view.container.querySelector<HTMLInputElement>(
        'input[name="reward_prestige"]',
      )!;
      const summaries = () =>
        [...view.container.querySelectorAll("summary")].map((node) => node.textContent);
      const initialOrder = summaries();
      ryo.focus();
      fireEvent.input(ryo, { target: { value: "0" } });
      expect(
        view.container.querySelector<HTMLInputElement>('input[name="reward_money"]')!,
      ).toBe(ryo);
      expect(document.activeElement).toBe(ryo);
      expect(summaries()).toEqual(initialOrder);
      fireEvent.input(ryo, { target: { value: "250" } });
      fireEvent.input(tokens, { target: { value: "0" } });
      fireEvent.input(prestige, { target: { value: "0" } });
      expect(summaries()).toEqual(initialOrder);
      expect(
        view.container.querySelector<HTMLInputElement>('input[name="reward_tokens"]')!,
      ).toBe(tokens);
      fireEvent.input(ryo, { target: { value: "" } });
      expect(ryo.value).toBe("");
      expect(
        view.container.querySelector<HTMLInputElement>('input[name="reward_money"]')!,
      ).toBe(ryo);
      fireEvent.input(ryo, { target: { value: "350" } });
      expect(ryo.value).toBe("350");
    },
  );

  it("appends newly opened nodes and removes a saved node only on Clear Node", async () => {
    const view = render(<SavedRewardForm />);
    const initialOrder = [...view.container.querySelectorAll("summary")].map(
      (node) => node.textContent,
    );
    await pickRewardNode(view, /^Progression/);
    expect(
      [...view.container.querySelectorAll("summary")].map((node) => node.textContent),
    ).toEqual([...initialOrder, "Progression"]);
    const ryo = view.container.querySelector<HTMLInputElement>(
      'input[name="reward_money"]',
    )!;
    const currency = ryo.closest("details")!;
    fireEvent.click(within(currency).getByRole("button", { name: "Clear Node" }));
    await waitFor(() =>
      expect(view.container.querySelector('input[name="reward_money"]')).toBeNull(),
    );
    await pickRewardNode(view, /^Currency/);
    expect(
      view.container.querySelector<HTMLInputElement>('input[name="reward_money"]')!
        .value,
    ).toBe("0");
    expect([...view.container.querySelectorAll("summary")].at(-1)?.textContent).toBe(
      "Currency",
    );
  });
  it("explains the package limit and restores adding after a package is removed", async () => {
    const source = {
      id: "catalog-package",
      name: "Catalog Package",
      description: "",
      rewards: ObjectiveReward.parse({ reward_money: 100 }),
    };
    rewardCatalog = { packages: [source] as never, nodes: [] };
    const rewardPackages = Array.from({ length: MAX_REWARD_PACKAGES }, (_, index) => ({
      ...source,
      id: `snapshot-${index}`,
      packageId: source.id,
    }));
    const view = render(<SavedRewardForm rewardPackages={rewardPackages} />);
    fireEvent.keyDown(view.getByRole("combobox", { name: "Reward package" }), {
      key: "Enter",
    });
    fireEvent.click(await view.findByRole("option", { name: source.name }));
    const addPackage = view.getByRole("button", { name: "Add Package" });
    expect(addPackage.hasAttribute("disabled")).toBe(true);
    expect(view.getByRole("status").textContent).toContain(
      `Limit of ${MAX_REWARD_PACKAGES} packages reached. Remove a package before adding another.`,
    );
    expect(view.getByRole("status").textContent).not.toContain("Click Add Package");
    fireEvent.click(view.getAllByRole("button", { name: "Remove Package" })[0]!);
    await waitFor(() => expect(addPackage.hasAttribute("disabled")).toBe(false));
    expect(view.getByRole("status").textContent).toContain(
      "Click Add Package to attach",
    );
    fireEvent.click(addPackage);
    await waitFor(() =>
      expect(view.getAllByRole("button", { name: "Remove Package" })).toHaveLength(
        MAX_REWARD_PACKAGES,
      ),
    );
    expect(view.queryByText(/Not added yet/)).toBeNull();
  });
  it("marks a chosen catalog package as not added until Add Package is clicked", async () => {
    rewardCatalog = {
      packages: [
        {
          id: "single-major-event",
          name: "Single Major Event",
          description: "",
          rewards: ObjectiveReward.parse({ reward_money: 70000 }),
        },
      ] as never,
      nodes: [],
    };
    const view = render(<SavedRewardForm />);
    fireEvent.keyDown(view.getByRole("combobox", { name: "Reward package" }), {
      key: "Enter",
    });
    fireEvent.click(await view.findByRole("option", { name: "Single Major Event" }));
    expect(view.getByRole("status").textContent).toContain("Not added yet");
    expect(view.queryByRole("button", { name: "Remove Package" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Add Package" }));
    await waitFor(() =>
      expect(view.getAllByRole("button", { name: "Remove Package" })).toHaveLength(1),
    );
    expect(view.queryByText(/Not added yet/)).toBeNull();
  });
});

describe("MassEffectEditor numeric drafts", () => {
  for (const kind of ["item", "jutsu", "bloodline"] as const) {
    it(`validates all ${kind} effect rows for the saved entry and retains invalid drafts`, async () => {
      const entries = [
        {
          id: "first",
          name: "First",
          effects: [DamageTag.parse({}), DamageTag.parse({})],
          updatedAt: new Date(),
        },
        {
          id: "second",
          name: "Second",
          effects: [DamageTag.parse({})],
          updatedAt: new Date(),
        },
      ];
      const view = render(
        <MassEffectEditor
          kind={kind}
          entries={entries}
          selectedFields={["power"]}
          onPendingChange={pending}
        />,
      );
      const inputs = view.getAllByRole("spinbutton") as HTMLInputElement[];
      const invalid = inputs[1]!;
      const reportValidity = vi.spyOn(invalid, "reportValidity");
      fireEvent.input(invalid, { target: { value: "" } });
      fireEvent.click(
        view.getAllByRole("button", { name: `Save ${kind} effects for First` })[0]!,
      );

      expect(reportValidity).toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(pending).not.toHaveBeenCalled();
      expect(invalid.value).toBe("");
      expect(invalid.getAttribute("aria-invalid")).toBe("true");
      expect(view.container.firstElementChild?.getAttribute("aria-busy")).toBe("false");

      fireEvent.input(inputs[2]!, { target: { value: "4" } });
      fireEvent.click(
        view.getByRole("button", { name: `Save ${kind} effects for Second` }),
      );
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
      expect(save.mock.calls[0]?.[0]).toMatchObject({ id: "second" });
      expect(invalid.value).toBe("");

      fireEvent.input(inputs[0]!, { target: { value: "3.5" } });
      fireEvent.input(invalid, { target: { value: "7" } });
      fireEvent.change(view.getByLabelText("Public change note"), {
        target: {
          value: "Repair both effect values so the entry has valid combat power.",
        },
      });
      fireEvent.click(
        view.getAllByRole("button", { name: `Save ${kind} effects for First` })[0]!,
      );
      await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
      expect(save.mock.calls[1]?.[0]).toMatchObject({
        id: "first",
        data: { effects: [{ power: 3.5 }, { power: 7 }] },
      });
      await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
    });

    it(`blocks ${kind} drafts after their numeric field or effect row is hidden`, async () => {
      const entries = [
        {
          id: "first",
          name: "First",
          effects: [DamageTag.parse({}), DamageTag.parse({}), HealTag.parse({})],
          updatedAt: new Date(),
        },
      ];
      const mount = (selectedFields: string[], filterEffectTypes?: string[]) => (
        <MassEffectEditor
          kind={kind}
          entries={entries}
          selectedFields={selectedFields}
          filterEffectTypes={filterEffectTypes}
          onPendingChange={pending}
        />
      );
      const view = render(mount(["power"]));
      fireEvent.input(view.getAllByRole("spinbutton")[1]!, { target: { value: "" } });
      view.rerender(mount(["description"]));
      fireEvent.click(
        view.getAllByRole("button", { name: `Save ${kind} effects for First` })[0]!,
      );
      expect(save).not.toHaveBeenCalled();
      expect(pending).not.toHaveBeenCalled();
      expect(toast).toHaveBeenCalledWith(
        {
          success: false,
          message: expect.any(String),
        },
        { hideSuccess: true, hideError: true },
      );
      expect(view.getByRole("alert").textContent).toBeTruthy();
      view.rerender(mount(["power"], ["heal"]));
      fireEvent.click(
        view.getByRole("button", { name: `Save ${kind} effects for First` }),
      );
      expect(save).not.toHaveBeenCalled();
      expect(pending).not.toHaveBeenCalled();
      view.rerender(mount(["power"]));
      expect((view.getAllByRole("spinbutton")[1] as HTMLInputElement).value).toBe("");
      fireEvent.input(view.getAllByRole("spinbutton")[1]!, { target: { value: "7" } });
      fireEvent.click(
        view.getAllByRole("button", { name: `Save ${kind} effects for First` })[0]!,
      );
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
      expect(view.queryByRole("alert")).toBeNull();
    });
  }
});

describe("MassEffectEditor drafts overview", () => {
  beforeEach(() => installBrowserGlobals());
  afterEach(() => restoreBrowserGlobals());

  const entries = [
    {
      id: "first",
      name: "First",
      effects: [DamageTag.parse({}), HealTag.parse({})],
      updatedAt: new Date(),
    },
    {
      id: "second",
      name: "Second",
      effects: [DamageTag.parse({})],
      updatedAt: new Date(),
    },
  ];

  it("asks for a field before showing the table", () => {
    const view = render(
      <MassEffectEditor kind="jutsu" entries={entries} selectedFields={[]} />,
    );
    expect(view.getByText(/Pick one or more effect fields/)).toBeTruthy();
    expect(view.queryByRole("button", { name: /Save jutsu effects/ })).toBeNull();
  });

  it("enables saving only for edited entries and saves all of them in order", async () => {
    const pageReads: number[] = [];
    const queryClient = new QueryClient();
    const observer = new InfiniteQueryObserver(queryClient, {
      queryKey: ["content"],
      queryFn: async ({ pageParam }) => {
        pageReads.push(pageParam);
        return { nextCursor: pageParam + 50 };
      },
      initialPageParam: 0,
      getNextPageParam: (last) => last.nextCursor,
      initialData: {
        pages: [0, 50, 100].map((cursor) => ({ nextCursor: cursor + 50 })),
        pageParams: [0, 50, 100],
      },
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    const refresh = vi.fn(() => observer.refetch());
    const view = render(
      <MassEffectEditor
        kind="jutsu"
        entries={entries}
        selectedFields={["power"]}
        onEntriesUpdated={refresh}
        onPendingChange={pending}
      />,
    );
    const saveFirst = () =>
      view.getAllByRole("button", {
        name: "Save jutsu effects for First",
      })[0] as HTMLButtonElement;
    const saveAll = () =>
      view.getByRole("button", { name: "Save all" }) as HTMLButtonElement;
    expect(saveFirst().disabled).toBe(true);
    expect(saveAll().disabled).toBe(true);
    expect(view.getByText("No unsaved changes")).toBeTruthy();

    const inputs = view.getAllByRole("spinbutton");
    fireEvent.input(inputs[0]!, { target: { value: "5" } });
    fireEvent.input(inputs[2]!, { target: { value: "6" } });
    expect(saveFirst().disabled).toBe(false);
    expect(view.getByText("2 entries with unsaved changes")).toBeTruthy();
    // First has two effect rows, Second one.
    expect(view.getAllByText("Unsaved")).toHaveLength(3);

    fireEvent.click(saveAll());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls.map((call) => call[0].id)).toEqual(["first", "second"]);
    await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(pageReads).toEqual([0, 50, 100]);
    expect(pending.mock.calls).toEqual([[true], [false]]);
    unsubscribe();
    queryClient.clear();
  });

  it("stops a batch at the first rejected write and refreshes its confirmed saves once", async () => {
    save.mockResolvedValueOnce({ success: true, message: "Saved" });
    save.mockResolvedValueOnce({ success: false, message: "Cannot save" });
    const refresh = vi.fn(async () => undefined);
    const third = { ...entries[1]!, id: "third", name: "Third" };
    const view = render(
      <MassEffectEditor
        kind="jutsu"
        entries={[...entries, third]}
        selectedFields={["power"]}
        onEntriesUpdated={refresh}
        onPendingChange={pending}
      />,
    );
    for (const input of view.getAllByRole("spinbutton"))
      fireEvent.input(input, { target: { value: "9" } });
    fireEvent.click(view.getByRole("button", { name: "Save all" }));
    await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
    expect(save.mock.calls.map((call) => call[0].id)).toEqual(["first", "second"]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(view.getByText("2 entries with unsaved changes")).toBeTruthy();
    expect(
      (view.getByLabelText("Public change note") as HTMLTextAreaElement).value,
    ).toBe("Tune effect power so the affected builds retain counterplay.");
    expect(
      (
        view.getAllByRole("button", {
          name: "Save jutsu effects for First",
        })[0] as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect((view.getAllByRole("spinbutton")[0] as HTMLInputElement).value).toBe("9");
    expect(toast).toHaveBeenCalledWith(
      { success: false, message: "Cannot save" },
      { hideSuccess: true },
    );
  });

  it.each(["single", "batch"])(
    "keeps a %s save pending until refresh settles and preserves commits when refresh rejects",
    async (mode) => {
      const firstWrite = deferred<{ success: boolean; message: string }>();
      const refreshResult = deferred();
      save.mockImplementationOnce(() => firstWrite.promise);
      const refresh = vi.fn(() => refreshResult.promise);
      const view = render(
        <MassEffectEditor
          kind="jutsu"
          entries={entries}
          selectedFields={["power"]}
          onEntriesUpdated={refresh}
          onPendingChange={pending}
        />,
      );
      fireEvent.input(view.getAllByRole("spinbutton")[0]!, {
        target: { value: "5" },
      });
      fireEvent.input(view.getAllByRole("spinbutton")[2]!, {
        target: { value: "6" },
      });
      const button = view.getByRole("button", { name: "Save all" });
      const first = view.getAllByRole("button", {
        name: "Save jutsu effects for First",
      })[0]!;
      // Two submissions in one tick still claim just one operation.
      fireEvent.click(mode === "batch" ? button : first);
      fireEvent.click(mode === "batch" ? button : first);
      expect(save).toHaveBeenCalledTimes(1);
      expect(refresh).not.toHaveBeenCalled();
      expect(pending.mock.calls).toEqual([[true]]);
      await act(async () => firstWrite.resolve({ success: true, message: "Saved" }));
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(
        (view.getByLabelText("Public change note") as HTMLTextAreaElement).value,
      ).toBe("");
      expect(save).toHaveBeenCalledTimes(mode === "batch" ? 2 : 1);
      for (const input of view.getAllByRole("spinbutton"))
        expect(input.matches(":disabled")).toBe(true);
      expect(pending.mock.calls).toEqual([[true]]);
      const unload = new window.Event("beforeunload", { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);
      await act(async () => refreshResult.reject(new Error("Refresh unavailable")));
      await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
      expect(view.queryByRole("status")).toBeNull();
      expect((view.getAllByRole("spinbutton")[0] as HTMLInputElement).value).toBe("5");
      expect(
        view.getByText(
          mode === "batch" ? "No unsaved changes" : "1 entry with unsaved changes",
        ),
      ).toBeTruthy();
      expect(toast.mock.calls.every(([result]) => result.success)).toBe(true);
    },
  );

  it("counts and protects filtered-out drafts while saving only listed entries", async () => {
    const mount = (listedEntries: typeof entries) => (
      <MassEffectEditor
        kind="jutsu"
        entries={listedEntries}
        selectedFields={["power"]}
      />
    );
    const hasUnloadGuard = () => {
      const event = new window.Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const view = render(mount(entries));
    fireEvent.input(view.getAllByRole("spinbutton")[0]!, { target: { value: "5" } });
    fireEvent.input(view.getAllByRole("spinbutton")[2]!, { target: { value: "6" } });
    view.rerender(mount([entries[1]!]));
    expect(view.getByText("2 entries with unsaved changes")).toBeTruthy();
    expect(hasUnloadGuard()).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Save visible changes" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(view.getByText("1 entry with unsaved changes")).toBeTruthy(),
    );
    expect(save.mock.calls[0]![0].id).toBe("second");
    expect(hasUnloadGuard()).toBe(true);
    expect(
      (view.getByRole("button", { name: "Save visible changes" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    view.rerender(mount(entries));
    expect((view.getAllByRole("spinbutton")[0] as HTMLInputElement).value).toBe("5");
    fireEvent.change(view.getByLabelText("Public change note"), {
      target: {
        value: "Finish the remaining effect adjustment for the filtered entry.",
      },
    });
    fireEvent.click(view.getByRole("button", { name: "Save all" }));
    await waitFor(() => expect(view.getByText("No unsaved changes")).toBeTruthy());
    expect(save.mock.calls.map((call) => call[0].id)).toEqual(["second", "first"]);
    await waitFor(() => expect(hasUnloadGuard()).toBe(false));
  });

  it("lists drafts in hidden columns next to the entry", () => {
    const view = render(
      <MassEffectEditor kind="jutsu" entries={entries} selectedFields={["power"]} />,
    );
    fireEvent.input(view.getAllByRole("spinbutton")[0]!, { target: { value: "5" } });
    view.rerender(
      <MassEffectEditor kind="jutsu" entries={entries} selectedFields={["rounds"]} />,
    );
    expect(view.getAllByText("Unsaved · also saves power").length).toBeGreaterThan(0);
  });
});

describe("draftFieldsOutside", () => {
  it("names changed fields outside the visible columns and effect types", () => {
    const base = [DamageTag.parse({}), HealTag.parse({})];
    const draft = [
      { ...base[0]!, power: 9, rounds: 2 },
      { ...base[1]!, power: 3 },
    ] as ZodAllTags[];
    expect(draftFieldsOutside(base, draft, ["power"])).toEqual(["rounds"]);
    expect(draftFieldsOutside(base, draft, ["power", "rounds"], ["damage"])).toEqual([
      "power",
    ]);
    expect(draftFieldsOutside(base, base, [])).toEqual([]);
  });
});

const CoordinateDraftForm = () => {
  const [effects, setEffects] = useState<ZodAllTags[]>([
    DamageTag.parse({
      target: "COORDINATES",
      coordinateTargeting: {
        origin: "BATTLEFIELD",
        selection: "ALL",
        randomCount: 1,
        coordinates: [
          { longitude: 1, latitude: 1 },
          { longitude: 2, latitude: 1 },
        ],
      },
    }),
  ]);
  return (
    <>
      <EffectFormWrapper
        type="jutsu"
        allowCoordinateTargeting
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={["damage"]}
      />
      <button
        type="button"
        onClick={() => {
          if (JutsuValidatorRawSchema.shape.effects.safeParse(effects).success) {
            void save({ id: "coordinates", data: { effects } });
          }
        }}
      >
        Save coordinate effects
      </button>
    </>
  );
};

/** Radix selects and popovers need these browser APIs; installs them around each test of a describe. */
function withRadixBrowserGlobals() {
  beforeEach(() => {
    installBrowserGlobals({
      resizeObserver: true,
      scrollIntoView: true,
      animationFrame: true,
    });
  });
  afterEach(() => {
    cleanup();
    restoreBrowserGlobals();
  });
}

/** Open the reward editor's "Add reward node" select and choose the node named `name`. */
async function pickRewardNode(view: ReturnType<typeof render>, name: RegExp) {
  fireEvent.keyDown(view.getByRole("combobox", { name: "Add reward node" }), {
    key: "Enter",
  });
  fireEvent.click(await view.findByRole("option", { name }));
}

describe("effect drafts", () => {
  withRadixBrowserGlobals();

  for (const field of ["animationScale", "projectileScale", "groundOpacity"] as const) {
    it(`shows the rendering default for unset ${field} in the mass editor`, () => {
      const legacy = DamageTag.parse({});
      delete (legacy as Partial<typeof legacy>)[field];
      const onChange = vi.fn();
      const view = render(
        <EffectFieldInputGeneric effect={legacy} field={field} onChange={onChange} />,
      );
      const input = view.getByRole("spinbutton") as HTMLInputElement;
      expect(input.value).toBe("1");
      expect(onChange).not.toHaveBeenCalled();
      const editedValue = field === "groundOpacity" ? 0.75 : 1.375;
      fireEvent.input(input, { target: { value: String(editedValue) } });
      expect(onChange).toHaveBeenLastCalledWith(editedValue);
    });
  }

  it("edits one tag's animation scale without changing its sibling", async () => {
    const onChange = vi.fn();
    const legacy = DamageTag.parse({});
    delete (legacy as Partial<typeof legacy>).animationScale;
    const initial = [legacy, HealTag.parse({})];
    const Fixture = () => {
      const [effects, setEffects] = useState<ZodAllTags[]>(initial);
      return (
        <>
          <EffectFormWrapper
            type="jutsu"
            idx={0}
            tag={effects[0]!}
            effects={effects}
            setEffects={(next) => {
              onChange(next);
              setEffects(next);
            }}
            availableTags={["damage"]}
          />
          <button
            type="button"
            onClick={() => {
              if (JutsuValidatorRawSchema.shape.effects.safeParse(effects).success)
                void save({ id: "sizes", data: { effects } });
            }}
          >
            Save sizes
          </button>
        </>
      );
    };
    const view = render(<Fixture />);
    const input = view.getByLabelText("Animation scale (1–3×)");
    expect((input as HTMLInputElement).value).toBe("1");
    await act(async () => {});
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.input(input, { target: { value: "1.375" } });
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith([
        expect.objectContaining({ animationScale: 1.375 }),
        initial[1],
      ]),
    );
    for (const scale of [0.99, 3.01]) {
      fireEvent.input(input, { target: { value: String(scale) } });
      await waitFor(() =>
        expect(onChange.mock.calls.at(-1)?.[0][0]?.animationScale).toBe(scale),
      );
      fireEvent.click(view.getByRole("button", { name: "Save sizes" }));
      expect(save).not.toHaveBeenCalled();
    }
    fireEvent.input(input, { target: { value: "" } });
    await waitFor(() =>
      expect(onChange.mock.calls.at(-1)?.[0][0]?.animationScale).toBeNaN(),
    );
    fireEvent.click(view.getByRole("button", { name: "Save sizes" }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.input(input, { target: { value: "3" } });
    fireEvent.click(view.getByRole("button", { name: "Save sizes" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  describe("MassEffectEditor selects", () => {
    const mount = (selectedFields: string[]) =>
      render(
        <MassEffectEditor
          kind="item"
          entries={[
            {
              id: "first",
              name: "First",
              effects: [DamageTag.parse({})],
              updatedAt: new Date(),
            },
          ]}
          selectedFields={selectedFields}
        />,
      );

    it("searches an enum field by name and saves the choice", async () => {
      const view = mount(["target"]);
      fireEvent.click(view.getByRole("combobox", { name: "target" }));
      const search = await view.findByPlaceholderText("Search target...");
      fireEvent.change(search, { target: { value: "self" } });
      await waitFor(() =>
        expect(view.queryByRole("option", { name: "OPPONENT" })).toBeNull(),
      );
      fireEvent.click(view.getByRole("option", { name: "SELF" }));
      expect(view.queryByRole("option", { name: "SELF" })).toBeNull();
      expect(view.getByRole("combobox", { name: "target" }).textContent).toContain(
        "SELF",
      );
      fireEvent.click(
        view.getByRole("button", { name: "Save item effects for First" }),
      );
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({ target: "SELF" });
    });

    it("offers long animation names in a popover wider than a narrow cell", async () => {
      const animation = "a-very-long-animation-identifier-without-any-break";
      const assets = vi.spyOn(names, "useQuery").mockReturnValue({
        data: [
          { id: animation, type: "ANIMATION" },
          { id: "still-image", type: "STATIC" },
        ],
      } as never);
      const view = mount(["appearAnimation", "staticAssetPath"]);
      fireEvent.click(view.getByRole("combobox", { name: "appearAnimation" }));
      const option = await view.findByRole("option", { name: animation });
      expect(view.queryByRole("option", { name: "still-image" })).toBeNull();
      expect(option.closest('[role="dialog"]')?.className).toContain("min-w-[240px]");
      assets.mockRestore();
    });
  });

  for (const target of ["INHERIT", "SELF"] as const) {
    it(`discards invalid coordinates when changing target to ${target}`, async () => {
      const view = render(<CoordinateDraftForm />);
      fireEvent.input(view.getByRole("spinbutton", { name: "Coordinate 2 column" }), {
        target: { value: "1" },
      });
      await waitFor(() =>
        expect(view.getByText("Coordinates must be unique.")).toBeDefined(),
      );
      fireEvent.click(view.getByRole("button", { name: "Save coordinate effects" }));
      expect(save).not.toHaveBeenCalled();
      fireEvent.click(view.getByRole("combobox", { name: "Target" }));
      fireEvent.click(await view.findByRole("option", { name: target }));
      await waitFor(() =>
        expect(
          view.queryByRole("spinbutton", { name: "Coordinate 2 column" }),
        ).toBeNull(),
      );
      fireEvent.click(view.getByRole("button", { name: "Save coordinate effects" }));
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
        target,
        coordinateTargeting: null,
      });
    });
  }

  it("blocks duplicate coordinates in parent validation and saves corrected drafts", async () => {
    const view = render(<CoordinateDraftForm />);
    fireEvent.input(view.getByRole("spinbutton", { name: "Coordinate 2 column" }), {
      target: { value: "1" },
    });
    await waitFor(() =>
      expect(view.getByText("Coordinates must be unique.")).toBeDefined(),
    );
    fireEvent.click(view.getByRole("button", { name: "Save coordinate effects" }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.input(view.getByRole("spinbutton", { name: "Coordinate 2 column" }), {
      target: { value: "3" },
    });
    await waitFor(() =>
      expect(view.queryByText("Coordinates must be unique.")).toBeNull(),
    );
    fireEvent.click(view.getByRole("button", { name: "Save coordinate effects" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(
      save.mock.calls[0]?.[0].data.effects[0]?.coordinateTargeting?.coordinates[1]
        ?.longitude,
    ).toBe(3);
  });
  it.each(["column", "row"] as const)(
    "keeps blank coordinate %s drafts invalid until corrected",
    async (axis) => {
      const view = render(<CoordinateDraftForm />);
      const input = view.getByRole("spinbutton", { name: `Coordinate 1 ${axis}` });
      fireEvent.input(input, { target: { value: "" } });
      await waitFor(() => expect(view.getByRole("alert")).toBeDefined());
      fireEvent.click(view.getByRole("button", { name: "Save coordinate effects" }));
      expect(save).not.toHaveBeenCalled();
      expect((input as HTMLInputElement).value).toBe("");
      fireEvent.input(input, { target: { value: "4" } });
      await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
      fireEvent.click(view.getByRole("button", { name: "Save coordinate effects" }));
      expect(save).toHaveBeenCalledTimes(1);
      expect(
        save.mock.calls[0]?.[0].data.effects[0]?.coordinateTargeting?.coordinates[0],
      ).toEqual(
        axis === "column"
          ? { longitude: 4, latitude: 1 }
          : { longitude: 1, latitude: 4 },
      );
    },
  );
});

const CacheDraftForm = () => {
  const [effects, setEffects] = useState<ZodAllTags[]>([
    NonCombatConsumeRewardTag.parse({
      reward_money: 17,
      rewardMode: "weightedCache",
      weightedCache: {
        version: 1,
        displayName: "Pill Cache",
        rolls: [
          { count: 1, probability: 5000 },
          { count: 2, probability: 5000 },
        ],
        tiers: [
          {
            name: "Common",
            probability: 10_000,
            entries: [{ items: [{ itemId: "pill", quantity: 2 }] }],
          },
        ],
      },
    }),
  ]);
  return (
    <>
      <EffectFormWrapper
        type="item"
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={["noncombatconsumereward"]}
      />
      <button
        type="button"
        onClick={() => {
          if (NonCombatConsumeRewardTag.safeParse(effects[0]).success)
            void save({ id: "cache", data: { effects } });
        }}
      >
        Save cache effects
      </button>
    </>
  );
};

const CompanionRewardDraftForm = () => {
  const [effects, setEffects] = useState<ZodAllTags[]>([
    NonCombatConsumeRewardTag.parse({}),
  ]);
  return (
    <>
      <EffectFormWrapper
        type="item"
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={["noncombatconsumereward"]}
      />
      <button
        type="button"
        onClick={() => {
          if (NonCombatConsumeRewardTag.safeParse(effects[0]).success)
            void save({ id: "companion-contract", data: { effects } });
        }}
      >
        Save companion reward
      </button>
    </>
  );
};

describe("companion reward editing", () => {
  withRadixBrowserGlobals();
  afterEach(() => vi.restoreAllMocks());
  it.each([
    ["Fox", "fox-id"],
    ["Gift Fox", "gift-id"],
  ])(
    "saves %s as a companion reward regardless of daily-offer availability",
    async (name, id) => {
      vi.spyOn(names, "useQuery").mockReturnValue({
        data: [
          { id: "fox-id", name: "Fox", isActive: true },
          { id: "gift-id", name: "Gift Fox", isActive: false },
        ],
      } as never);
      const view = render(<CompanionRewardDraftForm />);
      const field = view
        .getByText("Companion species")
        .closest<HTMLElement>('[data-slot="form-item"]');
      if (!field) throw new Error("Missing companion species field");
      fireEvent.click(within(field).getByRole("combobox"));
      expect(await view.findByRole("option", { name: "Fox" })).toBeDefined();
      expect(view.getByRole("option", { name: "Gift Fox" })).toBeDefined();
      fireEvent.click(view.getByRole("option", { name }));
      fireEvent.click(view.getByRole("button", { name: "Save companion reward" }));
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
        reward_pets: [id],
      });
    },
  );
});

/** Hold rewards the way the wrapper's owners do, so its draft sync settles. */
const VillageRewardForm = () => {
  const [rewards, setRewards] = useState([ObjectiveReward.parse({})]);
  return (
    <>
      <RewardFormWrapper
        idx={0}
        reward={rewards[0]!}
        rewards={rewards}
        setRewards={setRewards}
      />
      <output data-testid="village">{rewards[0]!.reward_village_membership}</output>
    </>
  );
};

describe("village membership reward", () => {
  withRadixBrowserGlobals();
  it("offers the starter villages as a selector and keeps the chosen key", async () => {
    const view = render(<VillageRewardForm />);
    const field = view
      .getByText("Village Membership")
      .closest<HTMLElement>('[data-slot="form-item"]');
    if (!field) throw new Error("Missing village membership field");
    expect(field.querySelector("input[type=text]")).toBeNull();
    fireEvent.click(within(field).getByRole("combobox"));
    expect(await view.findByRole("option", { name: "SHIROHANA" })).toBeDefined();
    fireEvent.click(view.getByRole("option", { name: "HYORIN" }));
    await waitFor(() => expect(view.getByTestId("village").textContent).toBe("HYORIN"));
  });
});

/** Exercise the effect form's nullable database choice through real form controls. */
const VariantTokenDraftForm = ({ variantId }: { variantId: string | null }) => {
  const [effects, setEffects] = useState<ZodAllTags[]>([
    UnlockItemVariantTag.parse({ variantId }),
  ]);
  return (
    <>
      <EffectFormWrapper
        type="item"
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={["unlockitemvariant"]}
      />
      <button
        type="button"
        onClick={() => void save({ id: "variant-token", data: { effects } })}
      >
        Save token effects
      </button>
    </>
  );
};

describe("variant token effect drafts", () => {
  withRadixBrowserGlobals();
  afterEach(() => vi.restoreAllMocks());
  it.each([
    ["Any variant", "red-variant", null],
    ["Sword: Red", null, "red-variant"],
  ] as const)(
    "saves %s as the token's variant binding",
    async (label, initial, expected) => {
      vi.spyOn(names, "useQuery").mockReturnValue({
        data: [{ id: "red-variant", name: "Sword: Red" }],
      } as never);
      const view = render(<VariantTokenDraftForm variantId={initial} />);
      const field = view
        .getByText("Variant", { exact: true })
        .closest<HTMLElement>('[data-slot="form-item"]')!;
      expect(within(field).getByRole("combobox").textContent).toContain(
        initial ? "Sword: Red" : "Any variant",
      );
      fireEvent.click(within(field).getByRole("combobox"));
      fireEvent.click(await view.findByRole("option", { name: label }));
      await waitFor(() =>
        expect(within(field).getByRole("combobox").textContent).toContain(label),
      );
      fireEvent.click(view.getByRole("button", { name: "Save token effects" }));
      expect(save.mock.calls.at(-1)?.[0].data.effects[0]).toMatchObject({
        type: "unlockitemvariant",
        variantId: expected,
      });
    },
  );
});

const cacheItem = {
  ...ItemValidator.parse({
    name: "Cache item",
    image: "cache.webp",
    description: "Cache",
    battleDescription: "",
    stackSize: 10,
    chakraCost: 0,
    healthCost: 0,
    staminaCost: 0,
    healthCostReducePerLvl: 0,
    chakraCostReducePerLvl: 0,
    staminaCostReducePerLvl: 0,
    actionCostPerc: 100,
    maxImbueNumber: 1,
    maxDurability: 100,
    hidden: false,
    cooldown: 0,
    cost: 1,
    repsCost: 0,
    seichiSilverCost: 0,
    range: 0,
    maxEquips: 0,
    method: "SINGLE",
    target: "SELF",
    itemType: "CONSUMABLE",
    weaponType: "NONE",
    destroyOnUse: true,
    preventBattleUsage: true,
    rarity: "COMMON",
    slot: "NONE",
    expireFromStoreAt: null,
    bloodlineId: null,
    farmYieldItemId: null,
    farmExtractSeedItemId: null,
    crystalTargetTypes: null,
    effects: [
      NonCombatConsumeRewardTag.parse({
        reward_money: 17,
        rewardMode: "weightedCache",
        weightedCache: {
          version: 1,
          displayName: "Pill Cache",
          rolls: [
            { count: 1, probability: 5000 },
            { count: 2, probability: 5000 },
          ],
          tiers: [
            {
              name: "Common",
              probability: 10_000,
              entries: [{ items: [{ itemId: "pill", quantity: 2 }] }],
            },
          ],
        },
      }),
    ],
  }),
  id: "cache",
  craftingRequirements: [],
} as unknown as Item & { craftingRequirements: [] };

const ItemCacheDraftForm = ({ item = cacheItem }: { item?: typeof cacheItem }) => {
  const { form, effects, setEffects, handleItemSubmit, isUpdating, changeNote } =
    useItemEditForm(item, async () => undefined);
  const validEffects = (effects?.filter(
    (effect): effect is ZodAllTags => effect !== undefined,
  ) ?? []) as ZodAllTags[];
  return (
    <>
      <FormErrorSummary form={form} />
      <PublicChangeNote {...changeNote} />
      <EffectFormWrapper
        type="item"
        idx={0}
        tag={validEffects[0]!}
        effects={validEffects}
        setEffects={setEffects}
        availableTags={["noncombatconsumereward"]}
        submitLoading={isUpdating}
      />
      <button type="button" onClick={() => void handleItemSubmit()}>
        Save item
      </button>
    </>
  );
};

const ItemQuestDraftForm = ({ initial }: { initial: ZodAllTags }) => {
  const [item] = useState(() => ({ ...cacheItem, effects: [initial] }));
  const { form, effects, setEffects, handleItemSubmit, isUpdating, changeNote } =
    useItemEditForm(item, async () => undefined);
  const validEffects = effects as ZodAllTags[];
  const tag = validEffects[0]!;
  return (
    <>
      <FormErrorSummary form={form} />
      <PublicChangeNote {...changeNote} />
      <EffectFormWrapper
        key={tag.type}
        type="item"
        idx={0}
        tag={tag}
        effects={validEffects}
        setEffects={setEffects}
        availableTags={["heal", "noncombatquest"]}
        submitLoading={isUpdating}
      />
      <button type="button" onClick={() => void handleItemSubmit()}>
        Save item
      </button>
      <button
        type="button"
        onClick={() => setEffects([{ ...tag, questId: "" } as ZodAllTags])}
      >
        Clear quest draft
      </button>
    </>
  );
};

const EffectTypeDraftForm = () => {
  const [effects, setEffects] = useState<ZodAllTags[]>([
    DamageTag.parse({
      projectileAnimation: "bolt",
      projectileScale: 2,
      animationOffsetY: 0.5,
      groundStyle: "DECAL",
      groundOpacity: 0.6,
      groundFeather: 0.1,
      appearSfxPrimary: true,
      disappearSfxPrimary: true,
      fortifyId: "damage-upgrade",
      fortifyEnabled: true,
    }),
  ]);
  return (
    <>
      <EffectFormWrapper
        type="jutsu"
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={["damage", "heal"]}
      />
      <button
        type="button"
        onClick={() => void save({ id: "type-switch", data: { effects } })}
      >
        Save effect type
      </button>
    </>
  );
};

const EffectCatalogForm = ({
  type,
  editedItemId = "scroll",
  allowedActivityBonuses,
  allowConsumableGrants = false,
  initialTag = DamageTag.parse({ rounds: 0 }),
}: {
  type: "item" | "jutsu";
  editedItemId?: string;
  allowedActivityBonuses?: readonly string[];
  allowConsumableGrants?: boolean;
  initialTag?: ZodAllTags;
}) => {
  const [effects, setEffects] = useState<ZodAllTags[]>([initialTag]);
  return (
    <>
      <EffectFormWrapper
        type={type}
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={tagTypes}
        allowedActivityBonuses={allowedActivityBonuses}
        editedItemId={type === "item" ? editedItemId : undefined}
        allowConsumableGrants={allowConsumableGrants}
      />
      <output aria-label="Selected effect" data-effect={JSON.stringify(effects[0])}>
        {effects[0]?.type}
      </output>
    </>
  );
};

describe("effect catalog selection", () => {
  withRadixBrowserGlobals();

  it.each(["item", "jutsu"] as const)(
    "lists every supported %s tag alphabetically",
    async (type) => {
      const view = render(<EffectCatalogForm type={type} />);
      fireEvent.click(view.getByRole("combobox", { name: "Type" }));
      const options = within(await view.findByRole("listbox")).getAllByRole("option");
      expect(options.map((option) => option.textContent)).toEqual(
        tagTypes
          .filter(
            (tag) =>
              !(activityBonusTypes as readonly string[]).includes(tag) &&
              tag !== "increasejutsuslots" &&
              tag !== "increasepetslots" &&
              tag !== "unlockrecipe",
          )
          .sort((a, b) => a.localeCompare(b)),
      );
    },
  );

  for (const type of ["item", "jutsu"] as const) {
    it.each(["siphon", "diffuse", "finalstand", "injectjutsus"] as const)(
      `finds and selects %s in the ${type} editor`,
      async (tag) => {
        const view = render(<EffectCatalogForm type={type} />);
        fireEvent.click(view.getByRole("combobox", { name: "Type" }));
        fireEvent.change(await view.findByPlaceholderText("Search..."), {
          target: { value: tag.toUpperCase() },
        });
        const option = await view.findByRole("option", { name: tag });
        expect(within(view.getByRole("listbox")).getAllByRole("option")).toHaveLength(
          1,
        );
        fireEvent.click(option);
        await waitFor(() =>
          expect(view.getByLabelText("Selected effect").textContent).toBe(tag),
        );
        if (tag === "siphon" || tag === "diffuse") {
          const effect = JSON.parse(
            view.getByLabelText("Selected effect").getAttribute("data-effect")!,
          );
          expect(effect.rounds).toBe(getTagSchema(tag).parse({}).rounds);
          expect(getTagSchema(tag).safeParse(effect).success).toBe(true);
        }
      },
    );
  }

  it.each(["siphon", "diffuse"] as const)(
    "retains compatible duration and repairs incompatible power for %s",
    async (tag) => {
      const view = render(
        <EffectCatalogForm
          type="jutsu"
          initialTag={DamageTag.parse({ rounds: 2, power: 0 })}
        />,
      );
      fireEvent.click(view.getByRole("combobox", { name: "Type" }));
      fireEvent.click(await view.findByRole("option", { name: tag }));
      await waitFor(() =>
        expect(view.getByLabelText("Selected effect").textContent).toBe(tag),
      );
      const effect = JSON.parse(
        view.getByLabelText("Selected effect").getAttribute("data-effect")!,
      );
      expect(effect.rounds).toBe(2);
      expect(getTagSchema(tag).safeParse(effect).success).toBe(true);
      if (tag === "diffuse")
        expect(effect.power).toBe(getTagSchema(tag).parse({}).power);
    },
  );

  it("excludes only recipe grants from the raw Kessen pack tags", async () => {
    const view = render(
      <EffectCatalogForm
        type="item"
        editedItemId={KESSEN_PACK_IDS.paper}
        allowConsumableGrants
      />,
    );
    fireEvent.click(view.getByRole("combobox", { name: "Type" }));
    const options = within(await view.findByRole("listbox")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(
      tagTypes
        .filter(
          (tag) =>
            !(activityBonusTypes as readonly string[]).includes(tag) &&
            tag !== "unlockrecipe",
        )
        .sort((a, b) => a.localeCompare(b)),
    );
  });

  it("offers only learnable recipes and excludes the scroll being edited", async () => {
    const view = render(<EffectCatalogForm type="item" allowConsumableGrants />);
    fireEvent.click(view.getByRole("combobox", { name: "Type" }));
    fireEvent.click(await view.findByRole("option", { name: "unlockrecipe" }));
    fireEvent.click(await view.findByRole("combobox", { name: "Crafting recipes" }));
    const sword = await view.findByRole("option", { name: "Sword" });
    expect(view.queryByRole("option", { name: "Scroll" })).toBeNull();
    expect(view.queryByRole("option", { name: "Fan" })).toBeNull();
    fireEvent.click(sword);
    await waitFor(() => {
      const effect = view.getByLabelText("Selected effect").getAttribute("data-effect");
      expect(JSON.parse(effect!).itemIds).toEqual(["sword"]);
    });
  });

  it("keeps a saved free target removable when the recipe lookup recovers", async () => {
    const refetch = vi.fn();
    const lookup = vi
      .spyOn(api.occupation.getCraftableItems, "useQuery")
      .mockReturnValue({
        isError: true,
        refetch,
      } as never);
    const scroll = () => (
      <EffectCatalogForm
        type="item"
        allowConsumableGrants
        initialTag={UnlockRecipeTag.parse({ itemIds: ["fan", "sword"] })}
      />
    );
    const view = render(scroll());
    const picker = view.getByRole("combobox", { name: "Crafting recipes" });
    expect(picker.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    lookup.mockRestore();
    view.rerender(scroll());
    fireEvent.click(view.getByRole("button", { name: "Remove Fan (free)" }));
    await waitFor(() => {
      const effect = view.getByLabelText("Selected effect").getAttribute("data-effect");
      expect(JSON.parse(effect!).itemIds).toEqual(["sword"]);
    });
  });

  it("offers only time reductions among activity tags for meals", async () => {
    const view = render(
      <EffectCatalogForm
        type="item"
        allowedActivityBonuses={getItemActivityBonusTypes("MEAL")}
      />,
    );
    fireEvent.click(view.getByRole("combobox", { name: "Type" }));
    const options = within(await view.findByRole("listbox")).getAllByRole("option");
    expect(
      options
        .map((option) => option.textContent)
        .filter((tag) => activityBonusTypes.some((type) => type === tag)),
    ).toEqual([
      "decreasecookingtime",
      "decreasecraftingtime",
      "decreasefarmingtime",
      "decreasegatheringtime",
    ]);
    fireEvent.click(view.getByRole("option", { name: "decreasecookingtime" }));
    await waitFor(() =>
      expect(view.getByLabelText("Selected effect").textContent).toBe(
        "decreasecookingtime",
      ),
    );
    const selected = () =>
      JSON.parse(view.getByLabelText("Selected effect").getAttribute("data-effect")!);
    expect(selected().description).toBe(
      getTagSchema("decreasecookingtime").parse({}).description,
    );
    fireEvent.input(view.getByRole("spinbutton", { name: "Reduction (%)" }), {
      target: { value: "61" },
    });
    await waitFor(() => expect(Number(selected().power)).toBe(61));
    expect(getTagSchema("decreasecookingtime").safeParse(selected()).success).toBe(
      false,
    );
  });

  it.each([
    ["increasepetslots", { allowConsumableGrants: true }],
    ["increasejutsuslots", { allowConsumableGrants: true }],
    ["decreasefarmingtime", { allowedActivityBonuses: activityBonusTypes }],
  ] as const)("finds %s when its item source supports it", async (tag, props) => {
    const view = render(<EffectCatalogForm type="item" {...props} />);
    fireEvent.click(view.getByRole("combobox", { name: "Type" }));
    fireEvent.change(await view.findByPlaceholderText("Search..."), {
      target: { value: tag },
    });
    fireEvent.click(await view.findByRole("option", { name: tag }));
    await waitFor(() =>
      expect(view.getByLabelText("Selected effect").textContent).toBe(tag),
    );
  });
});

/** Exercise per-tag Fortify authoring through the shared effect form. */
const FortifyEffectForm = ({
  type = "item",
  allowFortify = true,
  initial = DamageTag.parse({}),
}: {
  type?: "item" | "jutsu";
  allowFortify?: boolean;
  initial?: ZodAllTags;
}) => {
  const [effects, setEffects] = useState<ZodAllTags[]>([initial]);
  return (
    <>
      <EffectFormWrapper
        type={type}
        allowFortify={allowFortify}
        allowedActivityBonuses={activityBonusTypes}
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={[initial.type]}
      />
      <output data-testid="fortify-effect">{JSON.stringify(effects[0])}</output>
    </>
  );
};

describe("per-tag Fortify authoring", () => {
  withRadixBrowserGlobals();

  it("creates an identity on enable and retains it across disable and re-enable", async () => {
    const view = render(<FortifyEffectForm />);
    await act(async () => {});
    const toggle = view.getByRole("switch", { name: "Fortify eligible" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    const saved = () => JSON.parse(view.getByTestId("fortify-effect").textContent!);
    await waitFor(() => expect(saved().fortifyEnabled).toBe(true));
    const id = saved().fortifyId;
    expect(id).toEqual(expect.any(String));
    expect(id.length).toBeGreaterThan(0);
    fireEvent.click(toggle);
    await waitFor(() => expect(saved().fortifyEnabled).toBe(false));
    expect(saved().fortifyId).toBe(id);
    fireEvent.click(toggle);
    await waitFor(() => expect(saved().fortifyEnabled).toBe(true));
    expect(saved().fortifyId).toBe(id);
    expect(view.queryByLabelText(/Fortify id/i)).toBeNull();
  });

  it("offers eligibility on passive activity tags", async () => {
    const view = render(
      <FortifyEffectForm initial={getTagSchema("decreasefarmingtime").parse({})} />,
    );
    await act(async () => {});
    fireEvent.click(view.getByRole("switch", { name: "Fortify eligible" }));
    await waitFor(() =>
      expect(JSON.parse(view.getByTestId("fortify-effect").textContent!)).toMatchObject(
        {
          type: "decreasefarmingtime",
          fortifyEnabled: true,
          fortifyId: expect.any(String),
        },
      ),
    );
  });

  it("hides eligibility for items without Fortify and for non-item effects", () => {
    const view = render(<FortifyEffectForm allowFortify={false} />);
    expect(view.queryByRole("switch", { name: "Fortify eligible" })).toBeNull();
    view.rerender(<FortifyEffectForm type="jutsu" allowFortify />);
    expect(view.queryByRole("switch", { name: "Fortify eligible" })).toBeNull();
  });
});

describe("combat effect type changes", () => {
  withRadixBrowserGlobals();
  it("keeps the fortification identity when editing the existing effect's power", async () => {
    const view = render(<EffectTypeDraftForm />);
    await act(async () => {});
    await act(async () => {
      fireEvent.input(view.getByRole("spinbutton", { name: "Power" }), {
        target: { value: "42" },
      });
    });
    fireEvent.click(view.getByRole("button", { name: "Save effect type" }));
    expect(save.mock.lastCall?.[0].data.effects[0]).toMatchObject({
      type: "damage",
      power: 42,
      fortifyId: "damage-upgrade",
      fortifyEnabled: true,
    });
  });
  it("preserves optional artwork and primary cues when switching to a compatible tag", async () => {
    const view = render(<EffectTypeDraftForm />);
    fireEvent.click(view.getByRole("combobox", { name: "Type" }));
    fireEvent.click(await view.findByRole("option", { name: "heal" }));
    fireEvent.click(view.getByRole("button", { name: "Save effect type" }));
    expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
      type: "heal",
      projectileAnimation: "bolt",
      projectileScale: 2,
      animationOffsetY: 0.5,
      groundStyle: "DECAL",
      groundOpacity: 0.6,
      groundFeather: 0.1,
      appearSfxPrimary: true,
      disappearSfxPrimary: true,
    });
    expect(save.mock.calls[0]?.[0].data.effects[0]?.fortifyId).toBeUndefined();
    expect(save.mock.calls[0]?.[0].data.effects[0]?.fortifyEnabled).toBeUndefined();
  });
});

describe("permanent slot item drafts", () => {
  withRadixBrowserGlobals();
  it.each([
    [IncreasePetSlots.parse({}), "Additional pet slots"],
    [IncreaseJutsuSlots.parse({}), "Additional jutsu slots"],
  ] as const)(
    "validates and saves the visible %s quantity after correction",
    async (effect, label) => {
      const view = render(
        <ItemCacheDraftForm item={{ ...cacheItem, effects: [effect] }} />,
      );
      await act(async () => {});
      fireEvent.input(view.getByRole("spinbutton", { name: label }), {
        target: { value: "12" },
      });
      fireEvent.click(view.getByRole("button", { name: "Save item" }));
      await waitFor(() =>
        expect(document.body.textContent).toContain("Please check these fields:"),
      );
      expect(save).not.toHaveBeenCalled();
      fireEvent.input(view.getByRole("spinbutton", { name: label }), {
        target: { value: "2" },
      });
      fireEvent.click(view.getByRole("button", { name: "Save item" }));
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      expect(save.mock.calls[0]?.[0].data.effects).toMatchObject([
        { type: effect.type, power: 2 },
      ]);
    },
  );
});

describe("Special quest item drafts", () => {
  withRadixBrowserGlobals();
  beforeEach(() => {
    vi.spyOn(names, "useQuery").mockReturnValue({
      data: [
        { id: "special-quest", name: "Special contract", questType: "special" },
        { id: "mission", name: "Ordinary mission", questType: "mission" },
      ],
    } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["a new quest effect", NonCombatQuestTag.parse({})],
    ["a Heal effect", HealTag.parse({})],
  ] as const)(
    "saves the first quest selection immediately from %s",
    async (_name, initial) => {
      const view = render(<ItemQuestDraftForm initial={initial} />);
      if (initial.type === "heal") {
        fireEvent.click(view.getByRole("combobox", { name: "Type" }));
        fireEvent.click(await view.findByRole("option", { name: "noncombatquest" }));
      }
      const field = view
        .getByText("Special quest")
        .closest<HTMLElement>('[data-slot="form-item"]')!;
      fireEvent.click(within(field).getByRole("combobox"));
      expect(view.queryByRole("option", { name: "Ordinary mission" })).toBeNull();
      fireEvent.click(await view.findByRole("option", { name: "Special contract" }));
      fireEvent.click(view.getByRole("button", { name: "Save item" }));
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
        type: "noncombatquest",
        questId: "special-quest",
      });
    },
  );

  it("rejects a quest draft without a selection", async () => {
    const view = render(<ItemQuestDraftForm initial={NonCombatQuestTag.parse({})} />);
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain("Please check these fields:"),
    );
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects a cleared quest draft and saves its replacement", async () => {
    const view = render(
      <ItemQuestDraftForm
        initial={NonCombatQuestTag.parse({ questId: "previous-quest" })}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Clear quest draft" }));
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain("Please check these fields:"),
    );
    expect(save).not.toHaveBeenCalled();
    const field = view
      .getByText("Special quest")
      .closest<HTMLElement>('[data-slot="form-item"]')!;
    fireEvent.click(within(field).getByRole("combobox"));
    fireEvent.click(await view.findByRole("option", { name: "Special contract" }));
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
      questId: "special-quest",
    });
  });
});

describe("weighted cache effect drafts", () => {
  withRadixBrowserGlobals();
  beforeEach(() => {
    vi.spyOn(names, "useQuery").mockReturnValue({
      data: [{ id: "pill", name: "Chakra Pill" }],
    } as never);
  });
  afterEach(() => vi.restoreAllMocks());
  it("propagates invalid probability totals to the parent and allows correction", async () => {
    const view = render(<CacheDraftForm />);
    const probabilities = view.getAllByRole("spinbutton", { name: "Probability (%)" });
    fireEvent.input(probabilities[0]!, { target: { value: "49" } });
    await waitFor(() =>
      expect(view.getByText("Roll probability total: 99% / 100%")).toBeTruthy(),
    );
    fireEvent.click(view.getByRole("button", { name: "Save cache effects" }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.input(probabilities[0]!, { target: { value: "50" } });
    await waitFor(() =>
      expect(view.getByText("Roll probability total: 100% / 100%")).toBeTruthy(),
    );
    fireEvent.click(view.getByRole("button", { name: "Save cache effects" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
      reward_money: 17,
      weightedCache: { displayName: "Pill Cache" },
    });
  });
  it("retains a blank quantity draft instead of silently saving the previous quantity", async () => {
    const view = render(<CacheDraftForm />);
    fireEvent.input(view.getByRole("spinbutton", { name: /quantity/ }), {
      target: { value: "" },
    });
    fireEvent.click(view.getByRole("button", { name: "Save cache effects" }));
    expect(save).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(
        "Common · Entry 1 · Item 1: Enter a valid number",
      ),
    );
  });

  it("locks cache controls and closes an open item picker throughout a pending save", async () => {
    let finishSave: (value: { success: boolean; message: string }) => void;
    save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );
    vi.spyOn(update, "useMutation").mockImplementation(() => {
      const [isPending, setIsPending] = useState(false);
      return {
        isPending,
        mutateAsync: async (input: Parameters<typeof save>[0]) => {
          setIsPending(true);
          try {
            return await save(input);
          } finally {
            setIsPending(false);
          }
        },
      };
    });
    const view = render(<ItemCacheDraftForm />);
    fireEvent.change(view.getByRole("textbox", { name: "Cache display name" }), {
      target: { value: "Saved Cache" },
    });
    const picker = view.container.querySelector<HTMLElement>(
      '[role="combobox"][aria-disabled]',
    )!;
    fireEvent.click(picker);
    expect(await view.findByPlaceholderText("Search ...")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(
      view.getByRole("combobox", { name: "Reward mode" }).matches(":disabled"),
    ).toBe(true);
    const editor = view.getByRole("region", { name: "Weighted Cache editor" });
    for (const control of editor.querySelectorAll("input, button"))
      expect(control.matches(":disabled")).toBe(true);
    expect(picker.getAttribute("aria-disabled")).toBe("true");
    await waitFor(() => expect(view.queryByPlaceholderText("Search ...")).toBeNull());
    fireEvent.click(picker);
    expect(view.queryByPlaceholderText("Search ...")).toBeNull();
    await act(async () => finishSave!({ success: true, message: "Saved" }));
    await waitFor(() =>
      expect(
        view.getByRole("combobox", { name: "Reward mode" }).matches(":disabled"),
      ).toBe(false),
    );
    expect(
      (view.getByRole("textbox", { name: "Cache display name" }) as HTMLInputElement)
        .value,
    ).toBe("Saved Cache");
  });

  it("reveals a hidden invalid cache on failed save and repairs it without changing Standard mode", async () => {
    const view = render(<ItemCacheDraftForm />);
    fireEvent.input(view.getByRole("spinbutton", { name: /quantity/ }), {
      target: { value: "" },
    });
    fireEvent.click(view.getByRole("combobox", { name: "Reward mode" }));
    fireEvent.click(await view.findByRole("option", { name: "Standard rewards" }));
    const inactive = view
      .getByText("Inactive Weighted Cache · Needs attention")
      .closest("details")!;
    expect(inactive.open).toBe(false);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Reward mode"),
    );
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(inactive.open).toBe(true));
    const error = view.getByRole("alert");
    await waitFor(() => expect(document.activeElement === error).toBe(true));
    expect(error.textContent).toBe("Common · Entry 1 · Item 1: Enter a valid number");
    expect(toast).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    const quantity = within(inactive).getByRole("spinbutton", {
      name: /quantity/,
    }) as HTMLInputElement;
    expect(quantity.value).toBe("");
    fireEvent.input(quantity, { target: { value: "3" } });
    await waitFor(() =>
      expect(view.queryByText("Inactive Weighted Cache · Needs attention")).toBeNull(),
    );
    expect(view.getByRole("combobox", { name: "Reward mode" }).textContent).toBe(
      "Standard rewards",
    );
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
      rewardMode: "standard",
      reward_money: 17,
      weightedCache: {
        tiers: [{ entries: [{ items: [{ itemId: "pill", quantity: 3 }] }] }],
      },
    });
  });

  it("keeps incomplete inactive probability totals saveable without a repair section", async () => {
    const view = render(<ItemCacheDraftForm />);
    fireEvent.input(view.getAllByRole("spinbutton", { name: "Probability (%)" })[0]!, {
      target: { value: "49" },
    });
    fireEvent.click(view.getByRole("combobox", { name: "Reward mode" }));
    fireEvent.click(await view.findByRole("option", { name: "Standard rewards" }));
    expect(view.queryByText("Inactive Weighted Cache · Needs attention")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
      rewardMode: "standard",
      weightedCache: {
        rolls: [
          { count: 1, probability: 4900 },
          { count: 2, probability: 5000 },
        ],
      },
    });
  });

  it("reveals and replaces missing rewards in a saved Standard cache without enforcing active totals", async () => {
    vi.spyOn(names, "useQuery").mockReturnValue({
      data: [{ id: "replacement", name: "Replacement Pill" }],
    } as never);
    const effect = NonCombatConsumeRewardTag.parse({
      ...cacheItem.effects[0],
      rewardMode: "standard",
    });
    effect.weightedCache!.rolls[0]!.probability = 4900;
    const view = render(
      <ItemCacheDraftForm item={{ ...cacheItem, effects: [effect] }} />,
    );
    const inactive = view
      .getByText("Inactive Weighted Cache · Needs attention")
      .closest("details")!;
    expect(inactive.open).toBe(false);
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(inactive.open).toBe(true));
    const error = view.getByRole("alert");
    expect(error.textContent).toBe(
      "Common · Entry 1 · Item 1: Remove or replace missing item: pill",
    );
    expect(document.activeElement).toBe(error);
    expect(toast).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(within(inactive).getByRole("combobox"));
    fireEvent.click(await view.findByRole("option", { name: "Replacement Pill" }));
    fireEvent.click(view.getByRole("button", { name: "Remove pill" }));
    await waitFor(() =>
      expect(view.queryByText("Inactive Weighted Cache · Needs attention")).toBeNull(),
    );
    expect(view.getByRole("combobox", { name: "Reward mode" }).textContent).toBe(
      "Standard rewards",
    );
    fireEvent.click(view.getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0].data.effects[0]).toMatchObject({
      rewardMode: "standard",
      reward_money: 17,
      weightedCache: {
        rolls: [
          { count: 1, probability: 4900 },
          { count: 2, probability: 5000 },
        ],
        tiers: [{ entries: [{ items: [{ itemId: "replacement", quantity: 1 }] }] }],
      },
    });
  });
});

describe("schema-derived field visibility", () => {
  beforeEach(() => {
    installBrowserGlobals({
      resizeObserver: true,
      scrollIntoView: true,
      animationFrame: true,
    });
  });
  afterEach(() => {
    cleanup();
    restoreBrowserGlobals();
  });

  const labels = (container: HTMLElement) =>
    [...container.querySelectorAll("label")].map((label) => label.textContent);

  it.each(["increasepotency", "decreasepotency"] as const)(
    "selects multiple affected tags for %s and locks them during saves",
    async (type) => {
      const onChange = vi.fn();
      const Editor = ({ submitLoading = false }: { submitLoading?: boolean }) => {
        const [effects, setEffects] = useState<ZodAllTags[]>([
          getTagSchema(type).parse({ affectedTag: ["damage"] }),
        ]);
        return (
          <EffectFormWrapper
            type="jutsu"
            idx={0}
            tag={effects[0]!}
            effects={effects}
            setEffects={(next) => {
              setEffects(next);
              onChange(next);
            }}
            availableTags={[type]}
            editableFields={["affectedTag"]}
            submitLoading={submitLoading}
            hideTagType
          />
        );
      };
      const view = render(<Editor />);
      expect(view.getByText("Affected Tags")).toBeTruthy();
      const picker = view.getByRole("combobox", { name: "Affected Tags" });
      fireEvent.click(picker);
      expect(view.getByRole("option", { name: /^Heal$/ })).toBeTruthy();
      view.rerender(<Editor submitLoading />);
      expect(picker.getAttribute("aria-disabled")).toBe("true");
      expect(picker.getAttribute("aria-expanded")).toBe("false");
      expect(picker.tabIndex).toBe(-1);
      const removeDamage = view.getByRole("button", { name: "Remove Damage" });
      expect(removeDamage.matches(":disabled")).toBe(true);
      await waitFor(() =>
        expect(view.queryByRole("option", { name: /^Heal$/ })).toBeNull(),
      );
      fireEvent.click(picker);
      fireEvent.keyDown(picker, { key: "Enter" });
      fireEvent.click(removeDamage);
      expect(view.queryByRole("option", { name: /^Heal$/ })).toBeNull();
      expect(onChange).not.toHaveBeenCalled();
      view.rerender(<Editor />);
      expect(picker.getAttribute("aria-disabled")).toBe("false");
      expect(picker.getAttribute("aria-expanded")).toBe("false");
      expect(removeDamage.matches(":disabled")).toBe(false);
      fireEvent.click(picker);
      fireEvent.click(view.getByRole("option", { name: /^Heal$/ }));
      await waitFor(() => {
        expect(onChange.mock.calls.at(-1)?.[0]?.[0]?.affectedTag).toEqual([
          "damage",
          "heal",
        ]);
      });
      expect(view.getByRole("button", { name: "Remove Damage" })).toBeTruthy();
      expect(view.getByRole("button", { name: "Remove Heal" })).toBeTruthy();
    },
  );

  it("labels the projectile picker with its selection and names its clear action", async () => {
    vi.spyOn(names, "useQuery").mockReturnValue({
      data: [{ id: "bolt", name: "Lightning Bolt", type: "ANIMATION" }],
    } as never);
    const tag = DamageTag.parse({ projectileAnimation: "bolt" });
    const view = render(
      <EffectFormWrapper
        type="jutsu"
        idx={0}
        tag={tag}
        effects={[tag]}
        setEffects={vi.fn()}
        availableTags={["damage"]}
        hideTagType
      />,
    );
    const label = view.getByText("Projectile animation", {
      selector: "label",
    }) as HTMLLabelElement;
    const picker = view.getByRole("button", {
      name: "Projectile animation: Lightning Bolt",
    });
    expect(label.control).toBe(picker);
    expect(picker.getAttribute("aria-invalid")).toBe("false");
    expect(picker.textContent).toBe("Lightning Bolt");
    fireEvent.click(view.getByRole("button", { name: "Clear Projectile animation" }));
    await waitFor(() =>
      expect(
        view.getByRole("button", {
          name: "Projectile animation: Pick from dialog",
        }),
      ).toBe(picker),
    );
  });

  it("opens the animation picker on its folders, with Unfiled still reachable", async () => {
    vi.spyOn(api.gameAsset.getAllFolders, "useQuery").mockReturnValue({
      data: [{ folder: "SkyglassBossFX", count: 25 }],
      isPending: false,
    } as never);
    const listing = vi.spyOn(api.gameAsset.getAll, "useQuery");
    const tag = DamageTag.parse({});
    const view = render(
      <EffectFormWrapper
        type="jutsu"
        idx={0}
        tag={tag}
        effects={[tag]}
        setEffects={vi.fn()}
        availableTags={["damage"]}
        hideTagType
      />,
    );
    const lastListing = () =>
      listing.mock.calls.at(-1) as unknown as [
        { exactFolder?: string },
        { enabled: boolean },
      ];
    fireEvent.click(
      view.getByRole("button", { name: "Projectile animation: Pick from dialog" }),
    );
    await view.findByRole("button", { name: /^Skyglass boss fx/ });
    expect(lastListing()[1].enabled).toBe(false);
    const folderSearch = view.getByRole("textbox", { name: "Find a folder" });
    fireEvent.change(folderSearch, { target: { value: "missing folder" } });
    expect(view.queryByRole("button", { name: /^Skyglass boss fx/ })).toBeNull();
    fireEvent.change(folderSearch, { target: { value: "  SKYGLASSBOSSFX  " } });
    expect(view.getByRole("button", { name: /^Skyglass boss fx/ })).toBeTruthy();
    fireEvent.change(folderSearch, { target: { value: "  SKYGLASS BOSS FX  " } });
    const folder = view.getByRole("button", { name: /^Skyglass boss fx/ });
    fireEvent.click(folder);
    await waitFor(() =>
      expect(lastListing()).toEqual([
        expect.objectContaining({ exactFolder: "SkyglassBossFX" }),
        expect.objectContaining({ enabled: true }),
      ]),
    );
    fireEvent.click(view.getByRole("button", { name: "Folders" }));
    fireEvent.click(await view.findByRole("button", { name: "Unfiled" }));
    await waitFor(() =>
      expect(lastListing()[0]).toEqual(expect.objectContaining({ exactFolder: "" })),
    );
  });

  it("clears selectable assets while another folder is loading", async () => {
    const asset = (id: string, name: string) => ({
      id,
      name,
      type: "ANIMATION" as const,
      url: "https://example.com/animation.png",
      hidden: false,
    });
    type AssetPage = { data: ReturnType<typeof asset>[]; nextCursor: undefined };
    const secondFolder = deferred<AssetPage>();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.spyOn(api.gameAsset.getAllFolders, "useQuery").mockReturnValue({
      data: [
        { folder: "Fire", count: 1 },
        { folder: "Water", count: 1 },
      ],
      isPending: false,
    } as never);
    vi.spyOn(api.gameAsset.getAll, "useQuery").mockImplementation(((
      input: { exactFolder?: string },
      options: Pick<
        UseQueryOptions<ReturnType<typeof packedAssetPage<AssetPage>>>,
        "enabled" | "placeholderData"
      >,
    ) =>
      useQuery({
        ...options,
        queryKey: ["picker-assets", input],
        queryFn: async () =>
          packedAssetPage(
            await (input.exactFolder === "Water"
              ? secondFolder.promise
              : { data: [asset("flame", "Flame Burst")], nextCursor: undefined }),
          ),
      })) as never);
    const onEffectsChange = vi.fn();
    const PickerForm = () => {
      const [effects, setEffects] = useState<ZodAllTags[]>([DamageTag.parse({})]);
      return (
        <EffectFormWrapper
          type="jutsu"
          idx={0}
          tag={effects[0]!}
          effects={effects}
          setEffects={(nextEffects) => {
            onEffectsChange(nextEffects);
            setEffects(nextEffects);
          }}
          availableTags={["damage"]}
          hideTagType
        />
      );
    };
    const view = render(
      <QueryClientProvider client={queryClient}>
        <PickerForm />
      </QueryClientProvider>,
    );
    fireEvent.click(
      view.getByRole("button", { name: "Projectile animation: Pick from dialog" }),
    );
    fireEvent.click(await view.findByRole("button", { name: /^Fire/ }));
    await view.findByText("Flame Burst");
    fireEvent.click(view.getByRole("button", { name: "Folders" }));
    fireEvent.click(await view.findByRole("button", { name: /^Water/ }));
    expect(view.queryByText("Flame Burst")).toBeNull();
    expect(view.queryByText("No assets match the selected tags.")).toBeNull();
    expect(view.getByRole("status").textContent).toBe("Loading assets…");
    await act(async () => {
      secondFolder.resolve({
        data: [asset("wave", "Tidal Wave")],
        nextCursor: undefined,
      });
    });
    fireEvent.click(await view.findByText("Tidal Wave"));
    await waitFor(() =>
      expect(onEffectsChange).toHaveBeenLastCalledWith([
        expect.objectContaining({ projectileAnimation: "wave" }),
      ]),
    );
    expect(view.queryByRole("dialog")).toBeNull();
    queryClient.clear();
  });

  /** Exercise real picker rendering with the application query cache defaults. */
  const mountPagedPicker = (pendingPage?: ReturnType<typeof deferred<PickerPage>>) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const read = vi.fn(
      async (input: PickerInput, page: number): Promise<PickerPage> => {
        if (pendingPage && page === 1 && input.exactFolder === "Fire") {
          return pendingPage.promise;
        }
        const prefix = `${input.exactFolder}-${input.type}-${input.nameTokens.join("_") || "all"}-${page}`;
        return {
          data: Array.from({ length: input.limit }, (_, index) => ({
            id: `${prefix}-${index}`,
            name: `${prefix}-${index}`,
            type: input.type,
            url: "https://example.com/animation.png",
            hidden: page === 0 && index === 49,
          })),
          nextCursor: page < 2 ? page + 1 : undefined,
        };
      },
    );
    vi.spyOn(api.gameAsset.getAllFolders, "useQuery").mockReturnValue({
      data: [
        { folder: "Fire", count: 150 },
        { folder: "Water", count: 150 },
      ],
      isPending: false,
    } as never);
    vi.spyOn(api.gameAsset.getNameTags, "useQuery").mockReturnValue({
      data: { tags: ["Bright"] },
    } as never);
    vi.spyOn(api.gameAsset.getAll, "useQuery").mockImplementation(((
      input: PickerInput,
      options: Pick<
        UseQueryOptions<ReturnType<typeof packedAssetPage<PickerPage>>>,
        "enabled"
      >,
    ) =>
      useQuery({
        ...options,
        queryKey: ["picker-assets", input],
        queryFn: async () => packedAssetPage(await read(input, input.cursor)),
      })) as never);
    const onEffectsChange = vi.fn();
    const PickerForm = () => {
      const [effects, setEffects] = useState<ZodAllTags[]>([DamageTag.parse({})]);
      return (
        <EffectFormWrapper
          type="jutsu"
          idx={0}
          tag={effects[0]!}
          effects={effects}
          setEffects={(next) => {
            onEffectsChange(next);
            setEffects(next);
          }}
          availableTags={["damage"]}
          hideTagType
        />
      );
    };
    const view = render(
      <QueryClientProvider client={queryClient}>
        <PickerForm />
      </QueryClientProvider>,
    );
    return { view, read, queryClient, onEffectsChange };
  };

  type PickerInput = {
    cursor: number;
    limit: number;
    type: "ANIMATION" | "STATIC" | "SFX";
    exactFolder?: string;
    nameTokens: string[];
  };
  type PickerPage = {
    data: {
      id: string;
      name: string;
      type: PickerInput["type"];
      url: string;
      hidden: boolean;
    }[];
    nextCursor: number | undefined;
  };

  it("renders one asset page and reuses fetched pages when navigating back and forward", async () => {
    const { view, read, queryClient, onEffectsChange } = mountPagedPicker();
    fireEvent.click(
      view.getByRole("button", { name: "Projectile animation: Pick from dialog" }),
    );
    fireEvent.click(await view.findByRole("button", { name: /^Fire/ }));
    await view.findByText("Fire-ANIMATION-all-0-0");
    expect(view.getAllByText(/^Fire-ANIMATION-all-\d-\d+$/)).toHaveLength(49);
    expect(view.queryByText("Fire-ANIMATION-all-0-49")).toBeNull();
    expect(
      view.getByRole("button", { name: "Previous" }).hasAttribute("disabled"),
    ).toBe(true);
    const body = view.getByRole("navigation", { name: "Asset pages" }).parentElement!
      .parentElement!;
    body.scrollTop = 500;
    fireEvent.click(view.getByRole("button", { name: "Next" }));
    await view.findByText("Fire-ANIMATION-all-1-0");
    expect(body.scrollTop).toBe(0);
    expect(view.getAllByText(/^Fire-ANIMATION-all-\d-\d+$/)).toHaveLength(50);
    expect(view.queryByText("Fire-ANIMATION-all-0-0")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Next" }));
    await view.findByText("Fire-ANIMATION-all-2-0");
    expect(view.getAllByText(/^Fire-ANIMATION-all-\d-\d+$/)).toHaveLength(50);
    expect(view.getByRole("button", { name: "Next" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(read).toHaveBeenCalledTimes(3);
    fireEvent.click(view.getByRole("button", { name: "Previous" }));
    await view.findByText("Fire-ANIMATION-all-1-0");
    fireEvent.click(view.getByRole("button", { name: "Next" }));
    await view.findByText("Fire-ANIMATION-all-2-0");
    expect(read).toHaveBeenCalledTimes(3);
    fireEvent.click(view.getByText("Fire-ANIMATION-all-2-0"));
    await waitFor(() =>
      expect(onEffectsChange).toHaveBeenLastCalledWith([
        expect.objectContaining({ projectileAnimation: "Fire-ANIMATION-all-2-0" }),
      ]),
    );
    expect(view.queryByRole("dialog")).toBeNull();
    queryClient.clear();
  });

  it("resets the asset page for folders, tags, reopening and asset types", async () => {
    const { view, queryClient } = mountPagedPicker();
    const openPicker = async (field = "Projectile animation") => {
      fireEvent.click(view.getByRole("button", { name: `${field}: Pick from dialog` }));
      fireEvent.click(await view.findByRole("button", { name: /^Fire/ }));
    };
    const nextPage = async (name: string) => {
      fireEvent.click(view.getByRole("button", { name: "Next" }));
      await view.findByText(name);
    };
    const close = () =>
      fireEvent.click(view.getAllByRole("button", { name: "Close" })[0]!);
    await openPicker();
    await view.findByText("Fire-ANIMATION-all-0-0");
    await nextPage("Fire-ANIMATION-all-1-0");
    fireEvent.click(view.getByRole("button", { name: "Folders" }));
    fireEvent.click(await view.findByRole("button", { name: /^Water/ }));
    await view.findByText("Water-ANIMATION-all-0-0");
    expect(view.getByText("Page 1")).toBeTruthy();
    await nextPage("Water-ANIMATION-all-1-0");
    fireEvent.click(view.getByRole("button", { name: "Bright" }));
    await view.findByText("Water-ANIMATION-Bright-0-0");
    expect(view.getByText("Page 1")).toBeTruthy();
    await nextPage("Water-ANIMATION-Bright-1-0");
    close();
    await openPicker();
    await view.findByText("Fire-ANIMATION-all-0-0");
    expect(view.getByText("Page 1")).toBeTruthy();
    await nextPage("Fire-ANIMATION-all-1-0");
    close();
    await openPicker("Static asset path");
    await view.findByText("Fire-STATIC-all-0-0");
    expect(view.getByText("Page 1")).toBeTruthy();
    queryClient.clear();
  });

  it("does not advance a new folder when a pending page finishes", async () => {
    const pendingPage = deferred<PickerPage>();
    const { view, queryClient } = mountPagedPicker(pendingPage);
    fireEvent.click(
      view.getByRole("button", { name: "Projectile animation: Pick from dialog" }),
    );
    fireEvent.click(await view.findByRole("button", { name: /^Fire/ }));
    await view.findByText("Fire-ANIMATION-all-0-0");
    fireEvent.click(view.getByRole("button", { name: "Next" }));
    await view.findByText("Loading assets…");
    fireEvent.click(view.getByRole("button", { name: "Folders" }));
    fireEvent.click(await view.findByRole("button", { name: /^Water/ }));
    await view.findByText("Water-ANIMATION-all-0-0");
    await act(async () => pendingPage.resolve({ data: [], nextCursor: undefined }));
    expect(view.getByText("Page 1")).toBeTruthy();
    expect(view.getByText("Water-ANIMATION-all-0-0")).toBeTruthy();
    queryClient.clear();
  });

  it("offers retry and previous-page recovery when an asset page fails", async () => {
    const { view, read, queryClient } = mountPagedPicker();
    fireEvent.click(
      view.getByRole("button", { name: "Projectile animation: Pick from dialog" }),
    );
    fireEvent.click(await view.findByRole("button", { name: /^Fire/ }));
    await view.findByText("Fire-ANIMATION-all-0-0");
    read.mockRejectedValueOnce(new Error("Unavailable"));
    fireEvent.click(view.getByRole("button", { name: "Next" }));
    expect((await view.findByRole("alert")).textContent).toContain(
      "Assets could not be loaded. Please try again.",
    );
    expect(view.queryByText("No assets match the selected tags.")).toBeNull();
    expect(
      view.getByRole("button", { name: "Previous" }).hasAttribute("disabled"),
    ).toBe(false);
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    await view.findByText("Fire-ANIMATION-all-1-0");
    expect(view.queryByRole("alert")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Previous" }));
    await view.findByText("Fire-ANIMATION-all-0-0");
    queryClient.clear();
  });

  it("keeps linked reskin presentation editable while locking mechanics", () => {
    const tag = DamageTag.parse({});
    const view = render(
      <EffectFormWrapper
        type="jutsu"
        idx={0}
        tag={tag}
        effects={[tag]}
        setEffects={vi.fn()}
        availableTags={["damage"]}
        hideTagType
        editableFields={JUTSU_EFFECT_COSMETICS}
      />,
    );
    expect(labels(view.container)).toEqual(
      expect.arrayContaining([
        "Projectile animation",
        "Projectile size (0.25–3×; default 1×)",
        "Animation height (hexes; positive raises)",
        "Ground style",
        "Ground opacity",
        "Ground feather",
        "Primary appearance sound for this cast",
        "Primary disappearance sound for this cast",
      ]),
    );
    for (const field of ["Power", "Target", "Type"])
      expect(labels(view.container)).not.toContain(field);
  });

  it.each([
    [
      "damage",
      "jutsu",
      [
        "Type",
        "Static asset path",
        "Static animation",
        "Appear animation",
        "Disappear animation",
        "Projectile animation",
        "Animation scale (1–3×)",
        "Projectile size (0.25–3×; default 1×)",
        "Animation height (hexes; positive raises)",
        "Ground style",
        "Ground opacity",
        "Ground feather",
        "Appear sfx",
        "Disappear sfx",
        "Primary appearance sound for this cast",
        "Primary disappearance sound for this cast",
        "Instant (active on cast; duration starts next round)",
        "Rounds",
        "Power",
        "Power per level",
        "Target",
        "Friendly fire",
        "Calculation",
        "General types",
        "Elements",
        "Residual modifier",
        "Dmg modifier",
        "Allow bloodline damage increase",
        "Allow bloodline damage decrease",
        "Description",
      ],
    ],
    [
      "heal",
      "bloodline",
      [
        "Type",
        "Static asset path",
        "Static animation",
        "Appear animation",
        "Disappear animation",
        "Projectile animation",
        "Animation scale (1–3×)",
        "Projectile size (0.25–3×; default 1×)",
        "Animation height (hexes; positive raises)",
        "Ground style",
        "Ground opacity",
        "Ground feather",
        "Appear sfx",
        "Disappear sfx",
        "Primary appearance sound for this cast",
        "Primary disappearance sound for this cast",
        "Power",
        "Power per level",
        "Target",
        "Calculation",
        "Pools affected",
        "Description",
      ],
    ],
    [
      "noncombatgainskill",
      "item",
      [
        "Type",
        "Appear sfx",
        "Disappear sfx",
        "Skill Unlocked by Consumption",
        "Description",
      ],
    ],
    [
      "unlockrecipe",
      "item",
      ["Type", "Appear sfx", "Disappear sfx", "Crafting recipes", "Description"],
    ],
    [
      "noncombatquest",
      "item",
      ["Type", "Appear sfx", "Disappear sfx", "Special quest", "Description"],
    ],
    [
      "repair",
      "item",
      [
        "Type",
        "Appear sfx",
        "Disappear sfx",
        "Power",
        "Power per level",
        "Description",
      ],
    ],
    [
      "rollbloodline",
      "item",
      [
        "Type",
        "Appear sfx",
        "Disappear sfx",
        "Power",
        "Power per level",
        "Rank",
        "Description",
      ],
    ],
    [
      "rollsagemode",
      "item",
      [
        "Type",
        "Appear sfx",
        "Disappear sfx",
        "Power",
        "Power per level",
        "Description",
      ],
    ],
    [
      "removebloodline",
      "item",
      [
        "Type",
        "Appear sfx",
        "Disappear sfx",
        "Power",
        "Power per level",
        "Description",
      ],
    ],
    [
      "marriageslotincrease",
      "item",
      [
        "Type",
        "Appear sfx",
        "Disappear sfx",
        "Power",
        "Power per level",
        "Rank",
        "Description",
      ],
    ],
  ] as const)("shows the %s tag fields for a %s", (type, wrapper, expected) => {
    const tag = getTagSchema(type).parse({ type }) as ZodAllTags;
    const view = render(
      <EffectFormWrapper
        type={wrapper}
        idx={0}
        tag={tag}
        effects={[tag]}
        setEffects={vi.fn()}
        availableTags={[type]}
      />,
    );
    expect(labels(view.container)).toEqual([...expected]);
  });

  it("opts a D-rank mission goal into a separate outlaw crime target", async () => {
    const task = "d_missions_total";
    const objective = getObjectiveSchema(task).parse({ id: "orders", task, value: 2 });
    const Form = () => {
      const [objectives, setObjectives] = useState<AllObjectivesType[]>([objective]);
      return (
        <ObjectiveFormWrapper
          idx={0}
          quest={{ questType: "starter", consecutiveObjectives: true }}
          availableTags={[task]}
          objective={objectives[0]!}
          objectives={objectives}
          setObjectives={setObjectives}
        />
      );
    };
    const view = render(<Form />);
    const toggle = view.getByRole("switch", { name: /Let outlaws/ });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect("allowOutlawCrimes" in getObjectiveSchema("c_missions_total").shape).toBe(
      false,
    );
  });

  it("starts a protection draft with empty rosters that still block saving", async () => {
    const objective = getObjectiveSchema("start_battle").parse({
      id: "fight",
      task: "start_battle",
      opponentAIs: [{ ids: ["raider"] }],
    });
    const setObjectives = vi.fn();
    const view = render(
      <ObjectiveFormWrapper
        idx={0}
        quest={{ consecutiveObjectives: true }}
        availableTags={["start_battle", "protect_ally"]}
        objective={objective}
        objectives={[objective]}
        setObjectives={setObjectives}
      />,
    );
    fireEvent.click(view.getByRole("combobox", { name: "Task" }));
    fireEvent.click(await view.findByRole("option", { name: "protect_ally" }));
    const draft = setObjectives.mock.lastCall?.[0][0];
    expect(draft).toMatchObject({
      id: "fight",
      task: "protect_ally",
      victoryCondition: "Defeat all attackers",
      allyAIs: [],
      opponentAIs: [],
    });
    expect(getObjectiveSchema("protect_ally").safeParse(draft).success).toBe(false);
  });

  const renderProtection = () => {
    const objective = getObjectiveSchema("protect_ally").parse({
      id: "protect",
      task: "protect_ally",
      allyAIs: [{ ids: ["guide"] }],
      opponentAIs: [{ ids: ["raider"] }],
      victoryCondition: "Survive rounds",
    });
    const onChange = vi.fn();
    const ProtectionForm = () => {
      const [objectives, setObjectives] = useState<AllObjectivesType[]>([objective]);
      return (
        <ObjectiveFormWrapper
          idx={0}
          quest={{ consecutiveObjectives: true }}
          availableTags={["protect_ally"]}
          objective={objectives[0]!}
          objectives={objectives}
          setObjectives={(next) => {
            onChange(next);
            setObjectives(next);
          }}
        />
      );
    };
    return { view: render(<ProtectionForm />), objective, onChange };
  };

  it("names protection row controls and shows errors until the draft is corrected", async () => {
    vi.spyOn(api.profile.getAllAiNames, "useQuery").mockReturnValue({
      data: [{ userId: "raider", username: "Raider", level: 1 }] as never,
    });
    const { view } = renderProtection();
    fireEvent.click(view.getByRole("button", { name: "Add Wave" }));
    for (const [row, selection] of [
      ["Ally 1", "Select Entry"],
      ["Wave 1", "lvl 1: Raider"],
      ["Wave 2", "Select Entry"],
    ]) {
      expect(view.getByRole("button", { name: `${row} ${selection}` })).toBeTruthy();
      expect(
        view.getByRole("spinbutton", { name: `${row} copies per AI` }),
      ).toBeTruthy();
      expect(view.getByRole("button", { name: `Remove ${row}` })).toBeTruthy();
    }
    expect(await view.findByText(/Wave 2.*Choose an AI/)).toBeTruthy();
    const copies = view.getByRole("spinbutton", { name: "Wave 2 copies per AI" });
    for (const value of ["0", "1.5"]) {
      fireEvent.input(copies, { target: { value } });
      expect(await view.findByText(/Wave 2.*whole number/)).toBeTruthy();
      fireEvent.input(copies, { target: { value: "1" } });
      await waitFor(() => expect(view.queryByText(/whole number/)).toBeNull());
    }
    fireEvent.click(view.getByRole("button", { name: "Remove Wave 2" }));
    await waitFor(() => expect(view.queryByText(/Choose an AI/)).toBeNull());
  });

  it("repairs an invalid round count when switching to defeat all attackers", async () => {
    const { view, objective, onChange } = renderProtection();
    await setField(view, "survivalRounds", "0");
    const trigger = view
      .getByText("Victory condition")
      .closest("div")!
      .querySelector<HTMLElement>('[role="combobox"]')!;
    fireEvent.click(trigger);
    fireEvent.click(await view.findByRole("option", { name: "Defeat all attackers" }));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith([
        { ...objective, victoryCondition: "Defeat all attackers" },
      ]),
    );
    expect(view.queryByText("Rounds to survive")).toBeNull();
  });

  it.each([
    ["specific", true, false],
    ["from_list", false, true],
    ["random", false, false],
    ["user_village", false, false],
    ["current_sector", false, false],
    ["enemy_village", false, false],
  ] as const)(
    "shows location fields for the %s sector type",
    (sectorType, showsSector, showsSectorList) => {
      const objective = getObjectiveSchema("move_to_location").parse({
        id: "travel",
        task: "move_to_location",
        sectorType,
      });
      const view = render(
        <ObjectiveFormWrapper
          idx={0}
          quest={{ consecutiveObjectives: true }}
          availableTags={["move_to_location"]}
          objective={objective}
          objectives={[objective]}
          setObjectives={vi.fn()}
        />,
      );
      expect(labels(view.container).includes("sector")).toBe(showsSector);
      expect(labels(view.container).includes("sectorList")).toBe(showsSectorList);
      expect(labels(view.container)).toContain(String(FORM_LABEL_MAP.sectorType));
      expect(labels(view.container)).toContain(String(FORM_LABEL_MAP.locationType));
    },
  );

  it.each([
    ["defeat_opponents", ["Next Objective ID", "If fail, go to objective"]],
    ["reset_quest", ["Reset to specific objective"]],
  ] as const)(
    "offers every objective id in the %s objective links",
    async (task, links) => {
      const parsed = getObjectiveSchema(task).safeParse({ id: "fight", task });
      const objective = (
        parsed.success ? parsed.data : { id: "fight", task }
      ) as AllObjectivesType;
      const objectives = [
        objective,
        { ...objective, id: "retry" },
        { ...objective, id: "done" },
      ] as AllObjectivesType[];
      const view = render(
        <ObjectiveFormWrapper
          idx={0}
          quest={{ consecutiveObjectives: true }}
          availableTags={[task]}
          objective={objective}
          objectives={objectives}
          setObjectives={vi.fn()}
        />,
      );
      expect(
        labels(view.container).filter((label) =>
          /Objective ID|objective$/.test(label ?? ""),
        ),
      ).toEqual([...links]);
      for (const label of links) {
        const trigger = view
          .getByText(label)
          .closest("div")!
          .querySelector<HTMLElement>('[role="combobox"]')!;
        fireEvent.click(trigger);
        for (const id of ["fight", "retry", "done"])
          expect(await view.findByRole("option", { name: id })).toBeTruthy();
        fireEvent.click(trigger);
        await waitFor(() =>
          expect(view.queryByRole("option", { name: "retry" })).toBeNull(),
        );
      }
    },
  );
});

describe("MassEffectEditor save failures", () => {
  it("requires a public explanation before any bulk editor write", async () => {
    const view = renderWithoutChangeNote(
      <MassEffectEditor
        kind="jutsu"
        entries={[
          {
            id: "first",
            name: "First",
            effects: [DamageTag.parse({})],
            updatedAt: new Date(),
          },
        ]}
        selectedFields={["power"]}
        onPendingChange={pending}
      />,
    );
    fireEvent.input(view.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(view.getByRole("button", { name: "Save jutsu effects for First" }));
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain("Explain why"),
    );
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(view.getByLabelText("Public change note"), {
      target: { value: "Reduce burst damage for builds with limited counterplay." },
    });
    fireEvent.click(view.getByRole("button", { name: "Save jutsu effects for First" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      changeNote: "Reduce burst damage for builds with limited counterplay.",
    });
  });
  for (const kind of ["item", "jutsu", "bloodline"] as const) {
    it(`reports ${kind} save failures once and releases the pending state`, async () => {
      const mutation = vi.spyOn(update, "useMutation");
      const retryable = vi
        .spyOn(errorUtils, "isRetryableTrpcError")
        .mockImplementation((error) => error.message === "Network down");
      for (const failure of [
        new Error("Server rejected"),
        new Error("Network down"),
        "opaque",
      ]) {
        save.mockImplementationOnce(async () => {
          throw failure;
        });
      }
      const entries = [
        {
          id: "first",
          name: "First",
          effects: [DamageTag.parse({})],
          updatedAt: new Date(),
        },
      ];
      const view = render(
        <MassEffectEditor
          kind={kind}
          entries={entries}
          selectedFields={["power"]}
          onPendingChange={pending}
        />,
      );
      // Failed saves keep the draft, so each retry still has unsaved changes to send.
      fireEvent.input(view.getByRole("spinbutton"), { target: { value: "4" } });
      for (let attempt = 1; attempt <= 3; attempt++) {
        fireEvent.click(
          view.getByRole("button", { name: `Save ${kind} effects for First` }),
        );
        await waitFor(() => expect(save).toHaveBeenCalledTimes(attempt));
        await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
        await waitFor(() => expect(view.queryByRole("status")).toBeNull());
      }
      expect(
        (view.getByLabelText("Public change note") as HTMLTextAreaElement).value,
      ).toBe("Tune effect power so the affected builds retain counterplay.");
      expect(pending.mock.calls).toEqual([
        [true],
        [false],
        [true],
        [false],
        [true],
        [false],
      ]);
      // The global tRPC handler reports every failure except retryable transport errors.
      expect(mutation).toHaveBeenCalled();
      for (const [options] of mutation.mock.calls)
        expect(options?.meta).toEqual({ handlesTransportError: true });
      expect(toast.mock.calls).toEqual([
        [
          {
            success: false,
            message: `Could not confirm whether the ${kind} effects saved. Refresh before retrying.`,
          },
        ],
      ]);
      retryable.mockRestore();
    });
  }
});

const InstantEffectForm = ({ type }: { type: "jutsu" | "item" | "bloodline" }) => {
  const [effects, setEffects] = useState<ZodAllTags[]>([
    DamageTag.parse({ rounds: 3 }),
  ]);
  return (
    <>
      <EffectFormWrapper
        type={type}
        idx={0}
        tag={effects[0]!}
        effects={effects}
        setEffects={setEffects}
        availableTags={["damage"]}
      />
      <output data-testid="instant-value">
        {String(effects[0]?.instant ?? false)}
      </output>
    </>
  );
};

describe("instant effect editing", () => {
  withRadixBrowserGlobals();
  it("offers and persists the timing toggle only on Jutsu", async () => {
    const view = render(<InstantEffectForm type="jutsu" />);
    await act(async () => {});
    fireEvent.click(view.getByRole("switch", { name: /Instant/ }));
    await waitFor(() =>
      expect(view.getByTestId("instant-value").textContent).toBe("true"),
    );
    view.rerender(<InstantEffectForm type="item" />);
    expect(view.queryByRole("switch", { name: /Instant/ })).toBeNull();
    view.rerender(<InstantEffectForm type="bloodline" />);
    expect(view.queryByRole("switch", { name: /Instant/ })).toBeNull();
  });
});
