import { Box3, Matrix4, Ray, Vector3 } from "three";

/** Test the finite camera arm in the same frame as the obstacle bounds. */
export const createCameraSightLine = (padding = 0.12) => {
  const inverse = new Matrix4(),
    ray = new Ray(),
    volume = new Box3(),
    hit = new Vector3();
  return (target: Vector3, eye: Vector3, frame: Matrix4, bounds: Box3) => {
    inverse.copy(frame).invert();
    ray.origin.copy(target).applyMatrix4(inverse);
    ray.direction.copy(eye).applyMatrix4(inverse).sub(ray.origin);
    const length = ray.direction.length();
    ray.direction.normalize();
    // Fraction of the arm available before the near plane touches a facade.
    if (
      !length ||
      volume.copy(bounds).expandByScalar(padding).containsPoint(ray.origin)
    )
      return 1;
    if (!ray.intersectBox(volume, hit)) return 1;
    return Math.min(1, ray.origin.distanceTo(hit) / length);
  };
};
