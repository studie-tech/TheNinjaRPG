import type { Camera } from "three";
import {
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

/** Share one bounded, image-free pass for depth-tested puffs, physical ground rings and camera-facing beam ribbons. */
export const createWorldEffectParticles = (capacity: number) => {
  const container = new Group(),
    geometry = new PlaneGeometry(1, 1),
    alpha = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
      DynamicDrawUsage,
    ),
    modes = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
      DynamicDrawUsage,
    ),
    material = new ShaderMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `attribute float puffAlpha; attribute float puffRing; varying vec2 at; varying vec3 tint; varying float opacity; varying float mode;
        void main(){at=uv*2.0-1.0; tint=instanceColor; opacity=puffAlpha; mode=puffRing;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}`,
      fragmentShader: `varying vec2 at; varying vec3 tint; varying float opacity; varying float mode;
        void main(){float r=length(at); float soft=1.0-smoothstep(0.1,1.0,r*r);
          float edge=(1.0-smoothstep(0.96,1.0,r))*smoothstep(0.90,0.94,r);
          float ribbon=(1.0-smoothstep(0.15,1.0,abs(at.x)))*(1.0-smoothstep(0.90,1.0,abs(at.y)));
          float square=max(abs(at.x),abs(at.y));
          float squareEdge=(1.0-smoothstep(0.98,1.0,square))*smoothstep(0.94,0.96,square);
          float a=(mode>3.5?squareEdge:mode>2.5?1.0:mode>1.5?ribbon:mix(soft,edge,mode))*opacity;
          if(a<0.015)discard;gl_FragColor=vec4(tint,a);
          #include <colorspace_fragment>
        }`,
    }),
    mesh = new InstancedMesh(geometry, material, capacity),
    cameraRotation = new Quaternion(),
    groundRotation = new Quaternion().setFromAxisAngle(
      new Vector3(1, 0, 0),
      -Math.PI / 2,
    ),
    rotation = new Quaternion(),
    matrix = new Matrix4(),
    basis = new Matrix4(),
    scale = new Vector3(),
    position = new Vector3(),
    direction = new Vector3(),
    right = new Vector3(),
    normal = new Vector3(),
    view = new Vector3(),
    color = new Color();
  geometry.setAttribute("puffAlpha", alpha);
  geometry.setAttribute("puffRing", modes);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.setColorAt(0, color);
  mesh.instanceColor?.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  mesh.count = 0;
  container.add(mesh);
  let count = 0,
    disposed = false;
  const write = (
    at: Vector3,
    q: Quaternion,
    size: Vector3,
    tint: number,
    opacity: number,
    mode: number,
  ) => {
    if (disposed || count >= capacity) return;
    mesh.setMatrixAt(count, matrix.compose(at, q, size));
    mesh.setColorAt(count, color.setHex(tint));
    alpha.setX(count, opacity);
    modes.setX(count, mode);
    count++;
  };
  return {
    container,
    begin: (camera: Camera) => {
      count = 0;
      camera.getWorldQuaternion(cameraRotation);
      camera.getWorldDirection(view);
    },
    puff: (at: Vector3, size: number, tint: number, opacity: number, ring = false) =>
      write(
        at,
        ring ? groundRotation : cameraRotation,
        scale.setScalar(size),
        tint,
        opacity,
        ring ? 1 : 0,
      ),
    /** Filled telegraphs lie on the ground just like their outlines, rather than facing the camera. */
    disc: (at: Vector3, size: number, tint: number, opacity: number, edge = true) =>
      write(at, groundRotation, scale.setScalar(size), tint, opacity, edge ? 1 : 0),
    /** Plot outlines use the same depth-tested ground pass without image textures or separate meshes. */
    groundSquare: (at: Vector3, size: number, tint: number, opacity: number) =>
      write(at, groundRotation, scale.setScalar(size), tint, opacity, 4),
    /** A ribbon stays attached to its physical endpoints while turning its broad face toward the camera. */
    beam: (a: Vector3, b: Vector3, width: number, tint: number, opacity: number) => {
      direction.subVectors(b, a);
      const length = direction.length();
      if (!(length > 0)) return;
      direction.divideScalar(length);
      right.crossVectors(view, direction);
      if (right.lengthSq() < 1e-8) right.set(1, 0, 0).applyQuaternion(cameraRotation);
      else right.normalize();
      normal.crossVectors(right, direction).normalize();
      rotation.setFromRotationMatrix(basis.makeBasis(right, direction, normal));
      write(
        position.addVectors(a, b).multiplyScalar(0.5),
        rotation,
        scale.set(width, length, 1),
        tint,
        opacity,
        2,
      );
    },
    /** A charge lane lies flat at its exact world endpoints and width, rather than facing the camera. */
    groundLane: (
      a: Vector3,
      b: Vector3,
      width: number,
      tint: number,
      opacity: number,
    ) => {
      direction.subVectors(b, a);
      direction.y = 0;
      const length = direction.length();
      if (!(length > 0)) return;
      direction.divideScalar(length);
      right.set(-direction.z, 0, direction.x);
      normal.crossVectors(right, direction).normalize();
      rotation.setFromRotationMatrix(basis.makeBasis(right, direction, normal));
      write(
        position.addVectors(a, b).multiplyScalar(0.5),
        rotation,
        scale.set(width, length, 1),
        tint,
        opacity,
        3,
      );
    },
    commit: () => {
      if (disposed) return;
      mesh.count = count;
      mesh.visible = count > 0;
      if (count) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        alpha.needsUpdate = modes.needsUpdate = true;
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      container.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
};
