import { Box3, BufferAttribute, BufferGeometry, Vector3 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";

/** Prepare immutable attributes and draw ranges before transferring a sector.
 * All fields on each pass are typed arrays owned by that pass. */
export const terrainBuffers = (
  ground: Faces,
  lake: Faces,
  transition: Uint8Array<ArrayBuffer>,
  ice: IceCell[],
  tiles: TerrainHex[],
) => {
  const solid = finish(
    ground,
    ice.filter((cell) => !cell.water),
    true,
  );
  const water = finish(
    lake,
    ice.filter((cell) => cell.water),
    false,
  );
  const live = new Uint8Array(water.positions.length / 3);
  for (const [triangle, owner] of water.tileIndices.entries())
    if (!tiles[owner]?.frozen) live.fill(255, triangle * 3, triangle * 3 + 3);
  const count = solid.positions.length / 3;
  const stride = terrainBlockSize(count, true);
  const back =
    solid.blocks.length && count < 65535
      ? sharedCorners(solid, transition, stride)
      : new Uint8Array();
  // PCF renders back faces. Upward caps never cast into a map lit from above.
  const indices: number[] = [],
    offsets: number[] = [];
  if (solid.blocks.length) {
    for (let i = 0; i < count; i += 3) {
      if (i % stride === 0) offsets.push(indices.length);
      const n = i * 3;
      if (solid.normals[n] || solid.normals[n + 2] || (solid.normals[n + 1] ?? 0) <= 0)
        indices.push(i, i + 1, i + 2);
    }
    offsets.push(indices.length);
  }
  const depth = count < 65535 ? new Uint16Array(indices) : new Uint32Array(indices);
  return {
    solid: { ...solid, transition, back, depth, offsets: new Uint32Array(offsets) },
    water: { ...water, live },
  };
};

/** The solid pass compacts small blocks into a 16-bit index. Other passes use contiguous spans. */
export const terrainBlockSize = (count: number, solid: boolean) =>
  (solid && count < 65535 ? 16 : 128) * 3;

const finish = (source: Faces, cells: IceCell[], solid: boolean) => {
  const positions = new Float32Array(source.positions);
  const geometry = new BufferGeometry();
  const vertices = new BufferAttribute(positions, 3);
  geometry.setAttribute("position", vertices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute("normal").array as Float32Array<ArrayBuffer>;
  // The renderer also asks for the centre when sorting, even with box culling.
  geometry.computeBoundingSphere();
  const sphere = new Float64Array(4);
  if (geometry.boundingSphere) {
    geometry.boundingSphere.center.toArray(sphere);
    sphere[3] = geometry.boundingSphere.radius;
  }
  const stride = terrainBlockSize(vertices.count, solid);
  const blocks = new Float32Array(
    vertices.count > 128 * 3 ? Math.ceil(vertices.count / stride) * 6 : 0,
  );
  const box = new Box3(),
    point = new Vector3();
  for (let i = 0; i < blocks.length; i += 6) {
    box.makeEmpty();
    const first = (i / 6) * stride,
      end = Math.min(first + stride, vertices.count);
    for (let j = first; j < end; j++)
      box.expandByPoint(point.fromBufferAttribute(vertices, j));
    box.min.toArray(blocks, i);
    box.max.toArray(blocks, i + 3);
  }
  const tileIndices = new Uint32Array(source.tileIndices);
  return {
    positions,
    normals,
    sphere,
    blocks,
    tileIndices,
    shore: new Uint8Array(source.shore),
    colours: new Float32Array(source.colours),
    coordinates: iceCoordinates(positions, tileIndices, cells),
  };
};

// Tile-relative XZ and the six shore bits leave enclosed ice clear without subdivision.
const iceCoordinates = (
  positions: Float32Array,
  tileIndices: Uint32Array,
  cells: IceCell[],
) => {
  if (!cells.length) return new Int8Array();
  const cellByTile = new Map(cells.map((cell) => [cell.tile, cell]));
  const coordinates = new Int8Array(positions.length);
  const halfHeight = (WORLD_HEX_RADIUS * Math.sqrt(3)) / 2;
  for (const [triangle, owner] of tileIndices.entries()) {
    const cell = cellByTile.get(owner);
    if (!cell) continue;
    for (let i = triangle * 9; i < triangle * 9 + 9; i += 3) {
      const x = positions[i],
        z = positions[i + 2];
      if (x === undefined || z === undefined) continue;
      coordinates[i] = Math.round(((x - cell.x) * 126) / WORLD_HEX_RADIUS);
      coordinates[i + 1] = Math.round(((z - cell.z) * 126) / halfHeight);
      coordinates[i + 2] = 1 + cell.banks;
    }
  }
  return coordinates;
};

// Adjacent triangles in a cap fan or a cliff quad share an edge.
// Reuse those two corners only when all attributes agree, including ice,
// shore and palette data. The first face in each culling block stands alone.
const sharedCorners = (
  {
    positions: position,
    normals: normal,
    colours: colour,
    shore,
    coordinates: ice,
  }: ReturnType<typeof finish>,
  transition: Uint8Array,
  stride: number,
) => {
  const back = new Uint8Array(position.length / 3);
  const triple = (array: ArrayLike<number>, a: number, b: number) =>
    array[a] === array[b] &&
    array[a + 1] === array[b + 1] &&
    array[a + 2] === array[b + 2];
  const same = (i: number, j: number) => {
    const a = 3 * i,
      b = 3 * j;
    return (
      triple(position, a, b) &&
      triple(normal, a, b) &&
      triple(colour, a, b) &&
      shore[i] === shore[j] &&
      triple(transition, 4 * i, 4 * j) &&
      transition[4 * i + 3] === transition[4 * j + 3] &&
      (!ice.length || triple(ice, a, b))
    );
  };
  for (let i = 3; i < back.length; i += 3) {
    if (i % stride === 0) continue;
    if (same(i, i - 3) && same(i + 1, i - 1)) {
      back[i] = (back[i - 3] ?? 0) + 3;
      back[i + 1] = 2;
    } else if (same(i, i - 1) && same(i + 1, i - 2)) {
      back[i] = 1;
      back[i + 1] = (back[i - 2] ?? 0) + 3;
    }
  }
  return back;
};

type Faces = {
  positions: number[];
  colours: number[];
  shore: number[];
  tileIndices: number[];
};
type IceCell = { tile: number; x: number; z: number; banks: number; water: boolean };
