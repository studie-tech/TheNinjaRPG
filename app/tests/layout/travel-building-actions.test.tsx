import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { VillageStructure } from "@/drizzle/schema";
import { TravelStick } from "@/layout/map/TravelControls";
import {
  createBuildingSelection,
  TravelBuildingActions,
  TravelBuildingControl,
} from "@/layout/TravelBuildingActions";
import { createMapAnchors } from "@/libs/mapAnchors";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

beforeEach(() => installBrowserGlobals({ resizeObserver: true }));
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
});
const shop = {
  id: "shop",
  name: "Item shop",
  route: "/itemshop",
} as VillageStructure;

const building = () => {
  const anchors = createMapAnchors();
  const project = (x: number, top: number, tile: number) => {
    for (const [id, { anchor }] of anchors.wanted()) {
      if (anchor.kind !== "structure" || anchor.id !== shop.id || anchor.sector !== 296)
        continue;
      anchors.report(id, {
        x,
        top,
        foot: top,
        tile,
        width: 600,
        height: 400,
      });
    }
  };
  anchors.onWanted(() => project(150, 100, 100));
  return { anchors, project };
};

it("offers walking for locations without pages and entry for colocated services", () => {
  const onGoTo = vi.fn();
  const props = {
    structure: shop,
    sector: 296,
    anchors: building().anchors,
    boundary: document.body,
    onGoTo,
    onEnter: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(<TravelBuildingActions {...props} services={[]} />);
  const goHere = view.getByRole("button", { name: "Go to Item shop" });
  expect(goHere.textContent).toBe("");
  fireEvent.click(goHere);
  expect(onGoTo).toHaveBeenCalledTimes(1);
  view.rerender(
    <TravelBuildingActions
      {...props}
      services={[shop, { ...shop, id: "bank", name: "Bank", route: "/bank" }]}
    />,
  );
  expect(view.queryByRole("button", { name: /Go to/ })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Choose a service at Item shop" }));
  fireEvent.click(view.getByRole("button", { name: "Enter Item shop" }));
  expect(props.onEnter).toHaveBeenLastCalledWith(shop);
  fireEvent.click(view.getByRole("button", { name: "Choose a service at Item shop" }));
  fireEvent.click(view.getByRole("button", { name: "Enter Bank" }));
  expect(props.onEnter.mock.lastCall?.[0].route).toBe("/bank");
});

it("offers Enter immediately, names the destination once and blocks duplicate entry while opening", () => {
  const view = render(
    <TravelBuildingActions
      structure={shop}
      services={[shop]}
      anchors={building().anchors}
      sector={296}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(view.getByRole("group", { name: "Item shop actions" })).toBeTruthy();
  expect(view.queryByRole("heading")).toBeNull();
  expect(view.getByRole("button", { name: "Enter Item shop" }).textContent).toBe("");
  const onEnter = vi.fn();
  view.rerender(
    <TravelBuildingActions
      structure={shop}
      services={[shop]}
      openingServiceId={shop.id}
      anchors={building().anchors}
      sector={296}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={onEnter}
      onClose={vi.fn()}
    />,
  );
  const enter = view.getByRole("button", { name: "Enter Item shop" });
  expect(enter.hasAttribute("disabled")).toBe(true);
  expect(enter.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(enter);
  expect(onEnter).not.toHaveBeenCalled();
});

it("keeps focus on the map when hovered and allows Escape to dismiss the actions", () => {
  const onClose = vi.fn();
  const view = render(
    <TravelBuildingActions
      structure={shop}
      services={[]}
      anchors={building().anchors}
      sector={296}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={onClose}
    />,
  );
  expect(view.getByRole("group").contains(document.activeElement)).toBe(false);
  fireEvent.keyDown(view.getByRole("group"), { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("walks into a single service or opens the shared doorway menu", () => {
  const selection = createBuildingSelection();
  const onEnter = vi.fn();
  const itemShop = { ...shop, hasPage: 1 };
  const bank = { ...itemShop, id: "bank", name: "Bank", route: "/bank" };
  expect(selection.walkInto(shop.id, [itemShop], onEnter)).toBeTrue();
  expect(onEnter).toHaveBeenCalledWith(itemShop);
  const structures = [itemShop, bank];
  expect(selection.walkInto(shop.id, structures, onEnter)).toBeTrue();
  selection.pointAt("other");
  const view = render(
    <TravelBuildingControl
      selection={selection}
      structures={structures}
      sector={296}
      anchors={building().anchors}
      boundary={document.body}
      onEnter={onEnter}
      onClose={vi.fn()}
      onGoTo={vi.fn()}
      openingServiceId={null}
    />,
  );
  expect(onEnter).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getByRole("button", { name: "Enter Bank" }));
  expect(onEnter).toHaveBeenLastCalledWith(bank);
  expect(selection.get().choosing).toBeUndefined();
});

it("positions a single control through zoom, clipping, loss of visibility and unmount", () => {
  const { anchors, project } = building();
  const view = render(
    <TravelBuildingActions
      structure={shop}
      sector={296}
      services={[shop]}
      boundary={document.body}
      anchors={anchors}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const action = view.getByRole("group", { name: "Item shop actions" });
  const control = action.closest<HTMLElement>("[data-map-hud]")!;
  expect(control.style.getPropertyValue("--building-action-size")).toBe("35px");
  expect(control.style.getPropertyValue("--building-touch-size")).toBe("44px");
  expect(control.style.transform).toContain("150px, 100px");
  expect(control.style.transform).toContain("translate(-50%, -50%)");
  project(45, 70, 50);
  expect(control.style.getPropertyValue("--building-action-size")).toBe("24px");
  expect(control.style.transform).toContain("45px, 70px");
  project(545, 200, 200);
  expect(control.style.getPropertyValue("--building-action-size")).toBe("44px");
  expect(control.style.transform).toContain("545px, 200px");
  project(300, -20, 200);
  expect(control.style.display).toBe("none");
  project(635, 200, 200);
  expect(view.queryByRole("button")).toBeNull();
  expect(fireEvent.keyDown(document, { key: "Escape" })).toBe(true);
  project(500, 300, 240);
  expect(view.getByRole("group")).toBe(action);
  view.unmount();
  expect(anchors.wanted().size).toBe(0);
});

it("keeps a nearby door reachable through sibling map controls until focus leaves the map", () => {
  const selection = createBuildingSelection();
  selection.approach(shop.id);
  const onEnter = vi.fn();
  const boundary = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  boundary.append(canvas);
  const view = render(
    <>
      <div data-map-root="">
        <div ref={(slot) => slot?.append(boundary)} />
        <button type="button">Weather</button>
        <TravelStick steer={vi.fn()} />
        <TravelBuildingControl
          selection={selection}
          structures={[shop]}
          sector={296}
          anchors={building().anchors}
          boundary={boundary}
          onEnter={onEnter}
          onClose={vi.fn()}
          onGoTo={vi.fn()}
          openingServiceId={null}
        />
      </div>
      <button type="button">Outside</button>
    </>,
  );
  canvas.focus();
  for (const name of ["Weather", "Drag to walk", "Enter Item shop"]) {
    const button = view.getByRole("button", { name });
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
  }
  fireEvent.click(document.activeElement!);
  expect(onEnter).toHaveBeenCalledWith(shop);
  act(() => view.getByRole("button", { name: "Outside" }).focus());
  expect(view.queryByRole("button", { name: "Enter Item shop" })).toBeNull();
});

it("keeps an active entry when closing the directory returns focus outside the scene", () => {
  const onClose = vi.fn();
  const view = render(
    <>
      <button type="button">Village</button>
      <TravelBuildingActions
        structure={shop}
        services={[shop]}
        sector={296}
        anchors={building().anchors}
        boundary={document.createElement("div")}
        onGoTo={vi.fn()}
        onEnter={vi.fn()}
        openingServiceId={shop.id}
        onClose={onClose}
      />
    </>,
  );
  act(() => view.getByRole("button", { name: "Village" }).focus());
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(document.body);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("leaves camera drags to the map and dismisses on outside presses", () => {
  const onClose = vi.fn();
  const boundary = document.createElement("div");
  document.body.appendChild(boundary);
  const view = render(
    <TravelBuildingActions
      structure={shop}
      sector={296}
      services={[shop]}
      boundary={boundary}
      anchors={building().anchors}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={onClose}
    />,
  );
  fireEvent.pointerDown(boundary);
  fireEvent.pointerDown(view.getByRole("button"));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(document.body);
  expect(onClose).toHaveBeenCalledTimes(1);
  boundary.remove();
});

it("keeps a clicked roof selected across the gap to its entrance", () => {
  const selection = createBuildingSelection();
  selection.pointAt("academy");
  selection.pointAt("academy", true);
  selection.pointAt(null);
  expect(selection.get().hovered).toBe("academy");
  selection.pointAt("shop");
  expect(selection.get().hovered).toBe("shop");
  selection.pointAt(null);
  expect(selection.get().hovered).toBeNull();

  selection.pointAt("academy", true);
  selection.pointAt(null);
  selection.approach("bank");
  expect(selection.get()).toEqual({ nearby: "bank", hovered: null, dismissed: false });
});

it("dismisses a hovered entrance until a fresh tap, hover or approach", () => {
  const selection = createBuildingSelection();
  const render = vi.fn();
  const stop = selection.subscribe(render);
  selection.approach("bank");
  selection.pointAt("shop");
  selection.dismiss();
  for (let frame = 0; frame < 5; frame++) {
    selection.approach("bank");
    selection.pointAt("shop");
  }
  expect(render).toHaveBeenCalledTimes(3);
  expect(selection.get()).toEqual({ nearby: "bank", hovered: null, dismissed: true });
  selection.pointAt("shop", true);
  expect(selection.get().hovered).toBe("shop");
  selection.dismiss();
  selection.approach("academy");
  expect(selection.get()).toEqual({
    nearby: "academy",
    hovered: null,
    dismissed: false,
  });
  selection.pointAt(null);
  selection.pointAt("shop");
  expect(selection.get().hovered).toBe("shop");
  stop();
  render.mockClear();
  selection.reset();
  expect(selection.get()).toEqual({ nearby: null, hovered: null, dismissed: false });
  expect(render).not.toHaveBeenCalled();
});
