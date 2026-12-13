import type { BufferGeometry, Material, Texture } from "three";
import {
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  Vector3,
} from "three";
import type { CombatBiome, HomeType } from "@/drizzle/constants";
import { HOME_FLOOR_TILES, HOME_WALL_PAINTS } from "@/drizzle/constants";
import type { HomeFurniture } from "@/libs/home";
import type { HomeCamera } from "@/libs/homeProperty";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { acquireWorldTexture } from "@/libs/rendering/world3d/billboard";
import type { NativeHomeFurniture } from "@/libs/rendering/world3d/homeFurniture";
import { createHomeFurnitureModels } from "@/libs/rendering/world3d/homeFurniture";
import {
  HOME_WORLD_PITCH,
  HOME_WORLD_WIDTH,
  homeWorldCamera,
} from "@/libs/rendering/world3d/homeLayout";
import type { ModelMediaReference } from "@/libs/rendering/world3d/modelMedia";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import { STRUCTURE_GROUND_TERRAIN } from "@/libs/sector-map/terrains";
import type { HomePlacement, HomeRoomStyle } from "@/validators/home";

/** Render the residence on demand, retaining the shared saved-coordinate frame and independent furniture ownership. */
export const createHomeScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  homeType: HomeType;
  models: HomeModels;
  state: NativeHomeState;
  getTimeDiff: () => number;
  onLayout: (
    bounds: ReadonlyMap<string, HomeVisibleBounds>,
    fallbackIds: ReadonlySet<string>,
  ) => void;
  onError: (error: unknown) => void;
}) => {
  options.signal.throwIfAborted();
  const plan = HOME_ART_PLANS[options.homeType],
    property = options.models.properties[options.homeType];
  if (!property) throw new Error("This home needs its published native property");
  const game = createWorldScene({
    ...options,
    surface: "home",
    height: (width) => width / plan.aspectRatio,
  });
  game.controls.enabled = false;
  game.canvas.tabIndex = -1;
  game.canvas.style.pointerEvents = "none";
  game.canvas.setAttribute("aria-label", "Three-dimensional furnished home");
  game.scene.fog = null;
  const lease = acquireModelMedia(property.media),
    materials = new Set<Material>(),
    geometries = new Set<BufferGeometry>(),
    textures = new Map<
      string,
      { lease: ReturnType<typeof acquireWorldTexture>; texture?: Texture }
    >(),
    surfaces: {
      mesh: Mesh;
      kind: "ground" | "wall" | "floor";
      room?: string;
      materials: MeshStandardMaterial[];
    }[] = [];
  let state = options.state,
    disposed = false,
    furniture: ReturnType<typeof createHomeFurnitureModels> | undefined,
    propertyRoot:
      | Awaited<ReturnType<typeof acquireModelMedia>["resource"]>["scene"]
      | undefined,
    wake: ReturnType<typeof setTimeout> | undefined;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(wake);
    furniture?.dispose();
    propertyRoot?.removeFromParent();
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const entry of textures.values()) {
      entry.texture?.dispose();
      entry.lease.release();
    }
    lease.release();
    game.dispose();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const texture = (name: keyof typeof HOME_FLOOR_TILES) => {
    const url = HOME_FLOOR_TILES[name];
    if (!url) return undefined;
    const held = textures.get(name);
    if (held) return held.texture;
    const entry: { lease: ReturnType<typeof acquireWorldTexture>; texture?: Texture } =
      { lease: acquireWorldTexture(url, 512) };
    textures.set(name, entry);
    void entry.lease.resource
      .then((source) => {
        if (disposed) return;
        const map = source.clone();
        map.wrapS = map.wrapT = RepeatWrapping;
        map.needsUpdate = true;
        entry.texture = map;
        refresh();
      })
      .catch((error: unknown) => {
        // The authored floor remains visible and decoration remains usable when an optional finish fails.
        if (!disposed) reportRendererFailure(error, { surface: "home", phase: "init" });
      });
    return undefined;
  };
  const refresh = () => {
    if (disposed) return;
    clearTimeout(wake);
    if (!game.isActive()) return;
    const view = homeWorldCamera(options.homeType, state.camera);
    game.camera.left = -HOME_WORLD_WIDTH / 2;
    game.camera.right = HOME_WORLD_WIDTH / 2;
    game.camera.top = HOME_WORLD_WIDTH / plan.aspectRatio / 2;
    game.camera.bottom = -HOME_WORLD_WIDTH / plan.aspectRatio / 2;
    game.camera.zoom = view.zoom;
    game.camera.position
      .copy(view.target)
      .add(
        new Vector3(
          0,
          Math.sin(HOME_WORLD_PITCH) * 30,
          Math.cos(HOME_WORLD_PITCH) * 30,
        ),
      );
    game.controls.target.copy(view.target);
    game.camera.lookAt(view.target);
    game.camera.updateProjectionMatrix();
    game.camera.updateMatrixWorld(true);
    const terrain = STRUCTURE_GROUND_TERRAIN[state.biome],
      snow = terrain === "snow",
      sand = terrain === "dessert",
      ground = snow ? "#dddfe0" : sand ? "#baa477" : "#849368";
    game.scene.background = new Color(ground);
    for (const surface of surfaces) {
      const style = state.styles.find(({ room }) => room === surface.room);
      for (const material of surface.materials) {
        if (surface.kind === "ground" || surface.kind === "wall") {
          material.vertexColors = false;
          material.color.set(
            surface.kind === "ground"
              ? ground
              : HOME_WALL_PAINTS[style?.paint ?? "ivory"],
          );
        } else {
          const finish = style?.floor ?? "original",
            map = texture(finish);
          if (material.map !== (map ?? null)) {
            material.map = map ?? null;
            material.vertexColors = !map;
            material.color.set(0xffffff);
            material.needsUpdate = true;
          }
        }
      }
    }
    const sunlight = worldSunlight(
      game.visualEffects.dayNight ? new Date(Date.now() - options.getTimeDiff()) : null,
    );
    game.setShadows(
      game.visualEffects.shadows && game.visualEffects.sunlight && sunlight.day > 0.02,
    );
    game.lighting.sun.intensity = game.visualEffects.sunlight
      ? 0.1 + sunlight.day * 2.9
      : 0;
    // Broad interior fill preserves furniture and controls at night without a light per furnishing.
    game.lighting.ambient.intensity = 1.3 + sunlight.day * 0.7;
    game.lighting.sun.target.position.set(0, 0, 0);
    game.lighting.sun.position.set(sunlight.x * 35, sunlight.z * 35, -sunlight.y * 35);
    game.renderNow();
    if (game.visualEffects.dayNight) wake = setTimeout(refresh, 60_000);
  };
  try {
    const source = await lease.resource;
    options.signal.throwIfAborted();
    propertyRoot = source.scene.clone(true);
    propertyRoot.updateMatrixWorld(true);
    propertyRoot.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const owned = (
        Array.isArray(node.material) ? node.material : [node.material]
      ).map((material) => {
        const clone = material.clone();
        materials.add(clone);
        return clone;
      });
      const first = owned[0];
      if (!first) throw new Error("Native home geometry needs a material");
      node.material = Array.isArray(node.material) ? owned : first;
      node.castShadow = node.receiveShadow = true;
      const surface = node.userData.homeSurface as
        | { kind?: string; room?: string }
        | undefined;
      if (!surface || !["ground", "floor", "wall"].includes(surface.kind ?? "")) return;
      const kind = surface.kind as "ground" | "floor" | "wall";
      if (kind === "floor") {
        const geometry = node.geometry.clone(),
          positions = geometry.getAttribute("position"),
          uv = new Float32BufferAttribute(new Float32Array(positions.count * 2), 2),
          point = new Vector3();
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
          uv.setXY(i, point.x / 2, point.z / 1.5);
        }
        geometry.setAttribute("uv", uv);
        node.geometry = geometry;
        geometries.add(geometry);
      }
      const selected = owned.filter(
        (material): material is MeshStandardMaterial =>
          material instanceof MeshStandardMaterial,
      );
      for (const material of selected) material.needsUpdate = true;
      surfaces.push({ mesh: node, kind, room: surface.room, materials: selected });
    });
    game.scene.add(propertyRoot);
    furniture = createHomeFurnitureModels(options.models.furniture, {
      homeType: options.homeType,
      floorY: property.floorY,
      yardY: property.yardY,
      signal: options.signal,
      invalidate: () => {
        if (!furniture || disposed) return;
        options.onLayout(new Map(furniture.bounds), new Set(furniture.fallbackIds));
        refresh();
      },
      // Existing item controls remain usable while optional furniture media retries.
      onError: (error) =>
        reportRendererFailure(error, { surface: "home", phase: "init" }),
    });
    game.scene.add(furniture.container);
    furniture.sync(state);
    options.onLayout(new Map(furniture.bounds), new Set(furniture.fallbackIds));
    game.setOnChange(refresh);
    refresh();
    return {
      dispose,
      /** Apply confirmed or draft placements without another database read or renderer allocation. */
      update: (next: NativeHomeState) => {
        if (disposed || !furniture) return;
        state = next;
        furniture.sync(next);
        options.onLayout(new Map(furniture.bounds), new Set(furniture.fallbackIds));
        refresh();
      },
      /** Pointer gestures update the retained native camera without a React render per movement. */
      setCamera: (camera: HomeCamera) => {
        state = { ...state, camera };
        refresh();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

export type HomeModels = {
  properties: Record<
    HomeType,
    { media: ModelMediaReference; floorY: number; yardY: number }
  >;
  furniture: Record<string, NativeHomeFurniture>;
};
export type NativeHomeState = {
  camera: HomeCamera;
  biome: CombatBiome;
  furniture: readonly HomeFurniture[];
  placements: readonly HomePlacement[];
  styles: readonly HomeRoomStyle[];
};
export type HomeVisibleBounds = { x: number; y: number; width: number; height: number };
