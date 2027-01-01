import {
  Color,
  type MeshBasicMaterial,
  MeshLambertMaterial,
  type MeshStandardMaterial,
  type Object3D,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from "three";
import type { CharacterBody } from "@/validators/characterSprites";

// The fitted atlas animates lids, brow tension and mouth opening together.
const expressions = new WeakMap<Object3D, Vector3>();
const eyelids = new WeakMap<Object3D, { value: number }>();

/** Share one blink uniform across the eye materials belonging to an actor. */
export const registerCharacterEyes = (root: Object3D) => {
  const amount = { value: 0 };
  eyelids.set(root, amount);
  return amount;
};

/** Skip expression sampling on characters without a blink uniform. */
export const hasCharacterEyes = (root: Object3D) => eyelids.has(root);

/** Sample scene time directly so pausing and replay seeks reproduce the same expression. */
export const characterBlink = (clip: string, seconds: number) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  if (clip === "die") return Math.min(1, seconds / 0.24);
  if (clip !== "idle") return 0;
  const phase = seconds % 8.6;
  const t = phase - (phase < 4 ? 1.65 : 6.35);
  if (t <= 0 || t >= 0.22) return 0;
  const progress = Math.min(1, t / 0.07, (0.22 - t) / 0.12);
  return progress * progress * (3 - 2 * progress);
};

/** Layer brief syllables and pauses over the fitted face's idle brow and blink. */
export function speakCharacterLine(root: Object3D, seconds: number) {
  const pose = expressions.get(root);
  if (!pose) return;
  const phrase = Math.min(1, seconds * 6, (3.6 - seconds) * 5);
  pose.z =
    phrase *
    Math.max(0, 0.38 + 0.29 * Math.sin(29 * seconds) + 0.23 * Math.sin(17 * seconds)) *
    Math.min(1, Math.abs(Math.sin(seconds * 2.7)) * 3);
}

/** Sample facial expressions at the same absolute time as the actor pose. */
export const sampleCharacterEyes = (root: Object3D, clip: string, seconds: number) => {
  const pose = expressions.get(root);
  if (!pose) {
    const amount = eyelids.get(root);
    if (amount) amount.value = characterBlink(clip, seconds);
    return;
  }
  const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const blink = characterBlink(clip, time);
  if (clip === "idle" || clip === "stand") {
    const smile = Math.max(0, 1 - Math.abs((time % 8.6) - 3.5) / 1.8);
    pose.set(blink, -0.58 * smile * smile * (3 - 2 * smile), 0);
  } else if (clip === "hurt") {
    const recoil = Math.min(1, time / 0.06, Math.max(0, (0.46 - time) / 0.22));
    pose.set(recoil, 0.28, recoil * 0.7);
  } else if (clip === "die") pose.set(blink, 0, 0);
  else if (clip === "walk") pose.set(0, 0.15, 0);
  else {
    const strike =
      clip === "slash" || clip === "punch" || clip === "thrust" || clip === "throw";
    const effort = strike ? Math.max(0, 1 - Math.abs(time - 0.22) / 0.22) : 0;
    pose.set(0, clip === "combat" ? 0.7 : 1, effort);
  }
};

/** Keep the painted palette in linear space until the renderer converts it for display.
 * Shape the light from the animated view normal, retaining scene shadows and fog. */
export const shadeFittedCharacter = (
  shader: { vertexShader: string; fragmentShader: string },
  blink?: { value: number },
  tattoo = false,
) => {
  const face = Boolean(blink);
  const varying =
    (face ? "varying float eyeClosure;\n" : "") +
    "varying vec3 portraitLightDirection; varying vec3 characterRest; varying vec2 characterSurface;\n";
  shader.vertexShader =
    varying +
    (face
      ? `#ifdef USE_INSTANCING
 attribute float crowdBlink;
 #else
 uniform float characterBlink;
 #endif
`
      : "") +
    "attribute float _surface;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
    ${
      face
        ? `#ifdef USE_INSTANCING
    eyeClosure = crowdBlink;
    #else
    eyeClosure = characterBlink;
    #endif`
        : ""
    }
    mat3 portraitFrame = normalMatrix;
    #ifdef USE_INSTANCING
      portraitFrame *= mat3(instanceMatrix);
    #endif
    #ifdef USE_SKINNING
      portraitFrame *= mat3(skinMatrix);
    #endif
    portraitLightDirection = normalize(transpose(portraitFrame)*vec3(-.69,.86,.54));
    characterRest = position * 100.;
    characterSurface = 1. - step(.5, abs(_surface - vec2(2.,4.)));
    ${tattoo ? "if (abs(_surface - 1.) < .5 && position.x < -.15) characterSurface.x = -1.;" : ""}`,
    );
  if (blink)
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      eyePaint,
    );
  shader.fragmentShader =
    varying +
    (face ? "" : fabricWeave) +
    shader.fragmentShader
      .replace(
        "#include <shadowmap_pars_fragment>",
        `#include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>`,
      )
      .replace(
        "#include <opaque_fragment>",
        `
      vec3 n = normal;
      vec3 keyDirection = normalize(vec3(-.69,.86,.54));
      float lightAmount = dot(n,keyDirection);
      float visibility = getShadowMask();
      float key = smoothstep(.018,.07,lightAmount) * visibility;
      float rim = smoothstep(.68,.95,1.-abs(n.z));
      vec3 tint = mix(vec3(.44,.38,.55),vec3(1.11,1.05,1.01),key) + .095*lightAmount;
      vec3 pigment = diffuseColor.rgb;
      vec3 p = characterRest;
      ${face ? faceLight : garmentLight}
      ${tattoo ? armInk : ""}
      outgoingLight = pigment + vec3(.29,.21,.17)*rim*smoothstep(-.2,.46,n.y);
      // Shade the visible side of the silhouette. Fade steep gradients at distance
      // so locks and small accessories do not turn into solid bands of ink.
      float slope = fwidth(n.z);
      float width = clamp(2.4*slope,.125,.34);
      float ink = (1.-smoothstep(width*.68,width*1.24,abs(n.z))) * (1.-smoothstep(.18,.48,slope));
      ${
        face
          ? `float jawEdge = (1.-smoothstep(.19,.32,abs(n.z))) * (1.-smoothstep(154.,159.,p.y));
      ink = max(ink,jawEdge);`
          : ""
      }
      outgoingLight = mix(outgoingLight,vec3(.009,.008,.019),ink*.96);
      // Keep the illustrated key light, but let world light levels tint the palette
      // when the sun sets and the renderer disables its shadow map.
      #if NUM_DIR_LIGHTS > 0 && NUM_HEMI_LIGHTS > 0
        float sunlight = directionalLights[0].color.r;
        float skyFill = smoothstep(.5, 1.65, hemisphereLights[0].skyColor.b);
        // A disabled sun is a graphics preference. Use the sky alone in that case.
        float daylight = sunlight > 0. ? smoothstep(.1, 3., sunlight) : skyFill;
        float exposure = .74 * daylight + .26 * skyFill;
        outgoingLight *= mix(vec3(.39,.48,.68),vec3(1.),exposure);
      #endif
      #ifdef WORLD_CLOUD_LIGHT
        outgoingLight *= mix(1.,cloudLight,.72);
      #endif
      #include <opaque_fragment>`,
      );
};

