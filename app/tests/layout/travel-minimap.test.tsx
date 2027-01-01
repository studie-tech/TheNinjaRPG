import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { TravelMinimap } from "@/layout/map/TravelMinimap";
import type { MinimapView } from "@/libs/rendering/world3d/minimap";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

beforeEach(() => installBrowserGlobals({ resizeObserver: true }));
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  localStorage.removeItem("travelMinimapCollapsed");
  localStorage.removeItem("travelMinimapNorthUp");
  localStorage.removeItem("travelMinimapObjective:viewer");
  localStorage.removeItem("travelMinimapLayers:viewer");
  localStorage.removeItem("travelCompass:viewer");
  restoreBrowserGlobals();
});

const nearby = {
  id: "local",
  sector: 301,
  quest: "Delivery",
  goal: "Travel",
  details: "Meet the cook",
  tile: { col: 5, row: 6 },
};
const distant = {
  id: "far",
  sector: 203,
  quest: "Lost cart",
  goal: "Travel",
  details: "Find the cart",
};
const setup = (guide?: string) => {
  const attach = vi.fn((_view: MinimapView | null) => {});
  const onOpenWorldMap = vi.fn();
  const props = {
    userId: "viewer",
    sector: 301,
    goals: [nearby, distant],
    attach,
    onOpenWorldMap,
    guide,
  };
  const view = render(<TravelMinimap {...props} />);
  const click = (name: RegExp) => fireEvent.click(view.getByRole("button", { name }));
  const current = () => attach.mock.calls.at(-1)?.[0];
  return { view, props, current, click };
};

it("filters to the chosen objective, opens its sector and drops completed goals", () => {
  const { view, props, current, click } = setup();
  expect(current()?.goals).toEqual(props.goals);
  click(/Quest objectives/);
  click(/Lost cart/);
  expect(current()?.goals).toEqual([distant]);
  expect(view.queryByRole("dialog")).toBeNull();
  click(/Show sector 203/);
  expect(props.onOpenWorldMap).toHaveBeenCalledWith(203);
  view.unmount();
  const resumed = render(<TravelMinimap {...props} />);
  expect(current()?.goals).toEqual([distant]);
  resumed.rerender(<TravelMinimap {...props} goals={[nearby]} />);
  expect(current()?.goals).toEqual([nearby]);
});

it("keeps the clock available independently of quests and the collapsed dial", () => {
  const { view, props, click } = setup();
  const preview = vi.fn();
  const clock = (
    <button type="button" onClick={preview}>
      World time
    </button>
  );
  view.rerender(<TravelMinimap {...props} clock={clock} />);
  click(/World time/);
  expect(view.queryByRole("dialog")).toBeNull();
  click(/Quest objectives/);
  expect(view.getByRole("dialog")).toBeTruthy();
  click(/Close quest objectives/);
  click(/Hide map/);
  click(/World time/);
  expect(preview).toHaveBeenCalledTimes(2);
  expect(props.onOpenWorldMap).not.toHaveBeenCalled();
});

it("prioritizes the lesson target and detaches the dial while hidden", () => {
  const { current, click } = setup("Walk to Lemu");
  expect(current()).toMatchObject({ goals: [], guiding: true, northUp: false });
  click(/North up/);
  expect(current()?.northUp).toBe(true);
  click(/Hide map/);
  expect(current()).toBeNull();
  click(/Show minimap/);
  expect(current()?.northUp).toBe(true);
});

it("opens the world map directly and keeps empty objective controls off the dial", () => {
  const { view, props, click } = setup();
  view.rerender(<TravelMinimap {...props} goals={[]} />);
  expect(view.queryByRole("button", { name: /Quest objectives/ })).toBeNull();
  click(/Open world map/);
  expect(props.onOpenWorldMap).toHaveBeenCalledWith(undefined);
  expect(view.queryByRole("dialog")).toBeNull();
});

it("remembers marker filters without losing a tracked quest or hiding a lesson", () => {
  const { view, props, current, click } = setup();
  click(/Quest objectives/);
  click(/Lost cart/);
  click(/Minimap markers/);
  fireEvent.click(view.getByRole("switch", { name: "Quest objectives" }));
  expect(current()?.goals).toEqual([]);
  click(/Close markers/);
  click(/Open world map/);
  expect(props.onOpenWorldMap).toHaveBeenCalledWith(undefined);
  view.unmount();
  const resumed = render(<TravelMinimap {...props} />);
  expect(current()?.goals).toEqual([]);
  resumed.rerender(<TravelMinimap {...props} guide="Meet the guide" tutorial />);
  expect(current()).toMatchObject({ guiding: true, goals: [], markers: [] });
  resumed.rerender(<TravelMinimap {...props} />);
  fireEvent.click(resumed.getByRole("button", { name: "Minimap markers" }));
  fireEvent.click(resumed.getByRole("switch", { name: "Quest objectives" }));
  expect(current()?.goals).toEqual([distant]);
});

it("follows the compass selection and lets the village layer hide its bearing", () => {
  localStorage.setItem(
    "travelCompass:viewer",
    JSON.stringify({ type: "village", villageId: "harbor" }),
  );
  const { view, props, current, click } = setup();
  view.rerender(
    <TravelMinimap
      {...props}
      villages={[{ id: "harbor", name: "Harbor", sector: 0 }]}
    />,
  );
  expect(current()?.markers).toEqual([
    { kind: "village", sector: 0, showBearing: true },
  ]);
  click(/Minimap markers/);
  fireEvent.click(view.getByRole("switch", { name: "Village & compass" }));
  expect(current()?.markers).toEqual([]);
  expect(current()?.goals).toEqual(props.goals);
});
