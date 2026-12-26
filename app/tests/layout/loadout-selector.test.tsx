import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import LoadoutSelector from "@/layout/LoadoutSelector";
import * as userContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals();
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(((
    select: (user: { itemLoadout: string }) => unknown,
  ) => ({ data: select({ itemLoadout: "l2" }) })) as never);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const renderDropdown = (
  props: { renamable?: boolean; label?: string; size?: "large" } = {},
) => {
  const rename = vi.fn();
  render(
    <LoadoutSelector
      variant="dropdown"
      {...props}
      config={{
        query: {
          data: [{ id: "l1", name: "PvE" }, { id: "l2" }],
          isFetching: false,
        },
        selectMutation: { mutate: vi.fn(), isPending: false },
        renameMutation: { mutate: rename, isPending: false },
        maxLoadoutsFn: () => 2,
        getSelectedId: (user) => user.itemLoadout,
      }}
    />,
  );
  return { rename };
};

it("renames the selected loadout from the pencil beside the dropdown", () => {
  const { rename } = renderDropdown({ renamable: true });
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Rename Loadout 2" }));
  });
  const input = screen.getByRole("textbox", {
    name: "Rename Loadout 2",
  }) as HTMLInputElement;
  // An unnamed loadout shows the name it goes by.
  expect(input.placeholder).toBe("Loadout 2");
  act(() => {
    fireEvent.change(input, { target: { value: "  Arena  " } });
    fireEvent.keyDown(input, { key: "Enter" });
  });
  expect(rename).toHaveBeenCalledWith({ id: "l2", name: "Arena" });
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("keeps the name when the rename is cancelled with Escape", () => {
  const { rename } = renderDropdown({ renamable: true });
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Rename Loadout 2" }));
  });
  const input = screen.getByRole("textbox", { name: "Rename Loadout 2" });
  act(() => {
    fireEvent.change(input, { target: { value: "Arena" } });
    fireEvent.keyDown(input, { key: "Escape" });
  });
  expect(rename).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("offers no rename on dropdowns that do not ask for it", () => {
  renderDropdown();
  expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull();
});

it("gives the large dropdown a 44px trigger and keeps the compact one", () => {
  renderDropdown({ label: "Jutsu loadout", size: "large" });
  const large = screen.getByRole("combobox", { name: "Jutsu loadout" });
  expect(large.className).toContain("min-h-[44px]");
  cleanup();
  renderDropdown({ label: "Jutsu loadout" });
  const compact = screen.getByRole("combobox", { name: "Jutsu loadout" });
  expect(compact.className).toContain("h-8");
  expect(compact.className).not.toContain("min-h-[44px]");
});

it("names the dropdown by its label", () => {
  renderDropdown({ label: "Jutsu loadout" });
  expect(screen.getByRole("combobox", { name: "Jutsu loadout" })).toBeTruthy();
});

it("selects and renames loadouts through the menu presentation", async () => {
  const select = vi.fn();
  const rename = vi.fn();
  render(
    <LoadoutSelector
      variant="menu"
      label="Jutsu"
      config={{
        query: { data: [{ id: "l1", name: "PvE" }, { id: "l2" }], isFetching: false },
        selectMutation: { mutate: select, isPending: false },
        renameMutation: { mutate: rename, isPending: false },
        maxLoadoutsFn: () => 2,
        getSelectedId: () => "l2",
      }}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Change loadout (Jutsu 2)" });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Rename PvE" }));
  const input = screen.getByRole("textbox", { name: "Rename PvE" });
  fireEvent.change(input, { target: { value: "Arena" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(rename).toHaveBeenCalledWith({ id: "l1", name: "Arena" });
  fireEvent.click(screen.getByRole("button", { name: "PvE" }));
  expect(select).toHaveBeenCalledWith({ id: "l1" });
  await act(async () => flushRadixFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
});
