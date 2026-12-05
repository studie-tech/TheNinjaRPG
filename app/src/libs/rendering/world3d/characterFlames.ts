import type { Material, Object3D } from "three";
import {
  Box3,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  ShaderChunk,
  Sphere,
  Vector3,
} from "three";
import { characterFlameValidator } from "@/validators/characterModel";

const clocks = new WeakMap<Object3D, { value: number }>();

/** Keep equipment flames upright under hand motion, with actor-owned materials and conservative rotated bounds. */
export const configureCharacterFlames = (root: Object3D) => {
  const clock = { value: 0 },
    owned: (() => void)[] = [],
    materials = new Map<Material, Material>();
  try {
    root.traverseVisible((mesh) => {
      if (!(mesh instanceof Mesh)) return;
      const source = mesh.material;
      if (Array.isArray(source) || source.userData.characterFlame === undefined) return;
      const effect = characterFlameValidator.parse(source.userData.characterFlame);
      if (!(source instanceof MeshBasicMaterial) || "isSkinnedMesh" in mesh)
        throw new Error("Character flames require rigid unlit geometry");
      const previous = mesh.geometry,
        geometry = previous.clone(),
        positions = geometry.getAttribute("position"),
        origin = new Vector3(...effect.origin),
        offset = new Vector3(),
        origins = new Float32BufferAttribute(new Float32Array(positions.count * 3), 3),
        shapes = new Float32BufferAttribute(new Float32Array(positions.count * 3), 3);
      let radius = 0;
      for (let i = 0; i < positions.count; i++) {
        origins.setXYZ(i, origin.x, origin.y, origin.z);
        offset.fromBufferAttribute(positions, i).sub(origin);
        shapes.setXYZ(i, offset.x, offset.y, offset.z);
        radius = Math.max(radius, offset.length());
      }
      geometry.setAttribute("characterFlameOrigin", origins);
      geometry.setAttribute("characterFlameShape", shapes);
      geometry.boundingSphere = new Sphere(origin, radius * 1.25);
      geometry.boundingBox = geometry.boundingSphere.getBoundingBox(new Box3());
      let material = materials.get(source);
      if (!material) {
        const derived = source.clone();
        material = derived;
        const before = source.onBeforeCompile,
          key = source.customProgramCacheKey();
        material.onBeforeRender = source.onBeforeRender;
        material.toneMapped = false;
        material.onBeforeCompile = (shader, renderer) => {
          before.call(derived, shader, renderer);
          shader.uniforms.characterFlameSeconds = clock;
          shader.uniforms.characterFlameExtent = { value: effect.height };
          shader.vertexShader = `${vertexDeclarations}\n${shader.vertexShader}`.replace(
            "#include <project_vertex>",
            projection,
          );
          shader.fragmentShader =
            `varying float characterFlameClock, characterFlameHeight;\n${shader.fragmentShader}`.replace(
              "#include <color_fragment>",
              "#include <color_fragment>\ndiffuseColor.rgb *= 2.8 + 0.2 * sin(characterFlameClock * 11.0 + characterFlameHeight * 4.0);",
            );
        };
        material.customProgramCacheKey = () => `${key}/character-flame-v1`;
        materials.set(source, material);
      }
      const cast = mesh.castShadow,
        receive = mesh.receiveShadow;
      mesh.geometry = geometry;
      mesh.material = material;
      mesh.castShadow = mesh.receiveShadow = false;
      owned.push(() => {
        mesh.geometry = previous;
        mesh.material = source;
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        geometry.dispose();
      });
    });
    if (owned.length) clocks.set(root, clock);
  } catch (error) {
    for (const release of owned) release();
    for (const material of materials.values()) material.dispose();
    throw error;
  }
  return () => {
    clocks.delete(root);
    for (const release of owned.splice(0)) release();
    for (const material of materials.values()) material.dispose();
    materials.clear();
  };
};

/** Explicit motion time preserves pauses, reduced motion and backwards seeks without a second clock. */
export const sampleCharacterFlames = (root: Object3D, seconds: number) => {
  const clock = clocks.get(root);
  if (clock) clock.value = Number.isFinite(seconds) ? Math.max(0, seconds) % 128 : 0;
};

const vertexDeclarations = `
  attribute vec3 characterFlameOrigin, characterFlameShape;
  uniform float characterFlameSeconds, characterFlameExtent;
  varying float characterFlameClock, characterFlameHeight;
  #ifdef USE_INSTANCING
    attribute float characterFlameTime;
  #endif
`;

// Project the emitter through the same skin, batch and instance transforms as the shaft.
// Only its offset rises in world space; the original distance preserves character scale.
const projection = `
  vec3 characterFlamePosition = transformed;
  vec4 characterFlameEmitter;
  {
    transformed = characterFlameOrigin;
    ${ShaderChunk.skinning_vertex}
    ${ShaderChunk.project_vertex}
    characterFlameEmitter = mvPosition;
  }
  transformed = characterFlamePosition;
  ${ShaderChunk.project_vertex}
  characterFlameClock = characterFlameSeconds;
  #ifdef USE_INSTANCING
    characterFlameClock = characterFlameTime;
  #endif
  characterFlameHeight = clamp(characterFlameShape.y / characterFlameExtent, 0.0, 1.0);
  float characterFlameScale = length(mvPosition.xyz - characterFlameEmitter.xyz)
    / max(length(characterFlameShape), 0.00001);
  vec3 characterFlameOffset = characterFlameShape;
  characterFlameOffset.x += sin(characterFlameClock * 5.0 + characterFlameHeight * 4.0)
    * 0.07 * characterFlameExtent * characterFlameHeight;
  characterFlameOffset.z += cos(characterFlameClock * 7.0 + characterFlameHeight * 3.0)
    * 0.05 * characterFlameExtent * characterFlameHeight;
  characterFlameOffset.y *= 1.0 + 0.04 * sin(characterFlameClock * 9.0 + characterFlameHeight * 5.0);
  mvPosition.xyz = characterFlameEmitter.xyz + mat3(viewMatrix) * characterFlameOffset * characterFlameScale;
  gl_Position = projectionMatrix * mvPosition;
`;
