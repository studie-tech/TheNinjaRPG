import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { Color, Group, OrthographicCamera, Raycaster, Scene, Vector3 } from "three";
import { renderingFrames } from "@/libs/rendering/frameLoop";
import { createFarmScene } from "@/libs/rendering/scenes/farm";
import { farmPlotPosition } from "@/libs/rendering/scenes/farmLayout";
import * as crops from "@/libs/rendering/world3d/farmCrops";
import * as overlay from "@/libs/rendering/world3d/farmOverlay";
import * as yard from "@/libs/rendering/world3d/farmYard";
import * as world from "@/libs/rendering/world3d/scene";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";
import type { FarmPlotState, FarmVisualState } from "@/validators/farming";

const original = Object.getOwnPropertyDescriptor(globalThis, "matchMedia"),
  cleanups: (() => void)[] = [];
beforeEach(() =>
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  }),
);
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  if (original) Object.defineProperty(globalThis, "matchMedia", original);
  else Reflect.deleteProperty(globalThis, "matchMedia");
});
const plot = (ready = false): FarmPlotState => ({
  id: "plot",
  slotIndex: 0,
  seedItemId: "seed",
  seedName: "Seed",
  cropName: "Crop",
  cropImage: null,
  plantedAt: new Date(Date.now() - (ready ? 10000 : 1000)),
  finishAt: new Date(Date.now() + (ready ? -1 : 60000)),
  lastWateredAt: null,
  fertilizerApplied: true,
  isReady: ready,
  canWater: true,
  nextWateringAt: null,
  growthProgress: ready ? 1 : 0,
  growthStage: ready ? 4 : 1,
});
const fixture = () => {
  const mount = document.createElement("div"),
    canvas = document.createElement("canvas"),
    owner = new AbortController(),
    callbacks = new Set<(now: number) => void>();
  mount.append(canvas);
  document.body.append(mount);
  cleanups.push(() => {
    owner.abort();
    mount.remove();
  });
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 800, 440),
  );
  let active = true,
    wake = () => {};
  const game = {
    scene: new Scene(),
    camera: new OrthographicCamera(),
    canvas,
    controls: { enabled: true, target: new Vector3() },
    lighting: {
      sun: {
        color: new Color(),
        position: new Vector3(),
        target: { position: new Vector3() },
        intensity: 1,
      },
      ambient: { intensity: 1, color: new Color(), groundColor: new Color() },
    },
    detail: { scenery: "normal" },
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    isActive: () => active,
    renderNow: vi.fn(),
    fit: vi.fn(),
    rayAt: vi.fn(() => new Raycaster(new Vector3(20, 10, 20), new Vector3(0, -1, 0))),
    setShadows: vi.fn(),
    setOnChange: (callback: () => void) => {
      wake = callback;
    },
    dispose: vi.fn(),
  };
  const planted = {
      container: new Group(),
      dispose: vi.fn(),
      sync: vi.fn(),
      render: vi.fn(),
      hit: vi.fn<() => number | undefined>(() => undefined),
      status: () => "unavailable" as const,
    },
    soil = { container: new Group(), dispose: vi.fn(), render: vi.fn() },
    hud = {
      hit: vi.fn<() => number | undefined>(() => undefined),
      render: vi.fn(),
      dispose: vi.fn(),
    };
  vi.spyOn(world, "createWorldScene").mockReturnValue(game as never);
  vi.spyOn(crops, "createFarmCrops").mockReturnValue(planted);
  vi.spyOn(yard, "createFarmYard").mockResolvedValue(soil);
  vi.spyOn(overlay, "createFarmOverlay").mockReturnValue(hud);
  vi.spyOn(renderingFrames, "subscribe").mockImplementation((callback) => {
    callbacks.add(callback);
    return () => {
      callbacks.delete(callback);
    };
  });
  const options = {
    mount,
    signal: owner.signal,
    initialState: { totalPlots: 6, plots: [plot()] } as FarmVisualState,
    getTimeDiff: () => 0,
    showDayNight: () => false,
    onPlotClick: vi.fn(),
    onFieldClick: vi.fn(),
    onError: vi.fn(),
  };
  return {
    options,
    game,
    planted,
    soil,
    hud,
    callbacks,
    owner,
    activate: (value: boolean) => {
      active = value;
      wake();
    },
    frame: (time: number) => {
      for (const callback of [...callbacks]) callback(time);
    },
  };
};

