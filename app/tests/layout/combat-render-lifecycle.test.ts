import { afterEach, expect, it } from "bun:test";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createStore } from "jotai";
import { useEffect } from "react";
import { useGameScene } from "@/hooks/game-scene";
import { calcActiveUser } from "@/libs/combat/actions";
import { findAwayDefender } from "@/libs/combat/awayTakeover";
import {
  AWAY_TAKEOVER_SECONDS,
  COMBAT_LOBBY_SECONDS,
  COMBAT_SECONDS,
} from "@/libs/combat/constants";
import { maskBattle } from "@/libs/combat/masking";
import { getTurnControl } from "@/libs/combat/turn";
import type { ReturnedBattle } from "@/libs/combat/types";
import { isBattleInLobby } from "@/libs/combat/util";
import { MUTATION_RATE_LIMIT_MESSAGE } from "@/libs/rateLimitMessages";
import { createFrameLoop } from "@/libs/rendering/frameLoop";
import { userBattleAtom } from "@/utils/UserContext";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../setup/combat";
import { deferred } from "../setup/deferred";
import {
  readSource,
  runInScope,
  sliceCall,
  sliceExpressionAfter,
} from "../setup/sourceSlice";

afterEach(cleanup);
const source = readSource("layout/Combat.tsx");

it("keeps shared battle state when the battlefield scene unmounts", () => {
  const effects = sliceCall(
    source,
    /useEffect\(\(\)\s*=>\s*\{\s*combat\.scene\.current\?\.refresh\(\);\s*\}/,
  );
  const runEffects = (scope: object) => runInScope(effects, scope);
  const store = createStore();
  const battle = maskBattle(makeCompleteBattle(), "player-0");
  store.set(userBattleAtom, battle);
  const hook = renderHook(() =>
    runEffects({
      useEffect,
      combat: { scene: { current: null }, isReady: true },
      battleState: { battle },
      settledResult: null,
      bottomInset: 0,
      props: {},
      gameAssets: [],
      userData: undefined,
      isPageActive: true,
      config: {},
      lightingPreviewDate: null,
      weatherPreview: null,
      showDayNightMapOverlays: false,
      setBattleAtom: (value: typeof battle | undefined) =>
        store.set(userBattleAtom, value),
    }),
  );
  hook.unmount();
  expect(store.get(userBattleAtom)).toBe(battle);
});

it.each(["Won", "Lost", "Fled", "Draw"])(
  "releases the canvas loop while %s rewards remain held",
  async () => {
    const callbacks = new Map<number, FrameRequestCallback>();
    let id = 0,
      renders = 0,
      disposed = 0;
    const loop = createFrameLoop(
      (callback) => {
        callbacks.set(++id, callback);
        return id;
      },
      (key) => {
        callbacks.delete(key);
      },
    );
    const mount = { current: document.createElement("div") };
    const factory = async () => {
      const leave = loop.subscribe(() => {
        renders++;
      });
      return {
        dispose: () => {
          leave();
          disposed++;
        },
      };
    };
    const hook = renderHook(
      ({ enabled }) => useGameScene("combat", mount, factory, "battle", enabled),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(hook.result.current.isReady).toBe(true));
    const queued = callbacks.entries().next().value;
    expect(queued).toBeDefined();
    if (queued) {
      callbacks.delete(queued[0]);
      queued[1](16);
    }
    expect(renders).toBe(1);
    hook.rerender({ enabled: false });
    await waitFor(() => expect(hook.result.current.isReady).toBe(false));
    expect(callbacks.size).toBe(0);
    expect(disposed).toBe(1);
    if (queued) queued[1](32);
    expect(renders).toBe(1);
    hook.rerender({ enabled: true });
    await waitFor(() => expect(hook.result.current.isReady).toBe(true));
    expect(callbacks.size).toBe(1);
  },
);

it("never initializes held results and cancels late scene completion", async () => {
  let starts = 0,
    disposed = 0;
  let resolve = (_scene: { dispose: () => void }) => {};
  const mount = { current: document.createElement("div") };
  const factory = () => {
    starts++;
    return new Promise<{ dispose: () => void }>((complete) => {
      resolve = complete;
    });
  };
  const hook = renderHook(
    ({ enabled }) => useGameScene("combat", mount, factory, "battle", enabled),
    { initialProps: { enabled: false } },
  );
  expect(starts).toBe(0);
  hook.rerender({ enabled: true });
  expect(starts).toBe(1);
  hook.unmount();
  await act(async () => {
    resolve({
      dispose: () => {
        disposed++;
      },
    });
    await Promise.resolve();
  });
  expect(disposed).toBe(1);
});

it("still drives live auto combat while its scene is paused in the background", () => {
  const driver = sliceCall(
    source,
    /useEffect\(\(\)\s*=>\s*\{\s*if \(!isPageActive && !hasAutoCombat\)/,
  );
  let drive = () => {};
  let actions = 0;
  const scope = {
    isPageActive: false,
    hasAutoCombat: true,
    isPending: false,
    settledResult: null,
    suid: "viewer",
    timeDiff: 0,
    controlledActorId: "viewer",
    battleRef: {
      current: {
        id: "live-battle",
        version: 1,
        createdAt: new Date(0),
        usersState: [{ controllerId: "viewer" }],
      },
    },
    userIdRef: { current: "viewer" },
    precomputedActionsRef: { current: [] },
    lastAutonomousActionRef: { current: 0 },
    lastBattleCheckRef: { current: 0 },
    fieldFailedRef: { current: false },
    combat: { scene: { current: { isPresenting: () => false } } },
    AUTONOMOUS_ACTION_MS: 1100,
    BATTLE_CHECK_MS: 1000,
    DRIVER_TICK_MS: 200,
    useEffect(callback: () => void) {
      callback();
    },
    setInterval(callback: () => void) {
      drive = callback;
      return 1;
    },
    calcActiveUser: () => ({ actor: { userId: "ai" }, changedActor: false }),
    getTurnControl: () => ({ isAITurn: true }),
    isBattleInLobby,
    canPerformAction: () => true,
    canDrive: () => true,
    performAction: () => {
      actions++;
    },
  };
  runInScope(driver, scope);
  drive();
  expect(actions).toBe(1);
  // Requests stay inside the rate limit however quickly a replay finishes.
  drive();
  expect(actions).toBe(1);
  scope.lastAutonomousActionRef.current = 0;
  // The field finishes replaying the last response before the next is requested.
  scope.combat.scene.current.isPresenting = () => true;
  drive();
  expect(actions).toBe(1);
  scope.combat.scene.current.isPresenting = () => false;
  scope.canDrive = () => false;
  drive();
  expect(actions).toBe(1);
  scope.canDrive = () => true;
  drive();
  expect(actions).toBe(2);
});

const driveBattle = (battle: ReturnedBattle, suid: string) => {
  const driver = sliceCall(
    source,
    /useEffect\(\(\)\s*=>\s*\{\s*if \(!isPageActive && !hasAutoCombat\)/,
  );
  let drive = () => {};
  const requests: string[] = [];
  const scope = {
    isPageActive: true,
    hasAutoCombat: false,
    isPending: false,
    settledResult: null,
    suid,
    timeDiff: 0,
    controlledActorId: suid,
    battleRef: { current: battle },
    userIdRef: { current: suid },
    precomputedActionsRef: { current: [] },
    lastAutonomousActionRef: { current: 0 },
    lastBattleCheckRef: { current: 0 },
    fieldFailedRef: { current: false },
    combat: { scene: { current: { isPresenting: () => false } } },
    utils: { combat: { getBattle: { invalidate: () => requests.push("getBattle") } } },
    AUTONOMOUS_ACTION_MS: 1100,
    BATTLE_CHECK_MS: 1000,
    DRIVER_TICK_MS: 200,
    COMBAT_SECONDS,
    COMBAT_LOBBY_SECONDS,
    useEffect(callback: () => void) {
      callback();
    },
    setInterval(callback: () => void) {
      drive = callback;
      return 1;
    },
    calcActiveUser,
    findAwayDefender,
    getTurnControl,
    isBattleInLobby,
    canPerformAction: () => true,
    canDrive: () => true,
    performAction: (input: unknown) => {
      expect(input).toEqual({ battleId: battle.id, version: battle.version });
      requests.push("performAction");
    },
  };
  runInScope(driver, scope);
  drive();
  return requests;
};

it("lets only the battle's fighters drive its AI turns, never a spectator", () => {
  const battle = makeCompleteBattle({
    activeUserId: "ai",
    createdAt: new Date(0),
    roundStartAt: new Date(),
    usersState: [makeBattleUser("fighter"), makeBattleUser("ai", { isAi: true })],
  });
  expect(driveBattle(maskBattle(battle, "spectator"), "spectator")).toEqual([]);
  expect(driveBattle(maskBattle(battle, "fighter"), "fighter")).toEqual([
    "performAction",
  ]);
});

it.each([
  ["timeout", "getBattle"],
  ["stun", "getBattle"],
  ["acted before timeout", "performAction"],
  ["ordinary quest timeout", "performAction"],
  ["current AI", "performAction"],
])("requests the correct AI handoff for %s", (reason, request) => {
  const start = reason === "stun" || reason === "current AI" ? new Date() : new Date(0);
  const battle = makeCompleteBattle({
    battleType: "QUEST",
    activeUserId: reason === "current AI" ? "ally" : "fighter",
    createdAt: new Date(0),
    roundStartAt: start,
    updatedAt: reason === "acted before timeout" ? new Date() : start,
    usersState: [
      makeBattleUser("fighter"),
      makeBattleUser("ally", { isAi: true }),
      makeBattleUser("enemy", { isAi: true, direction: "left" }),
    ],
  });
  if (reason !== "ordinary quest timeout")
    battle.extraState.protection = { allyIds: ["ally"], waves: 1 };
  if (reason === "stun")
    battle.usersEffects.push(
      makeEffect("stun", { rounds: 2, apReduction: 100 }, { targetId: "fighter" }),
    );
  expect(driveBattle(maskBattle(battle, "fighter"), "fighter")).toEqual([request]);
});

it.each([
  ["the attacker once the wait is over", "attacker", AWAY_TAKEOVER_SECONDS + 1, true],
  ["the attacker before that", "attacker", AWAY_TAKEOVER_SECONDS - 5, false],
  ["a spectator", "spectator", AWAY_TAKEOVER_SECONDS + 1, false],
])("asks for an away defender's AI: %s", (_who, viewer, idleSeconds, asks) => {
  const turnStart = new Date(Date.now() - idleSeconds * 1000);
  const battle = makeCompleteBattle({
    battleType: "COMBAT",
    activeUserId: "defender",
    createdAt: turnStart,
    roundStartAt: turnStart,
    updatedAt: turnStart,
    usersState: [
      makeBattleUser("attacker", {
        isAi: false,
        controllerId: "attacker",
        direction: "left",
        isAggressor: true,
        actionPoints: 0,
      }),
      makeBattleUser("defender", {
        isAi: false,
        controllerId: "defender",
        direction: "right",
        iAmHere: false,
        actionPoints: 100,
      }),
    ],
  });
  expect(driveBattle(maskBattle(battle, viewer), viewer)).toEqual(
    asks ? ["getBattle"] : [],
  );
});

it("resolves nothing autonomously until a visible field can show it", () => {
  const driver = sliceCall(
    source,
    /useEffect\(\(\)\s*=>\s*\{\s*if \(!isPageActive && !hasAutoCombat\)/,
  );
  let drive = () => {};
  let actions = 0;
  const scope = {
    isPageActive: true,
    hasAutoCombat: true,
    isPending: false,
    settledResult: null,
    suid: "viewer",
    timeDiff: 0,
    controlledActorId: "viewer",
    battleRef: {
      current: {
        id: "live-battle",
        version: 1,
        createdAt: new Date(0),
        usersState: [{ controllerId: "viewer" }],
      },
    },
    userIdRef: { current: "viewer" },
    precomputedActionsRef: { current: [] },
    lastAutonomousActionRef: { current: 0 },
    lastBattleCheckRef: { current: 0 },
    fieldFailedRef: { current: false },
    combat: { scene: { current: null as { isPresenting: () => boolean } | null } },
    AUTONOMOUS_ACTION_MS: 1100,
    BATTLE_CHECK_MS: 1000,
    DRIVER_TICK_MS: 200,
    useEffect(callback: () => void) {
      callback();
    },
    setInterval(callback: () => void) {
      drive = callback;
      return 1;
    },
    calcActiveUser: () => ({ actor: { userId: "ai" }, changedActor: false }),
    getTurnControl: () => ({ isAITurn: true }),
    isBattleInLobby,
    canPerformAction: () => true,
    canDrive: () => true,
    performAction: () => {
      actions++;
    },
  };
  runInScope(driver, scope);
  drive();
  expect(actions).toBe(0);
  scope.combat.scene.current = { isPresenting: () => false };
  drive();
  expect(actions).toBe(1);
  // A field that cannot load must not strand the battle.
  scope.combat.scene.current = null;
  scope.lastAutonomousActionRef.current = 0;
  scope.fieldFailedRef.current = true;
  drive();
  expect(actions).toBe(2);
});

it.each(["attack", undefined])(
  "settles throttled combat requests and shows retry guidance only for manual action %s",
  (actionId) => {
    const handlers = sliceCall(
      source,
      /const \{\s*mutate: mutateAction,\s*isPending\s*\}\s*=\s*api\.combat\.performAction\.useMutation\(/,
    );
    const battle = { id: "throttled-battle", version: 1 };
    let state = { battle, result: null, isPending: true };
    const actionInFlightRef = { current: true };
    let pendingAction: string | undefined = actionId;
    let tutorialAdvances = 0;
    const toasts: object[] = [];
    const settlements: unknown[][] = [];
    const error = {
      message: MUTATION_RATE_LIMIT_MESSAGE,
      data: { code: "TOO_MANY_REQUESTS" },
    };
    const input = { battleId: battle.id, actionId };
    let options!: {
      onError: (failure: typeof error, variables: typeof input) => void;
      onSettled: (
        data: undefined,
        failure: typeof error,
        variables: typeof input,
      ) => void;
    };
    runInScope(handlers, {
      api: {
        combat: {
          performAction: {
            useMutation: (value: typeof options) => {
              options = value;
              return {};
            },
          },
        },
      },
      battleRef: { current: battle },
      actionInFlightRef,
      setPendingAction: (value: string | undefined) => {
        pendingAction = value;
      },
      setBattleState: (update: (current: typeof state) => typeof state) => {
        state = update(state);
      },
      showMutationToast: (toast: object) => toasts.push(toast),
      settleAction: (...args: unknown[]) => settlements.push(args),
      currentStep: { onCombatWin: "next-step" },
      handleNextStepAsync: async () => {
        tutorialAdvances++;
      },
    });
    document.body.style.cursor = "wait";
    options.onError(error, input);
    options.onSettled(undefined, error, input);
    expect(state).toEqual({ battle, result: null, isPending: false });
    expect(actionInFlightRef.current).toBe(false);
    expect(pendingAction).toBeUndefined();
    expect(document.body.style.cursor).toBe("default");
    expect(settlements).toEqual([
      [battle.id, { battle: undefined, result: undefined }, true],
    ]);
    expect(toasts).toEqual(
      actionId ? [{ success: false, message: MUTATION_RATE_LIMIT_MESSAGE }] : [],
    );
    expect(tutorialAdvances).toBe(0);
  },
);

it.each([false, true])(
  "displays committed rewards before history recovery and retains them if recovery fails=%s",
  async (fails) => {
    const handlers = sliceCall(
      source,
      /const \{\s*mutate: mutateAction,\s*isPending\s*\}\s*=\s*api\.combat\.performAction\.useMutation\(/,
    );
    const battle = { id: "settled-arena", version: 2, extraState: {} };
    const result = { outcome: "Won", notifications: [] };
    let state: {
      battle: typeof battle;
      result: typeof result | null;
      isPending: boolean;
    } = { battle, result: null, isPending: true };
    let heldResultVersion: number | undefined;
    let options!: {
      onSuccess: (data: object, input: object, context: object) => Promise<void>;
      onError: (error: Error, input: { battleId: string }) => void;
    };
    const { promise: held, resolve: finish } = deferred<void>();
    const events: string[] = [];
    runInScope(handlers, {
      api: {
        combat: {
          performAction: {
            useMutation: (value: typeof options) => {
              options = value;
              return {};
            },
          },
        },
      },
      battleRef: { current: battle },
      resultRef: { current: null },
      completionRevisionRef: { current: null },
      suid: "player",
      actionInFlightRef: { current: true },
      setPendingAction() {},
      setHeldResultVersion: (version: number) => {
        heldResultVersion = version;
      },
      combat: { scene: { current: {} } },
      resolveControlledActorId: () => "player",
      haptics: { notify() {} },
      setBattleState: (
        update: typeof state | ((current: typeof state) => typeof state),
      ) => {
        state = typeof update === "function" ? update(state) : update;
        events.push("result");
      },
      setBattleAtom() {},
      publishBattle() {},
      currentStep: { onCombatWin: "next-step" },
      updateLogs: async () => {
        events.push("history");
        await held;
        if (fails) throw new Error("History unavailable");
      },
      handleNextStepAsync: async () => {
        events.push("tutorial");
      },
    });
    const pending = options.onSuccess(
      {
        updateClient: true,
        battleUpdate: battle,
        result,
        logEntries: [],
        updatedQuestIds: [],
      },
      { battleId: battle.id },
      {},
    );
    expect(state.result).toBe(result);
    expect(state.isPending).toBe(false);
    expect(heldResultVersion).toBe(battle.version);
    expect(events).toEqual(["result", "history"]);
    finish();
    if (fails) {
      await expect(pending).rejects.toThrow("History unavailable");
      options.onError(new Error("History unavailable"), { battleId: battle.id });
      expect(state.result).toBe(result);
    } else {
      await pending;
      expect(events).toEqual(["result", "history", "tutorial"]);
    }
  },
);

it("retains a peer's terminal result when an earlier action response arrives", async () => {
  const handlers = sliceCall(
    source,
    /const \{\s*mutate: mutateAction,\s*isPending\s*\}\s*=\s*api\.combat\.performAction\.useMutation\(/,
  );
  const battle = { id: "shared", version: 3 };
  const result = { outcome: "Won" };
  let state = { battle, result, isPending: true };
  let success!: (data: object) => Promise<void>;
  runInScope(handlers, {
    api: {
      combat: {
        performAction: {
          useMutation: (options: { onSuccess: typeof success }) => {
            success = options.onSuccess;
            return {};
          },
        },
      },
    },
    resultRef: { current: result },
    actionInFlightRef: { current: true },
    setPendingAction() {},
    combat: { scene: { current: {} } },
    setBattleState: (update: (current: typeof state) => typeof state) => {
      state = update(state);
    },
  });
  await success({
    updateClient: true,
    battleUpdate: { ...battle, version: 2 },
    result: null,
  });
  expect(state).toEqual({ battle, result, isPending: false });
});

it("goes on to a decided battle's result when its field is tapped", () => {
  const body = sliceExpressionAfter(
    source,
    /const onTap = \(target: TerrainHex \| undefined, character\?: CombatHover\) => /,
  );
  let skips = 0;
  let actions = 0;
  const scope = {
    onTap: (_target: object | undefined, _character?: object) => {},
    resultRef: { current: { outcome: "Won" } as object | null },
    skipResultHold: () => {
      skips++;
    },
    touchDetailsOpenRef: { current: false },
    suppressClickUntilRef: { current: 0 },
    battleRef: { current: null },
    actionRef: { current: undefined },
    gridRef: { current: null },
    userIdRef: { current: "player" },
    precomputedActionsRef: { current: [] },
    timeDiff: 0,
    suid: "player",
    config: { showAggro: false },
    aggro: new Map(),
    setReachMiss() {},
    setAggroTarget() {},
    inspectsBattlefieldTap: () => false,
    validateActionTarget: () => ({ isValid: false }),
    performAction: () => {
      actions++;
    },
  };
  runInScope(`onTap = (target, character) => ${body};`, scope);
  // Dismissing a long-press inspection tooltip does not skip the final replay.
  scope.touchDetailsOpenRef.current = true;
  scope.onTap({ col: 1, row: 1 }, { userId: "enemy" });
  expect(skips).toBe(0);
  scope.touchDetailsOpenRef.current = false;
  scope.suppressClickUntilRef.current = Date.now() + 600;
  scope.onTap({ col: 1, row: 1 }, { userId: "enemy" });
  expect(skips).toBe(0);
  scope.suppressClickUntilRef.current = 0;
  // The deciding blow's replay is skipped even if cursor is still wait, and acts on nothing else.
  document.body.style.cursor = "wait";
  scope.onTap({ col: 1, row: 1 }, { userId: "enemy" });
  expect(skips).toBe(1);
  expect(actions).toBe(0);
  // Tapping non-hex canvas space (sky, rim, margins) also skips the held replay.
  scope.onTap(undefined);
  expect(skips).toBe(2);
  expect(actions).toBe(0);
  document.body.style.cursor = "default";
  // In a live battle, a hex tap is the player's move and an off-hex tap is a no-op.
  scope.resultRef.current = null;
  scope.onTap(undefined);
  scope.onTap({ col: 1, row: 1 });
  expect(skips).toBe(2);
  expect(actions).toBe(0);
});