// Only remap the painted eyes. Brows and the nose stay fixed, including on a closed lid.
const eyePaint = `
 #ifdef USE_MAP
   vec4 paint = texture2D(map,vMapUv);
   if (eyeClosure > 0.) {
     float x = abs(vMapUv.x - .5) * 64.;
     float y = (vMapUv.y - .6) * 25.;
     // The inner end of the angled brow sits lower than the outer lashes.
     float upper = -min(.62+.254*x,2.04);
     float region = smoothstep(1.2,1.56,x)*(1.-smoothstep(7.54,8.,x))
       * smoothstep(upper-.08,upper+.02,y)*(1.-smoothstep(1.32,1.62,y));
     float crease = .72-.075*(x-4.)*(x-4.);
     float sampleY = (y-crease*eyeClosure)/max(.13,1.-eyeClosure);
     vec3 skin = texture2D(map,vec2(.5,.6)).rgb;
     vec3 eye = texture2D(map,vec2(vMapUv.x,.6+.04*clamp(sampleY,upper,1.35))).rgb;
     float lash = (1.-smoothstep(.07,.18,abs(y-crease)))*smoothstep(1.44,2.,x)*(1.-smoothstep(6.6,7.2,x));
     vec3 closed = mix(skin,vec3(.039,.015,.037),lash);
     float visible = smoothstep(upper,upper+.08,sampleY)*(1.-smoothstep(1.24,1.36,sampleY));
     vec3 lid = mix(mix(skin,eye,visible),closed,smoothstep(.72,.86,eyeClosure));
     paint.rgb = mix(paint.rgb,lid,region);
   }
   diffuseColor *= paint;
 #endif
`;

const faceLight = `
  float brow = smoothstep(161.,163.6,p.y)*smoothstep(3.,7.,p.z);
  pigment *= mix(vec3(1.),vec3(.97,.78,.80),brow);
  float cheek = smoothstep(.2,.8,abs(p.x)*.13)*smoothstep(159.,162.5,p.y);
  float cheekLine = 5.32+.34*(p.y-160.)+.12*abs(p.y-159.);
  float plane = smoothstep(-.075,.075,cheekLine + sign(portraitLightDirection.x)*p.x + 4.*(portraitLightDirection.z-.41));
  plane = mix(plane,1.,smoothstep(.72,.95,portraitLightDirection.z));
  tint = mix(vec3(.81,.645,.67),vec3(1.045,1.,.98),plane);
  tint *= mix(vec3(.84,.72,.76),vec3(1.),max(visibility,1.-smoothstep(159.,162.5,p.y)));
  float skin = smoothstep(.16,.42,pigment.r)*(1.-smoothstep(.01,.08,pigment.b-pigment.r));
  pigment *= mix(vec3(1.),vec3(.96,.865,.81),skin);
  pigment = (pigment + vec3(.028,.004,.002)*cheek)*tint;
  float jaw = smoothstep(.42,.68,-n.y) * (1.-smoothstep(.22,.49,abs(n.z)));
  pigment *= mix(vec3(1.),vec3(.082,.045,.089),jaw*(1.-smoothstep(153.,155.,p.y)));
`;

