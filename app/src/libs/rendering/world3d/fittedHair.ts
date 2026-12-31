import {
  BufferAttribute,
  type BufferGeometry,
  MathUtils,
  type MeshBasicMaterial,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  type MeshLambertMaterial,
  RGBADepthPacking,
  type SkinnedMesh,
  type Vector3,
  type Vector4,
} from "three";
import {
  bindPortraitLight,
  fittedLambertMaterial,
  shadeRoundedHead,
} from "@/libs/rendering/world3d/characterShading";
import { configureFittedSkinning } from "@/libs/rendering/world3d/characterSkinning";
import references from "@/libs/rendering/world3d/fittedClothing.json";
import type { CharacterBody, SpriteAppearance } from "@/validators/characterSprites";

type HairProfile = Exclude<keyof typeof references.full.male.hair, "tide-beard">;
export type FittedBeard = { profile: "tide-beard"; color: string };
/** Resolve the saved facial hair layer for the fitted head. */
export const wornFittedBeard = (
  appearance: SpriteAppearance,
): FittedBeard | undefined => {
  const beard = appearance.layers.find((layer) => layer.profile === "tide-beard");
  if (beard) return { profile: "tide-beard", color: beard.color };
};
export type FittedHair = { profile: HairProfile; color: string };

/** Provide a body-specific style for previews without a saved hairstyle. */
export const defaultFittedHair = (body: CharacterBody): FittedHair =>
  body === "male"
    ? { profile: "hair-short", color: "red" }
    : { profile: "hair-ponytail", color: "blue" };

const hasStyle = (name: string): name is HairProfile =>
  name !== "tide-beard" && Object.hasOwn(references.full.male.hair, name);

/** Identify complete head styles that replace ordinary hair. */
export const isFittedHeadStyle = (profile: string) =>
  profile === "peach-spirit" || profile === "thread-doll-mask";

/** Resolve the selected hairstyle while preserving an intentionally bare head. */
export const wornFittedHair = (appearance: SpriteAppearance): FittedHair | null => {
  const layer =
    appearance.layers.find((layer) => isFittedHeadStyle(layer.profile)) ??
    appearance.layers.find((layer) => layer.slot === "hair");
  if (!layer) return null;
  return {
    profile: hasStyle(layer.profile)
      ? layer.profile
      : defaultFittedHair(appearance.body).profile,
    color: layer.color,
  };
};

type Dye = readonly [number, number, number];
const shades: Record<string, readonly [Dye, Dye, Dye]> = {
  plum: [
    [0.047, 0.012, 0.048],
    [0.279, 0.104, 0.258],
    [0.737, 0.361, 0.609],
  ],
  umber: [
    [0.011, 0.005, 0.009],
    [0.059, 0.024, 0.027],
    [0.147, 0.073, 0.064],
  ],
  black: [
    [0.006, 0.005, 0.009],
    [0.064, 0.05, 0.082],
    [0.35, 0.305, 0.525],
  ],
  white: [
    [0.053, 0.052, 0.066],
    [0.589, 0.643, 0.69],
    [0.88, 0.91, 1],
  ],
  yellow: [
    [0.034, 0.022, 0.008],
    [0.8, 0.53, 0.17],
    [1, 0.92, 0.5],
  ],
  red: [
    [0.024, 0.004, 0.014],
    [0.417, 0.064, 0.092],
    [0.86, 0.274, 0.197],
  ],
  blue: [
    [0.006, 0.006, 0.02],
    [0.114, 0.112, 0.218],
    [0.285, 0.352, 0.577],
  ],
  purple: [
    [0.016, 0.006, 0.033],
    [0.201, 0.078, 0.261],
    [0.663, 0.369, 0.795],
  ],
  gray: [
    [0.021, 0.021, 0.032],
    [0.264, 0.285, 0.327],
    [0.61, 0.67, 0.78],
  ],
  brown: [
    [0.018, 0.006, 0.003],
    [0.245, 0.085, 0.037],
    [0.62, 0.31, 0.149],
  ],
};

const hairColorKey = (color: string) => (color === "blonde" ? "yellow" : color);
/** Map a saved hair colour to its shading palette. */
export const hairShades = (color: string) => {
  const key = hairColorKey(color);
  return Object.hasOwn(shades, key) ? shades[key] : undefined;
};

