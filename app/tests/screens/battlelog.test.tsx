import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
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
  window.location.hash = "#replay";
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
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <section>{children}</section>
  ));
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  window.location.hash = "";
  vi.restoreAllMocks();
});

const setup = (readBattle: () => unknown) => {
  const reads: string[] = [];
  const trpc = fakeTrpcClient((path) => {
    reads.push(path);
    if (path === "combat.getBattle") return readBattle();
    if (path === "combat.getBattleHistoryEntry") return null;
    if (path === "combat.getBattleReplay")
      return { entries: [], nextCursor: undefined };
    throw new Error(`Unexpected procedure ${path}`);
  });
  const screen = () => (
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <BattleLogScreen params={{ battleid: battleId }} />
    </TrpcTestProviders>
  );
  return { view: render(screen()), screen, reads };
};

it("keeps a deep-linked replay unfetched until the battle is confirmed finished", async () => {
  const status = deferred<typeof live>();
  let state: unknown = status.promise;
  const { view, reads } = setup(() => state);
  await waitFor(() => expect(reads).toContain("combat.getBattle"));
  expect(reads).not.toContain("combat.getBattleReplay");
  await act(async () => status.resolve(live));
  await waitFor(() =>
    expect(view.getByRole("button", { name: "Refresh" })).toBeTruthy(),
  );
  expect(reads).not.toContain("combat.getBattleReplay");

  const settlement = deferred<typeof finished>();
  state = settlement.promise;
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() =>
    expect(view.getByRole("button", { name: "Refresh" }).hasAttribute("disabled")).toBe(
      true,
    ),
  );
  expect(reads).not.toContain("combat.getBattleReplay");
  await act(async () => settlement.resolve(finished));
  await waitFor(() => expect(view.getByText(/Replay unavailable/)).toBeTruthy());
  expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(1);
  await waitFor(() =>
    expect(
      reads.filter((path) => path === "combat.getBattleHistoryEntry"),
    ).toHaveLength(2),
  );
});

it("allows retry after a failed battle status lookup without fetching a replay", async () => {
  let fail = true;
  const { view, reads } = setup(() => {
    if (fail) throw new Error("Status unavailable");
    return finished;
  });
  await waitFor(() => expect(view.getByRole("alert")).toBeTruthy());
  expect(reads).not.toContain("combat.getBattleReplay");
  fail = false;
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(view.getByText(/Replay unavailable/)).toBeTruthy());
  expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(1);
});

it("rechecks a cached live battle on return and refreshes an earlier partial recording", async () => {
  queryClient.setQueryData(
    getQueryKey(testApi.combat.getBattle, { battleId }, "query"),
    live,
  );
  queryClient.setQueryData(
    getQueryKey(testApi.combat.getBattleReplay, { battleId }, "infinite"),
    { pages: [{ entries: [], nextCursor: undefined }], pageParams: [undefined] },
  );
  const { view, reads } = setup(() => finished);
  await waitFor(() => expect(view.getByText(/Replay unavailable/)).toBeTruthy());
  await waitFor(() =>
    expect(reads.filter((path) => path === "combat.getBattleReplay")).toHaveLength(1),
  );
  expect(reads.filter((path) => path === "combat.getBattle")).toHaveLength(1);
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