const garmentLight = `
  float yarnLight = fabricLight(p / 180.);
  // Hair is painted in bind space. Fade individual strands once their spacing
  // approaches a few pixels so the highlight stays continuous on distant heads.
  float lockPhase = p.x*1.16+.42*p.z;
  float lockDetail = 1.-smoothstep(.85,2.4,fwidth(lockPhase));
  if(characterSurface.x>.5) {
    float axis = p.y+.23*p.x+.18*p.z;
    // Vary the width of locks and taper the highlights down long hair.
    float strand = cos(lockPhase+.64*sin(p.x+.27*p.y))*lockDetail;
    float crown = smoothstep(143.,169.,p.y);
    float streak = smoothstep(.0,.8,n.y+.12)*smoothstep(.04,.44,n.z);
    float band = 1.-smoothstep(.57,1.25,abs(axis-171.-.51*strand));
    // Reserve the violet undertone for dark locks, preserving saturated cool dyes.
    float peak = max(pigment.r,max(pigment.g,pigment.b));
    pigment = mix(pigment,vec3(.044,.022,.052),.72*(1.-smoothstep(.05,.115,peak)));
    pigment *= tint*(.86+(.062+.188*crown)*strand);
    pigment += vec3(.61,.60,.84)*(.047+.155*band)*streak*(.41+.59*visibility);
    pigment += vec3(.25,.36,.48)*smoothstep(.72,.93,n.x)*smoothstep(-.12,.72,n.y)*.45;
  } else {
    pigment *= tint*(1.+characterSurface.y*yarnLight);
    float neck = smoothstep(145.,149.,p.y)*(1.-smoothstep(153.,155.,p.y));
    pigment *= mix(vec3(1.),vec3(.84,.72,.81),neck);
    float collar = smoothstep(145.,151.,p.y)*(1.-smoothstep(151.,155.,p.y));
    pigment *= 1.-.26*collar;
    float sheen = smoothstep(.88,.96,dot(n,normalize(vec3(-.55,.44,.74))));
    float trouser = smoothstep(36.,43.,p.y)*(1.-smoothstep(88.,95.,p.y));
    // Keep the broad value changes anchored to the garment as the actor moves.
    float garment = characterSurface.y;
    float shoulder = smoothstep(107.,145.,p.y);
    float waist = 1.-smoothstep(2.,16.,abs(p.y-97.));
    float inner = 1.-smoothstep(3.,16.,abs(p.x));
    float recess = max(waist,trouser*inner);
    // Taper the grade at both ends of the dye range to retain dark folds and pale trim.
    float value = max(pigment.r,max(pigment.g,pigment.b));
    float depth = smoothstep(.004,.033,value);
    vec3 grade = mix(vec3(.91,.82,.99),vec3(1.24,1.14,1.19),shoulder)*(1.-mix(.16,.33,depth)*recess);
    pigment *= 1.+garment*(min(grade-1.,vec3(0.))*depth
      + max(grade-1.,vec3(0.))*(1.-smoothstep(.42,.82,value)));
    pigment += vec3(.037,.043,.068)*mix(1.,.28,trouser)*sheen*visibility*(1.-smoothstep(.05,.28,pigment.r));
    // Keep reflected light near the silhouette so the side planes stay dark.
    float facing = smoothstep(.59,.87,n.x);
    float edge = smoothstep(.78,.93,n.x);
    pigment += vec3(.071,.087,.148)*mix(facing,edge,garment*depth)*smoothstep(-.24,.58,n.y);
  }
`;

// The negative surface flag marks only skin on the right arm. Bind-space
// coordinates keep the ink below the sleeve as the elbow bends. Filter both
// edges together once the design becomes smaller than a screen pixel.
const armInk = `
  float armHeight = p.y - 114.7 - .12 * (p.x + 22.);
  float diamond = abs(armHeight) + .78 * abs(p.z + .4);
  float seal = abs(diamond - 1.68) - .36;
  float bands = max(abs(abs(armHeight) - .82) - .36, 2.45 - diamond);
  float inkDistance = min(seal,bands);
  float inkWidth = max(.035, .5 * fwidth(inkDistance));
  float tattooInk = (1. - smoothstep(-inkWidth,inkWidth,inkDistance))
    * (1. - smoothstep(.7,2.4,inkWidth)) * step(.9,-characterSurface.x);
  pigment = mix(pigment, pigment * .22 + vec3(.014,.012,.034), tattooInk);
`;

// Evaluate a diagonal weave in bind space. Fade it before threads become
// subpixel, and leave bright trim, highlights and skin alone.
const fabricWeave = `
  float weave(vec3 p) {
    vec2 uv = vec2(p.x+.53*p.z, p.y-.81*p.z);
    vec2 thread = vec2(uv.x+uv.y,uv.x-uv.y) * vec2(308., 366.);
    vec2 footprint = fwidth(thread);
    vec2 weight = 1.-smoothstep(vec2(.19),vec2(.55),footprint);
    vec2 yarn = abs(fract(thread)-.5)-.25;
    // A broad twill ridge carries a finer cross-thread. Filter each
    // direction independently as a sleeve turns away from the camera.
    vec2 threadLight = yarn * weight;
    return dot(threadLight, vec2(.62,.54)) + threadLight.x*threadLight.y*1.2;
  }

  // Pull the cloth up at the sides of the sash and under the arm.
  // Rest coordinates are in body heights on both rigs.
  float fabricLight(vec3 p) {
    float side = abs(p.x + .14*p.z);
    float seam = p.y - .38*side + .12*p.x + 1.8*p.x*p.x;
    float course = 31.*seam + 4.*p.z;
    float detail = 1.-smoothstep(.11,.42,fwidth(course));
    float folds = max(1.-smoothstep(.012,.074,abs(seam-.57)),
                      1.-smoothstep(.006,.048,abs(seam-.73)));
    float ridge = fract(course);
    float shadow = 1.-smoothstep(.03,.24,abs(ridge-.32));
    float crest = 1.-smoothstep(.01,.32,abs(ridge-.61));
    return weave(p) + detail*folds*(.19*crest-.25*shadow);
  }
`;

