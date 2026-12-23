import { Box3, Matrix4, Ray, Vector3 } from "three";

/** Test the finite camera arm in the same frame as the obstacle bounds. */
export const createCameraSightLine = () => {
  const inverse = new Matrix4(),
    ray = new Ray(),
    volume = new Box3(),
    hit = new Vector3();
  let length = 0;
  const crosses = (bounds: Box3, hidden: boolean, padding = 0.5) => {
    // The wider exit margin stops corners flashing at grazing angles.
    volume.copy(bounds).expandByScalar(padding + (hidden ? 0.2 : 0));
    if (volume.containsPoint(ray.origin)) return true;
    if (!ray.intersectBox(volume, hit)) return false;
    // Keep a facade beyond the player visible when facing a doorway.
    return ray.origin.distanceTo(hit) < length - 0.36;
  };
  // Fraction of the arm available before the near plane touches a facade.
  const limit = (bounds: Box3) => {
    if (!length || volume.copy(bounds).expandByScalar(0.12).containsPoint(ray.origin))
      return 1;
    if (!ray.intersectBox(volume, hit)) return 1;
    return Math.min(1, ray.origin.distanceTo(hit) / length);
  };
  const line = { crosses, limit };
  return {
    set: (eye: Vector3, target: Vector3, frame: Matrix4) => {
      inverse.copy(frame).invert();
      ray.origin.copy(eye).applyMatrix4(inverse);
      ray.direction.copy(target).applyMatrix4(inverse).sub(ray.origin);
      length = ray.direction.length();
      ray.direction.normalize();
      return line;
    },
  };
};
