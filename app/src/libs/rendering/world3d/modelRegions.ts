import { BufferAttribute, type BufferGeometry, type SkinnedMesh, Vector3 } from "three";
import type { CharacterModelPiece } from "@/libs/rendering/world3d/characterModel";
import { retainSkinBounds } from "@/libs/rendering/world3d/shadowBounds";
import { characterBodyParts } from "@/validators/characterAsset";

/** Remove covered triangles while retaining each primitive's material and all skin/colour attributes. */
export const maskCharacterRegions = (
  geometry: BufferGeometry,
  {
    hiddenRegions: hidden,
    hideFringe,
    openCrown,
    hiddenBeads = 0,
    pinToLeather,
    hideHands,
    hidePouch,
    hideBuckle,
    gatherWaist,
  }: Pick<
    CharacterModelPiece,
    | "hiddenRegions"
    | "hideFringe"
    | "openCrown"
    | "hiddenBeads"
    | "pinToLeather"
    | "hideHands"
    | "hidePouch"
    | "hideBuckle"
    | "gatherWaist"
  >,
  bones?: readonly { name: string }[],
) => {
  const regions = geometry.getAttribute("_body_region");
  const positions = geometry.getAttribute("position");
  if (!regions || !positions || regions.count !== positions.count)
    throw new Error("Character model body coverage labels are missing");
  const surface = hideFringe ? geometry.getAttribute("_surface") : undefined;
  if (hideFringe && surface?.count !== positions.count)
    throw new Error("Character model surface labels are missing");
  // The fitted palms and digits share the unlabelled wrist surface.
  // Remove only triangles bound to the hands below a closed glove's cuff.
  const hands = hideHands
    ? bones?.map(({ name }) => /^(?:hand|thumb|digit|tip)-?1[0-3]?$/.test(name))
    : undefined;
  const joints = hands ? geometry.getAttribute("skinIndex") : undefined;
  const weights = hands ? geometry.getAttribute("skinWeight") : undefined;
  const onHand = (vertex: number) => {
    if (!hands || !joints || !weights || positions.getY(vertex) >= 0.89) return false;
    // A bent fingertip can have its entire weight on the second joint.
    for (let i = 0; i < 4; i++) {
      if (weights.getComponent(vertex, i) > 0 && hands[joints.getComponent(vertex, i)])
        return true;
    }
    return false;
  };
  const source = geometry.index;
  const count = source?.count ?? positions.count;
  if (count % 3) throw new Error("Character body coverage requires triangles");
  // Each collar strand is indexed from end to end. A bead has 20 faces
  // at full detail and 8 in the coarser meshes. Keep whole beads at every zoom.
  const beadSize = count === positions.count * 5 ? 60 : 24;
  const end = typeof hiddenBeads === "number" ? hiddenBeads * beadSize : 0;
  // The closed strand starts at the centre of the chest and wraps around
  // the nape. The scarf covers its rear arc. Leave short clasps intact.
  const scarf = hiddenBeads === "scarf" && count === 30 * beadSize;
  const groups = geometry.groups.length
    ? [...geometry.groups]
    : [{ start: 0, count, materialIndex: 0 }];
  const pouch = hidePouch
    ? connectedPartsInside(geometry, (x, y) =>
        hidePouch === "belt" ? x > 0.095 : inTrouserPouch(x, y),
      )
    : undefined;
  // The tucked ends are separate panels on either side of the centre seam.
  const ends =
    pinToLeather === "scarf"
      ? connectedPartsInside(geometry, (x) => Math.abs(x) > 0.01)
      : undefined;
  // A separate scarf supplies the collar. Keep the rear cloth and folded hood.
  const cape =
    pinToLeather === "cape" || pinToLeather === "mantle"
      ? connectedPartsInside(geometry, (_, __, z) => z < 0)
      : undefined;
  // Tail outfits supply the lower garment. Remove the split panels and
  // their piping as whole pieces, leaving the jacket and cuffs intact.
  const shortRobe =
    gatherWaist === "shortRobe"
      ? connectedPartsInside(geometry, (_, y) => y >= 0.8)
      : undefined;
  const triangle: [number, number, number] = [0, 0, 0];
  const indices: number[] = [];
  geometry.clearGroups();
  for (const group of groups) {
    const start = indices.length;
    for (let at = group.start; at < group.start + group.count; at += 3) {
      if (at < end || at >= count - end) continue;
      if (scarf && at >= 9 * beadSize && at < 22 * beadSize) continue;
      triangle[0] = source?.getX(at) ?? at;
      triangle[1] = source?.getX(at + 1) ?? at + 1;
      triangle[2] = source?.getX(at + 2) ?? at + 2;
      if (hidden && triangle.every((vertex) => hidden.has(regions.getX(vertex))))
        continue;
      // Mount the decorated front panel on the jacket. Discard the back
      // panel, side ties and shoulder straps of the standalone vest.
      if (
        pinToLeather === "plate" &&
        triangle.some((i) => positions.getY(i) >= 1.343 || positions.getZ(i) <= 0.094)
      )
        continue;
      if (shortRobe && triangle.every((vertex) => !shortRobe[vertex])) continue;
      if (cape && triangle.every((vertex) => !cape[vertex])) continue;
      if (ends && triangle.every((vertex) => ends[vertex])) continue;
      if (pouch && triangle.every((vertex) => pouch[vertex])) continue;
      if (hideHands && triangle.every(onHand)) continue;
      if (surface && triangle.every((vertex) => surface.getX(vertex) === 2)) continue;
      // End the circlet behind the ears so the hair tie can pass through the back.
      if (openCrown && triangle.some((vertex) => positions.getZ(vertex) < -0.055))
        continue;
      // The trouser clasp sits forward of the waistband. Keep the side pouch
      // and its hardware when the robe supplies the visible fastening.
      if (
        hideBuckle &&
        triangle.every(
          (vertex) =>
            positions.getX(vertex) > -0.008 &&
            positions.getX(vertex) < 0.05 &&
            positions.getY(vertex) > 0.929 &&
            positions.getY(vertex) < 0.971 &&
            positions.getZ(vertex) > 0.115,
        )
      )
        continue;
      indices.push(triangle[0], triangle[1], triangle[2]);
    }
    geometry.addGroup(start, indices.length - start, group.materialIndex);
  }
  geometry.setIndex(indices);
};

