import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import { IMG_BASIC_ATTACK, IMG_BASIC_CLEANSE } from "@/drizzle/constants";
import { useBattleReplay } from "@/hooks/useBattleReplay";
import * as mediaQuery from "@/hooks/useMediaQuery";
import * as ContentBox from "@/layout/ContentBox";
import * as globalAudio from "@/layout/GlobalAudioProvider";
import { PRIVATE_COMMANDER_MESSAGE, PRIVATE_SPAR_MESSAGE } from "@/libs/battlePrivacy";
import { captureBattleReplay, createBattleReplayRecorder } from "@/libs/combat/replay";
import { BattleLogScreen } from "@/screens/battlelog/BattleLogScreen";
import { BattleReplayPlayer } from "@/screens/battlelog/BattleReplay";
import * as ReplayField from "@/screens/battlelog/BattleReplayField";
import { ReplayNotifications } from "@/screens/battlelog/ReplayTimeline";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../setup/combat";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;
const restoreFullscreen: (() => void)[] = [];
const battleId = "recorded-battle";
const BattleReplay = ({
  battleId,
  isActive,
}: {
  battleId: string;
  isActive?: boolean;
}) => {
  const replay = useBattleReplay(battleId);
  return <BattleReplayPlayer battleId={battleId} isActive={isActive} replay={replay} />;
};
const socketHandlers = new Map<
  string,
  (payload?: { finished?: boolean; version?: number }) => void
>();

beforeEach(() => {
  installBrowserGlobals();
  window.location.hash = "";
  window.localStorage.removeItem("combatLogDarkMode");
  socketHandlers.clear();
  queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    combat: testApi.combat,
    reports: testApi.reports,
    profile: testApi.profile,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(globalAudio, "useGlobalAudio").mockReturnValue({} as never);
  mockUserContextValue({
    data: { userId: "hero", role: "USER", showBattleDescription: true },
    pusher: {
      channel: () => undefined,
      subscribe: () => ({
        subscribed: true,
        bind: (event: string, handler: () => void) =>
          socketHandlers.set(event, handler),
        unbind: (event: string) => socketHandlers.delete(event),
      }),
      unsubscribe: vi.fn(),
      connection: { bind: vi.fn(), unbind: vi.fn() },
    },
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, headerStartContent, topRightContent, topRightItems }) => (
      <section>
        <header data-testid="battle-header">
          {headerStartContent}
          {topRightContent}
          {topRightItems?.map((item) => (
            <div key={item.key}>{item.node}</div>
          ))}
        </header>
        {children}
      </section>
    ),
  );
});

afterEach(async () => {
  cleanup();
  for (const restore of restoreFullscreen.splice(0)) restore();
  await flushRadixFocus();
  restoreBrowserGlobals();
  queryClient.clear();
  window.location.hash = "";
  vi.restoreAllMocks();
});

const setup = ({
  readReplay = (_input: unknown): unknown => ({ entries: [], nextCursor: undefined }),
  readHistory = (): unknown => null,
  readEntries = (): unknown => [],
}: {
  readReplay?: (input: unknown) => unknown;
  readHistory?: () => unknown;
  readEntries?: () => unknown;
} = {}) => {
  const reads: string[] = [];
  const trpc = fakeTrpcClient((path, input) => {
    reads.push(path);
    if (path === "combat.getBattleHistoryEntry") return readHistory();
    if (path === "combat.getBattleReplay") return readReplay(input);
    if (path === "combat.getBattleEntries") return readEntries();
    throw new Error(`Unexpected procedure ${path}`);
  });
  const screen = () => (
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <BattleLogScreen params={{ battleid: battleId }} />
    </TrpcTestProviders>
  );
  return { view: render(screen()), screen, reads };
};

const actionButton = (view: ReturnType<typeof render>, index: number) =>
  within(view.getByRole("region", { name: "Action timeline" })).getByRole("button", {
    name: index === 0 ? "Battle start" : new RegExp(`^Action ${index} by `),
  });

const selectedAction = (view: ReturnType<typeof render>) => {
  const selected = view
    .getByRole("region", { name: "Action timeline" })
    .querySelector('[aria-current="step"]');
  const label = selected?.getAttribute("aria-label");
  return label === "Battle start" ? "0" : /^Action (\d+) by /.exec(label ?? "")?.[1];
};

const selectAction = (view: ReturnType<typeof render>, index: number) => {
  fireEvent.keyDown(actionButton(view, Math.max(0, index - 1)), {
    key: index === 0 ? "Home" : "ArrowRight",
  });
};

const makeRecording = (
  complete = false,
  healthValues = [80, 60, 40],
  withOpponent = false,
) => {
  const battle = makeCompleteBattle({
    version: 1,
    usersState: [
      makeBattleUser("hero", { curHealth: 100, maxHealth: 100 }),
      ...(withOpponent
        ? [
            makeBattleUser("opponent", {
              username: "Opponent",
              direction: "right",
              curHealth: 200,
              maxHealth: 200,
            }),
          ]
        : []),
    ],
  });
  const start = {
    format: 2 as const,
    kind: "start" as const,
    state: captureBattleReplay(battle),
  };
  const recorder = createBattleReplayRecorder(battle);
  const steps = healthValues.map((health, index) => {
    battle.usersState[0]!.curHealth = health;
    return recorder.record(battle, index + 1);
  });
  if (complete) recorder.finish(battle, true);
  return [start, ...steps].map((replay, index) => ({
    id: `action-${index}`,
    userId: "hero",
    battleVersion: index === 0 ? -1 : index,
    battleRound: index + 1,
    description: `Recorded action ${index}`,
    appliedEffects: [],
    replay,
  }));
};

const makeDuelRecording = (complete = false) =>
  makeRecording(complete, undefined, true);

