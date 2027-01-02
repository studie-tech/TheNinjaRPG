import { afterEach, expect, it, vi } from "bun:test";
import { InstancedMesh, Vector3 } from "three";
import {
  ID_SFX_HIT,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
} from "@/drizzle/constants";
import type { ReturnedUserState } from "@/libs/combat/types";
import {
  TRANSFORMATION_CLIP_MS,
  TRANSFORMATION_TIERS,
} from "@/libs/rendering/combatTransformation";
import { createWorldCombatTransformation } from "@/libs/rendering/world3d/combatTransformation";
import { makeBattleUser } from "../../setup/combat";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const viewport = { width: 820, height: 354 };
const fixture = () => {
  const controller = new AbortController(),
    overlay = document.createElement("div"),
    ground = new Vector3(3, 2, 4),
    sounds = vi.fn(),
    transform = vi.fn();
  const effect = createWorldCombatTransformation({
    overlay,
    signal: controller.signal,
    position: () => ground,
    transform,
    sounds,
  });
  cleanups.push(() => controller.abort());
  const form = (tier: number) =>
    ({
      ...makeBattleUser("new"),
      transformation: {
        id: "arrival",
        fromUserId: "old",
        tier,
        color: 0x3466bb,
        glow: 0x99ccff,
        announce: "<New form>",
      },
    }) as unknown as ReturnedUserState;
  return { controller, overlay, ground, sounds, transform, effect, form };
};

it("keeps every tier bounded, anchored in physical space and deterministic on a recorded sample", () => {
  const f = fixture();
  for (const tier of [1, 2, 3, 4]) {
    const form = f.form(tier);
    f.effect.start(form, 100);
    f.effect.animate(700, viewport);
    const meshes = f.effect.container.children.filter(
      (node) => node instanceof InstancedMesh,
    );
    expect(meshes).toHaveLength(2);
    const sparks = meshes.find(
      (mesh) => mesh.count === TRANSFORMATION_TIERS[tier]!.sparks,
    )!;
    const first = Array.from(sparks.instanceMatrix.array);
    f.effect.animate(700, viewport);
    expect(Array.from(sparks.instanceMatrix.array)).toEqual(first);
    expect(sparks.count).toBeLessThanOrEqual(120);
    expect(f.effect.container.position.toArray()).toEqual([3, 2, 4]);
    expect(f.overlay.textContent).toBe("<New form>");
    expect(f.overlay.querySelector("img")).toBeNull();
    expect(f.transform).toHaveBeenLastCalledWith("new", "old");
    f.effect.animate(
      100 + TRANSFORMATION_CLIP_MS + TRANSFORMATION_TIERS[tier]!.hold,
      viewport,
    );
    expect(f.effect.isPlaying()).toBe(false);
    expect(f.effect.container.visible).toBe(false);
    expect(f.effect.shake).toEqual({ x: 0, y: 0 });
  }
});

it("plays the surge and landing once, keeps the banner readable and releases owned resources on abort", () => {
  const f = fixture();
  f.effect.start(f.form(4), 0);
  f.effect.animate(1400, viewport);
  f.effect.animate(2300, viewport);
  f.effect.animate(2400, viewport);
  expect(f.sounds.mock.calls).toEqual([
    [ID_SFX_TRANSFORMATION_SURGE, 1],
    [ID_SFX_TRANSFORMATION_SURGE, 1],
    [ID_SFX_TRANSFORMATION_BURST, 1],
    [ID_SFX_HIT, 0.45],
  ]);
  f.ground.set(100, 100, 100);
  f.effect.animate(2500, viewport);
  expect(f.effect.container.position.toArray()).toEqual([3, 2, 4]);
  const owned = f.effect.container.children[0]!,
    geometry = "geometry" in owned ? owned.geometry : undefined;
  const dispose = vi.spyOn(geometry as { dispose: () => void }, "dispose");
  f.controller.abort();
  f.effect.dispose();
  expect(f.overlay.childElementCount).toBe(0);
  expect(f.effect.isPlaying()).toBe(false);
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("fits the transformation title between the replay controls and fighters, including its entrance", () => {
  const { effect, overlay, form } = fixture();
  const banner = overlay.firstElementChild?.lastElementChild;
  if (!(banner instanceof HTMLElement))
    throw new Error("Missing transformation banner");
  const measure = vi.fn(() => 44);
  Object.defineProperty(banner, "offsetHeight", { get: measure });
  effect.start(form(4), 0);
  const fighters = [{ top: 54, bottom: 146 }];
  effect.animate(2000, viewport, 36, fighters);
  expect(measure).not.toHaveBeenCalled();
  effect.animate(2240, viewport, 36, fighters, 54);
  const y = parseFloat(banner.style.top);
  expect(y - 4).toBeGreaterThan(146);
  expect(y + 44 * 1.08).toBeLessThanOrEqual(viewport.height - 54);
  effect.animate(2550, viewport, 36, fighters, 54);
  expect(parseFloat(banner.style.top)).toBe(y);
  expect(measure).toHaveBeenCalledTimes(1);
  effect.animate(2600, { width: 340, height: 220 }, 32, [{ top: 105, bottom: 210 }]);
  expect(measure).toHaveBeenCalledTimes(2);
  expect(banner.style.fontSize).toBe("17px");
  expect(parseFloat(banner.style.top)).toBeGreaterThanOrEqual(32);
  expect(parseFloat(banner.style.top) + 48).toBeLessThan(105);
});

it.each([46, 92])(
  "fits a %ipx transformation title above the replay dock as team cards expand",
  (height) => {
    const { effect, overlay, form } = fixture();
    const banner = overlay.firstElementChild?.lastElementChild;
    if (!(banner instanceof HTMLElement))
      throw new Error("Missing transformation banner");
    const measure = vi.fn(() => height);
    Object.defineProperty(banner, "offsetHeight", { get: measure });
    const field = { width: 844, height: 320 };
    const scale = () => Number(banner.style.transform.match(/scale\((.+)\)/)?.[1]);
    effect.start(form(2), 0);
    effect.animate(TRANSFORMATION_CLIP_MS + 1, field, 160, [], 126);
    const center = parseFloat(banner.style.top) + height / 2;
    const entrance = scale();
    expect(center - (height * entrance) / 2).toBeGreaterThanOrEqual(160);
    expect(center + (height * entrance) / 2).toBeLessThanOrEqual(194);
    effect.animate(TRANSFORMATION_CLIP_MS + 300, field, 160, [], 126);
    expect(scale()).toBeGreaterThan(0);
    expect(scale()).toBeLessThan(entrance);
    expect(parseFloat(banner.style.top) + height / 2).toBe(center);
    effect.animate(TRANSFORMATION_CLIP_MS + 400, field, 56, [], 126);
    expect(scale()).toBe(1);
    expect(measure).toHaveBeenCalledTimes(1);
  },
);
