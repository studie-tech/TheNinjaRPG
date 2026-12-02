import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as client from "@/app/_trpc/client";
import * as characterSprites from "@/hooks/characterSprites";
import * as combat from "@/hooks/combat";
import * as combatEntry from "@/hooks/combatEntry";
import * as ContentBox from "@/layout/ContentBox";
import { BattleLogScreen } from "@/screens/battlelog/BattleLogScreen";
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
