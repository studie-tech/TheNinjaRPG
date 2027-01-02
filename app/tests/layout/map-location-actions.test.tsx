import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import {
  MapLocationActions,
  useMapLocationSelection,
} from "@/layout/MapLocationActions";
import type { MapLocation } from "@/validators/mapLocation";

afterEach(cleanup);
const tower: MapLocation = {
  id: "tower",
  name: "Old Watchtower",
  description: "A tower.",
  assetId: "tower-art",
  sector: 724,
  longitude: 4,
  latitude: 5,
  scale: 1,
};

it("shows visitors Inspect without offering or triggering quest actions", () => {
  const onInspect = vi.fn();
  const onQuest = vi.fn();
  const onGoTo = vi.fn();
  const view = render(
    <MapLocationActions
      arrived={[tower]}
      onInspect={onInspect}
      onQuest={onQuest}
      onGoTo={onGoTo}
    />,
  );
  const inspectButton = view.getByRole("button", { name: "Inspect" });
  fireEvent.click(inspectButton);
  expect(onInspect).toHaveBeenCalledWith(tower, inspectButton);
  expect(onQuest).not.toHaveBeenCalled();
  expect(onGoTo).not.toHaveBeenCalled();
  expect(view.queryByRole("button", { name: /^Quest$/ })).toBeNull();
});

it("shares one inspection across event tiers without hiding the active quest", () => {
  const active = { ...tower, id: "hard", active: true, questId: "hunt" };
  const onInspect = vi.fn();
  const onQuest = vi.fn();
  const view = render(
    <MapLocationActions
      arrived={[active, tower]}
      hovered={tower}
      onInspect={onInspect}
      onQuest={onQuest}
      onGoTo={vi.fn()}
    />,
  );
  const inspect = view.getByRole("button", { name: "Inspect" });
  fireEvent.click(inspect);
  expect(onInspect).toHaveBeenCalledWith(active, inspect);
  fireEvent.click(view.getByRole("button", { name: "Quest" }));
  expect(onQuest).toHaveBeenCalledWith("hunt");
  expect(view.queryByText("Go to Old Watchtower")).toBeNull();
});

it("keeps a selected destination accessible while standing at another landmark", () => {
  const hut = { ...tower, id: "hut", name: "Herbalist Hut", longitude: 9 };
  const onGoTo = vi.fn();
  const view = render(
    <MapLocationActions
      arrived={[tower]}
      hovered={hut}
      onInspect={vi.fn()}
      onQuest={vi.fn()}
      onGoTo={onGoTo}
    />,
  );
  expect(view.getByRole("button", { name: "Inspect" })).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Go to Herbalist Hut" }));
  expect(onGoTo).toHaveBeenCalledWith(hut);
});

it("keeps bound NPC progress in the NPC interaction flow", () => {
  const onQuest = vi.fn();
  const view = render(
    <MapLocationActions
      arrived={[{ ...tower, active: true, questId: "quest", npcPlacementId: "npc" }]}
      onInspect={vi.fn()}
      onQuest={onQuest}
      onGoTo={vi.fn()}
    />,
  );
  expect(view.queryByRole("button", { name: /^Quest$/ })).toBeNull();
  expect(view.getByText("Speak with the NPC here to continue.")).toBeTruthy();
  expect(onQuest).not.toHaveBeenCalled();
});

it("keeps a tapped entrance through touch release and mouse travel to the card", () => {
  const hut = { ...tower, id: "hut", longitude: 9 };
  const { result, rerender } = renderHook(
    ({ sector, arrived }: { sector: number; arrived: MapLocation[] }) =>
      useMapLocationSelection(sector, [tower, hut], arrived),
    { initialProps: { sector: tower.sector, arrived: [] as MapLocation[] } },
  );
  const { pinLocation, onHover } = result.current;
  act(() => onHover(tower.id, "touch"));
  expect(result.current.location).toBeUndefined();
  act(() => onHover(tower.id, "mouse"));
  expect(result.current.location).toBe(tower);
  act(() => onHover(null, "mouse"));
  expect(result.current.location).toBeUndefined();

  act(() => pinLocation(tower.id));
  act(() => onHover(null, null));
  act(() => onHover(null, null));
  expect(result.current.location).toBe(tower);
  act(() => onHover(hut.id, "mouse"));
  act(() => onHover(null, "mouse"));
  expect(result.current.location).toBe(tower);
  act(() => pinLocation(null));
  expect(result.current.location).toBeUndefined();

  act(() => pinLocation(tower.id));
  act(() => pinLocation(hut.id));
  expect(result.current.location).toBe(hut);
  rerender({ sector: tower.sector, arrived: [hut] });
  rerender({ sector: tower.sector, arrived: [] });
  expect(result.current.location).toBeUndefined();
  act(() => pinLocation(tower.id));
  rerender({ sector: tower.sector + 1, arrived: [] });
  rerender({ sector: tower.sector, arrived: [] });
  expect(result.current.location).toBeUndefined();
});
