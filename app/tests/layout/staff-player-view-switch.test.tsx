import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  InfiniteQueryObserver,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as client from "@/app/_trpc/client";
import type { LogType } from "@/drizzle/constants";
import { trackPlayerViewReads } from "@/hooks/useStaffPlayerViewCacheUpdate";
import { StaffPlayerViewSwitch } from "@/layout/StaffPlayerViewSwitch";
import * as toast from "@/libs/toast";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;
let requests: { path: string; input: unknown }[];
let success: boolean;
let updateUser: ReturnType<typeof vi.fn>;
let refreshUser: ReturnType<typeof vi.fn>;

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  requests = [];
  success = true;
  updateUser = vi.fn(async () => true);
  refreshUser = vi.fn(async () => true);
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: testApi.profile,
    forum: testApi.forum,
    blackmarket: testApi.blackmarket,
  });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  mockUserContextValue({
    userId: "viewer",
    data: { playsAsPlayer: false },
    updateUser,
    refreshUser,
  } as never);
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
});

const mount = () =>
  render(
    <TrpcTestProviders
      client={fakeTrpcClient(async (path, input) => {
        requests.push({ path, input });
        return { success, message: success ? "Updated preferences" : "Failed" };
      })}
      queryClient={queryClient}
    >
      <StaffPlayerViewSwitch />
    </TrpcTestProviders>,
  );

for (const initialView of [false, true]) {
  it(`reconciles profile content and other queries when player view becomes ${!initialView}`, async () => {
    mockUserContextValue({
      data: { playsAsPlayer: initialView },
      updateUser,
      refreshUser,
    } as never);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const view = mount();
    await act(async () => {
      fireEvent.click(view.getByRole("switch", { name: "Play as a regular player" }));
    });
    await waitFor(() =>
      expect(updateUser).toHaveBeenCalledWith({ playsAsPlayer: !initialView }),
    );
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1));
    expect(requests).toEqual([
      { path: "profile.updatePreferences", input: { playsAsPlayer: !initialView } },
    ]);
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
    const { predicate } = invalidate.mock.calls[0]![0] as unknown as {
      predicate: (query: { queryKey: unknown[] }) => boolean;
    };
    const refreshed = (path: string[]) =>
      predicate({ queryKey: [path, { type: "query" }] });
    for (const path of [
      ["quests", "getAll"],
      ["skillTree", "getAll"],
      ["bloodright", "get"],
      ["sageMode", "getAll"],
      ["data", "getSkillTreeBalanceStatistics"],
      ["data", "getSkillTreeEffectsBalanceStatistics"],
      ["bloodright", "catalog"],
      ["jutsu", "getReskinParents"],
      ["ai", "getAiRelations"],
      ["item", "getItemRelations"],
      ["jutsu", "getJutsuRelations"],
      ["skillTree", "get"],
      ["quests", "get"],
    ]) {
      expect(refreshed(path)).toBe(true);
    }
    // UserContext owns the profile refresh; other queries use their existing keys.
    expect(refreshed(["profile", "getUser"])).toBe(false);
    expect(refreshed(["profile", "getDashboard"])).toBe(false);
    expect(refreshed(["comments", "getUserConversations"])).toBe(false);
    expect(refreshed(["forum", "personal"])).toBe(false);
    expect(refreshed(["forum", "uploads"])).toBe(false);
    expect(refreshed(["data", "getAiEffectsBalanceStatistics"])).toBe(false);
  });
}

it("keeps public catalogue pages and only evicts requests for hidden content", async () => {
  const catalogueKeys = (filter: { hidden?: boolean }) => {
    const page = { ...filter, limit: 10 };
    const effects = { ...filter, effect: ["damage"] };
    return [
      getQueryKey(testApi.item.getAll, page, "infinite"),
      getQueryKey(testApi.jutsu.getAll, { ...filter, limit: 100 }, "infinite"),
      getQueryKey(testApi.bloodline.getAll, { ...filter, limit: 500 }, "query"),
      getQueryKey(testApi.bloodline.getAll, page, "infinite"),
      getQueryKey(testApi.jutsu.getAllReskins, page, "infinite"),
      getQueryKey(testApi.bloodline.getAllReskins, page, "infinite"),
      getQueryKey(testApi.data.getItemEffectsBalanceStatistics, effects, "query"),
      getQueryKey(testApi.data.getJutsuEffectsBalanceStatistics, effects, "query"),
      getQueryKey(testApi.data.getBloodlineEffectsBalanceStatistics, effects, "query"),
    ];
  };
  const publicKeys = [...catalogueKeys({}), ...catalogueKeys({ hidden: false })];
  const hiddenKeys = catalogueKeys({ hidden: true });
  for (const key of [...publicKeys, ...hiddenKeys]) queryClient.setQueryData(key, []);
  const view = mount();
  fireEvent.click(view.getByRole("switch", { name: "Play as a regular player" }));
  await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1));
  for (const key of publicKeys)
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  for (const key of hiddenKeys) expect(queryClient.getQueryState(key)).toBeUndefined();
});

