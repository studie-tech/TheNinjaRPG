import type { MeshStandardMaterial } from "three";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

// Sixteen byte values per finish leave room for both endpoints and a guard
// between adjacent panels. Interpolation restores continuous face coordinates.
export const villageBands = {
  wood: 0,
  metal: 1,
  plaster: 2,
  lancet: 3,
  paper: 4,
  screen: 5,
  hem: 6,
  tile: 7,
  snow: 8,
  copper: 9,
  cliff: 10,
  moss: 11,
  tent: 12,
  silk: 13,
  frieze: 14,
};

/** Uneven tension below the hanging edge shapes both banners and shop curtains. */
export const hangingCloth = `
  float clothFold(vec2 uv) {
    float wave = 21.*uv.x + uv.y*(1.9 + .63*sin(uv.x*13.));
    float visible = 1.-smoothstep(1.,2.8,fwidth(wave));
    float fold = sin(wave);
    float tuck = max(0.,-fold);
    return visible*(.19*fold + .09*cos(2.*wave+.8) - .17*tuck*tuck + .04);
  }
`;

/** Shade built-up landmarks in one draw using the terrain's mipmapped grain.
 * Keep the large light and shadow shapes when the joinery is subpixel. */
export const configureVillageSurface = (
  material: MeshStandardMaterial,
  light: { value: number },
) => {
  const grain = bindWorldGrain(material);
  material.customProgramCacheKey = () => "village-surface";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, grain, { streetLight: light });
    shader.vertexShader = `varying vec2 vPanel; varying vec3 vHouse;
    ${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
    vPanel=uv; vHouse=position;`,
    );
    shader.fragmentShader = `${worldGrainUniforms}
    ${hangingCloth}
    varying vec2 vPanel; varying vec3 vHouse; uniform float streetLight;
    ${shader.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
    ${surface}`,
    );
  };
};

