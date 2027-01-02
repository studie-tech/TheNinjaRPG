import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  DirectionalLight,
  FogExp2,
  Frustum,
  type Group,
  HemisphereLight,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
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
  type RendererFrameContext,
  type RendererSurface,
  reportRendererFailure,
} from "@/libs/rendering/telemetry";
import { characterStencilClear } from "@/libs/rendering/world3d/characterOcclusion";
import { acquireWorldEnvironment } from "@/libs/rendering/world3d/environment";
import { createIceReflection } from "@/libs/rendering/world3d/iceReflection";
import {
  WORLD_MODEL_RENDER_LAYER,
  WORLD_MODEL_SHADOW_LAYER,
} from "@/libs/rendering/world3d/modelInstances";
import { createWorldPresentation } from "@/libs/rendering/world3d/presentation";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import { createWorldShadowCamera } from "@/libs/rendering/world3d/shadowCamera";
import { createWorldTerrainSurface } from "@/libs/rendering/world3d/terrainSurface";
import {
  readRenderQuality,
  readWorldDetailChoices,
  worldDetails,
} from "@/libs/visualEffects";

/** A scene-owned 3D canvas renders on demand and releases its context on cancellation. */
export const createWorldScene = (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  presentation?: "world" | "portrait";
  /** Apply the sector pipeline to the tactical battlefield camera. */
  worldBattle?: boolean;
  /** Enable a stencil attachment only for scenes that mask occluded player geometry. */
  stencil?: boolean;
  surface?: RendererSurface;
  /** Pose on-demand scenes once, before world matrices, shadows and reflection passes. */
  prepareFrame?: () => void;
  /** Logical output width for an offscreen/editor capture; displayed canvases remain responsive. */
  width?: number;
  height?: (width: number) => number;
}) => {
  options.signal.throwIfAborted();
  const portrait = options.presentation === "portrait";
  const surface = options.surface ?? (portrait ? "character-preview" : "travel");
  const isScene = !surface.endsWith("-preview");
  // Direct game canvases take the player's sample count when the WebGL context
  // opens. Full world views resolve antialiasing on their switchable target.
  const antialias =
    surface !== "travel" &&
    !options.worldBattle &&
    (!isScene ||
      worldDetails(readRenderQuality(), readWorldDetailChoices()).antialias === "msaa");
  const renderer = new WebGLRenderer({
    antialias,
    stencil: options.stencil ?? false,
    alpha: portrait,
    powerPreference: "low-power",
  });
  const canvas = renderer.domElement;
  // The host disposes the whole scene on failure. Give the browser its
  // restoration window before escalating an unrecovered context.
  const telemetry = observeRenderer(
    surface,
    {
      gl: renderer.getContext(),
      canvas,
      get resolution() {
        return renderer.getPixelRatio();
      },
    },
    options.onError,
  );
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
    scene.fog = new FogExp2("#d0d5c4", surface === "travel" ? 0.00835 : 0.004);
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
  const releaseShadowTarget = () => {
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  };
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
    fitShadows = createWorldShadowCamera(),
    casters = surface === "travel" ? new Frustum() : undefined;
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
  let needsRedraw = false;
  let restoreVisibility: (() => void) | undefined;
  let beforeRender = (
    _camera: typeof viewCamera,
    _shadowCamera: OrthographicCamera,
    _casters?: Frustum,
  ) => {};
  // Scene callbacks run after shadow fitting and before Three uploads either pass's instance buffers.
  scene.onBeforeRender = (activeRenderer, _scene, active) => {
    if (options.stencil)
      activeRenderer.state.buffers.stencil.setClear(characterStencilClear);
    beforeRender(
      active instanceof PerspectiveCamera || active instanceof OrthographicCamera
        ? active
        : viewCamera,
      sun.shadow.camera,
      // The mirror samples the same map for receivers outside the main view.
      active === viewCamera &&
        sun.castShadow &&
        sun.shadow.autoUpdate &&
        !reflections.current()
        ? casters
        : undefined,
    );
  };
  // Capture the main pass before postprocessing replaces Three's counters
  // with the single fullscreen triangle. Ignore the reflection camera.
  let submittedTriangles = 0,
    submittedCalls = 0;
  scene.onAfterRender = (activeRenderer, _scene, active) => {
    if (active === viewCamera) {
      submittedTriangles = activeRenderer.info.render.triangles;
      submittedCalls = activeRenderer.info.render.calls;
    }
  };
  const isActive = () =>
    !disposed &&
    visible &&
    !paused &&
    !document.hidden &&
    !renderer.getContext().isContextLost();
  const contextLost = (event: Event) => {
    event.preventDefault();
    if (disposed) return;
    telemetry.contextLost();
    changed();
  };
  const contextRestored = () => {
    if (disposed) return;
    telemetry.contextRestored();
    quality.update();
  };
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", contextRestored);
  const render = (frame?: WorldFrameSample) => {
    needsRedraw = false;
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
      if (portrait)
        scene.userData.characterSunlight =
          quality.visualEffects.sunlight && quality.detail.materials === "detailed";
      options.prepareFrame?.();
      const updatesWorld = scene.matrixWorldAutoUpdate;
      if (updatesWorld) scene.updateMatrixWorld();
      // Posed bounds also drive colour culling and picking when shadows are off.
      const bounds = shadowBounds(scene, !sun.castShadow);
      if (sun.castShadow) {
        const target = viewCamera.userData.travelTarget;
        let receivers = bounds;
        if (target instanceof Vector3) {
          // A street view needs crisp nearby contacts. Expand coverage with zoom
          // so the tactical view retains the whole visible landscape.
          const span = Math.max(
            quality.mode === "high" ? 62 : quality.mode === "low" ? 40 : 46,
            viewCamera.position.distanceTo(target) * 3,
          );
          receivers = lightRegion
            .setFromCenterAndSize(target, lightSize.set(span, span, span))
            .intersect(bounds);
        }
        // Keep the depth target within the same budget on orthographic maps and street views.
        if (!portrait) {
          const full =
            quality.mode === "high" ||
            (quality.mode === "auto" && !quality.isConstrained);
          const size = full ? 2048 : 1024;
          if (sun.shadow.mapSize.x !== size) {
            releaseShadowTarget();
            sun.shadow.mapSize.set(size, size);
          }
        }
        sun.shadow.autoUpdate = fitShadows(viewCamera, sun, receivers, casters);
      }
      // Bounds and shadow fitting already updated world matrices; avoid a second graph traversal.
      scene.matrixWorldAutoUpdate = false;
      try {
        reflections.render(
          quality.detail.reflections === "planar" &&
            (options.worldBattle || viewCamera instanceof PerspectiveCamera)
            ? viewCamera
            : undefined,
        );
        presentation.render(
          scene,
          viewCamera,
          options.worldBattle ||
            (viewCamera instanceof PerspectiveCamera &&
              (surface === "travel" || surface === "home"))
            ? quality.detail
            : undefined,
          quality.mode === "high" ? sun.intensity * sun.color.r : 0,
          quality.mode === "high" && quality.detail.contacts === "on",
        );
      } finally {
        scene.matrixWorldAutoUpdate = updatesWorld;
        restoreVisibility?.();
      }
      if (
        frame &&
        previous &&
        frame.rate >= TIMED_FRAME_RATE &&
        frame.rate === previous.rate
      ) {
        const interval = frame.now - previous.now;
        quality.sample(
          interval,
          // A fast target can exceed the display refresh. Auto keeps full detail at 60 fps.
          1000 / Math.min(frame.rate, MAX_FRAME_RATE),
          frame.rate >= MAX_FRAME_RATE,
          submittedTriangles,
        );
        // Travel can target the same 30 Hz for play and ambient animation. Only
        // consecutive active frames at that cap are comparable to gameplay.
        if (
          telemetry.measuring &&
          (frame.rate >= MAX_FRAME_RATE ||
            (frame.activeMotion && previous.activeMotion))
        )
          telemetry.frame(
            interval,
            performance.now() - frame.startedAt,
            frame,
            submittedTriangles,
            submittedCalls,
          );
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
    // Let a waking controller subscribe before the fallback so its frame can cancel it.
    // Home and farm redraw synchronously and need no fallback.
    needsRedraw = true;
    onChange();
    if (needsRedraw) invalidate();
  };
  const renderSize = new Vector2();
  const quality = createRendererQuality({
    surface,
    telemetry,
    isScene,
    adaptWorldDetail:
      surface === "travel" || surface === "combat" || surface === "home",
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
    // A collapsed preview can lose its final paused frame if resizing clears the canvas.
    const measured = options.width ?? options.mount.clientWidth;
    if (measured || !portrait) width = Math.max(1, measured);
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
  // A busy frame can batch a canvas leaving and re-entering the viewport.
  // Only the last observation describes whether playback should run.
  const visibility = new IntersectionObserver((entries) => {
    visible = entries.at(-1)?.isIntersecting ?? true;
    if (isScene) setGameSceneVisible(canvas, visible);
    quality.update();
  });
  observer.observe(options.mount);
  visibility.observe(canvas);
  // Travel and combat already wake their paced render loops on camera changes.
  if (surface !== "travel" && surface !== "combat")
    controls.addEventListener("change", invalidate);
  document.addEventListener("visibilitychange", changed);
  options.mount.appendChild(canvas);
  const environment = acquireWorldEnvironment();
  const presentation = createWorldPresentation(renderer);
  const reflections = createIceReflection(renderer, scene);
  const terrainSurface = createWorldTerrainSurface({
    reflection: reflections.current,
    high: () => quality.mode === "high",
    detailed: () => quality.detail.materials === "detailed",
    contacts: () => quality.detail.contacts === "on",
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
    reflections.dispose();
    presentation.dispose();
    terrainSurface.dispose();
    environment.release(options.signal);
    releaseShadowTarget();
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
    prepareSector: (root: Group, signal: AbortSignal, busy: () => boolean) =>
      presentation.prepare(scene, viewCamera, root, signal, busy),
    setPerspective: (view?: PerspectiveCamera) => {
      viewCamera = view ?? camera;
      viewCamera.layers.enable(WORLD_MODEL_RENDER_LAYER);
      controls.enabled = !portrait && !view;
      invalidate();
    },
    lighting: { sun, ambient },
    visualEffects: quality.visualEffects,
    // Geometry follows the coarser of display and render pixels. A lower
    // drawing resolution must not shrink labels, hit areas or the camera.
    get modelPixelRatio() {
      return Math.min(1, renderer.getPixelRatio());
    },
    get detail() {
      return quality.detail;
    },
    get quality() {
      return quality.mode;
    },
    isActive,
    get measuring() {
      return telemetry.measuring;
    },
    /** Scene controllers resample lighting and motion when quality or visibility changes. */
    setOnChange: (callback: () => void) => {
      onChange = callback;
    },
    /** Prepare camera-specific instance buffers after both render frusta have been fitted. */
    setBeforeRender: (callback: typeof beforeRender, restore?: () => void) => {
      beforeRender = callback;
      restoreVisibility = restore;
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
      if (!enabled) releaseShadowTarget();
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
      if (portrait) camera.userData.portrait = new Vector2(cameraOffset.length(), 0.55);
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

/** Pace a visible minigame until its final pose settles. Resuming starts with no elapsed game time. */
export const startMinigameFrames = (options: {
  game: Pick<ReturnType<typeof createWorldScene>, "isActive" | "setOnChange">;
  signal: AbortSignal;
  motion: MediaQueryList;
  onError: (error: unknown) => void;
  frameRate: () => number;
  render: (frame: WorldFrameSample, delta: number, stop: () => void) => void;
}) => {
  const { game, signal, motion } = options;
  let unsubscribe: (() => void) | undefined,
    presented = -Infinity;
  const stop = () => {
    unsubscribe?.();
    unsubscribe = undefined;
  };
  const tick = (now: number) => {
    if (signal.aborted || !game.isActive()) return stop();
    const rate = options.frameRate();
    if (now - presented < renderingFrames.minimumInterval(rate)) return;
    const startedAt = performance.now(),
      delta = presented > 0 ? Math.min(0.1, (now - presented) / 1000) : 0;
    presented = now;
    try {
      options.render({ now, startedAt, rate }, delta, stop);
    } catch (error) {
      stop();
      options.onError(error);
    }
  };
  const wake = () => {
    if (signal.aborted || !game.isActive()) return stop();
    if (unsubscribe) return;
    presented = -Infinity;
    unsubscribe = renderingFrames.subscribe(tick);
  };
  signal.addEventListener("abort", stop, { once: true });
  game.setOnChange(wake);
  motion.addEventListener("change", wake, { signal });
  wake();
  return wake;
};

/** Continuous presentation metadata; manual captures do not participate in pacing statistics. */
export type WorldFrameSample = RendererFrameContext & {
  activeMotion?: boolean;
  now: number;
  startedAt: number;
};
