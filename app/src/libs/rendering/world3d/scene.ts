import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  OrthographicCamera,
  PCFShadowMap,
  type PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { setGameSceneVisible } from "@/libs/gameSceneVisibility";
import {
  MAX_FRAME_RATE,
  renderingFrames,
  TIMED_FRAME_RATE,
} from "@/libs/rendering/frameLoop";
import { createRendererQuality } from "@/libs/rendering/rendererQuality";
import {
  observeRenderer,
  type RendererSurface,
  reportRendererFailure,
} from "@/libs/rendering/telemetry";
import { acquireWorldEnvironment } from "@/libs/rendering/world3d/environment";
import {
  WORLD_MODEL_RENDER_LAYER,
  WORLD_MODEL_SHADOW_LAYER,
} from "@/libs/rendering/world3d/modelInstances";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import { createWorldShadowCamera } from "@/libs/rendering/world3d/shadowCamera";
import { createWorldTerrainSurface } from "@/libs/rendering/world3d/terrainSurface";

/** A scene-owned 3D canvas renders on demand and releases its context on cancellation. */
export const createWorldScene = (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  presentation?: "world" | "portrait";
  /** Enable a stencil attachment only for scenes that mask occluded player geometry. */
  stencil?: boolean;
  surface?: RendererSurface;
  /** Logical output width for an offscreen/editor capture; displayed canvases remain responsive. */
  width?: number;
  height?: (width: number) => number;
}) => {
  options.signal.throwIfAborted();
  const portrait = options.presentation === "portrait";
  const renderer = new WebGLRenderer({
    antialias: true,
    stencil: options.stencil ?? false,
    alpha: portrait,
    powerPreference: "low-power",
  });
  const canvas = renderer.domElement;
  const surface = options.surface ?? (portrait ? "character-preview" : "travel");
  const isScene = !surface.endsWith("-preview");
  const telemetry = observeRenderer(surface, {
    gl: renderer.getContext(),
    canvas,
    get resolution() {
      return renderer.getPixelRatio();
    },
  });
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    portrait
      ? "Three-dimensional character appearance"
      : "Three-dimensional world map. Drag to rotate; scroll or pinch to zoom.",
  );
  canvas.style.cssText = `display:block;width:100%;touch-action:${portrait ? "auto" : "none"}`;
  const scene = new Scene();
  if (!portrait) {
    scene.background = new Color("#d0d5c4");
    scene.fog = new FogExp2("#d0d5c4", 0.004);
  }
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const camera = new OrthographicCamera(-20, 20, 15, -15, 0.1, 400);
  camera.layers.enable(WORLD_MODEL_RENDER_LAYER);
  camera.position.set(30, 40, 35);
  let viewCamera: OrthographicCamera | PerspectiveCamera = camera;
  const controls = new OrbitControls(camera, canvas);
  if (!portrait) controls.listenToKeyEvents(canvas);
  controls.enabled = !portrait;
  if (portrait) {
    canvas.style.touchAction = "auto";
    canvas.tabIndex = -1;
  }
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minZoom = 0.5;
  controls.maxZoom = 8;
  controls.enableDamping = false;
  const sun = new DirectionalLight("#fff0ce", 3);
  const lightOffset = portrait
    ? new Vector3(-0.69, 0.86, 0.54)
    : new Vector3(-25, 45, 20);
  sun.position.copy(lightOffset);
  sun.castShadow = true;
  sun.shadow.camera.layers.enable(WORLD_MODEL_SHADOW_LAYER);
  sun.shadow.mapSize.set(portrait ? 512 : 2048, portrait ? 512 : 2048);
  // The portrait light follows the cel shading direction. Keep its offset small
  // enough for a fringe or pocket flap to cast a shadow on the layer below.
  sun.shadow.normalBias = portrait ? 0.004 : 0.035;
  if (portrait) sun.shadow.radius = 0.65;
  sun.shadow.bias = -0.0002;
  const ambient = new HemisphereLight("#c5deeb", "#6e7353", 2);
  scene.add(sun, sun.target, ambient);
  const lightRegion = new Box3(),
    lightSize = new Vector3();
  const shadowBounds = createWorldShadowBounds(),
    fitShadows = createWorldShadowCamera();
  const ray = new Raycaster(),
    pointer = new Vector2();
  let disposed = false,
    visible = true,
    paused = false;
  let pending: (() => void) | undefined, previous: WorldFrameSample | undefined;
  let framing = { width: 40, height: 30 },
    height = 400,
    width = Math.max(1, options.width ?? options.mount.clientWidth);
  let onChange = () => {};
  let beforeRender = (
    _camera: typeof viewCamera,
    _shadowCamera: OrthographicCamera,
  ) => {};
  // Scene callbacks run after shadow fitting and before Three uploads either pass's instance buffers.
  scene.onBeforeRender = () => beforeRender(viewCamera, sun.shadow.camera);
  const isActive = () =>
    !disposed &&
    visible &&
    !paused &&
    !document.hidden &&
    !renderer.getContext().isContextLost();
  const contextLost = (event: Event) => {
    event.preventDefault();
    previous = undefined;
    telemetry.contextLost();
    if (!disposed) options.onError(new Error("The 3D graphics context was lost"));
  };
  const contextRestored = () => {
    if (disposed) return;
    telemetry.contextRestored();
    changed();
  };
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", contextRestored);
  const render = (frame?: WorldFrameSample) => {
    pending?.();
    pending = undefined;
    // Explicit, unpaced editor captures also render when detached from the document.
    if (
      disposed ||
      paused ||
      document.hidden ||
      renderer.getContext().isContextLost() ||
      (frame && !visible)
    ) {
      previous = undefined;
      return;
    }
    try {
      // Reflected sky follows the same daylight/weather irradiance as the diffuse light.
      if (scene.environment)
        scene.environmentIntensity = Math.max(0, ambient.intensity) * 0.25;
      const updatesWorld = scene.matrixWorldAutoUpdate;
      if (updatesWorld) scene.updateMatrixWorld();
      const bounds = shadowBounds(scene);
      if (sun.castShadow) {
        const target = viewCamera.userData.travelTarget;
        let receivers = bounds;
        if (target instanceof Vector3) {
          // A street view needs crisp nearby contacts. Expand coverage with zoom
          // so the tactical view retains the whole visible landscape.
          const span = Math.max(
            quality.mode === "high" ? 100 : quality.mode === "low" ? 40 : 62,
            viewCamera.position.distanceTo(target) * 3,
          );
          receivers = lightRegion
            .setFromCenterAndSize(target, lightSize.set(span, span, span))
            .intersect(bounds);
          const size = quality.mode === "low" ? 1024 : 2048;
          if (sun.shadow.mapSize.x !== size) {
            sun.shadow.map?.dispose();
            sun.shadow.map = null;
            sun.shadow.mapSize.set(size, size);
          }
        }
        sun.shadow.autoUpdate = fitShadows(viewCamera, sun, receivers);
      }
      // Bounds and shadow fitting already updated world matrices; avoid a second graph traversal.
      scene.matrixWorldAutoUpdate = false;
      try {
        renderer.render(scene, viewCamera);
      } finally {
        scene.matrixWorldAutoUpdate = updatesWorld;
      }
      if (
        frame &&
        previous &&
        frame.rate >= TIMED_FRAME_RATE &&
        frame.rate === previous.rate
      ) {
        const interval = frame.now - previous.now;
        quality.sample(interval, 1000 / frame.rate, frame.rate >= MAX_FRAME_RATE);
        if (frame.rate >= MAX_FRAME_RATE)
          telemetry.frame(interval, performance.now() - frame.startedAt);
      }
      previous = frame;
    } catch (error) {
      options.onError(error);
    }
  };
  const invalidate = () => {
    if (isActive() && !pending) pending = renderingFrames.subscribe(() => render());
  };
  const changed = () => {
    previous = undefined;
    if (!isActive()) {
      pending?.();
      pending = undefined;
    }
    invalidate();
    onChange();
  };
  const renderSize = new Vector2();
  const quality = createRendererQuality({
    surface,
    telemetry,
    isScene,
    renderer: {
      get width() {
        return renderer.getSize(renderSize).x;
      },
      get height() {
        return renderer.getSize(renderSize).y;
      },
      get resolution() {
        return renderer.getPixelRatio();
      },
    },
    isPaused: () => disposed || paused,
    isVisible: () => visible && !document.hidden,
    resize: (nextWidth, nextHeight, resolution) =>
      renderer.setDrawingBufferSize(nextWidth, nextHeight, resolution),
    invalidate: changed,
  });
  const resize = () => {
    width = Math.max(1, options.width ?? options.mount.clientWidth);
    height =
      options.height?.(width) ??
      (portrait ? width * 1.25 : Math.max(300, Math.min(640, width * 0.8)));
    const aspect = width / height;
    const span = Math.max(framing.height, framing.width / aspect);
    camera.left = (-span * aspect) / 2;
    camera.right = (span * aspect) / 2;
    camera.top = span / 2;
    camera.bottom = -span / 2;
    camera.updateProjectionMatrix();
    quality.update(true, width, height);
  };
  // Moving between displays or changing zoom can alter density without changing the mount's CSS width.
  let density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
  const resizeDensity = () => {
    if (disposed) return;
    density.removeEventListener("change", resizeDensity);
    density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    density.addEventListener("change", resizeDensity);
    resize();
  };
  density.addEventListener("change", resizeDensity);
  const observer = new ResizeObserver(resize);
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
    if (isScene) setGameSceneVisible(canvas, visible);
    quality.update();
  });
  observer.observe(options.mount);
  visibility.observe(canvas);
  controls.addEventListener("change", invalidate);
  document.addEventListener("visibilitychange", changed);
  options.mount.appendChild(canvas);
  const environment = acquireWorldEnvironment();
  const terrainSurface = createWorldTerrainSurface({
    detailed: () => quality.mode !== "low",
    scene,
    signal: options.signal,
    invalidate,
    onError: (error) => reportRendererFailure(error, { surface, phase: "init" }),
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    pending?.();
    pending = undefined;
    density.removeEventListener("change", resizeDensity);
    observer.disconnect();
    visibility.disconnect();
    quality.dispose();
    telemetry.dispose();
    if (isScene) setGameSceneVisible(canvas, false);
    onChange = () => {};
    beforeRender = () => {};
    controls.dispose();
    document.removeEventListener("visibilitychange", changed);
    options.signal.removeEventListener("abort", dispose);
    canvas.removeEventListener("webglcontextlost", contextLost);
    canvas.removeEventListener("webglcontextrestored", contextRestored);
    scene.environment = null;
    terrainSurface.dispose();
    environment.release();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  resize();
  void environment.resource.then(
    (texture) => {
      if (disposed) return;
      scene.environment = texture;
      invalidate();
    },
    (error: unknown) => {
      // Direct and hemisphere lights keep the scene usable if this optional download fails.
      if (!disposed) reportRendererFailure(error, { surface, phase: "init" });
    },
  );
  return {
    scene,
    renderer,
    canvas,
    camera,
    controls,
    setPerspective: (view?: PerspectiveCamera) => {
      viewCamera = view ?? camera;
      viewCamera.layers.enable(WORLD_MODEL_RENDER_LAYER);
      controls.enabled = !portrait && !view;
      invalidate();
    },
    lighting: { sun, ambient },
    visualEffects: quality.visualEffects,
    get quality() {
      return quality.mode;
    },
    isActive,
    /** Scene controllers resample lighting and motion when quality or visibility changes. */
    setOnChange: (callback: () => void) => {
      onChange = callback;
    },
    /** Prepare camera-specific instance buffers after both render frusta have been fitted. */
    setBeforeRender: (callback: typeof beforeRender) => {
      beforeRender = callback;
    },
    /** A retained canvas stays intact while an overlaid host owns interaction. */
    setPaused: (value: boolean) => {
      if (paused === value || disposed) return;
      paused = value;
      if (!paused) resize();
      else changed();
    },
    /** Changing the light's shadow count refreshes Three's shader variants when daylight or preferences change. */
    setShadows: (enabled: boolean) => {
      if (sun.castShadow === enabled) return;
      sun.castShadow = enabled;
      invalidate();
    },
    resize,
    invalidate,
    /** A controller presents its complete sampled frame once, consuming any queued invalidation. */
    renderNow: render,
    dispose,
    /** Fit the view to physical scene bounds; render-time shadows follow its visible receivers. */
    fit: (bounds: Box3, cameraOffset = new Vector3(30, 40, 35)) => {
      const center = bounds.getCenter(new Vector3());
      controls.target.copy(center);
      camera.position.copy(center).add(cameraOffset);
      controls.update();
      camera.updateMatrixWorld(true);
      const projected = bounds
        .clone()
        .applyMatrix4(camera.matrixWorldInverse)
        .getSize(new Vector3());
      framing = { width: projected.x * 1.12, height: projected.y * 1.12 };
      sun.target.position.copy(center);
      sun.position.copy(center).add(lightOffset);
      resize();
    },
    /** Raycast the camera used for display, including pan, rotation, zoom and elevation. */
    rayAt: (event: Pick<PointerEvent, "clientX" | "clientY">) => {
      const rect = canvas.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((event.clientY - rect.top) / rect.height) * 2,
      );
      ray.setFromCamera(pointer, viewCamera);
      return ray;
    },
  };
};

/** Continuous presentation metadata; manual captures do not participate in pacing statistics. */
export type WorldFrameSample = { now: number; startedAt: number; rate: number };