/** Preserve the authored base and dye channels when lighting a rigid or skinned surface. */
export const fittedLambertMaterial = (source: MeshBasicMaterial) =>
  new MeshLambertMaterial({
    name: source.name,
    color: source.color,
    map: source.map,
    vertexColors: source.vertexColors,
    side: source.side,
    alphaTest: source.alphaTest,
    opacity: source.opacity,
  });

/** Supply a continuous head normal in the mesh's own rest space. Three selects
 * flat shading for geometry without normals. Both shader stages need to agree
 * on the varying before skinning, instancing and shadow bias are applied. */
export const shadeRoundedHead = (
  shader: { vertexShader: string; fragmentShader: string },
  crest = "",
) => {
  // The crowd renderer bakes rigid attachments into the same bind space
  // as hair. An individually mounted shell stays local to the head socket.
  const normal = `${crest}
    #ifdef USE_SKINNING
      vec3 crown = position - vec3(0.,.94,0.);
      vec3 objectNormal = normalize(vec3(1.25*crown.x, max(-.032,crown.y), .9*crown.z));
    #else
      vec3 objectNormal = normalize(vec3(1.16*position.x, max(position.y-.013,-.012),position.z-.006));
    #endif
  `;
  shader.vertexShader =
    "#undef FLAT_SHADED\n#ifndef HAS_NORMAL\n#define HAS_NORMAL\n#endif\n" +
    shader.vertexShader.replace("#include <beginnormal_vertex>", normal);
  shader.fragmentShader =
    "#undef FLAT_SHADED\n" +
    shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "vec3 normal = normalize(vNormal);",
    );
};

const noPortrait = new Vector2();

/** Share a camera-relative edge light between locks, rigid gear and the
 * skinned outfit. Limit it to the speaker's depth so it fades into the crowd. */
export const bindPortraitLight = (
  material: MeshLambertMaterial | MeshStandardMaterial,
) => {
  const focus = { value: noPortrait };
  const draw = material.onBeforeRender;
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}/portrait`;
  material.onBeforeRender = function (
    renderer,
    scene,
    camera,
    geometry,
    object,
    group,
  ) {
    draw.call(this, renderer, scene, camera, geometry, object, group);
    focus.value = scene.userData.characterSunlight
      ? (camera.userData?.portrait ?? noPortrait)
      : noPortrait;
  };
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.portraitFocus = focus;
    shader.fragmentShader =
      "uniform vec2 portraitFocus;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `#if NUM_DIR_LIGHTS > 0
       if (portraitFocus.y > 0.) {
         float strength = portraitFocus.y * (1.-smoothstep(.42,.86,abs(vViewPosition.z-portraitFocus.x)));
         float facing = abs(dot(normal,normalize(vViewPosition)));
         float left = smoothstep(.12,.95,dot(normal,vec3(-.84,.54,.04)));
         float right = smoothstep(.28,.99,dot(normal,vec3(.85,.51,.1)));
         float edge = 1.-smoothstep(.04,.59,facing);
         float sun = smoothstep(.55,3.8,directionalLights[0].color.r);
         vec3 key = mix(vec3(.24,.37,.78),vec3(1.,.51,.21),sun);
         vec3 dye = saturate(diffuseColor.rgb);
         float value = max(dye.r,max(dye.g,dye.b));
         vec3 silk = dye / (.018+value);
         vec3 glint = key * left*(.008+edge*edge*1.16) + vec3(.16,.27,.54)*right*(.018+.26*edge);
         vec3 bounce = glint * (.16 + silk) + dye * (.045+.43*left);
         // Pick up the warm edges of painted hardware. Taper around dark
         // stitches and retain the original value of the surrounding cloth.
         float trim = smoothstep(.04,.31,dye.r-dye.g)*smoothstep(.015,.16,.82*dye.g-dye.b);
         bounce += trim*key*(.13+.84*smoothstep(.64,.99,dot(normal,vec3(-.53,.39,.75))));
         // Leave headroom for sunlit fur, gold and warm skin in painted textures.
         float peak = max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
         float reserve = 1.-.82*smoothstep(.24,.89,max(peak,1.8*dye.b));
         outgoingLight += strength * bounce * reserve;
       }
      #endif
      #include <opaque_fragment>`,
      );
  };
};

// Two crossing leather strips. The grip mask excludes the blade, guard and metal caps.
const gripBinding = `
  vec2 strands = vec2(gearPoint.y + gearPoint.z,gearPoint.y - gearPoint.z) + gearPoint.x*.7;
  strands *= 46.;
  vec2 cover = 1.-smoothstep(vec2(.12),vec2(.45),fwidth(strands));
  vec2 ridge = abs(fract(strands)-.5);
  vec2 seam = smoothstep(vec2(.30), vec2(.47), ridge);
  vec2 bevel = 1.-smoothstep(vec2(.0), vec2(.13), abs(ridge-.28));
  outgoingLight *= 1.+gripWeight*dot(cover, .23*bevel-.37*seam);
`;

