import { InstancedMesh, MeshStandardMaterial, type Object3D, Vector3 } from "three";
import { markCharacterForeground } from "@/libs/rendering/world3d/characterOcclusion";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

/** Garden stones and wild boulders share the vertex-painted rock material. */
export const usesBoulderMaterial = (profile: string) =>
  profile.startsWith("rock.") || /^woodland\.(rocks|stones)-/.test(profile);

/** Tune the owned materials once per part, retaining the shared model. */
export const configureWorldFoliage = (
  root: Object3D,
  profile: string,
  winter = false,
  canopy?: [number, number, number],
) => {
  const boulder = usesBoulderMaterial(profile);
  if (boulder || profile.startsWith("ground-detail.")) {
    const seen = new Set<MeshStandardMaterial>();
    // Let grass overlap boots naturally. Mark only visible blades, after
    // opaque walls have written depth and before the player's stencil pass.
    root.traverse((node) => {
      if (
        node instanceof InstancedMesh &&
        node.material instanceof MeshStandardMaterial &&
        (!boulder || node.visible)
      ) {
        if (!boulder) {
          node.renderOrder = 4;
          markCharacterForeground(node.material);
        }
        const painted = boulder
          ? node.material.vertexColors && node.geometry.hasAttribute("color")
          : node.geometry.hasAttribute("stoneLayer");
        if (seen.has(node.material)) return;
        seen.add(node.material);
        if (painted) paintStones(node.material, profile, boulder, winter);
        if (node.geometry.hasAttribute("petalOffset"))
          paintGroundPlant(node.material, "flower");
      }
    });
  }
  const meadow = profile.startsWith("ground-detail.grass-");
  if (
    meadow ||
    profile.startsWith("ground-detail.dry-grass-") ||
    (winter && profile.startsWith("world.reeds-"))
  ) {
    const seen = new Set<MeshStandardMaterial>();
    root.traverseVisible((node) => {
      if (
        !(node instanceof InstancedMesh) ||
        !(node.material instanceof MeshStandardMaterial) ||
        seen.has(node.material)
      )
        return;
      const material = node.material;
      seen.add(material);
      const blades = node.geometry.hasAttribute("grassBlade");
      if (meadow) {
        if (blades) paintGroundPlant(material, "grass");
        return;
      }
      // Vary the dry tufts between dusty sage and straw.
      const before = material.onBeforeCompile,
        key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        if (!shader.uniforms.worldWindBase) return;
        shader.vertexShader = shader.vertexShader.replace(
          "#include <color_vertex>",
          `#include <color_vertex>
        #if defined(USE_INSTANCING) && defined(USE_COLOR)
          vec2 clump = (instanceMatrix * vec4(worldWindBase,1.0)).xz;
          float gold = fract(dot(clump,vec2(0.519,0.327)));
          float tip = clamp((position.y-worldWindBase.y)/max(0.001,worldWindTop.y-worldWindBase.y),0.0,1.0);
          vec3 straw = mix(vec3(0.25,0.21,0.082), vec3(0.63,0.44,0.149), gold);
          vColor.rgb = mix(vec3(0.149,0.083,0.025),straw,0.26+tip*0.74);
        #endif`,
        );
      };
      material.customProgramCacheKey = () => `${key}/arid-tuft`;
      if (blades) paintGroundPlant(material, "straw");
    });
    return;
  }
  const needles = /^(tree\.snow\.pine|woodland\.cedar)(-|$)/.test(profile);
  const shrub = /^(camp\.bush-|world\.shrub-|woodland\.flower-bush-)/.test(profile);
  const palm = profile.startsWith("tree.desert.palm");
  const broadleaf = /^woodland\.(oak|golden-tree)(-|$)/.test(profile);
  if (!needles && !shrub && !palm && !broadleaf) return;
  const seen = new Set<MeshStandardMaterial>();
  root.traverseVisible((object) => {
    if (!(object instanceof InstancedMesh) || !object.geometry.hasAttribute("color"))
      return;
    const material = object.material;
    if (!(material instanceof MeshStandardMaterial) || seen.has(material)) return;
    seen.add(material);
    const before = material.onBeforeCompile,
      key = material.customProgramCacheKey();
    const uniforms = {
      ...bindWorldGrain(material),
      worldBlossom: {
        value: broadleaf && canopy ? new Vector3(...canopy) : new Vector3(),
      },
      worldNeedles: { value: needles },
      worldSpeakerDepth: { value: 0 },
      worldGuideDepth: { value: 0 },
      worldPalm: { value: palm },
      worldPineSnow: { value: profile.startsWith("tree.snow.pine") },
      worldShrub: { value: shrub },
      worldDryBush: { value: profile === "camp.bush-desert" },
      worldBerries: { value: winter && profile.startsWith("woodland.flower-bush-") },
    };
    // Keep ordinary travel opaque on basic devices. A close-up needs just
    // the foreground fade, without the detailed branches or shadow pattern.
    let cutout = false;
    let fadeOnly = false;
    const depth = broadleaf ? object.customDepthMaterial : undefined;
    if (depth) {
      const wind = depth.onBeforeCompile,
        program = depth.customProgramCacheKey();
      depth.onBeforeCompile = (shader, renderer) => {
        wind.call(depth, shader, renderer);
        if (!cutout || !shader.uniforms.worldWindBase) return;
        // Project openings through overlapping leaf clusters along the light
        // direction. The coordinates follow the tree through wind and rebasing.
        shader.vertexShader = `varying vec3 vCrownLight;
          #if !defined(USE_COLOR) && !defined(USE_COLOR_ALPHA)
            attribute vec3 color;
          #endif
${shader.vertexShader}`.replace(
          "#include <project_vertex>",
          `#include <project_vertex>
           vec3 offsetFromRoot = mat3(instanceMatrix) * (position - worldWindBase);
           vec2 seed = (instanceMatrix * vec4(worldWindBase,1.0)).xz;
           // Keep timber solid. Inner leaves need a shared minimum opening
           // for a shaft of sunlight to pass through overlapping lobes.
           float radius = color.r > color.g * 1.35 ? 0. : max(.95,length(offsetFromRoot.xz));
           vCrownLight = vec3((mat3(viewMatrix)*offsetFromRoot).xy + mod(seed,7.0), radius);`,
        );
        shader.fragmentShader = `varying vec3 vCrownLight;
${shader.fragmentShader}`.replace(
          "#include <alphatest_fragment>",
          `#include <alphatest_fragment>
           vec2 grid = mat2(2.96,1.16,-1.6,3.91) * vCrownLight.xy;
           // Break up rows with ridges at two different scales.
           grid += 0.9 * abs(fract(grid.yx * vec2(0.61,0.87) + grid * 0.29) - 0.5);
           vec3 seed = fract(floor(grid).xyx * vec3(0.1031,0.1030,0.0973));
           seed += dot(seed, seed.yzx + 33.33);
           vec3 style = fract((seed.xxy + seed.yzz) * seed.zyx);
           vec2 p = fract(grid) - 0.5 + (style.xy - 0.5) * 0.46;
           p.x += (style.y - 0.5) * p.y * 1.65;
           float opening = smoothstep(0.12,1.36,vCrownLight.z) * (style.z*0.39-0.055);
           if (dot(p,p) + 0.16 * abs(p.x) < opening) discard;`,
        );
      };
      depth.customProgramCacheKey = () => (cutout ? `${program}/crown-light` : program);
    }
    if (broadleaf || palm || needles) {
      const render = material.onBeforeRender;
      material.onBeforeRender = (renderer, scene, camera, geometry, mesh, group) => {
        render.call(material, renderer, scene, camera, geometry, mesh, group);
        // The reflection can alternate with this camera on every frame.
        // Leave the main view's program in place while drawing the lake.
        if (camera.userData.worldReflection) {
          uniforms.worldSpeakerDepth.value = 0;
          uniforms.worldGuideDepth.value = 0;
          return;
        }
        uniforms.worldSpeakerDepth.value = camera.userData.speakerDepth ?? 0;
        uniforms.worldGuideDepth.value = camera.userData.guideDepth ?? 0;
        const fade =
          !uniforms.worldSurfaceClose.value &&
          (uniforms.worldSpeakerDepth.value > 0 || uniforms.worldGuideDepth.value > 0);
        if (fadeOnly !== fade) {
          fadeOnly = fade;
          material.needsUpdate = true;
        }
        if (cutout !== uniforms.worldSurfaceClose.value) {
          cutout = uniforms.worldSurfaceClose.value;
          material.needsUpdate = true;
          if (depth) depth.needsUpdate = true;
        }
      };
    }
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      // A zero-height or otherwise rigid source has no wind pivot.
      if (!shader.uniforms.worldWindBase) return;
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = `${varyings}\n${shader.vertexShader}`.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>\n${coordinates}`,
      );
      const crown = cutout
        ? "#define WORLD_LEAF_EDGES\n"
        : fadeOnly
          ? "#define WORLD_SPEAKER_FADE\n"
          : "";
      shader.fragmentShader = `${crown}${varyings}\n${worldGrainUniforms}
        uniform bool worldHigh;
        uniform vec4 worldViewTarget;
        uniform float worldSpeakerDepth;
        uniform float worldGuideDepth;
        uniform bool worldNeedles;
        uniform bool worldPalm;
        uniform vec3 worldBlossom;
        uniform bool worldPineSnow;
        uniform bool worldShrub;
        uniform bool worldBerries;
        uniform bool worldDryBush;
        ${shader.fragmentShader}`.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\n${foliage}`,
      );
      // The scene has one directional light. Reuse its shadowed sample before
      // cloud cover is applied so thin sunlit edges can transmit light.
      if (cutout)
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <lights_fragment_begin>",
          `#include <lights_fragment_begin>
           #if NUM_DIR_LIGHTS == 1
             if (worldHigh && !bark && !worldPineSnow) {
               float day = smoothstep(.9,3.1,directionalLights[0].color.r);
               if (vSpray.y > 0.) {
                 float thin = worldPalm ? .16+.84*vSpray.x-.13*vSpray.y : smoothstep(.25,.95,vSpray.y);
                 float angle = dot(geometryNormal,directLight.direction);
                 float back = max(0.,-dot(geometryViewDir,directLight.direction));
                 float wrap = max(0.,.52-angle) * (.29+.44*back) * thin;
                 vec3 tint = worldNeedles ? vec3(.11,.35,.32) : vec3(.38,.47,.045);
                 if (sprayLeaf) {
                   // The exposed outer leaves transmit amber sun. Keep the
                   // overlapping leaves at the base of each twig cooler.
                   float rim = crownLight;
                   tint = mix(vec3(.26,.32,.035),vec3(.62,.54,.028),rim);
                   wrap += .13 * rim * (1.-max(0.,angle));
                 }
                 reflectedLight.directDiffuse += directLight.color * tint * ((diffuseColor.g + .09) * wrap * day);
               }
               if (!isOrthographic && day > 0.) {
                 // Exposed sprays on the sunward side catch light even where their
                 // broad face turns away. Use the same shadow sample as the lobe.
                 vec3 reach = mat3(viewMatrix) * vec3(plant.x,0.,plant.z);
                 float sunward = smoothstep(-.48,1.,dot(reach,directLight.direction));
                 float face = dot(geometryNormal,directLight.direction);
                 float tip = cedarSpray ? smoothstep(.61,1.02,face+.48*leaf+.28*needleTip)*(.04+.38*needleTip)
                           : worldPalm ? smoothstep(.44,.95,vSpray.x)*(1.-smoothstep(.0,.50,vSpray.y))
                           : sprayLeaf ? smoothstep(.36,.75,vSpray.y) : 0.;
                 float fringe = sunward*tip*(.16+.84*smoothstep(-.05,.74,face));
                 float grove = smoothstep(9.,27.,vViewPosition.z);
                 float exposed = smoothstep(.34,.95,height) * (.33 + .67*vPlantTone);
                 vec3 canopy = mix(vec3(.33,.56,.81),vec3(1.47,1.10,.77),exposed);
                 vec3 tint = mix(vec3(.62,.76,.87),vec3(1.31,.98,.51),sunward);
                 tint *= mix(vec3(1.),canopy,grove);
                 if (cedarSpray) {
                   // Give the end of each sunward spray a warm crest. Keep
                   // the broad skirts in cool sky light between those tips.
                   float crest = smoothstep(.18,.88,needleTip + .28*leaf + .76*(fleck-.43));
                   fringe += crest*sunward*smoothstep(-.25,.76,face)*(.12+.84*grove);
                   tint *= vec3(.15,.43,.65) + crest*vec3(.16,.29,.19);
                   // Light penetrates the thinner tiers near the top. Keep the
                   // underside of the lower branches in cool reflected sky.
                   float upper = smoothstep(.04,.97,height);
                   fringe += (.14+.74*crest) * upper * (.15+.85*sunward);
                   #if defined( RE_IndirectDiffuse )
                     irradiance *= 1. + day *
                       (vec3(-.14,-.05,-.17) + crest*vec3(.21,.32,.28));
                   #endif
                 } else if (sprayLeaf) {
                   tint *= mix(vec3(.23,.45,.54),vec3(1.23,.90,.21),crownLight);
                   fringe *= .21+1.14*crownLight;
                   // A turned leaf transmits more than a face lit head-on.
                   fringe += crownLight * (.24+.78*sunward) * height * (1.-max(0.,face));
                   // Diffuse sky reaches the leaves at the outer edge even
                   // when another bough shields the branch from direct sun.
                   reflectedLight.indirectDiffuse += vec3(.012,.026,.004) *
                     (day*crownLight*(1.-grove));
                 }
                 reflectedLight.directDiffuse *= mix(vec3(1.),tint,day);
                 vec3 rimLight = cedarSpray ? vec3(.063,.082,.013) : vec3(.082,.085,.014);
                 reflectedLight.directDiffuse += directLight.color * rimLight * (day*fringe);
                 float openSky = cedarSpray ? .23 + .66*needleTip : 1.;
                 reflectedLight.indirectDiffuse += vec3(.012,.036,.046) * day * grove * (1.-exposed)*openSky;
               }
             }
           #endif`,
        );
    };
    material.customProgramCacheKey = () =>
      `${key}/world-foliage${cutout ? "/leaves" : fadeOnly ? "/speaker" : ""}`;
  });
};

