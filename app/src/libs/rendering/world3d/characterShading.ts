/** Keep the painted palette in linear space until the renderer converts it for display.
 * Shape the light from the animated view normal, retaining scene shadows and fog. */
export const shadeFittedCharacter = (
  shader: { vertexShader: string; fragmentShader: string },
  face: boolean,
) => {
  const varying =
    "varying vec3 portraitLightDirection; varying vec3 characterRest; varying float characterHair;\n";
  shader.vertexShader =
    varying +
    "attribute float _surface;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
    mat3 portraitFrame = normalMatrix;
    #ifdef USE_INSTANCING
      portraitFrame *= mat3(instanceMatrix);
    #endif
    #ifdef USE_SKINNING
      portraitFrame *= mat3(skinMatrix);
    #endif
    portraitLightDirection = normalize(transpose(portraitFrame)*vec3(-.69,.86,.54));
    characterRest = position * 100.;
    characterHair = 1. - step(.5, abs(_surface - 2.));`,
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
      outgoingLight = pigment + vec3(.24,.18,.16)*rim*smoothstep(-.2,.46,n.y);
      float ink = (1.-smoothstep(.035,.145,abs(n.z))) * (1.-smoothstep(.15,.43,fwidth(n.z)));
      outgoingLight = mix(outgoingLight,vec3(.009,.008,.019),ink*.86);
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

const faceLight = `
  float brow = smoothstep(161.,163.6,p.y)*smoothstep(3.,7.,p.z);
  pigment *= mix(vec3(1.),vec3(.97,.78,.80),brow);
  float cheek = smoothstep(.2,.8,abs(p.x)*.13)*smoothstep(159.,162.5,p.y);
  float cheekLine = 5.32+.34*(p.y-160.)+.12*abs(p.y-159.);
  float plane = smoothstep(-.075,.075,cheekLine + sign(portraitLightDirection.x)*p.x + 4.*(portraitLightDirection.z-.41));
  plane = mix(plane,1.,smoothstep(.72,.95,portraitLightDirection.z));
  tint = mix(vec3(.81,.645,.67),vec3(1.045,1.,.98),plane);
  tint *= mix(vec3(.84,.72,.76),vec3(1.),max(visibility,1.-smoothstep(159.,162.5,p.y)));
  vec2 cheekOffset = (vec2(abs(p.x),p.y) - vec2(5.,159.2))/vec2(2.35,1.3);
  float blush = exp(-dot(cheekOffset,cheekOffset)) * smoothstep(2.,6.,p.z);
  float skin = smoothstep(.16,.42,pigment.r)*(1.-smoothstep(.01,.08,pigment.b-pigment.r));
  pigment *= mix(vec3(1.),vec3(1.,.90,.84),skin);
  pigment *= vec3(1.,1.-.15*blush,1.-.13*blush);
  pigment = (pigment + vec3(.028,.004,.002)*cheek)*tint;
  float jaw = smoothstep(.42,.68,-n.y) * (1.-smoothstep(.22,.49,abs(n.z)));
  pigment *= mix(vec3(1.),vec3(.082,.045,.089),jaw*(1.-smoothstep(153.,155.,p.y)));
`;

const garmentLight = `
  if(characterHair>.5) {
    float axis = p.y+.23*p.x+.18*p.z;
    // Vary the width of locks and taper the highlights down long hair.
    float strand = cos(p.x*1.16+.42*p.z+.64*sin(p.x+.27*p.y));
    float crown = smoothstep(143.,169.,p.y);
    float streak = smoothstep(.0,.8,n.y+.12)*smoothstep(.04,.44,n.z);
    float band = 1.-smoothstep(.57,1.25,abs(axis-171.-.34*strand));
    pigment = mix(pigment,vec3(.044,.022,.052),.72*(1.-smoothstep(.03,.095,pigment.r)));
    pigment *= tint*(.88+(.062+.155*crown)*strand);
    pigment += vec3(.61,.60,.84)*(.047+.155*band)*streak*(.41+.59*visibility);
    pigment += vec3(.25,.36,.48)*smoothstep(.72,.93,n.x)*smoothstep(-.12,.72,n.y)*.45;
  } else {
    pigment *= tint;
    float neck = smoothstep(145.,149.,p.y)*(1.-smoothstep(153.,155.,p.y));
    pigment *= mix(vec3(1.),vec3(.84,.72,.81),neck);
    float collar = smoothstep(145.,151.,p.y)*(1.-smoothstep(151.,155.,p.y));
    pigment *= 1.-.26*collar;
    float sheen = smoothstep(.88,.96,dot(n,normalize(vec3(-.55,.44,.74))));
    float trouser = smoothstep(36.,43.,p.y)*(1.-smoothstep(88.,95.,p.y));
    pigment += vec3(.037,.043,.068)*mix(1.,.28,trouser)*sheen*visibility*(1.-smoothstep(.05,.28,pigment.r));
    pigment += vec3(.071,.087,.148)*smoothstep(.59,.87,n.x)*smoothstep(-.24,.58,n.y);
  }
`;
