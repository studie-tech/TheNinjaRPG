import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { getDefaultStore } from "jotai";
import { createRef, type ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import * as combatHooks from "@/hooks/combat";
import * as gameScene from "@/hooks/game-scene";
import * as navigation from "@/hooks/navigation";
import * as tutorialHooks from "@/hooks/tutorial";
import * as battleHotkeys from "@/hooks/useBattleHotkeys";
import * as combatInspection from "@/hooks/useCombatInspection";
import * as inventoryCache from "@/hooks/useInventoryCacheUpdate";
import * as consumptionCache from "@/hooks/useItemConsumptionCacheUpdate";
import * as pageActive from "@/hooks/usePageActive";
import * as sectorCache from "@/hooks/useSectorCacheUpdate";
import { WorldStageContext } from "@/hooks/useWorldStage";
import * as battleFocus from "@/layout/BattleFocusView";
import Combat, { type CombatHandle } from "@/layout/Combat";
import * as combatActions from "@/layout/CombatActions";
import * as combatResourceBars from "@/layout/CombatResourceBars";
import * as combatRewards from "@/layout/CombatRewards";
import * as countdown from "@/layout/Countdown";
import * as dayNight from "@/layout/DayNightIndicator";
import * as huntingBoard from "@/layout/HuntingBoard";
import * as image from "@/layout/Image";
import * as itemLoadout from "@/layout/ItemLoadoutSelector";
import * as jutsuLoadout from "@/layout/JutsuLoadoutSelector";
import * as logbook from "@/layout/Logbook";
import { guidedLessonAtom } from "@/layout/tutorial/guidedLesson";
import * as combatSettings from "@/layout/UserCombatSettings";
import { AWAY_TAKEOVER_SECONDS } from "@/libs/combat/constants";
import { maskBattle } from "@/libs/combat/masking";
import type {
  BattleState,
  CombatAction,
  CombatResult,
  ReturnedBattle,
} from "@/libs/combat/types";
import { createHexGrid } from "@/libs/hexgrid";
import * as combatScene from "@/libs/rendering/world3d/combat";
import * as toast from "@/libs/toast";
import * as tutorialLib from "@/libs/tutorial";
import * as tutorialSteps from "@/libs/tutorialSteps";
import {
  combatActionIdAtom,
  combatHeldResultAtom,
  combatPendingActionAtom,
  combatPresentedBattleAtom,
  combatPresentedLogVersionAtom,
  combatResultHealingAtom,
  userBattleAtom,
} from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import {
  makeBattleUserItem,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
  makeTag,
  makeUser,
} from "../setup/combat";
import { CombatPage } from "../setup/combatPage";
import { deferred } from "../setup/deferred";
import { mockUserContextValue } from "../setup/userContext";

type Profile = {
  userId: string;
  username: string;
  role: string;
  status: "AWAKE" | "BATTLE";
  battleId?: string;
  tutorialOn: boolean;
  tutorialStep: number;
  isOutlaw: boolean;
  userQuests: unknown[];
};
type Response = { success: boolean; message: string; battle?: ReturnedBattle };

const state = {
  profile: undefined as unknown as Profile,
  currentStep: undefined as tutorialSteps.TutorialStepConfig | undefined,
  push: vi.fn(),
  nextStep: vi.fn(async (_step?: string) => {}),
  completeAction: vi.fn(async (_trigger: string) => {}),
  invalidateBattle: vi.fn(async () => {}),
  fetchProfile: vi.fn(async () => ({
    userData: { tutorialOn: true, tutorialStep: 9, status: "AWAKE" },
  })),
  ready: vi.fn(
    async (_input: { battleId: string }): Promise<Response> => ({
      success: false,
      message: "",
    }),
  ),
  loadout: vi.fn(
    async (_input: object): Promise<Response> => ({ success: false, message: "" }),
  ),
  performOptions: undefined as unknown as {
    onSuccess: (data: object, input: object, context: object) => Promise<void>;
  },
  perform: vi.fn(),
  updateUser: vi.fn(async () => true),
  consume: vi.fn(),
  presenting: false,
  publishBattle: vi.fn(),
  setBattleState: vi.fn(),
  rewards: vi.fn(),
};
const spies: { mockRestore: () => void }[] = [];
let toasts: ReturnType<typeof vi.fn>;
const clients: QueryClient[] = [];

const stub = <T extends object>(module: T, name: keyof T, implementation: unknown) => {
  spies.push(
    vi
      .spyOn(module, name as never)
      .mockImplementation(implementation as never) as never,
  );
};

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  for (const fn of [
    state.push,
    state.nextStep,
    state.completeAction,
    state.invalidateBattle,
    state.fetchProfile,
    state.ready,
    state.loadout,
    state.perform,
    state.updateUser,
    state.consume,
    state.publishBattle,
    state.setBattleState,
    state.rewards,
  ])
    fn.mockClear();
  state.presenting = false;
  document.body.style.cursor = "default";
  state.currentStep = undefined;
  state.profile = {
    userId: "player",
    username: "player",
    role: "USER",
    status: "BATTLE",
    tutorialOn: false,
    tutorialStep: 48,
    isOutlaw: false,
    userQuests: [],
  };
  toasts = vi.fn();
  stub(toast, "showMutationToast", toasts);
  mockUserContextValue(() => ({
    data: state.profile,
    timeDiff: 0,
    updateUser: state.updateUser,
    prepareUserUpdate: () => 0,
  }));
  stub(inventoryCache, "useInventoryCacheUpdate", () => ({
    prepareInventoryUpdate: () => undefined,
    updateInventory: async () => undefined,
  }));
  stub(sectorCache, "useSectorCacheUpdate", () => ({
    prepareSectorUpdate: () => undefined,
    updateSector: async () => undefined,
  }));
  stub(tutorialHooks, "useTutorialStep", () => ({
    currentStep: state.currentStep,
    handleNextStepAsync: state.nextStep,
    completeTutorialAction: state.completeAction,
  }));
  stub(navigation, "useNavigationRouter", () => ({ push: state.push }));
  stub(pageActive, "usePageActive", () => true);
  stub(gameScene, "useGameScene", () => ({
    scene: {
      current: {
        isPresenting: () => state.presenting,
        refresh: () => {},
        setCameraTurn: () => {},
      },
    },
    isReady: true,
    error: false,
  }));
  stub(combatHooks, "useCombatUpdates", () => ({
    updateLogs: async () => {},
    startAction: () => true,
    settleAction: () => {},
    canDrive: () => true,
    publishBattle: state.publishBattle,
  }));
  stub(combatResourceBars, "CombatResourceBars", () => null);
  stub(dayNight, "DayNightIndicator", () => null);
  stub(countdown, "default", () => <span>countdown</span>);
  stub(image, "default", () => null);
  stub(huntingBoard, "HuntingBoard", () => <p>Hunting board</p>);
  stub(logbook, "QuestUpdateModal", ({ questId }: { questId: string }) => (
    <p>Quest update {questId}</p>
  ));
  stub(combatRewards, "CombatRewards", (props: object) => {
    state.rewards(props);
    return <p>Rewards</p>;
  });
  for (const [module, kind] of [
    [itemLoadout, "Item"],
    [jutsuLoadout, "Jutsu"],
  ] as const) {
    stub(
      module,
      "default",
      ({
        onSelectOverride,
        selectedOverrideId,
      }: {
        onSelectOverride: (id: string, name: string) => void;
        selectedOverrideId?: string;
      }) => (
        <button
          type="button"
          onClick={() => onSelectOverride(`${kind}-next`, `${kind} next`)}
        >
          {kind} loadout {selectedOverrideId}
        </button>
      ),
    );
  }
  const api = Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      combat: { getBattle: { invalidate: state.invalidateBattle } },
      misc: { getAllGameAssetNames: { prefetch: vi.fn() } },
      profile: { getUser: { fetch: state.fetchProfile } },
      territoryWar: { invalidate: async () => {} },
      village: { invalidate: async () => {} },
      clan: { invalidate: async () => {} },
    }),
    misc: {
      getAllGameAssetNames: {
        useQuery: () => ({
          data: [],
          isPlaceholderData: false,
          isError: false,
          isFetching: false,
          refetch: vi.fn(),
        }),
      },
    },
    item: {
      consume: {
        _def: () => ({ path: ["item", "consume"] }),
        useMutation: (options: object) =>
          useMutation({
            ...options,
            mutationFn: state.consume,
            mutationKey: [["item", "consume"]],
          }),
      },
    },
    combat: {
      getBattle: { _def: () => ({ path: ["combat", "getBattle"] }) },
      performAction: {
        useMutation: (options: typeof state.performOptions) => {
          state.performOptions = options;
          return { mutate: state.perform, isPending: false };
        },
      },
      iAmHere: {
        useMutation: (options: object) =>
          useMutation({ ...options, mutationFn: state.ready }),
      },
      updateCombatLoadout: {
        useMutation: (options: object) =>
          useMutation({ ...options, mutationFn: state.loadout }),
      },
    },
  });
  spies.push(api as never);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  getDefaultStore().set(combatResultHealingAtom, undefined);
  getDefaultStore().set(userBattleAtom, undefined);
  for (const spy of spies.splice(0)) spy.mockRestore();
  vi.restoreAllMocks();
  clients.splice(0).forEach((queryClient) => queryClient.clear());
  restoreBrowserGlobals();
});

