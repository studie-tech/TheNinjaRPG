import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ItemHoverSummary } from "@/layout/items/ItemCard";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => installBrowserGlobals());

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  document.body.innerHTML = "";
  restoreBrowserGlobals();
});

const renderSummary = () => {
  const onOpenChange = vi.fn();
  const summary = vi.fn(() => <p>Blade summary</p>);
  render(
    <TooltipProvider delayDuration={0}>
      <ItemHoverSummary summary={summary} onOpenChange={onOpenChange}>
        <button type="button">Blade</button>
      </ItemHoverSummary>
    </TooltipProvider>,
  );
  return { onOpenChange, summary };
};

const shift = (type: "keyDown" | "keyUp") =>
  act(() => {
    fireEvent[type](window, { key: "Shift" });
  });

it("shows the summary only while Shift is held over the item", () => {
  const { onOpenChange, summary } = renderSummary();
  act(() => {
    fireEvent.focus(screen.getByRole("button", { name: "Blade" }));
  });
  // Resting on the item reports it, for the fitting slots, without a summary.
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
  expect(summary).not.toHaveBeenCalled();
  expect(screen.queryAllByText("Blade summary")).toHaveLength(0);
  shift("keyDown");
  expect(summary).toHaveBeenCalledTimes(1);
  expect(screen.queryAllByText("Blade summary").length).toBeGreaterThan(0);
  shift("keyUp");
  expect(screen.queryAllByText("Blade summary")).toHaveLength(0);
});

it("lets go of Shift when the window loses focus", () => {
  renderSummary();
  act(() => {
    fireEvent.focus(screen.getByRole("button", { name: "Blade" }));
  });
  shift("keyDown");
  act(() => {
    fireEvent.blur(window);
  });
  expect(screen.queryAllByText("Blade summary")).toHaveLength(0);
});

it("keeps only the summary of the item last reached open", () => {
  const potion = vi.fn(() => <p>Potion summary</p>);
  render(
    <TooltipProvider delayDuration={0}>
      <ItemHoverSummary summary={() => <p>Blade summary</p>}>
        <button type="button">Blade</button>
      </ItemHoverSummary>
      <ItemHoverSummary summary={potion}>
        <button type="button">Potion</button>
      </ItemHoverSummary>
    </TooltipProvider>,
  );
  shift("keyDown");
  act(() => {
    fireEvent.focus(screen.getByRole("button", { name: "Blade" }));
  });
  expect(screen.queryAllByText("Blade summary").length).toBeGreaterThan(0);
  expect(potion).not.toHaveBeenCalled();
  act(() => {
    fireEvent.focus(screen.getByRole("button", { name: "Potion" }));
  });
  expect(screen.queryAllByText("Blade summary")).toHaveLength(0);
  expect(screen.queryAllByText("Potion summary").length).toBeGreaterThan(0);
  shift("keyUp");
});
