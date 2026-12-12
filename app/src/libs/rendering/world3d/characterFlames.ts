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

const clocks = new WeakMap<
  Object3D,
  { seconds: { value: number }; defeat: { value: number } }
>();

/** Keep authored emitters upright under attachment motion, sharing actor-owned materials and playback time. */
export const configureCharacterFlames = (root: Object3D) => {
  const clock = { seconds: { value: 0 }, defeat: { value: 0 } },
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
        positions = previous.getAttribute("position"),
        authoredOrigins = previous.getAttribute("_flame_origin"),
        authoredHeights = previous.getAttribute("_flame_height"),
        origin = new Vector3(...effect.origin),
        offset = new Vector3(),
        emitterBounds = new Box3(),
        origins = new Float32BufferAttribute(new Float32Array(positions.count * 3), 3),
        shapes = new Float32BufferAttribute(new Float32Array(positions.count * 3), 3),
        heights = new Float32BufferAttribute(new Float32Array(positions.count), 1),
        phases = new Float32BufferAttribute(new Float32Array(positions.count), 1);
      if (
        !!authoredOrigins !== !!authoredHeights ||
        (authoredOrigins &&
          (authoredOrigins.itemSize !== 3 ||
            authoredOrigins.count !== positions.count)) ||
        (authoredHeights &&
          (authoredHeights.itemSize !== 1 || authoredHeights.count !== positions.count))
      )
        throw new Error("Flame emitters must label each model vertex.");
      let radius = 0;
      let checkedOrigin: Vector3 | undefined, checkedHeight: number | undefined;
      for (let i = 0; i < positions.count; i++) {
        let height = effect.height;
        if (authoredOrigins && authoredHeights) {
          origin.fromBufferAttribute(authoredOrigins, i);
          height = authoredHeights.getX(i);
          // Authored ribbon vertices share an emitter; validate changes without reallocating its schema input per face.
          if (height !== checkedHeight || !checkedOrigin?.equals(origin)) {
            characterFlameValidator.parse({ origin: origin.toArray(), height });
            checkedOrigin ??= new Vector3();
            checkedOrigin.copy(origin);
            checkedHeight = height;
          }
        }
        origins.setXYZ(i, origin.x, origin.y, origin.z);
        offset.fromBufferAttribute(positions, i).sub(origin);
        if (!Number.isFinite(offset.lengthSq()))
          throw new Error("Flame positions must be finite.");
        shapes.setXYZ(i, offset.x, offset.y, offset.z);
        heights.setX(i, height);
        phases.setX(
          i,
          authoredOrigins ? origin.x * 13 + origin.y * 7 + origin.z * 11 : 0,
        );
        emitterBounds.expandByPoint(origin);
        radius = Math.max(radius, offset.length());
      }
      const geometry = previous.clone();
      geometry.setAttribute("characterFlameOrigin", origins);
      geometry.setAttribute("characterFlameShape", shapes);
      geometry.setAttribute("characterFlameExtent", heights);
      geometry.setAttribute("characterFlamePhase", phases);
      geometry.boundingBox = emitterBounds.expandByScalar(radius * 1.25);
      geometry.boundingSphere = authoredOrigins
        ? geometry.boundingBox.getBoundingSphere(new Sphere())
        : new Sphere(origin, radius * 1.25);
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
          shader.uniforms.characterFlameSeconds = clock.seconds;
          shader.uniforms.characterFlameDefeat = clock.defeat;
          shader.vertexShader =
            `${effect.fadeOnDefeat ? "#define CHARACTER_FLAME_DEFEAT\n" : ""}${vertexDeclarations}\n${shader.vertexShader}`.replace(
              "#include <project_vertex>",
              projection,
            );
          shader.fragmentShader =
            `varying float characterFlameClock, characterFlameHeight;\n${shader.fragmentShader}`.replace(
              "#include <color_fragment>",
              "#include <color_fragment>\ndiffuseColor.rgb *= 2.8 + 0.2 * sin(characterFlameClock * 11.0 + characterFlameHeight * 4.0);",
            );
        };
        material.customProgramCacheKey = () =>
          `${key}/character-flame-v3/${effect.fadeOnDefeat}`;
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

/** Sample motion time and normalized defeat progress so effects respect pauses and backwards seeks without another clock. */
export const sampleCharacterFlames = (
  root: Object3D,
  seconds: number,
  defeatProgress = 0,
) => {
  const clock = clocks.get(root);
  if (clock) {
    clock.seconds.value = Number.isFinite(seconds) ? Math.max(0, seconds) % 128 : 0;
    clock.defeat.value = Number.isFinite(defeatProgress)
      ? Math.max(0, Math.min(1, defeatProgress))
      : 0;
  }
};

const vertexDeclarations = `
  attribute vec3 characterFlameOrigin, characterFlameShape;
  attribute float characterFlameExtent, characterFlamePhase;
  uniform float characterFlameSeconds;
  uniform float characterFlameDefeat;
  varying float characterFlameClock, characterFlameHeight;
  #ifdef USE_INSTANCING
    attribute vec2 characterFlameTime;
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
    characterFlameClock = characterFlameTime.x;
  #endif
  characterFlameClock += characterFlamePhase;
  characterFlameHeight = clamp(characterFlameShape.y / characterFlameExtent, 0.0, 1.0);
  float characterFlameScale = length(mvPosition.xyz - characterFlameEmitter.xyz)
    / max(length(characterFlameShape), 0.00001);
  vec3 characterFlameOffset = characterFlameShape;
  characterFlameOffset.x += sin(characterFlameClock * 5.0 + characterFlameHeight * 4.0)
    * 0.07 * characterFlameExtent * characterFlameHeight;
  characterFlameOffset.z += cos(characterFlameClock * 7.0 + characterFlameHeight * 3.0)
    * 0.05 * characterFlameExtent * characterFlameHeight;
  characterFlameOffset.y *= 1.0 + 0.04 * sin(characterFlameClock * 9.0 + characterFlameHeight * 5.0);
  #ifdef CHARACTER_FLAME_DEFEAT
    float characterFlameFall = characterFlameDefeat;
    #ifdef USE_INSTANCING
      characterFlameFall = characterFlameTime.y;
    #endif
    // Extinguish into each emitter before the fallen pose, without transparency sorting or a new pass.
    characterFlameOffset *= 1.0 - smoothstep(0.15, 0.65, characterFlameFall);
  #endif
  mvPosition.xyz = characterFlameEmitter.xyz + mat3(viewMatrix) * characterFlameOffset * characterFlameScale;
  gl_Position = projectionMatrix * mvPosition;
`;
