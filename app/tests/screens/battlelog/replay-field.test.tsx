import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import { type GameAsset, gameAsset } from "@/drizzle/schema";
import * as characterModels from "@/hooks/characterModels";
import * as gameSettings from "@/layout/GameSettings";
import type { ReturnedBattle } from "@/libs/combat/types";
import * as combatScene from "@/libs/rendering/world3d/combat";
import BattleReplayField from "@/screens/battlelog/BattleReplayField";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { makeBattleUser, makeCompleteBattle, tableDefaults } from "../../setup/combat";
import { deferred } from "../../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";

type SceneOptions = Parameters<typeof combatScene.createWorldCombatScene>[0];
const instances: {
  options: SceneOptions;
  canvas: HTMLCanvasElement;
  dispose: ReturnType<typeof vi.fn>;
  refresh: ReturnType<typeof vi.fn>;
  seek: ReturnType<typeof vi.fn>;
  zoomBy: ReturnType<typeof vi.fn>;
  resetCamera: ReturnType<typeof vi.fn>;
  setCameraTurn: ReturnType<typeof vi.fn>;
}[] = [];
const measurements = new WeakMap<Element, () => void>();
let queryClient: QueryClient;
const audio = {
  audioEnabled: false,
  sfxOn: false,
  setMusicEnabled: vi.fn(async (_enabled: boolean) => {}),
  setSfxEnabled: vi.fn((_enabled: boolean) => {}),
};

