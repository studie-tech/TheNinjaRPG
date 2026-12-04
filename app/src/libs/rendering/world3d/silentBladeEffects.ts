import alea from "alea";
import {
  type Camera,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { SILENT_BLADE_UNIT } from "@/libs/rendering/world3d/silentBladeCamp";
import { SB_TICK_SECONDS } from "@/libs/silentBlade/content";
import type { SbEvent, SbState } from "@/libs/silentBlade/sim";

const CAPACITY = 384;

/** Pool depth-tested smoke and short impact particles in one GPU pass without an image payload. */
export const createSilentBladeEffects = () => {
  const container = new Group(),
    geometry = new PlaneGeometry(1, 1);
  const alpha = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("puffAlpha", alpha);
  const rings = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("puffRing", rings);
  const material = new ShaderMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `attribute float puffAlpha; attribute float puffRing; varying vec2 at; varying vec3 tint; varying float opacity; varying float ring;
      void main(){at=uv*2.0-1.0; tint=instanceColor; opacity=puffAlpha; ring=puffRing;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec2 at; varying vec3 tint; varying float opacity; varying float ring;
      void main(){float r=length(at); float soft=1.0-smoothstep(0.1,1.0,r*r);
        float edge=(1.0-smoothstep(0.96,1.0,r))*smoothstep(0.90,0.94,r);
        float a=mix(soft,edge,ring)*opacity;
        if(a<0.015)discard;gl_FragColor=vec4(tint,a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new InstancedMesh(geometry, material, CAPACITY);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.setColorAt(0, new Color());
  mesh.instanceColor?.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  mesh.count = 0;
  container.add(mesh);
  const ripples: { x: number; y: number; radius: number; at: number; color: number }[] =
    [];
  const groundRotation = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0, 0),
    -Math.PI / 2,
  );
  const bursts: Particle[] = [],
    rotation = new Quaternion(),
    matrix = new Matrix4(),
    scale = new Vector3(),
    position = new Vector3(),
    color = new Color();
  let serial = 0;
  return {
    container,
    /** Events share the same bounded particle pool; smoke volume itself follows authoritative cloud lifetimes. */
    event: (event: SbEvent, now: number) => {
      if ((event.type === "noise" || event.type === "takedown") && ripples.length < 24)
        ripples.push({
          x: event.x,
          y: event.y,
          at: now,
          radius: event.type === "noise" ? event.radius : 0.9,
          color:
            event.type === "noise" && event.kind === "splash" ? 0x8fd3ff : 0xfff1b8,
        });
      if (
        !("x" in event) ||
        !["takedown", "deflect", "substitute", "pouch", "smoke"].includes(event.type)
      )
        return;
      const random = alea(`camp-event:${serial++}`),
        count = event.type === "smoke" ? 18 : 10;
      for (let i = 0; i < count && bursts.length < 192; i++)
        bursts.push({
          x: event.x,
          y: event.y,
          at: now,
          dx: (random() * 2 - 1) * 1.3,
          dy: (random() * 2 - 1) * 1.3,
          dz: 0.4 + random(),
          size: 0.1 + random() * 0.2,
          color:
            event.type === "pouch"
              ? 0xffd36b
              : event.type === "deflect"
                ? 0xffe6a3
                : 0xc9ccd2,
        });
    },
    update: (
      state: SbState,
      now: number,
      camera: Camera,
      point: (x: number, y: number, above?: number, target?: Vector3) => Vector3,
      reduced: boolean,
    ) => {
      rotation.copy(camera.quaternion);
      let count = 0;
      const puff = (
        at: Vector3,
        size: number,
        tint: number,
        opacity: number,
        ring = false,
      ) => {
        if (count >= CAPACITY) return;
        matrix.compose(at, ring ? groundRotation : rotation, scale.setScalar(size));
        mesh.setMatrixAt(count, matrix);
        color.setHex(tint);
        mesh.setColorAt(count, color);
        alpha.setX(count, opacity);
        rings.setX(count, ring ? 1 : 0);
        count++;
      };
      for (const cloud of state.smokes) {
        const random = alea(`smoke:${cloud.id}`),
          fade = Math.min(1, ((cloud.until - state.tick) * SB_TICK_SECONDS) / 0.8);
        for (let i = 0; i < 9; i++) {
          const x = (random() * 2 - 1) * 0.8,
            y = (random() * 2 - 1) * 0.8,
            phase = random();
          const drift = reduced ? 0 : Math.sin(now / 700 + phase * 6) * 0.15;
          point(
            cloud.x + x * cloud.radius + drift,
            cloud.y + y * cloud.radius * 0.7,
            0.6 + phase * 0.6,
            position,
          );
          puff(position, cloud.radius * (1.9 + phase * 0.6), 0xadb3bf, 0.46 * fade);
        }
      }
      for (let i = bursts.length - 1; i >= 0; i--) {
        const p = bursts[i];
        if (!p) continue;
        const age = (now - p.at) / 1000;
        if (age > 0.7) {
          bursts.splice(i, 1);
          continue;
        }
        const travel = reduced ? 0 : age;
        point(p.x + p.dx * travel, p.y + p.dy * travel, 0.5 + p.dz * travel, position);
        puff(position, p.size * (1 + travel), p.color, (1 - age / 0.7) * 0.8);
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const p = ripples[i];
        if (!p) continue;
        const age = (now - p.at) / 700;
        if (age >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        point(p.x, p.y, 0.035, position);
        // A hearing radius is measured in simulation units, just like collision and vision.
        puff(
          position,
          p.radius * SILENT_BLADE_UNIT * 2 * (reduced ? 1 : Math.max(0.03, age)),
          p.color,
          (1 - age) * 0.85,
          true,
        );
      }
      mesh.count = count;
      mesh.visible = count > 0;
      if (count) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        alpha.needsUpdate = rings.needsUpdate = true;
      }
    },
    dispose: () => {
      bursts.length = ripples.length = 0;
      container.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
};

type Particle = {
  x: number;
  y: number;
  at: number;
  dx: number;
  dy: number;
  dz: number;
  size: number;
  color: number;
};
