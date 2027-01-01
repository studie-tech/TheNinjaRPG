import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as contentImage from "@/layout/ContentImage";
import { ItemRow } from "@/layout/items/ItemRow";
import { ItemTile } from "@/layout/items/ItemTile";

const dagger = {
  id: "dagger",
  name: "Moon Dagger",
  image: "https://example.com/dagger.webp",
  rarity: "EPIC" as const,
};

beforeEach(() => {
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => <span>{alt}</span>);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("names the item, its rarity and what stands on its art", () => {
  render(
    <ItemTile
      item={dagger}
      note="500 ryo"
      tag="Bonus"
      level={8}
      quantity={1200}
      wear={{ current: 20, max: 80 }}
      onClick={() => {}}
    />,
  );
  const tile = screen.getByRole("button");
  for (const text of [
    "Moon Dagger",
    "Epic, 500 ryo",
    "Bonus",
    "Lv 8",
    "×1,200",
    "25% durability",
  ])
    expect(tile.textContent).toContain(text);
});

it("reads a worn tile's wear as part of a list, before the name", () => {
  render(<ItemTile item={dagger} wear={{ current: 20, max: 80 }} onClick={() => {}} />);
  expect(screen.getByRole("button").textContent).toBe(
    "25% durability, Moon DaggerEpic",
  );
});

it("leaves out a stack of one, unworn gear and an unknown rarity", () => {
  render(
    <ItemTile
      item={{ ...dagger, rarity: undefined }}
      quantity={1}
      wear={{ current: 80, max: 80 }}
      onClick={() => {}}
    />,
  );
  expect(screen.getByRole("button").textContent).toBe("Moon Dagger");
});

it("shades the foot of its art unless told not to", () => {
  const { container, rerender } = render(<ItemTile item={dagger} />);
  const shade = () => container.querySelector(".bg-linear-to-b");
  expect(shade()).toBeTruthy();
  rerender(<ItemTile item={dagger} isArtShaded={false} />);
  expect(shade()).toBeNull();
});

it("is pressed only where tiles can be picked", () => {
  const onClick = vi.fn();
  const { rerender } = render(<ItemTile item={dagger} isChosen onClick={onClick} />);
  const tile = screen.getByRole("button", { pressed: true });
  fireEvent.click(tile);
  expect(onClick).toHaveBeenCalledTimes(1);
  rerender(<ItemTile item={dagger} onClick={onClick} />);
  expect(tile.hasAttribute("aria-pressed")).toBe(false);
});

it("can be a link, or only a picture", () => {
  const { rerender } = render(<ItemTile item={dagger} href="/manual/item/dagger" />);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/manual/item/dagger");
  rerender(<ItemTile item={dagger} />);
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Moon Dagger")).toBeTruthy();
});

it("keeps a row's button apart from opening the item", () => {
  const onOpen = vi.fn();
  const onPick = vi.fn();
  render(
    <ItemRow
      item={dagger}
      kind="Dagger"
      reason="Listed at auction"
      onOpen={onOpen}
      action={
        <button type="button" onClick={onPick}>
          Pick
        </button>
      }
    >
      <span>3 in your backpack</span>
    </ItemRow>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Pick" }));
  expect(onOpen).not.toHaveBeenCalled();
  const details = screen.getByRole("button", { name: /Moon Dagger/ });
  expect(details.textContent).toContain("Epic Dagger");
  expect(details.textContent).toContain("Listed at auction");
  expect(details.textContent).toContain("3 in your backpack");
  fireEvent.click(details);
  expect(onOpen).toHaveBeenCalledTimes(1);
});

it("shows a row's art larger where asked, from tablets up", () => {
  const { container, rerender } = render(<ItemRow item={dagger} />);
  const isLarge = () => !!container.querySelector(".sm\\:h-\\[80px\\]");
  expect(isLarge()).toBe(false);
  rerender(<ItemRow item={dagger} artClassName="sm:h-[80px] sm:w-[80px]" />);
  expect(isLarge()).toBe(true);
});

it("loads the file size a tile asks for", () => {
  let width: number | undefined;
  vi.spyOn(contentImage, "default").mockImplementation(({ renditionWidth }) => {
    width = renditionWidth;
    return null;
  });
  render(<ItemTile item={dagger} artRenditionWidth={400} />);
  expect(width).toBe(400);
});