it("keeps fighter colors, AP, modifiers, effect timing and icon selections aligned with the selected frame", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const buff = makeEffect(
    "increasedamagegiven",
    { power: 20, calculation: "percentage", rounds: 2 },
    {
      id: "buff",
      creatorId: "hero",
      targetId: "hero",
      isNew: false,
      castThisRound: false,
    },
  );
  const debuff = makeEffect(
    "decreasedamagegiven",
    { power: 5, calculation: "percentage", rounds: 2 },
    {
      id: "debuff",
      creatorId: "rival",
      targetId: "hero",
      isNew: false,
      castThisRound: false,
    },
  );
  const pending = makeEffect(
    "increasedamagetaken",
    { power: 25, calculation: "percentage", rounds: 2 },
    {
      id: "pending",
      creatorId: "hero",
      targetId: "rival",
      isNew: true,
      castThisRound: true,
    },
  );
  const battle = makeCompleteBattle({
    round: 1,
    version: 1,
    activeUserId: "hero",
    usersState: [
      makeBattleUser("hero", {
        username: "Hero",
        direction: "left",
        actionPoints: 100,
      }),
      makeBattleUser("rival", {
        username: "Rival",
        direction: "right",
        actionPoints: 80,
      }),
    ],
    usersEffects: [buff, debuff, pending],
  });
  const start = {
    format: 2 as const,
    kind: "start" as const,
    state: captureBattleReplay(battle),
  };
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.actionPoints = 83;
  battle.activeUserId = "rival";
  const first = recorder.record(battle, 1, {
    name: "Flame",
    image: IMG_BASIC_ATTACK,
    type: "jutsu",
    apCost: 17,
  });
  battle.round = 2;
  battle.usersEffects = [{ ...pending, isNew: false, castThisRound: false, rounds: 1 }];
  const final = recorder.record(battle, 2, {
    name: "Cleanse",
    image: IMG_BASIC_CLEANSE,
    type: "item",
    apCost: 15,
  });
  recorder.finish(battle, true);
  const entries = [start, first, final].map((replay, index) => ({
    id: `ui-${index}`,
    userId: index === 2 ? "rival" : "hero",
    actionId: index === 2 ? "cleanse" : "basicAttack",
    battleVersion: index === 0 ? -1 : index,
    battleRound: index === 2 ? 2 : 1,
    description: `Overview action ${index}`,
    appliedEffects: [],
    replay,
  }));
  const { view } = setup({ readReplay: () => ({ entries, nextCursor: undefined }) });
  await view.findByRole("region", { name: "Action timeline" });
  const hero = within(view.getByRole("region", { name: "Hero status" }));
  const rival = within(view.getByRole("region", { name: "Rival status" }));
  expect(hero.getByRole("img", { name: "Hero portrait" })).toBeTruthy();
  expect(hero.getByRole("img", { name: "Hero available AP: 100 AP" })).toBeTruthy();
  expect(
    hero.getByRole("img", { name: "Deals: 5% reduction, 20% increase" }),
  ).toBeTruthy();
  expect(
    within(hero.getByRole("region", { name: "Hero buffs" })).getByText(
      "Increase damage given",
    ),
  ).toBeTruthy();
  expect(
    within(hero.getByRole("region", { name: "Hero debuffs" })).getByText(
      "Decrease damage given",
    ),
  ).toBeTruthy();
  expect(
    rival.getByRole("img", { name: "Takes: 0% reduction, 0% increase" }),
  ).toBeTruthy();
  const next = within(view.getByRole("region", { name: "Next round effects" }));
  expect(next.getByText("Increase damage taken")).toBeTruthy();
  expect(next.getByText("Rival")).toBeTruthy();
  const timeline = within(view.getByRole("region", { name: "Action timeline" }));
  const flame = timeline.getByRole("button", {
    name: "Action 1 by Hero: Flame, 17 AP",
  });
  await act(async () => fireEvent.click(flame));
  expect(flame.getAttribute("aria-current")).toBe("step");
  expect(view.queryByRole("dialog", { name: "Action 1 details" })).toBeNull();
  expect(timeline.getByText("Flame")).toBeTruthy();
  expect(timeline.queryByText("Cleanse")).toBeNull();
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Details for action 1" })),
  );
  const details = within(view.getByRole("dialog", { name: "Action 1 details" }));
  expect(details.getByText("Flame")).toBeTruthy();
  expect(details.getByText("Hero · Round 1")).toBeTruthy();
  expect(details.getByText("17 AP")).toBeTruthy();
  expect(details.getByText(/jutsu/)).toBeTruthy();
  expect(details.getByText("Overview action 1")).toBeTruthy();

  expect(hero.getByRole("img", { name: "Hero available AP: 83 AP" })).toBeTruthy();
  await act(async () =>
    fireEvent.click(
      timeline.getByRole("button", { name: "Action 2 by Rival: Cleanse, 15 AP" }),
    ),
  );
  expect(
    hero.getByRole("img", { name: "Deals: 0% reduction, 0% increase" }),
  ).toBeTruthy();
  expect(
    rival.getByRole("img", { name: "Takes: 0% reduction, 25% increase" }),
  ).toBeTruthy();
  expect(next.getByText("The battle has ended.")).toBeTruthy();
  expect(timeline.queryByText("Flame")).toBeNull();
  expect(timeline.getByText("Cleanse")).toBeTruthy();
  expect(view.queryByRole("dialog", { name: "Action 2 details" })).toBeNull();
  await act(async () => fireEvent.click(flame));
  expect(
    hero.getByRole("img", { name: "Deals: 5% reduction, 20% increase" }),
  ).toBeTruthy();
  await act(async () => fireEvent.keyDown(flame, { key: "ArrowRight" }));
  expect(selectedAction(view)).toBe("2");
  expect(view.queryByRole("dialog", { name: "Action 1 details" })).toBeNull();
  expect(document.activeElement).toBe(actionButton(view, 2));
  fireEvent.keyDown(actionButton(view, 2), { key: "Home" });
  expect(selectedAction(view)).toBe("0");
  fireEvent.keyDown(actionButton(view, 0), { key: "End" });
  expect(selectedAction(view)).toBe("2");
});

it("ends on the final combat action and keeps reward settlement in the Log tab", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <canvas />);
  const battle = makeCompleteBattle({
    round: 6,
    usersState: [
      makeBattleUser("hero", { isOriginal: true, curHealth: 100 }),
      makeBattleUser("opponent", { isOriginal: true, curHealth: 100 }),
    ],
  });
  const start = {
    format: 2 as const,
    kind: "start" as const,
    state: captureBattleReplay(battle),
  };
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.leftBattle = true;
  battle.usersState[1]!.curHealth = 0;
  const lethal = recorder.record(battle, 1, {
    name: "Fireball",
    type: "jutsu",
    image: IMG_BASIC_ATTACK,
    apCost: 40,
  });
  battle.usersState[1]!.leftBattle = true;
  const cleanup = recorder.record(battle, 2);
  recorder.finish(battle, true);
  const entries = [start, lethal, cleanup].map((replay, index) => ({
    id: `ending-${index}`,
    battleVersion: index === 0 ? -1 : index,
    battleRound: 6,
    userId: "hero",
    actionId: index === 0 ? "start" : index === 1 ? "fireball" : "unknown",
    description:
      index === 0
        ? "Battle begins."
        : index === 1
          ? "Fireball strikes the opponent."
          : "Battlefield advances.",
    appliedEffects: [],
    replay,
  }));
  window.location.hash = "#replay=2";
  const { view } = setup({ readReplay: () => ({ entries, nextCursor: undefined }) });
  await view.findByText("Battle finished");
  expect(selectedAction(view)).toBe("1");
  expect(view.getByText("Action 1 / 1 · Round 6")).toBeTruthy();
  expect(view.queryByRole("button", { name: /^Action 2 by / })).toBeNull();
  expect(view.getByText("Replay complete")).toBeTruthy();
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  expect(view.getByText(/Battlefield advances\./)).toBeTruthy();
  expect(view.getByText(/Fireball strikes the opponent\./)).toBeTruthy();
});

it("announces the presented action and turn briefly and clears both on seek", async () => {
  let expire: (() => void) | undefined;
  const schedule = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    delay?: number,
  ) => {
    if (delay === 1600) {
      expire = callback;
      return schedule(() => {}, 60000);
    }
    return schedule(callback, delay);
  }) as typeof schedule);
  const entries = makeRecording(true);
  const battle = makeCompleteBattle({
    activeUserId: "hero",
    usersState: [
      makeBattleUser("hero", { username: "Hero" }),
      makeBattleUser("rival", { username: "Rival" }),
    ],
  });
  const first = {
    ...entries[1]!,
    actionId: "basicAttack",
    replay: {
      format: 2 as const,
      kind: "step" as const,
      previousVersion: 0,
      action: {
        name: "Flame cue",
        image: IMG_BASIC_ATTACK,
        type: "jutsu" as const,
        apCost: 17,
      },
    },
  };
  const second = {
    ...first,
    id: "second-cue",
    replay: { ...first.replay, action: { ...first.replay.action, name: "Second cue" } },
  };
  const view = render(
    <ReplayNotifications
      battle={battle}
      entry={entries[0] as never}
      playing
      seek={0}
    />,
  );
  view.rerender(
    <ReplayNotifications
      battle={{ ...battle, activeUserId: "rival", round: 2 }}
      entry={first}
      playing
      seek={0}
    />,
  );
  expect(view.getByText("Flame cue")).toBeTruthy();
  expect(view.getByText("Rival begins their turn")).toBeTruthy();
  expect(view.getByText(/Hero · 17 AP/)).toBeTruthy();
  expect(expire).toBeDefined();
  act(() => expire!());
  expect(view.queryByText("Flame cue")).toBeNull();
  view.rerender(
    <ReplayNotifications battle={battle} entry={second} playing seek={0} />,
  );
  expect(view.getByText("Second cue")).toBeTruthy();
  view.rerender(<ReplayNotifications battle={battle} entry={first} playing seek={1} />);
  expect(view.queryByText("Second cue")).toBeNull();
  expect(view.queryByText("Flame cue")).toBeNull();
});