const makeBattle = (values: Partial<ReturnedBattle> = {}, lobby = false) => {
  const now = Date.now();
  const battle = makeCompleteBattle({
    id: "battle-1",
    version: 3,
    createdAt: new Date(now + (lobby ? 60_000 : -120_000)),
    roundStartAt: new Date(now),
    updatedAt: new Date(now),
    activeUserId: "opponent",
    rewardScaling: 1,
    usersState: [
      makeUser({
        userId: "player",
        username: "Player",
        isOriginal: true,
        iAmHere: false,
        initiative: 12.7,
        itemLoadout: "Item-current",
        jutsuLoadout: "Jutsu-current",
      }),
      makeUser({
        userId: "opponent",
        username: "Rival",
        isOriginal: true,
        initiative: 15.2,
        iAmHere: true,
        direction: "right",
      }),
      makeUser({ userId: "minion", username: "Minion", isOriginal: true, isAi: true }),
    ],
  } as never);
  return { ...maskBattle(battle, "player"), ...values } as ReturnedBattle;
};

const makeOpenWorldPvpBattle = (values?: Partial<ReturnedBattle>) => {
  const battle = makeBattle(values);
  return {
    ...battle,
    usersState: battle.usersState.map((user) =>
      user.userId === "player" ? { ...user, direction: "left" as const } : user,
    ),
  };
};

/** A battle the tutorial teaches, as initiateBattle marks it. */
const makeGuidedBattle = (values: Partial<ReturnedBattle> = {}) => {
  const battle = makeBattle(values);
  return { ...battle, extraState: { ...battle.extraState, tutorialGuided: true } };
};

const result = (values: Partial<CombatResult> = {}) =>
  ({
    outcome: "Won",
    curHealth: 50,
    notifications: [],
    ...values,
  }) as unknown as CombatResult;

const mount = (
  battleState: BattleState,
  extra: { arenaActions?: ReactNode; showAggro?: boolean; userId?: string } = {},
) => {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  clients.push(queryClient);
  const controls = createRef<CombatHandle>();
  const tree = (current: BattleState, action?: CombatAction) => (
    <QueryClientProvider client={queryClient}>
      <Combat
        ref={controls}
        battleState={current}
        action={action}
        userId={extra.userId ?? "player"}
        setBattleState={state.setBattleState}
        config={
          {
            showAggro: extra.showAggro ?? false,
            showGridNumbers: false,
            showHexOutlines: false,
            resourceBarsVisibility: "all",
          } as never
        }
        endTurnKey="w"
        arenaActions={extra.arenaActions}
      />
    </QueryClientProvider>
  );
  const view = render(tree(battleState));
  return {
    view,
    controls,
    queryClient,
    rerender: (next: BattleState, action?: CombatAction) =>
      view.rerender(tree(next, action)),
  };
};

const buttonTexts = (view: ReturnType<typeof render>) =>
  Array.from(view.container.querySelectorAll(".grid > *")).map(
    (node) => node.textContent,
  );

/** Exercise the real world layout switch and the battlefield's settlement state together. */
const mountWorld = (battle: ReturnedBattle, useTabs = false) => {
  state.profile.battleId = battle.id;
  const data = { battle, result: null };
  const mutation = { useMutation: () => ({ mutate: vi.fn() }) };
  Object.assign(client.api.combat, {
    getBattle: {
      _def: () => ({ path: ["combat", "getBattle"] }),
      useQuery: () => ({ data, isSuccess: true }),
    },
    toggleAutoCombat: mutation,
    battleArenaHeal: mutation,
    startArenaBattle: mutation,
    getBattleEntries: { useQuery: () => ({ data: [], isFetching: false }) },
  });
  stub(combatHooks, "useCombatPreferences", () => ({
    layoutOrder: ["timer", "battlefield", "actions"],
    useTabs,
  }));
  stub(combatHooks, "useAutoCombatSetting", () => [false, vi.fn()]);
  stub(battleHotkeys, "useBattleHotkeys", () => ({ byAction: {} }));
  stub(combatSettings, "UserCombatSettings", () => null);
  stub(battleFocus, "BattleSides", () => null);
  stub(combatActions, "ActionSelector", () => null);
  const queryClient = new QueryClient();
  clients.push(queryClient);
  return render(
    <QueryClientProvider client={queryClient}>
      <WorldStageContext value={vi.fn()}>
        <CombatPage />
      </WorldStageContext>
    </QueryClientProvider>,
  );
};

