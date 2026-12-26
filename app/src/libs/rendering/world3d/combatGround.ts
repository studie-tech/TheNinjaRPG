import {
  Color,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { createCombatBarriers } from "./combatBarriers";
import { type GroundStyle, groundStyles } from "./combatGroundStyle";
import { EFFECT_HEX_CORNERS, worldEffectHex } from "./effectHex";
import { WORLD_HEX_RADIUS } from "./terrain";

export type CombatGroundTile = {
  id: string;
  tile: TerrainHex;
  style: GroundStyle;
  opacity?: number;
  feather?: number;
  outerEdges?: boolean[];
};

/** Upload only when the battle changes. Time is shared across adjacent cells and paused for reduced motion. */
export const createCombatGround = () => {
  const container = new Group(),
    barriers = createCombatBarriers();
  container.add(barriers.container);
  const clock = { value: 0 };
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock },
    vertexShader: groundVertex,
    fragmentShader: groundFragment,
  });
  const mesh = new Mesh(new InstancedBufferGeometry(), material);
  mesh.name = "combat-fields";
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 5;
  container.add(mesh);
  let capacity = 0;
  function sync(tiles: CombatGroundTile[]) {
    // Keep warnings legible over fields cast later on the same tile.
    tiles.sort(
      (a, b) =>
        Number(groundStyles[a.style][1] >= 9) - Number(groundStyles[b.style][1] >= 9),
    );
    barriers.sync(tiles);
    mesh.visible = tiles.length > 0;
    if (!tiles.length) return;
    if (tiles.length > capacity) {
      capacity = 2 ** Math.ceil(Math.log2(tiles.length));
      mesh.geometry.dispose();
      mesh.geometry = fieldGeometry(capacity);
    }
    const geo = mesh.geometry,
      center = geo.getAttribute("center"),
      paint = geo.getAttribute("paint"),
      mask = geo.getAttribute("mask");
    const color = new Color();
    tiles.forEach(({ tile, style, opacity, feather, outerEdges }, i) => {
      const shape = worldEffectHex(tile, outerEdges);
      const [tint, kind] = groundStyles[style];
      color.setHex(tint);
      center.setXYZ(i, shape.x, shape.y + 0.025, shape.z);
      paint.setXYZW(i, color.r, color.g, color.b, kind);
      mask.setXYZ(i, shape.edges, opacity ?? 1, feather ?? 0.085);
    });
    for (const attr of [center, paint, mask]) attr.needsUpdate = true;
    geo.instanceCount = tiles.length;
  }
  return {
    container,
    sync,
    hit: barriers.hit,
    animate: (ms: number, reduced: boolean) => {
      clock.value = reduced ? 0 : ms * 0.001;
    },
    dispose: () => {
      barriers.dispose();
      mesh.geometry.dispose();
      material.dispose();
      container.removeFromParent();
    },
  };
};

// A hex and six airborne glints share a single instance. Their motion never rewrites vertex buffers.
function fieldGeometry(capacity: number) {
  const points = EFFECT_HEX_CORNERS.flatMap(([u, v]) => [
    (u - 0.5) * 2 * WORLD_HEX_RADIUS,
    0,
    (0.5 - v) * Math.sqrt(3) * WORLD_HEX_RADIUS,
  ]);
  const indices = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5];
  for (let i = 1; i <= 6; i++) {
    const start = points.length / 3;
    points.push(-1, i, 0, 0, i, -1, 1, i, 0, 0, i, 1);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  const geo = new InstancedBufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(points, 3));
  geo.setIndex(indices);
  for (const [name, size] of [
    ["center", 3],
    ["paint", 4],
    ["mask", 3],
  ] as const)
    geo.setAttribute(
      name,
      new InstancedBufferAttribute(new Float32Array(capacity * size), size),
    );
  return geo;
}

