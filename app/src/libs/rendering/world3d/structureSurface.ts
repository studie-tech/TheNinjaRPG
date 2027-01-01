import { type MeshStandardMaterial, Vector3 } from "three";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { lampFinish } from "@/libs/rendering/world3d/lampDetail";
import {
  type WindowLattice,
  windowMaterial,
} from "@/libs/rendering/world3d/structureWindows";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

/** The named glass part is shared by near and distant buildings. Regional
 * pigments on carved timber or gilded eaves can have the same amber hue. */
export const configureStructureSurface = (
  material: MeshStandardMaterial,
  ground: number,
  light: { value: number },
  finish: {
    winter: boolean;
    pigments?: StructurePigments;
    height: number;
    paint: number;
    shade?: FoundationShade;
  } = {
    winter: false,
    height: 1,
    paint: 0.5,
  },
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey(),
    glass = material.name === windowMaterial,
    lantern = material.name === "paper-lantern";
  const palette = material.map?.source.data as
    | { width?: number; height?: number }
    | undefined;
  const masonry =
    material.name === "masonry-timber-and-roof" &&
    (material.vertexColors || (palette?.width === 64 && palette.height === 1));
  // Distant triangles reuse corners from adjoining faces. Use the actual face
  // slope so a vertical wall never picks up roof tiles or snow from its eaves.
  if (masonry) material.flatShading = true;
  const shade = glass || lantern ? undefined : finish.shade;
  const uniforms = {
    ...bindWorldGrain(material),
    structureBase: { value: ground },
    structureLight: light,
    ...(shade && {
      foundationShade: { value: shade.texture },
      foundationOrigin: { value: shade.origin },
      foundationBounds: { value: shade.bounds },
    }),
    structureRoof: { value: finish.pigments?.roof ?? new Vector3() },
    structureEaves: { value: finish.pigments?.eaves ?? new Vector3(1, 1, 1) },
    structureWood: { value: finish.pigments?.timber ?? new Vector3(1, 1, 1) },
    structureStone: {
      value: finish.pigments?.stone ?? new Vector3(0.212, 0.206, 0.181),
    },
    structureFinish: {
      value: new Vector3(finish.winter ? 1 : 0, finish.height, finish.paint),
    },
  };
  material.customProgramCacheKey = () =>
    `${key}/world-structure-surface-v10/${lantern}/${glass}/${masonry}/${!!shade}`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (material.defines?.VILLAGE_BATCH) {
      shader.vertexShader = `varying vec4 vSite;
      ${shader.vertexShader}`.replace(
        "#include <color_vertex>",
        `
        vSite=getBatchingColor(getIndirectIndex(gl_DrawID));
        vColor=vec4(1.0);
        #ifdef USE_COLOR_ALPHA
           vColor=color;
        #elif defined(USE_COLOR)
           vColor.rgb=color;
        #endif
      `,
      );
    }
    // Undo only the vertical storey stretch. Atlas buildings retain their
    // own uniform model scale in both the individual and batched path.
    if (masonry) {
      shader.vertexShader = `varying float vCourseScale;
      ${shader.vertexShader}`.replace(
        "#include <batching_vertex>",
        `#include <batching_vertex>
        #ifdef VILLAGE_BATCH
          mat3 house = mat3(batchingMatrix);
        #else
          mat3 house = mat3(modelMatrix);
        #endif
        vCourseScale = length(house[0]) / max(0.0001,length(house[1]));`,
      );
    }
    shader.fragmentShader = `
     ${masonry ? "#define WORLD_MASONRY\nvarying float vCourseScale;" : ""}
     ${worldGrainUniforms}
     #ifdef VILLAGE_BATCH
       varying vec4 vSite;
     #endif
     uniform bool worldHigh;
     uniform float structureBase;
     uniform float structureLight;
     uniform vec3 structureFinish, structureRoof, structureEaves, structureWood, structureStone;
     ${shade ? "uniform sampler2D foundationShade; uniform vec3 foundationOrigin; uniform vec4 foundationBounds;" : ""}
     ${shader.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
       #ifdef VILLAGE_BATCH
         float heightAboveBase = vWorldCloudPosition.y - vSite.x;
         vec3 finish=vSite.yzw;
       #else
         float heightAboveBase = vWorldCloudPosition.y - structureBase;
         vec3 finish=structureFinish;
       #endif
       float winterSun = 0.0;
       #if NUM_DIR_LIGHTS > 0
         if (worldHigh && worldSurfaceClose && finish.x > 0.5)
           winterSun = smoothstep(1.1,4.0,directionalLights[0].color.r);
       #endif
       ${lantern ? lampFinish(true) : glass ? paper : facade}
       ${shade ? windowSpill : ""}`,
    );
  };
};

