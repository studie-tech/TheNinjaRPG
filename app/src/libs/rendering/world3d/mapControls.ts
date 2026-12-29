import type { Vector3Like } from "three";
import { MOUSE, TOUCH, Vector3 } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

/** Keep travel and combat on the same ground-plane pan and rotation bindings. */
export const configureMapControls = (controls: OrbitControls) => {
  controls.mouseButtons.LEFT = MOUSE.PAN;
  controls.mouseButtons.RIGHT = MOUSE.ROTATE;
  controls.touches.ONE = TOUCH.PAN;
  controls.touches.TWO = TOUCH.DOLLY_PAN;
  controls.screenSpacePanning = false;
};

/** Keep both figures visible on the lesson map when a roof blocks the current view.
 * Orthographic sight lines are parallel. Try neighbouring headings at the same tilt
 * and keep the original view if none clears both figures. */
export function clearMapSightLine(
  controls: Pick<OrbitControls, "object" | "target">,
  player: Vector3Like,
  speaker: Vector3Like,
  clearance: (target: Vector3, eye: Vector3) => number,
) {
  const { object, target } = controls;
  const offset = object.position.clone().sub(target);
  const from = new Vector3();
  const eye = new Vector3();
  const direction = new Vector3();
  const visible = (foot: Vector3Like) => {
    from.copy(foot).y += 0.9;
    return clearance(from, eye.copy(from).add(direction)) === 1;
  };
  for (const step of [0, 1, -1, 2, -2, 3]) {
    direction.copy(offset).applyAxisAngle(object.up, (step * Math.PI) / 3);
    if (!visible(player) || !visible(speaker)) continue;
    if (step) object.position.copy(target).add(direction);
    break;
  }
}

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
