import { afterEach, beforeEach, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  TOOLTIP_DELAY_MS,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => installBrowserGlobals());
afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
});

const renderTooltip = () => {
  render(
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger>Bracket</TooltipTrigger>
        <TooltipContent>Attack range</TooltipContent>
      </Tooltip>
    </TooltipProvider>,
  );
  return screen.getByRole("button", { name: "Bracket" });
};

const wait = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

it("stays closed when the pointer only passes over the trigger", async () => {
  const trigger = renderTooltip();
  fireEvent.pointerMove(trigger, { pointerType: "mouse" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.pointerLeave(trigger, { pointerType: "mouse" });
  await wait(TOOLTIP_DELAY_MS + 50);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("opens once the pointer has rested on the trigger for the shared delay", async () => {
  const trigger = renderTooltip();
  const start = performance.now();
  fireEvent.pointerMove(trigger, { pointerType: "mouse" });
  const label = await screen.findByRole("tooltip", {}, { timeout: 5000 });
  // Timers may fire a fraction of a millisecond early.
  expect(performance.now() - start).toBeGreaterThanOrEqual(TOOLTIP_DELAY_MS - 5);
  expect(label.textContent).toBe("Attack range");
});

it("opens at once on keyboard focus", () => {
  const trigger = renderTooltip();
  act(() => trigger.focus());
  expect(screen.getByRole("tooltip").textContent).toBe("Attack range");
});
