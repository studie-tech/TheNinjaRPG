import {
  CircleGeometry,
  Float32BufferAttribute,
  type Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  type Object3D,
  Vector3,
} from "three";

/** One batched falloff under the feet keeps actors grounded in shade and at night. */
export const createGroundContacts = (
  container: Group,
  renderOrder = 0,
  waterClock?: { value: number },
) => {
  const shape = new CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const colours = new Float32BufferAttribute(
    new Float32Array(shape.getAttribute("position").count * 4),
    4,
  );
  colours.setXYZW(0, 0.014, 0.01, 0.024, 0.62);
  shape.setAttribute("color", colours);
  const material = new MeshBasicMaterial({
    transparent: true,
    vertexColors: true,
    depthWrite: false,
    toneMapped: false,
  });
  if (waterClock) {
    // The disk lies in XZ. Its unused vertical scale carries the water contact
    // strength above 1, so ordinary shadows and ripples share one instance buffer.
    material.onBeforeCompile = (shader) => {
      shader.uniforms.waterClock = waterClock;
      shader.vertexShader = `uniform float waterClock;
        varying vec4 vSole;
        ${shader.vertexShader}`.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        float phase = fract(waterClock + dot(instanceMatrix[3].xz, vec2(.37,.21)));
        vSole = vec4(position.xz, instanceMatrix[1].y - 1., phase);`,
      );
      shader.fragmentShader = `varying vec4 vSole;
        ${shader.fragmentShader}`.replace(
        "#include <color_fragment>",
        `
        #include <color_fragment>
        if (vSole.z > 0.) {
          // A narrow blue cushion hugs the sole. Two pale crests travel
          // independently of the stance, fading before the disk's edge.
          vec2 p = vSole.xy;
          float d = length(p * vec2(1.34,.83));
          float glow = 1. - smoothstep(.14,.49,d);
          float core = 1. - smoothstep(.15,.295,d);
          float r = length(p);
          float wave = r + .012 * sin(13.*p.x - 6.*p.y + 5.*r);
          float aa = max(.012, fwidth(r));
          vec2 age = fract(vSole.ww + vec2(0.,.5));
          vec2 line = 1. - smoothstep(vec2(.003), vec2(.013 + aa), abs(wave - .21 - .74*age));
          float crest = dot(line, smoothstep(vec2(0.), vec2(.16), age) * (1.-age));
          crest *= .74 + .26 * sin(8.*p.x + 11.*p.y);
          vec3 blue = mix(vec3(.004,.19,1.), vec3(.17,1.,1.), core);
          diffuseColor = vec4(mix(blue, vec3(.67,.98,1.), 1.-glow),
            vSole.z * min(.94, .93*glow + .91*crest));
        }`,
      );
    };
  }
  const transform = new Matrix4();
  const tip = new Vector3(),
    ankle = new Vector3(),
    size = new Vector3();
  const batch = (size: number) => {
    const mesh = new InstancedMesh(shape, material, size);
    mesh.name = "ground-contacts";
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    mesh.count = 0;
    container.add(mesh);
    return mesh;
  };
  let mesh = batch(8);
  const range = { start: 0, count: 0 };
  return {
    begin: (size: number) => {
      if (size > mesh.instanceMatrix.count) {
        mesh.removeFromParent();
        mesh.dispose();
        mesh = batch(2 ** Math.ceil(Math.log2(size)));
      }
      mesh.count = 0;
    },
    add: (x: number, y: number, z: number, scale: number) => {
      transform.makeScale(0.55 * scale, 1, 0.5 * scale).setPosition(x, y + 0.016, z);
      mesh.setMatrixAt(mesh.count++, transform);
    },
    foot: (
      toe: Object3D,
      foot: Object3D,
      y: number,
      scale: number,
      pixels: number,
      water = false,
    ) => {
      tip.setFromMatrixPosition(toe.matrixWorld);
      ankle.setFromMatrixPosition(foot.matrixWorld);
      const yaw = Math.atan2(tip.x - ankle.x, tip.z - ankle.z);
      ankle.lerp(tip, 0.58);
      // The midpoint of a planted ankle and toe joint sits about 8 cm above the sole.
      const lift = (ankle.y - y) / scale;
      // Keep the glow visible when sprint widens the camera, then fade through toe-off.
      const weight =
        (water
          ? MathUtils.smoothstep(pixels, 144, 188)
          : MathUtils.smoothstep(pixels, 176, 230)) *
        (1 - MathUtils.smoothstep(lift, 0.09, water ? 0.26 : 0.16));
      if (weight <= 0) return;
      if (water) size.set(0.56 * scale, 1 + weight, 0.56 * scale);
      else size.set(0.134 * scale * weight, 1, 0.244 * scale * weight);
      transform
        .makeRotationY(yaw)
        .scale(size)
        .setPosition(ankle.x, y + 0.016, ankle.z);
      mesh.setMatrixAt(mesh.count++, transform);
      // A raised foot can still cast a soft shadow. Only the sole leaves a mark.
      if (lift <= 0.115) return transform;
    },
    finish: () => {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        // Reserve room for two soles per actor, but upload only visible contacts.
        const attribute = mesh.instanceMatrix;
        attribute.clearUpdateRanges();
        if (mesh.count < attribute.count) {
          range.count = mesh.count * attribute.itemSize;
          attribute.updateRanges.push(range);
        }
        attribute.needsUpdate = true;
      }
    },
    dispose: () => {
      mesh.removeFromParent();
      mesh.dispose();
      shape.dispose();
      material.dispose();
    },
  };
};