/** Keep painted gear readable in shade while the sky and key catch its edges. */
export const createFittedGearMaterial = (
  source: MeshBasicMaterial,
  rounded: boolean,
  wrapped = false,
) => {
  const material = fittedLambertMaterial(source);
  material.customProgramCacheKey = () =>
    `${rounded ? "rounded" : "rigid"}-gear${wrapped ? "/grip" : ""}`;
  material.onBeforeCompile = (shader) => {
    const point = `varying vec3 gearPoint;\n${wrapped ? "varying float gripWeight;\n" : ""}`;
    shader.vertexShader =
      (wrapped ? "attribute float gripDye;\n" : "") +
      point +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\ngearPoint = position; ${wrapped ? "gripWeight = gripDye;" : ""}`,
      );
    shader.fragmentShader = point + fabricWeave + shader.fragmentShader;
    if (rounded) shadeRoundedHead(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `#if NUM_HEMI_LIGHTS > 0 && NUM_DIR_LIGHTS > 0
        vec3 light = directionalLights[0].color;
        float day = smoothstep(.34,1.52,hemisphereLights[0].skyColor.b);
        vec3 paint = saturate(diffuseColor.rgb);
        vec3 fill = mix(vec3(.23,.30,.49),vec3(.59,.53,.58),day);
        float edge = 1.-abs(normal.z);
        float facingLight = dot(normal,directionalLights[0].direction);
        float grazing = smoothstep(.16,.84,facingLight);
        outgoingLight = paint*fill + .50*outgoingLight
          + grazing*edge*edge * light * (.023+.11*paint);
        float silk = smoothstep(.73,.98,facingLight) * smoothstep(.21,.89,edge);
        outgoingLight += vec3(.047,.036,.027)*day*silk;
        float fabric = 1.-smoothstep(.055,.16,max(paint.r,max(paint.g,paint.b)));
        outgoingLight *= 1. + fabric*weave(gearPoint);
        ${wrapped ? gripBinding : ""}
      #else
        outgoingLight = diffuseColor.rgb;
      #endif
      #include <opaque_fragment>`,
    );
  };
  bindPortraitLight(material);
  return material;
};

/** Resolve travel lighting per draw so a shared look keeps its preview colours. */
export const configurePaintedClothing = (
  material: MeshStandardMaterial,
  body: CharacterBody = "male",
  actor?: Object3D,
  skin: readonly [number, number, number] = [246, 194, 167],
) => {
  const expression = new Vector3();
  if (actor) expressions.set(actor, expression);
  const complexion = new Color().setRGB(
    skin[0] / 255,
    skin[1] / 255,
    skin[2] / 255,
    SRGBColorSpace,
  );
  const sunlight = { value: false };
  const daylight = { value: false };
  material.onBeforeRender = (_, scene) => {
    sunlight.value = scene.userData.characterSunlight === true;
    daylight.value = scene.userData.characterDaylight === true;
  };
  material.onBeforeCompile = (shader) => {
    // Rest-space centre and radii of the painted irises on each rig.
    shader.uniforms.expression = { value: expression };
    shader.uniforms.complexion = { value: complexion };
    shader.uniforms.portraitEyes = {
      value:
        body === "male"
          ? [0.0156, 0.9318, 0.0052, 0.00495]
          : [0.019, 0.9173, 0.0062, 0.00695],
    };
    shader.uniforms.characterSunlight = sunlight;
    shader.uniforms.characterDaylight = daylight;
    shadePaintedClothing(shader);
  };
  bindPortraitLight(material);
};

/** Preserve the painted eyes and lips when a pixel covers several atlas texels.
 * The two rigs share facial landmarks in normalized rest space, across multiple UV islands.
 * A broader footprint estimates the local skin tone without sharpening the mip edges. */
