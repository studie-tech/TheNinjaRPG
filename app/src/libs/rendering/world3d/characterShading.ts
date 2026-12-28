import type { MeshStandardMaterial, Object3D } from "three";
import type { CharacterBody } from "@/validators/characterSprites";

// The face atlas shares the same eye coordinates at every detail level.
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

/** Update the actor's eyelids at the clip time used for the current pose. */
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

/** Resolve travel lighting per draw so a shared look keeps its preview colours. */
export const configurePaintedClothing = (
  material: MeshStandardMaterial,
  body: CharacterBody = "male",
) => {
  const sunlight = { value: false };
  const daylight = { value: false };
  material.onBeforeRender = (_, scene) => {
    sunlight.value = scene.userData.characterSunlight === true;
    daylight.value = scene.userData.characterDaylight === true;
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.portraitEyes = {
      value: body === "male" ? [0.0156, 0.9318] : [0.019, 0.9173],
    };
    shader.uniforms.characterSunlight = sunlight;
    shader.uniforms.characterDaylight = daylight;
    shadePaintedClothing(shader);
  };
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
    "uniform bool characterSunlight; uniform bool characterDaylight; uniform vec2 portraitEyes;\n" +
    point +
    shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      #ifdef USE_MAP
        vec2 atlasDx = dFdx(vMapUv), atlasDy = dFdy(vMapUv);
        float footprint = length(vec2(dFdx(paintedPoint.y), dFdy(paintedPoint.y)));
        if (footprint > .00046 && paintedPoint.z > .034 && abs(paintedPoint.x) < .032 &&
            abs(paintedPoint.y - .913) < .045) {
          float lid = (1. - smoothstep(.013, .023, abs(paintedPoint.y - .924)))
              * (1. - smoothstep(.023, .032, abs(paintedPoint.x)));
          float mouth = (1. - smoothstep(.011, .018, abs(paintedPoint.y - .891)))
              * (1. - smoothstep(.007, .014, abs(paintedPoint.x)));
          float weight = smoothstep(.00046, .00195, footprint)
              * smoothstep(.034, .044, paintedPoint.z) * max(lid, mouth);
          vec3 localTone = textureGrad(map, vMapUv, atlasDx * 2.55, atlasDy * 2.55).rgb;
          float ink = 1. - luminance(sampledDiffuseColor.rgb) / max(.01, luminance(localTone));
          // A warm penumbra keeps fine lip and nose shadows from turning black.
          vec3 stroke = mix(vec3(.58,.75,.77), vec3(.83), lid);
          diffuseColor.rgb *= 1. - stroke * weight * smoothstep(.016, mix(.34,.44,lid), ink);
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
    outgoingLight*=mix(fill,vec3(.39,.34,.45),edge*.86);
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
      float cheekLight = smoothstep(-.32,-.05,dot(normal,directionalLights[0].direction));
      vec3 tone = mix(vec3(.83,.71,.785),vec3(1.05,1.055,1.08),cheekLight);
      vec3 bounce = mix(vec3(.08,.14,.29),vec3(1.05,1.025,1.05),openSky);
      vec3 paint = diffuseColor.rgb;
      float blush = 1.-smoothstep(.002,.014,length((face-vec2(.021,.012))*vec2(.78,1.4)));
      paint *= mix(vec3(1.),vec3(1.02,.96,.96),blush);
      float brow = smoothstep(.001,.022,-face.y);
      tone *= mix(vec3(1.),vec3(.82,.69,.74),brow);
      // Keep ink dark while lifting the coloured arc under each pupil.
      float iris = 1.-smoothstep(.003,.005,abs(face.x-portraitEyes.x));
      float detail = 1.-smoothstep(.00065,.002,pixel);
      float gleam = detail * iris * (1.-smoothstep(.0008,.003,abs(face.y-.003)));
      paint += gleam * (paint * .32 + vec3(.024,.022,.035));
      // Taper the mouth line into the cheeks. Use a softer, wider stroke
      // at a distance so the lip doesn't sparkle on subpixel movement.
      float mouth = face.y - .02795 + face.x*face.x*8.;
      float line = (1.-smoothstep(.00015,.00085+min(.0006,pixel),abs(mouth))) * (1.-smoothstep(.003,.008,face.x));
      paint = mix(paint,vec3(.052,.012,.027),.56*line*detail);
      float chin = smoothstep(.044,.055,face.y);
      tone *= mix(vec3(1.),vec3(.82,.66,.72),chin);
      vec3 portrait = paint*tone*bounce;
      outgoingLight = mix(outgoingLight,portrait,.79*mask);
    }
  #endif
`;

const clothBounce = `
  #if NUM_HEMI_LIGHTS > 0
    // Sky light separates dark folds in open shade. Taper it on seams,
    // bright surfaces and cloth already receiving direct sunlight.
    float dye = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
    float cloth = smoothstep(.001,.005,dye)*(1.-smoothstep(.024,.12,dye));
    cloth *= 1. - smoothstep(.80,.86,paintedPoint.y);
    float sunlit = smoothstep(.016*dye+.0001,.26*dye+.0003,luminance(reflectedLight.directDiffuse));
    float facingSky = smoothstep(-.8,.65,normal.y);
    vec3 sky = hemisphereLights[0].skyColor;
    outgoingLight += vec3(.029,.024,.016)*sky*day*cloth*(1.-sunlit)*(.41+.57*facingSky+.30*form);
    if (characterSunlight) {
      // The sun direction and the animated normal are both in view space.
      // Let the shadowed direct term gate the glint inside the dark contour.
      float toward = smoothstep(.08,.57,dot(normal,directionalLights[0].direction));
      vec3 tint = directionalLights[0].color / max(1.,sun);
      // Moonlight grazes the raised edges of dark fabric. The sky fill
      // follows the normal even when the direct light falls behind a roof.
      float dusk = (1.-day)*cloth;
      outgoingLight += dusk * (sky * (.014 + .026*form + .021*facingSky) + tint * rim * .018);
      float glint = mix(.051 + .128*cloth, .032*cloth, day);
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
      vec3 foldLight = vec3(.057,.032,.016) * cloth * rim * sunlit;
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