it("keeps turn information visible without transient notices under reduced motion", () => {
  vi.spyOn(mediaQuery, "useMediaQuery").mockReturnValue(true);
  const battle = makeCompleteBattle({
    activeUserId: "hero",
    usersState: [makeBattleUser("hero", { username: "Hero" })],
  });
  const entries = makeRecording(true);
  const first = {
    ...entries[1]!,
    actionId: "basicAttack",
    replay: {
      format: 2 as const,
      kind: "step" as const,
      previousVersion: 0,
      action: {
        name: "Reduced motion cue",
        image: IMG_BASIC_ATTACK,
        type: "jutsu" as const,
        apCost: 17,
      },
    },
  };
  const view = render(
    <ReplayNotifications
      battle={battle}
      entry={{ ...entries[0]!, actionId: "start" }}
      playing
      seek={0}
    />,
  );
  view.rerender(
    <ReplayNotifications
      battle={{ ...battle, round: 2 }}
      entry={first}
      playing
      seek={0}
    />,
  );
  expect(view.queryByText("Reduced motion cue")).toBeNull();
  expect(view.getByText("Hero's turn")).toBeTruthy();
  expect(view.getByText(/Round 2/)).toBeTruthy();
});

it("opens Replay and Log tabs without loading interactive combat", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const { view, reads } = setup({
    readReplay: () => ({ entries: makeRecording(true), nextCursor: undefined }),
  });
  await waitFor(() =>
    expect(view.getByRole("region", { name: "Action timeline" })).toBeTruthy(),
  );
  expect(
    within(view.getByRole("tablist", { name: "Battle view" }))
      .getAllByRole("tab")
      .map((tab) => tab.textContent),
  ).toEqual(["Replay", "Log"]);
  expect(view.getByText("Battle start")).toBeTruthy();
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  expect(reads).not.toContain("combat.getBattle");
  expect(reads).not.toContain("combat.getBattleEntries");
});

it("keeps speed, sharing and restart available through playback options", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const { view } = setup({
    readReplay: () => ({ entries: makeRecording(true), nextCursor: undefined }),
  });
  await waitFor(() =>
    expect(view.getByRole("region", { name: "Action timeline" })).toBeTruthy(),
  );
  selectAction(view, 2);
  expect(view.queryByRole("combobox", { name: "Playback speed" })).toBeNull();
  expect(view.queryByRole("button", { name: "Restart replay" })).toBeNull();
  expect(view.queryByRole("button", { name: "Share replay" })).toBeNull();

  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "More playback options" })),
  );
  const options = within(view.getByRole("dialog", { name: "Playback options" }));
  expect(
    (options.getByRole("combobox", { name: "Playback speed" }) as HTMLSelectElement)
      .value,
  ).toBe("2");
  expect(view.queryByRole("slider")).toBeNull();
  expect(
    view
      .getByRole("region", { name: "Playback controls" })
      .contains(view.getByRole("region", { name: "Action timeline" })),
  ).toBe(true);
  fireEvent.click(options.getByRole("button", { name: "Previous action" }));
  expect(selectedAction(view)).toBe("1");
  fireEvent.click(options.getByRole("button", { name: "Next action" }));
  expect(selectedAction(view)).toBe("2");

  fireEvent.change(options.getByRole("combobox", { name: "Playback speed" }), {
    target: { value: "4" },
  });
  fireEvent.click(options.getByRole("button", { name: "Share replay" }));
  await waitFor(() => expect(window.location.hash).toBe("#replay=2"));
  fireEvent.click(options.getByRole("button", { name: "Restart replay" }));
  expect(view.getByText("Battle start")).toBeTruthy();
  expect(selectedAction(view)).toBe("0");
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();

  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "More playback options" })),
  );
  expect(view.queryByRole("dialog", { name: "Playback options" })).toBeNull();
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "More playback options" })),
  );
  expect(
    (view.getByRole("combobox", { name: "Playback speed" }) as HTMLSelectElement).value,
  ).toBe("4");
});

it("keeps the complete log separate from the replay position and retains the replay canvas across tabs", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => (
    <canvas data-testid="replay-canvas" />
  ));
  const entries = makeRecording(true);
  const { view, reads } = setup({
    readReplay: () => ({ entries, nextCursor: undefined }),
  });
  await view.findByRole("region", { name: "Action timeline" });
  selectAction(view, 1);
  const canvas = view.getByTestId("replay-canvas");
  expect(view.queryByRole("region", { name: "Action log" })).toBeNull();
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  const log = within(view.getByRole("tabpanel", { name: "Log" }));
  expect(log.getByText(/Recorded action 3$/)).toBeTruthy();
  expect(log.getByText(/Recorded action 2$/)).toBeTruthy();
  fireEvent.click(log.getByRole("button", { name: "Round 2" }));
  expect(log.getByText(/Recorded action 1$/)).toBeTruthy();
  fireEvent.click(log.getByRole("switch", { name: "Dark battle log" }));
  expect(view.queryByRole("region", { name: "Action timeline" })).toBeNull();
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Replay" })));
  expect(selectedAction(view)).toBe("1");
  expect(view.getByTestId("replay-canvas")).toBe(canvas);
  expect(view.queryByRole("switch", { name: "Dark battle log" })).toBeNull();
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  expect(
    view.getByRole("switch", { name: "Dark battle log" }).getAttribute("aria-checked"),
  ).toBe("true");
  expect(reads).not.toContain("combat.getBattleEntries");
  expect(reads).not.toContain("combat.getBattle");
});

it("keeps descriptions and effects in Log independent of replay seeking", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const entries = makeRecording(true).map((row, index) => ({
    ...row,
    battleRound: 1,
    appliedEffects: [{ txt: `Opponent takes ${index * 10} damage`, color: "red" }],
  }));
  const { view } = setup({ readReplay: () => ({ entries, nextCursor: undefined }) });
  await view.findByRole("region", { name: "Action timeline" });
  selectAction(view, 2);
  expect(view.container.querySelector("[data-log-effect]")).toBeNull();
  for (const action of [2, 1]) {
    selectAction(view, action);
    await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
    const log = within(view.getByRole("tabpanel", { name: "Log" }));
    expect(log.getByText(/Recorded action 1$/)).toBeTruthy();
    expect(log.getByText(/Recorded action 2$/)).toBeTruthy();
    expect(log.getByText(/Recorded action 3$/)).toBeTruthy();
    expect(
      Array.from(
        view
          .getByRole("tabpanel", { name: "Log" })
          .querySelectorAll("[data-log-effect]"),
        (row) => row.textContent,
      ),
    ).toEqual([
      "Opponent takes 30 damage",
      "Opponent takes 20 damage",
      "Opponent takes 10 damage",
    ]);
    await act(async () => fireEvent.click(view.getByRole("tab", { name: "Replay" })));
    expect(view.container.querySelector("[data-log-effect]")).toBeNull();
  }
});

