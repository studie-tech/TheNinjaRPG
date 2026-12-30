import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { type ReactNode, useState } from "react";
import { api } from "@/app/_trpc/client";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useItemActions } from "@/hooks/useItemActions";
import * as toast from "@/libs/toast";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const inventoryKeys = [
  getQueryKey(api.item.getUserItems, undefined, "query"),
  getQueryKey(api.item.getUserItemsWithVariants, undefined, "query"),
];

beforeEach(() => {
  mockUserContextValue({ data: { userId: "user-1" } });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const potion = (quantity: number) =>
  ({
    id: "potion",
    itemId: "item-potion",
    equipped: "ITEM_3",
    quantity,
    item: { itemType: "CONSUMABLE", effects: [] },
  }) as unknown as UserItemWithRelations;

/** The item actions over a real inventory cache; notes each gear and note rendered together. */
const renderActions = (
  quantity: number,
  answer: object | Promise<object>,
  noteNow = () => "noted",
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const useritem = potion(quantity);
  for (const key of inventoryKeys) queryClient.setQueryData(key, [useritem]);
  const respond = vi.fn((_path: string) => answer);
  const trpc = fakeTrpcClient(respond);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <api.Provider client={trpc} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </api.Provider>
  );
  const renders: string[] = [];
  const view = renderHook(
    () => {
      const [note, setNote] = useState("not noted");
      const { data } = api.item.getUserItemsWithVariants.useQuery(undefined, {
        enabled: false,
      });
      const isWorn = data?.some((ui) => ui.equipped === "ITEM_3" && ui.quantity > 0);
      renders.push(`${isWorn ? "worn" : "gone"}, ${note}`);
      return useItemActions({
        useritem,
        onDone: () => {},
        prepareGearChange: ({ userItemId }) => {
          const note = noteNow();
          return () => setNote(`${userItemId} ${note}`);
        },
      });
    },
    { wrapper },
  );
  return { view, renders, respond };
};
type Actions = ReturnType<typeof useItemActions>;

const unequip = (actions: Actions) =>
  actions.equip({ userItemId: "potion", slot: "ITEM_3" });
const consume = (actions: Actions, expectedQuantity = 1) =>
  actions.consume({ userItemId: "potion", expectedQuantity, requestId: "r" });
const repair = (actions: Actions) =>
  actions.repairWithKit({ repairItemId: "potion", targetItemId: "sword" });
// A stack worth nothing is dropped by the same request.
const sell = (actions: Actions) => actions.sell({ userItemId: "potion" });

const unequipped = {
  equipmentChanges: [{ id: "potion", equipped: "NONE", beforeEquipped: "ITEM_3" }],
};
const usedUp = {
  inventoryChanges: [
    { id: "potion", itemId: "item-potion", beforeQuantity: 1, quantity: 0 },
  ],
};

const gearChanges = [
  ["an unequip", unequip, unequipped],
  ["the use of the last one", consume, usedUp],
  ["a repair with the last kit", repair, { ...usedUp, durabilityChanges: [] }],
  ["a sale or drop", sell, {}],
] as const;

it.each(gearChanges)(
  "shows the gear captured at the start of %s by the first render after removal",
  async (_, start, changes) => {
    const answer = deferred<object>();
    let now = "at the start";
    const { view, renders, respond } = renderActions(1, answer.promise, () => now);
    act(() => start(view.result.current));
    await waitFor(() => expect(respond).toHaveBeenCalled());
    expect(renders.at(-1)).toBe("worn, not noted");
    now = "at the answer";
    answer.resolve({ success: true, message: "", ...changes });
    await waitFor(() => expect(renders.at(-1)).toBe("gone, potion at the start"));
    expect(renders).not.toContain("gone, not noted");
  },
);

it.each(gearChanges)("notes nothing when the server refuses %s", async (_, start) => {
  const { view, renders, respond } = renderActions(1, {
    success: false,
    message: "No",
  });
  act(() => start(view.result.current));
  await waitFor(() => expect(respond).toHaveBeenCalled());
  await waitFor(() => expect(view.result.current.isPending).toBe(false));
  expect(renders.some((render) => render.endsWith("potion noted"))).toBe(false);
});

const partial = [
  { id: "potion", itemId: "item-potion", beforeQuantity: 3, quantity: 2 },
];

it.each([
  ["a partial repair", repair, 3, partial, false],
  [
    "the last item after another tab used one",
    consume,
    2,
    usedUp.inventoryChanges,
    true,
  ],
  ["a stack that grew in another tab", consume, 1, partial, false],
  ["no debit", consume, 1, [], false],
  ["a withheld debit for the last item", consume, 1, undefined, true],
  ["a withheld debit for a larger stack", consume, 2, undefined, false],
] as const)(
  "uses the confirmed stack when available for %s",
  async (_, start, quantity, inventoryChanges, noted) => {
    const { view, renders, respond } = renderActions(quantity, {
      success: true,
      message: "",
      inventoryChanges,
    });
    act(() => start(view.result.current, quantity));
    await waitFor(() => expect(respond).toHaveBeenCalled());
    await waitFor(() => expect(view.result.current.isPending).toBe(false));
    expect(renders.some((render) => render.endsWith("potion noted"))).toBe(noted);
  },
);