/** Shape the nearest plants in the colour pass. Keep the opaque silhouettes
 * for small profiles and for the light's view. */
const paintGroundPlant = (
  material: MeshStandardMaterial,
  kind: "grass" | "straw" | "flower",
) => {
  const flowers = kind === "flower";
  const grain = bindWorldGrain(material);
  const render = material.onBeforeRender;
  const before = material.onBeforeCompile;
  // A flower can share a material with a stone whose grain loads later.
  const key = material.customProgramCacheKey.bind(material);
  let detailed = false;
  material.onBeforeRender = (renderer, scene, camera, geometry, mesh, group) => {
    render.call(material, renderer, scene, camera, geometry, mesh, group);
    const enabled =
      grain.worldSurfaceClose.value && (!flowers || grain.worldHigh.value);
    if (detailed !== enabled) {
      detailed = enabled;
      material.needsUpdate = true;
    }
  };
  material.customProgramCacheKey = () => (detailed ? `${key()}/${kind}` : key());
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    if (!detailed) return;
    if (flowers) {
      shader.vertexShader = `attribute vec2 petalOffset;
        ${shader.vertexShader}`.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        ${plantProximity}
        vec2 rim = petalOffset * .00125;
        vec2 pivot = position.xz - rim;
        vec2 tilt = 2. * fract(pivot*vec2(3.1,2.4) + instanceMatrix[3].xz * .389) - 1.;
        // Fold the rays into a narrower, tilted cup. The far lip catches light.
        float span = length(rim);
        float side = dot(rim,tilt);
        transformed.xz -= rim * (.25 + .08 * tilt.x) * closePlant;
        transformed.y += (.27 * span + .36 * side) * closePlant;
        #ifdef USE_COLOR
          vColor.rgb *= 1. + (.77 * span + 2.5 * side) * closePlant;
        #endif`,
      );
      return;
    }
    if (!shader.uniforms.worldWindBase) return;
    shader.vertexShader = `attribute vec2 grassBlade;
      uniform bool worldHigh, worldGroundContacts;
      varying vec3 vBlade;
      ${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vec2 tuft = (instanceMatrix * vec4(worldWindBase,1.)).xz;
      float sunTip = fract(dot(tuft,vec2(.371,.716)));
      float shoulder = grassBlade.y*(1.-grassBlade.y);
      transformed.xz *= .82+.18*grassBlade.y;
      ${plantProximity}
      float arch = worldHigh ? closePlant : 0.;
      // Draw the two shoulders together and carry the bend higher on tall leaves.
      transformed.xz += mix(.082,.009,arch)*shoulder*(1.-2.*grassBlade.x)*vec2(-normal.z,normal.x);
      transformed.y += .29*arch*shoulder*position.y;
      float curl = fract(sunTip+dot(position.xz,vec2(3.41,2.52)));
      vBlade = vec3(grassBlade, mix(sunTip,curl,.52*grassBlade.y));
      transformed.y -= .136*curl*grassBlade.y*grassBlade.y*position.y;
      // Press the tips away from the traveller without moving blade roots.
      if (worldViewTarget.w > 0. && worldGroundContacts && worldWind.y > 0. && closePlant > 0.) {
        mat4 plant = modelMatrix * instanceMatrix;
        vec3 away = (plant * vec4(transformed, 1.)).xyz - worldViewTarget.xyz;
        float press = (1. - smoothstep(.13, .57, length(away.xz))) * grassBlade.y * closePlant;
        vec2 push = away.xz * press * .72;
        transformed.x += dot(plant[0].xz, push) / max(.001, dot(plant[0].xz, plant[0].xz));
        transformed.z += dot(plant[2].xz, push) / max(.001, dot(plant[2].xz, plant[2].xz));
        transformed.y -= .55 * press * (position.y - worldWindBase.y);
      }`,
    );
    shader.uniforms.worldHigh = grain.worldHigh;
    shader.uniforms.worldGroundContacts = grain.worldGroundContacts;
    shader.fragmentShader = `varying vec3 vBlade;
      uniform bool worldHigh;
      uniform bool worldGroundContacts;
      ${shader.fragmentShader}`.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      const vec3 soil = ${kind === "straw" ? "vec3(.419,.275,.093)" : "vec3(.115,.179,.037)"};
      ${grassPaint}`,
    );
  };
};

const plantProximity = `
  float closePlant = 1. - smoothstep(10.,26.,-(modelViewMatrix * instanceMatrix[3]).z);