type LockFit =
  | "tucked"
  | "gathered"
  | "highTie"
  | "swordGuard"
  | "collar"
  | "quiver"
  | "lowCrest"
  | "sideTie"
  | "cheekGuard"
  | "bowStrap"
  | "tideGuard"
  | "forkStrap";
type DyedHair = { geometry: BufferGeometry; users: number };
const worn = new WeakMap<BufferGeometry, Map<string, DyedHair>>();

/** Skinned locks share a dye buffer and its reduced meshes. Floor contact,
 * bones and materials stay local to each wearer. Rigid beards can deform their
 * own vertices and use fittedHairGeometry directly. */
export const acquireFittedHair = (
  source: BufferGeometry,
  material: MeshBasicMaterial,
  color: string,
  tuck?: LockFit,
) => {
  // Textured sets carry their own colours and are owned by the model lease.
  if (material.map) return { geometry: source, material, dispose: () => {} };
  const dye = hairColorKey(color);
  const key = `${tuck ?? ""}:${dye}`;
  const styles = worn.get(source) ?? new Map<string, DyedHair>();
  let entry = styles.get(key);
  if (!entry) {
    const dyed = fittedHairGeometry(source, material, dye);
    if (dyed.geometry === source && !tuck) return dyed;
    const geometry = dyed.geometry === source ? source.clone() : dyed.geometry;
    if (tuck) tuckLocks(geometry, tuck);
    entry = { geometry, users: 0 };
    styles.set(key, entry);
    worn.set(source, styles);
  }
  entry.users++;
  let released = false;
  return {
    geometry: entry.geometry,
    material,
    dispose: () => {
      if (released) return;
      released = true;
      if (--entry.users === 0) {
        styles.delete(key);
        entry.geometry.dispose();
      }
    },
  };
};

