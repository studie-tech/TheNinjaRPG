import type { Material, Object3D } from "three";
import { Group, Matrix4, Mesh, Skeleton, SkinnedMesh } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { batchCharacterMeshes } from "@/libs/rendering/world3d/characterBatch";
import { characterPartGeometry } from "@/libs/rendering/world3d/modelGeometry";

/**
 * Assemble selected outfit pieces on an independent rig. Templates, materials and
 * rigid geometry remain owned by their media leases; decoded skin geometry and
 * the actor's skeleton belong to this instance. Inputs must be in their rest pose.
 */
export const createCharacterModel = (
  template: Object3D,
  pieces: readonly CharacterModelPiece[],
  resolveMaterial: (material: Material) => Material = (material) => material,
) => {
  const root = clone(template);
  root.updateMatrixWorld(true);
  let base: SkinnedMesh | undefined;
  const templateSkins = new Set<Skeleton>();
  root.traverse((object) => {
    if (object instanceof Mesh) object.visible = false;
    if (object instanceof SkinnedMesh) {
      base ??= object;
      templateSkins.add(object.skeleton);
    }
  });
  if (!base) throw new Error("Character model needs a canonical skeleton");
  const bones = base.skeleton.bones;
  const byName = new Map(bones.map((bone) => [bone.name, bone]));
  if (byName.size !== bones.length)
    throw new Error("Character joint names must be unique");
  const inverse = root.matrixWorld.clone().invert();
  const skeleton = new Skeleton(
    bones,
    bones.map((bone) => bone.matrixWorld.clone().premultiply(inverse).invert()),
  );
  // Hidden template meshes never render; only the canonical skeleton needs GPU storage.
  for (const skin of templateSkins) skin.dispose();
  const outfit = new Group();
  root.add(outfit);
  const owned: ReturnType<typeof characterPartGeometry>[] = [];
  let batch: ReturnType<typeof batchCharacterMeshes> | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    batch?.dispose();
    for (const geometry of owned) geometry.dispose();
    skeleton.dispose();
  };
  const materials = (source: Material | Material[]) =>
    Array.isArray(source) ? source.map(resolveMaterial) : resolveMaterial(source);
  try {
    for (const piece of pieces) {
      for (const source of piece.meshes) {
        const geometry = characterPartGeometry(source, piece.root, skeleton);
        owned.push(geometry);
        const mesh = new SkinnedMesh(geometry, materials(source.material));
        outfit.add(mesh);
        mesh.bind(skeleton, new Matrix4());
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      for (const attachment of piece.attachments) {
        const bone = byName.get(attachment.bone);
        if (!bone) throw new Error("Equipment attachment joint is unavailable");
        const socket = attachment.node.clone(true);
        socket.traverse((object) => {
          if (object instanceof SkinnedMesh)
            throw new Error("Rigid equipment cannot contain a separate skin");
          if (!(object instanceof Mesh)) return;
          object.material = materials(object.material);
          object.castShadow = true;
          object.receiveShadow = true;
        });
        bone.add(socket);
      }
    }
    batch = batchCharacterMeshes(outfit);
    return { root, skeleton, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
};

export type CharacterModelPiece = {
  root: Object3D;
  /** Body coverage and equipment selection are resolved before assembly. */
  meshes: readonly SkinnedMesh[];
  /** Each node's transform is expressed relative to its named attachment bone. */
  attachments: readonly { node: Object3D; bone: string }[];
};