const inTrouserPouch = (x: number, y: number) => x > 0.01 && y >= 0.68 && y <= 0.82;

const pocketParts = (geometry: BufferGeometry) =>
  connectedPartsInside(
    geometry,
    (x, y, z) => inTrouserPouch(x, y) && x > 0.1 && z > 0.029,
  );

/** Bind the lid, stitching and clasp to the same thigh. Pelvis influence
 * pulls the upper seam away from the leather when the knee rises. */
export const pinTrouserPouch = (
  geometry: BufferGeometry,
  bones: readonly { name: string }[],
  low = false,
) => {
  const thigh = bones.findIndex((bone) => bone.name === "leg1");
  if (thigh < 0) return;
  // The straps wrap around the leg. Only the raised pocket has two open
  // ends, bounded by the bevels at 69 and 81.25 cm in the source rig.
  const pouch = pocketParts(geometry);
  if (!pouch || !geometry.index) return;
  const joints = geometry.getAttribute("skinIndex"),
    weights = geometry.getAttribute("skinWeight"),
    extra = geometry.getAttribute("skinWeight1");
  const p = geometry.getAttribute("position");
  const bottom = new Map<number, number>(),
    top = new Map<number, number>();
  for (let i = 0; i < pouch.length; i++)
    if (pouch[i]) {
      joints.setXYZW(i, thigh, 0, 0, 0);
      weights.setXYZW(i, 1, 0, 0, 0);
      extra?.setXYZW(i, 0, 0, 0, 0);
      // Tuck the pouch against the front of the thigh, leaving the straps in place.
      const x = p.getX(i) - 0.165;
      const y = p.getY(i);
      const z = p.getZ(i) - 0.075;
      p.setXYZ(
        i,
        0.145 + x * 0.84,
        (low ? 0.716 : 0.738) + (y - 0.75) * 0.87,
        (low ? 0.08 : 0.087) + z,
      );
      const rim = y < 0.69 ? bottom : y > 0.8125 ? top : undefined;
      // The texture seam duplicates the first point on each convex rim.
      if (rim) rim.set(Math.atan2(z, x), i);
    }
  const ends: number[] = [];
  for (const rim of [bottom, top]) {
    const loop = [...rim].sort(([a], [b]) => a - b).map(([, index]) => index);
    if (rim === top) loop.reverse();
    const first = loop[0];
    if (first === undefined) continue;
    for (let i = 2; i < loop.length; i++) {
      const a = loop[i - 1],
        b = loop[i];
      if (a !== undefined && b !== undefined) ends.push(first, a, b);
    }
  }
  if (!ends.length) return;
  const last = geometry.groups.at(-1);
  if (last) last.count += ends.length;
  geometry.setIndex([...geometry.index.array, ...ends]);
};

