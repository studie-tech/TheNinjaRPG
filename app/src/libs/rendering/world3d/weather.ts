import alea from "alea";
import type { OrthographicCamera, PerspectiveCamera, Scene } from "three";
import {
  BufferAttribute,
  Color,
  DoubleSide,
  FogExp2,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
} from "three";
import type { GameFrame } from "@/libs/rendering/runtime";
import { createWorldCloudShadows3d } from "@/libs/rendering/world3d/cloudShadows";
import { createWorldWater3d } from "@/libs/rendering/world3d/water";
import { createWorldWind3d } from "@/libs/rendering/world3d/wind";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import type { WorldWeather } from "@/libs/rendering/worldWeatherState";
import type { RenderQuality } from "@/libs/visualEffects";
import { clamp } from "@/utils/math";

/** Physical, depth-tested precipitation uses a single bounded GPU batch; clear skies submit no draw. */
export const createWorldWeather3d = (options: {
  scene: Scene;
  signal: AbortSignal;
  lightLayout?: boolean;
  invalidate?: () => void;
  onError?: (error: unknown) => void;
}) => {
  options.signal.throwIfAborted();
  const clouds = createWorldCloudShadows3d({
    ...options,
    invalidate: options.invalidate ?? (() => {}),
  });
  const wind = createWorldWind3d({
    ...options,
    invalidate: options.invalidate ?? (() => {}),
  });
  const water = createWorldWater3d({
    ...options,
    invalidate: options.invalidate ?? (() => {}),
  });
  const container = new Group();
  container.name = "world-weather";
  container.visible = false;
  options.scene.add(container);
  const capacity = options.lightLayout ? 96 : 1152,
    originalFog = options.scene.fog,
    clearColour =
      originalFog instanceof FogExp2
        ? originalFog.color.clone()
        : options.scene.background instanceof Color
          ? options.scene.background.clone()
          : new Color("#d0d5c4"),
    fog = new FogExp2(
      clearColour,
      originalFog instanceof FogExp2 ? originalFog.density : 0,
    ),
    stormColour = new Color(),
    light = { sun: 1, ambient: 1 };
  const uniforms = {
    time: { value: 0 },
    mode: { value: 1 },
    brightness: { value: 1 },
    centre: { value: new Vector3() },
    extent: { value: new Vector3(64, 32, 64) },
    right: { value: new Vector3() },
    up: { value: new Vector3() },
    pixelSize: { value: 0.05 },
  };
  let particles: Mesh<InstancedBufferGeometry, ShaderMaterial> | undefined,
    falling = false,
    moving = false,
    disposed = false;
  const ensureParticles = () => {
    if (particles) return particles;
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(
        new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
        3,
      ),
    );
    geometry.setAttribute(
      "uv",
      new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(capacity * 4),
      random = alea("world-weather-3d");
    for (let i = 0; i < seeds.length; i++) seeds[i] = random();
    geometry.setAttribute("seed", new InstancedBufferAttribute(seeds, 4));
    const material = new ShaderMaterial({
      uniforms,
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    particles = new Mesh(geometry, material);
    particles.name = "weather-particles";
    particles.frustumCulled = false;
    particles.renderOrder = 30;
    container.add(particles);
    return particles;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    falling = false;
    moving = false;
    clouds.dispose();
    wind.dispose();
    water.dispose();
    particles?.geometry.dispose();
    particles?.material.dispose();
    container.removeFromParent();
    if (options.scene.fog === fog) options.scene.fog = originalFog;
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  return {
    container,
    light,
    dispose,
    isFalling: () => falling,
    isMoving: () => moving || wind.isMoving() || water.isMoving(),
    ready: clouds.ready,
    get missingAssets() {
      return clouds.missingAssets;
    },
    /** Camera movement wraps a world-anchored volume; seeds and geometry never change per frame. */
    update: ({
      frame,
      weather,
      camera,
      target,
      enabled,
      quality = "auto",
      mistClimate,
      breezy = enabled,
      brightness = 1,
      pixelsPerMetre,
      sun = worldSunlight(),
      shadows = true,
    }: {
      frame: GameFrame;
      weather: WorldWeather;
      camera: OrthographicCamera | PerspectiveCamera;
      target: Vector3;
      enabled: boolean;
      quality?: RenderQuality;
      mistClimate?: "temperate" | "arid";
      breezy?: boolean;
      brightness?: number;
      pixelsPerMetre: number;
      sun?: ReturnType<typeof worldSunlight>;
      shadows?: boolean;
    }) => {
      if (disposed) return;
      const strength =
        enabled &&
        !frame.reducedMotion &&
        Number.isFinite(weather.intensity) &&
        weather.kind !== "clear"
          ? clamp(weather.intensity, 0, 1)
          : 0;
      const cloudy = weather.kind === "clouds";
      light.sun =
        1 - strength * (cloudy ? 0.12 : weather.kind === "sandstorm" ? 0.72 : 0.55);
      light.ambient = 1 - strength * (cloudy ? 0.05 : 0.18);
      clouds.update(frame, cloudy && shadows ? strength : 0, sun);
      wind.update(frame, breezy, strength);
      water.update(
        frame,
        enabled,
        weather.kind === "rain" ? strength : 0,
        strength,
        camera,
      );
      moving = strength > 0 && (!cloudy || (shadows && sun.day > 0));
      // An elevated overview sees the same haze as the street below.
      const heightFade =
        "fov" in camera
          ? Math.max(
              1,
              (camera.position.y - target.y) / 19,
              camera.position.distanceTo(target) / 34,
            )
          : 1;
      // Separate tree lines by day and distant rooftops by night. Ease the
      // haze out during storms and as the camera rises to the map view.
      const daylightMist =
        quality !== "high" || !mistClimate
          ? 0
          : mistClimate === "arid"
            ? 0.00052
            : 0.00485;
      const nightMist = quality === "high" ? 0.0105 : 0.0078;
      const mist =
        enabled && quality !== "low" && "fov" in camera
          ? (daylightMist * sun.day + nightMist * (1 - sun.day)) *
            (cloudy ? 1 : 1 - strength) *
            Math.max(0, 2 - heightFade)
          : 0;
      if (
        strength > 0 ||
        ((heightFade > 1 || mist > 0) && originalFog instanceof FogExp2)
      ) {
        stormColour
          .set(weather.kind === "sandstorm" ? "#b59d79" : "#a4b7c8")
          .multiplyScalar(
            0.3 + 0.7 * clamp(Number.isFinite(brightness) ? brightness : 1, 0, 1),
          );
        fog.color.copy(clearColour).lerp(stormColour, strength * 0.7);
        fog.density =
          (originalFog instanceof FogExp2 ? originalFog.density : 0) +
          mist +
          strength *
            (weather.kind === "sandstorm"
              ? 0.014
              : weather.kind === "clouds"
                ? 0.002
                : 0.005);
        fog.density /= heightFade;
        options.scene.fog = fog;
      } else if (options.scene.fog === fog) options.scene.fog = originalFog;
      falling = strength > 0 && weather.kind !== "clouds";
      container.visible = falling;
      if (!falling) return;
      const particles = ensureParticles();
      const height =
          "fov" in camera
            ? 2 *
              camera.position.distanceTo(target) *
              Math.tan((camera.fov * Math.PI) / 360)
            : (camera.top - camera.bottom) / camera.zoom,
        width =
          "aspect" in camera
            ? height * camera.aspect
            : (camera.right - camera.left) / camera.zoom,
        vertical = Math.abs(camera.matrixWorld.elements[6] ?? 1),
        reach = Math.min(
          1024,
          2 **
            Math.ceil(
              Math.log2(Math.max(32, width, height / Math.max(0.15, vertical))),
            ),
        );
      particles.geometry.instanceCount = Math.max(
        1,
        Math.ceil(
          Math.min(
            capacity,
            quality === "high" ? 1152 : quality === "low" ? 128 : 384,
          ) * strength,
        ),
      );
      uniforms.time.value = (((frame.now % 4096000) + 4096000) % 4096000) / 1000;
      uniforms.mode.value =
        weather.kind === "rain" ? 1 : weather.kind === "snow" ? 2 : 3;
      uniforms.brightness.value = clamp(
        Number.isFinite(brightness) ? brightness : 1,
        0,
        1,
      );
      uniforms.centre.value.copy(target);
      // Keep local precipitation dense around the line of sight. A close
      // perspective view only sees a sliver of the overhead weather volume.
      const close = "fov" in camera && height < 13;
      const extent = close ? 18 : reach;
      uniforms.centre.value.y += close ? 3 : 12;
      uniforms.extent.value.set(extent, close ? 12 : 32, extent);
      uniforms.right.value.setFromMatrixColumn(camera.matrixWorld, 0);
      uniforms.up.value.setFromMatrixColumn(camera.matrixWorld, 1);
      uniforms.pixelSize.value = 1 / Math.max(0.001, pixelsPerMetre);
    },
  };
};

const vertex = `
  attribute vec4 seed;
  uniform float time, mode, pixelSize;
  uniform vec3 centre, extent, right, up;
  varying vec2 vUv;
  void main(){
    vUv=uv;
    bool rain=mode<1.5, snow=mode>1.5&&mode<2.5;
    vec3 speed=rain?vec3(-4.,-16.,0.):snow?vec3(-1.,-2.,0.):vec3(-8.,-.5,0.);
    vec3 at=seed.xyz*extent+speed*time;
    if(snow){at.x+=sin(time*.392699+seed.w*6.28318)*.4;at.z+=cos(time*.392699+seed.x*6.28318)*.4;}
    at=mod(at-centre+extent*.5,extent)+centre-extent*.5;
    bool street=extent.y<20.;
    float width=rain?max(street?.012:.018,pixelSize*.65):snow?max(street?.038:.06,pixelSize*1.1):max(.1,pixelSize*1.5);
    float height=rain?(street?.34:.55):width;
    vec3 rise=rain?vec3(.12,1.,0.):up;
    vec3 point=at+right*position.x*width+rise*position.y*height;
    vec4 view=viewMatrix*vec4(point,1.);
    gl_Position=projectionMatrix*view;
    if(street && view.z>-.95)gl_Position=vec4(2.,2.,2.,1.);
  }
`;
const fragment = `
  uniform float mode,brightness;
  varying vec2 vUv;
  void main(){
    bool rain=mode<1.5,snow=mode>1.5&&mode<2.5;
    float edge=rain?(1.-smoothstep(.2,.5,abs(vUv.x-.5)))*sin(vUv.y*3.14159)
      :1.-smoothstep(.12,.25,dot(vUv-.5,vUv-.5));
    vec3 colour=(rain?vec3(.7,.82,.95):snow?vec3(.95,.97,1.):vec3(.77,.64,.41))*(.4+.6*brightness);
    gl_FragColor=vec4(colour,edge*(rain?.45:snow?.8:.22));
  }
`;