it("pauses replay while the full log continues receiving live actions", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  let entries = makeRecording().slice(0, 3);
  const { view } = setup({ readReplay: () => ({ entries, nextCursor: undefined }) });
  await view.findByText("Action 2 / 2 · Round 3");
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  entries = makeRecording();
  await act(async () => socketHandlers.get("event")!({ version: 4 }));
  const log = within(view.getByRole("tabpanel", { name: "Log" }));
  await log.findByText(/Recorded action 3$/);
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Replay" })));
  expect(selectedAction(view)).toBe("2");
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  expect(view.queryByRole("region", { name: "Action log" })).toBeNull();
});

it("explains a private War Commander link without showing the log or replay", async () => {
  const refuse = () => {
    throw new Error(PRIVATE_COMMANDER_MESSAGE);
  };
  const { view } = setup({ readReplay: refuse, readHistory: refuse });
  await view.findByText("This War Commander fight is private");
  expect(view.queryByRole("tab", { name: "Log" })).toBeNull();
  expect(view.queryByRole("region", { name: "Action timeline" })).toBeNull();
});

it("explains a private spar instead of loading its replay or log", async () => {
  const refuse = () => {
    throw new Error(PRIVATE_SPAR_MESSAGE);
  };
  const { view } = setup({ readReplay: refuse, readHistory: refuse });
  await view.findByText("This spar is private");
  expect(
    view.getByRole("link", { name: "Watch open battles" }).getAttribute("href"),
  ).toBe("/colosseum");
  expect(view.queryByRole("region", { name: "Action timeline" })).toBeNull();
  expect(view.queryByRole("tab", { name: "Log" })).toBeNull();
});

it("waits for the replay read before querying text entries when switching to Log on a private spar", async () => {
  const pendingReplay = deferred<unknown>();
  const pendingHistory = deferred<unknown>();
  const { view, reads } = setup({
    readReplay: () => pendingReplay.promise,
    readHistory: () => pendingHistory.promise,
    readEntries: () => {
      throw new Error(PRIVATE_SPAR_MESSAGE);
    },
  });
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  const log = within(view.getByRole("tabpanel", { name: "Log" }));
  expect(log.getByText("Loading battle log")).toBeTruthy();
  expect(log.queryByRole("alert")).toBeNull();
  expect(reads).not.toContain("combat.getBattleEntries");
  await act(async () => {
    pendingReplay.reject(new Error(PRIVATE_SPAR_MESSAGE));
    pendingHistory.reject(new Error(PRIVATE_SPAR_MESSAGE));
  });
  await view.findByText("This spar is private");
  expect(reads).not.toContain("combat.getBattleEntries");
});

it("restores page scrolling when a private spar refuses a full-screen viewer", async () => {
  const pendingReplay = deferred<unknown>();
  const pendingHistory = deferred<unknown>();
  const { view } = setup({
    readReplay: () => pendingReplay.promise,
    readHistory: () => pendingHistory.promise,
  });
  fireEvent.click(view.getByRole("button", { name: "Full screen" }));
  expect(document.body.style.overflow).toBe("hidden");
  await act(async () => {
    pendingReplay.reject(new Error(PRIVATE_SPAR_MESSAGE));
    pendingHistory.reject(new Error(PRIVATE_SPAR_MESSAGE));
  });
  await view.findByText("This spar is private");
  expect(document.body.style.overflow).toBe("");
});

it("lets the full text log recover when a legacy history read fails", async () => {
  let failing = true;
  const { view } = setup({
    readEntries: () => {
      if (failing) throw new Error("History unavailable");
      return [
        {
          id: "legacy",
          battleVersion: 1,
          battleRound: 1,
          description: "Legacy battle action",
          appliedEffects: [],
        },
      ];
    },
  });
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  const log = within(view.getByRole("tabpanel", { name: "Log" }));
  await log.findByRole("alert");
  failing = false;
  fireEvent.click(log.getByRole("button", { name: "Retry" }));
  await log.findByText(/Legacy battle action/);
  expect(log.queryByRole("alert")).toBeNull();
});

it("keeps loaded rounds readable and retries missing pages from the Log tab", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const entries = makeRecording(
    true,
    Array.from({ length: 103 }, () => 80),
  );
  const next = deferred<{ entries: typeof entries; nextCursor: undefined }>();
  let retrying = false;
  const { view } = setup({
    readReplay: (input) =>
      (input as { cursor?: number }).cursor === undefined
        ? { entries: entries.slice(0, 100), nextCursor: 99 }
        : retrying
          ? { entries: entries.slice(100), nextCursor: undefined }
          : next.promise,
  });
  await view.findByRole("region", { name: "Action timeline" });
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  const log = within(view.getByRole("tabpanel", { name: "Log" }));
  expect(log.getByText(/Recorded action 99$/)).toBeTruthy();
  await act(async () => next.reject(new Error("Missing page")));
  await log.findByRole("alert");
  expect(log.getByText(/Recorded action 99$/)).toBeTruthy();
  retrying = true;
  fireEvent.click(log.getByRole("button", { name: "Retry" }));
  await log.findByText(/Recorded action 103$/);
  expect(log.queryByRole("alert")).toBeNull();
});

it("refreshes partial fighter results on settlement without rereading them on ordinary turns", async () => {
  window.location.hash = "#replay=1";
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  let available = makeDuelRecording().slice(0, 2);
  let attackerOutcome: "Won" | null = null;
  let defenderOutcome: "Lost" | null = null;
  const otherEntryKey = getQueryKey(
    testApi.combat.getBattleHistoryEntry,
    { battleId: "another-battle" },
    "query",
  );
  const historyListKey = getQueryKey(
    testApi.combat.getBattleHistory,
    undefined,
    "query",
  );
  queryClient.setQueryData(otherEntryKey, null);
  queryClient.setQueryData(historyListKey, []);
  const { view, reads } = setup({
    readReplay: () => ({ entries: available, nextCursor: undefined }),
    readHistory: () => ({
      createdAt: new Date(),
      attackedId: "hero",
      defenderId: "opponent",
      attacker: { userId: "hero", username: "Hero" },
      defender: { userId: "opponent", username: "Opponent" },
      attackerOutcome,
      defenderOutcome,
    }),
  });
  await waitFor(() => expect(view.getByText("Action 1 / 1 · Round 2")).toBeTruthy());
  const historyReads = () =>
    reads.filter((path) => path === "combat.getBattleHistoryEntry").length;
  const before = historyReads();
  available = makeDuelRecording().slice(0, 3);
  await act(async () => socketHandlers.get("event")!({ version: 3 }));
  await waitFor(() => expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy());
  expect(historyReads()).toBe(before);

  attackerOutcome = "Won";
  available = makeDuelRecording();
  await act(async () => socketHandlers.get("event")!({ finished: true, version: 4 }));
  await waitFor(() => {
    expect(
      within(view.getByRole("region", { name: "hero status" })).getByText("Won"),
    ).toBeTruthy();
    expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy();
  });
  expect(historyReads()).toBe(before + 1);
  expect(view.getByRole("button", { name: "Go live" })).toBeTruthy();
  expect(view.queryByText("Recorded battle")).toBeNull();

  defenderOutcome = "Lost";
  available = makeDuelRecording(true);
  await act(async () => socketHandlers.get("event")!({ finished: true, version: 4 }));
  await waitFor(() => {
    expect(
      within(view.getByRole("region", { name: "Opponent status" })).getByText("Lost"),
    ).toBeTruthy();
    expect(view.getByText("Recorded battle")).toBeTruthy();
  });
  expect(historyReads()).toBe(before + 2);
  expect(queryClient.getQueryState(otherEntryKey)?.isInvalidated).toBe(false);
  expect(queryClient.getQueryState(historyListKey)?.isInvalidated).toBe(false);
  expect(reads).not.toContain("combat.getBattle");
  expect(reads).not.toContain("combat.getBattleHistory");
});

