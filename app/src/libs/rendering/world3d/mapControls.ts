import { MOUSE, TOUCH } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

/** Keep travel and combat on the same ground-plane pan and rotation bindings. */
export const configureMapControls = (controls: OrbitControls) => {
  controls.mouseButtons.LEFT = MOUSE.PAN;
  controls.mouseButtons.RIGHT = MOUSE.ROTATE;
  controls.touches.ONE = TOUCH.PAN;
  controls.touches.TWO = TOUCH.DOLLY_PAN;
  controls.screenSpacePanning = false;
};

// OrbitControls swaps pan and rotation for both the mouse and arrow keys.
const swapsPan = (event: KeyboardEvent | PointerEvent) =>
  event.ctrlKey || event.metaKey || event.shiftKey;

/** Suspend camera follow only for arrow keys that can pan the map. */
export const isMapPanKey = (controls: OrbitControls, event: KeyboardEvent) =>
  controls.enabled &&
  controls.enablePan &&
  !swapsPan(event) &&
  Object.values(controls.keys).includes(event.code);

/** Keep small mouse turns distinct from taps while allowing more finger movement. */
export const mapTapRadius = (mouseLook: boolean) => (mouseLook ? 2 : 6);

/** Track right-button pans without making them eligible for tap selection. */
export const mapPointerStart = (controls: OrbitControls, event: PointerEvent) => {
  const canTap = event.pointerType === "touch" || event.button === 0;
  const rightPan =
    event.button === 2 &&
    (controls.mouseButtons.RIGHT === MOUSE.PAN || swapsPan(event)) &&
    controls.enabled &&
    controls.enablePan;
  if (canTap || rightPan) return { x: event.clientX, y: event.clientY, canTap };
};
