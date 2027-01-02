import { describe, expect, it, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { getUnchargedAvatarUserUpdate } from "@/deltas/avatar";
import { getInventoryQuantities } from "@/deltas/item";
import type { UserPatch, UserUpdateOptions } from "@/deltas/profile";
import {
  refreshQuestProgress,
  refreshQuestView,
} from "@/hooks/useQuestRewardCacheUpdate";
import { activeDungeonNotification } from "@/libs/dungeon";
import type { NavBarDropdownLink } from "@/libs/menus";
import type { UserWithRelations } from "@/server/api/routers/profile";
import {
  prepareQueryUpdate,
  type QueryCacheUpdate,
  updateQueryCache,
} from "@/utils/queryCache";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { deferred } from "../setup/deferred";

const key = [["profile", "getUser"], { type: "query" }];
const flows = [
  {
    file: "screens/blackmarket/BlackMarketScreen.tsx",
    procedure: "bloodline.pityRoll",
    patch: { bloodlineId: "new", bloodline: { id: "new" } },
    invalidations: 2,
  },
  ...["purchaseBloodline", "removeBloodline", "roll"].map((procedure) => ({
    file: "layout/Bloodline.tsx",
    procedure: `bloodline.${procedure}`,
    patch: { bloodlineId: "new", bloodline: { id: "new" } },
    invalidations: 1,
  })),
  {
    file: "layout/profileEdit/SwapBloodline.tsx",
    procedure: "bloodline.swapBloodline",
    patch: { bloodlineId: "new", bloodline: { id: "new" }, reputationPoints: 10 },
    invalidations: 2,
  },
  {
    file: "layout/profileEdit/SwapBloodline.tsx",
    procedure: "bloodline.swapDiamondBloodline",
    patch: { bloodlineId: "new", bloodline: { id: "new" } },
    invalidations: 2,
  },
  {
    file: "layout/profileEdit/ManagementCommands.tsx",
    procedure: "staff.unequipAllGear",
    patch: { items: [], maxEnergy: 100 },
  },
  {
    file: "layout/profileEdit/ManagementCommands.tsx",
    procedure: "staff.unequipAllJutsus",
    patch: { loadout: { jutsuIds: [] } },
  },
  {
    file: "layout/profileEdit/ResetStats.tsx",
    procedure: "blackmarket.updateStats",
    patch: { offence: 100, defence: 100 },
    invalidations: 0,
  },
  {
    file: "layout/profileEdit/ResetSkills.tsx",
    procedure: "skillTree.resetSkillPoints",
    patch: {
      userSkills: [],
      monthlySkillResets: { month: "2026-10", count: 1 },
      maxEnergy: 100,
      effectiveMasteries: {},
    },
    invalidations: 0,
  },
  {
    file: "layout/clan/ClanInfo.tsx",
    procedure: "clan.editClanColor",
    patch: { village: { id: "home", hexColor: "#123456" } },
    invalidations: 0,
  },
  {
    file: "layout/profileEdit/ManagementCommands.tsx",
    procedure: "skillTree.resetAllUsersSkillPoints",
    patch: { userSkills: [], skillPoints: 12 },
  },
  {
    file: "screens/adminbuilding/AdministrationBuildingScreen.tsx",
    procedure: "quests.startQuest",
    patch: { userQuests: [], questData: [] },
  },
  {
    file: "layout/RaidBrowser.tsx",
    procedure: "raids.claimDamageReward",
    patch: { reputationPoints: 10 },
    invalidations: 2,
  },
  {
    file: "layout/clan/ClanInfo.tsx",
    procedure: "clan.upgradeHideoutToStronghold",
    patch: { village: { id: "home", type: "STRONGHOLD" } },
    invalidations: 0,
  },
  {
    file: "layout/OccupationCrafting.tsx",
    procedure: "occupation.cancelQueuedCraft",
    patch: { queue: [] },
    invalidations: 2,
  },
  {
    file: "screens/dungeon/DungeonScreen.tsx",
    procedure: "coop.dungeon.act",
    patch: { status: "BATTLE" },
    invalidations: 2,
  },
  {
    file: "screens/territory-war/TerritoryWarScreen.tsx",
    procedure: "territoryWar.startBattle",
    patch: { status: "QUEUED" },
  },
];

/** Execute profile mutation callbacks against a warmed cache and captured revision. */
const NPC_SECTOR = 724;
const inventoryKey = ["inventory"];
const choicesKey = ["choices"];
const tickets = [{ id: "stack", itemId: "ticket", quantity: 3 }];

const setup = (file: string, procedure: string) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const profile = {
    userData: {
      userId: "actor",
      status: "AWAKE",
      pveFights: 7,
      curHealth: 321,
      curChakra: 222,
      curStamina: 111,
      curEnergy: 37,
      money: 100,
      reputationPoints: 30,
      bloodlineId: null,
      bloodline: null,
      villageId: "home",
      village: { id: "home", type: "HIDEOUT" },
      items: [{ id: "gear" }],
      loadout: { jutsuIds: ["jutsu"] },
      userSkills: [{ id: "skill" }],
      skillPoints: 0,
      maxEnergy: 200,
    } as unknown as NonNullable<UserWithRelations>,
    achievementProgress: [{ questId: "preserved" }],
    notifications: [] as NavBarDropdownLink[],
  };
  client.setQueryData(key, profile);
  const getUser = vi.fn(async () => profile);
  const observer = new QueryObserver(client, {
    queryKey: key,
    queryFn: getUser,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  const invalidate = vi.fn(async () => undefined);
  const cancel = vi.fn(async () => undefined);
  const leaf = { invalidate, cancel };
  const cancelSwapInfo = vi.fn(async () => undefined);
  const utils = {
    bloodline: {
      getItemRolls: leaf,
      getSwapInfo: { invalidate, cancel: cancelSwapInfo },
    },
    bloodright: { get: leaf },
    item: { getUserItems: leaf },
    jutsu: { getUserJutsus: leaf },
    skillTree: { getUserSkills: leaf },
    quests: {
      allianceBuilding: leaf,
      getQuestHistory: leaf,
      getPendingRewardChoices: {
        cancel: () => client.cancelQueries({ queryKey: choicesKey }),
        invalidate: () => client.invalidateQueries({ queryKey: choicesKey }),
      },
    },
    occupation: { getCraftingQueue: leaf },
    raids: { getRaidDetails: leaf, getUserRaidQueue: leaf },
    shrine: { getShrineBattles: leaf },
    clan: { getClanBattles: leaf },
    hunting: { getBoard: leaf, getSession: leaf, getTrails: leaf },
    combat: { getBattle: leaf },
    avatar: { getHistoricalAvatars: leaf },
    travel: { getSectorData: leaf },
    profile: {
      getDashboard: leaf,
      getUser: { invalidate: () => client.invalidateQueries({ queryKey: key }) },
    },
    territoryWar: { invalidate },
  };
  const updateUser = vi.fn((patch: UserPatch | undefined, options: UserUpdateOptions) =>
    updateUserCache(client, key, patch, options),
  );
  const updateInventory = vi.fn(
    (
      update: QueryCacheUpdate<typeof tickets> | undefined,
      revision: number | undefined,
    ) => updateQueryCache(client, inventoryKey, update, { revision }),
  );
  const source = readFileSync(join(import.meta.dirname, "../../src", file), "utf8");
  const call = source.indexOf(`api.${procedure}.useMutation(`);
  const optionsStart = source.indexOf("{", call);
  const indent = source
    .slice(source.lastIndexOf("\n", optionsStart) + 1, optionsStart)
    .match(/^\s*/)?.[0];
  const callbacks = source
    .slice(call)
    .match(
      new RegExp(`useMutation\\(\\s*(\\{[\\s\\S]*?\\n${indent}\\}),?\\s*\\);`),
    )?.[1];
  if (!callbacks) throw new Error(`${procedure} callbacks were not found in ${file}`);
  const shared =
    procedure === "coop.dungeon.act"
      ? source.slice(
          source.indexOf("  const prepareUpdate ="),
          source.indexOf("  const state ="),
        ) +
        source.slice(
          source.indexOf("  const refresh ="),
          source.indexOf("  const create ="),
        )
      : procedure === "territoryWar.startBattle"
        ? source.slice(
            source.indexOf("  const onSuccess ="),
            source.indexOf("  const create ="),
          )
        : procedure === "shrine.initiateShrineBattle"
          ? source.slice(
              source.indexOf("  const applyLobbyResult ="),
              source.indexOf("  // Mutations"),
            )
          : "";
  const transpiler = new (require("bun").Transpiler)({ loader: "tsx" }) as {
    transformSync(source: string): string;
  };
  const factory = transpiler.transformSync(
    `function callbackOptions() { ${shared} return (${callbacks}); }`,
  );
  // Execute the production callbacks with the real cache merger, matching userItemsRefresh.test.ts.
  const options = new Function(
    "utils",
    "util",
    "prepareUserUpdate",
    "updateUser",
    "showMutationToast",
    "setIsOpen",
    "showRewardToast",
    "recoverUser",
    "state",
    "setMessage",
    "setAbandonId",
    "form",
    "pushToCombat",
    "router",
    "board",
    "onStarted",
    "setNpcDialog",
    "openRewardChoice",
    "available",
    "activeDungeonNotification",
    "showActionReadinessToast",
    "prepareCombatEntry",
    "loadBattle",
    "props",
    "invalidateStock",
    "actionFeedback",
    "sector",
    "invalidateInventory",
    "prepareInventoryUpdate",
    "updateInventory",
    "getInventoryQuantities",
    "refreshQuestProgress",
    "refreshQuestView",
    "skillCache",
    "showOverworldInteractionToast",
    "handleError",
    `${factory}\nreturn callbackOptions();`,
  )(
    utils,
    utils,
    () => prepareUserUpdate(client, key),
    updateUser,
    vi.fn(),
    vi.fn(),
    vi.fn(),
    vi.fn(),
    {
      refetch: async () => {
        await invalidate();
        return {
          data: {
            userPatch: {},
            users: [],
            members: [{ runId: "squad", userId: "actor", activeUserId: "actor" }],
          },
          isError: false,
        };
      },
    },
    vi.fn(),
    vi.fn(),
    { reset: vi.fn() },
    vi.fn(),
    { push: vi.fn() },
    { refetch: invalidate },
    undefined,
    vi.fn(),
    vi.fn(),
    {
      refetch: invalidate,
      prepareAvailabilityUpdate: () => undefined,
      refreshAvailability: invalidate,
    },
    activeDungeonNotification,
    vi.fn(),
    vi.fn(),
    vi.fn(),
    { refetch: vi.fn() },
    invalidate,
    { report: vi.fn() },
    NPC_SECTOR,
    invalidate,
    () => prepareQueryUpdate(client, inventoryKey),
    updateInventory,
    getInventoryQuantities,
    refreshQuestProgress,
    refreshQuestView,
    { prepareReset: vi.fn(), updateReset: vi.fn(), recoverReset: invalidate },
    vi.fn(),
    vi.fn(),
  ) as {
    onMutate: () => unknown;
    onSuccess: (data: unknown, input: unknown, snapshot: unknown) => Promise<void>;
  };
  return {
    client,
    getUser,
    invalidate,
    cancel,
    cancelSwapInfo,
    updateUser,
    updateInventory,
    options,
    profile,
    value: () => client.getQueryData<typeof profile>(key),
    close: () => {
      unsubscribe();
      client.clear();
    },
  };
};

describe.each(flows)(
  "$procedure profile updates",
  ({ file, procedure, patch, invalidations = 1 }) => {
    it("applies a normal patch-only success without fetching the observed profile", async () => {
      const test = setup(file, procedure);
      try {
        await test.options.onSuccess(
          { success: true, userPatch: patch, userDelta: {}, achievementProgress: [] },
          {},
          test.options.onMutate(),
        );
        await test.updateUser.mock.results[0]?.value;
        expect(test.value()?.userData).toMatchObject({ ...patch, money: 100 });
        expect(test.getUser).not.toHaveBeenCalled();
        expect(test.invalidate).toHaveBeenCalledTimes(invalidations);
        expect(test.updateUser).toHaveBeenCalledTimes(1);
        if (procedure === "bloodline.swapDiamondBloodline")
          expect(test.cancelSwapInfo).toHaveBeenCalledTimes(1);
        if (
          procedure.startsWith("bloodline.") ||
          procedure === "skillTree.resetAllUsersSkillPoints" ||
          procedure === "quests.startQuest"
        )
          expect(test.value()?.achievementProgress).toEqual([]);
      } finally {
        test.close();
      }
    });

    it("keeps an authoritative empty patch local", async () => {
      const test = setup(file, procedure);
      try {
        await test.options.onSuccess(
          { success: true, userPatch: {}, userDelta: {} },
          {},
          test.options.onMutate(),
        );
        await test.updateUser.mock.results[0]?.value;
        expect(test.value()?.userData).toEqual(test.profile.userData);
        expect(test.getUser).not.toHaveBeenCalled();
        expect(test.invalidate).toHaveBeenCalledTimes(invalidations);
      } finally {
        test.close();
      }
    });

    it("fetches the profile when a successful response cannot supply a patch", async () => {
      const test = setup(file, procedure);
      try {
        await test.options.onSuccess({ success: true }, {}, test.options.onMutate());
        await test.updateUser.mock.results[0]?.value;
        expect(test.getUser).toHaveBeenCalledTimes(1);
        expect(test.invalidate).toHaveBeenCalledTimes(invalidations);
      } finally {
        test.close();
      }
    });

    it("reconciles a patch arriving after another profile revision", async () => {
      const test = setup(file, procedure);
      try {
        const revision = test.options.onMutate();
        test.client.setQueryData(key, {
          ...test.profile,
          userData: { ...test.profile.userData, money: 90 },
        });
        await test.options.onSuccess(
          { success: true, userPatch: patch, userDelta: {} },
          {},
          revision,
        );
        await test.updateUser.mock.results[0]?.value;
        expect(test.getUser).toHaveBeenCalledTimes(1);
        expect(test.invalidate).toHaveBeenCalledTimes(invalidations);
      } finally {
        test.close();
      }
    });
  },
);

describe("generated avatar profile recovery", () => {
  const refund = {
    success: false,
    message: "Failed to create avatar",
    ...getUnchargedAvatarUserUpdate(),
  };

  it("keeps a refunded generation local when the profile is unchanged", async () => {
    const test = setup("layout/profileEdit/AvatarSettings.tsx", "avatar.createAvatar");
    try {
      await test.options.onSuccess(refund, undefined, test.options.onMutate());
      expect(test.updateUser).toHaveBeenCalledWith(refund, {
        revision: expect.any(Number),
      });
      expect(test.getUser).not.toHaveBeenCalled();
      expect(test.value()).toEqual(test.profile);
      expect(test.invalidate).not.toHaveBeenCalled();
    } finally {
      test.close();
    }
  });

  it("restores the last point when a profile read saw the temporary debit", async () => {
    const test = setup("layout/profileEdit/AvatarSettings.tsx", "avatar.createAvatar");
    try {
      const refunded = {
        ...test.profile,
        userData: { ...test.profile.userData, reputationPoints: 1 },
      };
      test.client.setQueryData(key, refunded);
      test.getUser.mockResolvedValue(refunded);
      const revision = test.options.onMutate();
      test.client.setQueryData(key, {
        ...test.profile,
        userData: { ...test.profile.userData, reputationPoints: 0 },
      });
      await test.options.onSuccess(refund, undefined, revision);
      expect(test.value()?.userData.reputationPoints).toBe(1);
      expect(test.getUser).toHaveBeenCalledTimes(1);
    } finally {
      test.close();
    }
  });

  it("recovers a rejected guarded debit without confirmed profile state", async () => {
    const test = setup("layout/profileEdit/AvatarSettings.tsx", "avatar.createAvatar");
    const changed = {
      ...test.profile,
      userData: { ...test.profile.userData, reputationPoints: 0 },
    };
    test.getUser.mockResolvedValue(changed);
    try {
      await test.options.onSuccess(
        { success: false, message: "Failed to upload avatar" },
        undefined,
        test.options.onMutate(),
      );
      expect(test.getUser).toHaveBeenCalledTimes(1);
      expect(test.value()?.userData.reputationPoints).toBe(0);
    } finally {
      test.close();
    }
  });

  it("applies the avatar pair and confirmed debit without fetching the profile", async () => {
    const test = setup("layout/profileEdit/AvatarSettings.tsx", "avatar.createAvatar");
    try {
      await test.options.onSuccess(
        {
          success: true,
          userPatch: { avatar: "/generated.webp", avatarLight: null },
          userDelta: { reputationPoints: -1 },
        },
        undefined,
        test.options.onMutate(),
      );
      expect(test.value()?.userData).toMatchObject({
        avatar: "/generated.webp",
        avatarLight: null,
        reputationPoints: 29,
      });
      expect(test.invalidate).toHaveBeenCalledTimes(1);
      expect(test.getUser).not.toHaveBeenCalled();
    } finally {
      test.close();
    }
  });

  it("recovers a generated avatar response arriving after another profile revision", async () => {
    const test = setup("layout/profileEdit/AvatarSettings.tsx", "avatar.createAvatar");
    try {
      const revision = test.options.onMutate();
      test.client.setQueryData(key, {
        ...test.profile,
        userData: { ...test.profile.userData, reputationPoints: 20 },
      });
      await test.options.onSuccess(
        {
          success: true,
          userPatch: { avatar: "/generated.webp", avatarLight: null },
          userDelta: { reputationPoints: -1 },
        },
        undefined,
        revision,
      );
      expect(test.getUser).toHaveBeenCalledTimes(1);
    } finally {
      test.close();
    }
  });
});

describe.each(
  flows.filter(({ procedure }) =>
    [
      "quests.startQuest",
      "bloodline.swapBloodline",
      "raids.claimDamageReward",
      "coop.dungeon.act",
      "territoryWar.startBattle",
    ].includes(procedure),
  ),
)("$procedure rejected profile updates", ({ file, procedure }) => {
  it("recovers settlement committed before a rejection without a patch", async () => {
    const test = setup(file, procedure);
    const settled = {
      ...test.profile,
      userData: { ...test.profile.userData, cookingExperience: 23, cookingJobs: [] },
    };
    test.getUser.mockResolvedValue(settled);
    try {
      await test.options.onSuccess(
        { success: false, message: "Action no longer available" },
        undefined,
        test.options.onMutate(),
      );
      await test.updateUser.mock.results[0]?.value;
      expect(test.updateUser).toHaveBeenCalledTimes(1);
      expect(test.getUser).toHaveBeenCalledTimes(1);
      expect(test.value()?.userData).toMatchObject({
        cookingExperience: 23,
        cookingJobs: [],
      });
    } finally {
      test.close();
    }
  });
});

const admissionFlows = [
  { file: "hooks/useHuntingActions.ts", procedure: "hunting.start" },
  { file: "screens/dungeon/DungeonScreen.tsx", procedure: "coop.dungeon.act" },
  { file: "layout/ShrineBattleLobby.tsx", procedure: "shrine.initiateShrineBattle" },
  { file: "hooks/quest.ts", procedure: "quests.retryBattle" },
  { file: "layout/Sector.tsx", procedure: "overworldAi.interactWithOverworldAi" },
  { file: "layout/RaidBrowser.tsx", procedure: "raids.startRaidBattle" },
  { file: "layout/clan/ClanBattles.tsx", procedure: "clan.initiateClanBattle" },
  {
    file: "screens/territory-war/TerritoryWarScreen.tsx",
    procedure: "territoryWar.startBattle",
  },
];

describe("overworld NPC interaction end", () => {
  it.each(["grant", "reply", "replay"] as const)(
    "reconciles an activity-only wake-up after a confirmed NPC %s",
    async (interaction) => {
      const test = setup("layout/Sector.tsx", "overworldAi.interactWithOverworldAi");
      try {
        test.client.setQueryData(key, {
          ...test.profile,
          userData: {
            ...test.profile.userData,
            status: "ASLEEP",
            activeNpcQuestId: null,
          },
        });
        test.getUser.mockResolvedValue({
          ...test.profile,
          userData: { ...test.profile.userData, activeNpcQuestId: "quest" },
        });
        const revision = prepareUserUpdate(test.client, key);
        await test.options.onSuccess(
          {
            success: true,
            grantedQuestId: interaction === "grant" ? "quest" : undefined,
            dialog: { objectiveId: "greet" },
            userRecovery: { userId: "actor", activity: { status: "AWAKE" } },
          },
          interaction === "reply" ? { dialogContentId: "answer" } : {},
          test.options.onMutate(),
        );
        const replay = interaction === "replay";
        expect(test.getUser).toHaveBeenCalledTimes(replay ? 0 : 1);
        expect(test.value()?.userData).toMatchObject({
          status: "AWAKE",
          activeNpcQuestId: replay ? null : "quest",
        });
        if (!replay)
          expect(test.updateUser).toHaveBeenLastCalledWith(undefined, { revision });
      } finally {
        test.close();
      }
    },
  );

  it("applies a giver's entry charge while opening the dialog and leaves a replay alone", async () => {
    const test = setup("layout/Sector.tsx", "overworldAi.interactWithOverworldAi");
    try {
      test.client.setQueryData(inventoryKey, tickets);
      const dialog = { objectiveId: "greet", logbookQuestId: "quest" };
      await test.options.onSuccess(
        {
          success: true,
          userPatch: { activeNpcQuestId: "quest" },
          grantedQuestId: "quest",
          dialog,
          inventoryChanges: [
            { id: "stack", itemId: "ticket", beforeQuantity: 3, quantity: 1 },
          ],
        },
        {},
        test.options.onMutate(),
      );
      expect(test.client.getQueryData(inventoryKey)).toEqual([
        { id: "stack", itemId: "ticket", quantity: 1 },
      ]);
      expect(test.getUser).not.toHaveBeenCalled();
      expect(test.cancel).toHaveBeenCalledTimes(2);
      expect(test.invalidate).toHaveBeenCalledTimes(3);
      expect(test.invalidate).toHaveBeenCalledWith({ sector: NPC_SECTOR });
      await test.options.onSuccess(
        { success: true, userPatch: {}, dialog },
        {},
        test.options.onMutate(),
      );
      expect(test.updateInventory).toHaveBeenCalledTimes(1);
      expect(test.invalidate).toHaveBeenCalledTimes(3);
    } finally {
      test.close();
    }
  });

  it("refreshes inventory when a giver replay settles items without a new grant", async () => {
    const test = setup("layout/Sector.tsx", "overworldAi.interactWithOverworldAi");
    try {
      test.client.setQueryData(inventoryKey, tickets);
      await test.options.onSuccess(
        {
          success: true,
          dialog: { objectiveId: "greet", logbookQuestId: "quest" },
          itemsChanged: true,
        },
        {},
        test.options.onMutate(),
      );
      await test.updateInventory.mock.results[0]?.value;
      expect(test.client.getQueryState(inventoryKey)?.isInvalidated).toBe(true);
      expect(test.invalidate).not.toHaveBeenCalled();
    } finally {
      test.close();
    }
  });

  it("recovers inventory and pending reward choices after a lost NPC interaction", async () => {
    const test = setup("layout/Sector.tsx", "overworldAi.interactWithOverworldAi");
    const offer = { choiceId: "offer" };
    const pending = deferred<(typeof offer)[]>();
    const readChoices = vi.fn(async () => [offer]);
    readChoices.mockImplementationOnce(() => pending.promise);
    const stop = new QueryObserver(test.client, {
      queryKey: choicesKey,
      queryFn: readChoices,
    }).subscribe(() => {});
    try {
      test.client.setQueryData(inventoryKey, tickets);
      expect(readChoices).toHaveBeenCalledTimes(1);
      const reportError = vi.fn();
      test.client.setDefaultOptions({ mutations: { onError: reportError } });
      const grant = test.client.getMutationCache().build(test.client, {
        ...test.options,
        mutationFn: async () => {
          throw new Error("lost response");
        },
      });
      await expect(grant.execute({})).rejects.toThrow("lost response");
      expect(reportError).toHaveBeenCalledTimes(1);
      pending.resolve([]);
      expect(readChoices).toHaveBeenCalledTimes(2);
      expect(test.client.getQueryData(choicesKey)).toEqual([offer]);
      await test.updateInventory.mock.results[0]?.value;
      await test.updateUser.mock.results[0]?.value;
      expect(test.client.getQueryState(inventoryKey)?.isInvalidated).toBe(true);
      expect(test.getUser).toHaveBeenCalledTimes(1);
      expect(test.cancel).toHaveBeenCalledTimes(2);
      expect(test.invalidate).toHaveBeenCalledTimes(3);
      expect(test.invalidate).toHaveBeenCalledWith({ sector: NPC_SECTOR });
    } finally {
      stop();
      test.close();
    }
  });

  it("releases the NPC controls before its sector read, which covers only that sector", async () => {
    const test = setup("layout/Sector.tsx", "overworldAi.interactWithOverworldAi");
    try {
      // Reads that never settle show whether the mutation waits for them.
      test.invalidate.mockImplementation(() => new Promise<undefined>(() => {}));
      const settled = await Promise.race([
        test.options
          .onSuccess(
            { success: true, message: "Interaction complete", userPatch: {} },
            { placementId: "npc", positionVersion: 0, copy: 0 },
            test.options.onMutate(),
          )
          .then(() => "released"),
        new Promise((resolve) => setTimeout(() => resolve("locked"), 50)),
      ]);
      expect(settled).toBe("released");
      expect(test.invalidate).toHaveBeenCalledWith({ sector: NPC_SECTOR });
    } finally {
      test.close();
    }
  });
});

describe.each(admissionFlows)("$procedure admission deltas", ({ file, procedure }) => {
  it("applies the actor's fight increment and raw pools together without a profile read", async () => {
    const test = setup(file, procedure);
    try {
      const userPatch = { status: "BATTLE", battleId: "admission" };
      await test.options.onSuccess(
        {
          success: true,
          battleId: "admission",
          userPatch,
          userDelta: { pveFights: 1 },
        },
        {},
        test.options.onMutate(),
      );
      await test.updateUser.mock.results[0]?.value;
      expect(test.value()?.userData).toMatchObject({
        ...userPatch,
        pveFights: 8,
        curHealth: 321,
        curChakra: 222,
        curStamina: 111,
        curEnergy: 37,
      });
      expect(test.getUser).not.toHaveBeenCalled();
      expect(test.updateUser).toHaveBeenCalledTimes(1);
    } finally {
      test.close();
    }
  });

  it("reconciles an admission that withholds both patch and delta", async () => {
    const test = setup(file, procedure);
    const settled = {
      ...test.profile,
      userData: {
        ...test.profile.userData,
        status: "BATTLE" as const,
        battleId: "admission",
        pveFights: 8,
      },
    };
    test.getUser.mockResolvedValue(settled);
    try {
      await test.options.onSuccess(
        {
          success: true,
          battleId: "admission",
          userPatch: undefined,
          userDelta: undefined,
        },
        {},
        test.options.onMutate(),
      );
      await test.updateUser.mock.results[0]?.value;
      expect(test.value()?.userData).toMatchObject({ status: "BATTLE", pveFights: 8 });
      expect(test.getUser).toHaveBeenCalledTimes(1);
      expect(test.updateUser).toHaveBeenCalledTimes(1);
    } finally {
      test.close();
    }
  });
});

it("keeps a known patch-only dungeon party change local when no delta is returned", async () => {
  const test = setup("screens/dungeon/DungeonScreen.tsx", "coop.dungeon.act");
  try {
    await test.options.onSuccess(
      { success: true, userPatch: {} },
      {},
      test.options.onMutate(),
    );
    await test.updateUser.mock.results[0]?.value;
    expect(test.getUser).not.toHaveBeenCalled();
    expect(test.value()?.userData).toEqual(test.profile.userData);
  } finally {
    test.close();
  }
});

it("adds confirmed dungeon navigation once without replaying consumed feedback", async () => {
  const test = setup("screens/dungeon/DungeonScreen.tsx", "coop.dungeon.act");
  const unrelated: NavBarDropdownLink = { href: "/inbox", name: "Mail", color: "blue" };
  test.client.setQueryData(key, {
    ...test.profile,
    notifications: [
      unrelated,
      activeDungeonNotification,
      activeDungeonNotification,
      { href: "/news", name: "Consumed feedback", color: "toast" },
    ],
  });
  try {
    await test.options.onSuccess(
      { success: true, userPatch: { status: "QUEUED", activeDungeonRunId: "squad" } },
      { action: "accept" },
      test.options.onMutate(),
    );
    await test.updateUser.mock.results[0]?.value;
    expect(test.value()?.userData).toMatchObject({ status: "QUEUED", money: 100 });
    expect(test.value()?.notifications).toEqual([unrelated, activeDungeonNotification]);
    expect(test.getUser).not.toHaveBeenCalled();
    expect(test.invalidate).toHaveBeenCalledTimes(2);
    expect(test.updateUser).toHaveBeenCalledTimes(1);
  } finally {
    test.close();
  }
});

it("keeps a known no-battle retry projection local when no delta is returned", async () => {
  const test = setup("hooks/quest.ts", "quests.retryBattle");
  try {
    await test.options.onSuccess(
      { success: true, userPatch: {} },
      {},
      test.options.onMutate(),
    );
    await test.updateUser.mock.results[0]?.value;
    expect(test.getUser).not.toHaveBeenCalled();
    expect(test.value()?.userData).toEqual(test.profile.userData);
  } finally {
    test.close();
  }
});
