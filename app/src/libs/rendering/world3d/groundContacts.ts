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
export const createGroundContacts = (container: Group, renderOrder = 0) => {
  const shape = new CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const colours = new Float32BufferAttribute(
    new Float32Array(shape.getAttribute("position").count * 4),
    4,
  );
  colours.setXYZW(0, 0.014, 0.01, 0.024, 0.46);
  shape.setAttribute("color", colours);
  const material = new MeshBasicMaterial({
    transparent: true,
    vertexColors: true,
    depthWrite: false,
    toneMapped: false,
  });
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
    foot: (toe: Object3D, foot: Object3D, y: number, scale: number, pixels: number) => {
      tip.setFromMatrixPosition(toe.matrixWorld);
      ankle.setFromMatrixPosition(foot.matrixWorld);
      const yaw = Math.atan2(tip.x - ankle.x, tip.z - ankle.z);
      ankle.lerp(tip, 0.58);
      // The midpoint of a planted ankle and toe joint sits about 8 cm above the sole.
      const lift = (ankle.y - y) / scale;
      const weight =
        MathUtils.smoothstep(pixels, 176, 230) *
        (1 - MathUtils.smoothstep(lift, 0.09, 0.16));
      if (weight <= 0) return;
      transform
        .makeRotationY(yaw)
        .scale(size.set(0.134 * scale * weight, 1, 0.244 * scale * weight))
        .setPosition(ankle.x, y + 0.016, ankle.z);
      mesh.setMatrixAt(mesh.count++, transform);
      // A raised foot can still cast a soft shadow. Only the sole leaves a mark.
      if (lift <= 0.115) return transform;
    },
    finish: () => {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose: () => {
      mesh.removeFromParent();
      mesh.dispose();
      shape.dispose();
      material.dispose();
    },
  };
};