it("keeps loaded manual log pages and evicts only histories filtered by player view", async () => {
  const history = (logtype: LogType, relatedId?: string) =>
    getQueryKey(
      testApi.logs.getContentChanges,
      { logtype, relatedId, limit: 50 },
      "infinite",
    );
  const userLog = history("user");
  const retained = [userLog, history("clan"), history("badge", "badge-id")];
  const filtered = [
    history("clan", "clan-id"),
    history("jutsu"),
    history("item", "item-id"),
    history("bloodline"),
    history("guide"),
  ];
  const pages = { pages: [{ data: [] }, { data: [] }], pageParams: [null, 1] };
  for (const key of [...retained, ...filtered]) queryClient.setQueryData(key, pages);
  const queryFn = vi.fn(async () => pages);
  const observer = new QueryObserver(queryClient, {
    queryKey: userLog,
    queryFn,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  const view = mount();
  fireEvent.click(view.getByRole("switch", { name: "Play as a regular player" }));
  await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1));
  unsubscribe();
  expect(queryFn).not.toHaveBeenCalled();
  for (const key of retained) expect(queryClient.getQueryData(key)).toBe(pages);
  for (const key of filtered) expect(queryClient.getQueryState(key)).toBeUndefined();
});

const trackProfileReads = () => {
  trackPlayerViewReads(queryClient);
  return (playsAsPlayer: boolean) =>
    queryClient.fetchQuery({
      queryKey: getQueryKey(testApi.profile.getUser, undefined, "query"),
      queryFn: async () => ({
        userData: { userId: "viewer", role: "MODERATOR", playsAsPlayer },
      }),
    });
};

for (const initialStatus of ["all", "OPEN"] as const) {
  it(`loads only the open board when player view hides the ${initialStatus} bounty filter`, async () => {
    const readProfile = trackProfileReads();
    await readProfile(false);
    const reads: string[] = [];
    const board = (status: "all" | "OPEN") => ({
      queryKey: getQueryKey(testApi.bounty.board, { status, limit: 20 }, "infinite"),
      queryFn: async () => {
        reads.push(status);
        return [];
      },
      initialPageParam: 0,
      getNextPageParam: () => undefined,
      staleTime: Infinity,
    });
    const staff = board(initialStatus);
    queryClient.setQueryData(staff.queryKey, { pages: [[]], pageParams: [0] });
    const observer = new InfiniteQueryObserver(queryClient, staff);
    const unsubscribe = observer.subscribe(() => {});
    await readProfile(true);
    observer.setOptions(board("OPEN"));
    unsubscribe();
    expect(reads).toEqual(["OPEN"]);
    if (initialStatus !== "OPEN")
      expect(queryClient.getQueryData(staff.queryKey)).toBeUndefined();
  });
}

