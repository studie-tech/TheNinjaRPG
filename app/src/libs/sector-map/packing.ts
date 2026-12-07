import type {
  NormalizedSectorMap,
  NormalizedSectorObject,
  NormalizedSectorTile,
} from "@/libs/sector-map/types";

/**
 * Wire format for published sector maps sent to the travel client. A map holds
 * hundreds of tiles drawn from a handful of terrain kinds and thousands of
 * decorations drawn from a handful of assets, so the verbose JSON repeats the
 * same keys and strings for every cell. The packed form stores each distinct
 * tile and object kind once and refers to it by index.
 *
 * The per-cell index arrays travel as JSON text: superjson walks every array
 * element on both ends, which costs far more than the native JSON codec, while
 * a string is a single value to it.
 *
 * Unpacking yields a map deep-equal to the packed one, so everything after the
 * ingest point works on the ordinary NormalizedSectorMap.
 */
export const SECTOR_MAP_PACKING_VERSION = 1;

/** A tile without its coordinates; tiles sharing one are stored once. */
type PackedTileKind = Omit<NormalizedSectorTile, "x" | "y">;

/** Numeric object fields that vary per placement, in tuple order after x and y. */
const PLACEMENT_FIELDS = ["scale", "offsetX", "offsetY"] as const;
type PlacementField = (typeof PLACEMENT_FIELDS)[number];

/** An object without its id, position or placement fields. */
type PackedObjectKind = Omit<NormalizedSectorObject, PlacementField | "id" | "x" | "y">;

/**
 * One object as `[kind, x, y, scale, offsetX, offsetY]`. An absent placement
 * field is null, and trailing nulls are dropped.
 */
type PackedObject = (number | null)[];

export interface PackedSectorMap
  extends Omit<NormalizedSectorMap, "tiles" | "objects"> {
  packing: typeof SECTOR_MAP_PACKING_VERSION;
  tileKinds: PackedTileKind[];
  /** JSON text of the tileKinds index of every tile, in tile order. */
  tiles: string;
  /** Flat x,y pairs, present only when the tiles are not the row-major grid. */
  tileCoordinates?: number[];
  objectKinds: PackedObjectKind[];
  /** JSON text of every object as a PackedObject, in object order. */
  objects: string;
  /** Object ids, present only when they are not "1".."n" in object order. */
  objectIds?: string[];
}

/** A window entry whose map has been unpacked for the renderers. */
export type WithUnpackedMap<Entry extends { map: PackedSectorMap }> = Omit<
  Entry,
  "map"
> & { map: NormalizedSectorMap };

/** Pack a normalized sector map for the wire; see SECTOR_MAP_PACKING_VERSION. */
export const packSectorMap = (map: NormalizedSectorMap): PackedSectorMap => {
  const { tiles, objects, ...rest } = map;
  const tileKinds = createKindTable<PackedTileKind>();
  const objectKinds = createKindTable<PackedObjectKind>();
  const isRowMajor =
    tiles.length === map.width * map.height &&
    tiles.every(
      (tile, i) => tile.x === i % map.width && tile.y === Math.floor(i / map.width),
    );
  const isSequential = objects.every((object, i) => object.id === String(i + 1));
  const packedObjects = objects.map((object): PackedObject => {
    const { id: _id, x, y, scale, offsetX, offsetY, ...kind } = object;
    const packed = [objectKinds.indexOf(kind), x, y];
    const placement = [scale ?? null, offsetX ?? null, offsetY ?? null];
    while (placement.length > 0 && placement[placement.length - 1] === null) {
      placement.pop();
    }
    return [...packed, ...placement];
  });
  return {
    ...rest,
    packing: SECTOR_MAP_PACKING_VERSION,
    tiles: JSON.stringify(
      tiles.map(({ x: _x, y: _y, ...kind }) => tileKinds.indexOf(kind)),
    ),
    tileKinds: tileKinds.values,
    ...(isRowMajor
      ? {}
      : { tileCoordinates: tiles.flatMap((tile) => [tile.x, tile.y]) }),
    objects: JSON.stringify(packedObjects),
    objectKinds: objectKinds.values,
    ...(isSequential ? {} : { objectIds: objects.map((object) => object.id) }),
  };
};

/** Expand a packed sector map into the normalized map it was packed from. */
export const unpackSectorMap = (packed: PackedSectorMap): NormalizedSectorMap => {
  const {
    packing,
    tileKinds,
    tiles,
    tileCoordinates,
    objectKinds,
    objects,
    objectIds,
    ...rest
  } = packed;
  if (packing !== SECTOR_MAP_PACKING_VERSION) {
    throw new Error(`Unsupported sector map packing ${String(packing)}`);
  }
  const tileIndexes = JSON.parse(tiles) as number[];
  const packedObjects = JSON.parse(objects) as PackedObject[];
  return {
    ...rest,
    tiles: tileIndexes.map((kind, i) => ({
      x: tileCoordinates?.[i * 2] ?? i % rest.width,
      y: tileCoordinates?.[i * 2 + 1] ?? Math.floor(i / rest.width),
      ...(tileKinds[kind] as PackedTileKind),
    })),
    objects: packedObjects.map(([kind, x, y, ...placement], i) => {
      const object: NormalizedSectorObject = {
        id: objectIds?.[i] ?? String(i + 1),
        x: x as number,
        y: y as number,
        ...(objectKinds[kind as number] as PackedObjectKind),
      };
      placement.forEach((value, field) => {
        if (value !== null) object[PLACEMENT_FIELDS[field] as PlacementField] = value;
      });
      return object;
    }),
  };
};

/** Unpack the map of a window entry, keeping its other fields. */
export const unpackSectorEntry = <Entry extends { map: PackedSectorMap }>(
  entry: Entry,
): WithUnpackedMap<Entry> => ({ ...entry, map: unpackSectorMap(entry.map) });

/** Distinct values in first-seen order, looked up by their JSON text. */
const createKindTable = <Kind>() => {
  const values: Kind[] = [];
  const indexes = new Map<string, number>();
  return {
    values,
    indexOf: (kind: Kind) => {
      const key = JSON.stringify(kind);
      let index = indexes.get(key);
      if (index === undefined) {
        index = values.push(kind) - 1;
        indexes.set(key, index);
      }
      return index;
    },
  };
};