export const shadePaintedClothing = (shader: {
  vertexShader: string;
  fragmentShader: string;
}) => {
  shadeOutfitLight(shader, true);
  const point = "varying vec3 paintedPoint;\n";
  shader.vertexShader =
    point +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\npaintedPoint = position;",
    );
  shader.fragmentShader =
    fabricWeave +
    `uniform bool characterSunlight;
    uniform bool characterDaylight;
    uniform vec4 portraitEyes;
    uniform vec3 expression;
    uniform vec3 complexion;

    // One coordinate system for the painted crease, moving lash and iris.
    vec2 eyelidPoint(vec2 face) {
      return (face-vec2(portraitEyes.x,0.))/vec2(2.*portraitEyes.z,portraitEyes.w);
    }
    ` +
    point +
    shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      #ifdef USE_MAP
        vec2 atlasDx = dFdx(vMapUv), atlasDy = dFdy(vMapUv);
        vec2 headDx=dFdx(paintedPoint.xy), headDy=dFdy(paintedPoint.xy);
        float footprint = length(vec2(headDx.y,headDy.y));
        if (paintedPoint.z>.034 && abs(paintedPoint.x)<.035 && abs(paintedPoint.y-.913)<.045) {
          // Follow each UV island's vertical axis when raising brows and lip corners.
          vec2 features=vec2(abs(paintedPoint.x),portraitEyes.y-paintedPoint.y);
          float tension=expression.y;
          if (footprint < .002 && tension!=0.) {
            float bend=tension*.00205*smoothstep(.001,.009,features.x);
            float browShift=tension*(1.-smoothstep(.006,.026,features.x)*1.36)*.00265
                *smoothstep(.001,.007,-features.y)*(1.-smoothstep(.020,.025,-features.y));
            float lipShift=bend*(1.-smoothstep(.003,.008,abs(features.y-.027)))*(1.-smoothstep(.009,.014,features.x));
            float det=headDx.x*headDy.y-headDy.x*headDx.y;
            if (abs(det)>1.e-12 && (browShift!=0. || lipShift!=0.)) {
              vec2 shift=(atlasDy*headDx.x-atlasDx*headDy.x)/det;
              diffuseColor.rgb=textureGrad(map,vMapUv+shift*(browShift+lipShift)*(1.-smoothstep(.001,.002,footprint)),atlasDx,atlasDy).rgb;
            }
          }
          // Sweep the lash from the upper arch down to the resting crease.
          // The lower lid rises to meet it so no iris shows through a closed eye.
          float close=expression.x;
          if (close>0. && abs(features.y)<.014) {
            vec2 lid=eyelidPoint(features);
            float side=lid.x;
            float arch=side*side;
            float crease=.44-.46*arch-.23*side;
            float edge=mix(-.83+.47*arch-.56*side,crease,close);
            float lower=mix(1.3,crease,smoothstep(.34,.95,close));
            float width=.08+min(footprint,.001)/portraitEyes.w;
            float cover=1.-smoothstep(edge-width,edge+width,lid.y)*(1.-smoothstep(lower-width,lower+width,lid.y));
            float mask=smoothstep(-1.6,-1.13,lid.y+.28*side)*(1.-smoothstep(.92,1.68,lid.y+.37*arch))*
              smoothstep(-1.12,-.73,side)*(1.-smoothstep(1.08,1.29,side))*
              smoothstep(.034,.040,paintedPoint.z);
            float fold=1.-smoothstep(.0,.72,abs(lid.y-edge+.32));
            vec3 skin=complexion*mix(vec3(.97,.89,.87),vec3(.89,.73,.71),fold);
            float lash=(1.-smoothstep(.055,.185+width*.3,abs(lid.y-edge)))*smoothstep(-.86,-.45,side)*(1.-smoothstep(.87,1.17,side));
            diffuseColor.rgb=mix(diffuseColor.rgb,skin,mask*max(cover,smoothstep(.82,.98,close))*smoothstep(0.,.21,close));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.024,.009,.031),lash*smoothstep(.02,.23,close));
          }
          if (footprint > .00046) {
            float lid = (1. - smoothstep(.013, .023, abs(paintedPoint.y - .924)))
                * (1. - smoothstep(.023, .032, abs(paintedPoint.x)));
            float mouth = (1. - smoothstep(.011, .018, abs(paintedPoint.y - .891)))
                * (1. - smoothstep(.007, .014, abs(paintedPoint.x)));
            float weight = smoothstep(.00046, .00195, footprint)
                * smoothstep(.034, .044, paintedPoint.z) * max(lid, mouth);
            vec3 localTone = textureGrad(map, vMapUv, atlasDx * 2.55, atlasDy * 2.55).rgb;
            float ink = 1. - luminance(diffuseColor.rgb) / max(.01, luminance(localTone));
            // A warm penumbra keeps fine lip and nose shadows from turning black.
            vec3 stroke = mix(vec3(.58,.75,.77), vec3(.83), lid);
            diffuseColor.rgb *= 1. - stroke * weight * smoothstep(.016, mix(.34,.44,lid), ink);
          }
        }
      #endif`,
    );
};

/** Add a soft key and silhouette falloff in view space without replacing the
 * surface's direct light, sky bounce, nearby lanterns or cast shadows. */
const shadeOutfitLight = (shader: { fragmentShader: string }, painted = false) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <opaque_fragment>",
    `float facing=abs(dot(normal,normalize(vViewPosition)));
    float edge=(1.-smoothstep(.06,.46,facing))*(1.-smoothstep(.15,.55,fwidth(facing)));
    float key=dot(normal,vec3(-.55,.61,.57));
    float form=smoothstep(-.28,.45,key);
    vec3 fill=mix(vec3(.72,.67,.75),vec3(1.055,1.015,.985),form);
    // Compress only the strong daytime key. Painted facial values need
    // headroom in direct sun, while sky fill and emissive details stay intact.
    #if NUM_DIR_LIGHTS > 0
      float sun=directionalLights[0].color.r;
      // Pick up light on grazing folds while retaining the dark outer contour.
      // Use the shadowed direct term so the rim disappears under cover.
      float slope=fwidth(facing);
      float rim=smoothstep(.04,.25,facing)*(1.-smoothstep(.25,.60,facing));
      rim*=1.-smoothstep(.12,.48,slope);
      float day=smoothstep(1.3,3.8,sun);
      vec3 bounce=vec3(.014,.019,.036)*smoothstep(-.26,.65,normal.y);
      outgoingLight+=day*(rim*(.48*reflectedLight.directDiffuse+bounce)+
          .18*reflectedLight.indirectDiffuse);
      ${painted ? clothBounce : ""}
      float excess=max(0.,sun-2.1);
      outgoingLight-=(reflectedLight.directDiffuse+reflectedLight.directSpecular)
          *(excess/(2.1+excess));
      ${painted ? travelDaylight : ""}
    #endif
    outgoingLight*=mix(fill,vec3(.39,.34,.45),edge*.49);
    ${painted ? portraitPlanes : ""}
    #include <opaque_fragment>`,
  );
};