const surface = `
  float band = floor(vPanel.y * (255.0/16.0));
  vec2 panel = vec2(vPanel.x, (vPanel.y*255.0 - band*16.0 - 1.0)/13.0);
  vec2 edge = min(panel,1.-panel);
  vec2 aa = max(fwidth(panel)*0.63,vec2(0.001));
  vec3 slope = normalize(cross(dFdx(vHouse),dFdy(vHouse)));
  vec2 along = slope.zx*vec2(1.,-1.) / max(length(slope.xz),0.001);
  vec2 wall = vec2(dot(vHouse.xz,along),vHouse.y);
  if(abs(slope.y)>.995) wall=vHouse.xz;
  float px = length(fwidth(vHouse));
  float detail = 1.-smoothstep(.055,.175,px);
  float weather = 0., fine = 0.;
  if(worldSurfaceClose && worldTerrainDetail>0. && detail>0.){
    weather = texture2D(worldTerrainSurface,wall/3.2).r-.43;
    fine = texture2D(worldTerrainSurface,wall*(band==0.?vec2(2.2,.36):vec2(1.63))).r-.43;
  }
  float grain = clamp(weather*.84 + fine*.66,-.42,.48)*detail;
  float reveal = smoothstep(0.,.26,1.-panel.y);
  float corner = smoothstep(0.,.16,edge.x);
  if(band==0.){
    diffuseColor.rgb *= (.64+.4*reveal)*(1.+grain*1.36);
    roughnessFactor=.63;
  }else if(band==1.){
    diffuseColor.rgb *= (.68+.67*smoothstep(.02,.85,panel.y))*(1.+grain);
    roughnessFactor=.34;
    metalnessFactor=.42;
  }else if(band<=5.){
    // Cool limestone blocks behind the reveals, with a bright chamfer above each joint.
    if(band<=3.){
      vec2 block=wall*vec2(1.93,4.35);
      float fade=1.-smoothstep(.12,.58,px*4.35);
      block.x+=.5*mod(floor(block.y),2.);
      vec2 uv=fract(block);
      vec2 gap=min(uv,1.-uv);
      float seam=smoothstep(.0,.08,min(gap.x*2.,gap.y));
      float tint=fract(dot(floor(block),vec2(.31,.77)));
      float stone=.68+.22*tint+.22*seam+.22*smoothstep(.76,.97,uv.y)*seam;
      diffuseColor.rgb *= mix(1.,stone,fade)*(1.+grain)*(.67+.33*corner)*(.57+.43*reveal);
    }
    if(band>=3.){
      bool arch=band==3.;
      float panes=band==5.?6.:band==4.?3.:1.;
      vec2 p=abs(panel-.5);
      float frame=arch?max(max(p.x-.168,.065-panel.y),panel.y+2.6*p.x*p.x-.9):
          max(.058-edge.x,.092-edge.y);
      float width=max(aa.x,aa.y);
      float cell=fract(panel.x*panes);
      float bar=min(cell,1.-cell);
      float vertical=smoothstep(.046-aa.x*panes,.068+aa.x*panes,bar);
      float rail=smoothstep(.012-aa.y,.034+aa.y,abs(p.y-.20));
      float lozenge=abs(abs(cell-.5)+p.y*1.62-.39);
      float lattice=smoothstep(.016-width,.046+width,lozenge);
      float grid=mix(.74,vertical*rail*(.14+.86*lattice),1.-smoothstep(.045,.17,width*panes));
      if(arch) grid=mix(.84,rail*mix(.11,1.,smoothstep(.003,.019+aa.x,p.x)),1.-smoothstep(.012,.06,width));
      float pane=1.-smoothstep(-.012-width,.002+width,frame);
      float sill=1.-smoothstep(.025,.056+width,abs(frame-.017));
      vec3 trim=mix(vec3(.085,.028,.012),vec3(.015,.008,.01),sill);
      diffuseColor.rgb=mix(diffuseColor.rgb,trim,arch?sill:1.);
      float glow=(.39+.61*reveal)*(.61+.39*corner)*(1.+grain*.71)*(.83+.17*cos(floor(panel.x*panes)*3.2));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.77,.39,.124)*glow,pane*grid);
      totalEmissiveRadiance+=vec3(2.67,.81,.132)*streetLight*glow*pane*grid;
      totalEmissiveRadiance+=vec3(.17,.036,.007)*streetLight*max(0.,1.-5.*abs(frame))*(1.-sill);
    }
  }else if(band==14.){
    vec2 fret=abs(vec2(fract(panel.x*6.)-.5,panel.y-.5));
    float trim=min(abs(edge.y-.13),abs(fret.x+fret.y*.66-.163));
    float gold=1.-smoothstep(.014,.045+aa.y,trim);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.36,.076),gold*detail)*(.51+.41*reveal+grain);
  }else if(band==6.||band>=12.){
    float fold=clothFold(panel);
    float seam=abs(edge.x-.067);
    if(band!=12.)seam=min(seam,abs(edge.y-.076));
    float trim=1.-smoothstep(.009,.027+aa.x,seam);
    if(band!=12.){
      vec2 knot=abs(panel-.5);
      float seal=min(abs(length(knot)-.234),abs(knot.x+knot.y-.158));
      trim=max(trim,1.-smoothstep(.018,.04+aa.x,seal));
    }
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.98,.56,.14),trim*detail)*(.98+fold+grain);
  }else if(band<=9.){
    // Project the staggered courses in the roof plane so they don't taper
    // with the triangles at the apex. Raised ribs catch grazing light.
    float fall=length(slope.xz);
    vec2 course=vec2(wall.x,wall.y/max(.12,fall))*vec2(4.5,5.6);
    float fade=1.-smoothstep(.18,.75,max(fwidth(course.x),fwidth(course.y)));
    course.x+=.5*mod(floor(course.y),2.);
    vec2 tile=fract(course);
    float tone=fract(dot(floor(course),vec2(.61,.33)));
    float rib=sin(tile.x*3.14159);
    float lip=smoothstep(.015,.14,tile.y)*(1.-.32*smoothstep(.66,1.,tile.y));
    float shade=(.49+.51*rib+.31*tone)*(.36+.79*lip);
    float groove=sin(tile.x*6.283)*.18;
    vec3 tangent=normalize(cross(normal,viewMatrix[1].xyz)+vec3(.0001));
    normal=normalize(normal+fade*groove*tangent);
    diffuseColor.rgb*=mix(.91,shade,fade)*(1.+grain);
    roughnessFactor=.73;
    if(band==8.){
      float drift=worldSurfaceClose && detail>0. && worldTerrainDetail>0.?texture2D(worldTerrainSurface,vHouse.xz/3.).r-.43:0.;
      float snow=smoothstep(-.16,.101,drift+.145-.26*fall);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.73,.84,1.)*(1.+drift*.52),snow);
      roughnessFactor+=.39*snow;
    }
    if(band==9.){
      float joint=1.-smoothstep(.018,.055+aa.x,edge.x);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85,.42,.092),joint*detail);
      metalnessFactor=.32;
      roughnessFactor=.59;
    }
  }else{
    float strata=fract(wall.y*1.76+.18*wall.x+.64*weather);
    float ledge=smoothstep(.0,.18,strata)*(1.-smoothstep(.81,1.,strata));
    float rock=band==10.?.63+.41*ledge:1.;
    if (band==11.) {
      float stems=sin(wall.x*24.+weather*5.+sin(wall.y*32.));
      rock+=.12*stems*(1.-smoothstep(.024,.061,px));
    }
    diffuseColor.rgb *= mix(1.,rock,detail)*(.88+grain*1.64)*(.82+.34*panel.y);
  }
`;