it("clears the outgoing named ledger without fetching it again after a profile read", async () => {
  const readProfile = trackProfileReads();
  await readProfile(false);
  const offers = testApi.blackmarket.getRyoOffers;
  const named = getQueryKey(
    offers,
    { audience: "Public", anonymous: false },
    "infinite",
  );
  const unaffected = [
    getQueryKey(offers, { audience: "Directed", anonymous: true }, "infinite"),
    getQueryKey(offers, { audience: "Public", activeToggle: true }, "infinite"),
    getQueryKey(offers, { audience: "All" }, "infinite"),
    getQueryKey(offers, {}, "infinite"),
  ];
  for (const key of [named, ...unaffected]) queryClient.setQueryData(key, []);
  const queryFn = vi.fn(async () => []);
  const observer = new QueryObserver(queryClient, {
    queryKey: named,
    queryFn,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  await readProfile(true);
  unsubscribe();
  expect(queryClient.getQueryData(named)).toBeUndefined();
  expect(queryFn).not.toHaveBeenCalled();
  for (const key of unaffected)
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
});

it("evicts inactive queries filtered by player view and preserves the conversation inbox", async () => {
  const filteredKeys = [
    getQueryKey(testApi.anbu.get, { id: "squad" }, "query"),
    getQueryKey(testApi.anbu.getAll, { villageId: "other" }, "query"),
    getQueryKey(testApi.anbu.getRequests, { squadId: "squad" }, "query"),
    getQueryKey(testApi.auction.getAuctionListing, { auctionId: "lot" }, "query"),
    getQueryKey(testApi.auction.getAuctionListings, {}, "infinite"),
    getQueryKey(testApi.blackmarket.getRyoOffers, { audience: "Directed" }, "infinite"),
    getQueryKey(testApi.bloodline.getAllNames, undefined, "query"),
    getQueryKey(testApi.bounty.board, {}, "infinite"),
    getQueryKey(testApi.comments.getReportComments, { id: "ban" }, "infinite"),
    getQueryKey(testApi.forum.getContext, undefined, "query"),
    getQueryKey(testApi.forum.administration, { query: "", reviewPage: 0 }, "query"),
    getQueryKey(testApi.forum.getThreads, { boardId: "staff" }, "infinite"),
    getQueryKey(testApi.comments.getForumComments, { thread_id: "staff" }, "query"),
    getQueryKey(testApi.item.getAllNames, undefined, "query"),
    getQueryKey(testApi.jutsu.getAllNames, undefined, "query"),
    getQueryKey(testApi.linkPromotion.getLinkPromotions, {}, "infinite"),
    getQueryKey(testApi.profile.getPublicUser, { userId: "other" }, "query"),
    getQueryKey(testApi.quests.getAll, { limit: 10, hidden: true }, "infinite"),
    getQueryKey(testApi.quests.getAllNames, undefined, "query"),
    getQueryKey(testApi.reports.getBan, undefined, "query"),
    getQueryKey(testApi.sageMode.getAll, { limit: 10 }, "infinite"),
    getQueryKey(testApi.sageMode.getAllNames, undefined, "query"),
    getQueryKey(testApi.shrine.getBoostTemplate, { villageId: "other" }, "query"),
    getQueryKey(testApi.skillTree.getAll, { limit: 500 }, "infinite"),
    getQueryKey(testApi.skillTree.getAllFolders, { includeHidden: true }, "query"),
    getQueryKey(testApi.skillTree.getAllNames, undefined, "query"),
    getQueryKey(testApi.skillTree.getFolderStats, undefined, "query"),
    getQueryKey(testApi.skillTree.getUserSkills, undefined, "query"),
    getQueryKey(testApi.villageMission.get, { id: "home" }, "query"),
    getQueryKey(testApi.war.getElderVotes, { villageId: "other" }, "query"),
  ];
  const ownProfile = getQueryKey(
    testApi.profile.getPublicUser,
    { userId: "viewer" },
    "query",
  );
  queryClient.setQueryData(ownProfile, { userId: "viewer" });
  const inbox = getQueryKey(testApi.comments.getUserConversations, undefined, "query");
  for (const key of filteredKeys) queryClient.setQueryData(key, { canModerate: true });
  queryClient.setQueryData(inbox, ["conversation"]);
  const view = mount();
  fireEvent.click(view.getByRole("switch", { name: "Play as a regular player" }));
  await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1));
  for (const key of filteredKeys) expect(queryClient.getQueryData(key)).toBeUndefined();
  expect(queryClient.getQueryData(ownProfile)).toEqual({ userId: "viewer" });
  expect(queryClient.getQueryData(inbox)).toEqual(["conversation"]);
});

it("keeps the switch pending until filtered content has reloaded", async () => {
  let settleRefresh: (value: boolean) => void = () => {};
  refreshUser.mockImplementation(
    () =>
      new Promise<boolean>((resolve) => {
        settleRefresh = resolve;
      }),
  );
  const view = mount();
  const toggle = view.getByRole("switch", { name: "Play as a regular player" });
  await act(async () => {
    fireEvent.click(toggle);
  });
  await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1));
  expect(toggle.hasAttribute("disabled")).toBe(true);
  fireEvent.click(toggle);
  expect(requests).toHaveLength(1);
  await act(async () => {
    settleRefresh(true);
  });
  await waitFor(() => expect(toggle.hasAttribute("disabled")).toBe(false));
});

it("keeps the profile unchanged when saving fails", async () => {
  success = false;
  const view = mount();
  await act(async () => {
    fireEvent.click(view.getByRole("switch", { name: "Play as a regular player" }));
  });
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(updateUser).not.toHaveBeenCalled();
  expect(refreshUser).not.toHaveBeenCalled();
});