it.each(["idle", "pending"])(
  "keeps completed results current after a late settlement with the header %s",
  async (headerRead) => {
    window.location.hash = "#replay=1";
    vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
    let available = makeDuelRecording().slice(0, 2);
    let attackerOutcome: "Won" | null = null;
    let defenderOutcome: "Lost" | null = null;
    let heldHeader: Promise<unknown> | undefined;
    const historyRow = () => ({
      createdAt: new Date(),
      attackedId: "hero",
      defenderId: "opponent",
      attacker: { userId: "hero", username: "Hero" },
      defender: { userId: "opponent", username: "Opponent" },
      attackerOutcome,
      defenderOutcome,
    });
    const { view, reads } = setup({
      readReplay: () => ({ entries: available, nextCursor: undefined }),
      readHistory: () => heldHeader ?? historyRow(),
    });
    await waitFor(() => expect(view.getByText("Action 1 / 1 · Round 2")).toBeTruthy());
    available = makeDuelRecording(true);
    defenderOutcome = "Lost";
    await act(async () => socketHandlers.get("event")!({ finished: true, version: 4 }));
    await waitFor(() => {
      expect(view.getByText("Recorded battle")).toBeTruthy();
      expect(
        within(view.getByRole("region", { name: "Opponent status" })).getByText("Lost"),
      ).toBeTruthy();
    });
    const replayReads = reads.filter(
      (path) => path === "combat.getBattleReplay",
    ).length;
    const historyReads = reads.filter(
      (path) => path === "combat.getBattleHistoryEntry",
    ).length;
    const pendingHeader = deferred<unknown>();
    const staleHeader = historyRow();
    if (headerRead === "pending") {
      heldHeader = pendingHeader.promise;
      await act(async () =>
        socketHandlers.get("event")!({ finished: true, version: 4 }),
      );
      await waitFor(() => expect(queryClient.isFetching()).toBe(1));
    }
    attackerOutcome = "Won";
    await act(async () => socketHandlers.get("event")!({ finished: true, version: 3 }));
    heldHeader = undefined;
    if (headerRead === "pending")
      await act(async () => pendingHeader.resolve(staleHeader));
    await waitFor(() =>
      expect(
        within(view.getByRole("region", { name: "hero status" })).getByText("Won"),
      ).toBeTruthy(),
    );
    expect(view.getByText("Recorded battle")).toBeTruthy();
    expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(
      replayReads,
    );
    expect(
      reads.filter((path) => path === "combat.getBattleHistoryEntry"),
    ).toHaveLength(historyReads + (headerRead === "pending" ? 2 : 1));
    await act(async () => socketHandlers.get("event")!({ version: 4 }));
    expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(
      replayReads,
    );
    expect(
      reads.filter((path) => path === "combat.getBattleHistoryEntry"),
    ).toHaveLength(historyReads + (headerRead === "pending" ? 2 : 1));
    view.unmount();
    expect(socketHandlers.has("event")).toBe(false);
  },
);

it.each(["subscription", "focus"])(
  "recovers a missed partial settlement on %s without requiring a new action",
  async (recovery) => {
    window.location.hash = "#replay=1";
    vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
    let settled = false;
    const { view, reads } = setup({
      readReplay: () => ({ entries: makeDuelRecording(), nextCursor: undefined }),
      readHistory: () => ({
        createdAt: new Date(),
        attackedId: "hero",
        defenderId: "opponent",
        attacker: { userId: "hero", username: "Hero" },
        defender: { userId: "opponent", username: "Opponent" },
        attackerOutcome: settled ? "Won" : null,
        defenderOutcome: null,
      }),
    });
    await waitFor(() => expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy());
    const before = reads.filter(
      (path) => path === "combat.getBattleHistoryEntry",
    ).length;
    settled = true;
    await act(async () => {
      if (recovery === "subscription")
        socketHandlers.get("pusher:subscription_succeeded")!();
      else {
        window.dispatchEvent(new window.Event("focus"));
        window.dispatchEvent(new window.Event("online"));
      }
    });
    await waitFor(() =>
      expect(
        within(view.getByRole("region", { name: "hero status" })).getByText("Won"),
      ).toBeTruthy(),
    );
    expect(
      reads.filter((path) => path === "combat.getBattleHistoryEntry"),
    ).toHaveLength(before + 1);
    expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy();
    expect(view.getByRole("button", { name: "Go live" })).toBeTruthy();
  },
);

it("opens a deep-linked saved action paused without checking live battle state", async () => {
  window.location.hash = "#replay=1";
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const { view, reads } = setup({
    readReplay: () => ({ entries: makeRecording(), nextCursor: undefined }),
  });
  await waitFor(() => expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy());
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  expect(reads).not.toContain("combat.getBattle");
});

it("opens the Log tab with recorded results for battles without a usable recording", async () => {
  const { view, reads } = setup({
    readHistory: () => ({
      createdAt: new Date(),
      attackedId: "hero",
      defenderId: "opponent",
      attacker: { userId: "hero", username: "Hero" },
      defender: { userId: "opponent", username: "Opponent" },
      attackerOutcome: "Won",
      defenderOutcome: "Lost",
    }),
    readEntries: () => [
      {
        id: "legacy-action",
        battleId,
        userId: "hero",
        battleVersion: 1,
        battleRound: 1,
        description: "Legacy attack description",
        appliedEffects: [{ txt: "The defender lost 20 health", color: "red" }],
        createdAt: new Date(),
      },
    ],
  });
  const openLog = await view.findByRole("button", { name: "Open battle log" });
  expect(view.queryByText(/Legacy attack description/)).toBeNull();
  expect(reads).not.toContain("combat.getBattleEntries");
  fireEvent.click(openLog);
  await view.findByText(/Legacy attack description/);
  const results = within(view.getByRole("region", { name: "Battle results" }));
  expect(results.getByText("Hero")).toBeTruthy();
  expect(results.getByText("Won")).toBeTruthy();
  expect(results.getByText("Opponent")).toBeTruthy();
  expect(results.getByText("Lost")).toBeTruthy();
  expect(view.container.querySelector("[data-log-effect]")?.textContent).toBe(
    "The defender lost 20 health",
  );
  expect(view.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Replay",
    "Log",
  ]);
  expect(view.queryByRole("region", { name: "Action timeline" })).toBeNull();
  expect(reads).toContain("combat.getBattleEntries");
  expect(reads).not.toContain("combat.getBattle");
});