`;

const grassPaint = `
  {
    float h = vBlade.y;
    float x = 2.*vBlade.x-1.;
    float seed = vBlade.z;
    float footprint = max(fwidth(x), fwidth(h)*2.);
    float visible = 1.-smoothstep(.15,.55,footprint);
    float curve = 1.36*h*(1.-h)*(seed-.5);
    float u = abs(x + curve);
    float groove = abs(u-.21-h*(.21+.18*seed));
    float edge = 1.-smoothstep(.029,.143+footprint*.17,groove);
    float rib = 1.-smoothstep(.02,.135+footprint*.28,u);
    float fold = worldHigh ? 1.02+.11*rib-.24*edge : 1.08+.18*rib-.5*edge;
    // Taper into the soil at the root and soften edge-on slivers.
    float fine = smoothstep(.62,1.54,footprint+.41*h);
    float root = max(1.-smoothstep(.01,.39,h), fine*.76);
    diffuseColor.rgb *= mix(1.,fold,visible) * (1.-.16*h);
    diffuseColor.rgb *= mix(vec3(.81,.97,1.07),vec3(1.13,1.01,.92),seed);
    diffuseColor.rgb += vec3(.064,.046,.008)*smoothstep(.46,.93,h)*seed;
    diffuseColor.rgb = mix(diffuseColor.rgb,soil,root*.92);
    if (worldHigh && worldGroundContacts) {
      // Carry the soft ground contact up the shoot, fading out on narrow blades.
      float base = (1.-smoothstep(.05,.46,h))*(1.-smoothstep(.3,1.3,footprint));
      diffuseColor.rgb *= 1.-vec3(.54,.51,.43)*base;
    }
    normal = normalize(normal + viewMatrix[1].xyz * (.67+root*3.12));
  }
