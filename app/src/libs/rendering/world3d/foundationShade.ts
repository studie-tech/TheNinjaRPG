import {
  DataTexture,
  LinearFilter,
  MathUtils,
  type Matrix4,
  RedFormat,
  RGFormat,
  Vector3,
  Vector4,
} from "three";
import {
  type StructureSite,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";

export type FoundationShade = NonNullable<ReturnType<typeof createFoundationShade>>;

/** One sector-local light map. Red stores contact shade. Settlements also
 * use green for the spill from lit ground-floor windows. */
export const createFoundationShade = (
  sites: readonly StructureSite[],
  origin?: Vector3,
) => {
  const boxes = sites.flatMap(({ definition, yaw, point }) => {
    if (!definition) return [];
    const box = structureFootprint(point, definition, yaw);
    const radius = Math.hypot(box.halfWidth, box.halfDepth) + 2;
    return [{ ...box, radius }];
  });
  // Only travel sectors have an origin and a subsequent scenery pass.
  const sceneryOnly = !boxes.length;
  if (sceneryOnly && !origin) return;
  const channels = sceneryOnly ? 1 : 2;
  const texture = new DataTexture(null, 1, 1, sceneryOnly ? RedFormat : RGFormat);
  texture.magFilter = texture.minFilter = LinearFilter;
  const bounds = new Vector4();
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const include = (x: number, z: number, radius: number) => {
    left = Math.min(left, x - radius);
    top = Math.min(top, z - radius);
    right = Math.max(right, x + radius);
    bottom = Math.max(bottom, z + radius);
  };
  let pixels = new Uint8Array(0),
    width = 0,
    height = 0,
    sx = 0,
    sz = 0;
  const allocate = (density: number, limit: number) => {
    const spanX = right - left,
      spanZ = bottom - top;
    width = Math.min(limit, Math.ceil(spanX * density));
    height = Math.min(limit, Math.ceil(spanZ * density));
    sx = width / spanX;
    sz = height / spanZ;
    bounds.set(left, top, 1 / spanX, 1 / spanZ);
    pixels = new Uint8Array(width * height * channels);
    texture.image = { data: pixels, width, height };
    texture.needsUpdate = true;
  };
  // Reserve a metre past the eaves for verge plants and the clear filter border.
  for (const box of boxes) include(box.x, box.z, box.radius + (origin ? 1 : 0));
  if (!sceneryOnly) allocate(5, 512);
  for (const box of boxes) {
    const minX = Math.floor((box.x - box.radius - left) * sx),
      minZ = Math.floor((box.z - box.radius - top) * sz),
      maxX = Math.min(width, Math.ceil((box.x + box.radius - left) * sx)),
      maxZ = Math.min(height, Math.ceil((box.z + box.radius - top) * sz));
    for (let j = minZ; j < maxZ; j++) {
      const z = top + (j + 0.5) / sz - box.z;
      for (let i = minX; i < maxX; i++) {
        const x = left + (i + 0.5) / sx - box.x;
        const u = Math.max(0, Math.abs(x * box.dz - z * box.dx) - box.halfWidth + 0.42),
          v = Math.max(0, Math.abs(x * box.dx + z * box.dz) - box.halfDepth + 0.42);
        const strength = Math.max(0, 1 - Math.sqrt(u * u + v * v) / 1.95);
        const index = (j * width + i) * 2;
        pixels[index] = Math.max(
          pixels[index] ?? 0,
          Math.round(142 * strength * strength),
        );
      }
    }
  }
  const stamp = (
    x: number,
    z: number,
    rx: number,
    rz: number,
    sine: number,
    cosine: number,
    strength: number,
    paneWidth?: number,
    winter = false,
  ) => {
    // A round lamp has no pane width, a contact has no light component.
    const channel = paneWidth === undefined ? 0 : 1;
    const radius = Math.max(rx, rz);
    const minX = Math.max(1, Math.floor((x - radius) * sx)),
      minZ = Math.max(1, Math.floor((z - radius) * sz)),
      maxX = Math.min(width - 1, Math.ceil((x + radius) * sx)),
      maxZ = Math.min(height - 1, Math.ceil((z + radius) * sz));
    for (let j = minZ; j < maxZ; j++) {
      const dz = (j + 0.5) / sz - z;
      for (let i = minX; i < maxX; i++) {
        const dx = (i + 0.5) / sx - x;
        const u = (dx * cosine - dz * sine) / rx,
          v = (dx * sine + dz * cosine) / rz;
        const falloff = 1 - u * u - v * v;
        if (falloff <= 0) continue;
        let weight = falloff * falloff;
        if (paneWidth) {
          weight *= falloff;
          if (v > 0) {
            // Light spreads beyond the sill. The frame and transom cast
            // broad penumbras that survive filtering on the sector light map.
            const across = Math.abs(u) * rx,
              depth = v * rz;
            // Snow scatters light farther out into the lane. Taper the extra
            // reach inside the same stamp so it never clips at the map border.
            const beam = paneWidth * 0.53 + (winter ? 0.38 : 0.26) * depth;
            const inside =
              (1 - MathUtils.smoothstep(across, beam - 0.18, beam + 0.18)) *
              (winter
                ? (1 - MathUtils.smoothstep(depth, 1.48, 2.08)) *
                  MathUtils.smoothstep(falloff, 0, 0.24)
                : 1 - MathUtils.smoothstep(depth, 1.05, 1.63));
            const bars = MathUtils.smoothstep(
              Math.min(across, Math.abs(depth - 0.72)),
              0.02,
              0.21,
            );
            const reach = MathUtils.smoothstep(depth, 0.0, 0.32);
            weight =
              weight * (1 - 0.58 * reach) +
              reach * inside * (0.13 + 0.43 * bars) * (1 - depth * 0.17);
          }
        }
        const index = (j * width + i) * channels + channel;
        pixels[index] = Math.max(pixels[index] ?? 0, Math.round(strength * weight));
      }
    }
  };
  // Scenery loads before the sector is mounted. Defer the field until its
  // first contact-enabled draw so unlit scenery needs no texture storage.
  const rootStrength = sceneryOnly ? 211 : 162;
  const contacts: [number, number, number, number, number, number][] = [];
  // Dense ground cover follows the camera. Keep one clean copy of the
  // static field while active so a culled patch leaves no stain.
  let base: Uint8Array | undefined;
  const patches: Matrix4[][] = [];
  let changed = false;
  const withRoots = () => {
    if (!changed) return texture;
    if (base) pixels.set(base);
    else base = pixels.slice();
    for (const patch of patches) {
      for (const shoot of patch) {
        const m = shoot.elements;
        // Light passes through grass blades, even at the centre of a tuft.
        const radius = 0.21 + 0.14 * Math.hypot(m[0], m[2]);
        stamp(m[12] - left, m[14] - top, radius, radius, 0, 1, rootStrength * 0.66);
      }
    }
    changed = false;
    texture.needsUpdate = true;
    return texture;
  };
  // The pane field belongs to one settlement. Keep its seasonal response
  // with the field so banks and paving agree across material boundaries.
  const winterLight = { value: 0 };
  return {
    winterLight,
    texture,
    origin: origin ?? new Vector3(),
    bounds,
    sceneryOnly,
    // Shoot matrices are immutable. Re-stamp only if the submitted set changes.
    createPatch: () => {
      const patch: Matrix4[] = [];
      patches.push(patch);
      let count = 0;
      return {
        add: (root: Matrix4) => {
          if (root !== patch[count]) {
            patch[count] = root;
            changed = true;
          }
          count++;
        },
        finish: () => {
          changed ||= patch.length !== count;
          patch.length = count;
          count = 0;
        },
      };
    },
    contactTexture: () => {
      if (!contacts.length) return width ? withRoots() : null;
      allocate(4, 320);
      for (const [x, z, yaw, rx, rz, canopy] of contacts) {
        stamp(x - left, z - top, rx, rz, Math.sin(yaw), Math.cos(yaw), rootStrength);
        if (!canopy) continue;
        // Broken skylight under spreading crowns. Rotate the boughs with
        // their tree and leave gaps between their tips for sunlit grass.
        for (let i = 0; i < 10; i++) {
          const angle = yaw + i * 2.4;
          const sine = Math.sin(angle),
            cosine = Math.cos(angle);
          const reach = canopy * (0.25 + 0.055 * i);
          stamp(
            x - left + sine * reach,
            z - top + cosine * reach,
            canopy * (0.4 - 0.019 * i),
            canopy * (0.52 - 0.021 * i),
            sine,
            cosine,
            112 - 4 * i,
          );
        }
      }
      contacts.length = 0;
      return withRoots();
    },
    light: { value: 0 },
    // Deposit a soft footprint without counting a pane's two faces twice.
    // The texture is uploaded once, after all structure leases settle.
    addWindow: (
      point: Vector3,
      strength: number,
      outward: Vector3,
      width: number,
      winter = false,
    ) => {
      if (sceneryOnly) return;
      if (winter) winterLight.value = 1;
      stamp(
        point.x - left,
        point.z - top,
        2.34,
        2.34,
        outward.x,
        outward.z,
        255 * strength,
        width,
        winter,
      );
    },
    addLantern: (x: number, z: number) => {
      if (sceneryOnly) return;
      winterLight.value = 1;
      stamp(x - left, z - top, 1.64, 1.64, 0, 1, 255, 0);
    },
    addContact: (
      x: number,
      z: number,
      yaw: number,
      halfWidth: number,
      halfDepth: number,
      canopy = 0,
    ) => {
      if (sceneryOnly && !width) {
        include(x, z, Math.max(halfWidth, halfDepth, canopy * 1.08) + 0.5);
        contacts.push([x, z, yaw, halfWidth, halfDepth, canopy]);
      } else {
        stamp(
          x - left,
          z - top,
          halfWidth,
          halfDepth,
          Math.sin(yaw),
          Math.cos(yaw),
          rootStrength,
        );
      }
    },
  };
};
