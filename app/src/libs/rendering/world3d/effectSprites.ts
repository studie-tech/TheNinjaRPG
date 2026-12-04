import type { Camera, Ray, Texture } from "three";
import {
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Plane,
  PlaneGeometry,
  Quaternion,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
  Ray as WorldRay,
} from "three";
import { isObjectChainVisible } from "@/libs/rendering/visibility";
import { EFFECT_HEX_CORNERS } from "@/libs/rendering/world3d/effectHex";

const TEXTURES_PER_DRAW = 8;

/** Batch depth-sorted effect quads through eight-texture windows while retaining independent poses and picking. */
export const createWorldEffectSprites = () => {
  const container = new Group(),
    sources = new Set<WorldEffectSprite>(),
    parts: Part[] = [],
    visible: WorldEffectSprite[] = [],
    frustum = new Frustum(),
    sphere = new Sphere(),
    view = new Matrix4(),
    inverse = new Matrix4(),
    inverseLayer = new Matrix4(),
    instance = new Matrix4(),
    position = new Vector3(),
    viewPoint = new Vector3(),
    scale = new Vector3(),
    rotation = new Quaternion(),
    cameraRotation = new Quaternion(),
    tilt = new Quaternion(),
    axis = new Vector3(0, 0, 1),
    ray = new WorldRay(),
    point = new Vector3(),
    plane = new Plane(new Vector3(0, 0, 1), 0);
  let disposed = false;
  const makeMesh = (capacity: number, material: EffectMaterial, order: number) => {
    const geometry = new PlaneGeometry(1, 1);
    geometry.setAttribute(
      "effectRect",
      new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
        DynamicDrawUsage,
      ),
    );
    geometry.setAttribute(
      "effectOpacity",
      new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
        DynamicDrawUsage,
      ),
    );
    geometry.setAttribute(
      "effectImage",
      new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
        DynamicDrawUsage,
      ),
    );
    geometry.setAttribute(
      "effectHex",
      new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(
        DynamicDrawUsage,
      ),
    );
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.name = "combat-effect-sprites";
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.receiveShadow = material instanceof MeshStandardMaterial;
    mesh.renderOrder = order;
    mesh.count = 0;
    container.add(mesh);
    return mesh;
  };
  const makeMaterial = (lit: boolean, maps: (Texture | null)[]): EffectMaterial => {
    const material = lit
      ? new MeshStandardMaterial({ roughness: 1, metalness: 0 })
      : new MeshBasicMaterial({ fog: false, toneMapped: false });
    material.transparent = true;
    material.depthWrite = false;
    material.alphaTest = 0.02;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.images = { value: maps };
      const varying = `varying vec2 atlasUv; varying float quadOpacity; varying float imageIndex; varying vec2 quadUv; varying vec2 hexMask;`;
      shader.vertexShader =
        `attribute vec4 effectRect; attribute float effectOpacity; attribute float effectImage; attribute vec2 effectHex; ${varying}\n` +
        shader.vertexShader.replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>\n atlasUv=effectRect.xy+uv*effectRect.zw; quadOpacity=effectOpacity; imageIndex=effectImage; quadUv=uv; hexMask=effectHex;`,
        );
      shader.fragmentShader =
        `uniform sampler2D images[${TEXTURES_PER_DRAW}]; ${varying}\n` +
        shader.fragmentShader.replace(
          "#include <map_fragment>",
          `
            vec4 texel = vec4(0.0);
            ${Array.from({ length: TEXTURES_PER_DRAW }, (_, i) => `${i ? "else " : ""}if(imageIndex < ${i + 0.5}) texel = texture2D(images[${i}],atlasUv);`).join("\n")}
            diffuseColor *= vec4(texel.rgb,texel.a * quadOpacity);
            if(hexMask.x >= 0.0){
              float coverage=1.0;
              ${EFFECT_HEX_CORNERS.map((a, i) => {
                const b = EFFECT_HEX_CORNERS[(i + 1) % 6] ?? a,
                  length = Math.hypot(b[0] - a[0], b[1] - a[1]),
                  nx = -(b[1] - a[1]) / length,
                  ny = (b[0] - a[0]) / length;
                return `float d${i}=dot(vec3(quadUv,1.0),vec3(${nx},${ny},${-nx * a[0] - ny * a[1]})); if(d${i}<0.0)discard; if(hexMask.x>0.0 && mod(floor(hexMask.y/${2 ** i}.0),2.0)>0.5) coverage=min(coverage,smoothstep(0.0,hexMask.x,d${i}));`;
              }).join("\n")}
              diffuseColor.a *= coverage;
            }

      `,
        );
    };
    material.customProgramCacheKey = () => "world-effect-sprites";
    return material;
  };
  const makePart = (index: number, lit: boolean, order: number): Part => {
    const maps: (Texture | null)[] = Array.from(
        { length: TEXTURES_PER_DRAW },
        () => null,
      ),
      material = makeMaterial(lit, maps);
    return {
      mesh: makeMesh(64, material, order + index * 0.000001),
      maps,
      slots: new Map(),
      count: 0,
      capacity: 64,
      lit,
      order,
      materials: new Map([[lit, material]]),
    };
  };
  return {
    container,
    /** A renderless scene node retains familiar transforms; its draw data belongs to the shared batch. */
    create: () => {
      if (disposed) throw new Error("Effect layer is disposed");
      const sprite = Object.assign(new Object3D(), {
        image: undefined as Texture | undefined,
        uv: new Vector4(0, 0, 1, 1),
        opacity: 1,
        billboard: true,
        angle: 0,
        pose: new Matrix4(),
        depth: 0,
        hex: new Vector2(-1, 0),
        lit: false,
        renderOrder: 20,
        priority: 0,
      });
      container.add(sprite);
      sources.add(sprite);
      return {
        sprite,
        dispose: () => {
          sources.delete(sprite);
          sprite.visible = false;
          sprite.image = undefined;
          sprite.removeFromParent();
        },
      };
    },
    /** Rebuild visible instance poses without rasterising or reallocating individual effect objects. */
    draw: (camera: Camera) => {
      if (disposed) return;
      camera.updateWorldMatrix(true, false);
      camera.getWorldQuaternion(cameraRotation);
      container.updateWorldMatrix(true, false);
      inverseLayer.copy(container.matrixWorld).invert();
      frustum.setFromProjectionMatrix(
        view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      visible.length = 0;
      for (const sprite of sources) {
        if (!sprite.image || sprite.opacity <= 0 || !isObjectChainVisible(sprite))
          continue;
        sprite.updateWorldMatrix(true, false);
        sprite.matrixWorld.decompose(position, rotation, scale);
        if (scale.x <= 0 || scale.y <= 0) continue;
        sphere.center.copy(position);
        sphere.radius = Math.hypot(scale.x, scale.y) / 2;
        if (!frustum.intersectsSphere(sphere)) continue;
        if (sprite.billboard)
          rotation
            .copy(cameraRotation)
            .multiply(tilt.setFromAxisAngle(axis, sprite.angle));
        sprite.pose.compose(position, rotation, scale);
        sprite.depth = viewPoint
          .copy(position)
          .applyMatrix4(camera.matrixWorldInverse).z;
        visible.push(sprite);
      }
      visible.sort(
        (a, b) =>
          a.renderOrder - b.renderOrder ||
          Number(b.lit) - Number(a.lit) ||
          a.depth - b.depth ||
          a.priority - b.priority ||
          a.id - b.id,
      );
      for (const part of parts) {
        part.count = 0;
        part.maps.fill(null);
        part.slots.clear();
      }
      let index = 0;
      for (const sprite of visible) {
        const image = sprite.image;
        if (!image) continue;
        let part = parts[index];
        if (
          part &&
          ((part.count > 0 &&
            (part.lit !== sprite.lit || part.order !== sprite.renderOrder)) ||
            (!part.slots.has(image) && part.slots.size === TEXTURES_PER_DRAW))
        )
          part = parts[++index];
        if (!part) {
          part = makePart(index, sprite.lit, sprite.renderOrder);
          parts.push(part);
        }
        part.order = sprite.renderOrder;
        part.mesh.renderOrder = part.order + index * 0.000001;
        if (part.lit !== sprite.lit) {
          let material = part.materials.get(sprite.lit);
          if (!material) {
            material = makeMaterial(sprite.lit, part.maps);
            part.materials.set(sprite.lit, material);
          }
          part.lit = sprite.lit;
          part.mesh.material = material;
          part.mesh.receiveShadow = sprite.lit;
        }
        if (part.count === part.capacity) {
          const previous = part.mesh;
          part.capacity *= 2;
          part.mesh = makeMesh(part.capacity, previous.material, previous.renderOrder);
          part.mesh.instanceMatrix.array.set(previous.instanceMatrix.array);
          for (const key of ["effectRect", "effectOpacity", "effectImage", "effectHex"])
            (
              part.mesh.geometry.getAttribute(key) as InstancedBufferAttribute
            ).array.set(previous.geometry.getAttribute(key).array);
          previous.removeFromParent();
          previous.geometry.dispose();
          previous.dispose();
        }
        let slot = part.slots.get(image);
        if (slot === undefined) {
          slot = part.slots.size;
          part.slots.set(image, slot);
          part.maps[slot] = image;
        }
        part.mesh.setMatrixAt(
          part.count,
          instance.copy(inverseLayer).multiply(sprite.pose),
        );
        const { x, y, z, w } = sprite.uv;
        (
          part.mesh.geometry.getAttribute("effectRect") as InstancedBufferAttribute
        ).setXYZW(part.count, x, y, z, w);
        (
          part.mesh.geometry.getAttribute("effectOpacity") as InstancedBufferAttribute
        ).setX(part.count, sprite.opacity);
        (
          part.mesh.geometry.getAttribute("effectImage") as InstancedBufferAttribute
        ).setX(part.count++, slot);
        (
          part.mesh.geometry.getAttribute("effectHex") as InstancedBufferAttribute
        ).setXY(part.count - 1, sprite.hex.x, sprite.hex.y);
      }
      for (const part of parts) {
        part.mesh.count = part.count;
        if (!part.count) continue;
        part.mesh.instanceMatrix.needsUpdate = true;
        for (const key of ["effectRect", "effectOpacity", "effectImage", "effectHex"])
          (
            part.mesh.geometry.getAttribute(key) as InstancedBufferAttribute
          ).needsUpdate = true;
      }
    },
    /** Pick the same presented, camera-facing planes rather than their unrotated scene nodes. */
    hit: (world: Ray) => {
      let found: WorldEffectSprite | undefined,
        nearest = Infinity;
      for (const sprite of visible) {
        if (!sources.has(sprite) || !isObjectChainVisible(sprite)) continue;
        ray.copy(world).applyMatrix4(inverse.copy(sprite.pose).invert());
        const local = ray.intersectPlane(plane, point);
        if (!local || Math.abs(local.x) > 0.5 || Math.abs(local.y) > 0.5) continue;
        if (sprite.hex.x >= 0 && 2 * Math.abs(local.x) + Math.abs(local.y) > 1)
          continue;
        const distance = local
          .applyMatrix4(sprite.pose)
          .distanceToSquared(world.origin);
        if (distance <= nearest) {
          nearest = distance;
          found = sprite;
        }
      }
      return found;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const part of parts) {
        part.maps.fill(null);
        part.mesh.dispose();
        part.mesh.geometry.dispose();
        for (const material of part.materials.values()) material.dispose();
      }
      for (const source of sources) {
        source.image = undefined;
        source.visible = false;
        source.removeFromParent();
      }
      sources.clear();
      parts.length = visible.length = 0;
      container.clear();
      container.removeFromParent();
    },
  };
};

type Part = {
  mesh: InstancedMesh<PlaneGeometry, EffectMaterial>;
  maps: (Texture | null)[];
  slots: Map<Texture, number>;
  count: number;
  capacity: number;
  lit: boolean;
  order: number;
  materials: Map<boolean, EffectMaterial>;
};
export type WorldEffectSprite = Object3D & {
  image?: Texture;
  uv: Vector4;
  opacity: number;
  billboard: boolean;
  angle: number;
  pose: Matrix4;
  depth: number;
  /** Negative X leaves the quad unmasked; otherwise X is feather width and Y the six outer-edge bits. */
  hex: Vector2;
  /** Ground albedo receives the scene lighting and shadows; magic remains emissive. */
  lit: boolean;
  /** Relative overlay order within one draw pass, independent of the scene's render layers. */
  priority: number;
};

type EffectMaterial = MeshBasicMaterial | MeshStandardMaterial;