it("shows recorded results on fighter cards and keeps the header free of outcomes", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const { view } = setup({
    readReplay: () => ({ entries: makeDuelRecording(true), nextCursor: undefined }),
    readHistory: () => ({
      createdAt: new Date(),
      attackedId: "hero",
      defenderId: "opponent",
      attacker: { userId: "hero", username: "Hero" },
      defender: { userId: "opponent", username: "Opponent" },
      attackerOutcome: "Won",
      defenderOutcome: "Lost",
    }),
  });
  const header = within(view.getByTestId("battle-header"));
  await header.findByRole("button", { name: /Report/ });
  expect(header.queryByText("Won")).toBeNull();
  expect(header.queryByText("Lost")).toBeNull();
  expect(
    within(await view.findByRole("region", { name: "hero status" })).getByText("Won"),
  ).toBeTruthy();
  expect(
    within(view.getByRole("region", { name: "Opponent status" })).getByText("Lost"),
  ).toBeTruthy();
  expect(
    within(view.getByRole("tablist", { name: "Battle view" }))
      .getAllByRole("tab")
      .map((tab) => tab.textContent),
  ).toEqual(["Replay", "Log"]);
});

it("follows the newest saved action when entering an ongoing battle", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const { view } = setup({
    readReplay: () => ({ entries: makeRecording(), nextCursor: undefined }),
  });
  await waitFor(() => expect(view.getByText("Action 3 / 3 · Round 4")).toBeTruthy());
  expect(view.getByText("40 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Pause replay" })).toBeTruthy();
  expect(view.queryByText("Battle finished")).toBeNull();
});

it("keeps paused action details fixed as new actions arrive and resumes at Go live", async () => {
  window.location.hash = "#replay=1";
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const entries = makeRecording();
  let available = entries.slice(0, 3);
  const { view } = setup({
    readReplay: () => ({ entries: available, nextCursor: undefined }),
  });
  await waitFor(() => expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy());
  available = entries;
  act(() => socketHandlers.get("event")!());
  await waitFor(() => expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy());
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  expect(view.getByRole("button", { name: "Go live" }).textContent).toContain("1 new");
  fireEvent.click(view.getByRole("button", { name: /Go live/ }));
  await waitFor(() => expect(view.getByText("Action 3 / 3 · Round 4")).toBeTruthy());
  expect(view.getByText("40 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Pause replay" })).toBeTruthy();
});

it("presents incoming actions automatically at the live edge", async () => {
  let field: ComponentProps<typeof ReplayField.default> | undefined;
  vi.spyOn(ReplayField, "default").mockImplementation((props) => {
    field = props;
    return <div />;
  });
  const entries = makeRecording();
  let available = entries.slice(0, 3);
  const { view } = setup({
    readReplay: () => ({ entries: available, nextCursor: undefined }),
  });
  await waitFor(() => expect(view.getByText("Action 2 / 2 · Round 3")).toBeTruthy());
  available = entries;
  act(() => socketHandlers.get("event")!());
  await waitFor(() => expect(view.getByText("Action 2 / 3 · Round 3")).toBeTruthy());
  expect(field?.battle.usersState[0]?.curHealth).toBe(60);
  act(() => field!.onPresent(2));
  await waitFor(() => expect(field?.battle.usersState[0]?.curHealth).toBe(40));
  expect(field?.animate).toBe(true);
  expect(view.getByText("60 / 100 HP")).toBeTruthy();
  act(() => field!.onPresent(3));
  expect(view.getByText("Action 3 / 3 · Round 4")).toBeTruthy();
  expect(view.getByText("40 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Pause replay" })).toBeTruthy();
  expect(view.queryByRole("button", { name: "Go live" })).toBeNull();
});

it("pauses at the presented action while the next live animation is pending", async () => {
  let field: ComponentProps<typeof ReplayField.default> | undefined;
  vi.spyOn(ReplayField, "default").mockImplementation((props) => {
    field = props;
    return <div />;
  });
  const entries = makeRecording();
  let available = entries.slice(0, 3);
  const { view } = setup({
    readReplay: () => ({ entries: available, nextCursor: undefined }),
  });
  await waitFor(() => expect(view.getByText("Action 2 / 2 · Round 3")).toBeTruthy());
  act(() => field!.onPresent(2));
  available = entries;
  act(() => socketHandlers.get("event")!());
  await waitFor(() => expect(field?.battle.usersState[0]?.curHealth).toBe(40));
  fireEvent.click(view.getByRole("button", { name: "Pause replay" }));
  expect(field?.battle.usersState[0]?.curHealth).toBe(60);
  expect(field?.animate).toBe(false);
  expect(view.getByText("Action 2 / 3 · Round 3")).toBeTruthy();
  expect(view.getByText("60 / 100 HP")).toBeTruthy();
  expect(selectedAction(view)).toBe("2");
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
});

it("retains a paused frame through update failure and retries a completed tail inline", async () => {
  window.location.hash = "#replay=1";
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const entries = makeRecording(true);
  let available = entries.slice(0, 3);
  let failing = false;
  const { view } = setup({
    readReplay: () => {
      if (failing) throw new Error("Updates unavailable");
      return { entries: available, nextCursor: undefined };
    },
  });
  await waitFor(() => expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy());
  failing = true;
  act(() => socketHandlers.get("event")!());
  await waitFor(() =>
    expect(view.getByRole("alert").textContent).toContain("Saved actions"),
  );
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  failing = false;
  available = entries;
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy());
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Go to latest action" }));
  expect(view.getByText("Action 3 / 3 · Round 4")).toBeTruthy();
  expect(view.getByText("40 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
});

it("keeps saved playback usable while another page loads and retries its failure inline", async () => {
  window.location.hash = "#replay=0";
  vi.spyOn(ReplayField, "default").mockImplementation(() => (
    <div data-testid="replay-field" />
  ));
  const entries = makeRecording(
    true,
    Array.from({ length: 103 }, (_, index) => 80 - (index % 4) * 20),
  );
  const next = deferred<{ entries: typeof entries; nextCursor: undefined }>();
  let retrying = false;
  const { view } = setup({
    readReplay: (input) =>
      (input as { cursor?: number }).cursor === undefined
        ? { entries: entries.slice(0, 100), nextCursor: 99 }
        : retrying
          ? { entries: entries.slice(100), nextCursor: undefined }
          : next.promise,
  });
  await waitFor(() =>
    expect(view.getByRole("region", { name: "Action timeline" })).toBeTruthy(),
  );
  const field = view.getByTestId("replay-field");
  selectAction(view, 1);
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  await act(async () => next.reject(new Error("Page unavailable")));
  await waitFor(() =>
    expect(view.getByRole("alert").textContent).toContain("Could not load"),
  );
  expect(view.getByTestId("replay-field")).toBe(field);
  retrying = true;
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(view.getByText("Action 1 / 103 · Round 2")).toBeTruthy());
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByTestId("replay-field")).toBe(field);
});

it("recovers an initial recording failure through Retry", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  let failing = true;
  const { view, reads } = setup({
    readReplay: () => {
      if (failing) throw new Error("Recording unavailable");
      return { entries: makeRecording(true), nextCursor: undefined };
    },
  });
  await waitFor(() => expect(view.getByRole("alert")).toBeTruthy());
  failing = false;
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() =>
    expect(view.getByRole("region", { name: "Action timeline" })).toBeTruthy(),
  );
  expect(view.getByText("100 / 100 HP")).toBeTruthy();
  expect(reads).not.toContain("combat.getBattle");
});

