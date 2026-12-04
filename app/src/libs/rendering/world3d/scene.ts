import {
  ACESFilmicToneMapping,
  type Box3,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  OrthographicCamera,
  PCFShadowMap,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { renderingFrames } from "@/libs/rendering/frameLoop";
import { baseRenderResolution } from "@/libs/rendering/renderQuality";
import { readRenderQuality, subscribeRenderQuality } from "@/libs/visualEffects";

/** A scene-owned 3D canvas renders on demand and releases its context on cancellation. */
export const createWorldScene = (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  presentation?: "world" | "portrait";
  /** Logical output width for an offscreen/editor capture; displayed canvases remain responsive. */
  width?: number;
  height?: (width: number) => number;
}) => {
  options.signal.throwIfAborted();
  const portrait = options.presentation === "portrait";
  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: portrait,
    powerPreference: "low-power",
  });
  const canvas = renderer.domElement;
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
  camera.position.set(30, 40, 35);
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
  sun.position.set(-25, 45, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(portrait ? 512 : 2048, portrait ? 512 : 2048);
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.0002;
  const ambient = new HemisphereLight("#c5deeb", "#6e7353", 2);
  scene.add(sun, sun.target, ambient);
  const ray = new Raycaster(),
    pointer = new Vector2();
  let disposed = false,
    pending: (() => void) | undefined,
    framing = { width: 40, height: 30 };
  let height = 400;
  const contextLost = (event: Event) => {
    event.preventDefault();
    if (!disposed) options.onError(new Error("The 3D graphics context was lost"));
  };
  canvas.addEventListener("webglcontextlost", contextLost);
  const render = () => {
    pending?.();
    pending = undefined;
    if (disposed || document.hidden) return;
    try {
      renderer.render(scene, camera);
    } catch (error) {
      options.onError(error);
    }
  };
  const invalidate = () => {
    if (!disposed && !pending) pending = renderingFrames.subscribe(render);
  };
  const resize = () => {
    const width = Math.max(1, options.width ?? options.mount.clientWidth);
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
    renderer.setPixelRatio(
      baseRenderResolution({
        quality: readRenderQuality(),
        width,
        height,
        devicePixelRatio: window.devicePixelRatio,
        isTouch: matchMedia("(pointer: coarse)").matches,
      }),
    );
    renderer.setSize(width, height, false);
    invalidate();
  };
  const observer = new ResizeObserver(resize);
  const unsubscribeQuality = subscribeRenderQuality(resize);
  observer.observe(options.mount);
  controls.addEventListener("change", invalidate);
  document.addEventListener("visibilitychange", invalidate);
  options.mount.appendChild(canvas);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    pending?.();
    pending = undefined;
    observer.disconnect();
    unsubscribeQuality();
    controls.dispose();
    document.removeEventListener("visibilitychange", invalidate);
    options.signal.removeEventListener("abort", dispose);
    canvas.removeEventListener("webglcontextlost", contextLost);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  resize();
  return {
    scene,
    renderer,
    canvas,
    camera,
    controls,
    lighting: { sun, ambient },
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
    /** Fit the camera and directional shadow volume to the same physical scene bounds. */
    fit: (bounds: Box3, cameraOffset = new Vector3(30, 40, 35)) => {
      const size = bounds.getSize(new Vector3());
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
      const reach = Math.max(size.x, size.z, portrait ? size.y : 0) * 0.7;
      Object.assign(sun.shadow.camera, {
        left: -reach,
        right: reach,
        top: reach,
        bottom: -reach,
        far: 180,
      });
      sun.target.position.copy(center);
      sun.position.copy(center).add(new Vector3(-25, 45, 20));
      sun.shadow.camera.updateProjectionMatrix();
      resize();
    },
    /** Raycast the camera used for display, including pan, rotation, zoom and elevation. */
    rayAt: (event: Pick<PointerEvent, "clientX" | "clientY">) => {
      const rect = canvas.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((event.clientY - rect.top) / rect.height) * 2,
      );
      ray.setFromCamera(pointer, camera);
      return ray;
    },
  };
};