// Work on whole connected panels so a shared material never causes a hole
// in the thigh or a sleeve to be gathered with the waist.
const connectedPartsInside = (
  geometry: BufferGeometry,
  contains: (x: number, y: number, z: number) => boolean,
) => {
  const index = geometry.index;
  if (!index) return;
  const position = geometry.getAttribute("position");
  const parent = Uint32Array.from({ length: position.count }, (_, i) => i);
  const root = (i: number) => {
    let next = parent[i];
    while (next !== undefined && next !== i) {
      parent[i] = parent[next] ?? next;
      i = next;
      next = parent[i];
    }
    return i;
  };
  for (let i = 0; i < index.count; i += 3) {
    const first = root(index.getX(i));
    parent[root(index.getX(i + 1))] = first;
    parent[root(index.getX(i + 2))] = first;
  }
  const inside = new Uint8Array(position.count).fill(1);
  for (let i = 0; i < position.count; i++) {
    if (!contains(position.getX(i), position.getY(i), position.getZ(i)))
      inside[root(i)] = 0;
  }
  return inside.map((_, i) => inside[root(i)] ?? 0);
};

/** Coverage and dye selection have already been baked into the index and vertex colors. */
export const discardCharacterLabels = (geometry: BufferGeometry) => {
  for (const label of ["_body_region", "_dye_region", "_dye_channel", "_dye_shade"])
    geometry.deleteAttribute(label);
};

/** Compact actor-owned masked geometry after batching. Preserve triangle order and group ranges. */
export const compactMaskedVertices = (mesh: SkinnedMesh) => {
  const geometry = mesh.geometry;
  const index = geometry.index;
  if (!index?.count) return;
  const count = geometry.getAttribute("position").count;
  const attributes = Object.entries(geometry.attributes);
  // Only rewrite independent vertex streams. Packed or shared buffers require their own layout.
  if (
    attributes.some(
      ([, a]) =>
        !(a instanceof BufferAttribute) ||
        a.count !== count ||
        "isFloat16BufferAttribute" in a ||
        "isInstancedBufferAttribute" in a,
    )
  )
    return;
  const remap = new Int32Array(count).fill(-1);
  for (let i = 0; i < index.count; i++) {
    const vertex = index.array[i] ?? count;
    if (vertex >= count) throw new Error("Missing character vertex");
    remap[vertex] = 0;
  }
  // Garment masks usually leave long contiguous runs, shared by every vertex stream.
  const ranges: { start: number; end: number; target: number }[] = [];
  let kept = 0;
  for (let vertex = 0; vertex < count; ) {
    if (remap[vertex] !== 0) {
      vertex++;
      continue;
    }
    const start = vertex,
      target = kept;
    while (vertex < count && remap[vertex] === 0) remap[vertex++] = kept++;
    if (target !== start) ranges.push({ start, end: vertex, target });
  }
  if (kept === count) return;
  retainSkinBounds(mesh);
  for (const [name, attribute] of attributes) {
    const { array, itemSize, normalized } = attribute;
    const values = array.slice(0, kept * itemSize);
    for (const { start, end, target } of ranges)
      values.set(array.subarray(start * itemSize, end * itemSize), target * itemSize);
    const compact = new BufferAttribute(values, itemSize, normalized);
    compact.name = attribute.name;
    if (attribute instanceof BufferAttribute) compact.gpuType = attribute.gpuType;
    geometry.setAttribute(name, compact);
  }
  for (let i = 0; i < index.count; i++) index.setX(i, remap[index.getX(i)] ?? 0);
};

const waistbands = {
  jacket: { width: 1, depth: 1, center: 0.953 },
  plate: { width: 0.9, depth: 0.92, center: 0.96 },
  robe: { width: 0.94, depth: 0.94, center: 0.963 },
  skirt: { width: 0.98, depth: 0.98, center: 0.979 },
};
const forearmRegion = characterBodyParts.indexOf("lower-arms") + 1;

