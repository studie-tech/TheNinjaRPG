import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type ComponentProps, createRef, useState } from "react";
import {
  HOME_FURNITURE_MAX_PLACEMENTS,
  HOME_ROOM_NAME_MAX_LENGTH,
  HOME_WALL_PAINTS,
  type HomeType,
  HomeTypes,
} from "@/drizzle/constants";
import type { HomeEditorControls } from "@/hooks/home/useHomeEditor";
import * as navigation from "@/hooks/navigation";
import {
  type HomeFurniture,
  homeLayoutPlacementError,
  unprojectHomePlacement,
} from "@/libs/home";
import { getHomeRooms } from "@/libs/homeProperty";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { bunnyImageUrl } from "@/utils/image";
import { type HomePlacement, homeFurnitureSaveInputSchema } from "@/validators/home";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import {
  centeredEssentialsLayout,
  essentialFurniture,
  essentialLayout,
  firePointerEvent,
  furniturePosition,
  gardenPlacement,
  HomeScene,
  onLeaveHost,
  openOverPage,
  rugDefinition,
  ScreenHost,
  sceneCamera,
  sceneProps,
  starterFurniture,
  stubSceneImages,
  worldAnchor,
} from "../setup/homeScene";
import { clickAfterPause, stopClocks } from "../setup/secondPress";

const [bed, armory, kitchen, garden] = starterFurniture as [
  HomeFurniture,
  HomeFurniture,
  HomeFurniture,
  HomeFurniture,
];
/** A small decoration that finds free ground in every room. */
const stool: HomeFurniture = {
  ...armory,
  id: "stool",
  itemId: "stool",
  name: "Stool",
  width: 6,
  action: null,
};
const center = { x: 50, y: 50, rotation: 0 as const };
/** Art that stands on most of its own height, so that it takes the depth of a room too. */
const bulky = {
  geometry: {
    aspectRatio: 1,
    visibleBounds: { x: 0, y: 0, width: 100, height: 100 },
    footprint: { x: 0, y: 20, width: 100, height: 80 },
  },
};
/** The stool with a side view that takes more ground. */
const widerWhenTurned = (width: number): HomeFurniture => ({
  ...stool,
  views: { "90": { image: "/wide.webp", width, ...bulky } },
});

