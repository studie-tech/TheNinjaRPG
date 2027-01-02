import { Box3, Group, InstancedMesh, Vector3 } from "three";
import type { HomeType } from "@/drizzle/constants";
import type { HomeFurniture } from "@/libs/home";
import { getHomePlacementRoom } from "@/libs/homeProperty";
import type {
  HomeModelBounds,
  HomeSupportBounds,
} from "@/libs/rendering/world3d/homeLayout";
import {
  homeProjectedBounds,
  homeWorldFurnitureMatrix,
} from "@/libs/rendering/world3d/homeLayout";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import type { ModelMediaReference } from "@/libs/rendering/world3d/modelMedia";
import {
  acquireModelMedia,
  batchModelUpdates,
} from "@/libs/rendering/world3d/modelMedia";
import { configurePropSurface } from "@/libs/rendering/world3d/propSurface";
import { bundledMediaKey, transformImageUrl } from "@/utils/image";
import type { HomePlacement } from "@/validators/home";

/** Bind authored furniture to exact content artwork; a staff-created skin never silently changes identity. */
export const nativeHomeFurniture = (
  furniture: Pick<HomeFurniture, "itemId" | "image" | "views">,
  definitions: Readonly<Record<string, NativeHomeFurniture>>,
) => {
  const definition = definitions[furniture.itemId],
    key = (image: string) => bundledMediaKey(transformImageUrl(image));
  return definition &&
    key(definition.image) === key(furniture.image) &&
    Object.entries(furniture.views).every(([angle, view]) => {
      const source = definition.views[angle as keyof typeof definition.views];
      return source && key(source) === key(view.image);
    })
    ? definition
    : undefined;
};

/** Share each selected design across owned copies, keeping geometry out of the server and idle frame loop. */
export const createHomeFurnitureModels = (
  definitions: Readonly<Record<string, NativeHomeFurniture>>,
  options: {
    homeType: HomeType;
    floorY: number;
    yardY: number;
    signal: AbortSignal;
    invalidate: () => void;
    onError: (error: unknown) => void;
  },
) => {
  options.signal.throwIfAborted();
  const container = new Group(),
    entries = new Map<string, Entry>(),
    bounds = new Map<string, ReturnType<typeof homeProjectedBounds>>(),
    contacts: { bounds: Box3; outdoor: boolean }[] = [],
    objects = new Map<string, Box3>(),
    fallbackIds = new Set<string>();
  let disposed = false,
    current: {
      furniture: readonly HomeFurniture[];
      placements: readonly HomePlacement[];
    } = {
      furniture: [],
      placements: [],
    },
    retry: ReturnType<typeof setTimeout> | undefined;
  const release = (entry: Entry) => {
    if (entry.released) return;
    entry.released = true;
    entry.pool?.dispose();
    entry.lease.release(options.signal);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(retry);
    for (const entry of entries.values()) release(entry);
    entries.clear();
    contacts.length = 0;
    bounds.clear();
    objects.clear();
    fallbackIds.clear();
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const render = () => {
    contacts.length = 0;
    bounds.clear();
    objects.clear();
    fallbackIds.clear();
    const furniture = new Map(current.furniture.map((piece) => [piece.id, piece]));
    for (const placement of current.placements) {
      const piece = furniture.get(placement.id);
      if (
        piece &&
        (!nativeHomeFurniture(piece, definitions) || entries.get(piece.itemId)?.failed)
      )
        fallbackIds.add(piece.id);
    }
    for (const [id, entry] of entries) {
      const pool = entry.pool,
        definition = definitions[id];
      if (!pool || !definition || entry.released) continue;
      const placements = current.placements.flatMap((placement) => {
        const piece = furniture.get(placement.id);
        return piece?.itemId === id && !fallbackIds.has(piece.id)
          ? [{ piece, placement }]
          : [];
      });
      pool.begin(placements.length);
      pool.container.traverse((part) => {
        if (part instanceof InstancedMesh) part.castShadow = true;
      });
      for (const { piece, placement } of placements) {
        const matrix = homeWorldFurnitureMatrix(
          options.homeType,
          piece,
          placement,
          definition.bounds,
          getHomePlacementRoom(placement) === "yard" ? options.yardY : options.floorY,
          definition.support,
        );
        pool.add(matrix);
        if (!piece.isFloor) {
          const { min, max } = definition.support;
          contacts.push({
            bounds: new Box3(
              new Vector3(min[0], 0, min[1]),
              new Vector3(max[0], 0, max[1]),
            ).applyMatrix4(matrix),
            outdoor: getHomePlacementRoom(placement) === "yard",
          });
        }
        const box = new Box3(
          new Vector3(...definition.bounds.min),
          new Vector3(...definition.bounds.max),
        ).applyMatrix4(matrix);
        objects.set(piece.id, box);
        bounds.set(piece.id, homeProjectedBounds(options.homeType, box));
      }
      pool.commit();
    }
  };
  const invalidate = batchModelUpdates(() => {
    if (disposed) return;
    render();
    options.invalidate();
  }, options.onError);
  const sync = (next: typeof current) => {
    if (disposed) return;
    current = next;
    const placed = new Set(next.placements.map(({ id }) => id)),
      wanted = new Set(
        next.furniture.flatMap((piece) =>
          placed.has(piece.id) && nativeHomeFurniture(piece, definitions)
            ? [piece.itemId]
            : [],
        ),
      );
    for (const [id, entry] of entries)
      if (!wanted.has(id)) {
        release(entry);
        entries.delete(id);
      }
    for (const id of wanted) {
      const existing = entries.get(id),
        definition = definitions[id];
      if (!definition) continue;
      if (existing && (!existing.retryAt || Date.now() < existing.retryAt)) continue;
      if (existing) release(existing);
      const entry: Entry = {
        lease: acquireModelMedia(definition.media),
        released: false,
        failed: existing?.failed ?? false,
      };
      entries.set(id, entry);
      void entry.lease.resource
        .then((source) => {
          if (disposed || entry.released || entries.get(id) !== entry) return;
          entry.pool = createWorldModelInstances(
            source.scene,
            1,
            undefined,
            configurePropSurface,
          );
          entry.failed = false;
          container.add(entry.pool.container);
          invalidate();
        })
        .catch((error: unknown) => {
          if (disposed || entry.released || entries.get(id) !== entry) return;
          release(entry);
          entry.failed = true;
          entry.retryAt = Date.now() + 30000;
          options.onError(error);
          clearTimeout(retry);
          retry = setTimeout(() => {
            retry = undefined;
            sync(current);
          }, 30000);
          invalidate();
        });
    }
    render();
  };
  return { container, dispose, sync, bounds, objects, contacts, fallbackIds };
};

export type NativeHomeFurniture = {
  media: ModelMediaReference;
  bounds: HomeModelBounds;
  support: HomeSupportBounds;
  image: string;
  views: Partial<Record<"90" | "180" | "270", string>>;
};
type Entry = {
  lease: ReturnType<typeof acquireModelMedia>;
  pool?: ReturnType<typeof createWorldModelInstances>;
  released: boolean;
  failed: boolean;
  retryAt?: number;
};
