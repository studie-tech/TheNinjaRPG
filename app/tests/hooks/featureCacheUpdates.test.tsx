import { afterEach, beforeAll, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import type { ReactNode } from "react";
import * as appClient from "@/app/_trpc/client";
import { getEquippedInventory, getFavoriteInventory } from "@/deltas/item";
import { getForgottenJutsus } from "@/deltas/jutsu";
import type { UserItem } from "@/drizzle/schema";
import type { useFavoriteItem as FavoriteHook } from "@/hooks/useFavoriteItem";
import type { useInventoryCacheUpdate as InventoryCacheHook } from "@/hooks/useInventoryCacheUpdate";
import { useJutsuCacheUpdate } from "@/hooks/useJutsuCacheUpdate";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

let useInventoryCacheUpdate: typeof InventoryCacheHook;
let useFavoriteItem: typeof FavoriteHook;
/** Bind the real typed procedures to this suite's provider without retaining other suites' mocks. */
const installApi = () =>
  Object.assign(vi.spyOn(appClient, "api" as never), {
    item: testApi.item,
    jutsu: testApi.jutsu,
    useUtils: testApi.useUtils,
  });
// Bun retains partial API mocks across suites; bind this provider before loading static keys.
beforeAll(async () => {
  installApi();
  ({ useInventoryCacheUpdate } = await import("@/hooks/useInventoryCacheUpdate"));
  ({ useFavoriteItem } = await import("@/hooks/useFavoriteItem"));
  vi.restoreAllMocks();
});
beforeEach(() => {
  installApi();
});
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.restoreAllMocks();
});

