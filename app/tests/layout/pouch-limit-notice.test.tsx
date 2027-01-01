import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import * as client from "@/app/_trpc/client";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as loadoutCacheUpdate from "@/hooks/useItemLoadoutCacheUpdate";
import { usePouchLimitNotice } from "@/hooks/usePouchLimitNotice";
import { PouchChangedModal } from "@/layout/PouchChangedModal";
import * as userContext from "@/utils/UserContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

/** The options the notice gives its mutation. */
let trim: { onSuccess: (data: unknown) => Promise<unknown> };
const ask = vi.fn();
let itemData: { itemId: string; slot: string }[];

const places = [1, 2, 3, 4, 5, 6];
/** Six potions, of which the first `worn` are equipped. */
const potions = (worn: number) =>
  places.map((place) => ({
    id: `potion-${place}`,
    itemId: `potion-${place}`,
    equipped: place <= worn ? `ITEM_${place}` : "NONE",
    item: { itemType: "CONSUMABLE", slot: "ITEM" },
  })) as unknown as UserItemWithRelations[];

/** What the page keeps between visits, new for every test. */
let store: ReturnType<typeof createStore>;
/** The Items page asks; the window hangs beside every page. */
const ItemsPage = ({ userItems }: { userItems: UserItemWithRelations[] }) => {
  usePouchLimitNotice(userItems);
  return null;
};
const Game = ({ userItems }: { userItems?: UserItemWithRelations[] }) => (
  <Provider store={store}>
    {userItems && <ItemsPage userItems={userItems} />}
    <PouchChangedModal />
  </Provider>
);

beforeEach(() => {
  store = createStore();
  installBrowserGlobals({ animationFrame: true });
  ask.mockClear();
  itemData = places.map((place) => ({
    itemId: `potion-${place}`,
    slot: `ITEM_${place}`,
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    item: {
      getItemLoadouts: { useQuery: () => ({ data: [{ id: "one", itemData }] }) },
      trimItemLoadout: {
        useMutation: (options: typeof trim) => {
          trim = options;
          return { mutate: ask };
        },
      },
    },
  });
  vi.spyOn(loadoutCacheUpdate, "useItemLoadoutCacheUpdate").mockReturnValue({
    refetchLoadouts: vi.fn(),
  } as never);
  vi.spyOn(userContext, "useUserDataSelector").mockReturnValue({
    data: { maxLoadouts: 2, selectedId: "one" },
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("names the item taken off while the player was away, asking the server once", async () => {
  const { rerender } = render(<Game userItems={potions(5)} />);
  rerender(<Game userItems={potions(5)} />);
  expect(ask).toHaveBeenCalledTimes(1);
  await act(async () => {
    await trim.onSuccess({ success: true, removedFromPouch: ["Smoke Bomb"] });
  });
  expect(
    screen.getByRole("dialog", { name: "Your battle pouch has changed" }).textContent,
  ).toContain("Smoke Bomb");
});

it("still names the item when the answer comes after the player left the page", async () => {
  const { rerender } = render(<Game userItems={potions(5)} />);
  rerender(<Game />);
  await act(async () => {
    await trim.onSuccess({ success: true, removedFromPouch: ["Smoke Bomb"] });
  });
  expect(screen.getByRole("dialog").textContent).toContain("Smoke Bomb");
  act(() => void fireEvent.click(screen.getByRole("button", { name: "Got it" })));
  rerender(<Game userItems={potions(5)} />);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("stays closed when the server finds nothing to take out", async () => {
  render(<Game userItems={potions(5)} />);
  await act(async () => {
    await trim.onSuccess({ success: true });
  });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("asks nothing while six are still worn or the loadout fits", () => {
  render(<Game userItems={potions(6)} />);
  itemData = itemData.slice(0, 5);
  render(<Game userItems={potions(5)} />);
  expect(ask).not.toHaveBeenCalled();
});