describe("world combat", () => {
  it("measures auto combat below the turn clock to keep the team cards clear", async () => {
    const battle = makeBattle();
    const view = mountWorld({
      ...battle,
      usersState: battle.usersState.map((user) =>
        user.userId === "player" ? { ...user, isAutoCombat: true } : user,
      ),
    });
    const badge = (await view.findByText("Auto combat")).closest("#battle-ai-control");
    const header = view.container.querySelector<HTMLElement>(".battle-header");
    expect(header?.querySelector("#tutorial-combat-action-timer")).toBeTruthy();
    expect(badge).toBeTruthy();
    expect(badge?.parentElement).toBe(header);
    expect(badge?.previousElementSibling?.classList.contains("battle-clock")).toBe(
      true,
    );
  });

  it.each([false, true])(
    "retains quest progress and the captured revision after playback (tabs %s)",
    async (tabs) => {
      state.profile.userQuests = [
        { questId: "chain", quest: { consecutiveObjectives: true } },
        {
          questId: "courier",
          quest: {
            questType: "mission",
            consecutiveObjectives: true,
            content: { encounter: {} },
          },
        },
      ];
      const battle = makeBattle();
      const view = mountWorld(battle, tabs);
      await waitFor(() =>
        expect(document.getElementById("tutorial-combat-field")).toBeTruthy(),
      );
      await act(() =>
        state.performOptions.onSuccess(
          {
            updateClient: true,
            battleUpdate: { ...battle, version: 4 },
            result: result(),
            updatedQuestIds: ["chain", "courier"],
          },
          { battleId: battle.id },
          { revision: 42 },
        ),
      );
      expect(getDefaultStore().get(combatHeldResultAtom)).toBe(4);
      expect(view.getByText("Finished!")).toBeTruthy();
      expect(view.queryByText("Quest update chain")).toBeNull();
      expect(state.updateUser).not.toHaveBeenCalled();
      await act(async () => getDefaultStore().set(combatHeldResultAtom, undefined));
      expect(view.getByText("Quest update chain")).toBeTruthy();
      expect(view.queryByText("Quest update courier")).toBeNull();
      expect(state.updateUser).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ revision: 42 }),
      );
    },
  );

  it.each([
    ["First Spar", 2],
    ["Initiative", 2],
    ["Pierce", 1],
    ["Control", 2],
  ] as const)(
    "guides %s through History to the timeline and back",
    async (lesson, step) => {
      const battle = makeBattle({ activeUserId: "player" });
      battle.extraState.combatLesson = lesson;
      battle.extraState.lessonProgress = { step };
      const view = mountWorld(battle);
      await waitFor(() => expect(getDefaultStore().get(guidedLessonAtom)).toBeTruthy());
      const mark = getDefaultStore()
        .get(guidedLessonAtom)
        ?.step.marks?.find((m) => m.label === "Timeline");
      expect(mark).toBeDefined();
      const targets = () => [...document.querySelectorAll(mark!.selector)];
      const history = view.getByRole("button", { name: "History" });
      expect(targets()).toEqual([history]);
      fireEvent.click(history);
      const timeline = await view.findByRole("tab", { name: "Timeline" });
      expect(timeline.getAttribute("aria-selected")).toBe("true");
      expect(targets()).toEqual([document.querySelector("[data-combat-timeline]")!]);
      fireEvent.mouseDown(view.getByRole("tab", { name: "Battle log" }), { button: 0 });
      expect(targets()).toEqual([timeline]);
      fireEvent.click(view.getByRole("button", { name: "Close" }));
      expect(targets()).toEqual([history]);
    },
  );

  it("points directly at History while observing the opponent", async () => {
    const battle = makeBattle();
    battle.extraState.combatLesson = "First Spar";
    const view = mountWorld(battle);
    const history = await view.findByRole("button", { name: "History" });
    const target = getDefaultStore().get(guidedLessonAtom)?.step.target;
    expect(target).toBeDefined();
    expect(document.querySelector(target!)).toBe(history);
    fireEvent.click(history);
    expect(document.querySelector(target!)?.hasAttribute("data-combat-timeline")).toBe(
      true,
    );
  });

  it("offers a retry over the viewport when battlefield assets fail to load", async () => {
    const refetch = vi.fn();
    Object.assign(client.api.misc.getAllGameAssetNames, {
      useQuery: () => ({ isError: true, refetch }),
    });
    const view = mountWorld(makeBattle());
    const alert = await view.findByRole("alert");
    expect(alert.classList.contains("absolute")).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe("battle timeout recovery", () => {
  it.each([
    [true, "player", 0],
    [false, "player", 1],
    [true, "opponent", 0],
  ] as const)(
    "reconciles expired turns only when needed (guided %s, actor %s)",
    (guided, activeUserId, reads) => {
      const intervals: { callback: () => void; delay?: number }[] = [];
      const originalInterval = globalThis.setInterval;
      vi.spyOn(globalThis, "setInterval").mockImplementation(((
        callback: () => void,
        delay?: number,
      ) => {
        intervals.push({ callback, delay });
        return originalInterval(callback, delay);
      }) as typeof setInterval);
      const now = Date.now();
      const battle = makeBattle({
        activeUserId,
        createdAt: new Date(now - 300_000),
        roundStartAt: new Date(now - 120_000),
      });
      battle.extraState.tutorialGuided = guided;
      battle.usersState = battle.usersState.filter((user) => user.userId !== "minion");
      if (activeUserId === "opponent") {
        battle.usersState.find((user) => user.userId === activeUserId)!.isAi = true;
      }
      mount({ battle, result: null, isPending: false });
      const driver = intervals.find((interval) => interval.delay === 200);
      expect(driver).toBeDefined();
      act(() => driver!.callback());
      expect(state.invalidateBattle).toHaveBeenCalledTimes(reads);
      // A late AI still owns its turn and acts directly, including in the tutorial.
      expect(state.perform).toHaveBeenCalledTimes(activeUserId === "opponent" ? 1 : 0);
    },
  );
});

describe("direct End Turn controls", () => {
  const playersTurn = () => makeBattle({ activeUserId: "player" });

  for (const input of ["button", "hotkey"] as const) {
    const submit = (controls: ReturnType<typeof mount>["controls"]) => {
      if (input === "button") act(() => controls.current?.endTurn());
      else fireEvent.keyDown(document, { key: "w" });
    };

    it(`${input} ends the current actor's turn once without a tile target`, () => {
      const battle = playersTurn();
      const { controls } = mount({ battle, result: null, isPending: false });
      submit(controls);
      submit(controls);
      fireEvent.keyDown(document, { key: "w", repeat: true });
      expect(state.perform).toHaveBeenCalledTimes(1);
      expect(state.perform).toHaveBeenCalledWith({
        battleId: battle.id,
        version: battle.version,
        actionId: "wait",
        longitude: battle.usersState[0]!.longitude,
        latitude: battle.usersState[0]!.latitude,
      });
    });

    it(`${input} uses a piloted summon's position and leaves an AI summon alone`, () => {
      const battle = playersTurn();
      const summon = makeUser({
        userId: "summon",
        controllerId: "player",
        isSummon: true,
        isAi: true,
        isPiloted: false,
        longitude: 4,
        latitude: 2,
      });
      const withSummon = {
        ...battle,
        activeUserId: "summon",
        usersState: [...battle.usersState, summon],
      };
      const { controls, rerender } = mount({
        battle: withSummon,
        result: null,
        isPending: false,
      });
      submit(controls);
      expect(state.perform).not.toHaveBeenCalled();
      rerender({
        battle: {
          ...withSummon,
          usersState: [...battle.usersState, { ...summon, isPiloted: true }],
        },
        result: null,
        isPending: false,
      });
      submit(controls);
      expect(state.perform).toHaveBeenCalledTimes(1);
      expect(state.perform).toHaveBeenCalledWith(
        expect.objectContaining({
          actionId: "wait",
          longitude: 4,
          latitude: 2,
          version: battle.version,
        }),
      );
    });

    it(`${input} ignores finished battles, lobbies, replay and AI-controlled turns`, () => {
      const battle = playersTurn();
      const { controls, rerender } = mount({
        battle,
        result: result(),
        isPending: false,
      });
      submit(controls);
      rerender({
        battle: makeBattle({ activeUserId: "player" }, true),
        result: null,
        isPending: false,
      });
      submit(controls);
      rerender({ battle, result: null, isPending: false });
      state.presenting = true;
      submit(controls);
      state.presenting = false;
      const automated = {
        ...battle,
        usersState: battle.usersState.map((user) =>
          user.userId === "player" ? { ...user, isAutoCombat: true } : user,
        ),
      };
      rerender({ battle: automated, result: null, isPending: false });
      submit(controls);
      expect(state.perform).not.toHaveBeenCalled();
    });
  }
});

describe("combat lobby", () => {
  it("shows initiative and readiness, then confirms the player is ready", async () => {
    const battle = makeBattle({}, true);
    const { view, rerender } = mount({ battle, result: null, isPending: false });
    expect(view.getByText("Waiting for opponent")).toBeTruthy();
    expect(view.getByText("Initiative Winner: Rival", { exact: false })).toBeTruthy();
    expect(view.getByText("Player")).toBeTruthy();
    expect(view.getByRole("img", { name: "Rival is ready" })).toBeTruthy();
    expect(view.queryByText("Minion", { exact: false })).toBeNull();
    expect(view.getByText("12")).toBeTruthy();
    expect(view.getByText("15")).toBeTruthy();
    expect(
      view.getByRole("button", { name: "Item loadout Item-current" }),
    ).toBeTruthy();
    expect(
      view.getByRole("button", { name: "Jutsu loadout Jutsu-current" }),
    ).toBeTruthy();
    expect(document.getElementById("tutorial-combat-field")?.hidden).toBe(false);

    let settle!: (response: Response) => void;
    state.ready.mockImplementationOnce(
      () =>
        new Promise((done) => {
          settle = done;
        }),
    );
    fireEvent.click(view.getByRole("button", { name: "I'm Ready" }));
    await waitFor(() =>
      expect(
        view.getByRole("button", { name: "Confirming" }).hasAttribute("disabled"),
      ).toBe(true),
    );
    expect(state.ready).toHaveBeenCalledWith(
      { battleId: "battle-1" },
      expect.anything(),
    );
    // A second press while confirming sends nothing.
    fireEvent.click(view.getByRole("button", { name: "Confirming" }));
    expect(state.ready).toHaveBeenCalledTimes(1);
    const readyBattle = makeBattle(
      {
        version: battle.version + 1,
        usersState: battle.usersState.map((user) =>
          user.userId === "player" ? { ...user, iAmHere: true } : user,
        ),
      },
      true,
    );
    await act(async () => settle({ success: true, message: "", battle: readyBattle }));
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Ready" }).hasAttribute("disabled")).toBe(
        true,
      ),
    );
    expect(view.getByRole("img", { name: "Player is ready" })).toBeTruthy();
    expect(state.setBattleState).toHaveBeenCalledWith({
      battle: readyBattle,
      result: null,
      isPending: false,
    });
    expect(state.invalidateBattle).toHaveBeenCalledTimes(1);
    expect(toasts).not.toHaveBeenCalled();
    // An older snapshot of the same lobby cannot offer the action again. The battle
    // ref follows props after a commit, so the second render is the one that reads it.
    const stale = { ...battle };
    rerender({ battle: stale, result: null, isPending: false });
    rerender({ battle: stale, result: null, isPending: false });
    expect(view.getByRole("button", { name: "Ready" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(view.getByRole("img", { name: "Player is ready" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Item loadout Item-current" }));
    expect(state.loadout).not.toHaveBeenCalled();
  });

  it("shows the idle time to an unready defender", () => {
    const battle = makeBattle({}, true);
    battle.usersState[0]!.direction = "left";
    battle.usersState[1]!.isAggressor = true;
    const { view } = mount({ battle, result: null, isPending: false });
    expect(
      view.getByText(
        `Your AI defends you after ${AWAY_TAKEOVER_SECONDS} seconds idle on your turn.`,
      ),
    ).toBeTruthy();
  });

  it("reports an expired lobby and lets the player try again", async () => {
    state.ready.mockResolvedValueOnce({ success: false, message: "" });
    const { view } = mount({
      battle: makeBattle({}, true),
      result: null,
      isPending: false,
    });
    fireEvent.click(view.getByRole("button", { name: "I'm Ready" }));
    await waitFor(() =>
      expect(toasts).toHaveBeenCalledWith({
        success: false,
        message: "The combat lobby has expired. Refresh to see the current battle.",
      }),
    );
    expect(
      view.getByRole("button", { name: "I'm Ready" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("uses the late Ready version for the next action without waiting for a push", async () => {
    const message = "The fight has already started. You are marked as present.";
    const lobby = makeBattle({}, true);
    const battle = makeBattle({ activeUserId: "player", version: lobby.version + 1 });
    battle.usersState[0]!.isPresent = true;
    state.ready.mockResolvedValueOnce({ success: true, message, battle });
    const { view, queryClient, controls } = mount({
      battle: lobby,
      result: null,
      isPending: false,
    });
    const key = getQueryKey(
      client.api.combat.getBattle,
      { battleId: lobby.id },
      "query",
    );
    queryClient.setQueryData(key, { battle: lobby, result: null });
    fireEvent.click(view.getByRole("button", { name: "I'm Ready" }));
    await waitFor(() =>
      expect(toasts).toHaveBeenCalledWith({ success: true, message }),
    );
    expect(queryClient.getQueryData(key)).toEqual({ battle, result: null });
    expect(state.invalidateBattle).not.toHaveBeenCalled();
    act(() => controls.current?.endTurn());
    expect(state.perform).toHaveBeenCalledWith(
      expect.objectContaining({ battleId: battle.id, version: battle.version }),
    );
  });

  it("keeps a newer turn when the late Ready response arrives", async () => {
    const ready = deferred<Response>();
    state.ready.mockImplementationOnce(() => ready.promise);
    const { view, rerender } = mount({
      battle: makeBattle({}, true),
      result: null,
      isPending: false,
    });
    fireEvent.click(view.getByRole("button", { name: "I'm Ready" }));
    await waitFor(() => expect(state.ready).toHaveBeenCalledTimes(1));
    const battle = makeBattle({ version: 4 });
    battle.usersState[0]!.isPresent = true;
    rerender({ battle: { ...battle, version: 5 }, result: null, isPending: false });
    await act(async () =>
      ready.resolve({ success: true, message: "Marked present", battle }),
    );
    expect(toasts).toHaveBeenCalled();
    expect(state.setBattleState).not.toHaveBeenCalled();
    expect(state.invalidateBattle).not.toHaveBeenCalled();
  });

  it.each(["equal version", "left battle", "defeated"] as const)(
    "preserves the result when Ready arrives late (%s)",
    async (scenario) => {
      const ready = deferred<Response>();
      state.ready.mockImplementationOnce(() => ready.promise);
      const lobby = makeBattle({}, true);
      const { view, rerender } = mount({
        battle: lobby,
        result: null,
        isPending: false,
      });
      fireEvent.click(view.getByRole("button", { name: "I'm Ready" }));
      await waitFor(() => expect(state.ready).toHaveBeenCalledTimes(1));

      const settled = makeBattle({ version: lobby.version + 1 });
      settled.usersState[0]!.leftBattle = true;
      getDefaultStore().set(userBattleAtom, settled);
      rerender({ battle: settled, result: result(), isPending: false });
      const battle = makeBattle({
        version: scenario === "equal version" ? settled.version : settled.version + 1,
      });
      const player = battle.usersState[0]!;
      player.isPresent = true;
      if (scenario === "left battle") player.leftBattle = true;
      if (scenario === "defeated") player.curHealth = 0;
      await act(async () =>
        ready.resolve({ success: true, message: "Marked present", battle }),
      );
      expect(toasts).toHaveBeenCalled();
      expect(state.setBattleState).not.toHaveBeenCalled();
      expect(getDefaultStore().get(userBattleAtom)).toBe(settled);
    },
  );

  it("saves a loadout choice while holding readiness", async () => {
    const battle = makeBattle({}, true);
    let settle!: (response: Response) => void;
    state.loadout.mockImplementationOnce(
      () =>
        new Promise((done) => {
          settle = done;
        }),
    );
    const { view } = mount({ battle, result: null, isPending: false });
    fireEvent.click(view.getByRole("button", { name: "Item loadout Item-current" }));
    await waitFor(() => expect(view.getByRole("status").textContent).toBe("Saving"));
    expect(state.loadout).toHaveBeenCalledWith(
      { battleId: "battle-1", itemLoadoutId: "Item-next" },
      expect.anything(),
    );
    expect(
      view.getByRole("button", { name: "Saving loadout" }).hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Jutsu loadout Jutsu-current" }));
    expect(state.loadout).toHaveBeenCalledTimes(1);
    const updated = makeBattle(
      {
        usersState: battle.usersState.map((user) =>
          user.userId === "player" ? { ...user, itemLoadout: "Item-next" } : user,
        ),
      },
      true,
    );
    await act(async () =>
      settle({ success: true, message: "Item loadout set", battle: updated }),
    );
    await waitFor(() => expect(view.queryByRole("status")).toBeNull());
    expect(toasts).toHaveBeenCalledWith({
      success: true,
      title: "Loadout updated",
      message: "Item loadout set",
    });
    expect(state.setBattleState).toHaveBeenCalledWith({
      battle: updated,
      result: null,
      isPending: false,
    });
    expect(state.invalidateBattle).toHaveBeenCalledTimes(1);
    expect(
      view.getByRole("button", { name: "I'm Ready" }).hasAttribute("disabled"),
    ).toBe(false);

    state.loadout.mockResolvedValueOnce({ success: false, message: "" });
    fireEvent.click(view.getByRole("button", { name: "Jutsu loadout Jutsu-current" }));
    await waitFor(() =>
      expect(toasts).toHaveBeenLastCalledWith({
        success: false,
        message: "The combat lobby changed before this loadout could be saved.",
      }),
    );
    expect(state.loadout).toHaveBeenLastCalledWith(
      { battleId: "battle-1", jutsuLoadoutId: "Jutsu-next" },
      expect.anything(),
    );
  });

  it.each([
    ["RANKED_PVP", true, false],
    ["SPARRING", true, true],
    ["QUICK_PVP", true, true],
    ["ARENA", false, false],
  ] as const)(
    "%s lobbies show the overlay=%s with loadouts=%s",
    (battleType, overlay, loadouts) => {
      const { view } = mount({
        battle: makeBattle({ battleType }, true),
        result: null,
        isPending: false,
      });
      expect(!!view.queryByText("Waiting for opponent")).toBe(overlay);
      expect(view.queryAllByRole("button", { name: /loadout/ }).length > 0).toBe(
        loadouts,
      );
    },
  );

  it("leaves the lobby once the countdown passes", () => {
    const { view } = mount({ battle: makeBattle(), result: null, isPending: false });
    expect(view.queryByText("Waiting for opponent")).toBeNull();
  });
});

describe("combat result screen", () => {
  it("explains a completed drill while the opponent is still standing", () => {
    const battle = makeBattle();
    battle.extraState.combatLesson = "Initiative";
    const { view } = mount({ battle, result: result(), isPending: false });
    expect(view.getByText("Drill complete")).toBeTruthy();
    expect(view.getByText(/Guard reduced the second hit/)).toBeTruthy();
    expect(view.queryByText("You Won")).toBeNull();
    expect(view.getByRole("link", { name: "Return to Academy" })).toBeTruthy();
  });

  it("returns to the profile after a won fight", () => {
    const battle = makeBattle();
    const { view } = mount(
      { battle, result: result(), isPending: false },
      { arenaActions: <button type="button">Arena again</button> },
    );
    expect(view.getByText("You Won")).toBeTruthy();
    expect(document.getElementById("tutorial-combat-field")?.hidden).toBe(true);
    const back = view.getByRole("link", { name: "Return to Profile" });
    expect(back.id).toBe("return");
    expect(back.closest("a")?.getAttribute("href")).toBe("/profile");
    expect(buttonTexts(view)).toEqual(["Return to Profile", "Arena again"]);
    expect(state.rewards).toHaveBeenLastCalledWith({
      result: result(),
      isOutlaw: false,
      countsForPvpKillQuests: true,
      showPvpEnergy: false,
    });
    fireEvent.click(back);
    expect(state.fetchProfile).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "offers the map beside the profile even without an available potion (used last potion=%s)",
    (spent) => {
      state.profile = { ...state.profile, status: "AWAKE" };
      const battle = makeOpenWorldPvpBattle();
      const lastPotion = makeBattleUserItem({ equipped: "ITEM_1", quantity: 0 });
      const { view } = mount({
        battle: spent
          ? {
              ...battle,
              usersState: battle.usersState.map((user) =>
                user.userId === "player"
                  ? {
                      ...user,
                      items: [lastPotion],
                      preparedHealingStacks: [lastPotion],
                    }
                  : user,
              ),
            }
          : battle,
        result: result(spent ? { preparedHealingSettlement: new Date() } : {}),
        isPending: false,
      });

      const map = view.getByRole("link", { name: "Return to Map" });
      expect(map.getAttribute("href")).toBe("/travel");
      expect(map.hasAttribute("aria-disabled")).toBe(false);
      expect(map.parentElement?.classList.contains("grid-cols-2")).toBe(true);
      expect(map.classList.contains("min-h-[44px]")).toBe(true);
      expect(
        view
          .getByRole("link", { name: "Return to Profile" })
          .classList.contains("min-h-[44px]"),
      ).toBe(true);
      // A settled win whose last potion was used explains how to have a quick heal next time.
      expect(buttonTexts(view)).toEqual([
        "Return to Profile",
        "Return to Map",
        ...(spent
          ? [
              "Quick heal: equip a healing potion in your battle pouch before your fight to heal here.",
            ]
          : []),
      ]);
      expect(state.fetchProfile).not.toHaveBeenCalled();
    },
  );

  const makePreparedHealingResult = () => {
    const settlement = new Date();
    const item = {
      name: "Potion",
      itemType: "CONSUMABLE",
      hidden: false,
      requiredSkillId: null,
      updatedAt: new Date(settlement.getTime() - 5000),
      effects: [makeTag("heal", { power: 15, poolsAffected: ["Health"] })],
    };
    const first = makeBattleUserItem({
      id: "first",
      itemId: "potion",
      equipped: "ITEM_1",
    });
    const second = makeBattleUserItem({
      id: "second",
      itemId: "potion",
      equipped: "ITEM_2",
    });
    const battle = makeOpenWorldPvpBattle();
    battle.usersState[0]!.preparedHealingStacks = [first, second];
    getDefaultStore().set(userBattleAtom, battle);
    const finished = {
      battle,
      result: result({ preparedHealingSettlement: settlement }),
      isPending: false,
    };
    const player = {
      ...state.profile,
      status: "AWAKE",
      stealthCooldownAt: settlement,
      regenAt: settlement,
      regeneration: 0,
      curHealth: 50,
      maxHealth: 100,
      items: [
        { ...first, item, quantity: 2 },
        { ...second, item },
      ],
    };
    return { finished, player, settlement, first, item };
  };

  it("retries failed settlement and stack reads before offering the prepared potion", async () => {
    const { finished, player } = makePreparedHealingResult();
    stub(consumptionCache, "useItemConsumptionCacheUpdate", () => ({}));
    const pending = deferred<boolean>();
    const refreshUser = vi.fn(() => pending.promise);
    const cached = { ...state.profile, battleId: "another-battle", items: [] };
    const context = { data: cached, status: "error", timeDiff: 0, refreshUser };
    mockUserContextValue(() => context);
    const { view, rerender } = mount(finished);
    expect(view.queryByText("Refresh HP")).toBeNull();

    cached.battleId = finished.battle.id;
    rerender(finished);
    fireEvent.click(view.getByRole("button", { name: "Refresh HP" }));
    expect(view.getByText("Refreshing HP…").hasAttribute("disabled")).toBe(true);
    expect(view.queryByText("Use Potion")).toBeNull();
    expect(refreshUser).toHaveBeenCalledTimes(1);

    mockUserContextValue(() => ({ ...context, data: player, status: "success" }));
    pending.resolve(true);
    await view.findByRole("button", { name: "Use Potion" });
    // A rejected quantity can leave a settled profile in the cache after a failed read.
    mockUserContextValue(() => ({ ...context, data: player }));
    rerender(finished);
    expect(view.queryByText("Use Potion")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Refresh HP" }));
    expect(refreshUser).toHaveBeenCalledTimes(2);
    player.items[0]!.quantity = 1;
    mockUserContextValue(() => ({ ...context, data: player, status: "success" }));
    rerender(finished);
    await view.findByText("+15 HP · 1 remaining");
    expect(state.consume).not.toHaveBeenCalled();
    expect(state.push).not.toHaveBeenCalled();
  });

  it.each([
    { applied: true, refreshed: false, lost: false },
    { applied: false, refreshed: true, lost: false },
    { applied: false, refreshed: false, lost: false },
    { applied: false, refreshed: true, lost: true },
    { applied: false, refreshed: false, lost: true },
  ])(
    "keeps the prepared stack and HP recovery across layout changes %j",
    async ({ applied, refreshed, lost }) => {
      const { finished, player, settlement, first, item } = makePreparedHealingResult();
      const profile = deferred<boolean>();
      const inventory = deferred();
      const updateConsumption = vi.fn(() => inventory.promise);
      stub(consumptionCache, "useItemConsumptionCacheUpdate", () => ({
        prepareConsumptionUpdate: (id: string) => id,
        updateConsumption,
      }));
      const updateUser = vi.fn(() => profile.promise);
      const refreshUser = vi.fn(async () => refreshed);
      mockUserContextValue(() => ({
        data: player,
        timeDiff: 0,
        prepareUserUpdate: () => 17,
        updateUser,
        refreshUser,
      }));
      const response = {
        success: true,
        message: "You used Potion",
        notifications: ["You healed 15 HP"],
      };
      if (lost) {
        state.consume.mockRejectedValueOnce(new Error("Failed to fetch"));
        refreshUser.mockImplementationOnce(() => profile.promise);
      } else state.consume.mockResolvedValueOnce(response);
      const { view } = mount(finished);
      expect(view.getByText("+15 HP · 2 remaining")).toBeTruthy();
      fireEvent.click(view.getByRole("button", { name: "Use Potion" }));
      await waitFor(() =>
        expect(state.consume).toHaveBeenCalledWith(
          {
            userItemId: first.id,
            preparedHealing: {
              settlement,
              slot: "ITEM_1",
              quantity: 2,
              itemUpdatedAt: item.updatedAt,
            },
          },
          expect.anything(),
        ),
      );
      if (lost) {
        expect(toasts).toHaveBeenCalledWith({
          success: false,
          message:
            "Could not confirm item use. Refresh your inventory to check the result.",
        });
        expect(refreshUser).toHaveBeenCalledTimes(1);
      } else {
        expect(toasts).toHaveBeenCalledWith(
          { ...response, message: "You used Potion · You healed 15 HP" },
          { hideSuccess: false },
        );
        expect(updateUser).toHaveBeenCalledWith(response, {
          revision: 17,
          refetch: false,
        });
        expect(updateConsumption).not.toHaveBeenCalled();
      }
      if (lost) inventory.resolve();
      else profile.resolve(applied);
      await waitFor(() =>
        expect(updateConsumption).toHaveBeenCalledWith(
          lost ? undefined : response,
          first.id,
          applied,
        ),
      );
      expect(refreshUser).toHaveBeenCalledTimes(applied ? 0 : 1);
      expect(view.queryByText(/Current HP|Refresh HP/)).toBeNull();
      player.curHealth = 65;
      player.items[0]!.quantity = 1;
      if (lost) profile.resolve(refreshed);
      else inventory.resolve();
      const needsRetry = !applied && !refreshed;
      const status = needsRetry ? "Refresh HP" : "Current HP 65 / 100";
      await view.findByText(status);
      if (!needsRetry) expect(view.getByText("+15 HP · 1 remaining")).toBeTruthy();

      view.unmount();
      player.items.shift();
      const remounted = mount(finished).view;
      if (needsRetry) {
        refreshUser.mockResolvedValueOnce(true);
        fireEvent.click(remounted.getByRole("button", { name: "Refresh HP" }));
      }
      await remounted.findByText("Current HP 65 / 100");
      expect(remounted.queryByRole("button", { name: "Use Potion" })).toBeNull();
      expect(state.consume).toHaveBeenCalledTimes(1);
    },
  );

  it("retries settlement on map return and waits until combat has ended", async () => {
    state.fetchProfile
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        userData: { tutorialOn: false, tutorialStep: 48, status: "BATTLE" },
      });
    const { view } = mount({
      battle: makeOpenWorldPvpBattle(),
      result: result(),
      isPending: false,
    });
    const map = view.getByRole("link", { name: "Return to Map" });
    for (const attempt of [1, 2]) {
      expect(fireEvent.click(map)).toBe(false);
      expect(map.getAttribute("aria-busy")).toBe("true");
      expect(fireEvent.click(map)).toBe(false);
      expect(state.fetchProfile).toHaveBeenCalledTimes(attempt);
      expect(state.fetchProfile).toHaveBeenCalledWith(undefined, { staleTime: 0 });
      await waitFor(() => expect(map.hasAttribute("aria-disabled")).toBe(false));
      expect(toasts).toHaveBeenCalledTimes(attempt);
      expect(state.push).not.toHaveBeenCalled();
    }
    expect(fireEvent.click(map)).toBe(false);
    await waitFor(() => expect(state.push).toHaveBeenCalledWith("/travel"));
    expect(state.fetchProfile).toHaveBeenCalledTimes(3);
  });

  it.each(["QUICK_PVP", "RANKED_PVP", "SPARRING", "SHRINE_WAR"] as const)(
    "omits Return to Map after a %s win against a human",
    (battleType) => {
      const { view } = mount({
        battle: makeOpenWorldPvpBattle({ battleType }),
        result: result(),
        isPending: false,
      });
      expect(view.queryByRole("link", { name: "Return to Map" })).toBeNull();
      if (battleType === "QUICK_PVP")
        expect(
          view.getByRole("link", { name: "Back to Quick PvP" }).getAttribute("href"),
        ).toBe("/battlearena#Quick%20PvP");
    },
  );

  it("sends a defeated fighter to the hospital", () => {
    const { view } = mount({
      battle: makeOpenWorldPvpBattle(),
      result: result({ outcome: "Lost", curHealth: 0 }),
      isPending: false,
    });
    expect(view.getByText("You Lost")).toBeTruthy();
    expect(view.queryByRole("link", { name: "Return to Map" })).toBeNull();
    expect(
      view
        .getByRole("link", { name: "Return to Hospital" })
        .closest("a")
        ?.getAttribute("href"),
    ).toBe("/hospital");
  });

  it.each([
    ["VILLAGE_PROTECTOR", { outcome: "Won" }, ["Return to Profile"]],
    ["SHRINE_WAR", { outcome: "Won" }, ["Return to Profile", "Back to Shrine"]],
    ["SHRINE_WAR", { outcome: "Lost" }, ["Return to Profile"]],
    [
      "RANKED_PVP",
      { outcome: "Lost", curHealth: 0 },
      ["Return to Profile", "Back to PvP Queue"],
    ],
    ["QUEST", { outcome: "Won" }, ["Return to Profile", "To Map"]],
  ] as const)("offers the %s follow-ups after %o", (battleType, values, buttons) => {
    const { view } = mount({
      battle: makeBattle({ battleType }),
      result: result(values as never),
      isPending: false,
    });
    expect(buttonTexts(view)).toEqual([...buttons]);
    expect(state.rewards).toHaveBeenLastCalledWith(
      expect.objectContaining({
        result: expect.objectContaining(values),
        countsForPvpKillQuests: false,
      }),
    );
  });

  it("returns a dungeon party member to the party", () => {
    const battle = makeBattle();
    const { view } = mount({
      battle: {
        ...battle,
        extraState: { ...battle.extraState, dungeon: { id: "dungeon" } },
      } as never,
      result: result(),
      isPending: false,
    });
    expect(
      view
        .getByRole("link", { name: "Return to party" })
        .closest("a")
        ?.getAttribute("href"),
    ).toBe("/dungeon");
  });

  it("continues an isolated pyramid run in place", () => {
    state.profile = {
      ...state.profile,
      userQuests: [{ isolated: true, endAt: null, completed: 0 }],
    };
    const { view } = mount({
      battle: makeBattle({ battleType: "QUEST" }),
      result: result(),
      isPending: false,
    });
    const next = view.getByRole("link", { name: "Continue Pyramid" });
    expect(next.closest("a")?.getAttribute("href")).toBe("/combat");
    expect(view.queryByRole("link", { name: "To Map" })).toBeNull();
    fireEvent.click(next);
    expect(state.setBattleState).toHaveBeenCalledWith(undefined);
  });

  it("shows hunting rewards before the usual rewards", () => {
    const { view } = mount({
      battle: makeBattle(),
      result: result({ hunting: { id: "hunt" } } as never),
      isPending: false,
    });
    expect(view.getByText("Hunting board")).toBeTruthy();
  });

  it.each([
    ["/profile", "Won", 50],
    ["/hospital", "Lost", 0],
  ] as const)(
    "waits for the confirmed profile before returning where the fight began (%s)",
    async (destination, outcome, curHealth) => {
      const name = "Continue";
      state.profile = { ...state.profile, tutorialOn: true, tutorialStep: 8 };
      state.currentStep = {
        id: "combat-fight",
        chapter: "academy",
        title: "Fight!",
        description: "",
        page: "/combat",
      };
      const returnPage = vi
        .spyOn(tutorialLib, "getTutorialBattleReturnPage")
        .mockReturnValue("/travel");
      spies.push(returnPage);
      let settle!: (profile: Awaited<ReturnType<typeof state.fetchProfile>>) => void;
      state.fetchProfile.mockImplementationOnce(
        () =>
          new Promise((done) => {
            settle = done;
          }),
      );
      const { view } = mount({
        battle: makeGuidedBattle({ battleType: "QUEST" }),
        result: result({ outcome, curHealth } as never),
        isPending: false,
      });
      // A tutorial fight ends with a single way forward.
      expect(view.getAllByRole("link").map((link) => link.textContent)).toEqual([name]);
      const button = view.getByRole("link", { name });
      const link = button.closest("a")!;
      expect(link.getAttribute("href")).toBe(destination);
      const click = new MouseEvent("click", { bubbles: true, cancelable: true });
      act(() => {
        link.dispatchEvent(click);
      });
      expect(click.defaultPrevented).toBe(true);
      await waitFor(() =>
        expect(view.getAllByRole("link", { name: "Returning..." }).length).toBe(1),
      );
      expect(state.fetchProfile).toHaveBeenCalledWith(undefined, { staleTime: 0 });
      // A second press while the profile loads does not fetch again.
      act(() => {
        link.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
      });
      expect(state.fetchProfile).toHaveBeenCalledTimes(1);
      const profile = {
        userData: { tutorialOn: true, tutorialStep: 9, status: "AWAKE" },
      };
      await act(async () => settle(profile));
      expect(returnPage).toHaveBeenCalledWith(
        profile.userData,
        "QUEST",
        tutorialSteps.TUTORIAL_STEPS[9]?.page,
      );
      expect(state.push).toHaveBeenCalledWith("/travel");
      await waitFor(() => expect(view.getByRole("link", { name })).toBeTruthy());
    },
  );

  it("keeps the shrine follow-up for an ordinary shrine war during the tutorial", () => {
    state.profile = { ...state.profile, tutorialOn: true, tutorialStep: 8 };
    state.currentStep = {
      id: "combat-fight",
      chapter: "academy",
      title: "Fight!",
      description: "",
      page: "/combat",
    };
    const { view } = mount({
      battle: makeBattle({ battleType: "SHRINE_WAR" }),
      result: result(),
      isPending: false,
    });
    expect(buttonTexts(view)).toEqual(["Return to Profile", "Back to Shrine"]);
  });

  it.each([
    ["Won", "/profile", "/profile"],
    ["Lost", "/travel", "/travel"],
  ] as const)(
    "opens the profile for the first fight's reward, and the map for a rematch (%s)",
    async (outcome, nextLessonPage, destination) => {
      state.profile = { ...state.profile, tutorialOn: true, tutorialStep: 8 };
      state.currentStep = {
        id: "combat-fight",
        chapter: "arrival",
        title: "Fight!",
        description: "",
        page: "/combat",
      };
      const nextPage = vi
        .spyOn(tutorialLib, "getTutorialNextLessonPage")
        .mockReturnValue(nextLessonPage);
      spies.push(nextPage);
      const { view } = mount({
        battle: makeGuidedBattle({ battleType: "QUEST" }),
        result: result({ outcome, curHealth: 50 } as never),
        isPending: false,
      });
      fireEvent.click(view.getByRole("link", { name: "Continue" }));
      await waitFor(() => expect(state.push).toHaveBeenCalledWith(destination));
      // The lesson after the fight is read from the confirmed profile and the outcome.
      expect(nextPage).toHaveBeenCalledWith(expect.anything(), 9, outcome);
    },
  );

  it("keeps the player on the result screen when the profile cannot load", async () => {
    state.profile = { ...state.profile, tutorialOn: true };
    state.currentStep = {
      id: "combat-fight",
      chapter: "academy",
      title: "Fight!",
      description: "",
      page: "/combat",
    };
    state.fetchProfile.mockRejectedValueOnce(new Error("offline"));
    const { view } = mount({
      battle: makeGuidedBattle(),
      result: result(),
      isPending: false,
    });
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() =>
      expect(toasts).toHaveBeenCalledWith({
        success: false,
        message: "Could not load your updated character. Please try returning again.",
      }),
    );
    expect(state.push).not.toHaveBeenCalled();
    expect(
      view.getByRole("link", { name: "Continue" }).hasAttribute("aria-disabled"),
    ).toBe(false);
  });
});

describe("combat action notifications", () => {
  it("leaves settlement notices to the result screen and advances the tutorial on a win", async () => {
    state.currentStep = {
      id: "combat-fight",
      chapter: "academy",
      title: "Fight!",
      description: "",
      page: "/combat",
      onCombatWin: "combat-claim-reward",
      onCombatLoss: "combat-rematch",
    };
    const battle = makeBattle();
    mount({ battle, result: null, isPending: false });
    const notifications = [
      "Kunai has broken and cannot be used until repaired!",
      "Kunai durability is critically low at 20%! Repair it soon to prevent it from breaking!",
      "Kunai durability is now 40%. Consider repairing it soon!",
      "Hidden Leaf's shrine captured! Hidden Leaf lost 5 war HP!",
      "Hidden Leaf's shrine recaptured! Hidden Leaf gained 5 war HP!",
      "Return to the Shrine",
      "Delivered Herb for Errand.",
    ];
    const settled = { ...battle, version: 4 };
    await act(() =>
      state.performOptions.onSuccess(
        {
          updateClient: true,
          battleUpdate: settled,
          result: result({ notifications }),
          notification: "Turn passed",
          logEntries: undefined,
          updatedQuestIds: [],
        },
        { battleId: battle.id },
        {},
      ),
    );
    // Settlement notices wait for the result screen; only the action's own notice toasts.
    expect(toasts.mock.calls.map(([call]) => call)).toEqual([
      { success: false, message: "Turn passed" },
    ]);
    expect(state.setBattleState).toHaveBeenLastCalledWith({
      battle: settled,
      result: result({ notifications }),
      isPending: false,
    });
    expect(state.publishBattle).toHaveBeenCalledTimes(1);
    expect(state.nextStep).toHaveBeenCalledWith("combat-claim-reward");
  });

  it("reports the player's own actions to the tutorial, but not the AI's or a fight's end", async () => {
    const battle = makeBattle();
    mount({ battle, result: null, isPending: false });
    const settle = (input: object, outcome?: CombatResult) =>
      act(() =>
        state.performOptions.onSuccess(
          {
            updateClient: true,
            battleUpdate: { ...battle, version: 4 },
            result: outcome ?? null,
            logEntries: undefined,
            updatedQuestIds: [],
          },
          { battleId: battle.id, ...input },
          {},
        ),
      );
    await settle({ actionId: "wait" });
    expect(state.completeAction).toHaveBeenCalledWith("combatAction");
    state.completeAction.mockClear();
    await settle({});
    await settle({ actionId: "basicAttack" }, result());
    expect(state.completeAction).not.toHaveBeenCalled();
  });

  it("holds the quest update through final playback and scopes it to the finished battle", async () => {
    state.profile = {
      ...state.profile,
      userQuests: [{ questId: "chain-1", quest: { id: "chain-1" } }],
    };
    const findQuest = vi
      .spyOn(await import("@/libs/questRun"), "findConsecutiveQuestId")
      .mockReturnValue("chain-2");
    spies.push(findQuest);
    const battle = makeBattle();
    const finalBattle = { ...battle, version: 4 };
    const outcome = result();
    const { view, rerender } = mount({ battle, result: null, isPending: false });
    await act(() =>
      state.performOptions.onSuccess(
        {
          updateClient: true,
          battleUpdate: finalBattle,
          result: outcome,
          updatedQuestIds: ["chain-1"],
        },
        { battleId: battle.id },
        {},
      ),
    );
    expect(findQuest).toHaveBeenCalledWith(state.profile.userQuests, ["chain-1"]);
    const finished = { battle: finalBattle, result: outcome, isPending: false };
    rerender(finished);
    const store = getDefaultStore();
    expect(store.get(combatHeldResultAtom)).toBe(4);
    expect(view.queryByText("You Won")).toBeNull();
    expect(view.queryByText("Quest update chain-2")).toBeNull();

    act(() => store.set(combatHeldResultAtom, undefined));
    expect(view.getByText("You Won")).toBeTruthy();
    expect(view.getByText("Quest update chain-2")).toBeTruthy();

    rerender({ ...finished, battle: { ...finalBattle, id: "another-battle" } });
    expect(view.queryByText("Quest update chain-2")).toBeNull();
    expect(state.nextStep).not.toHaveBeenCalled();
  });

  it("clears replay presentation atoms when the result screen replaces a mid-replay scene", () => {
    const preImpactBattle = makeBattle({ version: 3 });
    const finalBattle = makeBattle({ version: 4 });
    const outcome = result();
    const store = getDefaultStore();
    store.set(combatHeldResultAtom, 4);
    store.set(combatPresentedBattleAtom, preImpactBattle);
    store.set(combatPresentedLogVersionAtom, 3);
    store.set(combatPendingActionAtom, {
      battleId: finalBattle.id,
      version: 3,
      userId: "player",
      name: "Basic Attack",
      image: "",
      cost: 20,
    });
    const { view } = mount({
      battle: finalBattle,
      result: outcome,
      isPending: false,
    });
    expect(view.queryByText("You Won")).toBeNull();
    expect(store.get(combatPresentedBattleAtom)).toBe(preImpactBattle);
    expect(store.get(combatPresentedLogVersionAtom)).toBe(3);
    expect(store.get(combatPendingActionAtom)?.battleId).toBe(finalBattle.id);

    // Skipping the hold hides the scene for the same battle without waiting for onPresent.
    act(() => store.set(combatHeldResultAtom, undefined));
    expect(view.getByText("You Won")).toBeTruthy();
    expect(store.get(combatPresentedBattleAtom)).toBeNull();
    expect(store.get(combatPresentedLogVersionAtom)).toBeUndefined();
    expect(store.get(combatPendingActionAtom)).toBeUndefined();
  });
});

describe("action selection after an action", () => {
  afterEach(() => getDefaultStore().set(combatActionIdAtom, undefined));

  /** Settles an action whose response carries the battle into `round`. */
  const settle = async (battle: ReturnedBattle, actionId: string, round: number) =>
    act(() =>
      state.performOptions.onSuccess(
        {
          updateClient: true,
          battleUpdate: { ...battle, round, version: battle.version + 1 },
          result: null,
          logEntries: undefined,
          updatedQuestIds: [],
        },
        { battleId: battle.id, actionId },
        {},
      ),
    );

  it("drops Move once it spent the round's last AP, keeping it within the round", async () => {
    const battle = makeBattle({ round: 1, activeUserId: "player" });
    mount({ battle, result: null, isPending: false });
    const store = getDefaultStore();
    store.set(combatActionIdAtom, "move");
    await settle(battle, "move", 1);
    expect(store.get(combatActionIdAtom)).toBe("move");
    await settle(battle, "move", 2);
    expect(store.get(combatActionIdAtom)).toBeUndefined();
  });

  it("keeps a repeated Basic Attack selected into the next round", async () => {
    const battle = makeBattle({ round: 1, activeUserId: "player" });
    mount({ battle, result: null, isPending: false });
    const store = getDefaultStore();
    store.set(combatActionIdAtom, "basicAttack");
    await settle(battle, "basicAttack", 2);
    expect(store.get(combatActionIdAtom)).toBe("basicAttack");
  });
});

describe("battlefield details", () => {
  /** Builds the scene through Combat's own factory and returns the callbacks it hands the field. */
  const startScene = (current: object | null = null) => {
    let factory: ((...args: unknown[]) => Promise<unknown>) | undefined;
    let options: Parameters<typeof combatScene.createWorldCombatScene>[0] | undefined;
    stub(gameScene, "useGameScene", (_name: string, _mount: unknown, build: never) => {
      factory = build;
      return { scene: { current }, isReady: true, error: false };
    });
    stub(combatScene, "createWorldCombatScene", async (sceneOptions: never) => {
      options = sceneOptions;
      return {};
    });
    return { factory: () => factory, options: () => options };
  };
  const opponent = { tileKey: "3,2", userId: "opponent", position: { x: 40, y: 40 } };

  it.each([
    { outcome: "Won", player: 50, rival: 0 },
    { outcome: "Lost", player: 0, rival: 50 },
    { outcome: "Draw", player: 0, rival: 0 },
    { outcome: "Fled", player: 50, rival: 50 },
  ] as const)(
    "keeps the final hit on the field unless the player fled ($outcome)",
    async ({ outcome, player, rival }) => {
      const refresh = vi.fn();
      const scene = startScene({ refresh });
      const battle = makeBattle();
      const selectedAction = makeCombatAction({
        id: "basicAttack",
        name: "Basic Attack",
      });
      const { rerender } = mount({ battle, result: null, isPending: false });
      rerender({ battle, result: null, isPending: false }, selectedAction);
      await act(async () => {
        await scene.factory()?.(
          document.createElement("div"),
          new AbortController().signal,
          () => {},
        );
      });
      const snapshot = () => scene.options()?.getSnapshot();
      expect(snapshot()?.battle).toBe(battle);
      expect(snapshot()?.action).toBe(selectedAction);
      expect(snapshot()?.settled).toBe(false);
      refresh.mockClear();
      const settled = {
        ...battle,
        version: battle.version + 1,
        usersState: battle.usersState.map((user) => ({
          ...user,
          leftBattle: user.userId === "player",
          curHealth: user.userId === "player" ? player : rival,
          fledBattle: user.userId === "player" && outcome === "Fled",
        })),
      };
      rerender(
        {
          battle: settled,
          result: result({ outcome, curHealth: player }),
          isPending: false,
        },
        selectedAction,
      );
      expect(snapshot()?.settled).toBe(true);
      expect(snapshot()?.action).toBeUndefined();
      expect(refresh).toHaveBeenCalled();
      expect(
        snapshot()?.battle.usersState.find((user) => user.userId === "player"),
      ).toMatchObject({
        leftBattle: outcome === "Fled",
        curHealth: player,
      });
      expect(
        snapshot()?.battle.usersState.find((user) => user.userId === "opponent")
          ?.curHealth,
      ).toBe(rival);
      expect(
        settled.usersState.find((user) => user.userId === "player")?.leftBattle,
      ).toBe(true);
    },
  );

  it.each(["player", "minion"])(
    "keeps inspection when a controlled opponent heals the session ally %s",
    async (targetId) => {
      const base = makeBattle({ round: 2, width: 8, height: 6 });
      const battle = {
        ...base,
        usersState: base.usersState.map((user, index) => ({
          ...user,
          controllerId: user.userId,
          longitude: index + 1,
          latitude: 1,
          round: user.userId === "opponent" ? 1 : 2,
          actionPoints: 100,
          direction:
            user.userId === "opponent" ? ("right" as const) : ("left" as const),
        })),
        usersEffects: [
          makeEffect(
            "puppet",
            { apControl: 50, rounds: 2 },
            {
              creatorId: "player",
              targetId: "opponent",
              createdRound: 1,
              isNew: false,
            },
          ),
        ],
      };
      const inspectTapped = vi.fn();
      stub(combatInspection, "useCombatInspection", () => ({ inspectTapped }));
      const grid = createHexGrid(50, battle.width, battle.height);
      const scene = startScene({ grid, refresh: () => {}, isPresenting: () => false });
      const { rerender } = mount(
        { battle, result: null, isPending: false },
        { userId: "opponent" },
      );
      rerender(
        { battle, result: null, isPending: false },
        makeCombatAction({
          id: "ally-heal",
          target: "ALLY",
          range: 5,
          effects: [
            makeEffect("heal", { power: 50, calculation: "static", rounds: 0 }),
          ],
        }),
      );
      await act(async () => {
        await scene.factory()?.(
          document.createElement("div"),
          new AbortController().signal,
          () => {},
        );
      });
      const target = battle.usersState.find((user) => user.userId === targetId)!;
      act(() =>
        scene
          .options()
          ?.onTap(grid.getHex({ col: target.longitude, row: target.latitude })!, {
            ...opponent,
            userId: targetId,
          }),
      );
      expect(state.perform).toHaveBeenCalledWith(
        expect.objectContaining({
          actionId: "ally-heal",
          longitude: target.longitude,
          latitude: target.latitude,
        }),
      );
      expect(inspectTapped).not.toHaveBeenCalled();
    },
  );

  it("closes a tapped fighter's aggro card on a press anywhere, so it never covers the actions", async () => {
    // The minion faces the two fighters, so their aggro toward it is shown.
    const base = makeBattle();
    const battle = {
      ...base,
      usersState: base.usersState.map((user) =>
        user.userId === "minion" ? { ...user, direction: "left" as const } : user,
      ),
    };
    const scene = startScene();
    const { view, rerender } = mount(
      { battle, result: null, isPending: false },
      { showAggro: true },
    );
    await act(async () => {
      await scene.factory()?.(
        document.createElement("div"),
        new AbortController().signal,
        () => {},
      );
    });
    const tap = () =>
      act(() => scene.options()?.onTap({ col: 3, row: 2 } as never, opponent));
    tap();
    expect(view.getByRole("tooltip").textContent).toContain("Aggro");
    // A press on the action bar or anywhere outside the field closes it.
    act(() => {
      fireEvent.pointerDown(document.body);
    });
    expect(view.queryByRole("tooltip")).toBeNull();
    // Choosing an action also clears the card for aiming.
    tap();
    expect(view.getByRole("tooltip")).toBeTruthy();
    rerender({ battle, result: null, isPending: false }, {
      id: "basicAttack",
      name: "Basic Attack",
    } as CombatAction);
    expect(view.queryByRole("tooltip")).toBeNull();
  });

  it("places inspection beside the field when the viewport has room", async () => {
    const scene = startScene();
    const battle = makeBattle();
    battle.usersState = battle.usersState.map((user) =>
      user.userId === "minion" ? { ...user, direction: "left" as const } : user,
    );
    const { view } = mount(
      { battle, result: null, isPending: false },
      { showAggro: true },
    );
    await act(async () => {
      await scene.factory()?.(
        document.createElement("div"),
        new AbortController().signal,
        () => {},
      );
    });
    const field = view.container.querySelector<HTMLElement>("#tutorial-combat-field");
    if (!field) throw new Error("Missing battlefield");
    vi.spyOn(field, "getBoundingClientRect").mockReturnValue(
      new DOMRect(240, 60, 520, 380),
    );
    act(() =>
      scene.options()?.onTap({ col: 3, row: 2 } as never, {
        ...opponent,
        position: { x: 310, y: 240 },
      }),
    );
    const tooltip = view.getByRole("tooltip");
    expect(tooltip.parentElement).toBe(document.body);
    expect(parseFloat(tooltip.style.left)).toBeLessThan(240);

    fireEvent.pointerDown(document.body);
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: field,
    });
    try {
      act(() => scene.options()?.onTap({ col: 3, row: 2 } as never, opponent));
      expect(view.getByRole("tooltip").parentElement).toBe(field);
    } finally {
      Reflect.deleteProperty(document, "fullscreenElement");
    }
  });

  it("keeps visuals and mastery out of tile tooltips, including otherwise empty ones", async () => {
    const onTile = (effect: ReturnType<typeof makeEffect>, id: string) =>
      ({ ...effect, id, longitude: 3, latitude: 2 }) as never;
    const visuals = [1, 2, 3, 4].map((n) =>
      onTile(makeEffect("visual"), `visual-${n}`),
    );
    const hidden = [
      ...visuals,
      onTile(makeEffect("decreasemastery", { rounds: 2 }), "mastery"),
    ];
    const battle = makeBattle({
      groundEffects: hidden,
      usersEffects: [
        makeEffect("increasemastery", { rounds: 2 }, { targetId: "opponent" }),
      ],
    });
    const scene = startScene();
    const { view, rerender } = mount({ battle, result: null, isPending: false });
    await act(async () => {
      await scene.factory()?.(
        document.createElement("div"),
        new AbortController().signal,
        () => {},
      );
    });
    act(() => scene.options()?.onHover(opponent as never));
    expect(view.queryByRole("tooltip")).toBeNull();

    const poison = onTile(makeEffect("poison", { power: 5, rounds: 2 }), "poison-1");
    rerender({
      battle: {
        ...battle,
        version: battle.version + 1,
        groundEffects: [...hidden, poison],
      },
      result: null,
      isPending: false,
    });
    act(() => scene.options()?.onHover(null as never));
    act(() => scene.options()?.onHover(opponent as never));
    // Rows read lower case; CSS capitalizes them.
    const tooltip = view.getByRole("tooltip").textContent?.toLowerCase() ?? "";
    expect(tooltip).toContain("ground effects");
    expect(tooltip.match(/poison/g)).toHaveLength(1);
    expect(tooltip).not.toContain("visual");
    expect(tooltip).not.toContain("master");
  });

  it("clears hover tooltips and pinned aggro cards immediately while a settled result is held", async () => {
    const store = getDefaultStore();
    const poison = {
      ...makeEffect("poison", { power: 5, rounds: 2 }),
      id: "poison-1",
      longitude: 3,
      latitude: 2,
    } as never;
    const base = makeBattle({ groundEffects: [poison] });
    const battle = {
      ...base,
      usersState: base.usersState.map((user) =>
        user.userId === "minion" ? { ...user, direction: "left" as const } : user,
      ),
    };
    const scene = startScene();
    const { view, rerender } = mount(
      { battle, result: null, isPending: false },
      { showAggro: true },
    );
    await act(async () => {
      await scene.factory()?.(
        document.createElement("div"),
        new AbortController().signal,
        () => {},
      );
    });
    act(() => scene.options()?.onTap({ col: 3, row: 2 } as never, opponent));
    act(() => scene.options()?.onHover(opponent as never));
    expect(view.getByRole("tooltip").textContent).toContain("Aggro");

    const settled = { ...battle, version: battle.version + 1 };
    try {
      store.set(combatHeldResultAtom, settled.version);
      rerender({ battle: settled, result: result(), isPending: false });
      expect(view.queryByText("You Won")).toBeNull();
      expect(view.queryByRole("tooltip")).toBeNull();
      // Even a late hover event cannot reopen details while settled.
      act(() => scene.options()?.onHover(opponent as never));
      expect(view.queryByRole("tooltip")).toBeNull();
    } finally {
      store.set(combatHeldResultAtom, undefined);
    }
  });
});
