import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as appClient from "@/app/_trpc/client";
import { useResourceSilo, useWarTornRevival } from "@/hooks/useResourceSilos";
import * as toast from "@/libs/toast";
import * as userContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

const clients: QueryClient[] = [];
beforeEach(() =>
  Object.assign(vi.spyOn(appClient, "api" as never), {
    resourceSilos: testApi.resourceSilos,
    item: testApi.item,
    jutsu: testApi.jutsu,
    bloodline: testApi.bloodline,
    profile: testApi.profile,
    useUtils: testApi.useUtils,
  }),
);
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

it.each(["success", "uncertain response", "rejected"])(
  "reconciles granted ownership and marks owned-first catalogue pages stale without rereading them: %s",
  async (outcome) => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { staleTime: Infinity, retry: false },
        mutations: { retry: false },
      },
    });
    clients.push(client);
    let userId = "viewer";
    const ownedKey = getQueryKey(testApi.jutsu.getUserJutsus, {}, "query");
    const filteredKey = getQueryKey(
      testApi.jutsu.getUserJutsus,
      { name: "Reward" },
      "query",
    );
    const catalogueKey = getQueryKey(
      testApi.jutsu.getAll,
      { limit: 1, ownedFirst: true },
      "infinite",
    );
    const ordinaryKey = getQueryKey(testApi.jutsu.getAll, { limit: 1 }, "infinite");
    const profileKey = getQueryKey(testApi.profile.getUser, undefined, "query");
    const historyKey = getQueryKey(
      testApi.bloodline.getUserHistoricBloodlines,
      undefined,
      "query",
    );
    const publicKey = getQueryKey(
      testApi.profile.getPublicUser,
      { userId: "viewer" },
      "query",
    );
    const otherPublicKey = getQueryKey(
      testApi.profile.getPublicUser,
      { userId: "other" },
      "query",
    );
    const beforePublic = { userId: "viewer", badges: [], sageModeId: null };
    const afterPublic = {
      userId: "viewer",
      badges: [{ badgeId: "reward-badge" }],
      sageModeId: "reward-sage",
    };
    const catalogues = [
      testApi.bloodline.getAll,
      testApi.badge.getAll,
      testApi.sageMode.getAll,
      testApi.title.getAll,
    ].map((query) => getQueryKey(query, undefined, "query"));
    const before = [{ id: "existing", jutsuId: "existing" }];
    const after = [...before, { id: "granted", jutsuId: "reward" }];
    client.setQueryData(ownedKey, before);
    client.setQueryData(filteredKey, []);
    client.setQueryData(catalogueKey, {
      pages: [{ data: [{ id: "existing" }], nextCursor: 1 }],
      pageParams: [0],
    });
    client.setQueryData(ordinaryKey, {
      pages: [{ data: [{ id: "existing" }], nextCursor: 1 }],
      pageParams: [0],
    });
    client.setQueryData(profileKey, {
      userData: { userId: "viewer", status: "AWAKE" },
    });
    client.setQueryData(historyKey, []);
    client.setQueryData(publicKey, beforePublic);
    client.setQueryData(otherPublicKey, {
      userId: "other",
      badges: [],
      sageModeId: null,
    });
    catalogues.forEach((key) => client.setQueryData(key, []));
    client.setQueryData(
      getQueryKey(testApi.resourceSilos.getStatus, undefined, "query"),
      { window: { id: "spawn", active: true }, points: 60, claimed: false },
    );
    vi.spyOn(userContext, "useRequiredUserData").mockImplementation(
      () =>
        ({
          data: { userId },
          prepareUserUpdate: () => prepareUserUpdate(client, profileKey),
          updateUser: (patch, options) =>
            updateUserCache(client, profileKey, patch, options),
        }) as ReturnType<typeof userContext.useRequiredUserData>,
    );
    const requests: string[] = [];
    let settleClaim!: () => void;
    const settlement = new Promise<void>((resolve) => {
      settleClaim = resolve;
    });
    const trpc = fakeTrpcClient((path) => {
      requests.push(path);
      if (path === "resourceSilos.claim") {
        return settlement.then(() => {
          if (outcome === "uncertain response")
            throw new Error("Response lost after delivery");
          return {
            success: outcome === "success",
            windowId: "spawn",
            message: "Claim settled",
          };
        });
      }
      if (path === "resourceSilos.getStatus")
        return {
          window: { id: "spawn", active: true },
          points: 60,
          claimed: outcome !== "rejected",
        };
      if (path === "jutsu.getUserJutsus") return after;
      if (path === "jutsu.getAll")
        return { data: [{ id: "reward" }], nextCursor: undefined };
      if (path === "bloodline.getUserHistoricBloodlines")
        return [{ id: "reward-bloodline" }];
      if (path === "profile.getPublicUser") return afterPublic;
      throw new Error(`Unexpected read: ${path}`);
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <TrpcTestProviders client={trpc} queryClient={client}>
        {children}
      </TrpcTestProviders>
    );
    const claim = renderHook(useResourceSilo, { wrapper });
    let pending: Promise<unknown> | undefined;
    await act(async () => {
      pending = claim.result.current.claim.mutateAsync().catch(() => undefined);
    });
    await waitFor(() => expect(requests).toContain("resourceSilos.claim"));
    // A later actor render must not redirect the initiating actor's public-profile refresh.
    userId = "other";
    claim.rerender();
    await act(async () => {
      settleClaim();
      await pending;
    });
    const shouldReconcile = outcome !== "rejected";
    for (const key of [ownedKey, filteredKey, catalogueKey, historyKey, publicKey])
      expect(client.getQueryState(key)?.isInvalidated).toBe(shouldReconcile);
    for (const key of [ordinaryKey, otherPublicKey, ...catalogues])
      expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    // The claim marks the catalogue stale without rereading it while it is shown.
    expect(requests).not.toContain("jutsu.getAll");
    // Ownership views must recover on return even with an infinite stale time.
    const owned = renderHook(() => testApi.jutsu.getUserJutsus.useQuery({}), {
      wrapper,
    });
    const catalogue = renderHook(
      () =>
        testApi.jutsu.getAll.useInfiniteQuery(
          { limit: 1, ownedFirst: true },
          { getNextPageParam: (page) => page.nextCursor },
        ),
      { wrapper },
    );
    const history = renderHook(
      () => testApi.bloodline.getUserHistoricBloodlines.useQuery(),
      { wrapper },
    );
    const profile = renderHook(
      () => testApi.profile.getPublicUser.useQuery({ userId: "viewer" }),
      { wrapper },
    );
    if (shouldReconcile) {
      await waitFor(() =>
        expect(
          owned.result.current.data?.map(({ id, jutsuId }) => ({ id, jutsuId })),
        ).toEqual(after),
      );
      await waitFor(() =>
        expect(
          catalogue.result.current.data?.pages[0]?.data.map((row) => row.id),
        ).toEqual(["reward"]),
      );
      await waitFor(() =>
        expect(history.result.current.data?.map((row) => row.id)).toEqual([
          "reward-bloodline",
        ]),
      );
      await waitFor(() =>
        expect(profile.result.current.data?.badges.map((row) => row.badgeId)).toEqual([
          "reward-badge",
        ]),
      );
      expect(profile.result.current.data?.sageModeId).toBe("reward-sage");
    } else {
      expect(
        owned.result.current.data?.map(({ id, jutsuId }) => ({ id, jutsuId })),
      ).toEqual(before);
      expect(history.result.current.data).toEqual([]);
      expect(profile.result.current.data).toMatchObject(beforePublic);
      expect(requests).toEqual(["resourceSilos.claim", "resourceSilos.getStatus"]);
    }
  },
);