const windowSpill = `
  if (worldSurfaceClose && structureLight > 0.0 && heightAboveBase < 2.8) {
    vec2 uv = (vWorldCloudPosition.xz - foundationOrigin.xz - foundationBounds.xy) * foundationBounds.zw;
    float spill = texture2D(foundationShade,uv).g;
    float bounce = (0.32 + 0.68*smoothstep(-0.2,0.96,heightAboveBase)) *
                   (1.0-smoothstep(1.48,2.8,heightAboveBase));
    // Dark timber takes less reflected light than the neighbouring plaster.
    float response = 0.12 + 0.88*smoothstep(0.018,0.22,surface.g);
    // Let mortar, pigment and shaded recesses interrupt the wash of light.
    response *= clamp((0.045 + diffuseColor.g)/(0.045 + surface.g),0.42,1.14);
    // Snow sends amber light back up to the sill, fading toward the eaves.
    float snow = finish.x * (1.0 - smoothstep(0.52,1.96,heightAboveBase));
    vec3 paper = mix(vec3(0.43,0.113,0.016),vec3(0.73,0.26,0.024),snow);
    // Focus reflected light near the pane that casts it.
    paper *= mix(1.0,0.64+1.24*smoothstep(0.15,0.80,spill),winterWall);
    totalEmissiveRadiance += paper*spill*bounce*response*structureLight*1.35;
  }
`;

const paper = `
  float warmth = mix(0.69,1.18,finish.z);
  if (worldSurfaceClose && worldTerrainDetail > 0.0) {
    vec2 uv = vec2(dot(vWorldCloudPosition.xz,vec2(0.75,0.65)),heightAboveBase);
    warmth *= 0.81 + 0.44 * texture2D(worldTerrainSurface,uv/1.82).r;
  }
  // Paper transmits the warm interior at dusk. Keep its sunlit diffuse
  // response quiet so a shaded window still reads as glass by day.
  diffuseColor.rgb *= mix(vec3(0.58,0.61,0.70),vec3(0.52,0.32,0.22),structureLight);
  vec3 flame = vec3(2.94,0.78,0.093);
  if (winterSun > 0.0) {
    // Keep cool skylight from washing out the warm paper on bright snow.
    diffuseColor.rgb *= 1.0 - winterSun * vec3(0.52,0.65,0.75);
    flame = mix(flame,vec3(3.43,0.66,0.049),winterSun);
  }
  totalEmissiveRadiance += flame * warmth * structureLight;
`;

