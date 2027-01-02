import { expect, it, vi } from "bun:test";
import {
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import { createWorldPresentation } from "@/libs/rendering/world3d/presentation";

import { swapProperty } from "../../setup/browserGlobals";

const fixture = () => {
  const view = new PerspectiveCamera();
  const scene = new Scene();
  const previous = new WebGLRenderTarget(1, 1);
  let current = previous;
  const targets: WebGLRenderTarget[] = [];
  const render = vi.fn((_object: Scene | Mesh) => targets.push(current));
  const extensions = { has: vi.fn((_name: string) => true) };
  const programs: { getUniforms: () => void }[] = [];
  const compile = vi.fn();
  const presentation = createWorldPresentation({
    compile,
    properties: new WeakMap(),
    info: { programs },
    getContext: () => ({ getInternalformatParameter: () => new Int32Array([4, 2]) }),
    getDrawingBufferSize: (target: Vector2) => target.set(1501, 801),
    getRenderTarget: () => current,
    setRenderTarget: (target: WebGLRenderTarget) => {
      current = target;
    },
    render,
    extensions,
  } as unknown as WebGLRenderer);
  return {
    scene,
    view,
    targets,
    extensions,
    previous,
    current: () => current,
    programs,
    ...presentation,
    compile,
    draw: (enabled: boolean, sunIntensity?: number) =>
      presentation.render(
        scene,
        view,
        enabled ? { bloom: "on", grading: "neutral", antialias: "off" } : undefined,
        sunIntensity,
      ),
    rendererDraw: render,
  };
};

it("draws directly when disabled or floating point color is unavailable", () => {
  const f = fixture();
  f.draw(false);
  expect(f.extensions.has).not.toHaveBeenCalled();
  f.extensions.has.mockReturnValue(false);
  f.draw(true);
  expect(f.targets).toEqual([f.previous, f.previous]);
  f.dispose();
});

it("reuses bounded highlight buffers, then frees them on a preset change", () => {
  const f = fixture();
  f.draw(true);
  expect(f.targets.map((t) => [t.width, t.height])).toEqual([
    [1501, 801],
    [376, 201],
    [188, 101],
    [1, 1],
  ]);
  expect(f.targets[0]?.stencilBuffer).toBe(true);
  const spies = f.targets.slice(0, 3).map((target) => vi.spyOn(target, "dispose"));
  f.draw(true);
  expect(f.targets[0]).toBe(f.targets[4]);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  f.draw(false);
  f.dispose();
  for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
});

it("fades reflected sunlight without rebuilding bloom buffers at dusk", () => {
  const f = fixture();
  const daylight = (intensity?: number) => {
    f.draw(true, intensity);
    const triangle = f.rendererDraw.mock.calls.at(-1)?.[0];
    if (!(triangle instanceof Mesh && triangle.material instanceof ShaderMaterial))
      throw new Error("Missing bloom composite");
    return triangle.material.uniforms.daylight?.value;
  };
  expect(daylight(5)).toBe(1);
  expect(daylight(2.75)).toBeCloseTo(0.5);
  expect(daylight(1.05)).toBe(0);
  expect(daylight()).toBe(0);
  expect(f.targets).toHaveLength(16);
  expect(f.targets[2]).toBe(f.targets[14]);
  f.dispose();
});

it("restores the original target when scene drawing fails", () => {
  const f = fixture();
  f.rendererDraw.mockImplementationOnce(() => {
    throw new Error("draw failed");
  });
  expect(() => f.draw(true)).toThrow("draw failed");
  expect(f.current()).toBe(f.previous);
  f.dispose();
});

it("grades or smooths the scene without allocating highlight passes", () => {
  const f = fixture();
  f.render(f.scene, f.view, { bloom: "off", grading: "cinematic", antialias: "off" });
  expect(f.targets).toHaveLength(2);
  expect(f.targets[0]?.samples).toBe(0);
  const dispose = vi.spyOn(f.targets[0] as WebGLRenderTarget, "dispose");
  f.render(f.scene, f.view, { bloom: "off", grading: "neutral", antialias: "msaa" });
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(f.targets).toHaveLength(4);
  expect(f.targets[2]?.samples).toBe(4);
  f.dispose();
});

it("shares the contact target during dialogue and clears focus for the next view", () => {
  const f = fixture();
  f.scene.userData.characterSunlight = true;
  f.view.userData.portrait = new Vector2(2, 1);
  const settings = { bloom: "off", grading: "cinematic", antialias: "off" } as const;
  f.render(f.scene, f.view, settings, 3, true);
  const triangle = f.rendererDraw.mock.calls.at(-1)?.[0];
  if (!(triangle instanceof Mesh && triangle.material instanceof ShaderMaterial))
    throw new Error("Missing depth composite");
  const focus = triangle.material.uniforms.portrait?.value;
  expect(focus).toEqual(new Vector2(2, 1));
  f.render(f.scene, new PerspectiveCamera(), settings, 3, true);
  expect(focus).toEqual(new Vector2());
  expect(f.targets).toHaveLength(4);
  expect(f.targets[2]).toBe(f.targets[0]);
  f.dispose();
});

it("uses the scene depth for contact shading without adding a pass and releases it on disable", () => {
  const f = fixture();
  const settings = { bloom: "off", grading: "cinematic", antialias: "off" } as const;
  f.render(f.scene, f.view, settings, 0, true);
  expect(f.targets).toHaveLength(2);
  const source = f.targets[0]!;
  expect(source.depthTexture).toBeTruthy();
  const dispose = vi.spyOn(source, "dispose");
  f.render(f.scene, f.view, settings, 0, true);
  expect(f.targets[2]).toBe(source);
  f.render(f.scene, f.view, settings, 0, false);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(f.targets[4]?.depthTexture).toBeFalsy();
  f.dispose();
});

it("keeps synchronous preparation idle and skips retired surfaces", () => {
  const f = fixture(),
    root = new Group(),
    controller = new AbortController();
  const callbacks: IdleRequestCallback[] = [];
  const restore = swapProperty(
    globalThis,
    "requestIdleCallback",
    (callback: IdleRequestCallback) => callbacks.push(callback),
  );
  const step = () =>
    callbacks.shift()?.({ timeRemaining: () => 10, didTimeout: false });
  const first = new Mesh(undefined, new MeshStandardMaterial());
  const second = new Mesh(undefined, new MeshStandardMaterial());
  const detached = new Mesh(undefined, new MeshStandardMaterial());
  root.add(first, detached, second);
  f.scene.add(root);
  f.extensions.has.mockImplementation(
    (name: string) => name !== "KHR_parallel_shader_compile",
  );
  let moving = true;
  try {
    f.draw(true);
    f.prepare(f.scene, f.view, root, controller.signal, () => moving);
    step();
    expect(f.compile).not.toHaveBeenCalled();
    moving = false;
    step();
    expect(f.compile).toHaveBeenCalledTimes(1);
    expect(f.current()).toBe(f.previous);
    detached.removeFromParent();
    step();
    expect(f.compile).toHaveBeenLastCalledWith(first, f.view, f.scene);
    f.prepare(f.scene, f.view, root, controller.signal, () => moving);
    controller.abort();
    step();
    expect(f.compile).toHaveBeenCalledTimes(2);
    expect(callbacks).toHaveLength(0);
  } finally {
    restore();
    f.dispose();
  }
});

it("starts off-camera building shaders during travel without waiting for the GPU", () => {
  const f = fixture();
  const root = new Group();
  const wall = new Mesh(undefined, new MeshStandardMaterial());
  wall.layers.set(WORLD_MODEL_SHADOW_LAYER);
  root.add(wall);
  f.scene.add(root);
  const callbacks: IdleRequestCallback[] = [];
  const restore = swapProperty(
    globalThis,
    "requestIdleCallback",
    (callback: IdleRequestCallback) => callbacks.push(callback),
  );
  const getUniforms = vi.fn();
  f.compile.mockImplementation(() => f.programs.push({ getUniforms }));
  try {
    f.prepare(f.scene, f.view, root, new AbortController().signal, () => true);
    callbacks.shift()?.({ timeRemaining: () => 10, didTimeout: false });
    expect(f.compile).toHaveBeenCalledWith(wall, f.view, f.scene);
    expect(getUniforms).not.toHaveBeenCalled();
    callbacks.shift()?.({ timeRemaining: () => 10, didTimeout: false });
  } finally {
    restore();
    f.dispose();
  }
});