// Both rigs store bind positions in body heights. Fold the side locks behind
// the ears and angle the trailing ends over the collar once per dyed cut.
const tuckLocks = (geometry: BufferGeometry, tuck: LockFit) => {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const sweep =
      tuck === "cheekGuard" || tuck === "bowStrap"
        ? 0.029 *
          MathUtils.smoothstep(Math.abs(x), 0.025, 0.05) *
          MathUtils.smoothstep(z, -0.04, 0.015) *
          MathUtils.smoothstep(-y, -0.94, -0.83)
        : 0;
    if (tuck === "bowStrap" || tuck === "forkStrap") {
      // Gather the outer locks above the crossed grips. Leave the centre
      // hanging between them and the fringe under the crown untouched.
      const rear = MathUtils.smoothstep(-z, 0.055, 0.08);
      const top = tuck === "forkStrap" ? 0.955 : 0.93;
      const side = MathUtils.smoothstep(Math.abs(x), 0.008, 0.062);
      const fold = rear * MathUtils.smoothstep(-y, -0.88, -0.816);
      const lift = rear * MathUtils.lerp(0.35, 1, side) * Math.max(0, top - y);
      position.setXYZ(
        i,
        x * (1 - 0.15 * fold),
        y + 0.56 * lift + sweep,
        z + 0.28 * lift - sweep,
      );
      continue;
    }
    if (tuck === "sideTie") {
      // Gather the ponytail below the bow hand, leaving the fringe loose.
      const tie =
        MathUtils.smoothstep(-z, 0.048, 0.095) * MathUtils.smoothstep(y, 0.835, 0.94);
      position.setXYZ(i, x + 0.036 * tie, y - 0.039 * tie, z + 0.004 * tie);
      continue;
    }
    if (tuck === "lowCrest") {
      // The thumb sweeps over the tall rear spikes on the draw side.
      const crest =
        MathUtils.smoothstep(y, 0.946, 1.028) *
        MathUtils.smoothstep(-z, -0.01, 0.05) *
        MathUtils.smoothstep(-x, -0.045, 0.017);
      position.setXYZ(i, x + 0.013 * crest, y - 0.037 * crest, z + 0.02 * crest);
      continue;
    }
    if (tuck === "quiver") {
      // The drawing hand passes over the crown to reach the quiver.
      // Comb the high tips inward without moving the fringe or roots.
      const crest =
        MathUtils.smoothstep(y, 0.975, 1.035) * MathUtils.smoothstep(-x, 0, 0.045);
      const back =
        MathUtils.smoothstep(-z, 0.072, 0.1) * MathUtils.smoothstep(y, 0.94, 0.99);
      const cheek =
        MathUtils.smoothstep(-x, 0.025, 0.05) *
        MathUtils.smoothstep(z, 0.004, 0.024) *
        MathUtils.smoothstep(-y, -0.94, -0.9);
      position.setXYZ(
        i,
        x + 0.008 * crest,
        y - 0.012 * crest,
        z + 0.005 * back - 0.006 * cheek,
      );
      continue;
    }
    if (tuck === "cheekGuard") {
      // Gather the cheek locks toward the ears. Keep the fringe under
      // the headband and leave the rear ends clear of the shoulder straps.
      position.setXYZ(i, x, y + sweep, z - sweep);
      continue;
    }
    if (tuck === "tideGuard") {
      // Gather the free strands over the robe between the crossing wrists.
      // Keep the roots at the chin and angle the tips away from the rolling hand.
      const gather =
        MathUtils.smoothstep(y, 0.64, 0.755) * MathUtils.smoothstep(-y, -0.882, -0.837);
      const tail = MathUtils.smoothstep(-y, -0.665, -0.54);
      position.setXYZ(
        i,
        MathUtils.lerp(x, (x - 0.032) * 0.65 + 0.03, gather) - 0.014 * tail,
        y,
        MathUtils.lerp(z, (z - 0.09) * 0.36 + 0.087, gather) - 0.007 * tail,
      );
      continue;
    }
    if (tuck === "collar") {
      // The rear locks brush the raised shirt collar on a backward roll.
      const lift =
        MathUtils.smoothstep(-y, -0.94, -0.89) * MathUtils.smoothstep(-z, 0, 0.035);
      position.setY(i, y + 0.0125 * lift);
      continue;
    }
    if (tuck === "swordGuard") {
      // Sweep both cheek locks back and toward the off hand. The pommel
      // passes the right cheek as the long beard swings toward the left.
      const sweep =
        0.0025 *
        MathUtils.smoothstep(Math.abs(x), 0.025, 0.045) *
        MathUtils.smoothstep(z, 0.004, 0.024) *
        MathUtils.smoothstep(-y, -0.94, -0.9);
      position.setXYZ(i, x + sweep, y, z - sweep);
      continue;
    }
    const loose = MathUtils.smoothstep(-y, -0.95, -0.83);
    if (tuck === "gathered" || tuck === "highTie") {
      const high = tuck === "highTie";
      // Gather the long ends above the shoulder blades before the roll.
      // Keep the crown fixed and let the cheek locks follow the ears.
      const rear = MathUtils.smoothstep(-z, -0.01, 0.066);
      const lift = (high ? 0.65 : 0.45) * Math.max(0.94 - y, 0);
      position.setXYZ(
        i,
        x * (1 - (high ? 0.16 : 0.055) * loose * rear),
        y + MathUtils.lerp((high ? 0.041 : 0.033) * loose, lift, rear),
        z - MathUtils.lerp(0.006, 0.019, rear) * loose,
      );
      continue;
    }
    const side = loose * MathUtils.smoothstep(z, -0.04, 0.01);
    const back = loose - side;
    const tip = back * MathUtils.smoothstep(-y, -0.86, -0.78);
    position.setXYZ(
      i,
      x * (1 - 0.06 * back),
      y + 0.03 * side + 0.018 * tip,
      z - 0.023 * back - 0.006 * side,
    );
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Each strand carries shadow, diffuse and highlight weights.
 * Fasteners keep their authored colours. */
export const fittedHairGeometry = (
  source: BufferGeometry,
  material: MeshBasicMaterial,
  color: string,
) => {
  const palette = hairShades(color);
  if (!palette) return { geometry: source, material, dispose: () => {} };
  const [shade, base, rim] = palette;
  const weights = source.getAttribute("uv"),
    accents = source.getAttribute("uv1"),
    paint = source.getAttribute("color");
  if (!weights || !accents || !paint) throw new Error("Missing hair dye channels");
  const colors = new BufferAttribute(new Uint16Array(3 * paint.count), 3, true);
  for (let i = 0; i < paint.count; i++) {
    if (accents.getY(i) > 0.5) {
      colors.setXYZ(i, paint.getX(i), paint.getY(i), paint.getZ(i));
      continue;
    }
    for (const c of [0, 1, 2] as const)
      colors.setComponent(
        i,
        c,
        Math.min(
          1,
          Math.max(
            0,
            weights.getX(i) * shade[c] +
              weights.getY(i) * base[c] +
              accents.getX(i) * rim[c],
          ),
        ),
      );
  }
  const geometry = source.clone();
  // Dye weights are consumed once. Hand the surface coordinates to the
  // shader so highlights follow individual locks through every pose.
  const strands = geometry.getAttribute("uv2");
  if (strands) geometry.setAttribute("uv", strands);
  else geometry.deleteAttribute("uv");
  geometry.deleteAttribute("uv2");
  geometry.deleteAttribute("uv1");
  geometry.setAttribute("color", colors);
  return { geometry, material, dispose: () => geometry.dispose() };
};

/** The locks store painted light bands in their dye channels. Shade the
 * continuous crown underneath them so thin, double-sided locks catch the
 * same sunlight on both sides, without a separate normal stream. */
export const createFittedHairMaterial = (source: MeshBasicMaterial) => {
  const material = fittedLambertMaterial(source);
  material.onBeforeCompile = (shader) => {
    const crest = "varying float lockCrest; varying vec2 strand;\n";
    shader.vertexShader = crest + shader.vertexShader;
    shadeRoundedHead(
      shader,
      `strand = uv;
       lockCrest = position.y + 4.1*position.x*position.x + .12*position.z
          + .002*sin(187.*position.x+105.*position.z);
       #ifndef USE_MAP
         lockCrest += (uv.x-.5)*.021*uv.y;
       #endif
       `,
    );
    shader.fragmentShader =
      crest +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          // MSAA can extrapolate vertex dyes outside thin triangles.
          "#include <color_fragment>\n diffuseColor.rgb = saturate(diffuseColor.rgb);",
        )
        .replace(
          "#include <opaque_fragment>",
          `#if NUM_DIR_LIGHTS > 0 && NUM_HEMI_LIGHTS > 0
        vec3 sun = directionalLights[0].color;
        vec3 key = directionalLights[0].direction;
        float day = smoothstep(.5, 1.65, hemisphereLights[0].skyColor.b);
        vec3 light = reflectedLight.directDiffuse;
        float lit = smoothstep(.02,.42,luminance(light) / max(.002,luminance(diffuseColor.rgb)));
        float facing = abs(dot(normal,normalize(vViewPosition)));
        float edge = 1.-smoothstep(.15,.55,facing);
        vec3 warmth = sun / max(1.,sun.r);
        float facingLight = dot(normal,key);
        vec3 scatter = mix(warmth,vec3(.54,.56,.81),day*.74) * lit * (.002+.064*edge) * smoothstep(-.02,.58,facingLight);
        // A ribbon of sky light catches the outward planes of the locks.
        // Derivatives follow the animated facets without a normal buffer.
        vec3 facet = cross(dFdx(vViewPosition),dFdy(vViewPosition));
        facet *= inversesqrt(max(dot(facet,facet),1.e-24));
        float plane = abs(dot(normal,facet));
        float crown = smoothstep(.986,1.016,lockCrest);
        float depth = mix(.33+.32*crown,1.,smoothstep(.14,.85,plane));
        float detail = 1.-smoothstep(.002,.007,fwidth(lockCrest));
        // A broad reflection and a broken silk edge share the same crest.
        // Lock the arc to the hair and let the light roll across it as the head turns.
        float band = abs(lockCrest-.982+.006*facet.y+.011*normal.y);
        float satin = 1.-smoothstep(.001,.008,band);
        float silk = 1.-smoothstep(.00028,.0023,band);
        float shine = smoothstep(.07,.82,facingLight) * smoothstep(.36,.91,plane);
        vec3 dye = diffuseColor.rgb;
        vec3 base = dye * mix(vec3(.29,.32,.49),vec3(.69,.64,.64),day)
          + .55 * reflectedLight.indirectDiffuse + .72 * light;
        vec3 glint = .31*dye + vec3(.102,.105,.157);
        #ifdef USE_MAP
          glint *= .25;
        #else
          // The transverse coordinate narrows at the tip. Suppress fine
          // filaments before they alias and keep fasteners free of streaks.
          float across = strand.x * 7.;
          float threads = strand.y * (1.-smoothstep(.17,.61,fwidth(across)));
          float filament = abs(fract(across)-.5);
          float broad = abs(fract(across*.41)-.5);
          base *= 1. + threads * (.88*(filament-.25) + .69*(broad-.25));
          glint *= mix(1., .12+2.36*filament,threads);
        #endif
        float sheen = .45*satin + (.60*satin+1.32*silk)*smoothstep(.21,.89,abs(facet.x+.64*facet.y));
        outgoingLight = base * mix(.51,.89,smoothstep(.15,.26,facingLight))
          * mix(1.,depth,detail) + scatter + shine*glint*sheen*(.38+.58*day)*detail;
      #else
        outgoingLight = diffuseColor.rgb;
      #endif
      #include <opaque_fragment>`,
        );
  };
  bindPortraitLight(material);
  return material;
};