const facade = `
  float winterWall = 0.0;
  vec3 surface = diffuseColor.rgb;
  float stone = (1.0 - smoothstep(0.055,0.12,abs(surface.r-surface.g)+abs(surface.g-surface.b))) *
                smoothstep(0.06,0.13,surface.g) * (1.0-smoothstep(0.75,1.15,heightAboveBase));
  diffuseColor.rgb = mix(surface, structureStone,stone*0.68);
  diffuseColor.rgb *= mix(0.61,1.0,smoothstep(-0.15,0.73,heightAboveBase));
  vec3 n = normal * mat3(viewMatrix);
  // Slate, glazed charcoal and fired clay share the same staggered course.
  bool slate = surface.b > surface.r * 1.52 && surface.r < 0.14;
  bool charcoal = max(surface.r,max(surface.g,surface.b)) < 0.075 && surface.b > 0.91 * surface.g;
  bool clay = surface.r > 0.185 && surface.r > 2.7 * surface.g && surface.g > surface.b;
  bool roof = (slate || charcoal || clay) && heightAboveBase > 1.6 && n.y > 0.2;
  // Stain only the brown joinery. Preserve gilding, signs and painted plaster.
  bool timber = !roof && surface.r > 1.28 * surface.g && surface.r < 0.32 && surface.b < surface.g;
  if (timber) diffuseColor.rgb *= structureWood;
  if (roof) {
    if(structureRoof.r>0.) diffuseColor.rgb = structureRoof * (.67+min(.64, dot(surface,vec3(1.7))));
    else diffuseColor.rgb *= structureEaves;
  }
  float snowCap = 0.0;
  if (roof && finish.x > 0.0) {
    float elevation = heightAboveBase / max(1.0,finish.y);
    float crest = smoothstep(0.75,0.98,elevation);
    float flakes = worldTerrainDetail > 0.0 ? texture2D(worldTerrainSurface,vWorldCloudPosition.xz / 5.3).r : 0.43;
    float deposit = flakes + 0.16 * crest + 0.085 * (finish.z - 0.5);
    float slope = smoothstep(0.22,0.64,n.y);
    float snow = smoothstep(0.44,0.54,deposit) * slope;
    vec3 powder = vec3(0.62,0.75,0.87);
    if (worldHigh && worldSurfaceClose && worldTerrainDetail > 0.0) {
      // Thin deposits pick up the blue of the underlying slate. Compress
      // the brightest banks in sunlight while retaining the moonlit crest.
      // Snow settles on the flatter lips of the upturned eaves.
      float eave = smoothstep(0.88,0.98,n.y) * (1.0 - crest);
      deposit += 0.085 * winterSun * eave;
      #if defined(WORLD_MASONRY) && defined(USE_MAP)
        // Snow banks against the shallowest tile courses. Only the slate
        // swatches carry it, leaving the upturned timber underneath exposed.
        float tile = floor(vMapUv.x * 64.0);
        if (tile >= 8.0 && tile <= 10.0) {
          float rise = heightAboveBase * vCourseScale;
          float lower = 1.0 - smoothstep(3.43,3.98,rise);
          deposit += lower * (0.117 + 0.048 * eave);
          // Wind scours the middle of the slope. Flakes lodge along the
          // eaves and ridge, smoothing the tile folds under the deepest snow.
          float nearRoof = 1.0 - smoothstep(26.0,64.0,vViewPosition.z);
          if (nearRoof > 0.0) {
            float drift = flakes - 0.43;
            // The entrance roof sits 1.4 metres below the main eaves.
            float course = rise < 3.2 ? rise + 1.40 : rise;
            float apron = 1.0 - smoothstep(3.58,3.90,course - 0.66 * drift);
            float ridge = smoothstep(0.723,0.906,elevation + 0.245 * drift);
            float bank = max(apron,ridge);
            deposit = mix(deposit,0.36 + 0.38 * bank + drift * (0.63 - 0.23 * bank),nearRoof);
            slope = mix(slope,1.0,bank * nearRoof);
            roughnessFactor = mix(roughnessFactor,0.985,nearRoof);
            normal = normalize(mix(normal,viewMatrix[1].xyz,0.43 * bank * nearRoof));
          }
        }
      #endif
      snow = smoothstep(0.412,0.603,deposit) * slope;
      vec3 compactSnow = mix(vec3(0.14,0.24,0.43),vec3(0.35,0.48,0.75),snow);
      powder = mix(powder,compactSnow,winterSun);
      snowCap = snow;
    }
    diffuseColor.rgb = mix(diffuseColor.rgb,powder*(0.73+flakes*0.52),snow);
    roughnessFactor = mix(roughnessFactor,0.91,snow);
  } else if (abs(n.y) < 0.25 && surface.r > 0.54 && surface.g > 0.4 && surface.b > 0.21) {
    vec3 plaster = mix(vec3(0.76,0.85,1.02),vec3(1.11,0.85,0.71),finish.z);
    diffuseColor.rgb *= plaster;
  }
  if (worldSurfaceClose && worldTerrainDetail > 0.0) {
    // Derive the horizontal course from the actual wall plane. Texture density
    // stays constant on buildings rotated about their entrance.
    vec2 along = vec2(n.z,-n.x) / max(length(n.xz),0.001);
    vec2 wall = vec2(dot(vWorldCloudPosition.xz,along),heightAboveBase);
    if(abs(n.y) > 0.985) wall = vWorldCloudPosition.xz;
    float weathering = texture2D(worldTerrainSurface,wall/5.4).r - 0.43;
    vec2 grain = timber ? wall * vec2(1.7,0.24) : wall / 1.24;
    float pores = texture2D(worldTerrainSurface,grain).r - 0.43;
    diffuseColor.rgb *= 1.0 + weathering*0.56 + pores*(timber ? 1.16 : 0.55);
    // Wood fibres follow the posts. Break up long highlights with the
    // same grain that colours the plaster, without another texture fetch.
    float relief = pores + 0.35 * weathering;
    // Water darkens exposed post ends and stains plaster along the sill.
    float damp = (1.-smoothstep(.06,.68,heightAboveBase+.46*relief))*(1.-finish.x);
    diffuseColor.rgb *= mix(vec3(1.),vec3(.69,.78,.85),damp);
    #if defined(WORLD_MASONRY) && !defined(USE_MAP)
      // Gilded edges on vertex-painted buildings share the wall grain.
      if (!roof && surface.r > .68 && surface.g > .28 && surface.b < .16) {
        float glint = smoothstep(.23,.94,dot(normal,vec3(-.72,.44,.53)));
        roughnessFactor = clamp(.36+.35*pores,.22,.52);
        metalnessFactor = .63;
        diffuseColor.rgb *= (.80 + glint * .72) * (1. + 1.35*pores);
      }
    #endif
    if (timber) {
      float fibres = wall.x * 75.0 + 2.7 * weathering + 1.1 * pores + 1.35 * sin(wall.x * 21.0 + weathering);
      float ring = sin(fibres) * (1.0 - smoothstep(0.7,2.4,fwidth(fibres)));
      diffuseColor.rgb *= vec3(1.23,1.06,0.92) * (1.0 + 0.10 * ring);
      roughnessFactor = clamp(0.64 - 0.53 * pores + 0.06 * ring,0.45,0.82);
      relief += 0.06 * ring;
    }
    if (worldHigh && abs(n.y) < 0.3) {
      // Convert the filtered height field to a view-space surface gradient.
      // Fade before the grain collapses to a pixel in the distance.
      vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
      vec3 u = cross(dy,normal), v = cross(normal,dx);
      float det = dot(dx,u);
      float depth = mix(0.009,0.019,stone) * (1.0 - smoothstep(8.0,24.0,vViewPosition.z));
      vec3 slope = (dFdx(relief)*u + dFdy(relief)*v) * depth * sign(det) / max(abs(det),0.000001);
      normal = normalize(normal - slope * inversesqrt(1.0 + 10.0 * dot(slope,slope)));
    }
    if (stone > 0.0) {
      diffuseColor.rgb *= mix(vec3(1.0),vec3(0.84,0.92,1.05),stone);
      float stain = 1.0 - smoothstep(-0.05,0.38, heightAboveBase + weathering * 0.23);
      // Collect lichen along damp foundations and exposed stone lips.
      float growth = smoothstep(.02,.14,weathering + .82*pores) * stone
                   * (1.0 - smoothstep(.27,.75,heightAboveBase)) * (1.0 - finish.x);
      diffuseColor.rgb *= max(.28,1.0 + stone * (1.76*pores + 1.04*weathering - .42*stain));
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.095,.132,.029),growth*.80);
    }
    #if defined(WORLD_MASONRY) && defined(USE_MAP)
      // The kit's first three swatches are stone and its fourth is limewash.
      // Decorative scrolls, signs and snow can have the same pale pigment.
      float slot = floor(vMapUv.x * 64.0);
      float rise = heightAboveBase * vCourseScale;
      if (slot == 3.0 && abs(n.y) < 0.25) {
        float chips = smoothstep(0.06,0.13,pores - weathering * 0.58);
        float wash = 1.0 - smoothstep(-0.15,-0.05,weathering + pores * 0.36);
        // Keep a soft contact shadow under the crossbeam and the deep eaves.
        float y = rise + 0.18 * weathering;
        float eave = smoothstep(2.69,3.54,y) * (1.0 - smoothstep(3.55,3.97,y));
        float beam = smoothstep(1.81,2.1,y) * (1.0 - smoothstep(2.11,2.22,y));
        float foot = 1.0 - smoothstep(0.68,1.25,y);
        float shade = max(eave, max(0.7 * beam, 0.62 * foot));
        vec3 plaster = mix(vec3(0.83,0.87,0.96),vec3(0.41,0.49,0.67),shade);
        // Snow reflects cool sky into the deep recess under each beam.
        if (winterSun > 0.0) {
          winterWall = winterSun;
          vec3 recess = mix(vec3(0.68,0.63,0.71),vec3(0.39,0.46,0.75),shade);
          recess *= 1.0 + 0.13 * chips - 0.14 * wash;
          plaster *= mix(vec3(1.0),recess,winterWall);
        }
        diffuseColor.rgb *= plaster * (1.0 - 0.12 * chips - 0.145 * wash);
      } else if (slot < 3.0 && stone > 0.0 && abs(n.y) < 0.25) {
        // The 17 cm foundation blocks sit on 1 cm beds of mortar.
        float course = rise / 0.18;
        float aa = max(0.01,0.58 * fwidth(course));
        float detail = stone * (1.0 - smoothstep(0.22,0.64,aa));
        float rim = fract(course + 0.15 * pores + 0.066 * weathering);
        // Stagger the short joints and fade them independently on receding walls.
        float block = wall.x / .54;
        float width = max(.01,.58*fwidth(block));
        block += .5*mod(floor(course),2.)+.07*pores;
        float blockEnd = abs(fract(block+.5)-.5);
        float joint = (1.-smoothstep(.004-width,.024+width,blockEnd)) * (1.-smoothstep(.08,.27,width));
        float mortar = max(joint,1.0 - smoothstep(0.014-aa,0.07+aa,min(rim,1.0-rim)));
        float bevel = smoothstep(0.64,0.89,rim) - smoothstep(0.89,1.0,rim);
        float tone = smoothstep(0.115,0.31,surface.g);
        vec3 granite = mix(vec3(0.43,0.51,0.69),vec3(0.71,0.75,0.88),tone);
        diffuseColor.rgb *= mix(vec3(1.0),granite * (1.0 - mortar * 0.54 + bevel * 0.28),detail);
        normal = normalize(normal + viewMatrix[1].xyz * (bevel - mortar) * detail * 0.46);
        // Window spill must leave the dark mortar visible.
        surface.g = mix(surface.g,diffuseColor.g,detail);
      }
    #endif
    // Shallow, staggered slate lips, faded before the courses are subpixel.
    if (roof && n.y < 0.985) {
      vec2 grid = vec2(wall.x / 0.29, wall.y / 0.19);
      vec2 aa = max(fwidth(grid),vec2(0.015));
      grid.x += mod(floor(grid.y),2.0)*0.5;
      vec2 edge = abs(fract(grid+0.5)-0.5);
      float seam = smoothstep(0.036-aa.x,0.052+aa.x,edge.x);
      float lip = smoothstep(0.061-aa.y,0.09+aa.y,edge.y);
      float detail = 1.0 - smoothstep(0.14,0.54,max(aa.x,aa.y));
      float relief = (0.69+0.31*seam) * (0.77+0.23*lip);
      float glaze = fract(dot(floor(grid),vec2(0.618,0.273)));
      float roll = 1.0 - 4.0 * edge.x * edge.x;
      float tint = 0.9 + glaze * 0.19 + (clay ? 0.18 * roll - 0.08 : 0.0);
      // Packed snow fills tile joints and hides the glaze.
      detail *= 1.0 - snowCap;
      diffuseColor.rgb *= mix(1.0,(relief + 0.18*(1.0-fract(grid.y))) * tint,detail);
      // The leading edge catches light over the recessed course below.
      float ridge = smoothstep(.71,.91,fract(grid.y))*lip*detail;
      normal = normalize(normal + viewMatrix[1].xyz * (.28*ridge - .14*(1.-lip)*detail));
      // Keep bare tiles matte under the low winter sun.
      roughnessFactor = mix(roughnessFactor,0.49,detail*lip*(1.0 - winterSun));
    }
  }`;

export type StructurePigments = {
  roof?: Vector3;
  eaves: Vector3;
  timber: Vector3;
  stone: Vector3;
  lattice: WindowLattice;
};
