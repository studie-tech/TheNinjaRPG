import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  Mesh,
  PointLight,
  ShaderMaterial,
  Vector3 as V,
} from "three";

import { type CombatArt, combatArts } from "./combatArt";

const signs = [-1, 1] as const;
const tau = Math.PI * 2,
  { sin, cos, pow, sqrt, min, max } = Math;
const random = (i: number) => {
  const v = sin(i * 12.713 + 7.13) * 43758.5453;
  return v - Math.floor(v);
};
const clamp = (x: number) => max(0, min(1, x));
const rise = (x: number) => {
  const k = clamp(x);
  return k * k * (3 - 2 * k);
};
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3;
const envelope = (x: number, a = 0.1, b = 0.5) => rise(x / a) * (1 - rise((x - a) / b));

// Dual of a subdivided icosahedron. Adjacent cells share their corners even at the poles.
function shellCells() {
  const sphere = new IcosahedronGeometry(1, 2),
    points = sphere.getAttribute("position");
  const nodes = new Map<string, { center: V; corners: V[] }>();
  for (let i = 0; i < points.count; i += 3) {
    const center = new V();
    const vertices = [i, i + 1, i + 2].map((j) =>
      new V().fromBufferAttribute(points, j),
    );
    for (const v of vertices) center.add(v);
    center.normalize();
    for (const v of vertices) {
      const id = v
        .toArray()
        .map((x) => Math.round(x * 1e4))
        .join(",");
      const node = nodes.get(id) ?? { center: v, corners: [] as V[] };
      node.corners.push(center);
      nodes.set(id, node);
    }
  }
  sphere.dispose();
  const cells = Array.from(nodes.values()).filter((v) => v.center.y > -0.6);
  for (const { center, corners } of cells) {
    if (!corners[0]) continue;
    const x = new V().crossVectors(center, corners[0]).normalize(),
      y = new V().crossVectors(center, x);
    const bearing = (v: V) => Math.atan2(v.dot(y), v.dot(x));
    corners.sort((a, b) => bearing(a) - bearing(b));
  }
  return cells;
}

// One indexed stream for the whole cast. Triangles keep their depth against
// the battlefield, while emissive edges blend without a fullscreen pass.
let shell: ReturnType<typeof shellCells> | undefined;
const limit = 8192;

function createPage(mat: ShaderMaterial) {
  const geo = new BufferGeometry();

  const prop = (n: number) =>
    new BufferAttribute(new Float32Array(limit * n), n).setUsage(DynamicDrawUsage);
  const position = prop(3),
    tint = prop(4),
    uv = prop(3),
    indices = new BufferAttribute(new Uint16Array(limit * 3), 1).setUsage(
      DynamicDrawUsage,
    );
  geo.setAttribute("position", position);
  geo.setAttribute("paint", tint);
  geo.setAttribute("shape", uv);
  geo.setIndex(indices);
  const mesh = new Mesh(geo, mat);
  mesh.name = "combat-arts";
  mesh.frustumCulled = false;
  mesh.renderOrder = 19;
  return { mesh, geo, position, tint, uv, indices };
}