/** Only the tied end swings up as the guard rolls back onto the mantle.
 * Start from the shared cut on every seek. The dyed surface belongs to this actor. */
export const bindMantleHair = (
  source: BufferGeometry,
  material: MeshBasicMaterial,
  color: string,
  halo = false,
) => {
  const dyed = fittedHairGeometry(source, material, color);
  const geometry = dyed.geometry === source ? source.clone() : dyed.geometry;
  if (halo) tuckLocks(geometry, "gathered");
  const position = geometry.getAttribute("position");
  const rest = halo ? position.clone() : source.getAttribute("position");
  let previous = 0;
  const sample = (phase: number) => {
    // The upper locks follow the falling blossom wheel only after it clears the head.
    const angle = halo
      ? 1.14 * MathUtils.smoothstep(phase, 0.574, 0.666)
      : 0.75 * MathUtils.smoothstep(phase, 0.1, 0.215);
    if (angle === previous) return;
    previous = angle;
    for (let i = 0; i < rest.count; i++) {
      const z = rest.getZ(i);
      if (z >= -0.07) continue;
      const turn = angle * MathUtils.smoothstep(-z, 0.07, 0.115);
      const c = Math.cos(turn),
        s = Math.sin(turn),
        y = rest.getY(i) - 0.98;
      position.setXYZ(
        i,
        rest.getX(i),
        y * c - (z + 0.075) * s + 0.98,
        (z + 0.075) * c + y * s - 0.075,
      );
    }
    position.needsUpdate = true;
  };
  return { geometry, material, sample, dispose: () => geometry.dispose() };
};

