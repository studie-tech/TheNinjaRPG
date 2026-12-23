import alea from "alea";
import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";

/** Tapered streaks in clip space. Only the screen edges need shading, even on direct-render devices. */
export const createSprintLines = () => {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, -1, 0, 1, 1, 0]), 3),
  );
  const random = alea("travel-sprint");
  const count = 128;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const angle = ((i + random()) * 2 * Math.PI) / count;
    const x = Math.cos(angle),
      y = Math.sin(angle);
    const edge = Math.max(Math.abs(x), Math.abs(y));
    seeds.set([x / edge, y / edge, random(), random()], i * 4);
  }
  geometry.setAttribute("seed", new InstancedBufferAttribute(seeds, 4));
  const time = { value: 0 },
    strength = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { time, strength },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      attribute vec4 seed;
      uniform float time, strength;
      varying float opacity, across;
      void main() {
        across = position.y;
        float t = fract(seed.z + time * (1.7 + seed.w));
        float r = 0.52 + 0.50 * t + position.x * (0.13 + seed.w * 0.24);
        vec2 side = vec2(-seed.y, seed.x) * (0.004 + seed.w * seed.w * 0.013);
        gl_Position = vec4(seed.xy * r + side * position.y, 0., 1.);
        opacity = strength * smoothstep(0., 0.3, t) * position.x * (0.42 + 0.48 * seed.z);
      }
    `,
    fragmentShader: `
      varying float opacity, across;
      void main() {
        gl_FragColor = vec4(0.78, 0.92, 1., opacity * (1. - smoothstep(0.04, 0.85, abs(across))));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "sprint-lines";
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 90;
  let intensity = 0;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    strength.value = camera.userData.worldReflection ? 0 : intensity;
  };
  return {
    mesh,
    update: (now: number, amount: number) => {
      mesh.visible = amount > 0;
      intensity = amount;
      time.value = now / 1000;
    },
    dispose: () => {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
};
