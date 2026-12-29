import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Package, Sword } from "lucide-react";
import { FilterChips } from "@/layout/items/BagHeader";
import { FilterWindow } from "@/layout/items/FilterWindow";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => installBrowserGlobals());

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  restoreBrowserGlobals();
});

const kinds = [
  { value: "ALL", label: "Everything", icon: Package },
  { value: "WEAPON", label: "Weapons", icon: Sword },
];

const open = (
  props: Partial<Parameters<typeof FilterWindow<string, string>>[0]> = {},
) => {
  const handlers = { onSort: vi.fn(), onKind: vi.fn(), onRarity: vi.fn() };
  render(
    <FilterWindow
      sorts={[
        { value: "rarity", label: "Rarity" },
        { value: "name", label: "Name" },
      ]}
      sort="name"
      kinds={kinds}
      kind="ALL"
      rarities={[{ rarity: "EPIC" }, { rarity: "RARE" }]}
      pickedRarities={[]}
      onClear={vi.fn()}
      onClose={vi.fn()}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
};

it("works for lists that know no counts", () => {
  const { onRarity } = open();
  fireEvent.click(screen.getByRole("button", { name: "Epic" }));
  expect(onRarity).toHaveBeenCalledWith("EPIC");
  expect(screen.getByRole("button", { name: "Weapons" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Show items" })).toBeTruthy();
});

it("has no order to choose where the list has only one", () => {
  open({ sorts: [{ value: "name", label: "Name" }] });
  expect(screen.queryByText("Sort by")).toBeNull();
});

it("takes filters off by their chips and says when the focus has to move on", () => {
  const [onRemove, onClear, onTaken] = [vi.fn(), vi.fn(), vi.fn()];
  render(
    <FilterChips
      chips={[
        { key: "epic", label: "Epic", onRemove },
        { key: "weapon", label: "Weapons", count: 4, onRemove: vi.fn() },
      ]}
      onClear={onClear}
      onTaken={onTaken}
    />,
  );
  const chip = screen.getByRole("button", { name: "Remove filter Epic" });
  expect(chip.textContent).toBe("Epic");
  expect(
    screen.getByRole("button", { name: "Remove filter Weapons" }).textContent,
  ).toBe("Weapons4");
  fireEvent.click(chip);
  expect(onRemove).toHaveBeenCalledTimes(1);
  expect(onTaken).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(onClear).toHaveBeenCalledTimes(1);
  expect(onTaken).toHaveBeenCalledTimes(2);
});
