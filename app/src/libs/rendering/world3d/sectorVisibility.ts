import { Box3, type Camera, Frustum, type Group, Matrix4, type Vector3 } from "three";
import { retainSectorShadowBounds } from "@/libs/rendering/world3d/shadowBounds";

/** Sector meshes are rigid. Wind and ice move in shaders and visibility changes only draw buffers. */
export const placeTravelSector = (root: Group, position: Vector3, bounds?: Box3) => {
  if (!bounds) {
    const fresh = root.matrixAutoUpdate;
    root.position.set(0, 0, 0);
    root.updateMatrix();
    root.traverse((part) => {
      if (!part.matrixAutoUpdate) return;
      part.updateMatrix();
      part.matrixAutoUpdate = false;
    });
    // Include all instance cells before any frustum compaction, with room for wind.
    root.updateMatrixWorld(true);
    retainSectorShadowBounds(root);
    bounds = new Box3().setFromObject(root).expandByScalar(1);
    // Only recentering or a forced ancestor update can move a frozen sector.
    if (fresh) {
      const update = root.updateMatrixWorld;
      root.updateMatrixWorld = (force) => {
        if (force || root.matrixWorldNeedsUpdate) update.call(root, force);
      };
    }
  }
  if (!root.position.equals(position)) {
    root.position.copy(position);
    root.updateMatrix();
    root.updateMatrixWorld();
  }
  return bounds;
};

/** A colour pass may also need off-screen casters. The ice mirror reuses the fitted shadow map. */
export const createSectorVisibility = () => {
  const view = new Frustum(),
    light = new Frustum(),
    world = new Box3();
  const projection = new Matrix4(),
    hidden: Group[] = [];
  let shadows = false;
  const restore = () => {
    for (const root of hidden) root.visible = true;
    hidden.length = 0;
  };
  const fit = (frustum: Frustum, camera: Camera) =>
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  return {
    restore,
    begin: (camera: Camera, shadow?: Camera) => {
      restore();
      fit(view, camera);
      shadows = !!shadow && camera.userData.worldReflection !== true;
      if (shadows && shadow) fit(light, shadow);
    },
    include: (root: Group, bounds: Box3) => {
      if (!root.visible) return false;
      if (bounds.isEmpty()) return true;
      world.copy(bounds).translate(root.position);
      if (view.intersectsBox(world) || (shadows && light.intersectsBox(world)))
        return true;
      hidden.push(root);
      root.visible = false;
      return false;
    },
  };
};
