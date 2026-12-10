import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as appClient from "@/app/_trpc/client";
import type { UserCache, UserUpdate, UserUpdateOptions } from "@/deltas/profile";
import { useAutoCombatSetting } from "@/hooks/combat";
import * as toast from "@/libs/toast";
import { updateUserCache } from "@/utils/userCache";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const disposals: (() => void)[] = [];

afterEach(() => {
  cleanup();
  for (const dispose of disposals.splice(0)) dispose();
  vi.restoreAllMocks();
});

/** Hold preference writes while using the real mutation scopes and profile cache writers. */
const harness = (holdRefresh = false) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const key = getQueryKey(testApi.profile.getUser, undefined, "query");
  const stored = { defaultAutoCombat: true, defaultPvpAutoCombat: false };
  const profile = () =>
    ({ userData: { userId: "auto-combat-player", ...stored } }) as UserCache;
  const refresh = deferred();
  const read = vi.fn(async () => {
    const snapshot = profile();
    if (holdRefresh) await refresh.promise;
    return snapshot;
  });
  client.setQueryData(key, profile());
  const observer = new QueryObserver(client, {
    queryKey: key,
    queryFn: read,
    staleTime: Infinity,
  });
  disposals.push(
    observer.subscribe(() => {}),
    () => client.clear(),
  );
  const writes: {
    completion: ReturnType<typeof deferred<{ success: boolean; message: string }>>;
  }[] = [];
  const trpc = fakeTrpcClient((_path, input) => {
    const completion = deferred<{ success: boolean; message: string }>();
    writes.push({ completion });
    return completion.promise.then((result) => {
      if (!result.success) return result;
      Object.assign(stored, input);
      return { ...result, userPatch: input };
    });
  });
  Object.assign(vi.spyOn(appClient, "api" as never), {
    useUtils: testApi.useUtils,
    profile: testApi.profile,
  });
  mockUserContextValue(() => ({
    data: client.getQueryData<UserCache>(key)?.userData,
    updateUser: (patch: UserUpdate | undefined, options?: UserUpdateOptions) =>
      updateUserCache(client, key, patch, options),
  }));
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  const settings = renderHook(
    () => ({
      pve: useAutoCombatSetting(),
      pvp: useAutoCombatSetting("defaultPvpAutoCombat"),
    }),
    { wrapper },
  );
  return {
    settings,
    writes,
    stored,
    read,
    refresh,
    client,
    cached: () => client.getQueryData<UserCache>(key)?.userData,
  };
};

it.each(["rejection", "transport error"] as const)(
  "reconciles a successful PvP opt-in after another preference's %s refetch",
  async (failure) => {
    const { settings, writes, stored, read, client, cached } = harness();
    act(() => {
      settings.result.current.pve[1](false);
      settings.result.current.pvp[1](true);
    });
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(cached()?.defaultPvpAutoCombat).toBe(true);
    await act(async () => {
      if (failure === "rejection")
        writes[0]!.completion.resolve({ success: false, message: "Save rejected" });
      else writes[0]!.completion.reject(new Error("Offline"));
    });
    await waitFor(() => expect(client.isMutating()).toBe(1));
    expect(cached()?.defaultPvpAutoCombat).toBe(false);
    await act(async () => {
      writes[1]!.completion.resolve({ success: true, message: "Saved" });
    });
    await waitFor(() => expect(client.isMutating()).toBe(0));
    settings.rerender();
    expect(stored.defaultPvpAutoCombat).toBe(true);
    expect(settings.result.current.pvp[0]).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
  },
);

it("keeps a stale failure refetch from overwriting the successful PvP save", async () => {
  const { settings, writes, read, refresh, client, cached } = harness(true);
  act(() => {
    settings.result.current.pve[1](false);
    settings.result.current.pvp[1](true);
  });
  await waitFor(() => expect(writes).toHaveLength(2));
  await act(async () => {
    writes[0]!.completion.resolve({ success: false, message: "Save rejected" });
  });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  await act(async () => {
    writes[1]!.completion.resolve({ success: true, message: "Saved" });
  });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(cached()?.defaultPvpAutoCombat).toBe(true);
  await act(async () => refresh.resolve());
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(cached()?.defaultPvpAutoCombat).toBe(true);
});

it("keeps a newer queued choice visible and saves it without a profile read", async () => {
  const { settings, writes, stored, read, client, cached } = harness();
  act(() => {
    settings.result.current.pvp[1](true);
    settings.result.current.pvp[1](false);
  });
  await waitFor(() => expect(writes).toHaveLength(1));
  await act(async () => {
    writes[0]!.completion.resolve({ success: true, message: "Saved" });
  });
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(cached()?.defaultPvpAutoCombat).toBe(false);
  await act(async () => {
    writes[1]!.completion.resolve({ success: true, message: "Saved" });
  });
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(stored.defaultPvpAutoCombat).toBe(false);
  expect(cached()?.defaultPvpAutoCombat).toBe(false);
  expect(read).not.toHaveBeenCalled();
});