/** Batch simultaneous casts into reusable pages. Only the strongest flash lights the scene. */
export function createCombatArts() {
  const container = new Group();
  const lamp = new PointLight(0xffffff, 0, 6, 1.6);
  container.add(lamp);
  const mat = new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    premultipliedAlpha: true,
    toneMapped: false,
    vertexShader: `attribute vec4 paint; attribute vec3 shape;
 varying vec4 pigment; varying vec3 st;
 void main(){pigment=paint;st=shape;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec4 pigment; varying vec3 st;
 void main(){
 vec3 hue=pigment.rgb; float strength=pigment.a; float mode=st.z;
 float alpha=1.;float body=1.;vec2 p=abs(st.xy);float r=length(p);
 if(mode<.5){} // solid facets
 else if(mode<1.5){ // billowing aura
 body=pow(max(0.,1.-r*r),3.0);alpha=.11;
 }else if(mode<2.5){ // tapered path with a hot spine
 float band=1.-smoothstep(.0,1.,p.x);
 float core=1.-smoothstep(.04,.235+fwidth(p.x)*.42,p.x);
 body=.72*band*band+.82*core;alpha=.53;
 hue=mix(hue,vec3(1.),core*.86);
 }else if(mode<3.5){ // prismatic sparks
 float pin=1.-smoothstep(.04,.92,p.x+p.y);
 body=pin+.44*pow(max(0.,1.-r),2.);alpha=.37;
 hue=mix(hue,vec3(1.),.87*pin);
 }else if(mode<4.5){ // iris with an eclipsed centre
 float edge=1.-smoothstep(.73,.76,r);
 float corona=1.-smoothstep(.0,.195,abs(r-.76));
 body=max(edge,corona);alpha=edge;
 hue=mix(vec3(.026,.01,.065),hue,corona*corona);
 hue+=vec3(.9,.65,1.)*pow(corona,13.);
 }else if(mode>6.5){
 float e=1.-smoothstep(.39,1.,r+.068*sin(st.x*9.)*sin(st.y*13.));
 body=e;alpha=.92;hue*=.31+.25*st.y+.51*smoothstep(.57,.84,r);
 }else if(mode>5.5){
 // Nested flame tongues with a scalloped edge and a hot foot.
 float h=.5+.5*st.y;
 float l=abs(st.x+.24*sin(st.y*5.)*h);
 float d=l+.79*h*h+.99*pow(1.-h,4.)+.06*sin(st.y*13.+st.x*4.);
 body=(1.-smoothstep(.72,.93,d))*(1.-smoothstep(.62,1.,h))*smoothstep(.0,.23,h);
 hue=mix(hue,mix(hue,vec3(1.),.53),1.-smoothstep(.29,.61,d+.37*h));
 alpha=.66;
 }else{ // colour shelf on the leading side of a blade
 float falloff=pow(max(0.,1.-p.x),1.6);
 body=falloff+.65*(1.-smoothstep(.05,.13,p.x));alpha=.68;
 hue=mix(hue,vec3(1.),pow(falloff,7.));
 }
 float w=body*strength;
 gl_FragColor=vec4(hue*w,min(1.,w*alpha));
 }`,
  });
  mat.forceSinglePass = true;
  const pages: ReturnType<typeof createPage>[] = [];
  let page: ReturnType<typeof createPage>,
    used = 0;
  // Vertices are written in world space so different cast origins can share a draw.
  const origin = new V();
  let scale = 1,
    opacity = 1,
    paint: number | undefined;
  let vertexCount = 0,
    indexCount = 0;
  const right = new V(),
    up = new V(),
    view = new V(),
    side = new V(),
    localX = new V(),
    localZ = new V();
  // Scratch points live for one frame so repeated scrubs and replays use bounded storage.
  const pool: V[] = [];
  let cursor = 0;
  function p(x: number, y: number, z: number) {
    const a = pool[cursor] ?? new V();
    if (cursor === pool.length) pool.push(a);
    cursor++;
    return a.set(x, y, z);
  }
  const offset = (v: V, x: number, y: number, z: number) =>
    p(v.x + x, v.y + y, v.z + z);
  const radial = (v: V, a: number, r: number, h = 0) =>
    offset(v, r * cos(a), h, r * sin(a));
  function put(v: V, c: number, o: number, x: number, y: number, m: number) {
    page.position.setXYZ(
      vertexCount,
      origin.x + scale * (localX.x * v.x + localZ.x * v.z),
      origin.y + scale * v.y,
      origin.z + scale * (localX.z * v.x + localZ.z * v.z),
    );
    if (paint !== undefined) {
      const r = c >> 16,
        g = (c >> 8) & 255,
        b = c & 255,
        lo = min(r, g, b),
        saturation = (max(r, g, b) - lo) / 255;
      c =
        ((lo + (paint >> 16) * saturation) << 16) |
        ((lo + ((paint >> 8) & 255) * saturation) << 8) |
        (lo + (paint & 255) * saturation);
    }
    page.tint.setXYZW(
      vertexCount,
      (c >> 16) / 255,
      ((c >> 8) & 255) / 255,
      (c & 255) / 255,
      o * opacity,
    );
    page.uv.setXYZ(vertexCount, x, y, m);
    return vertexCount++;
  }
  function tri(a: number, b: number, c: number) {
    page.indices.setX(indexCount++, a);
    page.indices.setX(indexCount++, b);
    page.indices.setX(indexCount++, c);
  }
  function quad(a: number) {
    tri(a, a + 1, a + 2);
    tri(a + 2, a + 1, a + 3);
  }
  function face(a: V, b: V, c: V, color: number, o: number) {
    tri(
      put(a, color, o, 0, 0, 0),
      put(b, color, o, 0, 0, 0),
      put(c, color, o, 0, 0, 0),
    );
  }
  function mark(v: V, w: number, h: number, c: number, o: number, m = 1, angle = 0) {
    if (w <= 0 || o < 0.002) return;
    const start = vertexCount;
    for (let i = 0; i < 4; i++) {
      const x = (i % 2) * 2 - 1,
        y = i < 2 ? -1 : 1;
      const q = offset(v, 0, 0, 0)
        .addScaledVector(right, x * w * cos(angle) - y * h * sin(angle))
        .addScaledVector(up, x * w * sin(angle) + y * h * cos(angle));
      put(q, c, o, x, y, m);
    }
    quad(start);
  }
  const aura = (v: V, w: number, c: number, o: number) => mark(v, w, w, c, o);
  function star(v: V, w: number, c: number, o: number, a = 0) {
    mark(v, w, w * 0.068, c, o, 3, a);
    mark(v, w * 0.073, w * 0.73, c, o, 3, a);
    mark(v, w * 0.27, w * 0.27, c, o, 3);
    aura(v, w * 0.87, c, o * 0.31);
  }
  function trail(
    steps: number,
    path: (s: number) => V,
    w: number,
    c: number,
    o: number,
    taper = true,
    m = 2,
  ) {
    if (o <= 0.002 || w <= 0) return;
    let last = path(0),
      v = last,
      next = path(1 / steps);
    for (let i = 0; i <= steps; i++) {
      const s = i / steps,
        t = taper ? pow(max(0, sin(Math.PI * s)), 0.66) : 1;
      side.subVectors(next, last).cross(view);
      if (side.lengthSq() < 0.00001) side.copy(right);
      else side.normalize();
      const a = put(
        offset(v, 0, 0, 0).addScaledVector(side, -w * t),
        c,
        o * t,
        -1,
        s,
        m,
      );
      put(offset(v, 0, 0, 0).addScaledVector(side, w * t), c, o * t, 1, s, m);
      if (i) quad(a - 2);
      last = v;
      v = next;
      if (i + 2 <= steps) next = path((i + 2) / steps);
    }
  }
  function ring(v: V, r: number, w: number, c: number, o: number) {
    if (r < 0.01 || o < 0.002) return;
    for (let i = 0; i <= 64; i++) {
      const angle = (tau * i) / 64;
      const a = put(radial(v, angle, max(0, r - w)), c, o, -1, 0, 2);
      put(radial(v, angle, r + w), c, o, 1, 0, 2);
      if (i) quad(a - 2);
    }
  }
  function spray(v: V, t: number, c: number, count = 44, power = 1, inward = false) {
    for (let i = 0; i < count; i++) {
      const u = (t - random(i + 32) * 0.12) / (0.35 + 0.56 * random(i + 7));
      if (u < 0 || u >= 1) continue;
      const f = inward ? 1 - u : u,
        angle = i * 2.39996,
        speed = power * (0.6 + random(i + 30) * 2.1);
      const pos = (k: number) =>
        radial(
          v,
          angle,
          speed * (1 - (1 - k) ** 2),
          power * ((random(i + 19) * 3.1 - 0.38) * k - 1.42 * k * k),
        );
      const q = pos(f),
        w = 0.028 + 0.069 * random(i * 3),
        fade = 1 - u * u;
      if (q.y < v.y - 1.02) continue;
      if (i % 3 === 0)
        trail(3, (s) => pos(max(0, f - s * 0.17)), w * 0.79, c, fade * 1.35);
      else if (i % 7 === 0) star(q, w * 3.1, c, fade);
      else mark(q, w, w * 1.85, c, fade * 1.36, 3, angle);
    }
  }

  const light = (v: V, c: number, intensity: number) => {
    if (intensity <= lamp.intensity) return;
    lamp.position
      .copy(origin)
      .addScaledVector(localX, v.x * scale)
      .addScaledVector(localZ, v.z * scale);
    lamp.position.y += v.y * scale;
    lamp.color.setHex(paint ?? c);
    lamp.intensity = max(0, intensity);
  };
  function begin() {
    used = vertexCount = indexCount = 0;
    lamp.intensity = 0;
    for (const { mesh } of pages) mesh.visible = false;
  }
  function flush() {
    if (!indexCount) return;
    const { geo, mesh, position, tint, uv, indices } = page;
    if (vertexCount > limit || indexCount > indices.count)
      throw Error("Combat art exceeded page capacity");
    mesh.visible = true;
    geo.setDrawRange(0, indexCount);
    for (const attr of [position, tint, uv, indices]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(
        0,
        attr === indices ? indexCount : vertexCount * attr.itemSize,
      );
      attr.needsUpdate = true;
    }
    vertexCount = indexCount = 0;
  }
  /** Orient a physical projectile along its trajectory in the shared cast buffer. */
  function thrownWeapon(
    shape: NonNullable<CombatArt["flight"]>,
    center: V,
    pitch: number,
    a: number,
    color: number,
  ) {
    const c = cos(pitch),
      h = sin(pitch);
    const point = (x: number, height = 0, z = 0) =>
      offset(center, c * x - h * height, h * x + c * height, z);
    if (shape === "star") {
      const corner = (angle: number, r: number) =>
        point(r * cos(angle), r * sin(angle) * 0.76, -r * sin(angle) * 0.65);

      for (let i = 0; i < 4; i++) {
        const angle = a + (i * tau) / 4,
          tip = corner(angle, 0.139);
        face(center, tip, corner(angle + tau / 4, 0.049), 0xe8faff, 1);
        face(center, tip, corner(angle - tau / 4, 0.049), 0x293950, 1);
      }
    } else if (shape === "paper") {
      const card = (x: number, b: number) => point(x, 0.062 * b, 0.042 * b * sin(a));
      for (const side of signs) {
        const edge = card(0.102 * side, 1);
        face(edge, card(0.102 * side, -1), card(-0.102 * side, -1), 0xfff1d9, 1);
        face(card(0.085 * side, 0), card(0, 0.71), card(0, -0.71), color, 1);
      }
    } else if (
      shape === "stone" ||
      shape === "shot" ||
      shape === "beetle" ||
      shape === "bird"
    ) {
      // Stagger the two belts of facets to break up the outline of tumbling rock.
      const rock = shape === "stone",
        shot = shape === "shot",
        bird = shape === "bird";
      const r = rock ? 0.248 : shot ? 0.15 : 0.083;
      const belt = (i: number, side: number) => {
        const k = ((i + 0.25 * side) * tau) / 6 + (rock ? a * 0.25 : 0);
        const radius = r * (rock ? 0.84 + 0.16 * sin(3 * (i % 6) + side) : 0.87);
        return point(side * r * (bird ? 0.94 : 0.5), radius * cos(k), radius * sin(k));
      };
      const coat = rock ? 0xa57452 : shot ? 0x495268 : 0xeee0c2;
      const edge = rock ? 0x523e36 : shot ? 0x222334 : 0xac8869;
      for (const side of signs) {
        const pole = point(side * r * (bird ? 2.16 : 1));
        for (let i = 0; i < 6; i++) {
          const v = belt(i, side),
            w = belt(i + 1, side);
          const tint = v.y + w.y > 2 * center.y ? coat : edge;
          face(v, w, pole, tint, 0.86);
          face(v, w, belt(i + (side > 0 ? 1 : 0), -side), tint, 1);
        }
        if (!rock && !shot) {
          const wing = point(
            -0.094,
            0.12 * sin(a * 1.6) + 0.06,
            side * (bird ? 0.31 : 0.16),
          );
          face(wing, point(0.089, 0.043), point(-0.098, 0.024), 0xfff9dc, 1);
          face(
            wing,
            point(-0.098, 0.024),
            point(-0.14, -0.024, side * 0.13),
            0xbe9171,
            1,
          );
        }
      }
      if (shot) star(point(0.03, 0.095), 0.08, color, 0.85);
    } else if (shape === "blade") {
      for (let i = 0; i < 5; i++) {
        const rim = (angle: number) => point(0, 0.067 * cos(angle), 0.067 * sin(angle));
        const v = rim(a + (i * tau) / 5),
          w = rim(a + ((i + 1) * tau) / 5);
        face(v, w, point(0.29), i % 2 ? color : 0xe9efff, 1);
        face(w, v, point(-0.16), i % 2 ? 0x362d42 : 0x736166, 1);
      }
    } else if (shape === "senbon" || shape === "arrow") {
      const arrow = shape === "arrow",
        l = arrow ? 0.36 : 0.145;
      trail(
        1,
        (s) => point(l * (0.82 - 1.82 * s)),
        arrow ? 0.014 : 0.013,
        arrow ? 0x594532 : 0x263244,
        1,
        false,
        0,
      );
      if (!arrow)
        trail(1, (s) => point(l * (0.85 - 1.6 * s), 0.009), 0.007, color, 1, false, 0);
      face(
        point(l),
        point(l * 0.8, 0.026, -0.018),
        point(l * 0.8, -0.026, 0.018),
        color,
        1,
      );
      if (arrow)
        for (const side of signs)
          face(point(-l), point(-l, side * 0.046), point(-0.23), color, 1);
    } else if (shape === "hook") {
      trail(1, (s) => point(0.12 - 0.29 * s), 0.024, 0x29334b, 1, false, 0);
      for (const side of signs)
        trail(
          6,
          (s) =>
            point(
              0.015 + 0.119 * sin(s * Math.PI),
              side * 0.068 * (1 - cos(s * Math.PI)),
            ),
          0.02,
          color,
          0.95,
          false,
          0,
        );
    } else {
      // Split the bevel across a dark spine, leaving a wrapped grip and open pommel.
      const tip = point(0.174),
        heel = point(-0.064);
      for (const side of signs) {
        const edge = point(0.004, side * 0.052, -side * 0.036);
        for (const bevel of signs) {
          const ridge = point(0.004, bevel * 0.014, bevel * 0.02);
          const tint = side > 0 ? 0x293549 : color;
          face(heel, ridge, edge, tint, 0.76);
          face(ridge, tip, edge, tint, 1);
        }
      }
      trail(1, (s) => point(-0.052 - 0.103 * s), 0.017, 0x242034, 1, false, 0);
      trail(1, (s) => point(-0.061 - 0.016 * s), 0.019, 0xc79962, 1, false, 0);
      trail(
        8,
        (s) =>
          point(
            -0.178 + 0.026 * cos(s * tau),
            0.021 * sin(s * tau),
            -0.016 * sin(s * tau),
          ),
        0.008,
        0x253650,
        1,
        false,
        0,
      );
    }
  }
  /** Impact and release clocks start at contact, flight uses normalized progress. */
  function draw(
    camera: Camera,
    art: CombatArt,
    time: number,
    source: V,
    target: V,
    phase: "cast" | "impact" | "loop" | "release" | "flight" = "cast",
    surface = false,
    alpha = 1,
  ) {
    // A standing ward is the largest loop: two 42-vertex trails, six quads,
    // six 26-vertex ribs and a 130-vertex ring. The full cast shell fits in 4096.
    const reserve =
      phase === "loop" || phase === "release" || surface || art.family === "field"
        ? 394
        : 4096;
    if (!used || vertexCount > limit - reserve) {
      flush();
      page = pages[used] ?? createPage(mat);
      if (!pages[used]) {
        pages.push(page);
        container.add(page.mesh);
      }
      used++;
    }
    cursor = 0;
    const id = art.flight === "fire" ? "fire" : art.family,
      [baseColor, hit] = combatArts[id];
    scale = art.flight === "fire" ? art.scale * 0.62 : art.scale;
    opacity = alpha;
    paint = art.color === baseColor ? undefined : art.color;
    const floor = surface || id === "field";
    const selfCast = !floor && (id === "heal" || id === "ward" || id === "charge");
    origin.copy(floor || (selfCast && phase !== "cast") ? target : source);
    localX.subVectors(target, origin).setY(0);
    const d = localX.length() / scale;
    if (!d) localX.set(1, 0, 0);
    else localX.normalize();
    localZ.set(-localX.z, 0, localX.x);

    function axis(v: V, i: number) {
      v.setFromMatrixColumn(camera.matrixWorld, i);
      v.set(localX.dot(v), v.y, localZ.dot(v));
    }
    axis(right, 0);
    axis(up, 1);
    axis(view, 2);
    const t =
        phase === "cast" ? time : phase === "flight" ? 0.43 + time * 0.46 : hit + time,
      y = (target.y - origin.y) / scale;
    const start = p(0.83, 1.25, 0),
      end = p(d, y + 1, 0),
      foot = p(d, y + 0.05, 0),
      base = p(0, 0.05, 0),
      self = p(0, 1, 0);
    const u = t - hit;
    const warm = envelope(t - 0.19, 0.2, 0.17);
    const color = baseColor;
    if (phase === "cast" && !floor && id !== "blade" && warm > 0) {
      aura(start, 0.61, color, warm * 0.68);
      star(start, 0.44, color, warm);
      for (let k = 0; k < 3; k++)
        trail(
          20,
          (s) => {
            const a = t * 10 + (tau * k) / 3 + s * 3;
            return offset(start, 0.23 * sin(a + k), 0.33 * cos(a), 0.33 * sin(a));
          },
          0.033,
          color,
          warm,
        );
      light(start, color, 2 * warm);
    }
    if (phase === "loop" || phase === "release" || surface || id === "field") {
      const fade = phase === "loop" ? 1 : envelope(u + 0.015, 0.08, 0.54);
      const wave = phase === "loop" ? 0.65 + 0.13 * sin(5 * t) : fade;
      const r =
        phase === "release"
          ? 0.92 + 0.45 * ease(u / 0.45)
          : id === "field"
            ? 1.5
            : 1.04;

      const tile = foot;
      const h = floor ? 0.04 : 0.24;
      if (wave > 0) {
        // Sparse ornaments keep overlapping status effects and floor warnings readable.
        const sides = floor ? 6 : 20;
        for (let i = 0; i < (floor ? 1 : 2); i++)
          trail(
            sides,
            (s) =>
              radial(
                tile,
                tau * s + i * Math.PI - (floor ? 0 : t * 2),
                r - i * 0.14,
                h + (floor ? 0 : 0.15 * cos(tau * s + t + i * 3)),
              ),
            0.045,
            color,
            wave,
            false,
          );
        for (let i = 0; i < 6; i++) {
          const k = (i / 6 + t * 0.58) % 1;
          const q = radial(
            tile,
            (tau * i) / 6 + (floor ? 0 : t),
            r * 0.84,
            floor ? 0.07 + 0.19 * fade : 0.18 + k * 1.72,
          );
          if (floor)
            trail(
              1,
              (s) => radial(tile, (tau * i) / 6, r * (0.58 + 0.34 * s), 0.052),
              0.061,
              color,
              wave,
              false,
            );
          else
            mark(
              q,
              0.074,
              id === "fire" ? 0.36 : 0.145,
              color,
              wave * sin(k * Math.PI),
              id === "fire" ? 6 : 3,
            );
        }
        if (id === "ward" && !floor && phase === "loop") {
          // The permanent ward must stay legible from a low camera, without covering its occupant.
          for (let i = 0; i < 6; i++)
            trail(
              12,
              (s) =>
                radial(
                  tile,
                  (i * tau) / 6 + t * 0.43,
                  r * cos(s * 1.52),
                  0.12 + 1.98 * sin(s * 1.52),
                ),
              0.026,
              color,
              wave * 0.85,
              false,
            );
          ring(offset(tile, 0, 1.14, 0), r * 0.86, 0.029, color, wave * 0.86);
        }
        if (phase !== "loop") aura(offset(tile, 0, h, 0), r, color, fade * 0.56);
      }
    } else if (id === "flight") {
      const f = phase === "flight" ? time : (t - 0.43) / 0.46;
      if (f >= 0 && f < 1) {
        const shape = art.flight ?? "bolt";
        const energy = shape === "bolt" || shape === "arc";
        const distance = Math.hypot(d, y);
        const lift = min(energy ? 0.25 : 0.13, distance * 0.04);
        const path = (s: number, lane = 0) => {
          // The pair leaves one hand and converges on one hit, even on a short throw.
          const arc = sin(Math.PI * s);
          const spread = lane * arc;
          return p(
            d * s,
            y * s + lift * arc + spread * 0.13 + (phase === "cast" ? 1.2 / scale : 0),
            -spread * 0.105,
          );
        };
        const at = path(f);
        const tail = min(f, (energy ? 1.4 : 1.05) / max(0.01, distance));
        const a = t * 24;
        if (energy) {
          trail(12, (s) => path(f - tail * s), 0.05, color, 0.8);
          aura(at, 0.48, color, 0.44);
          light(at, color, 4);
        } else {
          // A narrow streak keeps small steel readable at tactical zoom without a point light.
          for (let lane = shape === "twin" ? -1 : 0; lane <= 1; lane += 2) {
            const center = lane ? path(f, lane) : at;
            const pitch = Math.atan2(
              y + (lift + lane * 0.13) * Math.PI * cos(Math.PI * f),
              d,
            );
            trail(
              6,
              (s) => path(f - tail * s, lane),
              shape === "stone" ? 0.043 : 0.022,
              color,
              0.66,
            );
            aura(center, 0.18, color, 0.23);
            thrownWeapon(shape, center, pitch, a, color);
          }
        }
        if (shape === "arc") {
          for (let i = 0; i < 2; i++)
            trail(
              25,
              (s) =>
                offset(
                  at,
                  0.29 * cos(s * 3.14 - 1.57) - 0.18 * i,
                  (s - 0.5) * 1.04,
                  (s - 0.5) * 1.0,
                ),
              i ? 0.044 : 0.22,
              color,
              1,
              true,
              5,
            );
        } else if (shape === "bolt") {
          aura(at, 0.32, color, 2);
          star(at, 0.36, color, 0.95, a);
          for (let i = 0; i < 3; i++)
            trail(
              19,
              (s) => {
                const q = path(f - tail * s),
                  r = 0.19 * sin(Math.PI * s),
                  angle = (i * tau) / 3 + 7 * s + t * 12;
                return offset(q, 0, r * cos(angle), r * sin(angle));
              },
              0.045,
              color,
              0.93,
              true,
              2,
            );
        }
      }
    } else if (id === "hit" || id === "claw") {
      const flash = envelope(u + 0.02, 0.045, 0.36);
      if (id === "claw") {
        for (let i = -1; i <= 1; i++) {
          const f = rise((u + 0.13 - 0.046 * i) / 0.21);
          trail(
            22,
            (s) => {
              const k = (1 - s) * f + s * rise((u - 0.04) / 0.28);
              return offset(
                end,
                -0.32 + sin(k * 3.14) * 0.48,
                1.04 - 1.98 * k + i * 0.11,
                0.96 - 1.72 * k + i * 0.38,
              );
            },
            0.148,
            color,
            envelope(u + 0.12, 0.14, 0.34),
            true,
            5,
          );
        }
      } else if (flash > 0) {
        for (let i = 0; i < 12; i++) {
          const a = (tau * i) / 12;
          trail(
            3,
            (s) =>
              offset(
                end,
                cos(a) * s * (i % 2 ? 0.84 : 1.48),
                sin(a) * s * 1.37,
                0.27 * sin(a),
              ),
            0.125,
            color,
            flash,
            true,
            5,
          );
        }
        ring(foot, ease(u / 0.39) * 1.36, 0.083, color, flash);
      }
      if (u >= 0) {
        star(end, 1.16, color, flash, 0.41);
        light(end, color, flash * 9);
        spray(end, u, color, 39, 0.8);
      }
    } else if (id === "wind") {
      const amp = envelope(u + 0.28, 0.31, 0.76);
      for (let i = 0; i < 4; i++) {
        const path = (s: number) =>
          radial(
            foot,
            i * 1.57 + 9 * t - 5 * s,
            (0.61 + 1.32 * s) * sqrt(amp),
            0.07 + 1.97 * s + 0.19 * sin(i + 6 * s),
          );
        trail(44, path, 0.21, color, amp, true, 5);
        trail(44, (s) => offset(path(s), 0, 0.19, 0), 0.02, color, amp);
      }
      if (u >= 0) spray(foot, u, color, 31, 1.16);
    } else if (id === "earth") {
      const fade = 1 - rise((u - 0.38) / 0.51);
      for (let i = 0; i < 7; i++) {
        const a = (i * tau) / 7,
          f = ease((u - 0.1 * random(i)) / 0.17);
        if (!f || !fade) continue;
        const bottom = radial(foot, a, 0.78, -0.16),
          top = radial(
            foot,
            a,
            0.8 + f * 0.42,
            (0.8 + 1.25 * random(i + 12)) * f * fade,
          );
        for (let k = 0; k < 5; k++) {
          const v = (j: number) =>
            radial(top, (j * tau) / 5 + a, 0.38, 0.16 * sin(j * 4 + a));
          const b = (j: number) => radial(bottom, (j * tau) / 5 + a, 0.4);
          const tone = [0x482519, 0xb96a33, 0x81463b, 0x62372c, 0xed9152][k] ?? color;
          face(b(k), v(k), v((k + 1) % 5), tone, fade);
          face(b(k), b((k + 1) % 5), v((k + 1) % 5), tone, fade);
          face(top, v(k), v((k + 1) % 5), 0xffcf84, fade);
          trail(1, (s) => (s ? v(k) : b(k)), 0.035, color, fade, false);
        }
      }
      if (u >= 0) {
        ring(foot, 1.75 * ease(u / 0.32), 0.12, color, fade);
        spray(foot, u, color, 45, 1.22);
      }
    } else if (id === "mist") {
      for (let i = 0; i < 21; i++) {
        const k = clamp((u + 0.18 - random(i) * 0.27) / 1.12),
          r = 0.32 + 0.76 * ease(k / 0.63);
        const q = radial(
          foot,
          i * 2.39 + k * 1.28,
          (0.4 + random(i + 3)) * ease(k / 0.57),
          0.23 + k * (1 + random(i + 11) * 1.95),
        );
        mark(q, r, r, color, 0.22 * envelope(k, 0.21, 0.79), 7, i);
      }
      if (u >= 0) spray(end, u, color, 20, 0.61);
    } else if (id === "charge" || id === "seal") {
      const seal = id === "seal",
        power = envelope(u + 0.34, 0.38, 0.92),
        r = (seal ? 1.33 : 1.04) * ease((u + 0.34) / 0.31);
      if (power > 0) {
        ring(foot, r, 0.066, color, power);
        for (let i = 0; i < 6; i++) {
          const a = (i * tau) / 6 + t * (seal ? 0.66 : 2.9);
          if (seal) {
            trail(
              1,
              (s) => radial(foot, a + (s * tau) / 3, r, 0.022),
              0.041,
              color,
              power,
              false,
            );
            star(radial(foot, a, r, 0.04), 0.27, color, power, a);
          }
          trail(
            19,
            (s) =>
              radial(
                foot,
                a + s * (seal ? 0.28 : 1.48),
                r * (1 - 0.35 * sin(s * 3.14)),
                s * (seal ? 1.1 : 2.57) * power,
              ),
            seal ? 0.035 : 0.125,
            color,
            power,
            true,
            5,
          );
        }
        aura(end, 1.26, color, 0.45 * power);
        light(end, color, power * 6);
        if (u >= 0) spray(end, u, color, 31, 0.72, seal);
      }
    } else if (id === "fire") {
      const c = 0xff4b0d,
        g = 0xffae20;
      const path = (s: number) =>
        phase === "flight"
          ? p(d * s, y * s + 0.38 * sin(s * Math.PI), 0)
          : p(
              0.76 + (d - 0.76) * s,
              1.22 + (y - 0.22) * s + 0.45 * sin(s * Math.PI),
              0,
            );
      const f = clamp((t - 0.43) / 0.46),
        at = path(f),
        alpha = rise((t - 0.28) / 0.16) * (1 - rise(u / 0.15));
      if ((phase === "cast" || phase === "flight") && alpha > 0) {
        light(at, 0xff5812, alpha * 10);
        aura(at, 1.15, c, 0.74 * alpha);
        // Limit the wake in world units without shrinking the flame as range increases.
        const tail = clamp(f * 1.72);
        const reach = phase === "flight" ? min(1, 3.8 / max(d, 0.01)) : 1;
        for (let i = 0; i < 17; i++) {
          const k = (random(i) + t * 1.8) % 1,
            along = k * tail,
            a = i * 2.39 + along * 6;
          const q = offset(
            path(max(0, f - along * 0.57 * reach)),
            (-0.25 - 0.27 * random(i)) * tail,
            (0.19 + along * 0.41) * cos(a) + 0.21 * along,
            0.36 * sin(a),
          );
          const width = (0.11 + 0.26 * (1 - k)) * tail;
          aura(q, width * 1.53, c, 0.42 * alpha * (1 - k));
          mark(
            q,
            width,
            width * (1.6 + random(i) * 1.23),
            i % 4 ? 0xff2605 : 0xff7d04,
            alpha * (1 - k * k),
            6,
            1.15 + 0.28 * sin(a),
          );
        }
        for (let i = 0; i < 3; i++)
          trail(
            24,
            (s) => {
              const k = max(0, f - s * (0.44 + random(i) * 0.26) * tail * reach),
                ang = i * 2.15 + t * 11 - s * 5,
                r = 0.16 + 0.36 * s;
              return offset(path(k), 0, r * cos(ang) + s * 0.29, r * sin(ang));
            },
            0.065,
            i % 2 ? c : g,
            0.87 * alpha * tail,
          );
        for (let i = 0; i < 32; i++) {
          const k = (random(i) + t * 1.82) % 1,
            a = i * 2.4,
            r = 0.21 + k * 0.45;
          const q = offset(
            path(max(0, f - k * 0.54 * reach)),
            0,
            r * cos(a),
            r * sin(a),
          );
          mark(q, 0.12, 0.038, g, alpha * (1 - k), 3, 0.25);
        }
        aura(at, 0.55, g, 1.43 * alpha);
        mark(at, 0.44, 0.53, 0xffec8d, 1.27 * alpha, 3);
      }
      if (u >= 0) {
        const blast = envelope(u, 0.045, 0.58);
        light(end, c, 19 * blast);
        ring(foot, 0.24 + ease(u / 0.51) * 1.95, 0.145, g, blast);
        for (let i = 0; i < 15; i++) {
          const q = radial(
            end,
            i * 2.4,
            (0.25 + random(i) * 0.75) * ease(u / 0.4),
            u * 2 * random(i) - 0.41,
          );
          aura(q, (0.42 + random(i + 3) * 0.51) * blast, i % 3 ? c : g, 0.85 * blast);
          mark(
            offset(q, 0, 0.27, 0),
            (0.23 + random(i) * 0.32) * blast,
            0.76 + 0.55 * random(i + 2),
            c,
            blast,
            6,
            cos(i) * 0.61,
          );
        }
        spray(end, u, g, 68, 1.26);
        star(end, 1.84, 0xffd774, envelope(u, 0.034, 0.22), 0.15);
      }
    } else if (id === "blade") {
      for (let i = 0; i < 3; i++) {
        const f = clamp((u + 0.145 - 0.026 * i) / 0.245),
          a = rise(f * 3) * (1 - rise((u - 0.04 - i * 0.028) / 0.34));
        const curve = (s: number) => {
          const q = (1 - s) * f + s * clamp((u - 0.05) / 0.29),
            theta = -1.85 + q * 3.91;
          return offset(
            end,
            cos(theta) * 1.02 - 0.82,
            0.36 - sin(theta) * (0.95 - 0.08 * i) - i * 0.14,
            sin(theta) * 1.55 - 0.35 * i,
          );
        };
        trail(52, curve, i ? 0.056 : 0.39, i ? 0x5caaff : 0x288cff, a * 1.24, true, 5);
      }
      if (u >= 0) {
        const amp = envelope(u, 0.027, 0.29);
        trail(
          12,
          (s) => offset(end, (s - 0.5) * 3.3, (s - 0.5) * 2.5, 0.34),
          0.091,
          0xd4faff,
          amp * 1.4,
        );
        light(end, 0x459aff, amp * 10);
        star(offset(end, -0.24, 0.14, 0.27), 1.02, 0xffdd97, amp, 0.66);
        spray(end, u, 0xffcf78, 50, 0.94);
      }
    } else if (id === "storm") {
      const energy = rise((t - 0.34) / 0.1) * (1 - rise((u - 0.29) / 0.42));
      const tick = Math.floor(t * 15),
        f = clamp((t - 0.38) / 0.22);
      const bolt = (a: V, b: V, seed: number, w: number, o: number) => {
        const dist = a.distanceTo(b),
          amp = min(0.34, 0.119 * dist);
        const route = (s: number) => {
          const j = Math.round(s * 16);
          const size = amp * sin(Math.PI * s) ** 0.53;
          return p(
            a.x + (b.x - a.x) * s + size * (random(seed + j + 15) - 0.5),
            a.y + (b.y - a.y) * s + size * (random(seed + j) - 0.5) * 1.63,
            a.z + (b.z - a.z) * s + size * (random(seed + j + 7) - 0.5) * 1.48,
          );
        };
        trail(16, route, w * 4.4, 0x5221f9, o * 0.64, false);
        trail(16, route, w, 0x75cfff, o * 1.14, false);
        return route;
      };
      if (energy > 0) {
        const impact = offset(start, (d - start.x) * f, (end.y - start.y) * f, 0);
        const trunk = bolt(start, impact, tick, 0.091, energy);
        for (let i = 0; i < 5; i++) {
          const q = trunk((2 + i * 3) / 16);
          bolt(
            q,
            offset(
              q,
              f * (0.56 + 0.73 * random(i + tick)),
              (i % 2 ? -1 : 1) * (0.33 + 0.51 * random(i + tick + 7)),
              sin(i * 2.4) * 0.74,
            ),
            tick + i,
            0.033,
            energy * 0.79,
          );
        }
        if (u >= 0) {
          const s = energy * (0.84 + 0.16 * sin(47 * t));
          light(end, 0x7061ff, s * 17);
          for (let i = 0; i < 5; i++)
            bolt(end, radial(foot, i * 1.257, 1.3), i * 9 + tick, 0.039, s);
          star(end, 1.25, 0x94bfff, s, 0.48);
          aura(end, 1.12, 0x6239ff, s * 0.87);
          ring(foot, 1.35, 0.043, 0x815bff, energy);
        }
      }
      if (u >= 0) spray(end, u, 0x71dfff, 43);
    } else if (id === "frost") {
      const cyan = 0x5bddff;
      function spike(
        v: V,
        height: number,
        r: number,
        lean: number,
        angle: number,
        a: number,
      ) {
        if (a <= 0.001 || height < 0.001) return;
        const tip = radial(v, angle, lean, height),
          point = (i: number, h: number) =>
            radial(
              radial(v, angle, lean * h),
              angle + (i * tau) / 5,
              r * (h ? 0.7 : 1),
              h * height,
            );
        for (let j = 0; j < 5; j++) {
          const low = point(j, 0),
            other = point(j + 1, 0),
            mid = point(j, 0.63),
            b = point(j + 1, 0.63);
          face(low, mid, other, j % 2 ? 0x224eae : 0x3288d1, 0.84 * a);
          face(mid, b, other, j % 2 ? 0x3e92db : 0x5ccbeb, 0.85 * a);
          face(mid, b, tip, j % 2 ? 0x88f8ff : 0xdefaff, 0.97 * a);
          trail(1, (s) => (s ? tip : mid), 0.029, 0x90faff, a, false);
        }
      }
      if (phase === "cast")
        for (let i = 0; i < 9; i++) {
          const k = i / 9,
            q = t - 0.38 - k * 0.44,
            z = i % 2 ? 0.21 : -0.21;
          if (q < 0) continue;
          spike(
            p(0.95 + (d - 1) * k, y * k, z),
            (0.24 + 0.54 * k) * ease(q / 0.14),
            0.19,
            0.25,
            0,
            1 - rise((q - 0.17) / 0.47),
          );
        }
      if (u >= 0 && u < 1.09) {
        const a = 1 - rise((u - 0.6) / 0.49);
        for (let i = 0; i < 9; i++) {
          const f = ease((u - 0.07 * random(i)) / 0.26),
            angle = (i * tau) / 9;
          spike(
            radial(foot, angle, 0.56, -0.1),
            (1.02 + random(i + 88) * 1.54) * f,
            0.32 * f,
            0.98 * f,
            angle,
            a,
          );
        }
        light(end, cyan, 8 * a);
        ring(foot, ease(u / 0.39) * 1.94, 0.075, cyan, a);
        spray(end, u, cyan, 48);
      }
    } else if (id === "tide") {
      const c = 0x00bffe,
        amount = envelope(u + 0.32, 0.42, 0.99);
      if (amount > 0) {
        for (let row = 0; row < 3; row++) {
          const path = (s: number) =>
            radial(
              foot,
              (row * tau) / 3 - 6 * t + s * 4.32,
              (1.83 - 0.79 * s) * (0.43 + 0.57 * sqrt(amount)),
              amount * (0.04 + 2.39 * s * s),
            );
          trail(45, path, 0.54, 0x0085f4, 0.96 * amount, true, 5);
          for (let i = 0; i < 4; i++)
            trail(
              42,
              (s) =>
                offset(
                  path(s),
                  0,
                  0.19 * sin(i + 3 * s) + i * 0.054,
                  0.14 * cos(7 * s + i),
                ),
              0.041,
              i % 2 ? 0x44fff5 : 0xb0faff,
              amount,
            );
          for (let i = 0; i < 21; i++) {
            const q = (random(i + row) + t * 1.11) % 1;
            mark(
              offset(
                path(q),
                sin(31 * i) * 0.33,
                0.23 + random(i) * 0.46,
                cos(i) * 0.22,
              ),
              0.046,
              0.078,
              0x9ffbff,
              amount,
              3,
              i,
            );
          }
        }
        for (let i = 0; i < 4; i++)
          trail(
            22,
            (s) => {
              const theta = 1.57 * i + s * 1.45 - 3 * t;
              return radial(
                foot,
                theta,
                1.45 + 0.32 * s,
                amount * (0.04 + sin(s * Math.PI) * 0.52),
              );
            },
            0.16,
            0x039ffa,
            0.86 * amount,
            true,
            5,
          );
        ring(foot, 1.78 * sqrt(amount), 0.096, c, amount);
        light(end, c, 8 * amount);
        aura(end, 1.69, c, 0.27 * amount);
      }
      if (u > 0.36) spray(end, u - 0.36, 0x71f8ff, 53);
    } else if (id === "void") {
      const c = 0xb65aff,
        v = offset(end, 0, 1.22 - 0.61 * rise((t - 0.86) / 0.19), 0.08),
        a = envelope(t - 0.31, 0.48, 0.67);
      if (t > 0.31 && u < 0.17) {
        const size = 0.77 * rise((t - 0.31) / 0.36) * (1 - rise((u + 0.09) / 0.14));
        aura(v, size * 2.1, c, 0.47 * a);
        mark(v, size * 1.12, size * 1.12, c, 1, 4);
        for (let i = 0; i < 4; i++)
          trail(
            59,
            (s) => {
              const k = i * 1.57 + s * 5.4 + t * 5,
                vx = cos(k),
                vz = sin(k);
              return offset(
                v,
                vx * size * (1.72 - 0.55 * s),
                (0.68 * vx * (i % 2 ? 1 : -1) + 0.28 * vz) * size,
                vz * size * 1.37,
              );
            },
            i % 2 ? 0.039 : 0.09,
            i % 2 ? 0xff75e4 : c,
            a,
          );
        light(v, c, 6 * a);
      }
      if (t > 0.34) spray(v, t - 0.34, 0xd986ff, 68, 1, true);
      if (u >= 0) {
        const wave = envelope(u, 0.035, 0.43);
        ring(foot, ease(u / 0.48) * 2.23, 0.13, c, wave);
        star(v, 2.1, 0xff8aff, wave, 0.08);
        light(v, c, 13 * wave);
        spray(v, u, c, 40);
      }
    } else if (id === "heal") {
      const mint = 0x35ffad,
        energy = envelope(t - 0.25, 0.57, 1.45);
      if (energy > 0) {
        const r = 1.48 * ease((t - 0.25) / 0.55);
        ring(base, r, 0.053, mint, energy);
        ring(base, r - 0.14, 0.021, 0xfff7a2, energy);
        for (let k = 0; k < 8; k++)
          trail(
            36,
            (s) =>
              radial(
                base,
                t * 0.65 + (k * tau) / 8 + sin(tau * s) * 0.32,
                r * (0.15 + 0.68 * sin(s * Math.PI)),
                0.015,
              ),
            0.026,
            mint,
            0.87 * energy,
            false,
          );
        for (let k = 0; k < 3; k++)
          trail(
            43,
            (s) =>
              radial(
                base,
                (k * tau) / 3 - t * 3 + 4 * s,
                (1.11 - s * 0.55) * energy,
                0.06 + 2.33 * s,
              ),
            0.052,
            mint,
            energy,
          );
        for (let k = 0; k < 38; k++) {
          const h = (random(k) + t * 0.58) % 1,
            q = radial(base, k * 2.4 + t, random(k + 31) * 1.29, h * 2.99);
          star(
            q,
            0.08 + random(k + 4) * 0.17,
            k % 2 ? mint : 0xfff4aa,
            energy * sin(Math.PI * h),
            0.03,
          );
        }
        light(self, mint, 5 * energy);
        aura(self, 1.56, mint, energy * 0.31);
      }
    } else if (id === "ward") {
      const amber = 0xffad29,
        energy = envelope(t - 0.24, 0.38, 1.72);
      if (energy > 0) {
        const radius = 1.49 * ease((t - 0.24) / 0.43),
          center = offset(self, 0, -0.17, 0);
        const angle = 0.29 * t;
        const project = (v: V) =>
          offset(
            center,
            radius * (cos(angle) * v.x - sin(angle) * v.z),
            radius * v.y,
            radius * (sin(angle) * v.x + cos(angle) * v.z),
          );
        shell ??= shellCells();
        for (const cell of shell) {
          const alpha = energy * rise((t - 0.28 - 0.16 * cell.center.y) / 0.26);
          if (alpha <= 0.005) continue;
          const mid = project(cell.center),
            flash = envelope(u - (1 - (mid.x - center.x) / radius) * 0.26, 0.08, 0.28);
          const last = cell.corners.at(-1);
          if (!last) continue;
          let a = project(last);
          for (const corner of cell.corners) {
            const b = project(corner);
            face(mid, a, b, amber, alpha * (0.065 + 0.38 * flash));
            trail(
              1,
              (s) => (s ? b : a),
              0.015 + flash * 0.028,
              amber,
              alpha * (0.56 + 0.85 * flash),
              false,
            );
            a = b;
          }
        }
        ring(base, radius * 0.84, 0.054, amber, energy);
        light(self, amber, 4 * energy);
        if (phase === "cast" && t > 0.71 && u < 0) {
          const f = (t - 0.71) / 0.34;
          trail(
            15,
            (s) => p(d - 0.41 - (d - 1.87) * max(0, f - s * 0.49), 1.17, 0),
            0.096,
            0xff4937,
            1,
          );
          aura(p(d - 0.41 - (d - 1.87) * f, 1.17, 0), 0.33, 0xff3514, 1.35);
        }
        if (u >= 0) {
          const q = offset(self, radius, 0.14, 0);
          star(q, 0.91, 0xffffac, envelope(u, 0.043, 0.31));
          spray(q, u, amber, 37, 0.62);
        }
      }
    }
  }
  return {
    container,
    begin,
    draw,
    flush,
    dispose: () => {
      container.removeFromParent();
      for (const { geo } of pages) geo.dispose();
      mat.dispose();
    },
  };
}
