import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Button } from "@/components/ui/button";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  restoreBrowserGlobals();
});

const renderTooltip = () => {
  render(<Button hoverText="Attack range">Bracket</Button>);
  return screen.getByRole("button", { name: "Bracket" });
};

it("stays closed when the pointer only passes over the trigger", () => {
  const trigger = renderTooltip();
  fireEvent.pointerMove(trigger, { pointerType: "mouse" });
  fireEvent.pointerLeave(trigger, { pointerType: "mouse" });
  act(() => vi.advanceTimersByTime(300));
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("opens after 300 ms of hovering", () => {
  const trigger = renderTooltip();
  fireEvent.pointerMove(trigger, { pointerType: "mouse" });
  act(() => vi.advanceTimersByTime(299));
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole("tooltip").textContent).toBe("Attack range");
});

it("opens at once on keyboard focus", () => {
  const trigger = renderTooltip();
  act(() => trigger.focus());
  expect(screen.getByRole("tooltip").textContent).toBe("Attack range");
});
