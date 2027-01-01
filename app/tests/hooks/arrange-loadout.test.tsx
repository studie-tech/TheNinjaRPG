import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as appClient from "@/app/_trpc/client";
import type { UserUpdate, UserUpdateOptions } from "@/deltas/profile";
import { useArrangeLoadout } from "@/hooks/useArrangeLoadout";
import { arrangeJutsuLoadout } from "@/libs/jutsuLoadout";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import type { JutsuLoadoutChange } from "@/validators/jutsu";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

type Result = appClient.RouterOutputs["jutsu"]["arrangeLoadout"];
type Input = appClient.RouterInputs["jutsu"]["arrangeLoadout"];
type Loadout = { id: string; name: string; jutsuIds: string[] };
type Owned = { id: string; jutsuId: string; equipped: boolean };

const keys = {
  loadouts: getQueryKey(testApi.jutsu.getLoadouts, undefined, "query"),
  jutsus: getQueryKey(testApi.jutsu.getUserJutsus, {}, "query"),
  searched: getQueryKey(testApi.jutsu.getUserJutsus, { name: "search" }, "query"),
  user: getQueryKey(testApi.profile.getUser, undefined, "query"),
};
const cleanups: (() => void)[] = [];

beforeEach(() =>
  Object.assign(vi.spyOn(appClient, "api" as never), {
    jutsu: testApi.jutsu,
    profile: testApi.profile,
    useUtils: testApi.useUtils,
  }),
);
afterEach(() => {
  cleanup();
  cleanups.splice(0).forEach((run) => run());
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

/** The answer the server gives when it accepts the change. */
const accept = ({ loadoutId, change, ...seen }: Input): Result => {
  const arranged = arrangeJutsuLoadout(
    { jutsuIds: seen.expectedJutsuIds, equippedJutsuIds: seen.expectedEquippedIds },
    change,
  );
  if (!arranged) throw new Error("Nothing to arrange");
  const { jutsuIds, equippedJutsuIds } = arranged;
  return {
    success: true,
    message: "Loadout updated",
    data: { loadoutId, jutsuIds, equippedJutsuIds },
    userPatch: {
      loadout: { jutsuIds },
      jutsus: equippedJutsuIds.map((jutsuId) => ({ jutsuId })),
    },
  };
};

/** The hook over real query caches; `reads` lists each query fetched from the server. */
const setup = (respond: (input: Input) => Result | Promise<Result>) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const rows: Owned[] = ["a", "b", "new"].map((jutsuId) => ({
    id: `owned-${jutsuId}`,
    jutsuId,
    equipped: jutsuId !== "new",
  }));
  const stored = {
    loadouts: [
      { id: "main", name: "Main", jutsuIds: ["a", "stored", "b"] },
      { id: "spare", name: "Spare", jutsuIds: ["b"] },
    ] satisfies Loadout[],
    jutsus: rows,
    searched: rows,
    user: {
      userData: {
        userId: "player",
        jutsuLoadout: "main",
        loadout: { jutsuIds: ["a", "stored", "b"] },
        jutsus: [{ jutsuId: "a" }, { jutsuId: "b" }],
      },
    },
  };
  const reads: string[] = [];
  for (const name of ["loadouts", "jutsus", "searched", "user"] as const) {
    client.setQueryData(keys[name], stored[name]);
    const observer = new QueryObserver(client, {
      queryKey: keys[name],
      queryFn: async () => {
        reads.push(name);
        return stored[name];
      },
    });
    cleanups.push(observer.subscribe(() => {}));
  }
  cleanups.push(() => client.clear());
  const read = <T,>(name: keyof typeof keys) => client.getQueryData<T>(keys[name])!;
  const profile = () => read<typeof stored.user>("user").userData;
  mockUserContextValue(
    () =>
      ({
        data: profile(),
        prepareUserUpdate: () => prepareUserUpdate(client, keys.user),
        updateUser: (update: UserUpdate | undefined, options?: UserUpdateOptions) =>
          updateUserCache(client, keys.user, update, options),
      }) as never,
  );
  const requests: Input[] = [];
  const transport = fakeTrpcClient((path, input) => {
    if (path !== "jutsu.arrangeLoadout") throw new Error(`Unexpected ${path}`);
    requests.push(input as Input);
    return respond(input as Input);
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={transport} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  /** Everything the caches show about the loadout, one line per view. */
  const shown = () => ({
    order: read<Loadout[]>("loadouts").find((row) => row.id === "main")?.jutsuIds,
    equipped: read<Owned[]>("jutsus").flatMap((row) =>
      row.equipped ? [row.jutsuId] : [],
    ),
    profileOrder: profile().loadout.jutsuIds,
    profileEquipped: profile().jutsus.map((row) => row.jutsuId),
  });
  const { result } = renderHook(
    () =>
      useArrangeLoadout({
        loadoutId: "main",
        jutsuIds: ["a", "stored", "b"],
        equippedJutsuIds: ["a", "b"],
      }),
    { wrapper },
  );
  return { client, stored, reads, requests, result, shown, read };
};

const original = {
  order: ["a", "stored", "b"],
  equipped: ["a", "b"],
  profileOrder: ["a", "stored", "b"],
  profileEquipped: ["a", "b"],
};
const replaced = {
  order: ["new", "stored", "b"],
  equipped: ["b", "new"],
  profileOrder: ["new", "stored", "b"],
  profileEquipped: ["new", "b"],
};
const replace: JutsuLoadoutChange = {
  type: "place",
  jutsuId: "new",
  targetJutsuId: "a",
};
const swap: JutsuLoadoutChange = { type: "place", jutsuId: "a", targetJutsuId: "b" };

it("shows a change in every view before the answer and keeps it without a read", async () => {
  const answer = deferred<void>();
  const view = setup(async (input) => {
    await answer.promise;
    return accept(input);
  });
  let outcome: Promise<unknown> | undefined;
  act(() => {
    outcome = view.result.current.arrange(replace);
  });
  await waitFor(() => expect(view.requests).toHaveLength(1));
  expect(view.requests[0]).toEqual({
    loadoutId: "main",
    change: replace,
    expectedJutsuIds: ["a", "stored", "b"],
    expectedEquippedIds: ["a", "b"],
  });
  expect(view.shown()).toEqual(replaced);
  expect(view.result.current.isPending).toBe(true);
  await act(async () => {
    answer.resolve();
    expect(await outcome).toEqual({ success: true, message: "Loadout updated" });
  });
  expect(view.result.current.isPending).toBe(false);
  expect(view.shown()).toEqual(replaced);
  expect(view.read<Loadout[]>("loadouts")[1]).toEqual(view.stored.loadouts[1]!);
  expect(view.read<Owned[]>("searched")).toEqual(view.read<Owned[]>("jutsus"));
  expect(view.reads).toEqual([]);
});

it("needs no read at all after a reorder", async () => {
  const view = setup(accept);
  await act(async () => {
    await view.result.current.arrange(swap);
  });
  expect(view.shown()).toEqual({
    order: ["b", "stored", "a"],
    equipped: ["a", "b"],
    profileOrder: ["b", "stored", "a"],
    profileEquipped: ["b", "a"],
  });
  expect(view.reads).toEqual([]);
});

it("puts the old state back after a refusal, explains it and clears it on the next try", async () => {
  const message = "You cannot equip more than 1 stun jutsu";
  const second = deferred<Result>();
  const view = setup(() =>
    view.requests.length === 1 ? { success: false, message } : second.promise,
  );
  await act(async () => {
    expect(await view.result.current.arrange(replace)).toEqual({
      success: false,
      message,
    });
  });
  expect(view.shown()).toEqual(original);
  expect(view.result.current.refusal).toEqual({ change: replace, message });
  expect(view.reads).toEqual([]);
  let retry: Promise<unknown> | undefined;
  act(() => {
    retry = view.result.current.arrange(replace);
  });
  await waitFor(() => expect(view.result.current.refusal).toBeNull());
  await act(async () => {
    second.resolve(accept(view.requests[1]!));
    await retry;
  });
  expect(view.shown()).toEqual(replaced);
});

it("reads every view again when the player's loadout was out of date", async () => {
  const view = setup(() => ({
    success: false,
    message: "Your loadout changed. Check it and try again.",
    isLoadoutStale: true,
  }));
  view.stored.loadouts[0]!.jutsuIds = ["b", "a"];
  await act(async () => {
    await view.result.current.arrange(replace);
  });
  await waitFor(() => expect(view.shown().order).toEqual(["b", "a"]));
  expect([...view.reads].sort()).toEqual(["jutsus", "loadouts", "searched", "user"]);
});

it("restores and reads again when it cannot know whether the change was saved", async () => {
  const view = setup(async () => {
    throw new TRPCClientError("Unknown error", {
      meta: { response: new Response("", { status: 503 }) },
    });
  });
  await act(async () => {
    const outcome = await view.result.current.arrange(replace);
    expect(outcome).toEqual({
      success: false,
      message:
        "Could not confirm whether this change was saved. Check your loadout and try again.",
    });
  });
  await waitFor(() => expect(view.shown()).toEqual(original));
  expect([...view.reads].sort()).toEqual(["jutsus", "loadouts", "searched", "user"]);
  expect(view.result.current.refusal?.change).toEqual(replace);
  expect(view.result.current.isPending).toBe(false);
});

it("sends one change at a time and none that changes nothing", async () => {
  const answer = deferred<void>();
  const view = setup(async (input) => {
    await answer.promise;
    return accept(input);
  });
  await act(async () => {
    expect(
      await view.result.current.arrange({
        type: "place",
        jutsuId: "a",
        targetJutsuId: "a",
      }),
    ).toBeUndefined();
  });
  expect(view.requests).toEqual([]);
  let first: Promise<unknown> | undefined;
  await act(async () => {
    first = view.result.current.arrange(replace);
    expect(await view.result.current.arrange(swap)).toBeUndefined();
  });
  await act(async () => {
    answer.resolve();
    await first;
  });
  expect(view.requests.map((request) => request.change)).toEqual([replace]);
});

it("does not hold a change back until the connection returns", async () => {
  onlineManager.setOnline(false);
  const view = setup(accept);
  await act(async () => {
    expect((await view.result.current.arrange(swap))?.success).toBe(true);
  });
  expect(view.requests).toHaveLength(1);
});

it("leaves a list that is being read to its read, which then starts over", async () => {
  const view = setup(accept);
  const pending = deferred<Loadout[]>();
  const order = ["new", "stored", "b"];
  void view.client.fetchQuery({
    queryKey: keys.loadouts,
    staleTime: 0,
    queryFn: () => pending.promise,
  });
  view.stored.loadouts[0]!.jutsuIds = order;
  await act(async () => {
    await view.result.current.arrange(replace);
  });
  pending.resolve([{ id: "main", name: "Main", jutsuIds: ["old"] }]);
  await waitFor(() => expect(view.shown()).toEqual(replaced));
});

it("starts the first read of the loadouts over when a change was saved meanwhile", async () => {
  const view = setup(accept);
  const first = deferred<Loadout[]>();
  let reads = 0;
  view.client.removeQueries({ queryKey: keys.loadouts });
  const observer = new QueryObserver(view.client, {
    queryKey: keys.loadouts,
    queryFn: () => (reads++ === 0 ? first.promise : view.stored.loadouts),
  });
  cleanups.push(observer.subscribe(() => {}));
  view.stored.loadouts[0]!.jutsuIds = replaced.order;
  await act(async () => {
    await view.result.current.arrange(replace);
  });
  first.resolve([{ id: "main", name: "Main", jutsuIds: ["old"] }]);
  await waitFor(() => expect(view.shown()).toEqual(replaced));
  expect(reads).toBe(2);
});

it("keeps the profile of another active loadout and reads it again", async () => {
  const view = setup(accept);
  const user = {
    userData: { ...view.stored.user.userData, jutsuLoadout: "spare" },
  };
  view.client.setQueryData(keys.user, user);
  await act(async () => {
    await view.result.current.arrange(swap);
  });
  expect(view.reads).toEqual(["user"]);
});

it("sends a change of a loadout beyond the allowance without reading the list", async () => {
  const view = setup(accept);
  // The server lists only as many loadouts as the player may have now.
  view.client.setQueryData(keys.loadouts, [view.stored.loadouts[1]!]);
  await act(async () => {
    await view.result.current.arrange(replace);
  });
  expect(view.requests).toHaveLength(1);
  expect(view.reads).toEqual([]);
  expect(view.shown()).toMatchObject({
    equipped: replaced.equipped,
    profileOrder: replaced.profileOrder,
  });
});

it.each([
  ["jutsus", (rows: object) => [...(rows as Owned[])]],
  ["user", (user: object) => ({ ...user })],
] as const)(
  "reads again what a refused change could not take back: %s",
  async (name, copy) => {
    const answer = deferred<Result>();
    const view = setup(() => answer.promise);
    let outcome: Promise<unknown> | undefined;
    act(() => {
      outcome = view.result.current.arrange(replace);
    });
    await waitFor(() => expect(view.requests).toHaveLength(1));
    // Another answer changes a cached view meanwhile.
    act(() => view.client.setQueryData(keys[name], (current: object) => copy(current)));
    await act(async () => {
      answer.resolve({ success: false, message: "No" });
      await outcome;
    });
    await waitFor(() => expect(view.shown()).toEqual(original));
    expect(view.reads).toContain(name);
  },
);
