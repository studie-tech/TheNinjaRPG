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
import {
  HOME_FLOOR_TILES,
  HOME_WALL_PAINTS,
  WORLD_CYCLE_TRANSITION_SECONDS,
} from "@/drizzle/constants";
import { getWorldCyclePosition } from "@/libs/dayNight";
import type { HomeFurniture } from "@/libs/home";
import type { HomeCamera } from "@/libs/homeProperty";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { acquireWorldTexture } from "@/libs/rendering/world3d/billboard";
import type { NativeHomeFurniture } from "@/libs/rendering/world3d/homeFurniture";
import { createHomeFurnitureModels } from "@/libs/rendering/world3d/homeFurniture";
import { createHomeGarden } from "@/libs/rendering/world3d/homeGarden";
import { prepareHomeGround } from "@/libs/rendering/world3d/homeGround";
import {
  HOME_WORLD_PITCH,
  HOME_WORLD_WIDTH,
  homeWorldCamera,
} from "@/libs/rendering/world3d/homeLayout";
import {
  homeRoomBounds,
  prepareHomeLighting,
} from "@/libs/rendering/world3d/homeLighting";
import type { createHomeWalk, HomeVisitor } from "@/libs/rendering/world3d/homeWalk";
import type { ModelMediaReference } from "@/libs/rendering/world3d/modelMedia";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import {
  lightOutdoorScene,
  outdoorSunlight,
  villageLightLevel,
} from "@/libs/rendering/world3d/outdoorLight";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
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
    height: (width) => options.mount.clientHeight || width / plan.aspectRatio,
  });
  game.controls.enabled = false;
  game.canvas.tabIndex = -1;
  game.canvas.style.pointerEvents = "none";
  game.canvas.setAttribute("aria-label", "Three-dimensional furnished home");
  game.scene.fog = null;
  const interiorFill = new Color("#ffe4c5"),
    woodBounce = new Color("#996143");
  const lease = acquireModelMedia(property.media),
    materials = new Set<Material>(),
    timber: MeshStandardMaterial[] = [],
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
  const yardLights: ReturnType<typeof prepareHomeGround>[] = [];
  let terrain = STRUCTURE_GROUND_TERRAIN[options.state.biome];
  let garden = createHomeGarden(options.homeType, terrain);
  const gardenMap = { value: garden.map };
  game.scene.add(garden.mesh);
  let walk: Awaited<ReturnType<typeof createHomeWalk>> | undefined;
  let state = options.state,
    disposed = false,
    furniture: ReturnType<typeof createHomeFurnitureModels> | undefined,
    roomLight: ReturnType<typeof prepareHomeLighting> | undefined,
    propertyRoot:
      | Awaited<ReturnType<typeof acquireModelMedia>["resource"]>["scene"]
      | undefined,
    wake: ReturnType<typeof setTimeout> | undefined;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(wake);
    walk?.dispose();
    furniture?.dispose();
    garden.dispose();
    propertyRoot?.removeFromParent();
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
    const mode = options.signal.aborted ? "cancelQueued" : undefined;
    for (const entry of textures.values()) {
      entry.texture?.dispose();
      entry.lease.release(mode);
    }
    lease.release(mode);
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
  const matchesCamera = (camera: HomeCamera) =>
    camera.x === state.camera.x &&
    camera.y === state.camera.y &&
    camera.scale === state.camera.scale;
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
    const ground =
      terrain === "snow" ? "#b3c9df" : terrain === "dessert" ? "#c9ab7f" : "#819356";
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
    const date = game.visualEffects.dayNight
      ? new Date(Date.now() - options.getTimeDiff())
      : null;
    const sun = outdoorSunlight(date);
    lightOutdoorScene(
      game,
      game.controls.target,
      sun,
      undefined,
      undefined,
      walk?.climate,
    );
    // The open dollhouse keeps the same sun azimuth as the sector. A higher
    // fill angle keeps the cutaway walls from darkening an entire room.
    const { sun: key } = game.lighting;
    if (!walk) key.position.y = Math.max(key.position.y, game.controls.target.y + 34);
    key.shadow.radius = walk ? 1.25 : 2.2;
    // Warm indoor bounce keeps shelves and furniture legible without a light per room.
    const night = 1 - sun.day;
    const warmth = game.visualEffects.localLights
      ? walk
        ? villageLightLevel(sun, walk.climate)
        : night
      : 0;
    const { ambient } = game.lighting;
    ambient.color.lerp(interiorFill, (walk ? 0.12 : 0.32) * warmth);
    ambient.groundColor.lerp(woodBounce, 0.65 * warmth);
    if (!walk) ambient.intensity += 0.22 * night + 0.19 * warmth;
    const main = state.styles.find(({ room }) => room === "main");
    garden.update(warmth, game.detail, HOME_WALL_PAINTS[main?.paint ?? "ivory"]);
    for (const light of yardLights) light(terrain, warmth);
    roomLight?.(game.visualEffects.sunlight ? sun.day : 0, warmth, game.detail);
    if (walk) walk.update(sun, warmth);
    else game.renderNow();
    if (date) {
      const { phaseDuration, phaseOffset } = getWorldCyclePosition(date);
      const transition =
        phaseDuration - phaseOffset - WORLD_CYCLE_TRANSITION_SECONDS * 1000;
      // Static rooms can sleep between transitions. Wake precisely at the fade.
      wake = setTimeout(refresh, transition > 0 ? Math.min(60_000, transition) : 250);
    }
  };
  try {
    const source = await lease.resource;
    options.signal.throwIfAborted();
    propertyRoot = source.scene.clone(true);
    propertyRoot.updateMatrixWorld(true);
    propertyRoot.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      if (
        options.homeType === "NONE" &&
        (node.name === "tent-canvas" || node.name === "property-verandas")
      ) {
        node.visible = false;
        return;
      }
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
      if (node.name.startsWith("property-garden")) {
        for (const material of owned)
          if (material instanceof MeshStandardMaterial)
            yardLights.push(prepareHomeGround(material, gardenMap, true));
      }
      if (node.name.startsWith("property-timber")) {
        for (const material of owned)
          if (material instanceof MeshStandardMaterial && material.vertexColors)
            timber.push(material);
      }
      if (!surface || !["ground", "floor", "wall"].includes(surface.kind ?? "")) return;
      const kind = surface.kind as "ground" | "floor" | "wall";
      if (kind === "ground") {
        // Cover the complete overview behind the measured yard and camera limits.
        node.scale.x *= 1.05;
        node.scale.z *= 1.18;
      }
      if (kind === "floor") {
        const geometry = node.geometry.clone(),
          positions = geometry.getAttribute("position"),
          uv = new Float32BufferAttribute(new Float32Array(positions.count * 2), 2),
          point = new Vector3();
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
          uv.setXY(i, point.x / 2, point.z / 1.5);
        }
        // The extra contour in the starter floor is an outdoor landing. Its
        // full width is supported by the veranda, separate from the indoor tile.
        if (options.homeType === "NONE" && geometry.index) {
          const indoor: number[] = [];
          const index = geometry.index;
          for (let j = 0; j < index.count; j += 3) {
            const a = index.getX(j),
              b = index.getX(j + 1),
              c = index.getX(j + 2);
            if (Math.min(uv.getY(a), uv.getY(b), uv.getY(c)) * 1.5 < -1.2)
              indoor.push(a, b, c);
          }
          geometry.setIndex(indoor);
        }
        geometry.setAttribute("uv", uv);
        node.geometry = geometry;
        geometries.add(geometry);
      }
      const selected = owned.filter(
        (material): material is MeshStandardMaterial =>
          material instanceof MeshStandardMaterial,
      );
      for (const material of selected) {
        if (kind === "ground") yardLights.push(prepareHomeGround(material, gardenMap));
        material.needsUpdate = true;
      }
      surfaces.push({ mesh: node, kind, room: surface.room, materials: selected });
    });
    roomLight = prepareHomeLighting(surfaces, timber, gardenMap);
    game.scene.add(propertyRoot);
    furniture = createHomeFurnitureModels(options.models.furniture, {
      homeType: options.homeType,
      floorY: property.floorY,
      yardY: property.yardY,
      signal: options.signal,
      invalidate: () => {
        if (!furniture || disposed) return;
        garden.contacts(furniture.contacts);
        options.onLayout(new Map(furniture.bounds), new Set(furniture.fallbackIds));
        refresh();
      },
      // Existing item controls remain usable while optional furniture media retries.
      onError: (error) =>
        reportRendererFailure(error, { surface: "home", phase: "init" }),
    });
    game.scene.add(furniture.container);
    furniture.sync(state);
    garden.contacts(furniture.contacts);
    options.onLayout(new Map(furniture.bounds), new Set(furniture.fallbackIds));
    game.setOnChange(refresh);
    refresh();
    return {
      dispose,
      refresh,
      /** Walking borrows the live property and releases only the visitor and controls on exit. */
      explore: async (visitor: HomeVisitor, signal: AbortSignal) => {
        const { createHomeWalk } = await import("@/libs/rendering/world3d/homeWalk");
        signal.throwIfAborted();
        if (!furniture || !propertyRoot || disposed) return;
        const tour = await createHomeWalk({
          game,
          visitor,
          signal,
          homeType: options.homeType,
          property,
          propertyRoot,
          garden,
          furniture,
          terrain,
          rooms: homeRoomBounds(surfaces),
        });
        if (signal.aborted || disposed) {
          tour.dispose();
          return;
        }
        walk = tour;
        signal.addEventListener(
          "abort",
          () => {
            if (walk !== tour) return;
            walk = undefined;
            tour.dispose();
            if (!disposed) {
              game.setOnChange(refresh);
              refresh();
            }
          },
          { once: true },
        );
        game.setOnChange(refresh);
        refresh();
        return tour;
      },
      /** Apply confirmed or draft placements without another database read or renderer allocation. */
      update: (next: NativeHomeState) => {
        if (disposed || !furniture) return;
        // Camera gestures and lighting changes leave world-space placements intact.
        const layoutChanged =
          next.placements !== state.placements || next.furniture !== state.furniture;
        // React commits the same camera already presented during the gesture.
        if (
          !layoutChanged &&
          matchesCamera(next.camera) &&
          next.styles === state.styles &&
          next.biome === state.biome
        )
          return;
        state = next;
        const surface = STRUCTURE_GROUND_TERRAIN[state.biome];
        const terrainChanged = terrain !== surface;
        if (terrainChanged) {
          terrain = surface;
          garden.dispose();
          garden = createHomeGarden(options.homeType, terrain);
          gardenMap.value = garden.map;
          game.scene.add(garden.mesh);
        }
        if (layoutChanged) furniture.sync(next);
        if (layoutChanged || terrainChanged) garden.contacts(furniture.contacts);
        if (layoutChanged) {
          options.onLayout(new Map(furniture.bounds), new Set(furniture.fallbackIds));
        }
        refresh();
      },
      /** Pointer gestures update the retained native camera without a React render per movement. */
      setCamera: (camera: HomeCamera) => {
        if (matchesCamera(camera)) return;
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