`;

const varyings = `
  varying vec4 vBranch;
  varying float vPlantTone;
  varying vec2 vSpray;
`;

// Use undeformed, instance-local metres. Detail follows the branch under wind
// and keeps its scale through model quantisation, placement and sector shifts.
const coordinates = `
  vec3 plantOffset = mat3(instanceMatrix) * (position - worldWindBase);
  float plantHeight = max(0.001, (mat3(instanceMatrix) * (worldWindTop - worldWindBase)).y);
  vBranch = vec4(plantOffset, clamp(plantOffset.y / plantHeight, 0.0, 1.0));
  vec2 seed = (instanceMatrix * vec4(worldWindBase,1.0)).xz;
  vSpray = uv;
  vPlantTone = fract(dot(seed,vec2(0.37619, 0.57913)));
`;

const foliage = `
  vec3 plant = vBranch.xyz;
  vec3 plantUp = viewMatrix[1].xyz;
  float facing = dot(normal, plantUp);
  vec3 pigment = diffuseColor.rgb;
  if (worldDryBush) {
    float leaf = smoothstep(0.06,0.44,pigment.g);
    vec3 sage = mix(vec3(0.21,0.23,0.085),vec3(0.46,0.28,0.095),vPlantTone);
    pigment=mix(vec3(0.114,0.052,0.018),sage,leaf);
  }
  bool bark = !worldShrub && pigment.r > pigment.g * 1.35;
  float height = vBranch.w;
  float variegation = 0.43, fleck = 0.43, leaf = 0.0;
  // Detailed conifers encode tip and rim weights in the colour bytes.
  // The compact distant crowns have no spray coordinates.
  bool cedar = worldNeedles && !worldPineSnow;
  bool cedarSpray = cedar && vSpray.y > 0.;
  float needleTip = pigment.r * (255. / 32.);
  #if defined(WORLD_LEAF_EDGES) || defined(WORLD_SPEAKER_FADE)
  // The speaker can be between trunks even when every shoulder is blocked.
  // Clip bark only in front of the face during dialogue. Keep the existing
  // soft fade for the leaves and solid bark along ordinary travel routes.
  if (bark && worldSpeakerDepth > 0. && vViewPosition.z < worldSpeakerDepth) discard;
  float clearDepth = max(max(.75, worldSpeakerDepth), worldGuideDepth);
  if (!bark && worldViewTarget.w > 0. && vViewPosition.z < clearDepth + .9) {
    float coverage = smoothstep(clearDepth, clearDepth + .9, vViewPosition.z);
    if (rand(gl_FragCoord.xy) >= coverage) discard;
  }
  #endif
  #ifdef WORLD_LEAF_EDGES
  // Local coordinates describe the centre blade and both flanking leaves.
  // Discard the gaps before any surface reads, preserving the opaque base.
  float crownLight = 0.;
  bool sprayLeaf = !worldPalm && !worldNeedles && vSpray.y > 0.;
  if (sprayLeaf) {
    vec2 p = vec2(abs(vSpray.x*2.-1.), vSpray.y);
    vec2 a, b;
    // The full-size spray has room for a second, shorter pair of leaves.
    // Fan out from a common stem so the tips turn with the branch in wind.
    if (worldHigh) {
      // Stagger the pairs along each twig. Short, oval tips leave pockets
      // of light between lobes.
      float turn = dot(plant,vec3(.39,.21,-.37)) + vPlantTone;
      float tilt = abs(fract(turn)-.5) - .25;
      p.y += (vSpray.x-.5) * .64 * tilt;
      // The short outer leaves of a spray emerge from overlapping shade.
      // Keep that division rooted in the branch as it sways and turns.
      crownLight = smoothstep(.43,.88,p.y + 1.08*tilt + .27*(vSpray.x-.5));
      a = (p - vec2(.0,.55)) * vec2(3.31,3.35);
      b = vec2(.32*p.x-.95*p.y+.17,.95*p.x+.32*p.y-.57) * vec2(5.31,3.1);
      vec2 c = vec2(.72*p.x-.69*p.y+.094,.69*p.x+.72*p.y-.633) * vec2(4.87,3.18);
      if (dot(c,c)<dot(b,b)) b=c;
    } else {
      vec2 side = vec2(p.x*.684-p.y*.73,p.x*.73+p.y*.684);
      a = (p-vec2(0.,.511)) * vec2(3.41,2.1);
      b = (side-vec2(.04,.51)) * vec2(3.6,2.12);
    }
    vec2 blade = dot(a,a)<dot(b,b)?a:b;
    float taper = worldHigh ? .12 + 1.62*max(blade.y,0.) : .22 + 1.2*max(blade.y,0.);
    float shape = dot(blade,blade) + taper * abs(blade.x);
    if (shape>1. && p.y>.055) discard;
    // The branch carries the outward normal of the lobe on both sides.
    if (!gl_FrontFacing) normal = -normal;
    if (worldHigh) {
      // The central vein divides two planes facing slightly different light.
      float curl = .38 * blade.x + .16 * blade.y;
      normal = normalize(normal + plantUp * curl);
      pigment *= (.87 + .21 * blade.y) * vec3(.91,.99,1.14);
    }
    facing = dot(normal, plantUp);
    float vein = 1.-smoothstep(.01,.08,abs(blade.x));
    leaf = .09 + .24*p.y - .49*shape + blade.x*.34 + vein*.16;
    fleck = .40 + leaf*.18;
  } else if (worldPalm && !bark && vSpray.y > 0.) {
    // Angle pairs of leaflets away from the stem. Fade the splits before
    // they become narrower than a pixel.
    float fold = vSpray.y;
    float row = vSpray.x * (6.2 + 2.8*vSpray.x) - .57*(1.-fold) + .28*vPlantTone;
    float visible = 1.-smoothstep(.20,.58,fwidth(row));
    float rib = abs(fract(row)-.5);
    float outer = (1.-smoothstep(.08,worldHigh ? .59 : .47,fold))*visible;
    float split = .37 + .51 * fract(floor(row)*.618 + vPlantTone);
    float gap = worldHigh ? .18-.12*smoothstep(.72,.93,vSpray.x) : .13;
    if (rib > .50 - gap*outer*split) discard;
    if (worldHigh) {
      // Give each leaflet its own ridge. Taper the fold before the main
      // stem and soften the ridges as the slots disappear with distance.
      float curl = (.27 - rib) * visible * (1.-smoothstep(.37,.88,fold));
      pigment *= (.34 + .6*vSpray.x) * (1. + (split + .41)*curl);
      pigment *= vec3(.52,.92,1.08) + vec3(.45,.08,.0)*smoothstep(.42,.88,vSpray.x);
      normal += plantUp * (1.46*curl);
    }
    float vein = smoothstep(.939,.997,fold);
    pigment *= .36 + .23*fold + .31*vSpray.x + (.49 - 1.18*rib)*outer;
    normal = normalize(normal + plantUp*((.53 - rib)*outer + .18*vSpray.x));
    pigment += vec3(.087,.084,.006) * smoothstep(.41,1.,vSpray.x);
    pigment += (worldHigh ? vec3(.206,.146,.011) : vec3(.105,.077,.009)) * vein;
    variegation = .38 + .071*fold;
    fleck = .416 + .137*vein;
  } else if (worldPalm && !bark) {
    // At distance the vertex colours carry the whole fold.
    pigment *= .65;
    variegation = .408;
  } else
  #endif
  if (worldSurfaceClose && worldTerrainDetail > 0.0) {
    // Use the most face-on projection for the leaf silhouettes. The broader
    // colour field wraps around gaps and across the three projection axes.
    vec3 n = abs(normal * mat3(viewMatrix));
    vec2 uv = n.x > n.z ? plant.zy : plant.xy;
    if (bark) {
      uv.y *= 0.14;
      variegation = texture2D(worldTerrainSurface, uv / 0.82).r;
      fleck = texture2D(worldTerrainSurface, uv / 0.26).r;
      if (worldPalm && vSpray.x > 0.) {
        // A ring of shed fronds overlaps the next. Vary the turn and
        // height between rings and keep the scars attached through wind.
        vec2 axis = vSpray - .498;
        float band = plant.y * (3.92 + .67*vPlantTone);
        if (worldHigh) {
          // Older scars are wider near the roots. Twist each ring about
          // the trunk, keeping the overlap continuous around its seam.
          float twist = abs(fract(plant.y*.31 + vPlantTone) - .5);
          band *= .90 + .23*height;
          band += 1.31*twist + .67*dot(axis,vec2(twist,.04));
        }
        // Measure the footprint before wrapping the angle at the seam.
        float footprint = max(fwidth(band), length(fwidth(axis)) * 2.);
        if (footprint < .28) {
          float drift = abs(fract(plant.y*.57 + vPlantTone) - .5);
          // Anchor each plate to the trunk. Keep the fine grain inside
          // its face so thin fibres cannot tear the outline of the lip.
          float grain = worldHigh ? .36 : 1.;
          band += dot(axis,vec2(.39,-.27)) + drift*1.14
                + grain*((variegation-.43)*.49 + (fleck-.43)*.11);
          float around = atan(axis.y,axis.x) * (5. / 6.2831853) + vPlantTone;
          around += (.34+axis.x)*drift - .093*band
                  + grain*(.22*(fleck-.43) + .47*(variegation-.43));
          if (worldHigh) around += .48*dot(axis,vec2(.49,-.56))*(.64+drift) + .52*drift;
          float row = floor(band);
          float wear = fract(row*.618 + vPlantTone);
          float offset = fract(around + row*.447 + wear*.24) - .5;
          float edge = 1. - fract(band) - offset*offset*(.84 + wear*.64 + .3*axis.y);
          if (edge < 0.) {
            wear = fract(wear+.618);
            offset = fract(around + (row+1.)*.447 + wear*.24) - .5;
            edge = 2. - fract(band) - offset*offset*(.84 + wear*.64 + .3*axis.y);
          }
          float root = smoothstep(.56,1.035,edge);
          float side = smoothstep(.36,.51,abs(offset) + .076*root);
          float lip = 1. - smoothstep(.008,.188,edge);
          float scar = (1.03 + lip*.25 - .64*root - .35*side)*(.9+.21*wear);
          float visible = (1. - smoothstep(.056,.28,footprint))
                        * (.31+.69*smoothstep(.0,.145,height));
          pigment *= mix(1.,scar,visible);
          vec3 slope = cross(normal,plantUp) * offset*(.72+.61*side)
                     + plantUp*(1.1*lip-.39*root);
          if (worldHigh) {
            float bevel = 1.-smoothstep(.018,.087+footprint,edge);
            float seam = smoothstep(.39,.5,abs(offset));
            float fibre = smoothstep(.28,.50,fleck+.19*(wear-.5));
            bevel *= .31+.74*fibre;
            slope = cross(normal,plantUp) * offset*(.69+1.44*side)
                  + plantUp*(1.12*bevel+.29*lip-.62*root);
            pigment *= mix(vec3(1.),vec3(.68,.75,.93)+.39*fibre
                     + vec3(.59,.43,.27)*bevel - .17*seam,visible);
          }
          normal = normalize(normal + visible*slope);
        }
      }
    } else {
      // Cedar boughs use the spray coordinates for fine markings. A single
      // diagonal projection keeps larger patches continuous over the folds.
      vec2 patchUv = plant.xz / 2.7;
      if (cedar) patchUv += plant.y * vec2(.23,-.16);
      variegation = texture2D(worldTerrainSurface, patchUv).r;
      if (!cedar) {
        vec3 grain = vec3(texture2D(worldTerrainSurface, plant.yz / 2.7).r,
                          variegation, texture2D(worldTerrainSurface, plant.xy / 2.7).r);
        variegation = dot(n*n, grain);
      }
      if (n.y > max(n.x,n.z)) uv = plant.xz;
      bool spray = worldNeedles && vSpray.y > 0.;
      vec2 detail = uv;
      // Follow each spray toward the tip. Wind and surface normals can
      // change without sliding painted needles across adjacent branches.
      if (spray) {
        float across = abs(vSpray.x - 0.498);
        detail = vec2((vSpray.x-.498)*2.65/(vSpray.y+.96),
                      vSpray.y*.72-plant.y*.48-across*(1.18-.69*across));
      }
      fleck = texture2D(worldTerrainSurface, detail / 0.84).r;
      vec2 cells = detail * (spray ? vec2(9.1,7.3) : vec2(4.1,4.7));
      #ifdef WORLD_LEAF_EDGES
        bool crown = !worldPalm && !worldNeedles;
        if (crown) {
          cells = mat2(.49,.33,-.32,.48) * cells;
          cells += .43 * vec2(fleck, variegation);
        }
      #endif
      float aa = max(0.01, length(fwidth(cells)) * 0.44);
      if (spray) {
        cells.x += (fleck-.43)*.28;
        cells.y += (variegation - .43) * .38 + .47 * floor(cells.x);
      }
      vec3 seed = fract(floor(cells).xyx * vec3(0.1031,0.1030,0.0973));
      seed += dot(seed, seed.yzx + 33.33);
      vec3 style = fract((seed.xxy + seed.yzz) * seed.zyx);
      vec2 local = fract(cells) - 0.5 + (style.xy - 0.5) * 0.37;
      if (spray) {
        // Each spray carries staggered, tapering tufts. The raised edge
        // catches the key while its lower neighbour stays in shade.
        local *= .91;
        local.x += .66 * local.y * (style.z-.5);
        float shape = abs(local.x) + 1.07 * local.y * local.y;
        float mask = 1. - smoothstep(.22-aa,.27+aa,shape);
        float visible = 1.-smoothstep(.07,.26,aa);
        leaf = mask * visible * (.42 + style.z * .86 - shape*3.9 - local.x*1.4);
        #ifdef WORLD_LEAF_EDGES
          // The two edges meet at the bud. Map the packed core (1) and rim
          // (32) back to the full span before measuring their pixel widths.
          float rim = (pigment.g * 255. - 1.) / 31.;
          float edge = 1. - rim;
          float span = rim - needleTip;
          // Each ray from a fan centre to its rim has a constant tip weight
          // after projection. A notch on that ray always reaches the outline.
          float arc = clamp(needleTip / max(.01,rim),0.,1.);
          float phase, fringe;
          if (worldHigh) {
            // Differentiate the two linear weights before their ratio. A
            // small camera shift must not change the width of the cuts.
            phase = arc * (1.8 + .44*arc + .36*vPlantTone) + .14*vPlantTone;
            fringe = 1. - smoothstep(.07,.28,fwidth(needleTip) + fwidth(span));
          } else {
            float run = vSpray.y + .40 * abs(vSpray.x-.498);
            phase = worldPineSnow ? run * (11.4+6.6*run) + vPlantTone
                  : arc * (2.45 + .95*arc) + .43*vPlantTone;
            fringe = 1. - smoothstep(.07,.22,fwidth(phase));
          }
          float pixel = fwidth(edge);
          if (fringe > 0.) {
            float cut, gap;
            if (worldHigh) {
              // Give each taper its own sunward face. The snow pillow
              // bridges most of the opening between adjacent sprays.
              float rib = fract(phase);
              fringe *= smoothstep(.02,.18,arc);
              cut = 1.-smoothstep(.02,.42,abs(rib - .52));
              float fold = 1.-smoothstep(.02,.29,abs(rib - .3));
              gap = min(pixel*16.,.27-.13*arc) * (worldPineSnow ? .39 : 1.);
              float curl = smoothstep(.24,.76,rim) * fringe;
              float spine = 1.-smoothstep(.0,.11,abs(rib - .37));
              leaf += curl*(1.08*fold-.49*cut+.47*spine-.13);
            } else if (worldPineSnow) {
              fringe *= smoothstep(.04,.31,needleTip);
              float tooth = fract(phase + .91*fleck + .82*variegation - .90*span);
              cut = smoothstep(.17,.70,tooth)*(1.-smoothstep(.72,.93,tooth));
              gap = min(pixel*2.4,.31*(1.-needleTip)) * (1.-smoothstep(.16,.54,pigment.b));
            } else {
              fringe *= smoothstep(.05,.24,arc);
              cut = max(0.,1.-abs(fract(phase)-.55)*3.3);
              gap = min(pixel*12.,.43*(1.-arc));
            }
            if (edge < gap*cut*fringe) discard;
            leaf += (.42-1.03*cut)*fringe*(1.-smoothstep(.015,.39,edge));
            if (worldHigh && !worldPineSnow) {
              float fold = 1.-smoothstep(.06,.47,span+.18*(fleck-.43));
              leaf += fringe * ((fold-.32)*.61 + (.41-cut)*.45*rim);
            }
          }
        #endif
        normal = normalize(normal + plantUp * (leaf * .35));
        fleck = mix(fleck, .38 + (fleck-.43)*.56 + mask*(.068+style.x*.048),visible);
      }
      #ifdef WORLD_LEAF_EDGES
      else if (crown) {
        // Foliage painted across a lobe stretches at its rim.
        // Measure across the view ray so the gaps close together on zoom out.
        vec3 viewDir = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
        float pixel = max(.01,2.31 * length(cross(viewDir,dFdx(vViewPosition))));
        float visible = 1. - smoothstep(.12,.27,pixel);
        float edge = 1. - smoothstep(.20,.68,abs(dot(normal,viewDir)));
        float gap = max(.26, 6. * (variegation * .63 + fleck * .37 - .29));
        if (!gl_FrontFacing || edge * visible > gap) discard;
        local.x += (style.z - 0.5) * local.y * 1.64;
        float shape = abs(local.x) + 1.6 * local.y * local.y;
        float bud = 1. - smoothstep(.34-pixel,.42+pixel,shape);
        float fold = smoothstep(-pixel,pixel,local.x);
        leaf = visible * (bud * (.27 + style.z*.72 + fold*.94) - .65);
        normal = normalize(normal + plantUp * leaf * .43);
      }
      #endif
      else {
        local.x += (style.z - 0.5) * local.y * 1.24;
        float shape = abs(local.x) + 2.6 * local.y * local.y;
        float mask = 1.0 - smoothstep(0.18-aa,0.18+aa,shape);
        leaf = mask * (1.0 - smoothstep(0.08,0.34,aa)) * (style.z + 0.65 * sign(local.x) - 0.23);
      }
    }
  }
  if (bark) {
    float grooves = smoothstep(0.24, 0.54, variegation * 0.74 + fleck * 0.26);
    vec3 grain = mix(vec3(0.055,0.033,0.025), vec3(0.216,0.139,0.093), grooves);
    vec3 timber = worldPalm ? pigment * (0.61 + 0.56 * grooves) : mix(pigment, grain, 0.71);
    diffuseColor.rgb = timber * (0.65 + 0.35 * smoothstep(0.0, 0.15, height));
  } else {
    float cluster = smoothstep(0.34, 0.51, variegation * 0.7 + fleck * 0.30);
    float tips = smoothstep(0.47,0.55,fleck);
    float sunward = clamp(0.24 * height + 0.45 * cluster + 0.18 * facing + 0.11 * vPlantTone + 0.02, 0.0, 1.0);
    // Warm the bright side of individual sprays before standard lighting, so
    // shadow maps still shade the entire crown and moonlight stays cool.
    float gold = 0.0;
    #if NUM_DIR_LIGHTS > 0
      if (worldSurfaceClose && !worldShrub) {
        float noon = smoothstep(0.9,3.1,directionalLights[0].color.r);
        float toward = smoothstep(0.12,0.87,dot(normal,directionalLights[0].direction));
        gold = toward * noon * (0.42 + 0.4 * tips + 0.18 * cluster);
        #ifdef WORLD_LEAF_EDGES
          if (!worldNeedles) gold *= sprayLeaf ? 1.78 : 1.41;
          // Some crowns stay cool, even on the sunlit side of a grove.
          if (worldHigh && !worldPalm && !worldPineSnow) gold *= .19 + .92 * vPlantTone;
          if (worldPalm) {
            gold += toward * noon * vSpray.x * .91;
            // Keep the folded underside green and concentrate amber at the tips.
            if (worldHigh) gold *= .18 + .92 * smoothstep(.51,.91,vSpray.x);
          }
        #endif
      }
    #endif
    float rim = worldPineSnow ? 0.54 * (variegation - 0.43) + 0.61 * (fleck - 0.43) + 0.085 * facing : 0.0;
    // Separate shaded stems from translucent tips on the same spray.
    // Reuse the filtered leaf mask so distant crowns retain their colour.
    float scatter = leaf * .42 + (tips - .5) * .28;
    sunward = clamp(sunward + scatter*.34,0.,1.);
    gold *= 1. + scatter;
    float white = smoothstep(0.45,0.69,pigment.b+rim);
    if(worldBerries) {
      vec3 frost = vec3(.34,.48,.60)*smoothstep(.59,.72,fleck + .12*facing);
      float berry=smoothstep(.35,.68,pigment.r);
      vec3 scarlet=mix(vec3(.64,.64,.86),vec3(1.23,.96,1.10),sunward+berry*.17);
      diffuseColor.rgb=pigment*scarlet+frost*(1.-berry);
    } else if (worldNeedles || white > 0.0) {
      vec3 green = mix(vec3(0.017,0.055,0.063), vec3(0.084,0.246,0.161), sunward);
      green *= 0.83 + tips * 0.40 + leaf * 0.41;
      if (cedarSpray) {
        // Keep the spine in cool shade and expose the tips on every tier.
        green *= vec3(.53,.61,.80) + vec3(1.45,1.28,.53)*needleTip;
        gold *= .10 + 1.27*needleTip;
      }
      green += vec3(0.113,0.097,0.014) * gold;
      float cover = white * smoothstep(0.243, 0.435, variegation * 0.57 + fleck * 0.43 + facing * 0.09 - leaf * 0.046);
      vec3 snow = mix(vec3(0.164,0.259,0.412), vec3(0.748,0.80,0.888), sunward);
      snow *= vec3(1.0) + gold * vec3(0.23,0.12,0.04);
      diffuseColor.rgb = mix(green, snow, cover);
    } else {
      vec3 shade = pigment * vec3(0.43,0.65,0.89) + vec3(0.008,0.028,0.026);
      vec3 light = pigment * vec3(1.22,1.18,0.91) + vec3(0.027,0.052,0.011);
      vec3 leaves = mix(shade, light, sunward);
      leaves += gold * vec3(0.26,0.159,0.012) * smoothstep(0.1,0.38,pigment.g);
      #ifdef WORLD_LEAF_EDGES
        leaves *= sprayLeaf ? 1.12 : .91;
      #endif
      if (worldBlossom.r>0.) {
        vec3 petals = mix(worldBlossom*vec3(.24,.14,.35),worldBlossom,sunward);
        petals += vec3(.25,.22,.18)*smoothstep(.59,.98,sunward)*vPlantTone;
        leaves=mix(leaves,petals,smoothstep(.04,.31,vPlantTone));
      }
      diffuseColor.rgb = leaves * (0.88 + tips * 0.24 + leaf * 0.48);
    }
    // Soften the downward facets with a radial canopy normal. A small sky
    // component keeps backlit tufts legible without lifting the whole tree.
    vec3 radial = normalize(vec3(plant.x,0.32,plant.z));
    vec3 canopy = normalize(mat3(viewMatrix) * radial + plantUp * 0.86);
    normal = normalize(mix(normal, canopy, 0.23 + 0.41 * max(0.0,-facing)));
  }