/** Fit the starter garments and their accessories in decoded rig space. */
export const fitCharacterSeparates = (
  geometry: BufferGeometry,
  {
    underPlate,
    coverForearms,
    sleeveFit,
    ceremonialSleeves,
    braceletSleeve,
    jacketCuff,
    pinToLeather,
    tuckJacket,
    tuckWaist,
    tuckCuffs,
    accessoryFit,
    gatherWaist,
    beltFit,
  }: Pick<
    CharacterModelPiece,
    | "sleeveFit"
    | "ceremonialSleeves"
    | "braceletSleeve"
    | "jacketCuff"
    | "pinToLeather"
    | "underPlate"
    | "coverForearms"
    | "tuckJacket"
    | "tuckWaist"
    | "tuckCuffs"
    | "accessoryFit"
    | "gatherWaist"
    | "beltFit"
  >,
  bones?: readonly { name: string }[],
) => {
  if (ceremonialSleeves && bones)
    fitCeremonialSleeves(geometry, ceremonialSleeves, bones);
  if (braceletSleeve && bones) fitBraceletSleeve(geometry, braceletSleeve, bones);
  const mantle = pinToLeather === "mantle";
  if (pinToLeather === "cloak" || pinToLeather === "cape" || mantle) {
    // The collar wraps around the neck. The hood and cape stay behind the
    // shoulders, with the original joint weights driving the lower cloth.
    if (pinToLeather !== "cloak") maskCharacterRegions(geometry, { pinToLeather });
    const back = connectedPartsInside(geometry, (_, __, z) => z < 0);
    const upper = connectedPartsInside(geometry, (_, y) => y > 1.1);
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      if (!back?.[i]) {
        const radius = Math.hypot(x, z);
        const scale = (0.06 + 0.18 * (radius - 0.14)) / (radius || 1);
        position.setXYZ(i, x * scale, 1.457 + (y - 1.43) * 0.2, z * scale - 0.007);
        continue;
      }
      const top = Math.max(0, Math.min(1, (y - 1.315) / 0.085));
      if (upper?.[i]) {
        const crown = Math.min(1, Math.max(0, (y - 1.41) / 0.1));
        position.setXYZ(
          i,
          x * 0.9,
          y - 0.07 * crown - (mantle ? 0.043 : 0),
          Math.min(z, -0.143) + top * 0.03 + crown * 0.036,
        );
        continue;
      }
      const edge = Math.min(1, Math.abs(x) / 0.21);
      const side = Math.max(0, Math.min(1, (Math.abs(x) - 0.11) / 0.09));
      const depth = Math.min(z - 0.135 * side, -0.143);
      const lift = top + (Math.max(0, Math.min(1, (y - 1.13) / 0.27)) - top) * side;
      position.setXYZ(
        i,
        x * (mantle ? 0.74 : 0.9),
        y + 0.06 * top * (1 - 0.45 * edge),
        depth * (1 - lift) - lift * (0.07 + 0.035 * edge),
      );
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return;
  }
  if (pinToLeather === "sash") {
    geometry.scale(0.92, 1, 0.95);
    return;
  }
  if (pinToLeather === "plate" || pinToLeather === "scarf") {
    if (pinToLeather === "plate") maskCharacterRegions(geometry, { pinToLeather });
    // The collar and chest panel must stay with the jacket when the head turns.
    const chest = bones?.findIndex((bone) => bone.name === "chest");
    if (chest === undefined || chest < 0)
      throw Error("Missing chest joint for jacket accessory");
    const position = geometry.getAttribute("position"),
      joints = geometry.getAttribute("skinIndex"),
      weights = geometry.getAttribute("skinWeight");
    // Coarse rings lose a segment beside each stud. Extend the remaining
    // panel to the fasteners without stretching the emblem or the studs.
    const trim =
      pinToLeather === "plate"
        ? connectedPartsInside(geometry, (x) => Math.abs(x) > 0.1)
        : undefined;
    let width = 0;
    if (trim && geometry.index) {
      for (const i of geometry.index.array)
        if (!trim[i]) width = Math.max(width, Math.abs(position.getX(i)));
    }
    for (let i = 0; i < position.count; i++) {
      if (pinToLeather === "plate") {
        // Preserve the raised emblem as the panel bends around the ribs.
        const raw = position.getX(i),
          y = position.getY(i),
          z = position.getZ(i);
        const x =
          trim && !trim[i] && width < 0.13 && Math.abs(raw) > 0.1 ? raw * 1.36 : raw;
        const t = Math.min(1, Math.max(0, (y - 1.11) / 0.232));
        const surface = 0.163 + 0.011 * t;
        const depth =
          0.143 - x * x * 0.63 + (z - surface) * 0.32 - (x !== raw ? 0.008 : 0);
        position.setXYZ(i, x * 0.7, 1.338 + (y - 1.342) * 0.58, depth);
      } else {
        const x = position.getX(i),
          y = position.getY(i) - 1.45,
          z = position.getZ(i);
        const radius = Math.hypot(x, z);
        const scale =
          (0.061 + (radius - 0.12) * 0.19 + Math.max(0, -y) * 0.04) / (radius || 1);
        position.setXYZ(i, x * scale, 1.462 + y * (y > 0 ? 0.6 : 0.205), z * scale);
      }
      joints.setXYZW(i, chest, 0, 0, 0);
      weights.setXYZW(i, 1, 0, 0, 0);
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return;
  }
  if (pinToLeather === "overBeads" || pinToLeather === "overPlate") {
    // Pin the chain below a short strand or let it follow the chest panel
    // out from the collar. Keep the two pins symmetric about the gem.
    const overBeads = pinToLeather === "overBeads";
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const fall = Math.min(1, Math.max(0, (1.365 - y) / 0.05));
      const depth = overBeads ? 0.034 - 0.03 * fall : 0.026 * fall;
      if (overBeads) position.setY(i, y - 0.071);
      position.setZ(i, position.getZ(i) + depth - Math.max(0, y - 1.325) * 0.84);
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return;
  }
  if (pinToLeather === "beads") {
    // Seat the short strand against the jacket front below the standing collar.
    geometry.translate(0, 0, -0.02);
    return;
  }
  if (jacketCuff) {
    // Match the tapered sleeve centre line. Shorten the guard toward its wrist
    // edge to keep the upper rim clear of the bent elbow and jacket front.
    const female = jacketCuff.body === "female";
    const guard = jacketCuff.profile === "armarmour";
    const width =
      jacketCuff.stacked === "layered" ? 0.96 : guard ? (female ? 0.78 : 0.81) : 0.86;
    // Stack the bracelet at the wrist and move the guard up the sleeve.
    // The glove needs a higher bracelet to clear the hand as it flexes.
    const { length, offset } =
      jacketCuff.stacked === "layered"
        ? guard
          ? { length: 0.36, offset: 0.07 }
          : { length: 0.5, offset: 0.007 }
        : jacketCuff.stacked === "glove"
          ? { length: 0.65, offset: 0.009 }
          : jacketCuff.stacked === "guard"
            ? guard
              ? { length: 0.24, offset: 0.028 }
              : { length: 0.56, offset: 0.004 }
            : { length: guard ? 0.46 : 1, offset: 0 };
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const side = Math.sign(x);
      const centreX = side * ((female ? 0.236 : 0.255) - 0.14 * (y - 0.94));
      const centreZ = 0.014 - 0.135 * (y - 0.94);
      const shift = (length - 1) * (y - 0.913) + (guard && female ? 0.005 : 0) + offset;
      position.setXYZ(
        i,
        centreX + (x - centreX) * width - side * 0.14 * shift,
        y + shift,
        centreZ + (z - centreZ) * width - 0.135 * shift,
      );
      if (normal) {
        const nx = normal.getX(i) / width,
          nz = normal.getZ(i) / width;
        const ny =
          (normal.getY(i) + (length - width) * (side * 0.14 * nx + 0.135 * nz)) /
          length;
        const magnitude = Math.hypot(nx, ny, nz) || 1;
        normal.setXYZ(i, nx / magnitude, ny / magnitude, nz / magnitude);
      }
    }
    return;
  }
  // The calf folds against the back of the knee during a fall. Shorten
  // the shaft above the ankle without moving the foot or changing its rig.
  if (tuckCuffs === "shaft" || tuckCuffs === "fittedShaft") {
    const fitted = tuckCuffs === "fittedShaft";
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y > 0.18) position.setY(i, y - (fitted ? 0.58 : 0.44) * (y - 0.18));
      if (fitted) {
        const z = position.getZ(i);
        position.setZ(
          i,
          z - 0.24 * Math.min(0, z) * Math.max(0, Math.min(1, (y - 0.105) / 0.07)),
        );
      }
    }
    geometry.computeVertexNormals();
    return;
  }
  if (accessoryFit === "beads") {
    // Lift only the low end of the strand, keeping the pins on the collar.
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      position.setY(i, y + Math.max(0, 1.32 - y) * 0.27);
    }
    geometry.computeVertexNormals();
    return;
  }
  if (accessoryFit === "handGem") {
    // Scale around the authored gem centre so both rigs keep their wrist spacing.
    geometry.computeBoundingBox();
    if (!geometry.boundingBox) return;
    const center = geometry.boundingBox.getCenter(new Vector3());
    const scale = 0.36;
    const offset = center.multiplyScalar(1 - scale);
    geometry
      .scale(scale, scale, scale)
      .translate(offset.x - 0.019, offset.y + 0.039, offset.z - 0.04);
    return;
  }
  // Keep the floating gem outside the flared hem and clear the trouser
  // fastening with the lower edge of the sash.
  if (accessoryFit === "gem") {
    geometry.translate(-0.048, 0, 0);
    return;
  }
  if (accessoryFit === "sash") {
    geometry.translate(0, 0.022, 0);
    return;
  }
  if (gatherWaist === "low" || gatherWaist === "narrowLow") {
    // Drop the upper band below the belt or sash and keep the skirt hem in place.
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      // The plated cuffs swing inward at hip height. Preserve the flare below them.
      const taper =
        gatherWaist === "narrowLow"
          ? 0.19 * Math.max(0, Math.min(1, (y - 0.77) / 0.08))
          : 0;
      position.setXYZ(
        i,
        position.getX(i) * (0.985 - taper),
        y - 0.68 * Math.max(0, y - 0.89),
        position.getZ(i) * 1.045,
      );
    }
    geometry.computeVertexNormals();
    return;
  }
  // The pleats, tail and legs share a mesh. Select complete components so
  // lifting the back hem never pulls a knee or splits the tail at the hip.
  if (
    gatherWaist === "tailSkirt" ||
    gatherWaist === "tailWaist" ||
    gatherWaist === "tailPants" ||
    gatherWaist === "tailJacket" ||
    gatherWaist === "tailBoots" ||
    gatherWaist === "tailCuff"
  ) {
    const jacket = gatherWaist === "tailJacket";
    const tailored = gatherWaist === "tailPants" || jacket;
    const narrow = gatherWaist === "tailCuff";
    const boots = gatherWaist === "tailBoots" || narrow;
    const waistOnly = gatherWaist === "tailWaist" || tailored;
    const pocket = tailored ? pocketParts(geometry) : undefined;
    const position = geometry.getAttribute("position");
    const tail = connectedPartsInside(geometry, (_, __, z) => z < 0);
    const fabric =
      waistOnly || boots
        ? undefined
        : connectedPartsInside(geometry, (_, y) => y > 0.6 && y < 0.96);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      if (tail?.[i]) {
        // Anchor below the belt and curve away from the boot as the leg folds.
        const root = Math.max(0, Math.min(1, (z + 0.32) / 0.15));
        const arc = Math.max(0, Math.min(1, (-z - 0.12) / 0.16));
        const lift = waistOnly ? arc * 0.5 : boots ? arc * 1.5 : arc;
        position.setXYZ(
          i,
          boots ? x * 0.74 : x,
          y - (boots ? 0 : 0.075) * root + 0.12 * lift,
          z - 0.05 * lift,
        );
      } else if (waistOnly) {
        // Keep the clasp and flap rigid while the upper straps follow the waistband.
        if (pocket?.[i]) continue;
        // Draw the top of the pleats under the waistband, leaving the
        // free hem and the calves at their full length.
        const taper = 1 - 0.235 * Math.max(0, Math.min(1, (y - 0.755) / 0.1));
        const front =
          Math.max(0, Math.min(1, z / 0.08)) *
          Math.max(0, Math.min(1, (y - 0.7) / 0.12));
        // Tuck just the covered band below the coarse hem. The leg length,
        // pouch and lower folds keep the full outfit's anchors.
        const tuck = jacket ? Math.max(0, y - 0.86) * 0.3 : 0;
        position.setXYZ(
          i,
          x * taper,
          y - (tailored ? 0.04 : 0.032) * front - tuck,
          z * taper - (tailored ? 0.035 : 0.019) * front,
        );
      } else if (y < 0.52) {
        // Extend the calf into the shorter boot shaft.
        const cuff = Math.min(1, (0.52 - y) / 0.16);
        const center = Math.sign(x) * 0.12;
        // A simplified shaft has a smaller opening between its corners.
        const inset = narrow ? 0.11 : 0;
        position.setXYZ(
          i,
          center + (x - center) * (1 - (boots ? 0.36 + inset : 0.2) * cuff),
          y - (narrow ? 0.055 : 0.091) * cuff,
          z * (1 - (boots ? (z < 0 ? 0.39 : 0.28) + inset : 0.2) * cuff),
        );
      } else if (boots && z < 0) {
        // Lift the rear fold over the heel without pulling the front pleats.
        const rise = Math.max(0, Math.min(1, (y - 0.48) / 0.12));
        const rear = Math.max(0, Math.min(1, (-z - 0.01) / 0.11));
        position.setXYZ(
          i,
          x,
          y + rise * rear * Math.max(0, 0.92 - y) * 0.52,
          z + rise * rear * 0.057 - 0.41 * Math.min(0, z + 0.11),
        );
      } else if (fabric?.[i]) {
        const taper = Math.max(0, Math.min(1, (y - 0.81) / 0.1));
        const rear = Math.max(0, Math.min(1, (0.03 - z) / 0.15));
        position.setXYZ(
          i,
          x * (1.01 - 0.05 * taper),
          y + (0.04 + 0.32 * rear) * Math.max(0, 0.88 - y),
          z * (0.96 + 0.02 * taper),
        );
      }
    }
    geometry.computeVertexNormals();
    return;
  }
  // Keep the jacket seam fixed and lift the flared panels clear of the
  // boots and wrists as the knees fold during a fall.
  if (
    gatherWaist === "short" ||
    gatherWaist === "shortBelted" ||
    gatherWaist === "bootSkirt"
  ) {
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const flare = Math.max(0, Math.min(1, (0.915 - y) / 0.11));
      position.setXYZ(
        i,
        x * (1 - 0.09 * flare),
        y + 0.38 * Math.max(0, 0.92 - y),
        gatherWaist === "bootSkirt" ? z - 0.74 * Math.min(0, z + 0.125) : z,
      );
    }
    geometry.computeVertexNormals();
    if (gatherWaist !== "shortBelted") return;
  }
  if (gatherWaist) {
    const skirt = gatherWaist === "skirt" || gatherWaist === "shortBelted";
    const sleeves = skirt
      ? undefined
      : connectedPartsInside(geometry, (x) => Math.abs(x) > 0.126);
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const weight = Math.min(
        1,
        (y - (skirt ? 0.891 : 0.802)) / 0.065,
        (1.104 - y) / 0.08,
      );
      if (weight <= 0) continue;
      if (sleeves?.[i]) {
        const center = Math.sign(x) * 0.25;
        position.setXYZ(
          i,
          center + (x - center) * (1 - 0.3 * weight),
          y,
          z * (1 - 0.24 * weight),
        );
      } else {
        // Tuck the end of the shortened jacket inside the trouser band.
        const tuck = gatherWaist === "shortRobe" ? Math.max(0, 0.996 - y) * 2.1 : 0;
        const scale =
          1 -
          tuck -
          (skirt ? 0.12 : gatherWaist === "underSkirt" ? 0.34 : 0.1) * weight;
        position.setXYZ(i, x * scale, y, z * scale);
      }
    }
    return;
  }
  if (
    beltFit === "plate" ||
    beltFit === "jacket" ||
    beltFit === "skirt" ||
    beltFit === "robe"
  ) {
    // Match the waistband and pull the inner lip out to its supporting layer.
    const { width, depth, center } = waistbands[beltFit];
    geometry.scale(width, 0.55, depth).translate(0, center - 0.95 * 0.55, 0);
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        z = position.getZ(i);
      const radius = Math.hypot(x / (0.189 * width), z / (0.1445 * depth));
      if (radius > 0 && radius < 0.98) {
        position.setX(i, (x * 0.98) / radius);
        position.setZ(i, (z * 0.98) / radius);
      }
    }
    return;
  }
  if (beltFit) {
    // The starter waistband is narrower than the tunic that the belt also fits.
    geometry.scale(beltFit === "male" ? 0.96 : 0.9, 1, 0.99);
    // Both wrists pass close to the waist during the walk. Flatten just the
    // side panels and pouch, keeping the buckle and front loops in place.
    if (beltFit === "female-cuffs") {
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const overhang = Math.abs(x) - 0.15;
        if (overhang <= 0) continue;
        const scale = 0.54;
        position.setX(i, Math.sign(x) * (0.15 + overhang * scale));
        if (normal) {
          const nx = normal.getX(i) / scale,
            ny = normal.getY(i),
            nz = normal.getZ(i);
          const length = Math.hypot(nx, ny, nz) || 1;
          normal.setXYZ(i, nx / length, ny / length, nz / length);
        }
      }
    }
    return;
  }
  const position = geometry.getAttribute("position");
  // Keep the jacket's moving cuffs out of the side seams when the sash draws in the waist.
  const panels =
    tuckJacket === "sash"
      ? connectedPartsInside(geometry, (x) => Math.abs(x) < 0.197)
      : undefined;
  const regions = geometry.getAttribute("_body_region");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    // The forearm slopes toward the wrist. Taper around its centre line
    // without pulling the jacket panels or upper sleeve into the arm.
    if (
      sleeveFit &&
      y >= 0.866 &&
      y < 1.03 &&
      Math.abs(x) >= (sleeveFit !== "male" ? 0.18 : 0.2)
    ) {
      const centreX =
        Math.sign(x) * ((sleeveFit !== "male" ? 0.236 : 0.255) - 0.14 * (y - 0.94));
      const centreZ = 0.014 - 0.135 * (y - 0.94);
      const scale = 1 - 0.21 * Math.min(1, (1.03 - y) / 0.05);
      position.setXYZ(
        i,
        centreX + (x - centreX) * scale,
        y,
        centreZ + (z - centreZ) * scale,
      );
    }
    if (sleeveFit === "rolled" && y < 1.005 && Math.abs(x) >= 0.18)
      position.setY(i, y + 0.028 * Math.min(1, (1.005 - y) / 0.075));
    // Above the gem the two pins follow the slope of the leather chest panel.
    if (pinToLeather && y > 1.325) {
      const slope = 0.92;
      position.setZ(i, z - (y - 1.325) * slope);
      const normal = geometry.getAttribute("normal");
      if (normal) {
        const nx = normal.getX(i),
          nz = normal.getZ(i),
          ny = normal.getY(i) + slope * nz;
        const length = Math.hypot(nx, ny, nz) || 1;
        normal.setXYZ(i, nx / length, ny / length, nz / length);
      }
    }
    // Keep the wrist ring inside the sleeve to seal the seam during flexion.
    if (
      coverForearms &&
      y > 0.89 &&
      y < 1.46 &&
      Math.abs(x) > 0.14 &&
      regions?.getX(i) === 0
    )
      regions.setX(i, forearmRegion);
    // Ease the front and back panels under the skirt waistband, leaving the
    // side seams and the moving cuffs at their fitted width.
    if (tuckJacket && y < 1.17 && (panels ? panels[i] : Math.abs(x) < 0.19)) {
      const taper = Math.min(1, (1.17 - y) / 0.085);
      if (panels) {
        const width = 1 - 0.12 * taper;
        position.setXYZ(i, x * width, y, z * width);
      } else position.setZ(i, z * (1 - 0.07 * taper));
    }
    if (underPlate && z > 0) {
      // Ease only the covered chest into the panels. Keep the hem and shoulders full.
      const weight = Math.max(
        0,
        Math.min(
          1,
          (y - 1.08) / 0.07,
          (1.42 - y) / 0.08,
          (0.185 - Math.abs(x)) / 0.065,
        ),
      );
      if (weight) position.setZ(i, position.getZ(i) * (1 - 0.12 * weight));
    }
    if (tuckWaist && y > 0.89) {
      const taper = 1 - 0.18 * Math.min(1, (y - 0.89) / 0.045);
      position.setXYZ(i, x * taper, y, z * taper);
    }
    if (tuckCuffs && y < 0.445) {
      const center = Math.sign(x) * 0.115;
      const taper = 1 - 0.26 * Math.min(1, (0.445 - y) / 0.045);
      position.setXYZ(i, center + (x - center) * taper, y, z * taper);
    }
  }
};