/** Exercise feature hooks against a shared cache and reject unexpected network requests. */
const harness = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  clients.push(client);
  const requests: string[] = [];
  const trpc = testApi.createClient({
    links: [
      () =>
        ({ op }) =>
          observable(() => {
            requests.push(op.path);
            throw new Error(`Unexpected request: ${op.path}`);
          }),
    ],
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  return { client, requests, wrapper };
};

it("shares inventory snapshots across consumers and updates both views without losing variant data", async () => {
  const { client, requests, wrapper } = harness();
  const itemsKey = getQueryKey(testApi.item.getUserItems, undefined, "query");
  const variantsKey = getQueryKey(
    testApi.item.getUserItemsWithVariants,
    undefined,
    "query",
  );
  const rows: Pick<UserItem, "id" | "equipped">[] = [{ id: "owned", equipped: "NONE" }];
  const variants = [{ ...rows[0]!, variants: ["saved-variant"] }];
  client.setQueryData(itemsKey, rows);
  client.setQueryData(variantsKey, variants);
  const view = renderHook(
    () => ({ first: useInventoryCacheUpdate(), second: useInventoryCacheUpdate() }),
    { wrapper },
  );
  const snapshot = view.result.current.first.prepareInventoryUpdate();
  await act(async () =>
    view.result.current.second.updateInventory(
      (current) =>
        getEquippedInventory(current, [
          { id: "owned", equipped: "HEAD", beforeEquipped: "NONE" },
        ]),
      snapshot,
    ),
  );
  expect(client.getQueryData(itemsKey)).toEqual([{ id: "owned", equipped: "HEAD" }]);
  expect(client.getQueryData<typeof variants>(variantsKey)?.[0]?.variants).toBe(
    variants[0]!.variants,
  );
  expect(client.getQueryData<typeof rows>(variantsKey)?.[0]?.equipped).toBe("HEAD");
  expect(requests).toEqual([]);
});

it("keeps missing-projection recovery for both inventory views", async () => {
  const { client, wrapper } = harness();
  const keys = [
    getQueryKey(testApi.item.getUserItems, undefined, "query"),
    getQueryKey(testApi.item.getUserItemsWithVariants, undefined, "query"),
  ];
  for (const key of keys) client.setQueryData(key, [{ id: "owned", equipped: "NONE" }]);
  const view = renderHook(useInventoryCacheUpdate, { wrapper });
  const snapshot = view.result.current.prepareInventoryUpdate();
  await act(async () => view.result.current.updateInventory(undefined, snapshot));
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

type Stack = Pick<UserItem, "id" | "isFavorite">;

/**
 * Both inventory views on screen over a server whose reads wait in `reads` once `isSlow`,
 * each with the rows as they were when it began, and whose stars wait in `saves`.
 */
const starHarness = async (variantOnlyType?: "CARD" | "WEAPON") => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const server = {
    rows: [
      { id: "blade", isFavorite: false },
      { id: "potion", isFavorite: false },
    ] as Stack[],
    isSlow: false,
    reads: [] as ReturnType<typeof deferred<Stack[]>>[],
    saves: [] as ReturnType<typeof deferred<{ success: boolean; message: string }>>[],
  };
  const trpc = fakeTrpcClient((path) => {
    if (path === "item.setFavorite") {
      const save = deferred<{ success: boolean; message: string }>();
      server.saves.push(save);
      return save.promise;
    }
    if (!server.isSlow) {
      if (variantOnlyType && path === "item.getUserItemsWithVariants") {
        return [
          ...server.rows,
          { id: "extra", isFavorite: false, item: { itemType: variantOnlyType } },
        ];
      }
      return server.rows;
    }
    const read = deferred<Stack[]>();
    server.reads.push(read);
    return read.promise;
  });
  const view = renderHook(
    () => ({
      carried: testApi.item.getUserItems.useQuery(),
      variants: testApi.item.getUserItemsWithVariants.useQuery(),
      favorite: useFavoriteItem(),
      cache: useInventoryCacheUpdate(),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <TrpcTestProviders client={trpc} queryClient={client}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  const stars = () =>
    [view.result.current.carried, view.result.current.variants].map(({ data }) =>
      (data as Stack[] | undefined)
        ?.filter((row) => row.isFavorite)
        .map(({ id }) => id),
    );
  await waitFor(() => expect(stars()).toEqual([[], []]));
  server.isSlow = true;
  return { server, view, stars };
};
const saved = { success: true, message: "Saved" };

it("patches both settled inventory views without a read, and undoes the patch", async () => {
  const { server, view, stars } = await starHarness();
  const patch = (isFavorite: boolean) =>
    act(async () =>
      view.result.current.cache.patchInventory((rows) =>
        getFavoriteInventory(rows, "blade", isFavorite),
      ),
    );
  await patch(true);
  await waitFor(() => expect(stars()).toEqual([["blade"], ["blade"]]));
  await patch(false);
  await waitFor(() => expect(stars()).toEqual([[], []]));
  expect(server.reads).toHaveLength(0);
});

it("reads both inventory views again when a patch does not know their rows", async () => {
  const { server, view, stars } = await starHarness();
  await act(async () => {
    void view.result.current.cache.patchInventory((rows) =>
      getFavoriteInventory(rows, "sold", true),
    );
  });
  await waitFor(() => expect(server.reads).toHaveLength(2));
  expect(stars()).toEqual([[], []]);
});

it.each([saved, { success: false, message: "Refused" }])(
  "updates a Kessen card star without reading either inventory on $message",
  async (answer) => {
    const { server, view, stars } = await starHarness("CARD");
    await act(async () => view.result.current.favorite.setFavorite("extra", true));
    await waitFor(() => expect(stars()).toEqual([[], ["extra"]]));
    expect(server.reads).toHaveLength(0);
    await act(async () => server.saves[0]?.resolve(answer));
    await waitFor(() => expect(view.result.current.favorite.pendingIds).toEqual([]));
    expect(stars()).toEqual([[], answer.success ? ["extra"] : []]);
    expect(server.reads).toHaveLength(0);
  },
);

it("recovers a missing non-card stack when starring it from the variants view", async () => {
  const { server, view, stars } = await starHarness("WEAPON");
  await act(async () => view.result.current.favorite.setFavorite("extra", true));
  await waitFor(() => expect(server.reads).toHaveLength(1));
  await act(async () =>
    server.reads[0]?.resolve([...server.rows, { id: "extra", isFavorite: false }]),
  );
  await waitFor(() => expect(server.saves).toHaveLength(1));
  await act(async () => server.saves[0]?.resolve(saved));
  await waitFor(() => expect(stars()).toEqual([["extra"], ["extra"]]));
  expect(server.reads).toHaveLength(1);
});

it("saves two stars side by side without reading the inventory", async () => {
  const { server, view, stars } = await starHarness();
  await act(async () => view.result.current.favorite.setFavorite("blade", true));
  await act(async () => view.result.current.favorite.setFavorite("potion", true));
  await waitFor(() => expect(server.saves).toHaveLength(2));
  await act(async () => server.saves[0]?.resolve(saved));
  await act(async () => server.saves[1]?.resolve(saved));
  await waitFor(() =>
    expect(stars()).toEqual([
      ["blade", "potion"],
      ["blade", "potion"],
    ]),
  );
  expect(server.reads).toHaveLength(0);
});

it("keeps each star saving until its own answer", async () => {
  const { server, view, stars } = await starHarness();
  const saving = () => view.result.current.favorite.pendingIds;
  await act(async () => view.result.current.favorite.setFavorite("blade", true));
  await act(async () => view.result.current.favorite.setFavorite("potion", true));
  await waitFor(() => expect(saving()).toEqual(["blade", "potion"]));
  await act(async () => server.saves[1]?.resolve(saved));
  await waitFor(() => expect(saving()).toEqual(["blade"]));
  await act(async () => server.saves[0]?.resolve({ success: false, message: "No" }));
  await waitFor(() => expect(saving()).toEqual([]));
  expect(stars()).toEqual([["potion"], ["potion"]]);
});

it.each(["before", "after"])(
  "keeps a saved star when a read from before the save answers %s it",
  async (order) => {
    const { server, view, stars } = await starHarness();
    await act(async () => view.result.current.favorite.setFavorite("blade", true));
    await waitFor(() => expect(server.saves).toHaveLength(1));
    // Another action reads the inventory while the star is not saved yet.
    const old = server.rows;
    await act(async () => {
      void view.result.current.cache.invalidateInventory();
    });
    await waitFor(() => expect(server.reads).toHaveLength(2));
    const answer = () =>
      act(async () => {
        for (const read of server.reads.slice(0, 2)) read.resolve(old);
      });
    if (order === "before") await answer();
    server.rows = old.map((row) => ({ ...row, isFavorite: row.id === "blade" }));
    server.isSlow = false;
    await act(async () => server.saves[0]?.resolve(saved));
    if (order === "after") await answer();
    await waitFor(() => expect(stars()).toEqual([["blade"], ["blade"]]));
  },
);

it("patches every loaded jutsu list and rereads only one that was being read", async () => {
  const { client, requests, wrapper } = harness();
  const keyOf = (input: { effect?: string[]; name?: string }) =>
    getQueryKey(testApi.jutsu.getUserJutsus, input, "query");
  const [full, filtered, emptied, unread] = [
    keyOf({}),
    keyOf({ effect: ["heal"] }),
    keyOf({ effect: ["stun"] }),
    keyOf({ name: "late" }),
  ];
  const rows = [{ id: "gone" }, { id: "kept" }];
  client.setQueryData(full, rows);
  client.setQueryData(filtered, rows.slice(0, 1));
  client.setQueryData(emptied, []);
  const view = renderHook(() => useJutsuCacheUpdate(), { wrapper });
  const snapshot = view.result.current.prepareJutsuUpdate();
  // Read after the change was sent, so it may or may not hold it.
  client.setQueryData(unread, rows);
  await act(async () => {
    await view.result.current.updateJutsuRows(
      (list, input) => getForgottenJutsus(list, "gone", input),
      snapshot,
    );
  });
  expect(client.getQueryData(full)).toEqual([{ id: "kept" }]);
  expect(client.getQueryData(filtered)).toEqual([]);
  expect(client.getQueryData(emptied)).toEqual([]);
  expect(client.getQueryData(unread)).toBe(rows);
  expect(
    [full, filtered, emptied, unread].map(
      (key) => client.getQueryState(key)?.isInvalidated,
    ),
  ).toEqual([false, false, false, true]);
  expect(requests).toEqual([]);
});
