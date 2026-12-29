import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../../setup/browserGlobals";

let restores: (() => void)[] = [];

beforeEach(() => {
  installBrowserGlobals();
  // A row of 500px seen through 200px.
  restores = [
    swapProperty(HTMLElement.prototype, "scrollWidth", 500),
    swapProperty(HTMLElement.prototype, "clientWidth", 200),
  ];
});

afterEach(() => {
  cleanup();
  for (const restore of restores) restore();
  restoreBrowserGlobals();
});

it("points an arrow only to the sides where something is hidden", () => {
  render(
    <ScrollStrip active="a" noun="bags">
      <button type="button">Gear</button>
    </ScrollStrip>,
  );
  const row = screen.getByRole("button", { name: "Gear" }).parentElement!;
  const scrollBy = vi.fn();
  const restore = swapProperty(row, "scrollBy", scrollBy);
  const arrows = () =>
    screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"))
      .filter((name) => name);
  const scrollRow = (left: number) =>
    act(() => {
      row.scrollLeft = left;
      fireEvent.scroll(row);
    });
  expect(arrows()).toEqual(["More bags to the right"]);
  scrollRow(120);
  expect(arrows()).toEqual(["More bags to the left", "More bags to the right"]);
  fireEvent.click(screen.getByRole("button", { name: "More bags to the left" }));
  fireEvent.click(screen.getByRole("button", { name: "More bags to the right" }));
  expect(scrollBy.mock.calls.map(([to]) => to.left)).toEqual([-140, 140]);
  scrollRow(300);
  expect(arrows()).toEqual(["More bags to the left"]);
  restore();
});

it("points an arrow to buttons that join a row already on the page", async () => {
  const width = swapProperty(HTMLElement.prototype, "scrollWidth", 200);
  const row = (bags: string[]) => (
    <ScrollStrip active="Gear" noun="bags">
      {bags.map((bag) => (
        <button key={bag} type="button">
          {bag}
        </button>
      ))}
    </ScrollStrip>
  );
  const arrow = () => screen.queryByRole("button", { name: /^More bags/ });
  const view = render(row(["Gear"]));
  expect(arrow()).toBeNull();
  width();
  view.rerender(row(["Gear", "Event", "Materials"]));
  await waitFor(() =>
    expect(arrow()?.getAttribute("aria-label")).toBe("More bags to the right"),
  );
});

it.each([
  [false, "smooth"],
  [true, "auto"],
])("scrolls by an arrow, with reduced motion %p, as %s", (isReduced, behavior) => {
  restores.push(
    swapProperty(window, "matchMedia", (query: string) => ({
      matches: isReduced && query === "(prefers-reduced-motion: reduce)",
    })),
  );
  render(
    <ScrollStrip active="a" noun="bags">
      <button type="button">Gear</button>
    </ScrollStrip>,
  );
  const scrollBy = vi.fn();
  const row = screen.getByRole("button", { name: "Gear" }).parentElement!;
  restores.push(swapProperty(row, "scrollBy", scrollBy));
  fireEvent.click(screen.getByRole("button", { name: "More bags to the right" }));
  expect(scrollBy).toHaveBeenCalledWith({ left: 140, behavior });
});

it("brings a selected tab into view, as it does a pressed button", () => {
  restores.push(
    swapProperty(
      HTMLElement.prototype,
      "getBoundingClientRect",
      function (this: HTMLElement) {
        const left = this.getAttribute("role") === "tab" ? 500 : 0;
        return { left, right: left + 100, top: 0, bottom: 40, height: 40 };
      },
    ),
  );
  render(
    <ScrollStrip active="a" noun="bags">
      <button type="button" role="tab" aria-selected="true">
        Gear
      </button>
    </ScrollStrip>,
  );
  expect(screen.getByRole("tab").parentElement?.scrollLeft).toBeGreaterThan(0);
});
