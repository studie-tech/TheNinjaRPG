import type { Object3D } from "three";

// The face atlas shares the same eye coordinates at every detail level.
const eyelids = new WeakMap<Object3D, { value: number }>();

export const registerCharacterEyes = (root: Object3D) => {
  const amount = { value: 0 };
  eyelids.set(root, amount);
  return amount;
};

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

export const sampleCharacterEyes = (root: Object3D, clip: string, seconds: number) => {
  const amount = eyelids.get(root);
  if (amount) amount.value = characterBlink(clip, seconds);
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
  float thread = 1.24*p.x-.78*p.y+.46*p.z;
  float threadWidth = fwidth(thread);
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
    // Keep fine crosshatching on the cloth as the character moves, fading it
    // before the weave becomes smaller than a few pixels.
    float weave = 1.-smoothstep(.09,.22,abs(fract(thread)-.5));
    float hatch = characterSurface.y*weave*(1.-smoothstep(.16,.42,threadWidth));
    pigment *= tint*(1.-.24*hatch*(1.-smoothstep(.0,.27,abs(lightAmount))));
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