// The painted features span multiple UV islands. Anchor the key, cheek colour
// and eye highlights to the head in bind space, independent of the camera.
const portraitPlanes = `
  #if NUM_HEMI_LIGHTS > 0 && NUM_DIR_LIGHTS > 0
    float pixel = fwidth(paintedPoint.y);
    if (abs(paintedPoint.y-.914)<.065 && paintedPoint.z > .012 && abs(paintedPoint.x)<.048) {
      vec2 face = vec2(abs(paintedPoint.x), portraitEyes.y - paintedPoint.y);
      float mask = smoothstep(.012,.036,paintedPoint.z)
        * (1.-smoothstep(.049,.058,face.y)) * smoothstep(-.046,-.024,face.y) * (1.-smoothstep(.033,.048,face.x));
      float openSky = smoothstep(.21,1.34,hemisphereLights[0].skyColor.b);
      // Wrap the key across the cheek. Keep cool sky fill on the far
      // side and preserve the scene's cast shadows and lantern light.
      float cheekLight = smoothstep(-.51,.49,dot(normal,directionalLights[0].direction));
      vec3 tone = mix(vec3(.80,.68,.79),vec3(1.09,1.055,1.045),cheekLight);
      vec3 bounce = mix(vec3(.13,.20,.38),vec3(1.05,1.025,1.05),openSky);
      vec3 paint = diffuseColor.rgb;
      float blush = 1.-smoothstep(.002,.014,length((face-vec2(.021,.012))*vec2(.78,1.4)));
      paint *= mix(vec3(1.),vec3(1.02,.96,.96),blush);
      float brow = smoothstep(.001,.022,-face.y);
      tone *= mix(vec3(1.),vec3(.82,.69,.74),brow);
      float detail = 1.-smoothstep(.00085,.0024,pixel);
      if (expression.x<.46 && detail > 0. && abs(face.y)<.010 && abs(face.x-portraitEyes.x)<.014) {
        // Nest the eye in the socket with a shaded upper lid and a fine
        // reflected edge on the lower lid. Follow the tilt of each eye.
        vec2 lid=eyelidPoint(face);
        float arch = lid.x*lid.x;
        float fold = lid.y+.78-.64*arch+.58*lid.x;
        float under = lid.y-.91+.36*arch+.16*lid.x;
        float weight = detail*(1.-smoothstep(.14,.46,expression.x))*(1.-smoothstep(.58,1.04,abs(lid.x)));
        float shadow=1.-smoothstep(.07,.55,abs(fold));
        float highlight=1.-smoothstep(.01,.17,abs(under-.11)+.34*abs(lid.x+.26));
        paint *= 1.-vec3(.39,.53,.47)*shadow*weight;
        paint += vec3(.19,.135,.11)*highlight*weight;
        if (abs(lid.x)<.54) {
          // Work inside the illustrated iris so the original lash line and dye
          // still define the eye. Both catchlights face the same light source.
          vec2 eye = vec2(sign(paintedPoint.x)*lid.x*2.,lid.y);
          float radius = length(eye);
          float aa = max(.035,pixel/portraitEyes.z);
          float disc = 1.-smoothstep(.88-aa,.95+aa,radius);
          float pupil = 1.-smoothstep(.36-aa,.40+aa,length(eye*vec2(1.13,.91)));
          float ring = 1.-smoothstep(.028,.072+aa,abs(radius-.70));
          float bottom = smoothstep(-.16,.65,eye.y);
          float rays = eye.x / max(radius,.01);
          // Repeated double angles break the reflected crescent into fine facets.
          rays = 2.*rays*rays-1.;
          rays = 2.*rays*rays-1.;
          rays = 2.*rays*rays-1.;
          vec3 iris = mix(paint*.59, paint*(.98+.24*rays) + vec3(.02,.035,.066), bottom);
          iris = mix(iris,vec3(.005,.003,.013),.96*pupil);
          iris += ring*bottom*(.25*paint+vec3(.16,.135,.10));
          iris += (.5+.5*rays)*smoothstep(.38,.57,radius)*bottom*vec3(.085,.056,.031);
          float shine = 1.-smoothstep(.135-aa,.19+aa,length((eye-vec2(-.42,-.19))*vec2(.83,1.15)));
          float spark = 1.-smoothstep(.046-aa,.09+aa,length(eye-vec2(.46,.29)));
          iris = mix(iris,vec3(1.42,1.48,1.57) * (1.7-.7*openSky),max(shine,spark*.87));
          float lashes = smoothstep(-.47,-.25,eye.y)*(1.-smoothstep(.63,.78,eye.y));
          paint = mix(paint,iris,disc*weight*lashes);
        }
      }
      // Pigment follows the same corner lift as the painted lips. Fade
      // fine highlights before they become subpixel during travel.
      if (detail>0. && abs(face.y-.028)<.009 && face.x<.011) {
        float corner=smoothstep(.001,.009,face.x);
        float mouth=face.y-.02795+face.x*face.x*8.-expression.y*.00205*corner;
        float width=min(.0006,pixel);
        float line=(1.-smoothstep(.00015,.00085+width,abs(mouth)))*(1.-smoothstep(.004,.008,face.x));
        float tint=1.-smoothstep(.0,.0036,length(vec2(face.x*.32,mouth-.0004)));
        paint*=mix(vec3(1.),vec3(1.02,.68,.71),tint*detail);
        paint=mix(paint,vec3(.069,.014,.028),.59*line*detail);
        float opening=.0034*expression.z;
        float gloss=1.-smoothstep(.0001,.00085+width,length(vec2(face.x*.31,mouth-.0016-opening)));
        paint+=vec3(.19,.105,.1)*gloss*detail*(1.-expression.z);
        if (opening>0.) {
          // Keep the corners anchored as the jaw drops. A small opening
          // starts as a slit along the lip.
          float inside=length(vec2(face.x*mix(.08,.39,expression.z),mouth-opening*(.29-.14*corner)));
          vec3 voice=mix(vec3(.061,.007,.024),vec3(.56,.09,.13),smoothstep(.0014,.0032,mouth));
          float teeth=1.-smoothstep(-.00092,-.00031+width,mouth-.00014*corner);
          voice=mix(voice,vec3(.94,.82,.78),smoothstep(.58,.93,expression.z)*teeth);
          voice*=1.-.61*smoothstep(opening-.00082,opening,inside);
          float coverage=1.-smoothstep(opening-.00018,opening+.00038+width,inside);
          paint=mix(paint,voice,coverage*detail*smoothstep(0.,.0009,opening));
        }
      }
      float chin = smoothstep(.044,.055,face.y);
      tone *= mix(vec3(1.),vec3(.82,.66,.72),chin);
      vec3 portrait = paint*tone*bounce;
      portrait += paint * vec3(.10,.16,.21) * rim * (.35+.65*cheekLight) * (.35+.65*openSky);
      outgoingLight = mix(outgoingLight,portrait,.87*mask);
    }
  #endif
`;

