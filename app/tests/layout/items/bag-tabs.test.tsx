import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BagTabs } from "@/layout/items/BagTabs";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.localStorage.clear();
});

const bags = [
  { value: "all", count: 58 },
  { value: "normal", count: 16 },
  { value: "event", count: 2 },
  { value: "materials", count: 31 },
  { value: "cooking", count: 9 },
];

it("names each bag with its item count and marks the open one", () => {
  render(<BagTabs bags={bags} active="normal" onChange={vi.fn()} />);
  expect(screen.getByRole("group", { name: "Bags" })).toBeDefined();
  expect(screen.queryByRole("tablist")).toBeNull();
  const buttons = screen.getAllByRole("button");
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "All bags, 58",
    "Gear bag, 16",
    "Event bag, 2",
    "Materials bag, 31",
    "Cooking bag, 9",
  ]);
  // Words over their fill, so no icon has to be learned.
  expect(buttons.map((button) => button.textContent)).toEqual([
    "All bags58 items",
    "Gear16 items",
    "Event2 items",
    "Materials31 items",
    "Cooking9 items",
  ]);
  expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");
  expect(buttons[0]?.getAttribute("aria-pressed")).toBe("false");
});

it("switches bags and remembers the choice", () => {
  const onChange = vi.fn();
  render(<BagTabs bags={bags} active="normal" onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Materials bag, 31" }));
  expect(onChange).toHaveBeenCalledWith("materials");
  expect(window.localStorage.getItem("backpackSelection")).toBe("materials");
});

it("reopens the remembered bag after mount", () => {
  window.localStorage.setItem("backpackSelection", "cooking");
  const onChange = vi.fn();
  act(() => {
    render(<BagTabs bags={bags} active="normal" onChange={onChange} />);
  });
  expect(onChange).toHaveBeenCalledWith("cooking");
});

it("opens the card collection when nothing is remembered and the first bag is empty", () => {
  const onChange = vi.fn();
  act(() => {
    render(
      <BagTabs
        bags={[
          { value: "all", count: 0 },
          { value: "cards", count: 18 },
        ]}
        active="all"
        onChange={onChange}
      />,
    );
  });
  expect(onChange).toHaveBeenCalledWith("cards");
  expect(window.localStorage.getItem("backpackSelection")).toBeNull();
});

it("keeps an empty first bag open when there are no cards either", () => {
  const onChange = vi.fn();
  act(() => {
    render(
      <BagTabs
        bags={[
          { value: "all", count: 0 },
          { value: "cards", count: 0 },
        ]}
        active="all"
        onChange={onChange}
      />,
    );
  });
  expect(onChange).not.toHaveBeenCalled();
});

it("restores the home bag when the reused switcher changes inventories", () => {
  window.localStorage.setItem("homeStorageSelection", "materials");
  const onHomeChange = vi.fn();
  const { rerender } = render(
    <BagTabs bags={bags} active="normal" onChange={vi.fn()} />,
  );
  rerender(
    <BagTabs
      bags={bags}
      active="all"
      onChange={onHomeChange}
      storageKey="homeStorageSelection"
    />,
  );
  expect(onHomeChange).toHaveBeenCalledWith("materials");
});

it("marks a bag over its limit in its button", () => {
  render(
    <BagTabs
      bags={[
        { value: "all", count: 40 },
        { value: "normal", count: 37, over: true },
      ]}
      active="all"
      onChange={vi.fn()}
    />,
  );
  const gear = screen.getByRole("button", { name: "Gear bag, 37, over the limit" });
  expect(gear.getAttribute("data-over")).toBe("true");
  expect(
    screen.getByRole("button", { name: "All bags, 40" }).getAttribute("data-over"),
  ).toBeNull();
});

it("names home storage buckets apart from carried bags", () => {
  render(
    <BagTabs
      bags={bags}
      active="all"
      onChange={vi.fn()}
      storageKey="homeStorageSelection"
      noun="storage"
    />,
  );
  expect(screen.getByRole("group", { name: "Storage" })).toBeDefined();
  expect(screen.getByRole("button", { name: "All storage, 58" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Main storage, 16" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Materials storage, 31" })).toBeDefined();
});

it("shows a bag's used and total slots under its name", () => {
  render(
    <BagTabs
      bags={[
        { value: "all", count: 40 },
        { value: "normal", count: 13, max: 20 },
      ]}
      active="normal"
      onChange={vi.fn()}
    />,
  );
  const gear = screen.getByRole("button", { name: "Gear bag, 13 of 20" });
  expect(gear.textContent).toBe("Gear13/20");
});

it("shows the Gear bag's own name and limit while it is the only one holding anything", () => {
  const onChange = vi.fn();
  render(
    <BagTabs
      bags={[
        { value: "all", count: 21, max: 20, over: true, only: "normal" },
        { value: "materials", count: 0, max: 40 },
      ]}
      active="all"
      onChange={onChange}
    />,
  );
  const [gear, ...rest] = screen.getAllByRole("button");
  expect(rest).toHaveLength(0);
  expect(gear?.textContent).toBe("Gear21/20");
  expect(gear?.getAttribute("aria-label")).toBe("Gear bag, 21 of 20, over the limit");
  // It still opens everything, so items for another bag show up there as well.
  fireEvent.click(gear!);
  expect(onChange).toHaveBeenCalledWith("all");
});
