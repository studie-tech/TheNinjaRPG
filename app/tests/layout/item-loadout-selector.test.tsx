import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import * as client from "@/app/_trpc/client";
import * as inventoryCacheUpdate from "@/hooks/useInventoryCacheUpdate";
import * as loadoutCacheUpdate from "@/hooks/useItemLoadoutCacheUpdate";
import ItemLoadoutSelector from "@/layout/ItemLoadoutSelector";
import * as LoadoutSelector from "@/layout/LoadoutSelector";
import { PouchChangedModal } from "@/layout/PouchChangedModal";
import * as toast from "@/libs/toast";
import * as userContext from "@/utils/UserContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

/** The options the selector gives its select mutation. */
let select: {
  onSuccess: (data: unknown, input: unknown, context: unknown) => Promise<unknown>;
};
const answer = (data: object) =>
  act(async () => {
    await select.onSuccess(data, { id: "two" }, { revision: 1, inventory: undefined });
  });

let store: ReturnType<typeof createStore>;
/** Two selectors, as on the Items page, beside the one window. */
const Game = ({ hasSelectors = true }) => (
  <Provider store={store}>
    {hasSelectors && (
      <>
        <ItemLoadoutSelector />
        <ItemLoadoutSelector />
      </>
    )}
    <PouchChangedModal />
  </Provider>
);

beforeEach(() => {
  store = createStore();
  installBrowserGlobals({ animationFrame: true });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ item: { getItemLoadouts: { invalidate: vi.fn() } } }),
    item: {
      getItemLoadouts: { useQuery: () => ({ data: [] }) },
      selectItemLoadout: {
        useMutation: (options: typeof select) => {
          select = options;
          return {};
        },
      },
      renameLoadout: { useMutation: () => ({}) },
    },
  });
  vi.spyOn(userContext, "useUserDataSelector").mockReturnValue({
    data: 3,
    prepareUserUpdate: () => 1,
    updateUser: async () => false,
  } as never);
  vi.spyOn(inventoryCacheUpdate, "useInventoryCacheUpdate").mockReturnValue({
    prepareInventoryUpdate: vi.fn(),
    updateInventory: vi.fn(async () => undefined),
  } as never);
  vi.spyOn(loadoutCacheUpdate, "useItemLoadoutCacheUpdate").mockReturnValue({
    prepareLoadoutUpdate: vi.fn(),
    updateRenamedLoadout: vi.fn(),
  } as never);
  vi.spyOn(LoadoutSelector, "default").mockImplementation((() => null) as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("says what an older loadout lost in a window that stays until it is closed", async () => {
  render(<Game />);
  await answer({
    success: true,
    message: "Loadout selected. Removed from this loadout: Smoke Bomb.",
    removedFromPouch: ["Smoke Bomb"],
  });
  const notice = screen.getByRole("dialog", { name: "Your battle pouch has changed" });
  expect(notice.textContent).toContain("5 items besides an accessory");
  expect(notice.textContent).toContain("Smoke Bomb");
  // The window replaces the toast.
  expect(toast.showMutationToast).toHaveBeenCalledWith(expect.anything(), {
    hideSuccess: true,
  });
  act(() => void fireEvent.click(screen.getByRole("button", { name: "Got it" })));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("opens no window for a loadout that fits and still toasts warnings", async () => {
  render(<Game />);
  await answer({ success: true, message: "Loadout selected", removedFromPouch: [] });
  expect(screen.queryByRole("dialog")).toBeNull();
  await answer({
    success: true,
    message: "Loadout selected. Warnings: Katana is hidden",
    removedFromPouch: [],
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(toast.showMutationToast).toHaveBeenLastCalledWith(expect.anything(), {
    hideSuccess: false,
  });
});

it("names both items when two answers come before the window is closed", async () => {
  render(<Game />);
  for (const name of ["Smoke Bomb", "Chakra Pill"])
    await answer({
      success: true,
      message: `Loadout selected. Removed from this loadout: ${name}.`,
      removedFromPouch: [name],
    });
  expect(screen.getByRole("dialog").textContent).toContain("Smoke Bomb, Chakra Pill");
});

it("still opens the window when the selector closed before the answer", async () => {
  const { rerender } = render(<Game />);
  rerender(<Game hasSelectors={false} />);
  await answer({
    success: true,
    message: "Loadout selected. Removed from this loadout: Smoke Bomb.",
    removedFromPouch: ["Smoke Bomb"],
  });
  expect(screen.getByRole("dialog").textContent).toContain("Smoke Bomb");
});
