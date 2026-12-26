import { MathUtils, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { type SectorFooting, WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";
import { polarDirection } from "@/libs/sector-map/world-grid";

/** A one-sided band of light on the polar horizon. Seen from the other side
 * the camera looks back into the world without a veil across the player. */
export const createPolarVeil = (
  groundPoint: (
    sector: number,
    col: number,
    row: number,
  ) => { x: number; y: number; z: number } | null,
) => {
  const pitch = Math.sqrt(3) * WORLD_HEX_RADIUS;
  const time = { value: 0 },
    strength = { value: 0 },
    pulse = { value: 0 };
  const geometry = new PlaneGeometry(36, 8);
  const material = new ShaderMaterial({
    uniforms: { time, strength, pulse },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec2 p;
      varying float along;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.);
        p = position.xy + vec2(0., 2.);
        along = world.x;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform float time, strength, pulse;
      varying vec2 p;
      varying float along;
      void main() {
        float fade = strength * (1. - smoothstep(5., 17., abs(p.x)));
        float wave = sin(along * .86 + time) * .065 + sin(along * 2.1 - time) * .035;
        float h = p.y - .28 - wave;
        float glow = exp(-abs(h) * 4.);
        float thread = 1. - smoothstep(.008, .016 + fwidth(h), abs(h));
        float x = abs(mod(along + 1.2, 2.4) - 1.2);
        float diamond = abs(x + abs(h)*.72 - .128);
        float seal = 1. - smoothstep(.009, .015 + fwidth(diamond), diamond);
        float stream = sin(along * 4. + wave * 6.) * .5 + .5;
        float mist = exp(-abs(h) * (1.6 - .7 * stream)) * (.16 + .26 * stream);
        float seed = fract(sin(floor(along * 4.)) * 713.73);
        float rise = fract(time * (.15 + seed * .23) + seed) * 3.;
        vec2 mote = vec2((fract(along * 4.) - .5) * .25, h - rise);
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
  const mesh = new Mesh(geometry, material);
  mesh.name = "polar-veil";
  mesh.visible = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    update(
      foot: SectorFooting | undefined,
      height: number,
      now: number,
      hit: number,
      reduced: boolean,
    ) {
      mesh.visible = false;
      if (!foot || !height) return;
      const pole = polarDirection(foot.sector);
      if (!pole) return;
      const rows = pole > 0 ? height - 1 - foot.row : foot.row;
      // The outermost half-hex alternates with column parity. Keep the
      // light in a straight line just beyond the longest playable tooth.
      const stagger = (foot.col & 1) === (pole > 0 ? 1 : 0) ? 0 : 0.5;
      const gap = (rows + stagger + 0.5) * pitch + pole * foot.z;
      if (gap > 10) return;
      const edge = groundPoint(foot.sector, foot.col, pole > 0 ? height - 1 : 0);
      if (!edge) return;
      mesh.visible = true;
      mesh.position.set(
        edge.x + foot.x,
        Math.max(0, edge.y) + 2,
        edge.z - pole * ((stagger + 0.5) * pitch + 0.35),
      );
      mesh.rotation.y = pole > 0 ? 0 : Math.PI;
      time.value = reduced ? 0 : now * 0.001;
      strength.value = 1 - MathUtils.smoothstep(gap, 2, 10);
      pulse.value = reduced ? 0 : 1 - MathUtils.smoothstep(now - hit, 0, 800);
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
};