const varyings = `
uniform float clock;
varying vec4 ink;
varying vec3 controls;
varying vec2 tile,world;
varying float spark;
`;
const groundVertex =
  varyings +
  `
attribute vec3 center,mask;
attribute vec4 paint;
void main(){
 ink=paint;controls=mask;tile=position.xz;world=center.xz+tile;spark=0.;
 vec4 eye=modelViewMatrix*vec4(center.x+tile.x,center.y,center.z+tile.y,1.);
 if(position.y>0.){
   float seed=position.y*2.4+dot(center.xz,vec2(.73,.41));
   float t=fract(seed*1.73+clock/2.4);
   float a=seed+.45*sin(clock*2.618+seed);
   float r=1.1+.36*cos(seed*4.);
   vec3 drift=vec3(cos(a)*r,.08+t*(.4+.22*cos(seed)),sin(a)*r);
   float size=paint.w<.5?0.:sin(3.141593*t);
   eye=modelViewMatrix*vec4(center+drift,1.);
   vec2 profile=paint.w==1.?vec2(.05,.169):vec2(.039,.083);
   eye.xy+=tile*profile*size;
   spark=size;
 }
 gl_Position=projectionMatrix*eye;
}`;
const groundFragment =
  varyings +
  `
float hash(vec2 p){
 vec3 a=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
 a+=dot(a,a.yzx+19.19);
 return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
 vec2 a=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
}
float line(float d,float w){
 float dx=max(.005,fwidth(d)*.72);
 return (1.-smoothstep(w,w+dx,abs(d)))*min(1.,2.*w/dx);
}
// The nearest two jittered sites meet along each fracture.
float fissure(vec2 p){
 vec2 cell=floor(p),f=fract(p);
 float first=4.,second=4.;
 for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
  vec2 k=vec2(float(i),float(j));
  vec2 diff=k+.2+.6*vec2(hash(cell+k),hash(cell+k+8.76))-f;
  float d=dot(diff,diff);
  second=min(second,max(first,d));
  first=min(first,d);
 }
 return sqrt(second)-sqrt(first);
}
float edge(float d,float bit){return mod(floor(controls.x/bit),2.)>.5?d:5.;}
void main(){
 vec3 hue=ink.rgb;
 float kind=ink.a;
 if(spark>0.){
  gl_FragColor=vec4(mix(hue,vec3(1.),.37),spark*controls.y);
 }else if(kind<.5){
  gl_FragColor=vec4(.012,.008,.019,.72*(1.-smoothstep(.48,1.58,length(tile))));
 }else{
 // The six bits follow EFFECT_HEX_CORNERS. Joined edges have no border or fade.
 vec2 q=tile*vec2(.8660254,.5);
 float e=min(min(edge(1.732-q.x+q.y,1.),edge(1.732+tile.y,2.)),edge(1.732+q.x+q.y,4.));
 e=min(e,min(min(edge(1.732+q.x-q.y,8.),edge(1.732-tile.y,16.)),edge(1.732-q.x-q.y,32.)));
 float r=length(tile),pulse=.5+.5*cos(clock*2.618);
 float n=noise(world*2.3),grain=noise(world*8.);
 float light=0.,body=.1+.18*n+.08*grain;
 float alpha=.69;
 if(kind>8.5){
  // Shape remains meaningful without the red, mint and violet palette.
  float a=atan(tile.y,tile.x+.00001);
  float sector=mod(a+1.0472,2.0944)-1.0472;
  float compass=cos(sector)*r;
  float rim=line(r-1.23,.026)+line(r-1.11,.012);
  float stamp=0.;
  if(kind<9.5){
   vec2 v=abs(tile);
   stamp=line(v.x-v.y,.105)*(1.-smoothstep(.72,.86,r));
   rim+=line(compass-.81,.035);
  }else if(kind<10.5){
   stamp=line(r-.62,.071)+line(r-.37,.018);
   stamp+=1.-smoothstep(.14,.2,abs(tile.x)+abs(tile.y));
  }else if(kind<11.5){
   stamp=line(abs(tile.x)+abs(tile.y)-.83,.061)+line(abs(tile.x)+abs(tile.y)-.46,.03);
   rim+=line(r-.96,.055)*step(.18,cos(12.*a));
  }else{
   stamp=line(r*(.8+.2*cos(6.*a))-.63,.046)+line(r-.31,.047);
  }
  light=stamp+rim*(.57+.32*pulse);body=.094+.15*n;
  alpha=.44+.35*(1.-smoothstep(1.17,1.31,r));
 }else if(kind<2.5||abs(kind-8.)<.1){
  // Curved fracture network in world space stays continuous across the grid.
  vec2 p=world*(kind<1.5?1.26:.87)+.16*n+.05*grain;
  float d=fissure(p);
  float cracks=line(d,.018)*smoothstep(.15,.55,n);
  if(kind<1.5){
   body=.012+.032*n+.04*grain;
   light=cracks*(1.17+.54*pulse)+.64*(1.-smoothstep(0.,.21,d))*n+.83*smoothstep(.71,.99,n+.11*grain);
   alpha=.84;
  }else if(kind>7.5){
   float bolt=abs(sin(world.x*3.1+world.y+1.6*n+.44*grain));
   light=(line(bolt,.053)+cracks*.46)*(.64+.46*pulse);
   body*=.47;
  }else{
   body+=.09*grain+.21*d;
   light=cracks*(.71+.28*pulse)+.2*smoothstep(.54,.89,n);
  }
 }else if(kind<3.5){
  vec2 cell=world*2.4;
  float t=fract(clock/2.4+hash(floor(cell)));
  float bubble=length(fract(cell)-.5);
  light=line(bubble-.25*t,.017)*(1.-t)*smoothstep(.4,.6,n);
  body+=smoothstep(.46,.69,n+.1*sin(clock*2.618+world.x))*.48;
 }else if(kind<5.5){
  float swell=noise(world*.82+.24*vec2(pulse,sin(clock*2.618)));
  float wave=sin(world.y*7.+clock*2.618+swell*8.+1.8*n);
  float crest=sin(world.x*5.-clock*2.618+3.*n+6.*swell);
  light=smoothstep(.8,1.,wave)*smoothstep(-.4,.95,crest)*.74;
  body+=.07*wave+.15*swell;
  if(kind>4.5){
   body*=.32;
   light=.54*line(swell+.14*n-.42,.018)*n;
  }
 }else if(kind<6.5){
  float a=atan(tile.y,tile.x+.00001);
  float axis=mod(a+.3927,.7854)-.3927;
  float net=r*(1.+.12*cos(axis*8.));
  light=.58*(line(r*sin(abs(axis)-.3927),.012)+line(sin(net*8.),.052))*(1.-smoothstep(1.28,1.69,r));
  body*=.16;
 }else{
  vec2 coords=world*mat2(.91,.42,-.42,.91)*1.31;
  float seed=hash(floor(coords));
  vec2 f=fract(coords)-.22-.56*vec2(seed,hash(floor(coords)+5.));
  float petals=length(f)-(.06+.13*seed)*(.74+.26*cos(5.*atan(f.y,f.x+.0001)+seed*6.));
  light=(1.-smoothstep(-.03,.025,petals))*(.74+.25*pulse);
  light+=.66*(1.-smoothstep(.018,.04,length(f)));
  body*=.5;
 }
 float rim=line(e-.085-.02*grain,.018)*(.51+.29*pulse);
 float edgeFade=controls.z>0.?smoothstep(.0,controls.z*3.46,e):1.;
 float intensity=max(rim,light);
 vec3 col=hue*max(.018,body)+vec3(.013,.009,.021);
 col=mix(col,hue*1.32+vec3(.09),min(1.,intensity));
 col+=vec3(.48)*max(.0,intensity-.75);
 gl_FragColor=vec4(col,controls.y*max(rim,edgeFade*min(1.,alpha+.6*intensity)));
 }
 #include <colorspace_fragment>
}`;