it("keeps persisted timed stat buffs and health maxima visible after their real expiry", async () => {
  const at = Date.now();
  let now = at;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const battle = makeCompleteBattle({
    version: 1,
    updatedAt: new Date(at),
    usersState: [makeBattleUser("hero", { curHealth: 100, maxHealth: 100 })],
    usersEffects: [
      makeEffect(
        "increasestat",
        { direction: "offence", power: 20, powerPerLevel: 0, rounds: undefined },
        {
          id: "meal",
          targetId: "hero",
          fromType: "item",
          timedBuffExpiresAt: at + 60000,
        },
      ),
      makeEffect(
        "increasemaxpools",
        {
          power: 20,
          calculation: "percentage",
          poolsAffected: ["Health"],
          rounds: undefined,
        },
        {
          id: "raid",
          targetId: "hero",
          fromType: "item",
          timedBuffExpiresAt: at + 60000,
        },
      ),
    ],
  });
  const start = {
    format: 2 as const,
    kind: "start" as const,
    state: captureBattleReplay(battle),
  };
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.curHealth = 90;
  const final = recorder.record(battle, 1);
  recorder.finish(battle, true);
  const entries = JSON.parse(
    JSON.stringify(
      [start, final].map((replay, index) => ({
        id: `action-${index}`,
        userId: "hero",
        battleVersion: index === 0 ? -1 : 1,
        battleRound: 1,
        description: "Recorded action",
        appliedEffects: [],
        replay,
      })),
    ),
  );
  const trpc = fakeTrpcClient(() => ({ entries, nextCursor: undefined }));
  const screen = () => (
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <BattleReplay battleId={battleId} />
    </TrpcTestProviders>
  );
  const view = render(screen());
  await waitFor(() => expect(view.getByText("Stats")).toBeTruthy());
  expect(view.getByText("100 / 120 HP")).toBeTruthy();
  expect(view.getByText("+20%")).toBeTruthy();
  now = at + 120000;
  view.rerender(screen());
  expect(view.getByText("Stats")).toBeTruthy();
  expect(view.getByText("100 / 120 HP")).toBeTruthy();
  expect(view.getByText("+20%")).toBeTruthy();
  selectAction(view, Number(selectedAction(view)) + 1);
  expect(view.getByText("Stats")).toBeTruthy();
  expect(view.getByText("90 / 120 HP")).toBeTruthy();
});

it("labels the presented action and waits for the final presentation before announcing the end", async () => {
  let field: ComponentProps<typeof ReplayField.default> | undefined;
  vi.spyOn(ReplayField, "default").mockImplementation((props) => {
    field = props;
    return <div />;
  });
  const battle = makeCompleteBattle({
    version: 1,
    usersState: [makeBattleUser("hero", { curHealth: 100, maxHealth: 100 })],
  });
  const start = {
    format: 2 as const,
    kind: "start" as const,
    state: captureBattleReplay(battle),
  };
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.curHealth = 50;
  const first = recorder.record(battle, 1);
  battle.usersState[0]!.curHealth = 0;
  const final = recorder.record(battle, 2);
  recorder.finish(battle, true);
  const entries = [start, first, final].map((replay, index) => ({
    id: `action-${index}`,
    userId: "hero",
    battleVersion: index === 0 ? -1 : index,
    battleRound: index + 1,
    description: `Recorded action ${index}`,
    appliedEffects: [],
    replay,
  }));
  const trpc = fakeTrpcClient(() => ({ entries, nextCursor: undefined }));
  const view = render(
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <BattleReplay battleId={battleId} />
    </TrpcTestProviders>,
  );
  await waitFor(() => expect(field).toBeDefined());
  act(() => field!.onPresent());
  let advance: (() => void) | undefined;
  const setTimeout = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    delay?: number,
  ) => {
    if (delay === 1500) {
      advance = callback;
      return setTimeout(() => {}, 60000);
    }
    return setTimeout(callback, delay);
  }) as typeof setTimeout);
  fireEvent.click(view.getByRole("button", { name: "Play replay" }));
  expect(advance).toBeDefined();
  act(() => advance!());
  expect(field?.battle.usersState[0]?.curHealth).toBe(50);
  expect(selectedAction(view)).toBe("0");
  expect(view.getByText("Battle start")).toBeTruthy();
  expect(view.getByText("100 / 100 HP")).toBeTruthy();
  act(() => field!.onPresent(1));
  expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy();
  expect(view.getByText("50 / 100 HP")).toBeTruthy();
  act(() => advance!());
  expect(field?.battle.usersState[0]?.curHealth).toBe(0);
  expect(selectedAction(view)).toBe("1");
  expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy();
  expect(view.queryByText("Battle finished")).toBeNull();
  act(() => field!.onPresent(2));
  expect(view.getByText("Action 2 / 2 · Round 3")).toBeTruthy();
  expect(view.getByText("0 / 100 HP")).toBeTruthy();
  expect(view.getByText("Battle finished")).toBeTruthy();
  selectAction(view, Number(selectedAction(view)) - 1);
  expect(view.getByText("50 / 100 HP")).toBeTruthy();
});

it("keeps the replay frame mounted through full screen, tabs and Escape", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <canvas />);
  const { view } = setup({ readReplay: () => ({ entries: makeRecording(true) }) });
  await waitFor(() =>
    expect(view.getByRole("region", { name: "Action timeline" })).toBeTruthy(),
  );
  selectAction(view, Number(selectedAction(view)) + 1);
  const field = view.container.querySelector("canvas");
  expect(field).toBeTruthy();
  const position = selectedAction(view);
  fireEvent.click(view.getByRole("button", { name: "Full screen" }));
  expect(document.body.style.overflow).toBe("hidden");
  expect(
    view.getByRole("button", { name: "Exit full screen" }).getAttribute("aria-pressed"),
  ).toBe("true");
  const detailViews = within(view.getByRole("navigation", { name: "Replay details" }));
  expect(detailViews.queryByRole("button", { name: "Action log" })).toBeNull();
  fireEvent.click(detailViews.getByRole("tab", { name: "Next round" }));
  expect(view.queryByRole("tabpanel", { name: "Fighters" })).toBeNull();
  expect(view.container.querySelector("canvas")).toBe(field);
  expect(view.getByRole("region", { name: "Next round effects" })).toBeTruthy();
  fireEvent.click(detailViews.getByRole("tab", { name: "Fighters" }));
  expect(view.getByRole("tabpanel", { name: "Fighters" })).toBeTruthy();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Log" }));
  fireEvent.mouseDown(view.getByRole("tab", { name: "Replay" }));
  expect(view.container.querySelector("canvas")).toBe(field);
  expect(selectedAction(view)).toBe(position);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(view.getByRole("button", { name: "Full screen" })).toBeTruthy();
  expect(document.body.style.overflow).toBe("");
  expect(view.container.querySelector("canvas")).toBe(field);
});

it("dismisses action details before leaving viewport full screen and closes them when reading Log", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <canvas />);
  const { view } = setup({ readReplay: () => ({ entries: makeRecording(true) }) });
  await view.findByRole("region", { name: "Action timeline" });
  fireEvent.click(view.getByRole("button", { name: "Full screen" }));
  await act(async () => fireEvent.click(actionButton(view, 1)));
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Details for action 1" })),
  );
  expect(view.getByRole("dialog", { name: "Action 1 details" })).toBeTruthy();
  await act(async () => fireEvent.keyDown(document, { key: "Escape" }));
  expect(view.queryByRole("dialog", { name: "Action 1 details" })).toBeNull();
  expect(view.getByRole("button", { name: "Exit full screen" })).toBeTruthy();
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Details for action 1" })),
  );
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  expect(view.queryByRole("dialog", { name: "Action 1 details" })).toBeNull();
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Replay" })));
  expect(view.queryByRole("dialog", { name: "Action 1 details" })).toBeNull();
  expect(selectedAction(view)).toBe("1");
});