`;

/** Keep the basic colour program while grain is disabled or unavailable. */
const paintStones = (
  material: MeshStandardMaterial,
  profile: string,
  boulder: boolean,
  winter: boolean,
) => {
  const grain = bindWorldGrain(material);
  const render = material.onBeforeRender;
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const layer = boulder ? "boulder" : "stone-layer";
  let detailed = false;
  material.onBeforeRender = (renderer, scene, camera, geometry, mesh, group) => {
    render.call(material, renderer, scene, camera, geometry, mesh, group);
    const enabled = grain.worldSurfaceClose.value && grain.worldTerrainDetail.value > 0;
    if (enabled !== detailed) {
      detailed = enabled;
      material.needsUpdate = true;
    }
  };
  material.customProgramCacheKey = () => (detailed ? `${key}/${layer}` : key);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    // Three reuses the material uniform map across cached quality variants.
    Object.assign(shader.uniforms, grain, {
      stoneSnow: {
        value: boulder ? winter : profile.startsWith("ground-detail.snow-"),
      },
      stoneSand: { value: profile.startsWith("ground-detail.sand-") },
    });
    if (!detailed) return;
    shader.vertexShader = `${boulder ? "" : "attribute float stoneLayer;"}
      varying vec4 vStone;
      ${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      ${boulder ? boulderTone : "vStone = vec4(position, stoneLayer);"}
      #ifdef USE_INSTANCING
        vStone.xz += fract(instanceMatrix[3].xz);
      #endif`,
    );
    shader.fragmentShader = `${worldGrainUniforms}
      varying vec4 vStone;
      uniform bool stoneSnow;
      uniform bool stoneSand;
      ${shader.fragmentShader}`.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      ${boulder ? "#define WORLD_BOULDER" : ""}
      ${stonePaint}`,
    );
  };
};

// The full rock and its small silhouette share the same local coordinates.
const boulderTone = `
  vStone = vec4(position * .43, .5 + .44 * position.y);
  float exposed = smoothstep(-.54,.41,position.y);
  vColor.rgb *= mix(vec3(.39,.33,.41),vec3(.85,.84,.91),exposed);