it("refreshes active inventory after uncertain claim profile recovery grants collection items", async () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, retry: false },
      mutations: { retry: false },
    },
  });
  clients.push(client);
  const profileKey = getQueryKey(testApi.profile.getUser, undefined, "query");
  const inventoryKey = getQueryKey(testApi.item.getUserItems, undefined, "query");
  const profile = { userData: { userId: "viewer", status: "AWAKE" } };
  client.setQueryData(profileKey, profile);
  client.setQueryData(inventoryKey, []);
  client.setQueryData(
    getQueryKey(testApi.resourceSilos.getStatus, undefined, "query"),
    { window: { id: "spawn", active: true }, points: 60, claimed: false },
  );
  vi.spyOn(userContext, "useRequiredUserData").mockImplementation(
    () =>
      ({
        data: { userId: "viewer" },
        prepareUserUpdate: () => prepareUserUpdate(client, profileKey),
        updateUser: (patch, options) =>
          updateUserCache(client, profileKey, patch, options),
      }) as ReturnType<typeof userContext.useRequiredUserData>,
  );
  let finishRecovery!: () => void;
  const recovery = new Promise<void>((resolve) => {
    finishRecovery = resolve;
  });
  let items: { id: string }[] = [];
  const requests: string[] = [];
  const trpc = fakeTrpcClient((path) => {
    requests.push(path);
    if (path === "resourceSilos.claim") throw new Error("Response lost after delivery");
    if (path === "resourceSilos.getStatus")
      return { window: { id: "spawn", active: true }, points: 60, claimed: true };
    if (path === "item.getUserItems") return [...items];
    if (path === "profile.getUser")
      return recovery.then(() => {
        // Profile recovery materializes completed collection quest rewards before returning.
        items = [{ id: "collection-reward" }];
        return profile;
      });
    throw new Error(`Unexpected read: ${path}`);
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  const hook = renderHook(
    () => ({
      silo: useResourceSilo(),
      inventory: testApi.item.getUserItems.useQuery(),
      profile: testApi.profile.getUser.useQuery(),
    }),
    { wrapper },
  );
  let pending: Promise<unknown> | undefined;
  await act(async () => {
    pending = hook.result.current.silo.claim.mutateAsync().catch(() => undefined);
  });
  await waitFor(() => expect(requests).toContain("profile.getUser"));
  const inventoryReadBeforeRecovery = requests.includes("item.getUserItems");
  await act(async () => {
    finishRecovery();
    await pending;
  });
  expect(inventoryReadBeforeRecovery).toBe(false);
  await waitFor(() =>
    expect(hook.result.current.inventory.data?.map((row) => row.id)).toEqual([
      "collection-reward",
    ]),
  );
  expect(client.getQueryState(inventoryKey)?.isInvalidated).toBe(false);
});