// Gather the long bell sleeves above the grip. The trailing edge hangs lower
// than the palm, so preserve the slant while shortening the forearm section.
const fitCeremonialSleeves = (
  geometry: BufferGeometry,
  body: "male" | "female",
  bones: readonly { name: string }[],
) => {
  const position = geometry.getAttribute("position");
  const joints = geometry.getAttribute("skinIndex");
  const weights = geometry.getAttribute("skinWeight");
  if (!joints || !weights) return;
  const elbows = bones.map(({ name }) => name === "elbow1" || name === "elbow-1");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y >= 1.09) continue;
    let sleeve = 0;
    for (let j = 0; j < 4; j++)
      if (elbows[joints.getComponent(i, j)]) sleeve += weights.getComponent(i, j);
    if (sleeve < 0.5) continue;
    const x = position.getX(i),
      z = position.getZ(i);
    const lift = (1.09 - y) * 0.61;
    const cx = Math.sign(x) * ((body === "female" ? 0.236 : 0.255) - 0.14 * (y - 0.94));
    const cz = 0.014 - 0.135 * (y - 0.94);
    const scale = 1 - 0.39 * Math.min(1, (1.09 - y) / 0.17);
    position.setXYZ(
      i,
      cx + (x - cx) * scale - Math.sign(x) * 0.14 * lift,
      y + lift,
      cz + (z - cz) * scale - 0.135 * lift,
    );
  }
};