`;

const stonePaint = `
  if (vStone.w > 0.) {
    // Keep broad planes readable without hardening the silhouette or the
    // adjacent stems. Fade small markings as a pixel spans the whole face.
    vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    normal = normalize(mix(normal, facet, .41));
    vec3 p = vStone.xyz;
    vec2 uv = p.xz + p.y * vec2(.52,-1.13);
    float field = texture2D(worldTerrainSurface, uv/.74).r - .43;
    float chip = texture2D(worldTerrainSurface, (p.zy + p.x * vec2(.68,.77))/.22).r - .43;
    float footprint = length(fwidth(p));
    float upward = dot(normal,viewMatrix[1].xyz);
    float crown = .55*vStone.w + .45*upward;
    vec3 rock = diffuseColor.rgb;
    rock *= .81 + .31*smoothstep(-.044,.039,field) + chip*.67;
    bool sandstone = stoneSand;
    #ifdef WORLD_BOULDER
      // Dry and mossy profiles share the same rock names. Read the palette.
      sandstone = !stoneSnow && diffuseColor.r > diffuseColor.g * 1.16;
    #endif
    if (sandstone) {
      // Slightly dipping sandstone beds with a fine pale line at the break.
      float visible = 1.-smoothstep(.01,.04,footprint);
      float layer = abs(fract(8.3*p.y + .33*p.z + .16*p.x + field*.42 + chip*.14)-.5);
      float vein = smoothstep(.02,.09,layer)-smoothstep(.10,.19,layer);
      rock *= 1. + visible*(.23*vein - .24*(1.-smoothstep(.0,.061,layer)))*(1.-smoothstep(.5,.8,upward));
      rock += vec3(.096,.081,.064)*smoothstep(.71,.89,crown + field);
    } else if (stoneSnow) {
      float cap = smoothstep(.46,.57,crown + field*.69 + chip*.47);
      rock = mix(rock*vec3(.55,.65,.82), vec3(.66,.79,.92)*(1.+.6*field), cap);
    } else {
      float moss = smoothstep(.54,.63,crown*.67 + field*1.29 + chip*.67);
      vec3 lichen = mix(vec3(.067,.098,.018),vec3(.29,.41,.068),smoothstep(.27,.88,upward));
      rock = mix(rock*vec3(.84,.84,1.),lichen*(.9+chip*1.2),moss);
    }
    diffuseColor.rgb = mix(rock,diffuseColor.rgb,smoothstep(.023,.084,footprint));
  }
`;
