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
import * as characterSprites from "@/hooks/characterSprites";
import * as combat from "@/hooks/combat";
import * as combatEntry from "@/hooks/combatEntry";
import * as ContentBox from "@/layout/ContentBox";
import { captureBattleReplay, createBattleReplayRecorder } from "@/libs/combat/replay";
import { BattleLogScreen } from "@/screens/battlelog/BattleLogScreen";
import { BattleReplay } from "@/screens/battlelog/BattleReplay";
import * as ReplayField from "@/screens/battlelog/BattleReplayField";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../setup/combat";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;
const battleId = "recorded-battle";
const live = { battle: { id: battleId }, result: null };
const finished = { battle: null, result: null };

beforeEach(() => {
  window.location.hash = "";
  queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    combat: testApi.combat,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue({});
  vi.spyOn(combat, "useCombatPreferences").mockReturnValue({
    layoutOrder: [],
  } as never);
  vi.spyOn(characterSprites, "useCharacterCatalogLoader").mockReturnValue(vi.fn());
  vi.spyOn(combatEntry, "loadCombat").mockResolvedValue({
    default: () => null,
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

afterEach(() => {
  cleanup();
  queryClient.clear();
  window.location.hash = "";
  vi.restoreAllMocks();
});

const setup = ({
  readBattle = () => finished,
  readReplay = () => ({ entries: [], nextCursor: undefined }),
  readHistory = () => null,
}: {
  readBattle?: () => unknown;
  readReplay?: () => unknown;
  readHistory?: () => unknown;
} = {}) => {
  const reads: string[] = [];
  const trpc = fakeTrpcClient((path) => {
    reads.push(path);
    if (path === "combat.getBattle") return readBattle();
    if (path === "combat.getBattleHistoryEntry") return readHistory();
    if (path === "combat.getBattleReplay") return readReplay();
    throw new Error(`Unexpected procedure ${path}`);
  });
  const screen = () => (
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <BattleLogScreen params={{ battleid: battleId }} />
    </TrpcTestProviders>
  );
  return { view: render(screen()), screen, reads };
};

const makeRecording = (complete = false, healthValues = [80, 60, 40]) => {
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

it("opens Replay by default with header navigation and fetches combat only for Log", async () => {
  queryClient.setQueryData(
    getQueryKey(testApi.combat.getBattle, { battleId }, "query"),
    live,
  );
  const { view, reads } = setup();
  await waitFor(() => expect(view.getByText(/Replay unavailable/)).toBeTruthy());
  const header = within(view.getByTestId("battle-header"));
  expect(
    header.getByRole("tab", { name: "Replay" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(1);
  expect(reads).not.toContain("combat.getBattle");
  await act(async () => {
    fireEvent.click(header.getByRole("tab", { name: "Log" }));
  });
  await waitFor(() =>
    expect(reads.filter((path) => path === "combat.getBattle")).toHaveLength(1),
  );
  expect(header.getByRole("tab", { name: "Log" }).getAttribute("aria-selected")).toBe(
    "true",
  );
});

it("opens a deep-linked saved action without checking live battle state", async () => {
  window.location.hash = "#replay=1";
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const { view, reads } = setup({
    readReplay: () => ({ entries: makeRecording(), nextCursor: undefined }),
  });
  await waitFor(() => expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy());
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(reads).not.toContain("combat.getBattle");
});

it("refreshes an unavailable recording and its history together", async () => {
  const { view, reads } = setup();
  await waitFor(() => expect(view.getByText(/Replay unavailable/)).toBeTruthy());
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => {
    expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(2);
    expect(
      reads.filter((path) => path === "combat.getBattleHistoryEntry"),
    ).toHaveLength(2);
  });
  expect(reads).not.toContain("combat.getBattle");
});

it("loads a growing saved prefix on Refresh, pauses playback and keeps the selected action", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const entries = makeRecording(true);
  const result = {
    createdAt: new Date(),
    attacker: { userId: "hero", username: "Hero" },
    defender: { userId: "opponent", username: "Opponent" },
    attackerOutcome: "Won" as const,
    defenderOutcome: "Lost" as const,
  };
  const replay = deferred<{ entries: typeof entries; nextCursor: undefined }>();
  const history = deferred<typeof result>();
  let refreshing = false;
  const { view, reads } = setup({
    readReplay: () =>
      refreshing
        ? replay.promise
        : { entries: entries.slice(0, 3), nextCursor: undefined },
    readHistory: () => (refreshing ? history.promise : null),
  });
  await waitFor(() =>
    expect(
      view.getByText("Only saved actions are shown. Refresh to check for more."),
    ).toBeTruthy(),
  );
  fireEvent.click(view.getByRole("button", { name: "Next action" }));
  expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Play replay" }));
  expect(view.getByRole("button", { name: "Pause replay" })).toBeTruthy();
  refreshing = true;
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => {
    expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(2);
    expect(
      reads.filter((path) => path === "combat.getBattleHistoryEntry"),
    ).toHaveLength(2);
  });
  expect(view.getByRole("button", { name: "Refresh" }).hasAttribute("disabled")).toBe(
    true,
  );
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  expect(view.getByRole("slider").getAttribute("value")).toBe("1");
  await act(async () => {
    replay.resolve({ entries, nextCursor: undefined });
    history.resolve(result);
  });
  await waitFor(() => expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy());
  expect(view.queryByRole("button", { name: "Refresh" })).toBeNull();
  expect(
    view.queryByText("Only saved actions are shown. Refresh to check for more."),
  ).toBeNull();
  const header = within(view.getByTestId("battle-header"));
  expect(header.getByText("Won")).toBeTruthy();
  expect(header.getByText("Lost")).toBeTruthy();
  expect(view.getByRole("slider").getAttribute("value")).toBe("1");
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByText("Recorded action 1")).toBeTruthy();
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  const replayOptions = queryClient.getQueryCache().find({
    queryKey: getQueryKey(testApi.combat.getBattleReplay, { battleId }, "infinite"),
  })?.options;
  expect(replayOptions).toBeDefined();
  expect(
    replayOptions &&
      "refetchInterval" in replayOptions &&
      replayOptions.refetchInterval,
  ).toBeFalsy();
  expect(
    replayOptions &&
      "refetchOnWindowFocus" in replayOptions &&
      replayOptions.refetchOnWindowFocus,
  ).toBe(false);
  expect(
    replayOptions &&
      "refetchOnReconnect" in replayOptions &&
      replayOptions.refetchOnReconnect,
  ).toBe(false);
  expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(2);
  expect(reads).not.toContain("combat.getBattle");
});

it("keeps saved playback usable when Refresh discovers another page and retries its failure inline", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => (
    <div data-testid="replay-field" />
  ));
  const entries = makeRecording(
    true,
    Array.from({ length: 103 }, (_, index) => 80 - (index % 4) * 20),
  );
  const first = deferred<{ entries: typeof entries; nextCursor: undefined }>();
  const next = deferred<{ entries: typeof entries; nextCursor: undefined }>();
  let refreshing = false;
  let retrying = false;
  const cursors: unknown[] = [];
  const trpc = fakeTrpcClient((_path, input) => {
    const cursor = (input as { cursor?: number }).cursor;
    cursors.push(cursor);
    if (cursor !== undefined)
      return retrying
        ? { entries: entries.slice(100), nextCursor: undefined }
        : next.promise;
    return refreshing
      ? { entries: entries.slice(0, 100), nextCursor: 99 }
      : first.promise;
  });
  const view = render(
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <BattleReplay battleId={battleId} />
    </TrpcTestProviders>,
  );
  expect(view.getByText("Loading Replay")).toBeTruthy();
  expect(view.queryByRole("slider")).toBeNull();
  await act(async () => {
    first.resolve({ entries: entries.slice(0, 100), nextCursor: undefined });
  });
  await waitFor(() => expect(view.getByRole("slider")).toBeTruthy());
  fireEvent.click(view.getByRole("button", { name: "Next action" }));
  fireEvent.click(view.getByRole("button", { name: "Play replay" }));
  const field = view.getByTestId("replay-field");
  refreshing = true;
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(cursors).toEqual([undefined, undefined, 99]));
  expect(view.getByText("Loading more saved actions...")).toBeTruthy();
  expect(view.getByTestId("replay-field")).toBe(field);
  expect(view.getByText("Action 1 / 99 · Round 2")).toBeTruthy();
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  expect(view.getByRole("slider").getAttribute("value")).toBe("1");
  await act(async () => next.reject(new Error("Page unavailable")));
  await waitFor(() =>
    expect(view.getByRole("alert").textContent).toContain(
      "Could not load more saved actions. Saved actions are still shown.",
    ),
  );
  expect(view.getByTestId("replay-field")).toBe(field);
  expect(view.getByText("Recorded action 1")).toBeTruthy();
  fireEvent.change(view.getByRole("slider"), { target: { value: "99" } });
  expect(view.getByText("Action 99 / 99 · Round 100")).toBeTruthy();
  expect(view.queryByText("End of recording")).toBeNull();
  retrying = true;
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() =>
    expect(view.getByText("Action 99 / 103 · Round 100")).toBeTruthy(),
  );
  expect(cursors).toEqual([undefined, undefined, 99, 99]);
  expect(view.getByTestId("replay-field")).toBe(field);
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.queryByText("Loading more saved actions...")).toBeNull();
  expect(view.queryByRole("button", { name: "Refresh" })).toBeNull();
  expect(view.getByRole("slider").getAttribute("value")).toBe("99");
  fireEvent.click(view.getByRole("button", { name: "Next action" }));
  expect(view.getByText("Action 100 / 103 · Round 101")).toBeTruthy();
});