/** Draw the sleeve under the bracelet, leaving the waist and opposite arm alone. */
const fitBraceletSleeve = (
  geometry: BufferGeometry,
  body: "male" | "female",
  bones: readonly { name: string }[],
) => {
  const position = geometry.getAttribute("position");
  const joints = geometry.getAttribute("skinIndex");
  const weights = geometry.getAttribute("skinWeight");
  const elbow = bones.findIndex(({ name }) => name === "elbow1");
  const hand = bones.findIndex(({ name }) => name === "hand1");
  if (!joints || !weights || elbow < 0 || hand < 0) return;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y < 0.85 || y > 1.035) continue;
    let sleeve = 0;
    let palm = 0;
    for (let j = 0; j < 4; j++) {
      const joint = joints.getComponent(i, j);
      if (joint === elbow) sleeve += weights.getComponent(i, j);
      if (joint === hand) palm += weights.getComponent(i, j);
    }
    if (sleeve + palm < 0.999) continue;
    // Keep the cuff flexing with the hand without rolling it through the rigid band.
    if (palm && y <= 0.95) {
      joints.setXYZW(i, elbow, hand, 0, 0);
      weights.setXYZW(i, 1 - palm / 2, palm / 2, 0, 0);
    }
    const cx = (body === "female" ? 0.236 : 0.255) - 0.14 * (y - 0.94);
    const cz = 0.014 - 0.135 * (y - 0.94);
    const x = position.getX(i) - cx,
      z = position.getZ(i) - cz;
    // Limit the radius along the sloped forearm and let it flare above and below the band.
    const radius = 0.038 + Math.max(0, Math.abs(y - 0.92) - 0.03) * 0.12;
    const distance = Math.hypot(x, z);
    if (distance > radius)
      position.setXYZ(i, cx + (x * radius) / distance, y, cz + (z * radius) / distance);
  }
};