it("keeps combat settings inside browser full screen and follows a system exit", async () => {
  let fullscreenElement: Element | null = null;
  restoreFullscreen.push(swapProperty(document, "fullscreenElement", null));
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => fullscreenElement,
  });
  const request = vi.fn(function (this: HTMLElement) {
    fullscreenElement = this;
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  });
  restoreFullscreen.push(
    swapProperty(HTMLElement.prototype, "requestFullscreen", request),
  );
  const { view } = setup();
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Full screen" })),
  );
  expect(request).toHaveBeenCalledWith({ navigationUI: "hide" });
  fireEvent.click(view.getByRole("button", { name: "Open combat settings" }));
  const settings = await view.findByRole("dialog", { name: "Combat settings" });
  expect(document.fullscreenElement?.contains(settings)).toBe(true);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Battle" }));
  expect(view.getByRole("switch", { name: "Grid numbers" })).toBeTruthy();
  expect(view.getByRole("combobox", { name: "Resource bars" })).toBeTruthy();
  expect(view.queryByRole("switch", { name: "Small action icons" })).toBeNull();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Layout" }));
  expect(view.getByRole("switch", { name: "Light layout" })).toBeTruthy();
  expect(view.queryByRole("switch", { name: "Use tabs" })).toBeNull();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Visual effects" }));
  expect(view.getByRole("tabpanel", { name: "Visual effects" })).toBeTruthy();
  act(() => {
    fullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  });
  expect(view.getByRole("button", { name: "Full screen" })).toBeTruthy();
  expect(document.body.style.overflow).toBe("");
});

it("centers the field between each side's fighters and their recipient-specific next-round effects on wide screens", async () => {
  let wide = true;
  vi.spyOn(mediaQuery, "useMediaQuery").mockImplementation(
    (query) => wide && query.includes("1600px"),
  );
  vi.spyOn(ReplayField, "default").mockImplementation(() => <canvas />);
  const entries = makeDuelRecording(true);
  const start = entries[0]!.replay;
  if (start.kind !== "start") throw new Error("Missing recording start");
  start.state.usersState.find((user) => user.userId === "hero")!.direction = "left";
  start.state.usersEffects = [
    makeEffect(
      "increasedamagetaken",
      { power: 25, calculation: "percentage", rounds: 2 },
      {
        id: "incoming-hero",
        creatorId: "opponent",
        targetId: "hero",
        isNew: true,
        castThisRound: true,
      },
    ),
    makeEffect(
      "increasedamagegiven",
      { power: 20, calculation: "percentage", rounds: 2 },
      {
        id: "incoming-opponent",
        creatorId: "hero",
        targetId: "opponent",
        isNew: true,
        castThisRound: true,
      },
    ),
  ];
  const { view, screen } = setup({ readReplay: () => ({ entries }) });
  await view.findByRole("region", { name: "Action timeline" });
  selectAction(view, 1);
  const field = view.container.querySelector("canvas");
  fireEvent.click(view.getByRole("button", { name: "Full screen" }));
  expect(view.queryByRole("navigation", { name: "Replay details" })).toBeNull();
  const blue = view.getByRole("region", { name: "Blue side details" });
  const red = view.getByRole("region", { name: "Red side details" });
  expect(within(blue).getByRole("region", { name: "hero status" })).toBeTruthy();
  expect(within(blue).queryByRole("region", { name: "Opponent status" })).toBeNull();
  expect(within(red).getByRole("region", { name: "Opponent status" })).toBeTruthy();
  const blueNext = within(
    within(blue).getByRole("region", { name: "hero next round effects" }),
  );
  const redNext = within(
    within(red).getByRole("region", { name: "Opponent next round effects" }),
  );
  expect(blueNext.getByText("Increase damage taken")).toBeTruthy();
  expect(blueNext.queryByText("Increase damage given")).toBeNull();
  expect(redNext.getByText("Increase damage given")).toBeTruthy();
  expect(redNext.queryByText("Increase damage taken")).toBeNull();
  expect(
    blue.compareDocumentPosition(field!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    field!.compareDocumentPosition(red) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(selectedAction(view)).toBe("1");
  wide = false;
  view.rerender(screen());
  expect(view.getByRole("navigation", { name: "Replay details" })).toBeTruthy();
  expect(view.queryByRole("region", { name: "Blue side details" })).toBeNull();
  expect(view.container.querySelector("canvas")).toBe(field);
  expect(selectedAction(view)).toBe("1");
  wide = true;
  view.rerender(screen());
  expect(view.getByRole("region", { name: "Blue side details" })).toBeTruthy();
  expect(view.container.querySelector("canvas")).toBe(field);
  fireEvent.click(view.getByRole("button", { name: "Exit full screen" }));
  expect(view.getByRole("region", { name: "Fighter details" })).toBeTruthy();
  expect(view.getByRole("region", { name: "Next round effects" })).toBeTruthy();
  expect(view.queryByRole("region", { name: "Blue side details" })).toBeNull();
  expect(view.container.querySelector("canvas")).toBe(field);
});

it("opens an initially hidden live replay at the live edge after its first pages finish", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const initial = deferred<{
    entries: ReturnType<typeof makeRecording>;
    nextCursor: undefined;
  }>();
  const { view } = setup({ readReplay: () => initial.promise });
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  await act(async () =>
    initial.resolve({ entries: makeRecording(), nextCursor: undefined }),
  );
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Replay" })));
  await view.findByText("Action 3 / 3 · Round 4");
  expect(view.getByRole("button", { name: "Pause replay" })).toBeTruthy();
});

it.each(["Previous action", "Next action"])(
  "steps %s from the presented action while another action is animating",
  async (button) => {
    let field: ComponentProps<typeof ReplayField.default> | undefined;
    vi.spyOn(ReplayField, "default").mockImplementation((props) => {
      field = props;
      return <div />;
    });
    let available = makeRecording().slice(0, 3);
    const { view } = setup({
      readReplay: () => ({ entries: available, nextCursor: undefined }),
    });
    await view.findByText("Action 2 / 2 · Round 3");
    act(() => field!.onPresent(2));
    available = makeRecording();
    act(() => socketHandlers.get("event")!());
    await waitFor(() => expect(field?.battle.usersState[0]?.curHealth).toBe(40));
    expect(selectedAction(view)).toBe("2");
    await act(async () =>
      fireEvent.click(view.getByRole("button", { name: "More playback options" })),
    );
    fireEvent.click(view.getByRole("button", { name: button }));
    expect(selectedAction(view)).toBe(button === "Previous action" ? "1" : "3");
  },
);

it("fills a failed recording page from saved text while keeping the loaded prefix visible", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const entries = makeRecording(true);
  const tail = deferred<{ entries: typeof entries; nextCursor: undefined }>();
  const saved = deferred<unknown[]>();
  const { view, reads } = setup({
    readReplay: (input) =>
      (input as { cursor?: number }).cursor === undefined
        ? { entries: entries.slice(0, 3), nextCursor: 2 }
        : tail.promise,
    readEntries: () => saved.promise,
  });
  await view.findByRole("region", { name: "Action timeline" });
  await act(async () => fireEvent.click(view.getByRole("tab", { name: "Log" })));
  const log = within(view.getByRole("tabpanel", { name: "Log" }));
  await log.findByText(/Recorded action 2$/);
  await act(async () => tail.reject(new Error("Recording page failed")));
  await waitFor(() => expect(reads).toContain("combat.getBattleEntries"));
  expect(log.getByText(/Recorded action 2$/)).toBeTruthy();
  await act(async () =>
    saved.resolve(entries.filter((entry) => entry.replay.kind !== "start")),
  );
  await log.findByText(/Recorded action 3$/);
  expect(log.getByText(/Recorded action 2$/)).toBeTruthy();
});
