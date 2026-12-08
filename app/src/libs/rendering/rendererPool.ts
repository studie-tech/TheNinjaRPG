import type { WebGLRenderer } from "pixi.js";

/** How long a released renderer waits for the next scene. */
const PARKED_RENDERER_MS = 30_000;

let parked: ParkedRenderer | null = null;
/** Scenes between acquiring and releasing a renderer, including those still initializing. */
let activeScenes = 0;

/**
 * Starts a scene's hold on a renderer: hands over the parked renderer when its context
 * suits this scene, so the next scene (the next battle after a result screen, or travel
 * after a battle) reuses its WebGL context with its linked shader programs and the uploaded
 * textures that are still cached, instead of creating, compiling and uploading them again.
 * Every scene renderer is built with the same context settings, so only the
 * transparent-backbuffer attribute `isAlpha`, which a context cannot change, must match;
 * any other parked renderer is destroyed. Every call is paired with one releaseRenderer.
 */
export const takeParkedRenderer = (isAlpha: boolean) => {
  activeScenes++;
  const entry = parked;
  if (!entry) return null;
  if (entry.isAlpha !== isAlpha || entry.renderer.context.isLost) {
    destroyParkedRenderer();
    return null;
  }
  detach(entry);
  return entry.renderer;
};

/**
 * Ends a scene's hold. A reusable renderer waits detached from the page while no other
 * scene holds one; at most one renderer waits, and it is destroyed after
 * PARKED_RENDERER_MS, when the page is hidden, when its context is lost and when a scene
 * of another context type starts. So a parked renderer never coexists with a renderer of a
 * newer scene.
 */
export const releaseRenderer = (
  renderer: WebGLRenderer,
  isAlpha: boolean,
  isReusable: boolean,
) => {
  activeScenes--;
  if (!isReusable || activeScenes || document.hidden || renderer.context.isLost) {
    renderer.destroy({ removeView: true });
    return;
  }
  destroyParkedRenderer();
  const canvas = renderer.canvas as HTMLCanvasElement;
  canvas.remove();
  const listeners = new AbortController();
  canvas.addEventListener("webglcontextlost", destroyParkedRenderer, {
    signal: listeners.signal,
  });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) destroyParkedRenderer();
    },
    { signal: listeners.signal },
  );
  parked = {
    renderer,
    isAlpha,
    listeners,
    timer: setTimeout(destroyParkedRenderer, PARKED_RENDERER_MS),
  };
};

/** Destroys the idle renderer and removes its expiry and lifecycle listeners. */
export const destroyParkedRenderer = () => {
  const entry = parked;
  if (!entry) return;
  detach(entry);
  try {
    entry.renderer.destroy({ removeView: true });
  } catch {
    // A renderer whose context is gone can fail teardown; nothing else holds it.
  }
};

const detach = (entry: ParkedRenderer) => {
  parked = null;
  clearTimeout(entry.timer);
  entry.listeners.abort();
};

type ParkedRenderer = {
  renderer: WebGLRenderer;
  isAlpha: boolean;
  listeners: AbortController;
  timer: ReturnType<typeof setTimeout>;
};