describe("native demand-rendered farm", () => {
  it("keeps the beds selectable with repeated day/night toggles and no sunlight", async () => {
    const f = fixture();
    f.options.showDayNight = () => true;
    f.options.getTimeDiff = () => Date.now() - 1_350_000;
    f.game.visualEffects.dayNight = true;
    const scene = await createFarmScene(f.options);
    cleanups.push(scene.dispose);
    const { ambient, sun } = f.game.lighting;
    expect(ambient.color.b).toBeGreaterThan(ambient.color.r);
    const night = ambient.intensity;
    f.game.visualEffects.dayNight = false;
    f.game.visualEffects.sunlight = false;
    f.activate(true);
    expect(ambient.intensity).toBeGreaterThan(night);
    expect(sun.intensity).toBe(0);
    expect(f.game.setShadows).toHaveBeenLastCalledWith(false);
    const at = farmPlotPosition(2, 6);
    f.game.rayAt.mockReturnValue(
      new Raycaster(new Vector3(at.x, 10, at.y), new Vector3(0, -1, 0)),
    );
    f.game.canvas.dispatchEvent(new window.MouseEvent("pointerdown", { button: 0 }));
    expect(f.options.onPlotClick).toHaveBeenCalledWith(2);
  });
  it("keeps growing fields asleep and every soil bed selectable without crop artwork", async () => {
    const f = fixture(),
      scene = await createFarmScene(f.options);
    cleanups.push(scene.dispose);
    expect(f.callbacks.size).toBe(0);
    expect(f.game.renderNow).toHaveBeenCalled();
    expect(f.game.canvas.style.touchAction).toBe("auto");
    for (let slot = 0; slot < 6; slot++) {
      const at = farmPlotPosition(slot, 6);
      f.game.rayAt.mockReturnValue(
        new Raycaster(new Vector3(at.x, 10, at.y), new Vector3(0, -1, 0)),
      );
      f.game.canvas.dispatchEvent(new window.MouseEvent("pointerdown", { button: 0 }));
    }
    expect(f.options.onPlotClick.mock.calls.map(([slot]) => slot)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(f.options.onError).not.toHaveBeenCalled();
    f.game.rayAt.mockReturnValue(
      new Raycaster(new Vector3(20, 10, 20), new Vector3(0, -1, 0)),
    );
    f.game.canvas.dispatchEvent(new window.MouseEvent("pointerdown", { button: 0 }));
    expect(f.options.onFieldClick).toHaveBeenCalledTimes(1);
  });
  it("selects the marked bed when a nearby canopy overlaps its harvest icon", async () => {
    const f = fixture(),
      scene = await createFarmScene(f.options);
    cleanups.push(scene.dispose);
    f.hud.hit.mockReturnValueOnce(0);
    f.planted.hit.mockReturnValue(5);
    f.game.canvas.dispatchEvent(new window.MouseEvent("pointerdown", { button: 0 }));
    expect(f.options.onPlotClick).toHaveBeenLastCalledWith(0);
    f.game.canvas.dispatchEvent(new window.MouseEvent("pointerdown", { button: 0 }));
    expect(f.options.onPlotClick).toHaveBeenLastCalledWith(5);
  });
  it("prioritises a canopy hit and resamples server timing, updates and expansion", async () => {
    const f = fixture(),
      scene = await createFarmScene(f.options);
    cleanups.push(scene.dispose);
    f.planted.hit.mockReturnValue(4);
    f.game.canvas.dispatchEvent(new window.MouseEvent("pointerdown", { button: 0 }));
    expect(f.options.onPlotClick).toHaveBeenCalledWith(4);
    scene.updateState({ totalPlots: 6, plots: [plot(true)], selectedPlotIndex: 4 });
    expect(f.callbacks.size).toBe(1);
    const rendered = f.planted.render.mock.calls.at(
      -1,
    )?.[0] as unknown as FarmPlotState[];
    expect(rendered[0]?.isReady).toBe(true);
    scene.updateState({ totalPlots: 7, plots: [] });
    scene.expandGrid(7, 6);
    expect(f.game.fit).toHaveBeenCalledTimes(2);
    scene.updateState({ totalPlots: 7, plots: [] });
    scene.playEffect(6, "water");
    expect(f.callbacks.size).toBe(1);
    f.frame(performance.now() + 1000);
    expect(f.callbacks.size).toBe(0);
  });
  it("suspends hidden animation, resumes current state and releases all resources once", async () => {
    const f = fixture(),
      scene = await createFarmScene({
        ...f.options,
        initialState: { totalPlots: 6, plots: [plot(true)] },
      });
    expect(f.callbacks.size).toBe(1);
    f.activate(false);
    expect(f.callbacks.size).toBe(0);
    f.activate(true);
    expect(f.callbacks.size).toBe(1);
    f.owner.abort();
    scene.dispose();
    expect(f.callbacks.size).toBe(0);
    for (const resource of [f.planted, f.soil, f.hud, f.game])
      expect(resource.dispose).toHaveBeenCalledTimes(1);
  });
  it("fails a missing yard prerequisite and cancels all acquired resources", async () => {
    const f = fixture(),
      failure = new Error("yard unavailable");
    vi.spyOn(yard, "createFarmYard").mockRejectedValue(failure);
    await expect(createFarmScene(f.options)).rejects.toBe(failure);
    expect(f.game.dispose).toHaveBeenCalledTimes(1);
    expect(f.planted.dispose).toHaveBeenCalledTimes(1);
  });
  it("honours reduced animations while keeping a static ready indicator", async () => {
    const f = fixture();
    f.game.visualEffects.spriteAnimations = false;
    const scene = await createFarmScene({
      ...f.options,
      initialState: { totalPlots: 6, plots: [plot(true)] },
    });
    cleanups.push(scene.dispose);
    expect(f.callbacks.size).toBe(0);
    scene.playEffect(0, "harvest");
    expect(f.callbacks.size).toBe(0);
  });
});
