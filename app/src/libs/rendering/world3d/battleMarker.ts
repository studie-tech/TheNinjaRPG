import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
} from "three";

/** One shared, camera-facing mesh per scene. Only the two pose weights vary per fight. */
export function createBattleMarkers() {
  const shape = markerPose(0, 0);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", shape.position);
  geometry.setAttribute("color", new Float32BufferAttribute(shape.colors, 3));
  geometry.morphAttributes.position = [
    markerPose(1, 0).position,
    markerPose(0, 1).position,
  ];
  const material = new MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    side: DoubleSide,
  });
  return {
    create() {
      const pin = new Mesh(geometry, material);
      pin.position.y = 0.95;
      return pin;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** A short wind-up, contact and spray of sparks. Rest on crossed blades between strikes. */
export function clashBlades(pin: Mesh, now: number, phase: number, still: boolean) {
  const weights = pin.morphTargetInfluences;
  if (!weights) return;
  const t = still ? 0 : (now + phase * 3400) % 3400;
  weights[0] =
    MathUtils.smoothstep(t, 0, 320) * (1 - MathUtils.smoothstep(t, 320, 460));
  weights[1] =
    MathUtils.smoothstep(t, 430, 500) * (1 - MathUtils.smoothstep(t, 500, 780));
}

// Convex facets in a 100-unit dial. The rim and hit target stay fixed as the
// kunai pivot about their grips. Each pose has identical vertex order.
function markerPose(draw: number, impact: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  const ink = 0x101421;
  const gold = 0xffcf80;
  const color = new Color();
  let depth = 0;
  const face = (tint: number, xy: number[]) => {
    color.setHex(tint);
    depth += 0.0004;
    for (let i = 2; i + 3 < xy.length; i += 2) {
      for (const j of [0, i, i + 2]) {
        positions.push((xy[j] ?? 0) * 0.018, (xy[j + 1] ?? 0) * 0.018, depth);
        colors.push(color.r, color.g, color.b);
      }
    }
  };
  const disc = (tint: number, x: number, y: number, r: number, sides = 32) => {
    const rim: number[] = [];
    for (let i = 0; i < sides; i++) {
      const angle = (2 * Math.PI * i) / sides;
      rim.push(x + r * Math.cos(angle), y + r * Math.sin(angle));
    }
    face(tint, rim);
  };
  face(ink, [-17, -30, 0, -52, 17, -30]);
  face(gold, [-13, -32, 0, -48, 13, -32]);
  disc(ink, 0, 3, 44);
  disc(gold, 0, 3, 41);
  disc(0x602638, 0, 3, 37);
  disc(0x142032, 0, 6, 34);
  for (const side of [-1, 1]) {
    const angle = Math.PI / 4 - draw * 0.7;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const blade = (tint: number, ...points: number[]) => {
      const xy: number[] = [];
      for (let i = 0; i < points.length; i += 2) {
        const x = points[i] ?? 0,
          y = points[i + 1] ?? 0;
        xy.push(side * (-21 + x * c + y * s), -18 - x * s + y * c);
      }
      face(tint, xy);
    };
    disc(ink, -side * 21, -18, 8, 12);
    disc(gold, -side * 21, -18, 6, 12);
    disc(ink, -side * 21, -18, 3, 12);
    blade(ink, -6, 5, 6, 5, 6, 21, -6, 21);
    blade(0xe58f54, -4, 5, 4, 5, 4, 21, -4, 21);
    blade(ink, -11, 22, 0, 74, 11, 22, 0, 13);
    blade(side === 1 ? 0xffbb60 : 0xa2dafa, -9, 23, 0, 70, 9, 23, 0, 17);
    blade(0xfffaf0, 0, 17, 0, 70, 9, 23);
    blade(gold, -10, 14, 10, 14, 10, 18, -10, 18);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x = Math.cos(a) * impact,
      y = Math.sin(a) * impact;
    const length = i % 2 ? 23 : 47;
    face(0xffae33, [
      0,
      3,
      x * 9 - y * 5,
      3 + y * 9 + x * 5,
      x * length,
      3 + y * length,
      x * 9 + y * 5,
      3 + y * 9 - x * 5,
    ]);
  }
  disc(0xfff9cd, 0, 3, impact * 12, 8);
  return { position: new Float32BufferAttribute(positions, 3), colors };
}