beforeEach(() => {
  installBrowserGlobals({
    resizeObserver: class {
      constructor(private measure: () => void) {}
      observe(element: Element) {
        measurements.set(element, this.measure);
      }
      disconnect() {}
    },
  });
  instances.length = 0;
  audio.setMusicEnabled.mockClear();
  audio.setSfxEnabled.mockClear();
  audio.audioEnabled = false;
  audio.sfxOn = false;
  vi.spyOn(gameSettings, "useGameSettings").mockImplementation(() => audio as never);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  Object.assign(vi.spyOn(client, "api" as never), { misc: testApi.misc });
  vi.spyOn(characterModels, "useCharacterModelSources").mockReturnValue(
    async () => ({}),
  );
  vi.spyOn(combatScene, "createWorldCombatScene").mockImplementation(
    async (options) => {
      const canvas = document.createElement("canvas");
      options.mount.appendChild(canvas);
      const instance = {
        options,
        canvas,
        dispose: vi.fn(() => canvas.remove()),
        refresh: vi.fn(),
        seek: vi.fn(),
        zoomBy: vi.fn(),
        resetCamera: vi.fn(),
        setCameraTurn: vi.fn(),
      };
      options.onCameraChange?.({ zoom: 1, minimumZoom: 1, maximumZoom: 3 });
      options.onInvalidateReady?.(instance.refresh);
      instances.push(instance);
      return instance as never;
    },
  );
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const artwork = (id: string) =>
  ({ ...tableDefaults(gameAsset), id, name: id }) as GameAsset;
const first = artwork("first-effect");
const next = artwork("next-effect");
const initialBattle = () =>
  makeCompleteBattle({
    id: "recorded-battle",
    width: 10,
    height: 10,
    usersState: [makeBattleUser("hero")],
  });

const setup = (
  read: (ids: string[]) => unknown,
  completedFrames?: readonly ReturnedBattle[],
) => {
  const trpc = fakeTrpcClient((path, input) => {
    if (path !== "misc.getAllGameAssetNames")
      throw new Error(`Unexpected procedure ${path}`);
    return read((input as { ids: string[] }).ids);
  });
  const onPresent = vi.fn();
  const screen = (
    battle: ReturnedBattle,
    ids: string[],
    seek = 0,
    animate = true,
    resourceBattle = battle,
    actionEntry?: ComponentProps<typeof BattleReplayField>["actionEntry"],
    recording = completedFrames,
    recordedPrevious?: ReturnedBattle,
  ) => (
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <BattleReplayField
        battle={battle}
        completedFrames={recording}
        recordedPrevious={() => recordedPrevious}
        resourceBattle={resourceBattle}
        assetIds={ids}
        animate={animate}
        seek={seek}
        actorId="hero"
        actionEntry={actionEntry}
        onPresent={onPresent}
      />
    </TrpcTestProviders>
  );
  const battle = completedFrames?.[0] ?? initialBattle();
  const view = render(screen(battle, [first.id]));
  return { view, screen, battle, onPresent };
};

const spellRecording = () => {
  const battle = initialBattle();
  const hero = makeBattleUser("hero", {
    spriteAppearance: {
      version: 1,
      body: "male",
      layers: [{ profile: "body", slot: "body", color: "tan" }],
    },
  });
  return [
    { ...battle, usersState: [hero] },
    {
      ...battle,
      usersState: [
        {
          ...hero,
          spriteAction: {
            id: "cast",
            animation: "spellcast",
            latitude: 0,
            longitude: 1,
          },
        },
      ],
    },
  ] satisfies ReturnedBattle[];
};

it("plans the caster before the first action and keeps the field through a seek", async () => {
  const frames = spellRecording();
  const { view, screen } = setup(() => [first], frames);
  await waitFor(() => expect(instances).toHaveLength(1));
  expect(instances[0]!.options.fittedFighters).toEqual(
    new Map([["hero", { cues: new Set(["spellcast"]) }]]),
  );
  view.rerender(screen(frames[1]!, [first.id], 1, false));
  expect(instances).toHaveLength(1);
});

it("keeps live fighter planning when a recording completes during a cast", async () => {
  const read = vi.fn(() => [first]);
  const { view, screen } = setup(read);
  await waitFor(() => expect(instances).toHaveLength(1));
  const field = instances[0]!;
  expect(field.options.fittedFighters).toBe("live");
  expect(field.options.getSnapshot().completedFighters).toBeUndefined();
  const frames = spellRecording();
  const cast = frames[1]!;
  view.rerender(
    screen(cast, [first.id], 0, true, cast, undefined, undefined, frames[0]),
  );
  expect(field.options.getSnapshot().recordedPrevious?.(1)).toBe(frames[0]);
  view.rerender(screen(cast, [first.id], 0, true, cast, undefined, frames));
  expect(field.options.getSnapshot().completedFighters).toEqual(
    new Map([["hero", { cues: new Set(["spellcast"]) }]]),
  );
  expect(field.options.getSnapshot().battle).toBe(cast);
  view.rerender(
    screen(frames[0]!, [first.id], 1, false, frames[0]!, undefined, frames),
  );
  expect(instances).toHaveLength(1);
  expect(field.dispose).not.toHaveBeenCalled();
  expect(field.options.fittedFighters).toBe("live");
  expect(read).toHaveBeenCalledTimes(1);
});

it("draws the battlefield while the first artwork request is pending", async () => {
  const waiting = deferred<GameAsset[]>();
  const { view } = setup(() => waiting.promise);
  await waitFor(() => expect(instances).toHaveLength(1));
  const instance = instances[0]!;
  expect(view.container.querySelector("canvas")).toBe(instance.canvas);
  expect(instance.options.getSnapshot().assets).toEqual([]);
  expect(instance.options.getSnapshot().requestedIds.size).toBe(0);
  await act(async () => waiting.resolve([first]));
  await waitFor(() => expect(instance.options.getSnapshot().assets).toEqual([first]));
  expect(instances).toHaveLength(1);
  expect(instance.dispose).not.toHaveBeenCalled();
});

it("offers quick audio toggles using the shared settings actions and state", async () => {
  const { view, screen, battle } = setup(() => [first]);
  await view.findByRole("group", { name: "Battlefield audio" });
  fireEvent.click(view.getByRole("button", { name: "Unmute music" }));
  expect(audio.setMusicEnabled).toHaveBeenLastCalledWith(true);
  fireEvent.click(view.getByRole("button", { name: "Unmute combat sounds" }));
  expect(audio.setSfxEnabled).toHaveBeenLastCalledWith(true);
  audio.audioEnabled = true;
  audio.sfxOn = true;
  view.rerender(screen(battle, [first.id]));
  fireEvent.click(view.getByRole("button", { name: "Mute music" }));
  expect(audio.setMusicEnabled).toHaveBeenLastCalledWith(false);
  fireEvent.click(view.getByRole("button", { name: "Mute combat sounds" }));
  expect(audio.setSfxEnabled).toHaveBeenLastCalledWith(false);
  expect(instances).toHaveLength(1);
});

it("renders settled originals at their recorded health without altering the raw replay or replacing the canvas", async () => {
  const { view, screen, battle } = setup(() => [first]);
  await waitFor(() => expect(instances).toHaveLength(1));
  const instance = instances[0]!;
  const settled = {
    ...battle,
    version: battle.version + 1,
    usersState: [
      { ...battle.usersState[0]!, isOriginal: true, leftBattle: true, curHealth: 80 },
      makeBattleUser("opponent", { isOriginal: true, leftBattle: true, curHealth: 0 }),
    ],
  };
  view.rerender(screen(settled, [first.id], 1, false));
  expect(
    instance.options
      .getSnapshot()
      .battle.usersState.map((user) => [user.curHealth, user.leftBattle]),
  ).toEqual([
    [80, false],
    [0, false],
  ]);
  expect(settled.usersState.map((user) => user.leftBattle)).toEqual([true, true]);
  expect(instances).toHaveLength(1);
  expect(view.container.querySelector("canvas")).toBe(instance.canvas);
});

it("keeps replay announcements clear of the camera as the gauge spacing changes", async () => {
  const { view } = setup(() => [first]);
  const camera = await view.findByRole("group", { name: "Battlefield camera" });
  expect(camera.hasAttribute("data-map-hud")).toBe(true);
  const row = camera.parentElement!;
  const instance = instances[0]!;
  await waitFor(() => expect(instance.options.getSnapshot().assets).toEqual([first]));
  instance.seek.mockClear();
  row.style.bottom = "7.8px";
  let height = 76;
  Object.defineProperty(row, "offsetHeight", { get: () => height });
  act(measurements.get(row)!);
  expect(instance.options.getSnapshot().presentationBottomInset).toBeCloseTo(91.6);
  instance.refresh.mockClear();
  height = 45;
  act(measurements.get(row)!);
  expect(instance.options.getSnapshot().presentationBottomInset).toBeCloseTo(60.6);
  expect(instance.refresh).toHaveBeenCalled();
  expect(instance.seek).not.toHaveBeenCalled();
  expect(instances).toHaveLength(1);
});

it("offers read-only camera gestures and bounded zoom controls without restarting playback", async () => {
  const { view, screen, battle } = setup(() => [first]);
  await view.findByRole("group", { name: "Battlefield camera" });
  const instance = instances[0]!;
  expect(instance.options.interactive).toBe(true);
  expect(instance.options.fillViewport).toBe(true);
  expect(instance.options.initialZoom).toBeNull();
  fireEvent.keyDown(document, { key: "q" });
  expect(instance.setCameraTurn).toHaveBeenLastCalledWith(-1);
  fireEvent.keyUp(document, { key: "q" });
  expect(instance.setCameraTurn).toHaveBeenLastCalledWith(0);
  expect(instance.options.getSnapshot().inspect).toBe(false);
  expect(instance.options.getSnapshot().actions).toEqual([]);
  expect(
    (view.getByRole("button", { name: "Zoom out" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
  expect(instance.zoomBy).toHaveBeenLastCalledWith(1.25);
  act(() =>
    instance.options.onCameraChange?.({ zoom: 1.25, minimumZoom: 1, maximumZoom: 3 }),
  );
  expect(view.getByLabelText("Battlefield zoom").textContent).toBe("125%");
  fireEvent.click(view.getByRole("button", { name: "Zoom out" }));
  expect(instance.zoomBy).toHaveBeenLastCalledWith(0.8);
  view.rerender(screen({ ...battle, version: battle.version + 1 }, [first.id], 1));
  expect(instances).toHaveLength(1);
  expect(view.container.querySelector("canvas")).toBe(instance.canvas);
  expect(view.getByLabelText("Battlefield zoom").textContent).toBe("125%");
  act(() =>
    instance.options.onCameraChange?.({ zoom: 3, minimumZoom: 0.5, maximumZoom: 3 }),
  );
  expect(
    (view.getByRole("button", { name: "Zoom in" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(view.getByLabelText("Battlefield zoom").textContent).toBe("300%");
  fireEvent.click(view.getByRole("button", { name: "Fit battlefield" }));
  expect(instance.resetCamera).toHaveBeenCalledTimes(1);
});

it("supplies only the performed public action to its cue without replacing the scene", async () => {
  const { view, screen, battle } = setup(() => [first]);
  await waitFor(() => expect(instances).toHaveLength(1));
  const actor = {
    ...battle.usersState[0]!,
    spriteAction: {
      id: "recorded-cue",
      animation: "slash" as const,
      longitude: 2,
      latitude: 3,
    },
  };
  const nextBattle = { ...battle, usersState: [actor], version: battle.version + 1 };
  const entry = {
    userId: "hero",
    actionId: "recorded-jutsu",
    battleVersion: 1,
    battleRound: 4,
    description: "Public cast",
    replay: {
      format: 2 as const,
      kind: "step" as const,
      previousVersion: 0,
      action: { name: "Recorded flame", type: "jutsu" as const, image: "", apCost: 40 },
    },
  };
  view.rerender(screen(nextBattle, [first.id], 0, true, nextBattle, entry));
  const action = instances[0]!.options.getSnapshot().presentationAction;
  expect(instances[0]!.options.getSnapshot().recordedVersion).toBe(1);
  expect(action).toMatchObject({
    actorId: "hero",
    cueId: "recorded-cue",
    name: "Recorded flame",
    round: 4,
    apCost: 40,
    type: "jutsu",
  });
  expect(action?.target).toBeTruthy();
  expect(instances[0]!.options.getSnapshot().targetTiles).toHaveLength(1);
  expect(instances[0]!.options.getSnapshot().replayActorId).toBe("hero");
  const hidden = { ...nextBattle, usersState: [{ ...actor, hidden: true }] };
  view.rerender(screen(hidden, [first.id], 0, true, hidden, entry));
  expect(instances[0]!.options.getSnapshot().presentationAction).toBeUndefined();
  expect(instances[0]!.options.getSnapshot().targetTiles).toEqual([]);
  expect(instances[0]!.options.getSnapshot().replayActorId).toBeUndefined();
  expect(instances).toHaveLength(1);
});

it("keeps the same canvas and loaded artwork as replay actions request more assets", async () => {
  const waiting = deferred<GameAsset[]>();
  const { view, screen, battle } = setup((ids) =>
    ids.includes(next.id) ? waiting.promise : [first],
  );
  await waitFor(() => expect(instances).toHaveLength(1));
  const instance = instances[0]!;
  await waitFor(() => expect(instance.options.getSnapshot().assets).toEqual([first]));
  view.rerender(
    screen({ ...battle, version: battle.version + 1 }, [first.id, next.id]),
  );
  expect(view.container.querySelector("canvas")).toBe(instance.canvas);
  expect(instance.options.getSnapshot().assets).toEqual([first]);
  expect([...instance.options.getSnapshot().requestedIds]).toEqual([first.id]);
  expect(instance.dispose).not.toHaveBeenCalled();
  await act(async () => waiting.resolve([first, next]));
  await waitFor(() =>
    expect(instance.options.getSnapshot().assets).toEqual([first, next]),
  );
  expect([...instance.options.getSnapshot().requestedIds]).toEqual([first.id, next.id]);
  expect(instances).toHaveLength(1);
  expect(instance.refresh).toHaveBeenCalled();
  expect(instance.dispose).not.toHaveBeenCalled();
});

it("keeps the field usable through an artwork failure and retry", async () => {
  const failed = deferred<GameAsset[]>();
  const retry = deferred<GameAsset[]>();
  let attempts = 0;
  const { view, screen, battle, onPresent } = setup((ids) =>
    ids.includes(next.id)
      ? ++attempts === 1
        ? failed.promise
        : retry.promise
      : [first],
  );
  await waitFor(() => expect(instances).toHaveLength(1));
  const instance = instances[0]!;
  await waitFor(() => expect(instance.options.getSnapshot().assets).toEqual([first]));
  await waitFor(() => expect(onPresent).toHaveBeenCalled());
  onPresent.mockClear();
  view.rerender(screen(battle, [first.id, next.id]));
  await act(async () => failed.reject(new Error("Artwork is temporarily unavailable")));
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("artwork"));
  expect(view.container.querySelector("canvas")).toBe(instance.canvas);
  expect(instance.options.getSnapshot().assets).toEqual([first]);
  expect(onPresent).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(attempts).toBe(2));
  expect(instance.dispose).not.toHaveBeenCalled();
  await act(async () => retry.resolve([first, next]));
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
  expect(instance.options.getSnapshot().assets).toEqual([first, next]);
  expect(instances).toHaveLength(1);
  view.unmount();
  expect(instance.dispose).toHaveBeenCalledTimes(1);
});

it("recreates the scene only for a different battle and does not carry its artwork over", async () => {
  const waiting = deferred<GameAsset[]>();
  const { view, screen, battle } = setup((ids) =>
    ids.includes(next.id) ? waiting.promise : [first],
  );
  await waitFor(() => expect(instances).toHaveLength(1));
  const previous = instances[0]!;
  await waitFor(() => expect(previous.options.getSnapshot().assets).toEqual([first]));
  view.rerender(screen({ ...battle, id: "another-battle" }, [next.id]));
  await waitFor(() => expect(instances).toHaveLength(2));
  const current = instances[1]!;
  expect(previous.dispose).toHaveBeenCalledTimes(1);
  expect(view.container.querySelector("canvas")).toBe(current.canvas);
  expect(current.options.getSnapshot().assets).toEqual([]);
  expect(current.options.getSnapshot().requestedIds.size).toBe(0);
  await act(async () => waiting.resolve([next]));
  await waitFor(() => expect(current.options.getSnapshot().assets).toEqual([next]));
  expect([...current.options.getSnapshot().requestedIds]).toEqual([next.id]);
});

it("seeks and pauses in place without rebuilding the scene", async () => {
  const { view, screen, battle } = setup(() => [first]);
  await waitFor(() => expect(instances).toHaveLength(1));
  const instance = instances[0]!;
  await waitFor(() => expect(instance.seek).toHaveBeenCalled());
  instance.seek.mockClear();
  view.rerender(
    screen({ ...battle, version: battle.version + 1 }, [first.id], 1, false),
  );
  expect(instance.seek).toHaveBeenCalledTimes(1);
  expect(instance.options.getSnapshot().active).toBe(false);
  expect(view.container.querySelector("canvas")).toBe(instance.canvas);
  expect(instances).toHaveLength(1);
  expect(instance.dispose).not.toHaveBeenCalled();
});

it("applies shared battlefield preferences without replacing the canvas or seeking", async () => {
  const keys = [
    "showGridNumbers",
    "combatShowHexOutlines",
    "combatResourceBarsVisibility",
  ];
  const saved = keys.map((key) => localStorage.getItem(key));
  const update = (key: string, value: unknown) =>
    act(() => {
      window.dispatchEvent(
        new window.CustomEvent("localStorageSync", {
          detail: { key, value: JSON.stringify(value) },
        }),
      );
    });
  try {
    localStorage.setItem(keys[0]!, "false");
    localStorage.setItem(keys[1]!, "false");
    localStorage.setItem(keys[2]!, '"off"');
    const { view } = setup(() => [first]);
    await waitFor(() => expect(instances).toHaveLength(1));
    const instance = instances[0]!;
    await waitFor(() => expect(instance.options.getSnapshot().assets).toEqual([first]));
    instance.seek.mockClear();
    instance.refresh.mockClear();
    expect(instance.options.getSnapshot().showGridNumbers).toBe(false);
    expect(instance.options.getSnapshot().showHexOutlines).toBe(false);
    update(keys[0]!, true);
    update(keys[1]!, true);
    expect(instance.options.getSnapshot().showGridNumbers).toBe(true);
    expect(instance.options.getSnapshot().showHexOutlines).toBe(true);
    expect(instance.refresh).toHaveBeenCalled();
    expect(instance.seek).not.toHaveBeenCalled();
    expect(instance.dispose).not.toHaveBeenCalled();
    expect(view.container.querySelector("canvas")).toBe(instance.canvas);
  } finally {
    keys.forEach((key, index) => {
      const value = saved[index];
      if (value === null || value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    });
  }
});

it("shows the presented fighter's resources and hides them with the shared preference", async () => {
  const saved = localStorage.getItem("combatResourceBarsVisibility");
  localStorage.setItem("combatResourceBarsVisibility", '"on"');
  try {
    const { view, screen, battle } = setup(() => [first]);
    const shown = {
      ...battle,
      activeUserId: "hero",
      usersState: [
        makeBattleUser("hero", { username: "Hero", curHealth: 80, maxHealth: 100 }),
      ],
    };
    await waitFor(() => expect(instances).toHaveLength(1));
    view.rerender(
      screen(
        {
          ...shown,
          version: battle.version + 1,
          usersState: [makeBattleUser("hero", { curHealth: 40 })],
        },
        [first.id],
        0,
        true,
        shown,
      ),
    );
    expect(
      view
        .getByRole("progressbar", { name: "Hero: Health" })
        .getAttribute("aria-valuenow"),
    ).toBe("80");
    expect(view.getByRole("progressbar", { name: "Hero: Chakra" })).toBeTruthy();
    expect(view.getByRole("progressbar", { name: "Hero: Stamina" })).toBeTruthy();
    act(() =>
      window.dispatchEvent(
        new window.CustomEvent("localStorageSync", {
          detail: { key: "combatResourceBarsVisibility", value: '"off"' },
        }),
      ),
    );
    expect(view.queryByRole("progressbar", { name: "Hero: Health" })).toBeNull();
    expect(instances).toHaveLength(1);
  } finally {
    if (saved === null) localStorage.removeItem("combatResourceBarsVisibility");
    else localStorage.setItem("combatResourceBarsVisibility", saved);
  }
});

it("identifies a recorded summon without implying spectator control", async () => {
  const { view, screen, battle } = setup(async () => []);
  await waitFor(() => expect(instances).toHaveLength(1));
  const actor = battle.usersState[0]!;
  view.rerender(
    screen(
      {
        ...battle,
        activeUserId: actor.userId,
        usersState: [{ ...actor, username: "Kuro", isSummon: true }],
      },
      [],
    ),
  );
  expect(await view.findByText("Summon · Kuro")).toBeTruthy();
  expect(view.queryByText(/Controlling/)).toBeNull();
});

it("does not render a hidden active fighter's resource gauges", async () => {
  const { view, screen, battle } = setup(() => []);
  await waitFor(() => expect(instances).toHaveLength(1));
  const actor = battle.usersState[0]!;
  view.rerender(
    screen(
      {
        ...battle,
        activeUserId: actor.userId,
        usersState: [{ ...actor, hidden: true }],
      },
      [],
    ),
  );
  expect(view.queryByRole("progressbar")).toBeNull();
});

it("invalidates a paused field when artwork arrives before scene initialization resolves", async () => {
  const artworkReady = deferred<GameAsset[]>();
  const sceneReady = deferred<void>();
  const refresh = vi.fn();
  const dispose = vi.fn();
  let snapshot: SceneOptions["getSnapshot"] | undefined;
  vi.spyOn(combatScene, "createWorldCombatScene").mockImplementationOnce(
    async (options) => {
      snapshot = options.getSnapshot;
      const canvas = document.createElement("canvas");
      options.mount.appendChild(canvas);
      options.onInvalidateReady?.(refresh);
      await sceneReady.promise;
      return {
        canvas,
        dispose,
        refresh,
        seek: vi.fn(),
        setCameraTurn: vi.fn(),
      } as never;
    },
  );
  const { view } = setup(() => artworkReady.promise);
  await waitFor(() => expect(snapshot).toBeFunction());
  refresh.mockClear();
  expect(view.queryByRole("group", { name: "Battlefield camera" })).toBeNull();
  await act(async () => artworkReady.resolve([first]));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(snapshot!().assets).toEqual([first]);
  await act(async () => sceneReady.resolve());
  view.unmount();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("uses provider sound state even when browser storage cannot save a mute", async () => {
  audio.sfxOn = true;
  const { view, screen, battle } = setup(() => []);
  await waitFor(() => expect(instances).toHaveLength(1));
  const scene = instances[0]!;
  expect(scene.options.getSnapshot().sound).toBe(true);
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage unavailable");
  });
  audio.sfxOn = false;
  view.rerender(screen(battle, []));
  expect(view.getByRole("button", { name: "Unmute combat sounds" })).toBeTruthy();
  expect(scene.options.getSnapshot().sound).toBe(false);
  expect(instances).toHaveLength(1);
  write.mockRestore();
});
