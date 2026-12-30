import { afterEach, beforeEach, expect, it } from "bun:test";
import { placeFollower } from "@/layout/DragFollower";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";

let restores: (() => void)[];
beforeEach(() => {
  installBrowserGlobals({});
  restores = [
    swapProperty(window, "innerWidth", 1383),
    swapProperty(window, "innerHeight", 900),
    swapProperty(HTMLElement.prototype, "offsetHeight", 160),
    swapProperty(HTMLElement.prototype, "offsetWidth", 180),
  ];
});
afterEach(() => {
  for (const restore of restores.reverse()) restore();
  document.body.replaceChildren();
  restoreBrowserGlobals();
});

/** How far from the top the follower stands for a pointer at `y`. */
const topAt = (y: number, layer: HTMLElement) => {
  const follower = layer.appendChild(document.createElement("div"));
  placeFollower(follower, { x: 600, y });
  return Number(/, (-?\d+)px, 0/.exec(follower.style.transform)?.[1]);
};

it("stands below the pointer while there is room, else above it", () => {
  expect(topAt(670, document.body)).toBeGreaterThan(670);
  expect(topAt(800, document.body)).toBeLessThan(800 - 160);
});

it("keeps to a layer between two bars and counts from its corner", () => {
  const layer = document.body.appendChild(document.createElement("div"));
  layer.getBoundingClientRect = () =>
    ({ left: 0, top: 57, right: 1383, bottom: 840 }) as DOMRect;
  expect(topAt(640, layer) + 57).toBeGreaterThan(640);
  expect(topAt(640, layer) + 57 + 160).toBeLessThan(840);
  expect(topAt(670, layer) + 57 + 160).toBeLessThan(670);
});
