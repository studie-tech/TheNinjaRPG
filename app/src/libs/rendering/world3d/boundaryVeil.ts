import type { Grid } from "honeycomb-grid";
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Line3,
  MathUtils,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import type { AreaEdge, TravelSnapshot } from "@/libs/rendering/scenes/travel";
import { worldGroundEdges } from "@/libs/rendering/world3d/terrain";
import { type SectorFooting, WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";
import { polarDirection } from "@/libs/sector-map/world-grid";

/** The world horizon and local walking perimeters share one band of light. */
export const createBoundaryVeil = (
  groundPoint: (
    sector: number,
    col: number,
    row: number,
  ) => { x: number; y: number; z: number } | null,
  onAreaEdgeChange?: (edge: AreaEdge) => void,
) => {
  const pitch = Math.sqrt(3) * WORLD_HEX_RADIUS;
  const time = { value: 0 },
    strength = { value: 0 },
    pulse = { value: 0 };
  const horizon = new PlaneGeometry(36, 8);
  const local = { value: false };
  const player = new Vector3();
  const closest = new Vector3();
  let border: ReturnType<typeof areaBorder> | undefined;
  let level: AreaEdge = "clear";
  let contact = -Infinity;
  const warn = (value: AreaEdge) => {
    if (level === value) return;
    level = value;
    onAreaEdgeChange?.(value);
  };
  const material = new ShaderMaterial({
    uniforms: { time, strength, pulse, local, player: { value: player } },
    transparent: true,
    // At a bend the adjacent side may face away even when the player is inside.
    side: DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      uniform bool local;
      uniform vec3 player;
      varying vec2 p;
      varying float along, flow, forward;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.);
        // Each two-metre side carries one seal. Distance keeps only the
        // nearby section lit, even when the whole play area is on screen.
        if (local) {
          p = vec2(distance(position.xz, player.xz) * 2.4, uv.y);
          along = uv.x;
          // Sample waves in continuous ground coordinates across segment joins.
          flow = dot(position.xz, vec2(.82, .56));
          forward = (viewMatrix * vec4(player.x - position.x, 0., player.z - position.z, 0.)).z;
        } else {
          p = position.xy + vec2(0., 2.);
          along = flow = world.x;
          forward = 0.;
        }
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform float time, strength, pulse;
      uniform bool local;
      varying vec2 p;
      varying float along, flow, forward;
      void main() {
        float fade = strength * (1. - smoothstep(5., 17., abs(p.x)));
        // Looking back toward the objective must leave the character unobscured.
        if (local) fade *= smoothstep(-1.6, -.2, forward);
        else if (!gl_FrontFacing) discard;
        if (fade <= 0.) discard;
        float wave = sin(flow * .86 + time) * .065 + sin(flow * 2.1 - time) * .035;
        float h = p.y - .28 - wave;
        float glow = exp(-abs(h) * 4.);
        float thread = 1. - smoothstep(.008, .016 + fwidth(h), abs(h));
        float x = abs(mod(along + 1.2, 2.4) - 1.2);
        float diamond = abs(x + abs(h)*.72 - .128);
        float seal = 1. - smoothstep(.009, .015 + fwidth(diamond), diamond);
        float stream = sin(flow * 4. + wave * 6.) * .5 + .5;
        float mist = exp(-abs(h) * (1.6 - .7 * stream)) * (.16 + .26 * stream);
        float seed = fract(sin(floor(flow * 4.)) * 713.73);
        float rise = fract(time * (.15 + seed * .23) + seed) * 3.;
        vec2 mote = vec2((fract(flow * 4.) - .5) * .25, h - rise);
        float spark = (1. - smoothstep(.004, .022, abs(mote.x) + abs(mote.y)*.45)) * (1. - rise/3.);
        float flare = pulse * exp(-abs(h - (1. - pulse) * 1.6) * 6.);
        float gold = max(seal, thread * smoothstep(.09,.16,x)) + glow * .32 + spark;
        vec3 colour = mix(vec3(.12,.67,1.), vec3(1.,.72,.27), min(1.,gold + glow));
        gl_FragColor = vec4(colour + vec3(.42,.37,.22) * gold,
            fade * min(1., mist + gold + flare * .65) * smoothstep(-1.6,-.18,h));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new Mesh<BufferGeometry, ShaderMaterial>(horizon, material);
  mesh.name = "boundary-veil";
  mesh.visible = false;
  mesh.renderOrder = 5;
  const show = (now: number, hit: number, reduced: boolean, opacity: number) => {
    mesh.visible = true;
    time.value = reduced ? 0 : now * 0.001;
    strength.value = opacity;
    pulse.value = reduced ? 0 : 1 - MathUtils.smoothstep(now - hit, 0, 800);
    return pulse.value > 0;
  };
  return {
    mesh,
    /** Keep presenting frames only while the impact ripple is active. */
    update(
      foot: SectorFooting | undefined,
      height: number,
      now: number,
      hit: number,
      reduced: boolean,
      area?: TravelSnapshot["walkArea"],
      model?: { grid: Grid<TerrainHex>; container: { position: Vector3 } },
      supportY?: number,
    ): boolean {
      mesh.visible = false;
      if (
        border &&
        (border.area !== area ||
          border.grid !== model?.grid ||
          border.sector !== foot?.sector)
      ) {
        border.geometry.dispose();
        border = undefined;
        mesh.geometry = horizon;
        local.value = false;
        warn("clear");
        contact = -Infinity;
      }
      if (!foot || !height) return false;
      if (area && model) {
        border ??= areaBorder(model.grid, foot.sector, area);
        const origin = model.container.position;
        const tile = groundPoint(foot.sector, foot.col, foot.row);
        if (!tile) return false;
        const x = tile.x + foot.x - origin.x,
          z = tile.z + foot.z - origin.z;
        if (border.gap === undefined || player.x !== x || player.z !== z) {
          player.set(x, 0, z);
          let distanceSq = Infinity;
          for (const side of border.sides) {
            side.closestPointToPoint(player, true, closest);
            distanceSq = Math.min(distanceSq, closest.distanceToSquared(player));
          }
          border.gap = Math.sqrt(distanceSq);
          // Separate entry and exit thresholds avoid flicker when skirting the edge.
          if (border.gap < (level === "limit" ? 0.75 : 0.35)) {
            if (level !== "limit") contact = now;
            warn("limit");
          } else warn(border.gap < (level === "clear" ? 3 : 4) ? "near" : "clear");
        }
        if (border.gap > 8) return false;
        local.value = true;
        mesh.geometry = border.geometry;
        mesh.position.copy(origin);
        // Keep the band above a climbed wall or roof, independent of the jump arc.
        if (supportY !== undefined) mesh.position.y += Math.max(0, supportY - tile.y);
        mesh.rotation.y = 0;
        return show(now, contact, reduced, 1);
      }
      const pole = polarDirection(foot.sector);
      if (!pole) return false;
      const rows = pole > 0 ? height - 1 - foot.row : foot.row;
      // The outermost half-hex alternates with column parity. Keep the
      // light in a straight line just beyond the longest playable tooth.
      const stagger = (foot.col & 1) === (pole > 0 ? 1 : 0) ? 0 : 0.5;
      const gap = (rows + stagger + 0.5) * pitch + pole * foot.z;
      if (gap > 10) return false;
      const edge = groundPoint(foot.sector, foot.col, pole > 0 ? height - 1 : 0);
      if (!edge) return false;
      mesh.position.set(
        edge.x + foot.x,
        Math.max(0, edge.y) + 2,
        edge.z - pole * ((stagger + 0.5) * pitch + 0.35),
      );
      mesh.rotation.y = pole > 0 ? 0 : Math.PI;
      return show(now, hit, reduced, 1 - MathUtils.smoothstep(gap, 2, 10));
    },
    dispose() {
      mesh.removeFromParent();
      border?.geometry.dispose();
      horizon.dispose();
      material.dispose();
    },
  };
};

/** Build the exposed sides once per play area, using the same winding and terraces as combat. */
const areaBorder = (
  grid: Grid<TerrainHex>,
  sector: number,
  area: NonNullable<TravelSnapshot["walkArea"]>,
) => {
  const cells = [...grid]
    .filter((tile) => area({ sector, col: tile.col, row: tile.row }))
    .map((tile) => ({ tile }));
  const positions: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const sides: Line3[] = [];
  for (const { points } of worldGroundEdges(cells, true)) {
    const [x, y, z, bx, , bz] = points;
    sides.push(new Line3(new Vector3(x, 0, z), new Vector3(bx, 0, bz)));
    const i = positions.length / 3;
    positions.push(x, y - 2, z, x, y + 6, z);
    positions.push(bx, y - 2, bz, bx, y + 6, bz);
    uv.push(-1.2, -2, -1.2, 6, 1.2, -2, 1.2, 6);
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  const geometry = new BufferGeometry()
    .setIndex(indices)
    .setAttribute("position", new Float32BufferAttribute(positions, 3))
    .setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return { grid, sector, area, geometry, sides, gap: undefined as number | undefined };
};
