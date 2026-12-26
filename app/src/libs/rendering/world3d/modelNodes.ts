import type { Object3D } from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";

/** Resolve published part identities through original glTF names; loader-safe animation names may differ. */
export const characterModelNodes = (model: GLTF) => {
  const nodes = new Map<string, Object3D>();
  model.scene.traverse((node) => {
    const index = model.parser.associations.get(node)?.nodes;
    if (index !== undefined) nodes.set(model.parser.json.nodes[index].name, node);
  });
  return nodes;
};