it("keeps the saved action visible after a failed refresh and recovers on retry", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const entries = makeRecording(true);
  let fail = false;
  let complete = false;
  const { view, reads } = setup({
    readReplay: () => {
      if (fail) throw new Error("Replay temporarily unavailable");
      return {
        entries: complete ? entries : entries.slice(0, 3),
        nextCursor: undefined,
      };
    },
  });
  await waitFor(() => expect(view.getByRole("slider")).toBeTruthy());
  fireEvent.click(view.getByRole("button", { name: "Next action" }));
  fail = true;
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() =>
    expect(view.getByRole("alert").textContent).toBe(
      "Could not refresh the replay. Saved actions are still shown.",
    ),
  );
  expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy();
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByText("Recorded action 1")).toBeTruthy();
  expect(view.getByRole("slider").getAttribute("value")).toBe("1");
  expect(view.getByRole("button", { name: "Refresh" }).hasAttribute("disabled")).toBe(
    false,
  );
  fail = false;
  complete = true;
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(view.getByText("Action 1 / 3 · Round 2")).toBeTruthy());
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.queryByRole("button", { name: "Refresh" })).toBeNull();
  expect(view.getByText("80 / 100 HP")).toBeTruthy();
  expect(view.getByRole("slider").getAttribute("value")).toBe("1");
  expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(3);
  expect(reads).not.toContain("combat.getBattle");
});

