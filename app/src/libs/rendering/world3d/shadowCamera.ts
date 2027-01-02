import {
  Box3,
  type Camera,
  type DirectionalLight,
  Frustum,
  Matrix4,
  Ray,
  Vector3,
} from "three";

/** Fit a directional shadow map to visible receivers while retaining every caster along their light rays. */
export const createWorldShadowCamera = () => {
  const frustum = new Frustum(),
    projection = new Matrix4(),
    ray = new Ray();
  const visible = new Box3(),
    depth = new Box3();
  const corners = Array.from({ length: 8 }, () => ({
    world: new Vector3(),
    view: new Vector3(),
  }));
  const edges = corners.flatMap((from, i) =>
    [1, 2, 4]
      .filter((axis) => (i ^ axis) > i)
      .map((axis) => {
        const to = corners[i ^ axis];
        if (!to) throw new Error("Missing shadow-volume corner");
        return { from, to };
      }),
  );
  const hit = new Vector3(),
    direction = new Vector3(),
    local = new Vector3(),
    center = new Vector3();
  const include = (point: Vector3, light: DirectionalLight) =>
    visible.expandByPoint(
      local.copy(point).applyMatrix4(light.shadow.camera.matrixWorldInverse),
    );
  return (camera: Camera, light: DirectionalLight, bounds: Box3, casters?: Frustum) => {
    if (bounds.isEmpty()) return false;
    camera.updateMatrixWorld(true);
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    bounds.getCenter(center);
    direction.copy(light.position).sub(light.target.position).normalize();
    if (!Number.isFinite(direction.lengthSq()) || direction.lengthSq() < 0.5)
      return false;
    // Keep the entire scene in front of the light, including tall terrain and low-angle casters.
    const distance = Math.max(
      1,
      center.dot(direction) + bounds.min.distanceTo(bounds.max) / 2 + 1,
    );
    // A world-fixed light-space origin makes texel snapping stable when actors or the camera move.
    light.target.position.set(0, 0, 0);
    light.position.copy(direction).multiplyScalar(distance);
    light.target.updateMatrixWorld(true);
    light.updateMatrixWorld(true);
    light.shadow.updateMatrices(light);
    visible.makeEmpty();
    depth.makeEmpty();
    for (let i = 0; i < 8; i++) {
      const corner = corners[i];
      if (!corner) continue;
      corner.world.set(
        i & 1 ? bounds.max.x : bounds.min.x,
        i & 2 ? bounds.max.y : bounds.min.y,
        i & 4 ? bounds.max.z : bounds.min.z,
      );
      corner.view.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).unproject(camera);
      depth.expandByPoint(
        local.copy(corner.world).applyMatrix4(light.shadow.camera.matrixWorldInverse),
      );
      if (frustum.containsPoint(corner.world)) include(corner.world, light);
      if (bounds.containsPoint(corner.view)) include(corner.view, light);
    }
    // Every intersection vertex lies on an edge of either convex volume.
    for (const edge of edges) {
      const a = edge.from.world,
        b = edge.to.world;
      let first = 0,
        last = 1;
      for (const plane of frustum.planes) {
        const start = plane.distanceToPoint(a),
          end = plane.distanceToPoint(b);
        if (start < 0 && end < 0) {
          first = 1;
          last = 0;
          break;
        }
        if (start < 0) first = Math.max(first, start / (start - end));
        if (end < 0) last = Math.min(last, start / (start - end));
      }
      if (first <= last) {
        include(hit.copy(a).lerp(b, first), light);
        include(hit.copy(a).lerp(b, last), light);
      }
      for (let reverse = 0; reverse < 2; reverse++) {
        const from = reverse ? edge.to.view : edge.from.view,
          to = reverse ? edge.from.view : edge.to.view;
        ray.origin.copy(from);
        ray.direction.copy(to).sub(from);
        const length = ray.direction.lengthSq();
        if (
          ray.intersectBox(bounds, hit) &&
          hit.distanceToSquared(from) <= length * (1 + 1e-9)
        )
          include(hit, light);
      }
    }
    if (visible.isEmpty()) return false;
    const shadow = light.shadow.camera;
    // Quantized extent and texel-snapped centres keep subpixel camera motion from swimming the map.
    const width =
        Math.ceil(
          ((visible.max.x - visible.min.x + 0.5) / (1 - 6 / light.shadow.mapSize.x)) *
            4,
        ) / 4,
      height =
        Math.ceil(
          ((visible.max.y - visible.min.y + 0.5) / (1 - 6 / light.shadow.mapSize.y)) *
            4,
        ) / 4,
      texelX = width / light.shadow.mapSize.x,
      texelY = height / light.shadow.mapSize.y,
      x = Math.round((visible.min.x + visible.max.x) / (2 * texelX)) * texelX,
      y = Math.round((visible.min.y + visible.max.y) / (2 * texelY)) * texelY;
    shadow.left = x - width / 2;
    shadow.right = x + width / 2;
    shadow.bottom = y - height / 2;
    shadow.top = y + height / 2;
    shadow.near = Math.max(0.01, -depth.max.z - 1);
    shadow.far = Math.max(shadow.near + 1, -depth.min.z + 1);
    shadow.updateProjectionMatrix();
    light.shadow.updateMatrices(light);
    if (casters) {
      // The rectangular shadow map includes corners that cannot shade the view.
      // A ray either moves away from each view plane or approaches it until
      // reaching the lowest receiver. Include normal bias and the PCF footprint.
      const margin = 0.25 + 3 * Math.hypot(texelX, texelY);
      casters.copy(frustum);
      for (const plane of casters.planes) {
        const approach = -plane.normal.dot(direction);
        if (approach > 0 && direction.y <= 0.01) {
          plane.setComponents(0, 0, 0, 1);
          continue;
        }
        const slope = approach > 0 ? approach / direction.y : 0;
        plane.normal.y += slope;
        plane.constant += margin + slope * (margin - bounds.min.y);
      }
    }
    return true;
  };
};