const clothBounce = `
  #if NUM_HEMI_LIGHTS > 0
    // Sky light separates dark folds in open shade. Taper it on seams,
    // bright surfaces and cloth already receiving direct sunlight.
    float dye = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
    float cloth = smoothstep(.001,.005,dye)*(1.-smoothstep(.024,.12,dye));
    float fabric = cloth*fabricLight(paintedPoint);
    cloth *= 1. - smoothstep(.80,.86,paintedPoint.y);
    float sunlit = smoothstep(.016*dye+.0001,.26*dye+.0003,luminance(reflectedLight.directDiffuse));
    float facingSky = smoothstep(-.8,.65,normal.y);
    vec3 sky = hemisphereLights[0].skyColor;
    outgoingLight += vec3(.014,.015,.022)*sky*day*cloth*(1.-sunlit)*(.41+.57*facingSky+.30*form);
    outgoingLight *= 1. + fabric;
    if (characterSunlight) {
      // The sun direction and the animated normal are both in view space.
      // Let the shadowed direct term gate the glint inside the dark contour.
      float toward = smoothstep(.08,.57,dot(normal,directionalLights[0].direction));
      vec3 tint = directionalLights[0].color / max(1.,sun);
      // Moonlight grazes the raised edges of dark fabric. The sky fill
      // follows the normal even when the direct light falls behind a roof.
      float dusk = (1.-day)*cloth;
      outgoingLight += dusk * (sky * (.014 + .026*form + .021*facingSky) + tint * rim * .018);
      float glint = mix(.051 + .128*cloth, .013 + .081*cloth, day);
      outgoingLight += tint * glint * rim * toward * sunlit;
      #if NUM_POINT_LIGHTS > 0
        // Let nearby lanterns wrap a little around the grazing edges of
        // cloth. A backlit sleeve can catch the light even in a dark dye.
        vec3 spill = vec3(0.);
        for (int i=0; i<NUM_POINT_LIGHTS; i++) {
          vec3 ray = pointLights[i].position + vViewPosition;
          float d2 = dot(ray,ray);
          float wrap = smoothstep(-.68,.37,dot(normal,ray)*inversesqrt(d2+.001));
          spill += pointLights[i].color * wrap * max(0.,1.-d2/12.) / (2.+d2);
        }
        outgoingLight += min(spill,vec3(1.6)) * (.012 + .126*rim);
      #endif
    }
  #endif
`;

const travelDaylight = `
  #if NUM_HEMI_LIGHTS > 0
    if (characterDaylight && characterSunlight) {
      // Use the shadowed direct term for the warm side of the silhouette.
      // Keep a softer sky and ground bounce on faces under cover.
      float wrap = .35 + .44*form + .32*facingSky;
      vec3 ground = hemisphereLights[0].groundColor;
      float snow = smoothstep(.16,.48,ground.b - ground.r);
      float bright = smoothstep(.08,.51,dye);
      float facingSun = dot(normal,directionalLights[0].direction);
      float keyBand = smoothstep(.16,.38,facingSun) * sunlit;
      vec3 skyShade = mix(vec3(.60,.66,.82),vec3(1.),keyBand);
      outgoingLight *= mix(vec3(1.),skyShade,bright*day);
      vec3 bounceTint = vec3(.12,.052,.045) + snow * vec3(.23,.095,0.);
      vec3 foldLight = vec3(.14,.08,.044) * cloth * rim * sunlit;
      outgoingLight += day * (diffuseColor.rgb * wrap * bounceTint + foldLight);
    }
  #endif
`;

/** The green channel of the body mask follows the painted irises through each LOD. */
export const shadeGlowingEyes = (shader: { fragmentShader: string }) => {
  shadeOutfitLight(shader);
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <emissivemap_fragment>",
    "totalEmissiveRadiance *= texture2D(emissiveMap, vEmissiveMapUv).g;",
  );
};

/** Shadow guards have a blank face and narrow eye slits. Sample bind space so
 * the light follows the head without extra geometry or a separate face pass. */
export const shadeShadowFace = (shader: {
  vertexShader: string;
  fragmentShader: string;
}) => {
  shadeOutfitLight(shader);
  const point = "varying vec3 guardPoint;\n";
  shader.vertexShader =
    point +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
    guardPoint = position * SHADOW_EYES.x;`,
    );
  shader.fragmentShader =
    point +
    shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `float height = guardPoint.y - SHADOW_EYES.y;
    float front = smoothstep(5.5, 7.5, guardPoint.z);
    float face = smoothstep(-8.2, -6.0, height) * front;
    float lateral = abs(guardPoint.x) - SHADOW_EYES.z;
    vec2 iris = vec2(lateral * .57, (height - .26 * lateral) * 2.12);
    float d = length(iris);
    float width = clamp(.48 * fwidth(d), .06, 1.65);
    float glint = 1. - smoothstep(.96 - width, .96 + width, d);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.006,.009,.021),face);
    totalEmissiveRadiance *= face * (glint + .18 * max(0., 1. - .41 * d));`,
    );
};