it("hides Refresh for complete recordings", async () => {
  vi.spyOn(ReplayField, "default").mockImplementation(() => <div />);
  const { view } = setup({
    readReplay: () => ({ entries: makeRecording(true), nextCursor: undefined }),
  });
  await waitFor(() => expect(view.getByRole("slider")).toBeTruthy());
  expect(view.queryByRole("button", { name: "Refresh" })).toBeNull();
  expect(
    view.queryByText("Only saved actions are shown. Refresh to check for more."),
  ).toBeNull();
});

it("pauses Refresh at the presented action while the next animation is pending", async () => {
  let field: ComponentProps<typeof ReplayField.default> | undefined;
  vi.spyOn(ReplayField, "default").mockImplementation((props) => {
    field = props;
    return <div />;
  });
  const { view } = setup({
    readReplay: () => ({ entries: makeRecording(), nextCursor: undefined }),
  });
  await waitFor(() => expect(field).toBeDefined());
  let advance: (() => void) | undefined;
  const setTimeout = globalThis.setTimeout;
  const timer = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    delay?: number,
  ) => {
    if (delay === 3000) {
      advance = callback;
      return setTimeout(() => {}, 60000);
    }
    return setTimeout(callback, delay);
  }) as typeof setTimeout);
  fireEvent.click(view.getByRole("button", { name: "Play replay" }));
  expect(advance).toBeDefined();
  act(() => advance!());
  expect(field?.battle.usersState[0]?.curHealth).toBe(80);
  expect(view.getByRole("slider").getAttribute("value")).toBe("1");
  expect(view.getByText("Battle start")).toBeTruthy();
  timer.mockRestore();
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() =>
    expect(view.getByRole("button", { name: "Refresh" }).hasAttribute("disabled")).toBe(
      false,
    ),
  );
  expect(view.getByRole("button", { name: "Play replay" })).toBeTruthy();
  expect(view.getByRole("slider").getAttribute("value")).toBe("0");
  expect(field?.battle.usersState[0]?.curHealth).toBe(100);
  expect(field?.animate).toBe(false);
  expect(view.getByText("Recorded action 0")).toBeTruthy();
  expect(view.getByText("100 / 100 HP")).toBeTruthy();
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
  fireEvent.click(view.getByRole("button", { name: "Next action" }));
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
  let advance: (() => void) | undefined;
  const setTimeout = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    delay?: number,
  ) => {
    if (delay === 3000) {
      advance = callback;
      return setTimeout(() => {}, 60000);
    }
    return setTimeout(callback, delay);
  }) as typeof setTimeout);
  fireEvent.click(view.getByRole("button", { name: "Play replay" }));
  expect(advance).toBeDefined();
  act(() => advance!());
  expect(field?.battle.usersState[0]?.curHealth).toBe(50);
  expect(view.getByRole("slider").getAttribute("value")).toBe("1");
  expect(view.getByText("Battle start")).toBeTruthy();
  expect(view.getByText("Recorded action 0")).toBeTruthy();
  expect(view.getByText("100 / 100 HP")).toBeTruthy();
  act(() => field!.onPresent(1));
  expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy();
  expect(view.getByText("50 / 100 HP")).toBeTruthy();
  act(() => advance!());
  expect(field?.battle.usersState[0]?.curHealth).toBe(0);
  expect(view.getByRole("slider").getAttribute("value")).toBe("2");
  expect(view.getByText("Action 1 / 2 · Round 2")).toBeTruthy();
  expect(view.getByText("Recorded action 1")).toBeTruthy();
  expect(view.queryByText("End of recording")).toBeNull();
  act(() => field!.onPresent(2));
  expect(view.getByText("Action 2 / 2 · Round 3")).toBeTruthy();
  expect(view.getByText("Recorded action 2")).toBeTruthy();
  expect(view.getByText("0 / 100 HP")).toBeTruthy();
  expect(view.getByText("End of recording")).toBeTruthy();
});
