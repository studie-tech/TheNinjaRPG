import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { TravelStick } from "@/layout/map/TravelControls";
import { createSectorWalker } from "@/libs/rendering/world3d/exploration";
import { isTravelKeyBlocked } from "@/libs/travel";

afterEach(cleanup);

it.each(["mouse", "touch"])(
  "walks on the first held %s press without a drag",
  (pointerType) => {
    const walker = createSectorWalker({}, vi.fn());
    const snapshot = {
      sector: 1,
      col: 4,
      row: 4,
      nav: null,
      enabled: true,
      thirdPerson: true,
    };
    const view = render(
      <div onFocus={walker.stop}>
        <TravelStick steer={walker.steer} />
        <button type="button">Menu</button>
      </div>,
    );
    const stick = view.getByRole("button", { name: "Drag to walk" });
    stick.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    let captured: number | undefined;
    stick.setPointerCapture = (id) => {
      captured = id;
    };
    stick.hasPointerCapture = (id) => id === captured;
    fireEvent.pointerDown(stick, {
      pointerType,
      pointerId: 1,
      isPrimary: true,
      clientX: 50,
      clientY: 5,
    });
    // jsdom omits the browser's default mouse focus after pointerdown.
    if (pointerType === "mouse") stick.focus();
    walker.update(snapshot, 100, 0.1, 0);
    const position = walker.point()!.z;
    expect(position).toBeLessThan(0);

    const blocksJump = () =>
      isTravelKeyBlocked({ key: " ", target: document.activeElement } as KeyboardEvent);
    expect(document.activeElement).toBe(stick);
    expect(blocksJump()).toBe(false);
    view.getByRole("button", { name: "Menu" }).focus();
    expect(blocksJump()).toBe(true);
    walker.update(snapshot, 200, 0.1, 0);
    expect(walker.point()!.z).toBe(position);
  },
);

it("reserves the action stack clearance only while Jump is available", () => {
  const view = render(<TravelStick steer={vi.fn()} />);
  const controls = "[data-sector-touch-controls]";
  expect(view.container.querySelector(controls)).toBeNull();
  view.rerender(<TravelStick steer={vi.fn()} jump={vi.fn()} />);
  const jump = view.getByRole("button", { name: "Jump or double jump" });
  expect(jump.closest(controls)).not.toBeNull();
});

it("accepts a second finger for jumping while steering", () => {
  const jump = vi.fn();
  const view = render(<TravelStick steer={vi.fn()} jump={jump} />);
  const button = view.getByRole("button", { name: "Jump or double jump" });
  fireEvent.pointerDown(button, {
    pointerId: 2,
    isPrimary: false,
    pointerType: "touch",
  });
  fireEvent.click(button, { detail: 1 });
  expect(jump).toHaveBeenCalledTimes(1);
});

it("steers with a second thumb and ignores unrelated touches until capture ends", () => {
  const steer = vi.fn();
  const view = render(<TravelStick steer={steer} jump={vi.fn()} />);
  const stick = view.getByRole("button", { name: "Drag to walk" });
  stick.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  stick.setPointerCapture = vi.fn();
  // Touches implicitly capture their target even when the stick ignores them.
  stick.hasPointerCapture = () => true;
  const thumb = {
    pointerType: "touch",
    isPrimary: false,
    pointerId: 2,
    clientX: 50,
    clientY: 0,
  };
  const other = { ...thumb, pointerId: 3, clientY: 100 };
  fireEvent.pointerDown(stick, thumb);
  expect(steer).toHaveBeenLastCalledWith({ x: 0, z: -1 });
  fireEvent.pointerDown(stick, other);
  fireEvent.pointerMove(stick, other);
  fireEvent.lostPointerCapture(stick, other);
  expect(steer).toHaveBeenCalledTimes(1);
  fireEvent.pointerMove(stick, { ...thumb, clientY: 100 });
  expect(steer).toHaveBeenLastCalledWith({ x: 0, z: 1 });
  fireEvent.lostPointerCapture(stick, thumb);
  expect(steer).toHaveBeenLastCalledWith({ x: 0, z: 0 });
  fireEvent.pointerDown(stick, other);
  expect(steer).toHaveBeenLastCalledWith({ x: 0, z: 1 });
});