/** Let soft locks settle against the moving support plane without lifting the whole rig.
 * The last 20 mm compress smoothly. Preserve the same surface in shadows and CPU queries. */
export const bindHairContact = (
  hair: SkinnedMesh<BufferGeometry, MeshLambertMaterial>,
) => {
  const floor = { value: -100 };
  const band = 0.02;
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  const distance = new MeshDistanceMaterial();
  hair.customDepthMaterial = depth;
  hair.customDistanceMaterial = distance;
  for (const material of [hair.material, depth, distance]) {
    if (material !== hair.material) {
      configureFittedSkinning(material);
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}/hair-contact`;
    }
    const prepare = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      prepare.call(material, shader, renderer);
      // Instanced poses include the body's scale and floor offset in the bone table.
      shader.uniforms.hairFloor = shader.instancing ? { value: 0 } : floor;
      shader.uniforms.hairBand = {
        value: shader.instancing ? band * (hair.parent?.scale.y ?? 1) : band,
      };
      shader.vertexShader =
        "uniform float hairFloor;\nuniform float hairBand;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          `float gap = transformed.y - hairFloor;
        if (gap < hairBand) transformed.y = hairFloor + hairBand * hairBand / (2.0 * hairBand - gap);
        #include <project_vertex>`,
        );
    };
  }
  const sample = hair.applyBoneTransform;
  hair.applyBoneTransform = <T extends Vector3 | Vector4>(
    index: number,
    point: T,
  ): T => {
    sample.call(hair, index, point);
    if ("w" in point && point.w === 0) return point;
    const gap = point.y - floor.value;
    if (gap < band) point.y = floor.value + (band * band) / (2 * band - gap);
    return point;
  };
  return {
    setFloor: (height?: number) => {
      floor.value = height ?? -100;
    },
    dispose: () => {
      depth.dispose();
      distance.dispose();
    },
  };
};
