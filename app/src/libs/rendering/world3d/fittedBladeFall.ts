import {
  Euler,
  Matrix4,
  Mesh,
  type Object3D,
  Quaternion,
  type Skeleton,
  Vector3,
} from "three";

/** Release in fighter coordinates. Keep the existing equipment mount so
 * rewind and detail changes use the same mesh ownership as the guard. */
export const bindBladeFall = (
  root: Object3D,
  skeleton: Skeleton,
  clip: "Slash" | "Thrust",
  name: string,
  socket: "RightHand" | "LeftHand" = "RightHand",
  rigidIndices?: () => number | undefined,
  outwardSpeed = 0.82,
  forwardSpeed = 0.47,
) => {
  const sword = clip === "Slash";
  const hand = skeleton.getBoneByName(socket);
  const carried = () =>
    hand?.children.find(
      (node): node is Mesh => node instanceof Mesh && node.name === name,
    );
  const blade = carried();
  if (!hand || !blade) throw new Error("Missing drawn blade");
  blade.updateWorldMatrix(true, false);
  const mount = blade.matrix.clone();
  const position = new Vector3(),
    rotation = new Quaternion(),
    scale = new Vector3();
  const local = new Matrix4()
    .copy(root.matrixWorld)
    .invert()
    .multiply(blade.matrixWorld);
  local.decompose(position, rotation, scale);

  // The blade runs along local X. Rotate about its balance point and land
  // on the nearer flat face, with the thickness of the guard above ground.
  const centre =
    name === "Club" || name === "Axe" ? -0.07 : name === "Sword" ? 0.115 : 0.04;
  const balance = new Vector3(centre * scale.x, 0, 0);
  const offset = balance.clone();
  position.add(offset.applyQuaternion(rotation));
  const normal = new Vector3(0, 0, 1).applyQuaternion(rotation);
  const flat = new Quaternion().setFromEuler(
    new Euler(
      normal.y >= 0 ? -Math.PI / 2 : Math.PI / 2,
      sword ? 2.36 : -0.93,
      0,
      "YXZ",
    ),
  );
  const velocity =
    socket === "LeftHand"
      ? new Vector3(-0.68, 0, 0.75)
      : sword
        ? new Vector3(-outwardSpeed, 0, forwardSpeed)
        : new Vector3(-0.86, 0.59, 0.55);
  const gravity = 9.81;
  // The thinner rim of a reduced blade can land at a slightly different
  // height. Only rescan the visible faces when the geometry changes.
  const flightTime = (geometry: Mesh["geometry"]) => {
    const vertices = geometry.getAttribute("position");
    let floor = 0;
    // A drawn weapon can share its vertex stream with a back strap.
    // Only the faces left on the held mesh can touch the ground.
    const indices = geometry.index;
    const down = normal.y >= 0 ? -scale.z : scale.z;
    // The lash bends onto the floor independently of its handle.
    const count = rigidIndices?.() ?? indices?.count ?? vertices.count;
    for (let i = 0; i < count; i++) {
      floor = Math.max(floor, vertices.getZ(indices ? indices.getX(i) : i) * down);
    }
    return (
      (velocity.y + Math.sqrt(velocity.y ** 2 + 2 * gravity * (position.y - floor))) /
      gravity
    );
  };
  let landingGeometry = blade.geometry.id;
  let flight = flightTime(blade.geometry);
  const point = new Vector3(),
    turn = new Quaternion(),
    transform = new Matrix4();
  let released = false;
  return (elapsed?: number) => {
    if (!elapsed && !released) return;
    const mesh = carried();
    if (!mesh) return;
    released = !!elapsed;
    if (!elapsed) {
      mount.decompose(mesh.position, mesh.quaternion, mesh.scale);
      return;
    }
    if (mesh.geometry.id !== landingGeometry) {
      landingGeometry = mesh.geometry.id;
      flight = flightTime(mesh.geometry);
    }
    const t = Math.min(flight, elapsed);
    turn.slerpQuaternions(rotation, flat, t / flight);
    point
      .copy(position)
      .addScaledVector(velocity, t)
      .sub(offset.copy(balance).applyQuaternion(turn));
    point.y -= (gravity * t * t) / 2;
    hand.updateWorldMatrix(true, false);
    local.copy(hand.matrixWorld).invert().multiply(root.matrixWorld);
    transform
      .compose(point, turn, scale)
      .premultiply(local)
      .decompose(mesh.position, mesh.quaternion, mesh.scale);
  };
};