it.each(["shrine", "village", "stale", "uncertain"])(
  "delivers revival feedback before profile reconciliation: %s",
  async (outcome) => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    clients.push(client);
    const showToast = vi
      .spyOn(toast, "showMutationToast")
      .mockImplementation(() => undefined);
    let finishRecovery!: () => void;
    const recovery = new Promise<void>((resolve) => {
      finishRecovery = resolve;
    });
    const updateUser = vi.fn(() => {
      expect(showToast).toHaveBeenCalledTimes(1);
      return recovery;
    });
    vi.spyOn(userContext, "useRequiredUserData").mockReturnValue({
      prepareUserUpdate: () => undefined,
      updateUser,
    } as never);
    const result = {
      success: outcome !== "stale",
      message:
        outcome === "stale" ? "This revival choice is no longer available" : "Revived",
    };
    const trpc = fakeTrpcClient((path) => {
      if (path !== "resourceSilos.respawn")
        throw new Error(`Unexpected request: ${path}`);
      if (outcome === "uncertain") throw new Error("Response lost");
      return result;
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <TrpcTestProviders client={trpc} queryClient={client}>
        {children}
      </TrpcTestProviders>
    );
    const revival = renderHook(useWarTornRevival, { wrapper });
    let pending: Promise<unknown> | undefined;
    await act(async () => {
      pending = revival.result.current
        .mutateAsync({ destination: outcome === "village" ? "village" : "shrine" })
        .catch(() => undefined);
    });
    await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(1));
    expect(revival.result.current.isPending).toBe(true);
    expect(showToast).toHaveBeenCalledWith(
      outcome === "uncertain" ? { success: false, message: "Response lost" } : result,
    );
    await act(async () => {
      finishRecovery();
      await pending;
    });
    await waitFor(() => expect(revival.result.current.isPending).toBe(false));
    expect(showToast).toHaveBeenCalledTimes(1);
  },
);