let restoreCapture = () => {};
const push = vi.fn();
beforeEach(() => {
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  // jsdom has no pointer capture; the scene asks for it whenever the view is moved.
  restoreCapture = swapProperty(HTMLElement.prototype, "setPointerCapture", vi.fn());
  stubSceneImages();
  vi.clearAllMocks();
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await flushRadixFocus();
  restoreCapture();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

describe("opening and leaving the home editor", () => {
  it("opens only once the inventory is up to date, with what it then holds", () => {
    const { view, update } = setup(
      { furniture: [bed], layout: [], isRefreshingFurniture: true },
      { isOpen: false },
    );
    press("Decorate");
    expect(view.queryByRole("button", { name: /save layout/i })).toBeNull();
    expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull();
    update({
      furniture: [bed, stool],
      layout: [{ id: "stool", ...center }],
      isRefreshingFurniture: false,
    });
    expect(view.getByRole("button", { name: /save layout/i })).toBeTruthy();
    expect(card("Bed").getAttribute("aria-label")).toBe("Bed, not placed");
    expect(card("Stool").getAttribute("aria-label")).toBe("Stool, placed in Main room");
  });

  it("does not use a piece that is clicked while decorating", () => {
    setup();
    for (const { name } of starterFurniture) fireEvent.click(piece(name));
    for (const action of ["onSleep", "onStorage", "onKitchen", "onFarm"] as const)
      expect(sceneProps[action]).not.toHaveBeenCalled();
  });

  it("leaves at once without changes, also after undoing them", () => {
    const { view, onSave } = setup();
    press("Cancel");
    expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull();
    press("Decorate");
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    press("Undo");
    press("Cancel");
    expect(view.queryByRole("alertdialog")).toBeNull();
    expect(view.getByRole("button", { name: "Decorate" })).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("asks before discarding changes, and keeps or drops them as answered", () => {
    const { view, onSave } = setup();
    const before = furniturePosition(piece("Bed"));
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    const moved = furniturePosition(piece("Bed"));
    expect(moved).not.toEqual(before);

    press("Cancel");
    expect(
      view.getByRole("alertdialog", { name: "Discard your changes?" }),
    ).toBeTruthy();
    press("Keep");
    expect(view.queryByRole("alertdialog")).toBeNull();
    expect(furniturePosition(piece("Bed"))).toEqual(moved);

    press("Cancel");
    clickAfterPause(button("Discard"));
    expect(furniturePosition(view.getByRole("button", { name: "Bed: Sleep" }))).toEqual(
      before,
    );
    press("Decorate");
    expect(furniturePosition(piece("Bed"))).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("asks as long as the draft differs, also when the first steps left the history", () => {
    const { view } = setup();
    press("Walls");
    press("Indigo");
    for (let step = 0; step < 50; step++) press(step % 2 ? "Sage" : "Rose");
    for (let step = 0; step < 50; step++) press("Undo");
    expect(isUsedUp("Undo")).toBe(true);
    expect(button("Indigo").getAttribute("aria-pressed")).toBe("true");
    press("Cancel");
    expect(view.getByRole("alertdialog")).toBeTruthy();
    press("Keep");
    press("Original");
    press("Cancel");
    expect(view.queryByRole("alertdialog")).toBeNull();
    expect(view.getByRole("button", { name: "Decorate" })).toBeTruthy();
  });

  it("asks before a link of the page drops changes, and not without any or once saved", async () => {
    const { view, onSave, saved } = setup();
    const link = document.createElement("a");
    link.href = "/items";
    document.body.append(link);
    const follow = () => {
      let isHeld = false;
      const settle = (event: Event) => {
        isHeld = event.defaultPrevented;
        event.preventDefault();
      };
      window.addEventListener("click", settle, { once: true });
      fireEvent.click(link);
      window.removeEventListener("click", settle);
      return isHeld || !!view.queryByText("Discard unsaved changes?");
    };
    try {
      expect(follow()).toBe(false);
      fireEvent.click(piece("Bed"));
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      expect(follow()).toBe(true);
      expect(push).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(await screen.findByText("Discard changes"));
      });
      expect(push).toHaveBeenCalledWith("/items");
      onSave.mockResolvedValue(true);
      await saved();
      expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull();
      expect(follow()).toBe(false);
    } finally {
      link.remove();
    }
  });

  it("moves the focus to the question and back to Cancel", () => {
    const { view } = setup();
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    press("Cancel");
    expect(document.activeElement).toBe(button("Keep"));
    // Editor keys belong to the question while it is open.
    fireEvent.keyDown(button("Keep"), { key: "Delete" });
    expect(piece("Bed")).toBeTruthy();
    press("Keep");
    expect(document.activeElement).toBe(button("Cancel"));
    press("Cancel");
    fireEvent.keyDown(button("Keep"), { key: "Escape" });
    expect(view.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(button("Cancel"));
  });

  it("a double press on the X asks and drops nothing, also when the second lands on Discard", () => {
    stopClocks();
    const { view } = setup();
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    const moved = furniturePosition(piece("Bed"));
    for (const asked of [1, 2]) {
      fireEvent.click(button("Cancel"), { detail: 1 });
      // A mouse that goes down on a button would leave the focus there.
      expect(fireEvent.mouseDown(button("Discard"))).toBe(false);
      fireEvent.click(button("Discard"), { detail: 2 });
      expect([asked, !!view.queryByRole("alertdialog")]).toEqual([asked, true]);
      expect(furniturePosition(piece("Bed"))).toEqual(moved);
      // A key pressed on Keep means it, however soon; a held one belongs to the X.
      expect(fireEvent.keyDown(button("Keep"), { key: "Enter", repeat: true })).toBe(
        false,
      );
      fireEvent.click(button("Keep"), { detail: 0 });
      expect(view.queryByRole("alertdialog")).toBeNull();
    }
    // Each question starts the moment anew.
    press("Cancel");
    clickAfterPause(button("Discard"));
    expect(view.getByRole("button", { name: "Decorate" })).toBeTruthy();
  });

  it("says when saved pieces no longer fit, not when they are gone from the home", () => {
    const statue = {
      ...stool,
      id: "statue",
      itemId: "statue",
      name: "Statue",
      width: 200,
    };
    const layout = [
      { id: "statue", ...center },
      { id: "stool", ...center },
    ];
    const { view, update } = setup({ furniture: [statue, stool], layout });
    expect(view.getByRole("alert").textContent).toBe(
      "Some pieces no longer fit and are in the drawer.",
    );
    expect(card("Statue").getAttribute("aria-label")).toBe("Statue, not placed");
    // How the editor opened is no change of the player's.
    press("Cancel");
    expect(view.queryByRole("alertdialog")).toBeNull();
    update({ furniture: [stool] });
    press("Decorate");
    expect(view.queryByRole("alert")).toBeNull();
    expect(piece("Stool")).toBeTruthy();
  });
});

describe("dragging furniture", () => {
  it.each([
    { homeType: "NONE", width: 800, dx: 48, dy: 24 },
    { homeType: "NONE", width: 400, dx: 24, dy: 12 },
    { homeType: "TOWN_HOUSE", width: 800, dx: 20, dy: 10, zoom: "Zoom in" },
    { homeType: "TOWN_HOUSE", width: 800, dx: -20, dy: 10, zoom: "Zoom out" },
  ] as const)(
    "keeps the piece under the pointer by ($dx, $dy) in a $homeType scene $width wide and saves where it stands",
    async ({ homeType, width, dx, dy, ...rest }) => {
      const layout = centeredEssentialsLayout;
      const { saved } = setup({
        homeType,
        furniture: essentialFurniture,
        layout,
      });
      if ("zoom" in rest && rest.zoom) press(rest.zoom);
      fitWindow({ width });
      const before = onScreen(homeType, layout[0]!, width);
      const artBefore = artOnScreen("Bed", width);
      drag(piece("Bed"), [width / 2, 200], [width / 2 + dx, 200 + dy]);
      const art = artOnScreen("Bed", width);
      expect(art.x - artBefore.x).toBeCloseTo(dx, 1);
      expect(art.y - artBefore.y).toBeCloseTo(dy, 1);
      const after = onScreen(homeType, placementOf(await saved(), "owned-bed"), width);
      expect(after.x - before.x).toBeCloseTo(dx, 1);
      expect(after.y - before.y).toBeCloseTo(dy, 1);
      // The draft is a copy: the saved arrangement the page handed in stays as it was.
      expect(layout[0]).toEqual({ id: "owned-bed", ...center });
    },
  );

  it("follows the pointer outside the scene and ignores every other pointer", () => {
    setup();
    fitWindow();
    const others = furniturePosition(piece("Garden"));
    const seen = [furniturePosition(piece("Bed"))];
    firePointerEvent(piece("Bed"), "pointerdown", 1, 100, 100);
    firePointerEvent(document.body, "pointermove", 1, 120, 120);
    seen.push(furniturePosition(piece("Bed")));
    expect(seen[1]).not.toEqual(seen[0]);
    for (const type of ["pointermove", "pointerup", "pointercancel"]) {
      firePointerEvent(document.body, type, 2, 160, 160);
      expect(furniturePosition(piece("Bed"))).toEqual(seen[1]!);
    }
    firePointerEvent(document.body, "pointermove", 1, 130, 130);
    expect(furniturePosition(piece("Bed"))).not.toEqual(seen[1]!);
    expect(furniturePosition(piece("Garden"))).toEqual(others);
  });

  it.each([
    { ending: "the pointer lifts", isKept: true },
    { ending: "the pointer is cancelled", isKept: false },
    { ending: "the window loses the focus", isKept: false },
    { ending: "a second finger lands", isKept: false },
  ])("when $ending the move is kept: $isKept", ({ ending, isKept }) => {
    setup();
    fitWindow();
    const origin = furniturePosition(piece("Bed"));
    firePointerEvent(piece("Bed"), "pointerdown", 1, 100, 100);
    firePointerEvent(piece("Bed"), "pointermove", 1, 120, 120);
    const moved = furniturePosition(piece("Bed"));
    expect(moved).not.toEqual(origin);

    if (ending === "the pointer lifts")
      firePointerEvent(piece("Bed"), "pointerup", 1, 120, 120);
    else if (ending === "the pointer is cancelled")
      firePointerEvent(piece("Bed"), "pointercancel", 1, 120, 120);
    else if (ending === "the window loses the focus")
      fireEvent(window, new window.Event("blur"));
    else firePointerEvent(scene(), "pointerdown", 2, 300, 300);

    const expected = isKept ? moved : origin;
    expect(furniturePosition(piece("Bed"))).toEqual(expected);
    expect(isUsedUp("Undo")).toBe(!isKept);
    firePointerEvent(document.body, "pointermove", 1, 160, 160);
    expect(furniturePosition(piece("Bed"))).toEqual(expected);
  });

  it.each(["Undo", "Cancel"])(
    "%s in the middle of a drag drops it and permits a new one",
    (action) => {
      const { view } = setup();
      fitWindow();
      const saved = furniturePosition(piece("Bed"));
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      firePointerEvent(piece("Bed"), "pointerdown", 1, 100, 100);
      firePointerEvent(piece("Bed"), "pointermove", 1, 120, 120);
      press(action);
      if (action === "Cancel") {
        clickAfterPause(button("Discard"));
        press("Decorate");
        fitWindow();
      }
      expect(furniturePosition(piece("Bed"))).toEqual(saved);
      firePointerEvent(document.body, "pointermove", 1, 140, 140);
      firePointerEvent(document.body, "pointerup", 1, 140, 140);
      expect(furniturePosition(piece("Bed"))).toEqual(saved);
      expect(view.queryByText("Drop to put away")).toBeNull();
      drag(piece("Bed"), [100, 100], [130, 130]);
      expect(furniturePosition(piece("Bed"))).not.toEqual(saved);
    },
  );

  it("saving in the middle of a drag saves where the piece was before it", async () => {
    const { saved } = setup({
      furniture: essentialFurniture,
      layout: centeredEssentialsLayout,
    });
    fitWindow();
    const origin = furniturePosition(piece("Bed"));
    firePointerEvent(piece("Bed"), "pointerdown", 1, 100, 100);
    firePointerEvent(piece("Bed"), "pointermove", 1, 140, 120);
    expect(furniturePosition(piece("Bed"))).not.toEqual(origin);
    expect(placementOf(await saved(), "owned-bed")).toEqual({
      id: "owned-bed",
      ...center,
    });
    firePointerEvent(document.body, "pointermove", 1, 160, 160);
    expect(furniturePosition(piece("Bed"))).toEqual(origin);
  });

  it("after a mouse drop on the drawer the next touch still presses, not pinches", () => {
    setup({ homeType: "TOWN_HOUSE" });
    fitWindow({ trayTop: 520 });
    drag(piece("Bed"), [100, 100], [400, 560]);
    expect(card("Bed").getAttribute("aria-label")).toBe("Bed, not placed");
    const before = sceneCamera(scene());
    const floor = button("Decorate Room 2");
    firePointerEvent(floor, "pointerdown", 2, 200, 200);
    firePointerEvent(floor, "pointerup", 2, 200, 200);
    fireEvent.click(floor, { detail: 1 });
    expect(room()).toStartWith("Room 2");
    expect(sceneCamera(scene())).toEqual(before);
  });

  it.each([0, 3])(
    "a press that slips %d pixels over the armory neither moves nor stores overlapping art",
    async (slip) => {
      const tall = {
        ...armory,
        width: 20,
        groundAnchor: 100,
        geometry: {
          aspectRatio: 4 / 3,
          visibleBounds: { x: 0, y: 0, width: 100, height: 100 },
          footprint: { x: 0, y: 85, width: 100, height: 15 },
        },
      };
      const furniture = [
        { ...tall, id: "armory" },
        { ...tall, id: "bonsai", name: "Bonsai", action: null },
      ];
      const layout = [
        { id: "armory", ...unprojectHomePlacement({ x: 50, y: 55 }), rotation: 0 },
        { id: "bonsai", ...unprojectHomePlacement({ x: 50, y: 62 }), rotation: 0 },
      ] satisfies HomePlacement[];
      expect(homeLayoutPlacementError(layout, furniture, "NONE")).toBeNull();
      const { saved } = setup({ furniture, layout });
      fitWindow();
      // The piece standing further to the front is painted over the one behind it.
      expect(Number(piece("Bonsai").style.zIndex)).toBeGreaterThan(
        Number(piece("Armory").style.zIndex),
      );
      const { x, y } = artOnScreen("Armory");
      drag(piece("Bonsai"), [x, y], [x + slip, y]);
      expect((await saved()).placements).toEqual(layout);
      drag(piece("Bonsai"), [x, y], [x + 5, y]);
      expect((await saved()).placements.map(({ id }) => id)).toEqual(["armory"]);
    },
  );

  it.each(["the armory", "the drawer"])(
    "puts a piece away when it is dropped on %s, not when that drag is cancelled",
    async (target) => {
      const { view, saved } = setup();
      fitWindow({ trayTop: 520 });
      expect(piece("Armory").getAttribute("aria-description")).toBe(
        "Drop furniture here to put it away",
      );
      const { x, y } =
        target === "the armory" ? artOnScreen("Armory") : { x: 400, y: 560 };
      const origin = furniturePosition(piece("Bed"));
      drag(piece("Bed"), [100, 100], [x, y], "pointercancel");
      expect(furniturePosition(piece("Bed"))).toEqual(origin);

      firePointerEvent(piece("Bed"), "pointerdown", 1, 100, 100);
      firePointerEvent(document.body, "pointermove", 1, x, y);
      expect(!!view.queryByText("Drop to put away")).toBe(target === "the drawer");
      firePointerEvent(document.body, "pointerup", 1, x, y);
      expect(view.queryByText("Drop to put away")).toBeNull();
      expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull();
      expect(card("Bed").getAttribute("aria-label")).toBe("Bed, not placed");
      expect((await saved()).placements.map(({ id }) => id)).toEqual([
        "owned-armory",
        "owned-kitchen",
        "owned-garden",
      ]);
      press("Undo");
      expect(furniturePosition(piece("Bed"))).toEqual(origin);
    },
  );

  it.each([
    { from: "its place", ending: "pointerup" },
    { from: "its card", ending: "pointerup" },
    { from: "its card", ending: "pointercancel" },
  ])(
    "carried from $from through another room to the drawer until $ending, it leaves the open room as it was",
    ({ from, ending }) => {
      const start: HomePlacement = { id: "stool", room: "room-1", ...center };
      setup({ homeType: "TOWN_HOUSE", furniture: [stool], layout: [start] });
      press("Show the whole house");
      fitWindow({ trayTop: 520 });
      const through = onScreen("TOWN_HOUSE", { ...start, room: "room-2" });
      const grip = onScreen("TOWN_HOUSE", start);
      const target = from === "its card" ? card("Stool") : piece("Stool");
      firePointerEvent(target, "pointerdown", 1, grip.x, grip.y);
      const open = from === "its card" ? "Main room" : "Room 2";
      expect(room()).toStartWith(open);
      firePointerEvent(document.body, "pointermove", 1, through.x, through.y);
      expect(room()).toStartWith("Room 3, 1 of 50");
      firePointerEvent(document.body, "pointermove", 1, 400, 560);
      firePointerEvent(document.body, ending, 1, 400, 560);
      expect(card("Stool").getAttribute("aria-label")).toBe(
        ending === "pointerup" ? "Stool, not placed" : "Stool, placed in Room 2",
      );
      expect(room()).toStartWith(open);
    },
  );

  it.each([
    { focused: "the piece", target: "the drawer", isTaken: true },
    { focused: "the piece", target: "the armory", isTaken: true },
    { focused: "another control", target: "the drawer", isTaken: false },
  ])(
    "dropped on $target, a piece hands the focus from $focused to its card: $isTaken",
    ({ focused, target, isTaken }) => {
      setup();
      fitWindow({ trayTop: 520 });
      const holder = focused === "the piece" ? piece("Bed") : button("Walls");
      act(() => holder.focus());
      const { x, y } =
        target === "the armory" ? artOnScreen("Armory") : { x: 400, y: 560 };
      drag(piece("Bed"), [100, 100], [x, y]);
      expect(card("Bed").getAttribute("aria-label")).toBe("Bed, not placed");
      expect(document.activeElement).toBe(isTaken ? card("Bed") : holder);
    },
  );

  it("a piece put away in the middle of a drag comes back to where the drag began", () => {
    const { view } = setup();
    fitWindow();
    const origin = furniturePosition(piece("Bed"));
    firePointerEvent(piece("Bed"), "pointerdown", 1, 100, 100);
    firePointerEvent(piece("Bed"), "pointermove", 1, 140, 140);
    fireEvent.keyDown(piece("Bed"), { key: "Delete" });
    expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull();
    firePointerEvent(document.body, "pointermove", 1, 160, 160);
    firePointerEvent(document.body, "pointerup", 1, 160, 160);
    expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull();

    const kitchenBefore = furniturePosition(piece("Kitchen"));
    drag(piece("Kitchen"), [100, 100], [80, 100]);
    expect(furniturePosition(piece("Kitchen"))).not.toEqual(kitchenBefore);
    press("Undo");
    press("Undo");
    expect(furniturePosition(piece("Bed"))).toEqual(origin);
  });
});

describe("dragging out of the drawer", () => {
  const props = { homeType: "TOWN_HOUSE" as const, furniture: [stool], layout: [] };
  const mat = { ...stool, id: "mat", itemId: "mat", name: "Mat" };
  /** The middle of Room 2 on the screen. */
  const inRoom2 = () =>
    onScreen("TOWN_HOUSE", { id: "stool", room: "room-1", ...center });

  it("stands a card's piece where it is dropped in a room", async () => {
    const { saved } = setup(props);
    press("Show the whole house");
    fitWindow({ trayTop: 520 });
    const { x, y } = inRoom2();
    drag(card("Stool"), [60, 560], [x, y]);
    // The browser sends a click after the drop; it must not pick the card again.
    fireEvent.click(card("Stool"), { detail: 1 });
    expect(room()).toBe("Room 2, 1 of 50 pieces. Rename this room");
    expect(piece("Stool").getAttribute("aria-pressed")).toBe("true");
    const { placements } = await saved();
    expect(placements).toEqual([
      {
        id: "stool",
        room: "room-1",
        x: expect.closeTo(50, 1),
        y: expect.closeTo(50, 1),
        rotation: 0,
      },
    ]);
    press("Undo");
    expect((await saved()).placements).toEqual([]);
  });

  it.each([
    { place: "outside every room", to: [790, 5], isPlaced: false },
    { place: "back in the drawer", to: [300, 570], isPlaced: false },
    { place: "outside after crossing a room", to: [790, 5], isPlaced: true },
    { place: "in the drawer after crossing a room", to: [300, 570], isPlaced: false },
  ] as const)(
    "dropped $place, it is placed: $isPlaced",
    async ({ place, to, isPlaced }) => {
      const { view, saved } = setup(props);
      press("Show the whole house");
      fitWindow({ trayTop: 520 });
      firePointerEvent(card("Stool"), "pointerdown", 1, 60, 560);
      if (place.includes("crossing")) {
        const { x, y } = inRoom2();
        firePointerEvent(document.body, "pointermove", 1, x, y);
        expect(piece("Stool")).toBeTruthy();
      }
      firePointerEvent(document.body, "pointermove", 1, to[0], to[1]);
      firePointerEvent(document.body, "pointerup", 1, to[0], to[1]);
      fireEvent.click(card("Stool"), { detail: 1 });
      expect(!!view.queryByRole("button", { name: "Move Stool" })).toBe(isPlaced);
      expect(isUsedUp("Undo")).toBe(!isPlaced);
      expect((await saved()).placements.map((placement) => placement.room)).toEqual(
        isPlaced ? ["room-1"] : [],
      );
    },
  );

  it.each(["pointercancel", "Escape"])(
    "a drag called off by %s picks nothing that was not picked before",
    (ending) => {
      const { view } = setup({
        ...props,
        furniture: [stool, mat],
        layout: [{ id: "mat", ...center }],
      });
      press("Show the whole house");
      fitWindow({ trayTop: 520 });
      fireEvent.keyDown(piece("Mat"), { key: "ArrowRight" });
      // The drawer scrolls under a finger, which calls the drag off too.
      firePointerEvent(card("Stool"), "pointerdown", 1, 60, 560);
      firePointerEvent(document.body, "pointermove", 1, 80, 560);
      firePointerEvent(document.body, "pointercancel", 1, 80, 560);
      expect(piece("Mat").getAttribute("aria-pressed")).toBe("true");
      fireEvent.keyDown(document.body, { key: "Escape" });
      const { x, y } = inRoom2();
      firePointerEvent(card("Stool"), "pointerdown", 1, 60, 560);
      firePointerEvent(document.body, "pointermove", 1, x, y);
      expect(card("Stool").getAttribute("aria-pressed")).toBe("true");
      if (ending === "Escape") fireEvent.keyDown(document.body, { key: ending });
      else firePointerEvent(document.body, ending, 1, x, y);
      expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
      expect(card("Stool").getAttribute("aria-pressed")).toBe("false");
      expect(room()).toStartWith("Main room, ");
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(view.getByRole("alertdialog")).toBeTruthy();
    },
  );

  it.each([
    { picked: "Stool", ending: "Escape" },
    { picked: "Stool", ending: "pointercancel" },
    { picked: "Mat", ending: "Escape" },
    { picked: "Mat", ending: "pointercancel" },
  ])("$ending on a card's drag leaves $picked picked as before", (entry) => {
    const { picked, ending } = entry;
    setup({
      ...props,
      furniture: [stool, mat],
      layout: [
        { id: "stool", ...center },
        { id: "mat", ...center, x: 20 },
      ],
    });
    press("Show the whole house");
    fitWindow({ trayTop: 520 });
    fireEvent.click(piece(picked));
    const { x, y } = inRoom2();
    firePointerEvent(card("Stool"), "pointerdown", 1, 60, 560);
    firePointerEvent(document.body, "pointermove", 1, x, y);
    expect(card("Stool").getAttribute("aria-pressed")).toBe("true");
    if (ending === "Escape") fireEvent.keyDown(document.body, { key: ending });
    else firePointerEvent(document.body, ending, 1, x, y);
    expect(piece(picked).getAttribute("aria-pressed")).toBe("true");
    expect(tools().textContent).toStartWith(picked);
    expect(room()).toStartWith("Main room, ");
  });

  it.each([
    { from: "the drawer", ending: "the drawer", picked: "the piece from before" },
    { from: "the drawer", ending: "the armory", picked: "the piece from before" },
    { from: "the drawer", ending: "Delete", picked: "nothing" },
    { from: "the drawer", ending: "Backspace", picked: "nothing" },
    { from: "a room", ending: "the drawer", picked: "nothing" },
    { from: "a room", ending: "the armory", picked: "nothing" },
    { from: "a room", ending: "Delete", picked: "nothing" },
    { from: "a room", ending: "Backspace", picked: "nothing" },
  ])(
    "a piece from $from, carried by its card and put away by $ending, leaves $picked picked",
    ({ from, ending, picked }) => {
      const isMatPicked = picked !== "nothing";
      const { view } = setup({
        ...props,
        furniture: [stool, mat, armory],
        layout: [
          { id: "mat", ...center, x: 20 },
          { id: armory.id, ...byTheWall },
          ...(from === "a room" ? [{ id: "stool", ...center }] : []),
        ],
      });
      press("Show the whole house");
      fitWindow({ trayTop: 520 });
      fireEvent.click(piece("Mat"));
      const { x, y } = inRoom2();
      firePointerEvent(card("Stool"), "pointerdown", 1, 60, 560);
      firePointerEvent(document.body, "pointermove", 1, x, y);
      expect(card("Stool").getAttribute("aria-pressed")).toBe("true");
      if (ending.startsWith("the")) {
        const to = ending === "the armory" ? artOnScreen("Armory") : { x: 400, y: 560 };
        firePointerEvent(document.body, "pointermove", 1, to.x, to.y);
        firePointerEvent(document.body, "pointerup", 1, to.x, to.y);
      } else {
        fireEvent.keyDown(document.body, { key: ending });
        // The key is held a little longer, then pressed again.
        fireEvent.keyDown(document.body, { key: ending, repeat: true });
        fireEvent.keyDown(document.body, { key: ending });
      }
      expect(card("Stool").getAttribute("aria-label")).toBe("Stool, not placed");
      expect(card("Mat").getAttribute("aria-label")).toBe("Mat, placed in Main room");
      expect(card("Stool").getAttribute("aria-pressed")).toBe("false");
      expect(piece("Mat").getAttribute("aria-pressed")).toBe(String(isMatPicked));
      expect(!!view.queryByRole("group", { name: "Furniture controls" })).toBe(
        isMatPicked,
      );
      expect(room()).toStartWith("Main room, ");
      expect(isUsedUp("Undo")).toBe(from === "the drawer");
    },
  );

  it.each(["r", "Delete", "Backspace"])(
    "%s leaves the picked piece alone while another one is in the hand",
    (key) => {
      const turning = { ...stool, views: { "180": { image: "/stool-180.webp" } } };
      const wide = { ...mat, width: 200 };
      setup({ furniture: [turning, wide], layout: [{ id: "stool", ...center }] });
      fitWindow({ trayTop: 520 });
      fireEvent.click(piece("Stool"));
      const before = furniturePosition(piece("Stool"));
      const image = () => piece("Stool").querySelector("img")!.src;
      const painted = image();
      firePointerEvent(card("Mat"), "pointerdown", 1, 60, 560);
      // It fits nowhere, so the piece picked before stays picked.
      firePointerEvent(document.body, "pointermove", 1, 400, 300);
      expect(piece("Stool").getAttribute("aria-pressed")).toBe("true");
      // The browser does nothing with the key either.
      expect(fireEvent.keyDown(document.body, { key })).toBe(false);
      expect(furniturePosition(piece("Stool"))).toEqual(before);
      expect(image()).toBe(painted);
      expect(isUsedUp("Undo")).toBe(true);
      // The drag goes on: dropped here, it says why the piece cannot stand.
      firePointerEvent(document.body, "pointerup", 1, 400, 300);
      expect(screen.getByRole("alert").textContent).toStartWith("Mat does not fit");
      // With the hand empty, or a card only pressed, the key is the picked piece's again.
      firePointerEvent(card("Mat"), "pointerdown", 1, 60, 560);
      fireEvent.keyDown(document.body, { key });
      expect(isUsedUp("Undo")).toBe(false);
    },
  );

  it.each(["the page takes it out", "it leaves the home", "Undo takes it back"])(
    "a piece picked before a card's drag is let go when %s meanwhile",
    (how) => {
      const editorRef = createRef<HomeEditorControls>();
      const { view, update } = setup({
        ...props,
        furniture: [stool, mat],
        layout: how.startsWith("Undo") ? [] : [{ id: "mat", ...center }],
        editorRef,
      });
      press("Show the whole house");
      fitWindow({ trayTop: 520 });
      fireEvent.click(card("Mat"));
      press("Show the whole house");
      const { x, y } = inRoom2();
      firePointerEvent(card("Stool"), "pointerdown", 1, 60, 560);
      firePointerEvent(document.body, "pointermove", 1, x, y);
      if (how.startsWith("Undo")) press("Undo");
      else if (how.startsWith("the page")) act(() => editorRef.current?.remove("mat"));
      else update({ furniture: [stool] });
      expect(view.queryByRole("button", { name: /^Move / })).toBeNull();
      for (const other of within(drawer()).getAllByRole("button"))
        expect(other.getAttribute("aria-pressed")).toBe("false");
      // Nothing is picked that Escape would have to let go of first.
      const isAsked = how.startsWith("the page");
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(!!view.queryByRole("alertdialog")).toBe(isAsked);
      expect(fireEvent.keyDown(document.body, { key: "Delete" })).toBe(true);
    },
  );

  it("a tap that slips a little still places the piece in the open room", async () => {
    const { saved } = setup(props);
    fitWindow({ trayTop: 520 });
    drag(card("Stool"), [60, 560], [66, 560]);
    fireEvent.click(card("Stool"), { detail: 1 });
    expect((await saved()).placements).toEqual([{ id: "stool", ...center }]);
  });
});

describe("rooms and the garden", () => {
  it.each([bed, armory, kitchen])(
    "moves $name to the lawn from its menu and saves the room",
    async ({ id, name }) => {
      const { saved } = setup({ homeType: "TOWN_HOUSE" });
      await openMenu(piece(name));
      expect(screen.queryByRole("menuitem", { name: "Main room" })).toBeNull();
      fireEvent.click(screen.getByRole("menuitem", { name: "Garden" }));
      expect(room()).toBe("Garden, 2 of 50 pieces. Rename this room");
      const { placements } = await saved();
      expect(placementOf({ placements }, id).room).toBe("yard");
      expect(
        homeLayoutPlacementError(placements, starterFurniture, "TOWN_HOUSE"),
      ).toBeNull();
    },
  );

  it.each([
    { ending: "pointerup", roomId: "room-1", name: "Room 2" },
    { ending: "pointercancel", roomId: "main", name: "Main room" },
  ])(
    "opens the room a piece is dragged into; after $ending paint goes to $name",
    async ({ ending, roomId, name }) => {
      const layout = centeredEssentialsLayout;
      const { saved } = setup({
        homeType: "TOWN_HOUSE",
        furniture: essentialFurniture,
        layout,
      });
      press("Show the whole house");
      fitWindow();
      const camera = sceneCamera(scene());
      const from = onScreen("TOWN_HOUSE", layout[0]!);
      const to = onScreen("TOWN_HOUSE", { ...layout[0]!, room: "room-1" });
      firePointerEvent(piece("Bed"), "pointerdown", 1, from.x, from.y);
      firePointerEvent(document.body, "pointermove", 1, to.x, to.y);
      expect(room()).toStartWith("Room 2, 1 of 50");
      firePointerEvent(document.body, ending, 1, to.x, to.y);
      expect(room()).toStartWith(name);
      expect(sceneCamera(scene())).toEqual(camera);
      press("Walls");
      press("Sage");
      const draft = await saved();
      expect(placementOf(draft, "owned-bed").room ?? "main").toBe(roomId);
      expect(draft.styles).toEqual([
        { room: roomId, paint: "sage", floor: "original" } as Style,
      ]);
    },
  );

  it("keeps a piece and its room when a drop misses the property", async () => {
    const { saved } = setup({ homeType: "TOWN_HOUSE" });
    press("Show the whole house");
    fitWindow({ trayTop: 1000 });
    const before = furniturePosition(piece("Bed"));
    drag(piece("Bed"), [200, 200], [200, 824]);
    expect(furniturePosition(piece("Bed"))).toEqual(before);
    expect(room()).toStartWith("Main room, 3 of 50");
    press("Walls");
    press("Sage");
    expect((await saved()).styles).toEqual([
      { room: "main", paint: "sage", floor: "original" },
    ]);
  });

  it("drags furniture onto the extended Mansion rear floor without turning it", async () => {
    const plan = HOME_ART_PLANS.MANSION;
    const rear = getHomeRooms("MANSION").find(({ id }) => id === "room-3")!;
    const initial: HomePlacement = {
      id: "stool",
      room: "room-3",
      rotation: 0,
      ...unprojectHomePlacement({
        x: ((50 * 3.7 - rear.x) * 100) / rear.width,
        y: ((38 * 3.7 - rear.y) * 100) / rear.height,
      }),
    };
    const { saved } = setup({
      homeType: "MANSION",
      furniture: [stool],
      layout: [initial],
    });
    // The whole painting fills the window, so ten pixels are one percent of its width.
    press("Show the whole house");
    fitWindow({ width: 1000 });
    drag(piece("Stool"), [500, 253], [360, 253 - 10 / plan.aspectRatio]);
    const draft = await saved();
    const placement = placementOf(draft, "stool");
    const anchor = worldAnchor("MANSION", placement);
    expect(anchor.x / 3.7).toBeCloseTo(36);
    expect(anchor.y / 3.7).toBeCloseTo(37);
    expect(placement).toMatchObject({ room: "room-3", rotation: 0 });
    expect(homeFurnitureSaveInputSchema.safeParse(draft).success).toBe(true);
    expect(homeLayoutPlacementError([placement], [stool], "MANSION")).toBeNull();
  });

  it.each([...HomeTypes])(
    "places a garden only in the cultivation clearing of %s",
    async (homeType) => {
      const { saved } = setup({ homeType, furniture: [garden], layout: [] });
      fireEvent.click(card("Garden"));
      expect(room()).toBe("Garden, 1 of 50 pieces. Rename this room");
      expect(card("Garden").getAttribute("aria-label")).toBe(
        "Garden, placed in Garden",
      );
      const { placements } = await saved();
      expect(placements).toHaveLength(1);
      expect(placements[0]?.room).toBe("yard");
      expect(homeLayoutPlacementError(placements, [garden], homeType)).toBeNull();
    },
  );

  it.each(["NONE", "TOWN_HOUSE"] as const)(
    "drags a garden inside the clearing of %s and leaves it there over a room",
    async (homeType) => {
      const placement = gardenPlacement(homeType);
      const { saved } = setup({ homeType, layout: [placement] });
      press("Show the whole house");
      fitWindow({ trayTop: 700 });
      const from = onScreen(homeType, placement);
      firePointerEvent(piece("Garden"), "pointerdown", 1, from.x, from.y);
      firePointerEvent(document.body, "pointermove", 1, from.x - 20, from.y);
      const moved = furniturePosition(piece("Garden"));
      const indoors = onScreen(homeType, { id: garden.id, ...center });
      firePointerEvent(document.body, "pointermove", 1, indoors.x, indoors.y);
      expect(furniturePosition(piece("Garden"))).toEqual(moved);
      firePointerEvent(document.body, "pointerup", 1, indoors.x, indoors.y);
      const { placements } = await saved();
      expect(placements).toHaveLength(1);
      expect(placements[0]?.room).toBe("yard");
      const to = onScreen(homeType, placements[0]!);
      expect(to.x - from.x).toBeCloseTo(-20, 1);
      expect(to.y - from.y).toBeCloseTo(0, 1);
      await openMenu(piece("Garden"));
      expect(screen.getByRole("menuitem", { name: "Turn" })).toBeTruthy();
      expect(screen.queryByRole("menuitem", { name: "Main room" })).toBeNull();
    },
  );

  it.each([
    { homeType: "MANSION", room: "room-1", x: 50, y: 22.877756813951144, art: 0 },
    { homeType: "PALACE", room: "room-1", x: 50, y: -15.554182605093189, art: 1 },
    {
      homeType: "PALACE",
      room: "room-5",
      x: -13.337866666666677,
      y: -88.16394223293703,
      art: 1,
    },
    {
      homeType: "MARSHMALLOWOPOLIS",
      room: "room-1",
      x: 50,
      y: -18.04602670472942,
      art: 1,
    },
    {
      homeType: "MARSHMALLOWOPOLIS",
      room: "room-1",
      x: 50.614231292517026,
      y: -38.19815175510973,
      art: 2,
    },
    {
      homeType: "MARSHMALLOWOPOLIS",
      room: "room-9",
      x: 110.01059455782314,
      y: -107.5730586472369,
      art: 2,
    },
  ] as const)(
    "shows all of a piece at the back wall of $homeType $room when its card is picked",
    ({ homeType, room, x, y, art }) => {
      const shown = TALL_FURNITURE[art];
      const placement: HomePlacement = { id: shown.id, room, x, y, rotation: 0 };
      expect(homeLayoutPlacementError([placement], [shown], homeType)).toBeNull();
      setup({ homeType, furniture: [shown], layout: [placement] });
      const before = sceneCamera(scene());
      fireEvent.click(card(shown.name));
      const camera = sceneCamera(scene());
      expect(camera).not.toEqual(before);
      const { left, top, width, height } = piece(shown.name).style;
      for (const [offset, position, size] of [
        [camera.x, left, width],
        [camera.y, top, height],
      ] as const) {
        const start = offset + Number.parseFloat(position) * camera.scale;
        expect(start).toBeGreaterThanOrEqual(0);
        expect(start + Number.parseFloat(size) * camera.scale).toBeLessThanOrEqual(100);
      }
    },
  );
});

describe("turning and keys", () => {
  it("turns clockwise through four painted views around the same ground", async () => {
    const image = "https://ui0arpl8sm.ufs.sh/f/bed-90.webp";
    const turning = {
      ...bed,
      views: {
        "90": { image, width: 20, groundAnchor: 85 },
        "180": { image: "/bed-180.webp" },
        "270": { image: "/bed-270.webp", width: 21 },
      },
    };
    const { saved } = setup({
      furniture: [turning, armory, kitchen],
      layout: centeredEssentialsLayout,
    });
    fireEvent.click(piece("Bed"));
    for (const [rotation, src] of [
      [1, bunnyImageUrl(image, 400)],
      [2, "/bed-180.webp"],
      [3, "/bed-270.webp"],
      [0, bunnyImageUrl(bed.image, 400)],
    ] as const) {
      press("Turn");
      const shown = piece("Bed").querySelector("img");
      expect(shown?.getAttribute("src")).toBe(src);
      // Every direction is its own painting, never a mirrored one.
      expect(shown?.style.transform).toBe("");
      expect(placementOf(await saved(), "owned-bed").rotation).toBe(rotation);
    }
    const turned = placementOf(await saved(), "owned-bed");
    expect(turned.x).toBeCloseTo(50, 2);
    expect(turned.y).toBeCloseTo(50, 2);
  });

  it("skips directions without art and recovers a direction whose art is gone", async () => {
    const turning = { ...bed, views: { "180": { image: "/bed-180.webp", width: 20 } } };
    const { update, saved } = setup({
      furniture: [turning, armory, kitchen],
      layout: essentialLayout,
    });
    fireEvent.click(piece("Bed"));
    press("Turn");
    expect(placementOf(await saved(), "owned-bed").rotation).toBe(2);
    expect(piece("Bed").querySelector("img")?.getAttribute("src")).toBe(
      "/bed-180.webp",
    );
    update({ furniture: essentialFurniture });
    expect(piece("Bed").querySelector("img")?.getAttribute("src")).toBe(
      bunnyImageUrl(bed.image, 400),
    );
  });

  it("offers no turn for a piece with one view, and says when there is no room to turn", async () => {
    const { view, saved } = setup({
      furniture: [bed, widerWhenTurned(40)],
      layout: [{ id: "stool", ...center }],
    });
    fireEvent.click(card("Bed"));
    expect(button("Turn").disabled).toBe(true);
    fireEvent.click(piece("Stool"));
    press("Turn");
    expect(view.getByRole("alert").textContent).toBe(
      "No room to turn it here. Move something first.",
    );
    expect(placementOf(await saved(), "stool")).toEqual({ id: "stool", ...center });
  });

  it.each([
    { key: "ArrowLeft", x: 48, y: 50 },
    { key: "ArrowUp", x: 50, y: 48 },
    { key: "ArrowDown", x: 50, y: 52 },
    { key: "ArrowRight", x: 52, y: 50 },
  ])("$key moves one step along its own floor axis", async ({ key, x, y }) => {
    const { saved } = setup({
      furniture: essentialFurniture,
      layout: centeredEssentialsLayout,
    });
    fireEvent.keyDown(piece("Bed"), { key });
    const moved = placementOf(await saved(), "owned-bed");
    expect(moved.x).toBeCloseTo(x, 2);
    expect(moved.y).toBeCloseTo(y, 2);
    expect(moved.rotation).toBe(0);
  });

  it("turns with R and lets go with Escape, only while a piece is picked", async () => {
    const turning = { ...stool, views: { "180": { image: "/stool-180.webp" } } };
    const { view, saved } = setup({
      furniture: [turning],
      layout: [{ id: "stool", ...center }],
    });
    fireEvent.keyDown(document.body, { key: "r" });
    expect(isUsedUp("Undo")).toBe(true);
    fireEvent.click(piece("Stool"));
    fireEvent.keyDown(document.body, { key: "r" });
    expect(placementOf(await saved(), "stool").rotation).toBe(2);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(piece("Stool").getAttribute("aria-pressed")).toBe("false");
    expect(view.queryByRole("group", { name: "Furniture controls" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(piece("Stool")).toBeTruthy();
  });

  it("turns once for a held R, so that Undo keeps what was done before", async () => {
    const turning = { ...stool, views: { "180": { image: "/stool-180.webp" } } };
    const { saved } = setup({
      furniture: [turning],
      layout: [{ id: "stool", ...center }],
      homeType: "TOWN_HOUSE",
    });
    const before = await saved();
    press("Walls");
    press("Sage");
    const painted = await saved();
    fireEvent.click(piece("Stool"));
    for (let count = 0; count < 60; count++) {
      const isLeft = fireEvent.keyDown(document.body, { key: "r", repeat: count > 0 });
      // The browser has no use for the key either.
      expect(isLeft).toBe(false);
    }
    expect(placementOf(await saved(), "stool").rotation).toBe(2);
    press("Undo");
    expect(await saved()).toEqual(painted);
    press("Undo");
    expect(await saved()).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
    // Each press of its own still turns.
    for (const rotation of [2, 0] as const) {
      fireEvent.keyDown(document.body, { key: "r" });
      expect(placementOf(await saved(), "stool").rotation).toBe(rotation);
    }
  });

  it("lets only the first press of a held Enter reach the tools", () => {
    setup();
    fireEvent.click(piece("Bed"));
    for (const name of ["Turn", "Put away", "Let go"]) {
      // The browser clicks for every Enter that is not prevented.
      expect(fireEvent.keyDown(button(name), { key: "Enter" })).toBe(true);
      expect(fireEvent.keyDown(button(name), { key: "Enter", repeat: true })).toBe(
        false,
      );
    }
  });

  it.each([
    { way: "the keyboard", detail: 0, target: () => piece("Stool") },
    { way: "a pointer", detail: 1, target: () => card("Stool") },
  ])("after placing a card with $way the focus is where it goes on", (given) => {
    setup({ furniture: [stool], layout: [] });
    card("Stool").focus();
    fireEvent.click(card("Stool"), { detail: given.detail });
    expect(piece("Stool")).toBeTruthy();
    expect(document.activeElement).toBe(given.target());
  });

  it.each(["Delete", "Backspace", "Put away"])(
    "%s puts the picked piece away and hands the focus to its card",
    async (way) => {
      const { view, saved } = setup();
      fireEvent.click(piece("Kitchen"));
      if (way === "Put away") press(way);
      else fireEvent.keyDown(piece("Kitchen"), { key: way });
      expect(view.queryByRole("button", { name: "Move Kitchen" })).toBeNull();
      expect(view.queryByRole("group", { name: "Furniture controls" })).toBeNull();
      expect(document.activeElement).toBe(card("Kitchen"));
      expect((await saved()).placements.map(({ id }) => id)).toEqual([
        "owned-bed",
        "owned-armory",
        "owned-garden",
      ]);
    },
  );
});

describe("changes while a piece is in the hand", () => {
  const start: Partial<Props> = {
    homeType: "TOWN_HOUSE",
    furniture: [rugDefinition, stool],
    layout: [{ id: "owned-rug", x: 40, y: 50, rotation: 0 }],
  };
  const RUG = "Woven Rug";
  const look = () => [
    ...furniturePosition(piece(RUG)),
    piece(RUG).querySelector("img")!.src,
  ];
  const isCarried = () => piece(RUG).className.includes("-translate-y-[7%]");
  const grab = () => firePointerEvent(piece(RUG), "pointerdown", 1, 300, 300);
  const move = (x = 330, y = 320) =>
    firePointerEvent(document.body, "pointermove", 1, x, y);
  const end = (type = "pointerup", x = 360, y = 340) =>
    firePointerEvent(document.body, type, 1, x, y);
  const open = () => {
    const editor = setup(start);
    fitWindow();
    return editor;
  };
  const changes = [
    { change: "a turn", key: "r" },
    { change: "an arrow key", key: "ArrowRight" },
  ];

  it.each(changes)("$change is one step with the drop", ({ key }) => {
    open();
    const before = look();
    grab();
    move();
    fireEvent.keyDown(piece(RUG), { key });
    expect(isCarried()).toBe(true);
    move(360, 340);
    end();
    const dropped = look();
    expect(dropped).not.toEqual(before);
    press("Undo");
    expect(look()).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
    press("Redo");
    expect(look()).toEqual(dropped);
  });

  it.each(changes)("$change goes with a drag that is called off", ({ key }) => {
    open();
    fireEvent.keyDown(piece(RUG), { key: "ArrowUp" });
    press("Undo");
    const before = look();
    grab();
    move();
    fireEvent.keyDown(piece(RUG), { key });
    end("pointercancel");
    expect(look()).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
    // Nothing was changed, so what was undone before can still come back.
    expect(isUsedUp("Redo")).toBe(false);
  });

  it.each(changes)("$change before the first move is a step of its own", ({ key }) => {
    open();
    const before = look();
    grab();
    fireEvent.keyDown(piece(RUG), { key });
    const changed = look();
    expect(changed).not.toEqual(before);
    move();
    end();
    press("Undo");
    expect(look()).toEqual(changed);
    press("Undo");
    expect(look()).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
  });

  it("keeps a name that the grab of a piece ends, whatever becomes of the drag", () => {
    open();
    const before = look();
    fireEvent.click(roomButton());
    fireEvent.change(nameField(), { target: { value: "Dojo" } });
    grab();
    fireEvent.blur(nameField());
    move();
    end("pointercancel");
    expect(look()).toEqual(before);
    expect(room()).toStartWith("Dojo, ");
    grab();
    move();
    end();
    press("Undo");
    expect(look()).toEqual(before);
    expect(room()).toStartWith("Dojo, ");
  });

  it.each([
    { change: "a paint", make: () => press("Rose") },
    { change: "a paint of every room", make: () => press("Use in every room") },
    {
      change: "a piece from its card",
      make: () => {
        press("Furniture");
        press(/^Stool, /);
      },
    },
  ])("$change puts the piece back first and is the only step", async ({ make }) => {
    const { saved } = open();
    press("Walls");
    press("Sage");
    const before = look();
    const painted = await saved();
    grab();
    move();
    make();
    expect(isCarried()).toBe(false);
    end();
    expect(look()).toEqual(before);
    const changed = await saved();
    expect(changed).not.toEqual(painted);
    press("Undo");
    expect(await saved()).toEqual(painted);
  });

  it("paints the room the piece is carried through, and stays there", async () => {
    const { saved } = open();
    press("Show the whole house");
    press("Walls");
    const from = onScreen("TOWN_HOUSE", start.layout![0]!);
    const to = onScreen("TOWN_HOUSE", { ...start.layout![0]!, room: "room-1" });
    firePointerEvent(piece(RUG), "pointerdown", 1, from.x, from.y);
    move(to.x, to.y);
    expect(room()).toStartWith("Room 2, 1 of 50");
    press("Rose");
    expect(room()).toStartWith("Room 2, 0 of 50");
    end("pointerup", to.x, to.y);
    const { placements, styles } = await saved();
    expect(placements).toEqual(start.layout!);
    expect(styles.map((style) => style.room)).toEqual(["room-1"]);
  });

  it("goes on through another room's arrow, as one step", () => {
    open();
    const before = look();
    grab();
    move();
    press("Next room");
    move(340, 330);
    end("pointerup", 340, 330);
    press("Undo");
    expect(look()).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
  });
});

describe("undo and redo", () => {
  const start = {
    homeType: "TOWN_HOUSE" as const,
    furniture: [...essentialFurniture, stool],
    layout: centeredEssentialsLayout,
  };
  it.each([
    {
      change: "a nudge",
      make: () => fireEvent.keyDown(piece("Bed"), { key: "ArrowUp" }),
    },
    { change: "a drag", make: () => drag(piece("Bed"), [100, 100], [120, 100]) },
    { change: "placing", make: () => fireEvent.click(card("Stool")) },
    {
      change: "putting away",
      make: () => {
        fireEvent.click(piece("Bed"));
        press("Put away");
      },
    },
    {
      change: "paint",
      make: () => {
        press("Walls");
        press("Rose");
      },
    },
    {
      change: "a floor",
      make: () => {
        press("Floor");
        press("Oak");
      },
    },
    { change: "a name", make: () => rename("Dojo") },
  ])("takes back $change in one step and brings it back", async ({ make }) => {
    const { saved } = setup(start);
    fitWindow();
    const before = await saved();
    expect([isUsedUp("Undo"), isUsedUp("Redo")]).toEqual([true, true]);
    make();
    const after = await saved();
    expect(after).not.toEqual(before);
    press("Undo");
    expect(await saved()).toEqual(before);
    expect([isUsedUp("Undo"), isUsedUp("Redo")]).toEqual([true, false]);
    press("Redo");
    expect(await saved()).toEqual(after);
    expect([isUsedUp("Undo"), isUsedUp("Redo")]).toEqual([false, true]);
  });

  it.each([
    { modifier: "ctrlKey", keys: "Shift+Z", redo: { key: "Z", shiftKey: true } },
    { modifier: "ctrlKey", keys: "Y", redo: { key: "y" } },
    { modifier: "metaKey", keys: "Shift+Z", redo: { key: "z", shiftKey: true } },
  ])("steps back and forth with $modifier: Z and $keys", async ({ modifier, redo }) => {
    const { saved } = setup(start);
    const steps = [await saved()];
    for (const [name, key] of [
      ["Bed", "ArrowRight"],
      ["Armory", "ArrowDown"],
    ] as const) {
      fireEvent.keyDown(piece(name), { key });
      steps.push(await saved());
    }
    const hold = { [modifier]: true };
    fireEvent.keyDown(document.body, { key: "z", ...hold });
    expect(await saved()).toEqual(steps[1]!);
    fireEvent.keyDown(document.body, { key: "z", ...hold });
    expect(await saved()).toEqual(steps[0]!);
    fireEvent.keyDown(document.body, { ...redo, ...hold });
    expect(await saved()).toEqual(steps[1]!);
    // A new change after going back starts a new branch.
    fireEvent.keyDown(piece("Bed"), { key: "ArrowLeft" });
    expect(isUsedUp("Redo")).toBe(true);
  });

  it("takes back a held arrow key in one step and keeps what was done before", async () => {
    const { saved } = setup(start);
    const before = await saved();
    press("Walls");
    press("Sage");
    const painted = await saved();
    for (let step = 0; step < 60; step++)
      fireEvent.keyDown(piece("Bed"), { key: step % 2 ? "ArrowDown" : "ArrowRight" });
    press("Undo");
    expect(await saved()).toEqual(painted);
    press("Undo");
    expect(await saved()).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
    // Back where it started, a nudged piece leaves nothing to undo.
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    expect(isUsedUp("Undo")).toBe(false);
    fireEvent.keyDown(piece("Bed"), { key: "ArrowLeft" });
    expect(isUsedUp("Undo")).toBe(true);
  });

  it("goes to the room a piece moves to, and stays for a step within a room", () => {
    const layout: HomePlacement[] = [{ id: "stool", ...center }];
    setup({ homeType: "TOWN_HOUSE", furniture: [stool], layout });
    press("Show the whole house");
    fitWindow();
    const whole = sceneCamera(scene());
    const from = onScreen("TOWN_HOUSE", layout[0]!);
    const to = onScreen("TOWN_HOUSE", { ...layout[0]!, room: "room-1" });
    drag(piece("Stool"), [from.x, from.y], [to.x, to.y]);
    expect(room()).toStartWith("Room 2, 1 of 50");
    press("Undo");
    expect(room()).toStartWith("Main room, 1 of 50");
    press("Redo");
    expect(room()).toStartWith("Room 2, 1 of 50");
    // The view on the whole house shows both rooms and stays.
    expect(sceneCamera(scene())).toEqual(whole);
    fireEvent.keyDown(piece("Stool"), { key: "ArrowRight" });
    expect(room()).toStartWith("Room 2, 1 of 50");
    press("Undo");
    expect(room()).toStartWith("Room 2, 1 of 50");
  });

  it.each([
    {
      change: "a piece that was put away",
      make: () => {
        fireEvent.click(piece("Stool"));
        press("Put away");
      },
    },
    { change: "a placed piece", make: () => fireEvent.click(card("Bonsai")) },
    {
      change: "a moved piece",
      make: () => fireEvent.keyDown(piece("Stool"), { key: "ArrowRight" }),
    },
    { change: "a name", make: () => rename("Dojo") },
    {
      change: "a paint",
      make: () => {
        press("Walls");
        press("Rose");
      },
    },
  ])("shows the room of $change after a step from another room", ({ make }) => {
    const bonsai = { ...stool, id: "bonsai", itemId: "bonsai", name: "Bonsai" };
    setup({
      homeType: "TOWN_HOUSE",
      furniture: [stool, bonsai],
      layout: [{ id: "stool", room: "room-1", ...center }],
    });
    press("Next room");
    fitWindow();
    const view = sceneCamera(scene());
    make();
    for (const step of ["Undo", "Redo"]) {
      press("Next room");
      press("Next room");
      expect(room()).toStartWith("Room 4, 0 of 50");
      expect(sceneCamera(scene())).not.toEqual(view);
      press(step);
      expect(room()).toMatch(/^(Room 2|Dojo), /);
      expect(sceneCamera(scene())).toEqual(view);
    }
  });

  it("stays in the open room, wherever the view is, for a paint of every room", () => {
    setup(start);
    press("Walls");
    press("Rose");
    press("Use in every room");
    press("Next room");
    press("Next room");
    press("Zoom in");
    const view = sceneCamera(scene());
    press("Undo");
    expect(room()).toStartWith("Room 3, ");
    expect(sceneCamera(scene())).toEqual(view);
  });

  it("goes back to the open room when the change there is out of sight", () => {
    setup(start);
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    press("Next room");
    const away = sceneCamera(scene());
    // A room is opened by its floor without moving the view.
    fireEvent.click(button("Decorate Main room"));
    expect(sceneCamera(scene())).toEqual(away);
    press("Undo");
    expect(room()).toStartWith("Main room, ");
    const { x, scale } = sceneCamera(scene());
    const shown = x + worldAnchor("TOWN_HOUSE", centeredEssentialsLayout[0]!).x * scale;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(100);
  });

  it("follows a piece back to its room with the tools and the focus on them", async () => {
    const layout: HomePlacement[] = [{ id: "stool", ...center }];
    setup({ homeType: "TOWN_HOUSE", furniture: [stool], layout });
    press("Next room");
    press("Previous room");
    await openMenu(piece("Stool"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Room 3" }));
    expect(room()).toStartWith("Room 3, 1 of 50");
    const putAway = button("Put away");
    act(() => putAway.focus());
    fireEvent.keyDown(putAway, { key: "z", ctrlKey: true });
    expect(room()).toStartWith("Main room, 1 of 50");
    const at = onScreen("TOWN_HOUSE", layout[0]!);
    expect(at.x).toBeGreaterThan(0);
    expect(at.x).toBeLessThan(800);
    expect(document.activeElement).toBe(putAway);
    expect(putAway.isConnected).toBe(true);
  });

  it.each(["its place", "its tools"])(
    "lets go of a piece in a room the step leaves, and takes the focus from %s to the bar",
    (place) => {
      setup({
        ...start,
        layout: [
          ...centeredEssentialsLayout,
          { id: "stool", room: "room-1", ...center },
        ],
      });
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      fireEvent.click(card("Stool"));
      const holder = place === "its place" ? piece("Stool") : button("Put away");
      act(() => holder.focus());
      fireEvent.keyDown(holder, { key: "z", ctrlKey: true });
      expect(room()).toStartWith("Main room, ");
      expect(piece("Stool").getAttribute("aria-pressed")).toBe("false");
      expect(document.activeElement).toBe(roomButton());
    },
  );

  it.each([
    { size: "wide", isRedoShown: true },
    { size: "narrow", isRedoShown: false },
  ])(
    "one Enter too many on Undo does nothing in a $size window",
    async ({ isRedoShown }) => {
      const { saved } = setup(start);
      const before = await saved();
      fireEvent.click(card("Stool"));
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      const after = await saved();
      // A hidden control does not take the focus.
      if (!isRedoShown) button("Redo").focus = () => undefined;
      /** Enter presses whatever has the focus. */
      const pressEnter = (times: number) => {
        for (let count = 0; count < times; count++)
          fireEvent.click(document.activeElement!, { detail: 0 });
      };
      act(() => button("Undo").focus());
      pressEnter(4);
      expect(document.activeElement).toBe(button("Undo"));
      expect([isUsedUp("Undo"), isUsedUp("Redo")]).toEqual([true, false]);
      expect(await saved()).toEqual(before);
      if (!isRedoShown) return;
      act(() => button("Redo").focus());
      pressEnter(4);
      expect(document.activeElement).toBe(button("Redo"));
      expect([isUsedUp("Undo"), isUsedUp("Redo")]).toEqual([false, true]);
      expect(await saved()).toEqual(after);
    },
  );

  it("leaves the focus where it is when the keys use up the last step", () => {
    setup(start);
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    act(() => button("Walls").focus());
    fireEvent.keyDown(button("Walls"), { key: "z", ctrlKey: true });
    fireEvent.keyDown(button("Walls"), { key: "z", ctrlKey: true });
    expect(isUsedUp("Undo")).toBe(true);
    expect(document.activeElement).toBe(button("Walls"));
  });

  it.each(["Undo", "Redo"] as const)(
    "%s with nothing to do gets the focus back after a save that was refused",
    (name) => {
      const { update } = setup(start);
      act(() => button(name).focus());
      update({ isSaving: true });
      // Browsers take the focus from a disabled control.
      expect(button(name).disabled).toBe(true);
      act(() => (document.activeElement as HTMLElement).blur());
      update({ isSaving: false });
      expect(document.activeElement).toBe(button(name));
    },
  );

  it("gives the focus back where the browser takes it as soon as a save disables it", () => {
    const { update } = setup(start);
    act(() => button("Undo").focus());
    // Chrome up to 151 does not wait for the page to be drawn.
    const setAttribute = Element.prototype.setAttribute;
    const early = vi
      .spyOn(HTMLButtonElement.prototype, "setAttribute")
      .mockImplementation(function (this: HTMLButtonElement, name, value) {
        setAttribute.call(this, name, value);
        if (name === "disabled" && document.activeElement === this) this.blur();
      });
    update({ isSaving: true });
    expect(early).toHaveBeenCalledWith("disabled", "");
    expect(document.activeElement).toBe(document.body);
    update({ isSaving: false });
    expect(document.activeElement).toBe(button("Undo"));
  });

  it("leaves the focus alone after a save when the player had left the bar", () => {
    const { update } = setup(start);
    act(() => button("Undo").focus());
    act(() => button("Undo").blur());
    update({ isSaving: true });
    update({ isSaving: false });
    expect(document.activeElement).toBe(document.body);
  });

  it.each(["its place", "its tools"])(
    "a piece that goes with the undone step leaves the focus from %s to its card",
    (place) => {
      setup({ homeType: "TOWN_HOUSE", furniture: [stool], layout: [] });
      fireEvent.click(card("Stool"));
      const holder = place === "its place" ? piece("Stool") : button("Put away");
      act(() => holder.focus());
      fireEvent.keyDown(holder, { key: "z", ctrlKey: true });
      expect(document.activeElement).toBe(card("Stool"));
    },
  );

  it("starts a new step for another piece and after another change", async () => {
    const { saved } = setup(start);
    const steps = [await saved()];
    const change = async (make: () => void) => {
      make();
      steps.push(await saved());
    };
    const nudge = (name: string) => () =>
      fireEvent.keyDown(piece(name), { key: "ArrowDown" });
    await change(nudge("Bed"));
    await change(nudge("Armory"));
    await change(nudge("Bed"));
    await change(() => rename("Dojo"));
    await change(nudge("Bed"));
    for (const expected of steps.slice(0, -1).reverse()) {
      press("Undo");
      expect(await saved()).toEqual(expected);
    }
    expect(isUsedUp("Undo")).toBe(true);
  });
});

describe("the drawer", () => {
  it("lists what can be placed first and filters by where a piece is", () => {
    const { view } = setup({
      furniture: [bed, stool],
      layout: [{ id: "owned-bed", ...center }],
    });
    const names = () =>
      within(drawer())
        .queryAllByRole("button")
        .map((entry) => entry.getAttribute("aria-label"));
    expect(names()).toEqual(["Stool, not placed", "Bed, placed in Main room"]);
    press("Placed 1");
    expect(names()).toEqual(["Bed, placed in Main room"]);
    press("To place 1");
    expect(names()).toEqual(["Stool, not placed"]);
    fireEvent.click(card("Stool"));
    expect(view.getByText("Everything you own is placed.")).toBeTruthy();
    press("All 2");
    expect(names()).toEqual(["Stool, placed in Main room", "Bed, placed in Main room"]);
  });

  it("keeps the order under All while open: arrivals go to the end, opening sorts anew", () => {
    const [table, lamp, chest] = ["Table", "Lamp", "Chest"].map((name) => ({
      ...stool,
      id: name,
      itemId: name,
      name,
    })) as [HomeFurniture, HomeFurniture, HomeFurniture];
    const { update } = setup({
      furniture: [bed, stool, table],
      layout: [{ id: "owned-bed", ...center }],
    });
    const names = () =>
      within(drawer())
        .queryAllByRole("button")
        .map((entry) => entry.getAttribute("aria-label")?.split(",")[0]);
    expect(names()).toEqual(["Stool", "Table", "Bed"]);
    const pressed = card("Stool");
    fireEvent.click(pressed, { detail: 1 });
    expect(piece("Stool")).toBeTruthy();
    expect(names()).toEqual(["Stool", "Table", "Bed"]);
    // A second press at the same spot meets the same card.
    expect(card("Stool")).toBe(pressed);
    fireEvent.click(piece("Bed"));
    press("Put away");
    expect(names()).toEqual(["Stool", "Table", "Bed"]);
    // The inventory lists its rows in an order of its own.
    update({ furniture: [lamp, bed, stool, table] });
    update({ furniture: [chest, lamp, bed, stool, table] });
    expect(names()).toEqual(["Stool", "Table", "Bed", "Lamp", "Chest"]);
    press("To place 4");
    press("All 5");
    press("Walls");
    press("Furniture");
    expect(names()).toEqual(["Stool", "Table", "Bed", "Lamp", "Chest"]);
    press("Cancel");
    clickAfterPause(button("Discard"));
    press("Decorate");
    expect(names()).toEqual(["Chest", "Lamp", "Stool", "Table", "Bed"]);
  });

  it("places a stored replacement and leaves the piece it replaces at hand", async () => {
    const mat = { ...bed, id: "mat", itemId: "sleeping-mat", name: "Sleeping Mat" };
    const { saved } = setup({
      furniture: [bed, mat],
      layout: [{ id: bed.id, ...center }],
    });
    fireEvent.click(piece("Bed"));
    press("Put away");
    fireEvent.click(card("Sleeping Mat"));
    expect((await saved()).placements).toEqual([{ id: "mat", ...center }]);
    expect(card("Bed").getAttribute("aria-label")).toBe("Bed, not placed");
  });

  it("moves copies independently and saves them by their inventory row", async () => {
    const copies = [rugDefinition, { ...rugDefinition, id: "owned-rug-second" }];
    const { saved } = setup({ furniture: copies, layout: [] });
    fireEvent.click(card("Woven Rug 1 of 2"));
    fireEvent.keyDown(piece("Woven Rug"), { key: "ArrowRight" });
    fireEvent.click(card("Woven Rug 2 of 2"));
    press("Turn");
    expect((await saved()).placements).toEqual([
      { id: "owned-rug", x: 52, y: 50, rotation: 0 },
      { id: "owned-rug-second", x: 50, y: 50, rotation: 1 },
    ]);
  });

  it("stops at fifty pieces in a room, says why, and goes on once there is space", async () => {
    const copies = Array.from(
      { length: HOME_FURNITURE_MAX_PLACEMENTS },
      (_, index) => ({
        ...rugDefinition,
        id: `rug-${index}`,
      }),
    );
    const { view, saved } = setup({
      homeType: "TOWN_HOUSE",
      furniture: [...copies, stool],
      layout: copies.map(({ id }) => ({ id, ...center })),
    });
    expect(room()).toBe("Main room, 50 of 50 pieces. Rename this room");
    fireEvent.click(card("Stool"));
    expect(view.getByRole("alert").textContent).toBe(
      "Main room is full. Put something away first.",
    );
    expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
    expect(homeFurnitureSaveInputSchema.safeParse(await saved()).success).toBe(true);

    // The limit is per room.
    press("Next room");
    fireEvent.click(card("Stool"));
    expect(room()).toBe("Room 2, 1 of 50 pieces. Rename this room");
    press("Undo");

    fireEvent.click(card("Woven Rug 2 of 50"));
    press("Put away");
    fireEvent.click(card("Stool"));
    const draft = await saved();
    expect(draft.placements).toHaveLength(50);
    expect(draft.placements.some(({ id }) => id === "rug-1")).toBe(false);
    expect(placementOf(draft, "stool").room).toBeUndefined();
    expect(homeFurnitureSaveInputSchema.safeParse(draft).success).toBe(true);
  });

  it("a drop in a full room says why and leaves the piece where it was", async () => {
    const copies = Array.from(
      { length: HOME_FURNITURE_MAX_PLACEMENTS },
      (_, index) => ({
        ...rugDefinition,
        id: `rug-${index}`,
      }),
    );
    const start: HomePlacement = { id: "stool", room: "room-1", ...center };
    const { view, saved } = setup({
      homeType: "TOWN_HOUSE",
      furniture: [stool, ...copies],
      layout: [start, ...copies.map(({ id }) => ({ id, ...center }))],
    });
    press("Show the whole house");
    fitWindow();
    const from = onScreen("TOWN_HOUSE", start);
    const to = onScreen("TOWN_HOUSE", { id: "stool", ...center });
    drag(piece("Stool"), [from.x, from.y], [to.x, to.y]);
    expect(view.getByRole("alert").textContent).toBe(
      "Main room is full. Put something away first.",
    );
    expect(room()).toStartWith("Room 2, 1 of 50");
    expect(placementOf(await saved(), "stool")).toEqual(start);
  });

  it("says that a piece does not fit, for four seconds, and changes nothing", async () => {
    vi.useFakeTimers();
    const huge = { ...stool, name: "Statue", width: 200 };
    const { view } = setup({ furniture: [huge], layout: [] });
    fireEvent.click(card("Statue"));
    expect(view.getByRole("alert").textContent).toBe(
      "Statue does not fit in this room.",
    );
    expect(view.queryByRole("button", { name: "Move Statue" })).toBeNull();
    expect(isUsedUp("Undo")).toBe(true);
    act(() => vi.advanceTimersByTime(3999));
    expect(view.getByRole("alert")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(view.queryByRole("alert")).toBeNull();
  });
});

describe("a piece without ground", () => {
  const statue = {
    ...stool,
    ...bulky,
    id: "statue",
    itemId: "statue",
    name: "Statue",
  };
  const besideStool = [{ id: "stool", ...center }];
  const tooLarge = "in this room. Try another room.";
  const isBlocked = "there. Move something first.";
  it.each([
    { where: "a tent", homeType: "NONE", width: 200, says: "in this room." },
    { where: "an empty room", width: 200, says: tooLarge },
    { where: "a room with a stool", width: 200, others: besideStool, says: tooLarge },
    {
      where: "a room with a rug",
      width: 200,
      others: [{ id: rugDefinition.id, ...center }],
      says: tooLarge,
    },
    {
      where: "a room with a stool, as a rug",
      width: 200,
      isFloor: true,
      others: besideStool,
      says: tooLarge,
    },
    {
      where: "the garden",
      width: 64,
      others: [gardenPlacement("TOWN_HOUSE")],
      isOutside: true,
      says: tooLarge,
    },
    {
      where: "a room it would fit alone",
      width: 64,
      others: besideStool,
      says: isBlocked,
    },
  ] as {
    where: string;
    homeType?: HomeType;
    width: number;
    isFloor?: boolean;
    others?: HomePlacement[];
    isOutside?: boolean;
    says: string;
  }[])(
    "is told what helps in $where, $width wide",
    ({
      homeType = "TOWN_HOUSE",
      width,
      isFloor = false,
      others = [],
      isOutside,
      says,
    }) => {
      setup({
        homeType,
        furniture: [{ ...statue, width, isFloor }, stool, rugDefinition, garden],
        layout: others,
      });
      if (isOutside) press("Previous room");
      expect(room()).toStartWith(isOutside ? "Garden," : "Main room,");
      fireEvent.click(card("Statue"));
      expect(screen.getByRole("alert").textContent).toBe(`Statue does not fit ${says}`);
    },
  );

  it.each([
    { width: 200, says: tooLarge },
    { width: 64, says: isBlocked },
  ])("is told the same when it is dropped there, $width wide", ({ width, says }) => {
    setup({
      homeType: "TOWN_HOUSE",
      furniture: [{ ...statue, width }, stool],
      layout: besideStool,
    });
    press("Show the whole house");
    fitWindow();
    const to = onScreen("TOWN_HOUSE", besideStool[0]!);
    drag(card("Statue"), [400, 650], [to.x, to.y]);
    expect(screen.getByRole("alert").textContent).toBe(`Statue does not fit ${says}`);
  });

  it.each([
    {
      where: "an empty room",
      width: 200,
      bedRoom: "room-1",
      says: "Try another room.",
    },
    { where: "a room with a bed", width: 200, says: "Try another room." },
    { where: "a room with a bed", width: 64, says: "Move something first." },
  ] as const)(
    "is told what helps a turn in $where, $width wide",
    ({ width, says, ...others }) => {
      setup({
        homeType: "TOWN_HOUSE",
        furniture: [widerWhenTurned(width), bed],
        layout: [
          { id: "stool", x: 50, y: 80, rotation: 0 },
          {
            id: bed.id,
            ...("bedRoom" in others ? { room: others.bedRoom } : {}),
            x: 50,
            y: 20,
            rotation: 0,
          },
        ],
      });
      fireEvent.click(piece("Stool"));
      press("Turn");
      expect(screen.getByRole("alert").textContent).toBe(
        `No room to turn it here. ${says}`,
      );
    },
  );
});

describe("saving a draft", () => {
  it("keeps a refused draft with the revision it began with, and closes after success", async () => {
    const { view, onSave, saved } = setup({ revision: 3 });
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    const moved = furniturePosition(piece("Bed"));
    const refused = await saved();
    expect(refused).toMatchObject({ homeType: "NONE", revision: 3 });
    expect(furniturePosition(piece("Bed"))).toEqual(moved);
    onSave.mockResolvedValue(true);
    expect(await saved()).toEqual(refused);
    await waitFor(() =>
      expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull(),
    );
    expect(view.getByRole("button", { name: "Decorate" })).toBeTruthy();
  });

  it.each([
    { change: "revision", next: { revision: 4 } },
    { change: "home tier", next: { homeType: "PALACE" } },
  ] satisfies { change: string; next: Partial<Props> }[])(
    "blocks a draft whose $change is outdated until the editor is opened again",
    async ({ next }) => {
      const { view, update, onSave, saved } = setup({ revision: 3 });
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      update(next);
      expect(view.getByRole("alert").textContent).toStartWith(
        "Your home changed in the meantime.",
      );
      expect(button(SAVE).disabled).toBe(true);
      fireEvent.click(button(SAVE));
      expect(onSave).not.toHaveBeenCalled();
      const position = furniturePosition(piece("Bed"));
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      expect(furniturePosition(piece("Bed"))).toEqual(position);

      press("Cancel");
      clickAfterPause(button("Discard"));
      press("Decorate");
      expect(view.queryByRole("alert")).toBeNull();
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      expect(await saved()).toMatchObject({ homeType: "NONE", revision: 3, ...next });
    },
  );

  it("locks the editor while a save is under way and keeps what was submitted", async () => {
    const { promise, resolve } = deferred<boolean>();
    const onSave = vi.fn<OnSave>(() => promise);
    const PendingSave = () => {
      const [isSaving, setIsSaving] = useState(false);
      return (
        <HomeScene
          {...sceneProps}
          canDecorate
          isSaving={isSaving}
          onSave={async (draft) => {
            setIsSaving(true);
            const isSaved = await onSave(draft);
            setIsSaving(false);
            return isSaved;
          }}
        />
      );
    };
    render(<PendingSave />);
    press("Decorate");
    fitWindow();
    fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
    const origin = furniturePosition(piece("Bed"));
    drag(piece("Bed"), [100, 100], [120, 120]);
    const submitted = furniturePosition(piece("Bed"));
    expect(submitted).not.toEqual(origin);
    press(SAVE);
    expect(onSave).toHaveBeenCalledTimes(1);
    for (const name of [
      "Move Bed",
      "Turn",
      "Put away",
      "Decorate Main room",
      "Undo",
      "Redo",
      "Cancel",
      "Saving…",
    ])
      expect([name, button(name).disabled]).toEqual([name, true]);
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Delete" });
    drag(piece("Bed"), [100, 100], [160, 160]);
    expect(furniturePosition(piece("Bed"))).toEqual(submitted);

    await act(async () => {
      resolve(false);
      await promise;
    });
    expect(furniturePosition(piece("Bed"))).toEqual(submitted);
    drag(piece("Bed"), [100, 100], [130, 130]);
    expect(furniturePosition(piece("Bed"))).not.toEqual(submitted);
  });

  it.each([
    { refusal: "the draft can be saved again", next: {}, focused: /save layout/i },
    { refusal: "the home changed", next: { revision: 1 }, focused: "Cancel" },
  ] satisfies { refusal: string; next: Partial<Props>; focused: string | RegExp }[])(
    "gives the focus back to the bar after a refused save when $refusal",
    ({ next, focused }) => {
      const { update } = setup();
      fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" });
      button(SAVE).focus();
      update({ isSaving: true });
      // Browsers take the focus from a disabled control.
      act(() => (document.activeElement as HTMLElement).blur());
      expect(document.activeElement).toBe(document.body);
      update({ isSaving: false, ...next });
      expect(document.activeElement).toBe(button(focused));
    },
  );

  it.each([
    { waitingFor: "Saving…", next: { isSaving: true } },
    { waitingFor: "Moving…", next: { isMovingPiece: true } },
  ] satisfies { waitingFor: string; next: Partial<Props> }[])(
    "Done keeps its content, and so its width, while it says $waitingFor",
    ({ waitingFor, next }) => {
      const { update } = setup();
      const done = button(SAVE);
      const label = done.firstElementChild!;
      const content = label.innerHTML;
      expect(done.textContent).toBe("Done");
      expect([done.title, done.childElementCount]).toEqual(["", 1]);
      update(next);
      expect(button(waitingFor)).toBe(done);
      expect(done.title).toBe(waitingFor);
      expect(done.firstElementChild).toBe(label);
      expect(label.innerHTML).toBe(content);
      expect(label.className).toContain("invisible");
      // The wheel lies over the content, so it takes no width of its own.
      expect(done.childElementCount).toBe(2);
      expect(done.lastElementChild!.className).toContain("absolute");
      update({ isSaving: false, isMovingPiece: false });
      expect(button(SAVE)).toBe(done);
      expect(label.className).not.toContain("invisible");
      expect([done.title, done.childElementCount]).toEqual(["", 1]);
    },
  );

  it("leaves the focus where the player went during a save", () => {
    const { update } = setup();
    button(SAVE).focus();
    update({ isSaving: true });
    act(() => button("Walls").focus());
    update({ isSaving: false });
    expect(document.activeElement).toBe(button("Walls"));
  });

  it.each([
    { place: "a field elsewhere on the page", isLeft: true },
    { place: "the editor", isLeft: false },
    { place: "nothing", isLeft: false },
  ])(
    "after a save with the focus on $place, it stays there: $isLeft",
    async ({ place, isLeft }) => {
      const { promise, resolve } = deferred<boolean>();
      const { onSave } = setup();
      onSave.mockReturnValue(promise);
      const chat = document.body.appendChild(document.createElement("input"));
      try {
        press(SAVE);
        if (place === "the editor") act(() => button("Walls").focus());
        else if (isLeft) act(() => chat.focus());
        await act(async () => resolve(true));
        expect(document.activeElement).toBe(isLeft ? chat : button("Decorate"));
      } finally {
        chat.remove();
      }
    },
  );

  it.each(["a field elsewhere", "the scene", "nothing"])(
    "a Decorate button that comes back late leaves the focus on %s",
    (place) => {
      const { view, update } = setup();
      // The home could not be read again after the save.
      update({ canDecorate: false });
      press("Cancel");
      expect(view.queryByRole("button", { name: "Decorate" })).toBeNull();
      const chat = document.body.appendChild(document.createElement("input"));
      try {
        const holder =
          place === "the scene" ? scene() : place === "nothing" ? null : chat;
        act(() => holder?.focus());
        // Whatever else is drawn meanwhile does not decide it.
        update({ sleepStatus: "ASLEEP" });
        update({ canDecorate: true });
        expect(document.activeElement).toBe(holder ?? button("Decorate"));
      } finally {
        chat.remove();
      }
    },
  );

  it("leaves the focus in a field elsewhere when the editor opens late", () => {
    const { update } = setup({ isRefreshingFurniture: true }, { isOpen: false });
    press("Decorate");
    const chat = document.body.appendChild(document.createElement("input"));
    try {
      act(() => chat.focus());
      update({ isRefreshingFurniture: false });
      expect(roomButton()).toBeTruthy();
      expect(document.activeElement).toBe(chat);
    } finally {
      chat.remove();
    }
  });

  it("tells the page of every change of the draft, also by Undo and Redo", () => {
    const onDraftChange = vi.fn();
    setup({ onDraftChange });
    fireEvent.click(piece("Bed"));
    press("Walls");
    press("Original");
    expect(onDraftChange).not.toHaveBeenCalled();
    let changes = 0;
    for (const change of [
      () => fireEvent.keyDown(piece("Bed"), { key: "ArrowRight" }),
      () => press("Undo"),
      () => press("Redo"),
      () => press("Rose"),
      () => rename("Dojo"),
      () => press("Put away"),
    ]) {
      if (++changes === 6) fireEvent.click(piece("Bed"));
      change();
      expect(onDraftChange).toHaveBeenCalledTimes(changes);
    }
  });

  it("lets presses through the message about a failed save", () => {
    const { view } = setup({ furnitureError: "The connection was lost." });
    const { className } = view.getByRole("alert");
    expect(className).toContain("pointer-events-none");
    // A low window has no height for four lines, which would reach behind the bar.
    expect(className).toContain("[@media(max-height:500px)]:max-w-[calc(100%-16px)]");
  });

  it("saves a home whose furniture was all put away", async () => {
    const { saved } = setup();
    press("Show the whole house");
    for (const { name } of starterFurniture) {
      fireEvent.click(piece(name));
      press("Put away");
    }
    expect((await saved()).placements).toEqual([]);
  });

  it("saves an empty home and says where furniture comes from", async () => {
    const { view, saved } = setup({ furniture: [], layout: [] });
    expect(
      view.getByText("Buy furniture in the item shop to furnish your home."),
    ).toBeTruthy();
    expect((await saved()).placements).toEqual([]);
  });
});

describe("furniture that leaves the home while decorating", () => {
  const furniture = [stool, garden];
  const layout: HomePlacement[] = [{ id: "stool", ...center }, gardenPlacement("NONE")];

  it("takes a lost piece out, says so and keeps every other edit", async () => {
    const { view, update, saved } = setup({ furniture, layout });
    fireEvent.keyDown(piece("Garden"), { key: "ArrowRight" });
    const edited = furniturePosition(piece("Garden"));
    // Nothing is judged from an inventory that is still being read.
    update({ furniture: [garden], isRefreshingFurniture: true });
    expect(view.queryByRole("alert")).toBeNull();
    update({ furniture: [garden], isRefreshingFurniture: false });
    expect(view.getByRole("alert").textContent).toBe(
      "A piece is no longer at home and was taken out.",
    );
    expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
    expect(furniturePosition(piece("Garden"))).toEqual(edited);
    expect((await saved()).placements.map(({ id }) => id)).toEqual(["owned-garden"]);
    press("Undo");
    expect(furniturePosition(piece("Garden"))).not.toEqual(edited);
    expect((await saved()).placements.map(({ id }) => id)).toEqual(["owned-garden"]);
    expect(isUsedUp("Undo")).toBe(true);
  });

  it("does not bring a lost piece back from the undo history", async () => {
    const { view, update, saved } = setup({ furniture, layout });
    fireEvent.click(piece("Stool"));
    press("Put away");
    update({ furniture: [garden] });
    press("Undo");
    expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
    expect((await saved()).placements.map(({ id }) => id)).toEqual(["owned-garden"]);
  });

  it("the page takes a piece out in one step that keeps the focus and can be undone", async () => {
    const editorRef = createRef<HomeEditorControls>();
    const { view, saved } = setup({ furniture, layout, editorRef });
    fireEvent.click(piece("Stool"));
    button("Walls").focus();
    act(() => editorRef.current?.remove("stool"));
    expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
    expect(view.queryByRole("group", { name: "Furniture controls" })).toBeNull();
    expect(document.activeElement).toBe(button("Walls"));
    expect((await saved()).placements.map(({ id }) => id)).toEqual(["owned-garden"]);
    press("Undo");
    expect((await saved()).placements.map(({ id }) => id)).toEqual([
      "stool",
      "owned-garden",
    ]);
    expect(isUsedUp("Undo")).toBe(true);
  });

  it("a piece that left the home is no change to ask about", () => {
    const { view, update } = setup({ furniture, layout });
    update({ furniture: [garden] });
    expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
    press("Cancel");
    expect(view.queryByRole("alertdialog")).toBeNull();
    expect(view.getByRole("button", { name: "Decorate" })).toBeTruthy();
  });

  it("asks to open the editor again when the arrangement was saved elsewhere too", () => {
    const { view, update } = setup({ furniture, layout });
    fireEvent.keyDown(piece("Garden"), { key: "ArrowRight" });
    const edited = furniturePosition(piece("Garden"));
    update({ furniture: [garden], layout: layout.slice(1), revision: 1 });
    expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
    expect(furniturePosition(piece("Garden"))).toEqual(edited);
    expect(view.getByRole("alert").textContent).toStartWith(
      "Your home changed in the meantime.",
    );
    expect(button(SAVE).disabled).toBe(true);
    press("Cancel");
    clickAfterPause(button("Discard"));
    press("Decorate");
    expect(view.queryByRole("alert")).toBeNull();
    expect(button(SAVE).disabled).toBe(false);
  });
});

describe("a player who is a guest elsewhere for a moment", () => {
  const furniture = [stool, bed];
  const layout: HomePlacement[] = [
    { id: "stool", room: "room-1", ...center },
    { id: bed.id, ...center },
  ];
  /** What the page knows then: nothing of the home. */
  const away: Partial<Props> = {
    homeType: "NONE",
    isGuest: true,
    furniture: [],
    layout: [],
    revision: 0,
    canDecorate: false,
  };
  it.each(["NONE", "TOWN_HOUSE"] as const)(
    "has the draft and its steps back at home, %s",
    async (homeType) => {
      const atHome = {
        homeType,
        isGuest: false,
        furniture,
        layout: [{ id: "stool", x: 30, y: 70, rotation: 0 as const }, layout[1]!],
        revision: 3,
        canDecorate: true,
      };
      const { view, update, saved } = setup(atHome);
      const before = (await saved()).placements;
      fireEvent.keyDown(piece("Stool"), { key: "ArrowRight" });
      const drafted = (await saved()).placements;
      expect(drafted).not.toEqual(before);
      update(away);
      expect(view.queryByRole("alert")).toBeNull();
      expect(button(SAVE).disabled).toBe(true);
      // Leaving now would drop the changes as well.
      press("Cancel");
      expect(button("Discard")).toBeTruthy();
      press("Keep");
      update(atHome);
      expect(view.queryByRole("alert")).toBeNull();
      expect((await saved()).placements).toEqual(drafted);
      press("Undo");
      expect((await saved()).placements).toEqual(before);
      press("Redo");
      expect((await saved()).placements).toEqual(drafted);
    },
  );

  it("loses a piece that left the home meanwhile once the home is known again", async () => {
    const { view, update, saved } = setup({
      furniture,
      layout,
      homeType: "TOWN_HOUSE",
    });
    update(away);
    update({
      homeType: "TOWN_HOUSE",
      isGuest: false,
      furniture: [bed],
      canDecorate: true,
    });
    expect(view.getByRole("alert").textContent).toBe(
      "A piece is no longer at home and was taken out.",
    );
    expect((await saved()).placements).toEqual([layout[1]!]);
  });

  it("has no piece picked in a room that is no longer the open one", () => {
    const { view, update } = setup({ furniture, layout, homeType: "TOWN_HOUSE" });
    fireEvent.click(piece("Stool"));
    expect(room()).toStartWith("Room 2,");
    update(away);
    update({ homeType: "TOWN_HOUSE", isGuest: false, furniture, canDecorate: true });
    expect(room()).toStartWith("Main room,");
    expect(view.queryByRole("group", { name: "Furniture controls" })).toBeNull();
  });
});

describe("room finishes and names", () => {
  const styles: Style[] = [
    { room: "main", paint: "rose", floor: "terracotta" },
    { room: "room-1", paint: "sage", floor: "slate", name: "Dojo" },
  ];

  it.each([
    { way: "the arrows of the bar", open: () => press("Next room") },
    {
      way: "its floor",
      open: () => fireEvent.click(button("Decorate Room 2"), { detail: 0 }),
    },
    {
      way: "pressing a piece in it",
      open: () => fireEvent.click(piece("Woven Rug"), { detail: 0 }),
    },
    {
      way: "nudging a piece in it",
      open: () => fireEvent.keyDown(piece("Woven Rug"), { key: "ArrowRight" }),
    },
  ])("changes the room opened with $way and no other", async ({ open }) => {
    const { saved } = setup({
      homeType: "TOWN_HOUSE",
      furniture: [...starterFurniture, rugDefinition],
      layout: [
        ...sceneProps.layout,
        { id: rugDefinition.id, room: "room-1", ...center },
      ],
      styles: styles.slice(0, 1),
      revision: 7,
    });
    expect(room()).toBe("Main room, 3 of 50 pieces. Rename this room");
    press("Walls");
    expect(button("Rose").getAttribute("aria-pressed")).toBe("true");
    open();
    expect(room()).toBe("Room 2, 1 of 50 pieces. Rename this room");
    expect(button("Original").getAttribute("aria-pressed")).toBe("true");
    press("Sage");
    press("Floor");
    press("Slate");
    expect(await saved()).toMatchObject({
      revision: 7,
      styles: [styles[0], { room: "room-1", paint: "sage", floor: "slate" }],
    });
  });

  it("opens an empty room by its floor without moving the view or keeping a piece picked", () => {
    const { view } = setup({ homeType: "TOWN_HOUSE" });
    fireEvent.click(piece("Bed"));
    expect(view.getByRole("group", { name: "Furniture controls" })).toBeTruthy();
    const camera = sceneCamera(scene());
    fireEvent.click(button("Decorate Room 2"), { detail: 0 });
    expect(room()).toBe("Room 2, 0 of 50 pieces. Rename this room");
    expect(piece("Bed").getAttribute("aria-pressed")).toBe("false");
    expect(view.queryByRole("group", { name: "Furniture controls" })).toBeNull();
    expect(sceneCamera(scene())).toEqual(camera);
  });

  it("steps through every room in both directions and has no finishes for the garden", () => {
    const { view } = setup({ homeType: "TOWN_HOUSE" });
    press("Previous room");
    expect(room()).toStartWith("Garden");
    for (const tab of ["Walls", "Floor"]) {
      press(tab);
      expect(view.getByText(/The garden has no walls or floor to change/)).toBeTruthy();
      expect(view.queryByRole("button", { name: "Use in every room" })).toBeNull();
      expect(view.queryByRole("button", { name: "Slate" })).toBeNull();
      expect(view.queryByRole("button", { name: "Sage" })).toBeNull();
    }
    press("Next room");
    expect(room()).toStartWith("Main room");
  });

  it("leaves paint out of the save until one is chosen, and again after Original", async () => {
    const { view, saved } = setup({ homeType: "TOWN_HOUSE" });
    const wall = () =>
      view.container
        .querySelector('[data-home-wall-paint="main"] polygon')
        ?.getAttribute("fill");
    press("Floor");
    press("Slate");
    expect((await saved()).styles).toEqual([{ room: "main", floor: "slate" }]);
    expect(wall()).toBeUndefined();
    press("Walls");
    expect(button("Original").getAttribute("aria-pressed")).toBe("true");
    press("Indigo");
    expect((await saved()).styles).toEqual([
      { room: "main", paint: "indigo", floor: "slate" },
    ]);
    expect(wall()).toBe(HOME_WALL_PAINTS.indigo);
    press("Original");
    const draft = await saved();
    expect(draft.styles).toEqual([{ room: "main", floor: "slate" }]);
    expect(homeFurnitureSaveInputSchema.safeParse(draft).success).toBe(true);
    expect(wall()).toBeUndefined();
  });

  it("uses a paint in every room indoors and leaves floors and names alone", async () => {
    const { saved } = setup({ homeType: "TOWN_HOUSE", styles });
    press("Walls");
    press("Use in every room");
    const draft = await saved();
    expect([...draft.styles].sort((a, b) => a.room.localeCompare(b.room))).toEqual([
      { room: "main", paint: "rose", floor: "terracotta" },
      { room: "room-1", paint: "rose", floor: "slate", name: "Dojo" },
      { room: "room-2", paint: "rose", floor: "original" },
      { room: "room-3", paint: "rose", floor: "original" },
      { room: "room-4", paint: "rose", floor: "original" },
    ]);
    press("Undo");
    expect((await saved()).styles).toEqual(styles);
  });

  it("names a room everywhere it is mentioned and saves the name beside its finishes", async () => {
    const { saved } = setup({ homeType: "TOWN_HOUSE", styles });
    rename("  Tea room  ");
    expect(room()).toBe("Tea room, 3 of 50 pieces. Rename this room");
    expect(card("Bed").getAttribute("aria-label")).toBe("Bed, placed in Tea room");
    expect(button("Decorate Tea room")).toBeTruthy();
    expect(button("Decorate Dojo")).toBeTruthy();
    const draft = await saved();
    expect(draft.styles).toContainEqual({ ...styles[0]!, name: "Tea room" });
    expect(draft.styles).toContainEqual(styles[1]!);
  });

  it.each(["", "   ", "\u200b \u200b", "Room 2"])(
    "gives the room its plain name back when %j is entered",
    async (typed) => {
      const { saved } = setup({ homeType: "TOWN_HOUSE", styles });
      press("Next room");
      expect(room()).toStartWith("Dojo");
      rename(typed);
      expect(room()).toStartWith("Room 2");
      expect((await saved()).styles).toContainEqual({
        room: "room-1",
        paint: "sage",
        floor: "slate",
      });
    },
  );

  it("drops characters nobody sees from a name, so the server takes it", async () => {
    const { saved } = setup();
    rename("\u200b Tea\u200b room \u200b");
    const draft = await saved();
    expect(draft.styles).toEqual([
      { room: "main", floor: "original", name: "Tea room" },
    ]);
    expect(homeFurnitureSaveInputSchema.safeParse(draft).success).toBe(true);
    const typed = { ...draft, styles: [{ ...draft.styles[0]!, name: "Tea\u200b" }] };
    expect(homeFurnitureSaveInputSchema.safeParse(typed).success).toBe(false);
  });

  it.each([
    { typed: "👩‍🍳 Kitchen", name: "👩‍🍳 Kitchen" },
    { typed: "👩🏽‍🍳❤️‍🔥", name: "👩🏽‍🍳❤️‍🔥" },
    { typed: "👨‍👩‍👧‍👦 Den", name: "👨‍👩‍👧‍👦 Den" },
    { typed: "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Hall", name: "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Hall" },
    { typed: "Tea\u200d room\u{e0061}", name: "Tea room" },
    { typed: "👩\u200d", name: "👩" },
    { typed: "👩\u200d\u200b🍳", name: "👩🍳" },
  ])("keeps an emoji made of several whole: $typed", async ({ typed, name }) => {
    const { saved } = setup();
    // What the field lets through is what the server takes.
    expect(typed.length).toBeLessThanOrEqual(HOME_ROOM_NAME_MAX_LENGTH);
    rename(typed);
    const draft = await saved();
    expect(draft.styles).toEqual([{ room: "main", floor: "original", name }]);
    expect(homeFurnitureSaveInputSchema.safeParse(draft).success).toBe(true);
  });

  it.each([
    {
      cut: "whole families of seven signs each",
      typed: "👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦",
      name: "👨‍👩‍👧‍👦👨‍👩‍👧‍👦",
    },
    { cut: "nothing of what just fits", typed: "🍳".repeat(20), name: "🍳".repeat(20) },
    { cut: "a plain emoji", typed: `${"a".repeat(20)}🍳`, name: "a".repeat(20) },
    { cut: "a whole flag", typed: `${"a".repeat(19)}🇩🇪`, name: "a".repeat(19) },
    {
      cut: "a whole flag of a region",
      typed: `${"a".repeat(15)}🏴󠁧󠁢󠁥󠁮󠁧󠁿`,
      name: "a".repeat(15),
    },
    {
      cut: "an emoji with its skin",
      typed: `${"a".repeat(19)}👩🏽`,
      name: "a".repeat(19),
    },
    {
      cut: "a letter with its accent",
      typed: `${"a".repeat(19)}e\u0301`,
      name: "a".repeat(19),
    },
    {
      cut: "the space before it",
      typed: `${"a".repeat(18)} 👩🏽‍🍳`,
      name: "a".repeat(18),
    },
  ])(
    "cuts a longer name so that the server takes it: $cut",
    async ({ typed, name }) => {
      const { saved } = setup();
      // A field that counts whole emoji lets more through than the server takes.
      rename(typed);
      const draft = await saved();
      expect(draft.styles).toEqual([{ room: "main", floor: "original", name }]);
      expect(homeFurnitureSaveInputSchema.safeParse(draft).success).toBe(true);
    },
  );

  it("takes no name of characters nobody sees", async () => {
    const { saved } = setup();
    rename("\u200d\u{e0067}\u{e007f}");
    expect((await saved()).styles.map(({ name }) => name)).toEqual([undefined]);
  });

  it.each([
    { key: "Enter", name: "Attic" },
    { key: "Escape", name: "Main room" },
  ])("$key ends naming with the focus back on the room", ({ key, name }) => {
    setup();
    fireEvent.click(roomButton());
    fireEvent.change(nameField(), { target: { value: "Attic" } });
    // Left to the browser, the press would go on to the button that has the focus next.
    expect(fireEvent.keyDown(nameField(), { key })).toBe(false);
    expect(room()).toStartWith(name);
    expect(document.activeElement).toBe(roomButton());
  });

  it.each([
    { ending: "a new name", typed: "Den", name: "Den" },
    { ending: "nothing typed", typed: null, name: "Dojo" },
    { ending: "Escape", typed: "Den", name: "Dojo" },
  ])(
    "after a press on a piece elsewhere, $ending still counts for the room the field was opened for",
    async ({ typed, ending, name }) => {
      const { saved } = setup({ homeType: "TOWN_HOUSE", styles });
      press("Next room");
      fireEvent.click(roomButton());
      if (typed) fireEvent.change(nameField(), { target: { value: typed } });
      // The press opens the piece's room before the field loses the focus.
      firePointerEvent(piece("Bed"), "pointerdown", 1, 100, 100);
      firePointerEvent(document.body, "pointerup", 1, 100, 100);
      if (ending === "Escape") fireEvent.keyDown(nameField(), { key: "Escape" });
      else fireEvent.blur(nameField());
      expect(room()).toStartWith("Main room, 3 of 50");
      expect(button(`Decorate ${name}`)).toBeTruthy();
      expect(isUsedUp("Undo")).toBe(name === "Dojo");
      expect((await saved()).styles).toEqual(
        expect.arrayContaining([styles[0]!, { ...styles[1]!, name }]),
      );
    },
  );

  it("leaves the focus where the player went when they leave the name", () => {
    setup();
    fireEvent.click(roomButton());
    fireEvent.keyDown(nameField(), { key: "Escape" });
    fireEvent.click(roomButton());
    act(() => button("Next room").focus());
    expect(room()).toStartWith("Main room");
    expect(document.activeElement).toBe(button("Next room"));
  });

  it("keeps the arrows in place while a name is typed", () => {
    setup();
    const width = (control: HTMLElement) =>
      control.className.split(" ").find((name) => name.startsWith("w-"));
    const before = width(roomButton());
    expect(before).toBeTruthy();
    fireEvent.click(roomButton());
    expect(width(nameField())).toBe(before);
  });

  it("tells the open room and how full it is to those who cannot see it change", () => {
    const { view } = setup({ homeType: "TOWN_HOUSE" });
    const status = view.getByText("Main room, 3 of 50 pieces");
    expect(status.getAttribute("role")).toBe("status");
    press("Next room");
    // The same element, as screen readers only follow a region that stays.
    expect(status.isConnected).toBe(true);
    expect(status.textContent).toBe("Room 2, 0 of 50 pieces");
  });

  it("says so when a name reaches its limit, only while it is typed", () => {
    const { view } = setup();
    fireEvent.click(roomButton());
    fireEvent.change(nameField(), { target: { value: "a".repeat(19) } });
    expect(view.queryByText("Up to 20 characters.")).toBeNull();
    fireEvent.change(nameField(), { target: { value: "a".repeat(20) } });
    expect(view.getByText("Up to 20 characters.").getAttribute("role")).toBe("status");
    fireEvent.keyDown(nameField(), { key: "Enter" });
    expect(view.queryByText("Up to 20 characters.")).toBeNull();
  });

  it("stops names at twenty characters, as the server does", () => {
    setup();
    fireEvent.click(roomButton());
    const type = (value: string, caret = value.length) => {
      const field = nameField();
      fireEvent.change(field, { target: { value, selectionStart: caret } });
      return [field.value, field.selectionStart];
    };
    const payload = (length: number) => ({
      homeType: "NONE",
      revision: 0,
      placements: [],
      styles: [{ room: "main", floor: "original", name: "a".repeat(length) }],
    });
    expect(type("a".repeat(21))).toEqual(["a".repeat(20), 20]);
    expect(type("🍳".repeat(21))).toEqual(["🍳".repeat(20), 40]);
    // What is too much goes where it was typed.
    expect(type(`aab${"c".repeat(18)}`, 3)).toEqual([`aa${"c".repeat(18)}`, 2]);
    expect(homeFurnitureSaveInputSchema.safeParse(payload(20)).success).toBe(true);
    expect(homeFurnitureSaveInputSchema.safeParse(payload(21)).success).toBe(false);
  });

  it("says so when a name has no room for an emoji of several characters", () => {
    const { view } = setup();
    fireEvent.click(roomButton());
    fireEvent.change(nameField(), { target: { value: `${"a".repeat(15)}👨‍👩‍👧‍👦` } });
    expect(nameField().value).toBe("a".repeat(15));
    view.getByText("Up to 20 characters.");
  });

  it.each([{ isComposing: true }, { keyCode: 229 }])(
    "goes on naming after the key that ends a word being composed: %o",
    (form) => {
      setup();
      fireEvent.click(roomButton());
      for (const key of ["Enter", "Escape"])
        expect(fireEvent.keyDown(nameField(), { key, ...form })).toBe(true);
      expect(document.activeElement).toBe(nameField());
      fireEvent.keyDown(nameField(), { key: "Enter" });
      expect(room()).toStartWith("Main room");
    },
  );

  it("cuts a long text pasted into the name without delay", () => {
    setup();
    fireEvent.click(roomButton());
    const began = performance.now();
    fireEvent.change(nameField(), { target: { value: "a".repeat(50_000) } });
    expect(nameField().value).toBe("a".repeat(20));
    expect(performance.now() - began).toBeLessThan(1000);
  });

  it("does not cut a word while it is composed", () => {
    setup();
    fireEvent.click(roomButton());
    const word = "か".repeat(21);
    fireEvent.input(nameField(), { target: { value: word }, isComposing: true });
    expect(nameField().value).toBe(word);
    fireEvent.compositionEnd(nameField());
    expect(nameField().value).toBe("か".repeat(20));
  });

  it("keeps the old name after Escape, and keys typed into the name out of the room", () => {
    const { view } = setup();
    fireEvent.click(piece("Bed"));
    fireEvent.click(roomButton());
    fireEvent.change(nameField(), { target: { value: "Attic" } });
    for (const key of ["Backspace", "Delete", "r"])
      fireEvent.keyDown(nameField(), { key });
    expect(piece("Bed").getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(nameField(), { key: "Escape" });
    expect(view.queryByRole("textbox", { name: "Room name" })).toBeNull();
    expect(room()).toStartWith("Main room");
    expect(piece("Bed").getAttribute("aria-pressed")).toBe("true");
    expect(isUsedUp("Undo")).toBe(true);
  });
});

describe("looking around while decorating", () => {
  it.each(["pan", "pinch"])(
    "a %s that ends over another floor does not open that room",
    (gesture) => {
      setup({ homeType: "TOWN_HOUSE" });
      fitWindow();
      fireEvent.click(piece("Bed"));
      const before = sceneCamera(scene());
      const floor = button("Decorate Room 2");
      firePointerEvent(floor, "pointerdown", 1, 200, 200);
      if (gesture === "pinch") {
        firePointerEvent(scene(), "pointerdown", 2, 400, 200);
        firePointerEvent(scene(), "pointermove", 2, 500, 200);
        firePointerEvent(scene(), "pointerup", 2, 500, 200);
      } else firePointerEvent(floor, "pointermove", 1, 150, 180);
      firePointerEvent(floor, "pointerup", 1, 150, 180);
      fireEvent.click(floor, { detail: 1 });
      expect(sceneCamera(scene())).not.toEqual(before);
      expect(room()).toStartWith("Main room");
      expect(piece("Bed").getAttribute("aria-pressed")).toBe("true");
      // The next plain press opens it.
      firePointerEvent(floor, "pointerdown", 3, 200, 200);
      firePointerEvent(floor, "pointerup", 3, 200, 200);
      fireEvent.click(floor, { detail: 1 });
      expect(room()).toStartWith("Room 2");
    },
  );

  it("a pinch that starts on a piece zooms and puts the piece back", async () => {
    const { saved } = setup({ homeType: "TOWN_HOUSE" });
    fitWindow();
    const before = furniturePosition(piece("Bed"));
    const { scale } = sceneCamera(scene());
    firePointerEvent(piece("Bed"), "pointerdown", 1, 200, 200);
    firePointerEvent(piece("Bed"), "pointermove", 1, 212, 200);
    expect(furniturePosition(piece("Bed"))).not.toEqual(before);
    firePointerEvent(scene(), "pointerdown", 2, 412, 200);
    // Twice the distance between the fingers is twice the size.
    firePointerEvent(scene(), "pointermove", 2, 612, 200);
    expect(sceneCamera(scene()).scale / scale).toBeCloseTo(2, 3);
    firePointerEvent(piece("Bed"), "pointermove", 1, 220, 200);
    firePointerEvent(scene(), "pointerup", 2, 612, 200);
    firePointerEvent(piece("Bed"), "pointerup", 1, 220, 200);
    fireEvent.click(piece("Bed"), { detail: 1 });
    expect(furniturePosition(piece("Bed"))).toEqual(before);
    expect(room()).toStartWith("Main room");
    expect(isUsedUp("Undo")).toBe(true);
    expect(placementOf(await saved(), "owned-bed").room).toBeUndefined();
  });

  it("the wheel zooms without moving furniture or changing the room", () => {
    setup({ homeType: "TOWN_HOUSE" });
    fitWindow();
    const before = starterFurniture.map(({ name }) => furniturePosition(piece(name)));
    const { scale } = sceneCamera(scene());
    fireEvent.wheel(piece("Bed"), { deltaY: -100, clientX: 400, clientY: 300 });
    expect(sceneCamera(scene()).scale / scale).toBeCloseTo(1.1, 4);
    fireEvent.wheel(button("Decorate Room 2"), { deltaY: 100, clientX: 9, clientY: 9 });
    expect(sceneCamera(scene()).scale / scale).toBeCloseTo(0.99, 4);
    expect(starterFurniture.map(({ name }) => furniturePosition(piece(name)))).toEqual(
      before,
    );
    expect(room()).toStartWith("Main room");
    expect(isUsedUp("Undo")).toBe(true);
  });
});

describe.each([
  { place: "on a page", wrapper: undefined },
  { place: "in a dialog", wrapper: ScreenHost },
])("the editor's keys $place", ({ wrapper }) => {
  const turning = { ...stool, views: { "180": { image: "/stool-180.webp" } } };
  const props = { furniture: [turning], layout: [{ id: "stool", ...center }] };
  const pressKey = (key: string, init: KeyboardEventInit = {}) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
  const question = () => screen.queryByRole("alertdialog");
  const isPicked = () => piece("Stool").getAttribute("aria-pressed") === "true";

  it("turn, undo and put away", () => {
    const { view } = setup(props, { wrapper });
    fireEvent.click(piece("Stool"));
    pressKey("r");
    expect(isUsedUp("Undo")).toBe(false);
    pressKey("z", { ctrlKey: true });
    expect(isUsedUp("Undo")).toBe(true);
    pressKey("Delete");
    expect(view.queryByRole("button", { name: "Move Stool" })).toBeNull();
  });

  it("belong to a dialog or menu over the editor", () => {
    setup(props, { wrapper });
    fireEvent.click(piece("Stool"));
    pressKey("r");
    for (const role of ["dialog", "menu"]) {
      const close = openOverPage(role);
      pressKey("z", { ctrlKey: true });
      pressKey("Delete");
      pressKey("Escape");
      expect(isUsedUp("Undo")).toBe(false);
      expect(isPicked()).toBe(true);
      close();
    }
    pressKey("z", { ctrlKey: true });
    expect(isUsedUp("Undo")).toBe(true);
  });

  it("Escape lets go of the piece, then asks about changes, then keeps them", () => {
    setup(props, { wrapper });
    fireEvent.click(piece("Stool"));
    pressKey("r");
    pressKey("Escape");
    expect(isPicked()).toBe(false);
    expect(question()).toBeNull();
    pressKey("Escape");
    expect(document.activeElement).toBe(button("Keep"));
    pressKey("Escape");
    expect(question()).toBeNull();
    expect(isUsedUp("Undo")).toBe(false);
    expect(onLeaveHost).not.toHaveBeenCalled();
  });

  it("Escape closes the menu of a piece and nothing else", async () => {
    setup(props, { wrapper });
    fireEvent.click(piece("Stool"));
    pressKey("r");
    await openMenu(piece("Stool"));
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(isPicked()).toBe(true);
    pressKey("Escape");
    expect(isPicked()).toBe(false);
    expect(onLeaveHost).not.toHaveBeenCalled();
  });

  it("Escape on the tools hands the focus to their piece", () => {
    setup(props, { wrapper });
    fireEvent.click(piece("Stool"));
    button("Put away").focus();
    pressKey("Escape");
    expect(screen.queryByRole("group", { name: "Furniture controls" })).toBeNull();
    expect(document.activeElement).toBe(piece("Stool"));
    expect(onLeaveHost).not.toHaveBeenCalled();
  });

  it("Escape puts a carried piece back and keeps it picked", () => {
    setup(props, { wrapper });
    fitWindow();
    const before = furniturePosition(piece("Stool"));
    firePointerEvent(piece("Stool"), "pointerdown", 1, 100, 100);
    firePointerEvent(document.body, "pointermove", 1, 130, 110);
    expect(furniturePosition(piece("Stool"))).not.toEqual(before);
    pressKey("Escape");
    expect(furniturePosition(piece("Stool"))).toEqual(before);
    firePointerEvent(document.body, "pointermove", 1, 140, 110);
    firePointerEvent(document.body, "pointerup", 1, 140, 110);
    expect(furniturePosition(piece("Stool"))).toEqual(before);
    expect(isUsedUp("Undo")).toBe(true);
    expect(isPicked()).toBe(true);
    expect(onLeaveHost).not.toHaveBeenCalled();
  });

  it("Escape calls off a card's drag before it asks about changes", () => {
    const mat = { ...stool, id: "mat", itemId: "mat", name: "Mat", width: 200 };
    setup({ ...props, furniture: [turning, mat] }, { wrapper });
    fireEvent.click(piece("Stool"));
    pressKey("r");
    pressKey("Escape");
    fitWindow({ trayTop: 520 });
    // It fits nowhere, so nothing is picked while it is carried.
    firePointerEvent(card("Mat"), "pointerdown", 1, 60, 560);
    firePointerEvent(document.body, "pointermove", 1, 400, 300);
    pressKey("Escape");
    expect(question()).toBeNull();
    firePointerEvent(document.body, "pointerup", 1, 400, 300);
    expect(screen.queryByRole("alert")).toBeNull();
    pressKey("Escape");
    expect(question()).toBeTruthy();
  });

  it("Escape in the room's name only drops the name", () => {
    setup(props, { wrapper });
    fireEvent.click(piece("Stool"));
    fireEvent.click(roomButton());
    fireEvent.change(nameField(), { target: { value: "Attic" } });
    pressKey("Escape");
    expect(room()).toStartWith("Main room");
    expect(isPicked()).toBe(true);
    expect(onLeaveHost).not.toHaveBeenCalled();
  });

  it("Escape waits for the answer to a save, which may give the changes back", () => {
    const { update } = setup(props, { wrapper });
    fireEvent.click(piece("Stool"));
    pressKey("r");
    pressKey("Escape");
    update({ isSaving: true });
    expect(pressKey("Escape")).toBe(false);
    expect(question()).toBeNull();
    expect(onLeaveHost).not.toHaveBeenCalled();
  });

  it("Escape is left to the page with nothing picked or changed", () => {
    setup(props, { wrapper });
    expect(pressKey("Escape")).toBe(!wrapper);
    expect(onLeaveHost).toHaveBeenCalledTimes(wrapper ? 1 : 0);
  });
});

describe("the tools at a picked piece", () => {
  const turning = { ...stool, views: { "180": { image: "/stool-180.webp" } } };
  const props = {
    homeType: "TOWN_HOUSE" as const,
    furniture: [turning],
    layout: [{ id: "stool", ...center }],
  };

  it("stay at their piece as it moves", () => {
    const restore = layWindow(SIZES.desktop);
    try {
      setup(props);
      fireEvent.click(piece("Stool"));
      const { x, scale } = sceneCamera(scene());
      const { left, width } = piece("Stool").style;
      const middle =
        x + (Number.parseFloat(left) + Number.parseFloat(width) / 2) * scale;
      expect(tools().style.left).toStartWith("clamp(135px, ");
      expect(Number(tools().style.left.match(/([\d.]+)%/)![1])).toBeCloseTo(middle, 2);
      expect(toolsBox().bottom).toBeCloseTo(pieceBox("Stool").top - 6, 1);
      const before = tools().style.left;
      fireEvent.keyDown(piece("Stool"), { key: "ArrowRight" });
      expect(tools().style.left).not.toBe(before);
      fireEvent.keyDown(piece("Stool"), { key: "ArrowDown" });
      expect(toolsBox().bottom).toBeCloseTo(pieceBox("Stool").top - 6, 1);
    } finally {
      restore();
    }
  });

  it.each(
    HomeTypes.flatMap((homeType) =>
      (["desktop", "phone"] as const).map((size) => ({ homeType, size })),
    ),
  )("never lie on a piece by the wall in a $homeType on a $size", (entry) => {
    const { homeType, size } = entry;
    const restore = layWindow(SIZES[size]);
    try {
      const [, shelf] = TALL_FURNITURE;
      setup({ homeType, furniture: [shelf], layout: [{ id: shelf.id, ...byTheWall }] });
      fireEvent.click(piece(shelf.name));
      const { top, bottom } = pieceBox(shelf.name);
      const box = toolsBox();
      expect(box.top >= bottom || box.bottom <= top).toBe(true);
      expect(box.top).toBeGreaterThanOrEqual(BAR_BOTTOM);
      expect(box.bottom).toBeLessThanOrEqual(SIZES[size].open);
    } finally {
      restore();
    }
  });

  it.each(
    HomeTypes.flatMap((homeType) =>
      (["tap", "menu", "Undo"] as const).map((how) => ({ homeType, how })),
    ),
  )("leave a piece in reach between bar and drawer: $homeType, $how", async (entry) => {
    const { homeType, how } = entry;
    const { width, height, open } = SIZES.landscape;
    const restore = layWindow(SIZES.landscape);
    try {
      const [, shelf] = TALL_FURNITURE;
      const layout = how === "tap" ? [] : [{ id: shelf.id, ...byTheWall }];
      setup(
        { homeType, furniture: [shelf], layout, owner: undefined },
        { isOpen: how !== "menu" },
      );
      if (how === "menu") {
        await openMenu(button(/^Armory/));
        fireEvent.click(screen.getByRole("menuitem", { name: "Move or turn" }));
      } else if (how === "tap") fireEvent.click(card(shelf.name));
      else {
        fireEvent.click(piece(shelf.name));
        fireEvent.keyDown(piece(shelf.name), { key: "ArrowRight" });
        // The view moves until the bar hides the piece.
        const { bottom } = pieceBox(shelf.name);
        const up = BAR_BOTTOM - 2 - bottom;
        firePointerEvent(scene(), "pointerdown", 1, width / 2, height);
        firePointerEvent(scene(), "pointermove", 1, width / 2, height + up);
        firePointerEvent(scene(), "pointerup", 1, width / 2, height + up);
        expect(pieceBox(shelf.name).bottom).toBeLessThan(BAR_BOTTOM);
        press("Undo");
        fireEvent.click(piece(shelf.name));
      }
      const { top, bottom } = pieceBox(shelf.name);
      expect(top).toBeGreaterThanOrEqual(BAR_BOTTOM - 0.1);
      expect(toolsBox().top).toBeGreaterThan((top + bottom) / 2);
      expect(toolsBox().bottom).toBeLessThanOrEqual(open);
    } finally {
      restore();
    }
  });

  it("keep the view where a picked piece needs it while it is moved sideways", () => {
    const restore = layWindow(SIZES.landscape);
    try {
      // In a tent the wall stands at the painting's upper edge.
      setup({ layout: [{ id: bed.id, ...byTheWall }] });
      fireEvent.click(card("Bed"));
      const { y } = sceneCamera(scene());
      expect(y).toBeGreaterThan(0);
      firePointerEvent(scene(), "pointerdown", 1, 200, 280);
      firePointerEvent(scene(), "pointermove", 1, 180, 280);
      firePointerEvent(scene(), "pointerup", 1, 180, 280);
      expect(sceneCamera(scene()).y).toBeCloseTo(y, 3);
      press("Show the whole house");
      expect(sceneCamera(scene()).y).toBeLessThanOrEqual(0);
    } finally {
      restore();
    }
  });

  it("leave a piece in front of the bar where the window is taller than the painting", () => {
    const { width } = SIZES.tall;
    const restore = layWindow(SIZES.tall);
    try {
      setup({ layout: [{ id: bed.id, ...byTheWall }] });
      const { y: plain } = sceneCamera(scene());
      press("Show the whole house");
      const whole = sceneCamera(scene());
      fireEvent.click(card("Bed"));
      expect(pieceBox("Bed").top).toBeGreaterThanOrEqual(BAR_BOTTOM - 0.1);
      const { y } = sceneCamera(scene());
      expect(y).toBeGreaterThan(plain);
      // Looking around keeps it, and brings the painting back to the middle at most.
      const pan = (dy: number) => {
        firePointerEvent(scene(), "pointerdown", 1, width / 2, 300);
        firePointerEvent(scene(), "pointermove", 1, width / 2, 300 + dy);
        firePointerEvent(scene(), "pointerup", 1, width / 2, 300 + dy);
      };
      pan(200);
      expect(sceneCamera(scene()).y).toBeCloseTo(y, 3);
      pan(-200);
      expect(sceneCamera(scene()).y).toBeCloseTo(plain, 3);
      fireEvent.click(card("Bed"));
      press("Show the whole house");
      expect(sceneCamera(scene())).toEqual(whole);
    } finally {
      restore();
    }
  });

  it("leave no gap between bar and painting in a tall window after zooming in", () => {
    const { width } = SIZES.tall;
    const restore = layWindow(SIZES.tall);
    try {
      setup({ layout: [gardenPlacement("NONE")] });
      fireEvent.click(card("Garden"));
      for (let step = 0; step < 4; step++) press("Zoom in");
      firePointerEvent(scene(), "pointerdown", 1, width / 2, 100);
      firePointerEvent(scene(), "pointermove", 1, width / 2, 700);
      firePointerEvent(scene(), "pointerup", 1, width / 2, 700);
      expect(paintingTop()).toBeLessThanOrEqual(BAR_BOTTOM + 0.1);
    } finally {
      restore();
    }
  });

  it.each([
    { homeType: "NONE", at: 95 },
    { homeType: "MANSION", at: 50 },
    { homeType: "PALACE", at: 50 },
  ] as const)(
    "stay above the drawer in a $homeType after the window changed on another tab",
    ({ homeType, at }) => {
      const { open } = SIZES.phone;
      const { observed, report, restore: restoreObserver } = observeSizes();
      const restore = layWindow({ ...SIZES.phone, openAtWalls: open + 69 });
      try {
        setup({
          homeType,
          furniture: [bed],
          layout: [{ id: bed.id, ...center, y: at }],
        });
        const tray = drawer().parentElement!;
        press("Walls");
        report(tray);
        report(scene());
        const before = sceneCamera(scene());
        press("Furniture");
        report(tray);
        // The drawer covers more or less of the picture, which stays where it is.
        expect(sceneCamera(scene())).toEqual(before);
        fireEvent.click(card("Bed"));
        expect(toolsBox().bottom).toBeLessThanOrEqual(open);
        // The next drawer is a new element.
        press("Cancel");
        expect(observed.has(tray)).toBe(false);
        press("Decorate");
        expect(observed.has(drawer().parentElement!)).toBe(true);
      } finally {
        restore();
        restoreObserver();
      }
    },
  );

  describe("in a phone that is turned", () => {
    const TALL = { width: 412, height: 750, open: 500 };
    const LOW = { width: 915, height: 348, open: 180 };
    const [, , foldingScreen] = TALL_FURNITURE;
    const props = {
      furniture: [foldingScreen],
      layout: [{ id: foldingScreen.id, ...byTheWall }],
    };
    let restores: (() => void)[] = [];
    afterEach(() => {
      for (const restore of restores.reverse()) restore();
      restores = [];
    });
    /** The editor in the upright phone, and a way to give its window another size. */
    const open = (overrides: Partial<Props> = props) => {
      const { report, restore } = observeSizes();
      restores.push(restore, layWindow(TALL));
      setup(overrides);
      return (size: typeof TALL) => {
        restores.push(layWindow(size));
        report(scene());
      };
    };

    it("show the picked piece between bar and drawer, as when it was picked there", () => {
      const resizeTo = open();
      fireEvent.click(card(foldingScreen.name));
      resizeTo(LOW);
      const { top, bottom } = pieceBox(foldingScreen.name);
      expect(top).toBeGreaterThanOrEqual(BAR_BOTTOM - 0.1);
      expect(bottom).toBeLessThanOrEqual(LOW.open);
      const turned = sceneCamera(scene());
      fireEvent.click(card(foldingScreen.name));
      expect(sceneCamera(scene())).toEqual(turned);
    });

    it("show the open room when no piece is picked", () => {
      const resizeTo = open({ ...props, homeType: "TOWN_HOUSE" });
      press("Next room");
      resizeTo(LOW);
      const turned = sceneCamera(scene());
      press("Next room");
      expect(sceneCamera(scene())).not.toEqual(turned);
      press("Previous room");
      expect(sceneCamera(scene())).toEqual(turned);
    });

    it("keep the view when only the height changes", () => {
      const resizeTo = open({ ...props, homeType: "TWO_BED_HOUSE" });
      /** What shows in the middle above the drawer, in percent of the property. */
      const middle = (size: typeof TALL) => {
        const { x, y, scale } = sceneCamera(scene());
        return {
          x: (50 - x) / scale,
          y: (size.open / pixelsPerPercent() / 2 - y) / scale,
        };
      };
      const keyboard = { ...TALL, height: 450, open: 200 };
      const expectKept = () => {
        const { scale } = sceneCamera(scene());
        const before = middle(TALL);
        resizeTo(keyboard);
        const after = middle(keyboard);
        expect(after.x).toBeCloseTo(before.x, 3);
        expect(after.y).toBeCloseTo(before.y, 3);
        expect(sceneCamera(scene()).scale).toBe(scale);
        resizeTo(TALL);
      };
      // Wherever the player, whom nobody sees now, would show in it.
      for (const _room of getHomeRooms("TWO_BED_HOUSE")) {
        press("Next room");
        expectKept();
      }
      press("Zoom in");
      firePointerEvent(scene(), "pointerdown", 1, 200, 300);
      firePointerEvent(scene(), "pointermove", 1, 200, 340);
      firePointerEvent(scene(), "pointerup", 1, 200, 340);
      expectKept();
    });

    it("keep the view while the width differs by less than a pixel, until that adds up", () => {
      const resizeTo = open();
      fireEvent.click(card(foldingScreen.name));
      press("Zoom in");
      const { scale } = sceneCamera(scene());
      for (const less of [0.4, 0, 0.4, 0.8]) {
        resizeTo({ ...TALL, width: TALL.width - less });
        expect(sceneCamera(scene()).scale).toBe(scale);
      }
      resizeTo({ ...TALL, width: TALL.width - 1.2 });
      expect(sceneCamera(scene()).scale).toBeLessThan(scale);
    });

    it.each(["a piece", "the picture"] as const)(
      "stay where they are while %s is in the hand",
      (what) => {
        const resizeTo = open();
        fireEvent.click(card(foldingScreen.name));
        const { scale } = sceneCamera(scene());
        press("Zoom in");
        const zoomed = sceneCamera(scene()).scale;
        expect(zoomed).toBeGreaterThan(scale);
        firePointerEvent(
          what === "a piece" ? card(foldingScreen.name) : scene(),
          "pointerdown",
          1,
          200,
          300,
        );
        resizeTo(LOW);
        expect(sceneCamera(scene()).scale).toBe(zoomed);
      },
    );
  });

  it("a lower drawer moves the picture only with the next framing, a higher one limits at once", () => {
    const { open, width } = SIZES.phone;
    const openAtWalls = open + 69;
    const { report, restore: restoreObserver } = observeSizes();
    const restore = layWindow({ ...SIZES.phone, openAtWalls });
    try {
      const homeType = "TOWN_HOUSE";
      setup({ homeType, furniture: [garden], layout: [gardenPlacement(homeType)] });
      fireEvent.click(card("Garden"));
      const tray = drawer().parentElement!;
      const pan = (dy: number) => {
        firePointerEvent(scene(), "pointerdown", 1, width / 2, 100);
        firePointerEvent(scene(), "pointermove", 1, width / 2, 100 + dy);
        firePointerEvent(scene(), "pointerup", 1, width / 2, 100 + dy);
      };
      const paintingBottom = () => {
        const { scale } = sceneCamera(scene());
        return (
          paintingTop() + HOME_ART_PLANS[homeType].size * scale * pixelsPerPercent()
        );
      };
      for (let step = 0; step < 3; step++) press("Zoom in");
      pan(-900);
      expect(paintingBottom()).toBeCloseTo(open, 1);
      const { y } = sceneCamera(scene());
      press("Walls");
      report(tray);
      pan(-1);
      expect(sceneCamera(scene()).y).toBeCloseTo(y, 3);
      fireEvent.wheel(scene(), { deltaY: -1, clientX: 0, clientY: open });
      expect(paintingBottom()).toBeCloseTo(open, 1);

      press("Next room");
      for (let step = 0; step < 3; step++) press("Zoom in");
      pan(-900);
      expect(paintingBottom()).toBeCloseTo(openAtWalls, 1);
      press("Furniture");
      report(tray);
      pan(-900);
      expect(paintingBottom()).toBeCloseTo(open, 1);
      press("Walls");
      report(tray);
      press("Show the whole house");
      for (let step = 0; step < 3; step++) press("Zoom in");
      pan(-900);
      expect(paintingBottom()).toBeCloseTo(openAtWalls, 1);
      // Another window is framed anew with whatever drawer is open.
      press("Furniture");
      report(tray);
      press("Walls");
      report(tray);
      report(scene());
      pan(-900);
      expect(paintingBottom()).toBeCloseTo(openAtWalls, 1);
    } finally {
      restore();
      restoreObserver();
    }
  });

  it.each(["desktop", "phone", "landscape", "tall"] as const)(
    "the bar does not move the plain view on a %s",
    (size) => {
      const views = [0, BAR_BOTTOM - 8].map((bar) => {
        const restore = layWindow({ ...SIZES[size], bar });
        try {
          setup({ homeType: "TOWN_HOUSE" });
          return sceneCamera(scene());
        } finally {
          restore();
          cleanup();
        }
      });
      expect(views[1]).toEqual(views[0]!);
    },
  );

  it("leave while the piece is carried or out of sight", async () => {
    const { view } = setup(props);
    fitWindow();
    fireEvent.click(piece("Stool"));
    const shown = () => !!view.queryByRole("group", { name: "Furniture controls" });
    expect(shown()).toBe(true);
    firePointerEvent(piece("Stool"), "pointerdown", 1, 100, 100);
    firePointerEvent(piece("Stool"), "pointermove", 1, 110, 100);
    expect(shown()).toBe(false);
    firePointerEvent(piece("Stool"), "pointerup", 1, 110, 100);
    expect(shown()).toBe(true);
    for (let step = 0; step < 6; step++) press("Zoom in");
    firePointerEvent(scene(), "pointerdown", 1, 700, 300);
    firePointerEvent(scene(), "pointermove", 1, 0, 300);
    firePointerEvent(scene(), "pointerup", 1, 0, 300);
    expect(shown()).toBe(false);
    expect(piece("Stool").getAttribute("aria-pressed")).toBe("true");
  });

  it("stay clear of the zoom buttons near the right edge", () => {
    setup(props);
    fitWindow();
    fireEvent.click(piece("Stool"));
    // Tools with a long name reach 125 px from their middle; the zoom column takes 54 px.
    const gap = tools().style.left.match(/100% - (\d+)px/)![1];
    expect(Number(gap)).toBeGreaterThanOrEqual(125 + 54);
  });

  it("answer a press without panning the view or moving the piece", async () => {
    const { view } = setup(props);
    fitWindow();
    fireEvent.click(piece("Stool"));
    const camera = sceneCamera(scene());
    const before = furniturePosition(piece("Stool"));
    for (const name of ["Turn", "Put away", "Let go", "Zoom in", "Zoom out"]) {
      firePointerEvent(button(name), "pointerdown", 1, 400, 300);
      firePointerEvent(button(name), "pointermove", 1, 440, 340);
      firePointerEvent(button(name), "pointerup", 1, 440, 340);
    }
    expect(sceneCamera(scene())).toEqual(camera);
    expect(furniturePosition(piece("Stool"))).toEqual(before);
    press("Let go");
    expect(view.queryByRole("group", { name: "Furniture controls" })).toBeNull();
    expect(document.activeElement).toBe(piece("Stool"));
  });
});

type Props = ComponentProps<typeof HomeScene>;
type OnSave = NonNullable<Props["onSave"]>;
type Draft = Parameters<OnSave>[0];
type Style = Draft["styles"][number];

const SAVE = /save layout/i;

/** Furniture with measured art, standing where its top reaches furthest up a wall. */
const TALL_FURNITURE: [HomeFurniture, HomeFurniture, HomeFurniture] = [
  {
    ...kitchen,
    groundAnchor: 89.0625,
    geometry: {
      aspectRatio: 1.33333333,
      visibleBounds: { x: 12.6302, y: 22.7431, width: 79.1667, height: 66.3194 },
      footprint: { x: 14.2135, y: 54.5764, width: 76, height: 34.4861 },
    },
  },
  {
    ...armory,
    groundAnchor: 95.6597,
    geometry: {
      aspectRatio: 1.33333333,
      visibleBounds: { x: 11.4583, y: 28.4722, width: 77.2135, height: 67.1875 },
      footprint: { x: 12.2305, y: 55.3472, width: 75.6693, height: 40.3125 },
    },
  },
  {
    ...rugDefinition,
    name: "Folding Screen",
    isFloor: false,
    width: 24,
    groundAnchor: 86.4583,
    geometry: {
      aspectRatio: 1.33333333,
      visibleBounds: { x: 5.0781, y: 25.5208, width: 89.974, height: 60.9375 },
      footprint: { x: 6.8776, y: 71.224, width: 86.375, height: 15.2344 },
    },
  },
];

/** A home in the editor; `saved` presses Done and returns what the page would send. */
const setup = (
  props: Partial<Props> = {},
  { isOpen = true, wrapper }: { isOpen?: boolean; wrapper?: typeof ScreenHost } = {},
) => {
  const onSave = vi.fn<OnSave>().mockResolvedValue(false);
  let current: Props = { ...sceneProps, canDecorate: true, onSave, ...props };
  const view = render(<HomeScene {...current} />, { wrapper });
  if (isOpen) press("Decorate");
  return {
    view,
    onSave,
    update: (next: Partial<Props>) => {
      current = { ...current, ...next };
      view.rerender(<HomeScene {...current} />);
    },
    saved: async (): Promise<Draft> => {
      const calls = onSave.mock.calls.length;
      await act(async () => {
        fireEvent.click(button(SAVE));
      });
      expect(onSave).toHaveBeenCalledTimes(calls + 1);
      return onSave.mock.calls[calls]![0];
    },
  };
};

const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
/** Undo and Redo keep the focus when nothing is left to do, so they are never really off. */
const isUsedUp = (name: "Undo" | "Redo") =>
  button(name).getAttribute("aria-disabled") === "true";
const piece = (name: string) => button(`Move ${name}`);
const drawer = () => screen.getByRole("group", { name: "Owned furniture" });
/** A card by the start of its name, which goes on with where the piece is. */
const card = (name: string) =>
  within(drawer()).getByRole("button", {
    name: (label) => label.startsWith(`${name},`),
  });
const scene = () => screen.getByRole("group", { name: "Home scene" });
/** The menu positions itself after it opened, which has to settle too. */
const openMenu = (target: HTMLElement) =>
  act(async () => {
    fireEvent.contextMenu(target, { clientX: 10, clientY: 10 });
  });
const tools = () => screen.getByRole("group", { name: "Furniture controls" });
const roomButton = () => button(/Rename this room$/);
/** The open room and how full it is. */
const room = () => roomButton().getAttribute("aria-label");
const nameField = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Room name" });
const rename = (name: string) => {
  fireEvent.click(roomButton());
  fireEvent.change(nameField(), { target: { value: name } });
  fireEvent.blur(nameField());
};
const placementOf = ({ placements }: Pick<Draft, "placements">, id: string) =>
  placements.find((placement) => placement.id === id)!;

/** Where the editor's bar ends, and what it, the drawer and the window measure in a browser. */
const BAR_BOTTOM = 56;
const SIZES = {
  desktop: { width: 688, height: 608, open: 380 },
  phone: { width: 335, height: 525, open: 225 },
  landscape: { width: 360, height: 294, open: 126 },
  tall: { width: 392, height: 749, open: 499 },
};
/** As far up a room as a piece can stand. */
const byTheWall = { x: 50, y: 15.15, rotation: 0 as const };
/** Give the window, the bar and the drawer a size before the scene measures them. */
const layWindow = ({
  width,
  height,
  open,
  openAtWalls = open,
  bar = BAR_BOTTOM - 8,
}: {
  width: number;
  height: number;
  open: number;
  /** What the lower drawer of paints leaves open. */
  openAtWalls?: number;
  bar?: number;
}) => {
  const heights = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight",
  )!;
  const restoreRect = swapProperty(
    HTMLElement.prototype,
    "getBoundingClientRect",
    () => new DOMRect(0, 0, width, height),
  );
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      if (this.querySelector("[aria-label='Owned furniture']"))
        return height - open - 8;
      if (this.querySelector("[aria-pressed=true]")?.textContent === "Walls")
        return height - openAtWalls - 8;
      return this.querySelector("[data-home-control=room]") ? bar : 0;
    },
  });
  return () => {
    restoreRect();
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", heights);
  };
};
/** Stand in for ResizeObserver: `report` says that an element changed its size. */
const observeSizes = () => {
  const observed = new Map<Element, () => void>();
  class Observer {
    constructor(private readonly report: () => void) {}
    observe = (element: Element) => observed.set(element, this.report);
    unobserve = (element: Element) => observed.delete(element);
    disconnect = () => {
      for (const [element, report] of observed)
        if (report === this.report) observed.delete(element);
    };
  }
  return {
    observed,
    report: (element: Element) => act(() => observed.get(element)?.()),
    restore: swapProperty(globalThis, "ResizeObserver", Observer),
  };
};
/** Pixels of the window `layWindow` made for one percent of the painting's height. */
const pixelsPerPercent = () => {
  const { width } = scene().getBoundingClientRect();
  const { aspectRatio } =
    scene().querySelector<HTMLElement>("[data-home-camera]")!.style;
  return width / Number.parseFloat(aspectRatio) / 100;
};
const paintingTop = () => sceneCamera(scene()).y * pixelsPerPercent();
/** The upper and lower edge of a piece's art in that window. */
const pieceBox = (name: string) => {
  const { y, scale } = sceneCamera(scene());
  const { top, height } = piece(name).style;
  const pixels = pixelsPerPercent();
  const from = (y + Number.parseFloat(top) * scale) * pixels;
  return { top: from, bottom: from + Number.parseFloat(height) * scale * pixels };
};
/** The tools hang on their upper or their lower edge; for fingers they are 52 pixels high. */
const toolsBox = () => {
  const edge = Number.parseFloat(tools().style.top);
  return tools().className.includes("-translate-y-full")
    ? { top: edge - 52, bottom: edge }
    : { top: edge, bottom: edge + 52 };
};

/** jsdom lays nothing out, so the window and the drawer at its bottom get their place here. */
const fitWindow = ({ width = 800, trayTop = 600 } = {}) => {
  scene().getBoundingClientRect = () => new DOMRect(0, 0, width, width * 0.75);
  drawer().parentElement!.getBoundingClientRect = () =>
    new DOMRect(8, trayTop, width - 16, 100);
};
/** The pointer events of one mouse; from the first move on the window hears them. */
const drag = (
  target: HTMLElement,
  from: readonly [number, number],
  to: readonly [number, number],
  ending = "pointerup",
) => {
  firePointerEvent(target, "pointerdown", 1, ...from);
  firePointerEvent(document.body, "pointermove", 1, ...to);
  firePointerEvent(document.body, ending, 1, ...to);
};
/** Window pixels of a point of the property under the current view. */
const toScreen = (point: { x: number; y: number }, width: number, ratio = 4 / 3) => {
  const { x, y, scale } = sceneCamera(scene());
  return {
    x: ((x + point.x * scale) * width) / 100,
    y: ((y + point.y * scale) * width) / ratio / 100,
  };
};
/** Where the point a piece stands on shows in the window. */
const onScreen = (homeType: HomeType, placement: HomePlacement, width = 800) =>
  toScreen(
    worldAnchor(homeType, placement),
    width,
    HOME_ART_PLANS[homeType].aspectRatio,
  );
/** The middle of a piece's art in a window of a 4:3 painting. */
const artOnScreen = (name: string, width = 800) => {
  const { left, top, width: artWidth, height } = piece(name).style;
  return toScreen(
    {
      x: Number.parseFloat(left) + Number.parseFloat(artWidth) / 2,
      y: Number.parseFloat(top) + Number.parseFloat(height) / 2,
    },
    width,
  );
};
