import { BufferAttribute, BufferGeometry, type Matrix4 } from "three";

/**
 * The masonry kit has closed stone courses and 65 mm skirts under the roof
 * tiles. At a distance retain the eaves and exposed corners but omit internal
 * seams. Only indices change, so the palette, normals and silhouette vertices
 * remain those of the authored mesh.
 */
export const createStructureShell = (
  source: BufferGeometry,
  transform: Matrix4,
  detail: "distant" | "street" = "distant",
) => {
  const palette = source.getAttribute("uv");
  const timber = detail === "street" ? palette : undefined;
  const stone = (i: number) =>
    palette.getY(i) === 0.5 &&
    (palette.getX(i) === 0.5 / 64 || palette.getX(i) === 1.5 / 64);
  let regular = detail === "distant" && !!palette;
  const pos = source.getAttribute("position"),
    normal = source.getAttribute("normal"),
    index = source.index;
  const m = transform.elements,
    scale = m[0];
  if (
    !pos?.normalized ||
    !(pos.array instanceof Int16Array) ||
    !normal ||
    !index ||
    source.groups.length ||
    scale <= 0 ||
    scale !== m[5] ||
    scale !== m[10] ||
    m[1] ||
    m[2] ||
    m[4] ||
    m[6] ||
    m[8] ||
    m[9]
  )
    return;
  const x = (i: number) => pos.getX(i) * scale + m[12],
    y = (i: number) => pos.getY(i) * scale + m[13],
    z = (i: number) => pos.getZ(i) * scale + m[14];
  // Two 13-bit ground coordinates per endpoint fit an exact 52-bit edge key.
  // Keep the edge direction: only a join with a tile on both sides is internal.
  const point = (i: number) =>
    (Math.round(pos.getX(i) * 4095) + 4096) * 8192 +
    Math.round(pos.getZ(i) * 4095) +
    4096;
  const edge = (a: number, b: number) => a * 2 ** 26 + b;
  const tops = new Map<number, number>();
  const indices = index.array;
  const courses = new Map<number, number[]>();
  let extentX = 0,
    extentZ = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2),
      p = y(a);
    if (p < 0.54) {
      const high = Math.max(p, y(b), y(c)),
        rise = high - Math.min(p, y(b), y(c));
      if (
        regular &&
        (Math.abs(rise - 0.17) < 0.002 || rise === 0) &&
        stone(a) &&
        stone(b) &&
        stone(c)
      ) {
        // Sculpted courses can share elevations with the rectangular kit.
        // Leave the entire foundation alone if it has sloping returns.
        if (
          rise &&
          !(x(a) === x(b) && x(a) === x(c)) &&
          !(z(a) === z(b) && z(a) === z(c))
        ) {
          regular = false;
          courses.clear();
        } else if (normal.getY(a) > -0.01) {
          // A centroid is only a lookup key. Check all three corners below.
          const key = point(a) + point(b) + point(c);
          const level = Math.round(high / 0.18) - 1;
          let stack = courses.get(key);
          if (!stack) {
            stack = [];
            courses.set(key, stack);
          }
          // Duplicate faces make this column ambiguous.
          stack[level] = stack[level] === undefined ? i : -1;
        }
      }
      if (Math.abs(rise - 0.17) < 0.002) {
        extentX = Math.max(extentX, Math.abs(x(a)));
        extentZ = Math.max(extentZ, Math.abs(z(a)));
      }
    }
    if (p < 1.6 || normal.getY(a) < 0.2) continue;
    const u = point(a),
      v = point(b),
      w = point(c),
      q = y(b),
      r = y(c);
    tops.set(edge(u, v), p + q);
    tops.set(edge(v, w), q + r);
    tops.set(edge(w, u), r + p);
  }
  // The repeated corner of either skirt triangle is the upright edge. The
  // other point can be on the upper or lower rim. Check elevation as well
  // as the footprint so stacked roofs cannot hide one another's edges.
  const internal = (u: number, v: number, p: number, q: number, r: number) => {
    if (Math.abs(Math.abs(p - q) - 0.065) > 0.002) return false;
    const left = tops.get(edge(u, v)),
      right = tops.get(edge(v, u));
    if (left === undefined || right === undefined || Math.abs(left - right) > 0.002)
      return false;
    const gap = left - (Math.max(p, q) + r);
    return Math.abs(gap) < 0.002 || Math.abs(gap - 0.065) < 0.002;
  };
  const courseDepth = (width: number) =>
    Math.abs(width - 0.3) < 0.002 || Math.abs(width - 0.24) < 0.002;
  // Distant mortar seams are subpixel. Join only complete, aligned stacks,
  // keeping their original outer corners, normals and vertical joints.
  const stacked = new Map<number, number>();
  const matches = (a: number, b: number) =>
    x(a) === x(b) && z(a) === z(b) && Math.abs(y(b) - y(a) - 0.18) < 0.002;
  for (const stack of courses.values()) {
    const bottom = stack[0] ?? -1,
      middle = stack[1] ?? -1,
      top = stack[2] ?? -1;
    if (bottom < 0 || middle < 0 || top < 0) continue;
    let aligned = true;
    for (let j = 0; j < 3; j++) {
      const a = index.getX(bottom + j),
        b = index.getX(middle + j),
        c = index.getX(top + j);
      if (
        Math.min(Math.abs(y(a)), Math.abs(y(a) - 0.17)) >= 0.002 ||
        !matches(a, b) ||
        !matches(b, c)
      ) {
        aligned = false;
        break;
      }
    }
    if (!aligned) continue;
    stacked.set(bottom, top);
    stacked.set(middle, -1);
    stacked.set(top, -1);
  }
  const kept = indices.slice();
  let count = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2),
      p = y(a),
      q = y(b),
      r = y(c);
    // The fifth palette swatch marks window timber. Leave every long face
    // of a rail in place; only its narrow end caps meet the frame.
    if (
      timber &&
      Math.floor(timber.getX(a) * 64) === 4 &&
      Math.max(p, q, r) - Math.min(p, q, r) < 0.075 &&
      Math.max(x(a), x(b), x(c)) - Math.min(x(a), x(b), x(c)) < 0.075 &&
      Math.max(z(a), z(b), z(c)) - Math.min(z(a), z(b), z(c)) < 0.075
    )
      continue;
    if (p > 1.6 && Math.abs(normal.getY(a)) < 0.01) {
      const u = point(a),
        v = point(b),
        w = point(c);
      if (
        (u === v && internal(u, w, p, q, r)) ||
        (u === w && internal(u, v, p, r, q)) ||
        (v === w && internal(v, u, q, r, p))
      )
        continue;
    } else if (Math.max(p, q, r) < 0.54 && Math.min(p, q, r) > -0.005) {
      // Keep outer corners closed. Interior blocks can omit their end caps.
      const dx = Math.max(x(a), x(b), x(c)) - Math.min(x(a), x(b), x(c)),
        dz = Math.max(z(a), z(b), z(c)) - Math.min(z(a), z(b), z(c)),
        rise = Math.max(p, q, r) - Math.min(p, q, r);
      if (
        Math.abs(rise - 0.17) < 0.002 &&
        courseDepth(Math.max(dx, dz)) &&
        (dx === 0 ? Math.abs(x(a)) < extentX - 0.4 : Math.abs(z(a)) < extentZ - 0.4)
      )
        continue;
      if (
        normal.getY(a) < -0.99 &&
        rise === 0 &&
        p > 0.1 &&
        p < 0.39 &&
        courseDepth(Math.min(dx, dz)) &&
        Math.max(dx, dz) < 0.7
      )
        continue;
      const upper = stacked.get(i);
      if (upper !== undefined) {
        if (upper < 0) continue;
        kept[count++] = p < 0.1 ? a : index.getX(upper);
        kept[count++] = q < 0.1 ? b : index.getX(upper + 1);
        kept[count++] = r < 0.1 ? c : index.getX(upper + 2);
        continue;
      }
    }
    kept[count++] = a;
    kept[count++] = b;
    kept[count++] = c;
  }
  if (!count || count === indices.length) return;
  const geometry = new BufferGeometry();
  geometry.name = detail === "street" ? "street-structure" : "distant-structure";
  geometry.attributes = { ...source.attributes };
  geometry.setIndex(new BufferAttribute(kept.slice(0, count), 1));
  geometry.boundingBox = source.boundingBox;
  geometry.boundingSphere = source.boundingSphere;
  return geometry;
};
