import {
  AnimationClip,
  MathUtils,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";

const pitch = new Vector3(1, 0, 0);
const yaw = new Vector3(0, 1, 0);
const roll = new Vector3(0, 0, 1);
const left = new WeakMap<AnimationClip, AnimationClip>();
const right = new WeakMap<AnimationClip, AnimationClip>();
const roundGuards = new WeakMap<AnimationClip, AnimationClip>();

/** Angle the shield away from the armored forearm around its handle. */
export const shieldTilt = (side: 1 | -1) =>
  new Quaternion().setFromAxisAngle(roll, MathUtils.degToRad(-side * 35));

/** Raise the shield across the chest while keeping the other weapon outside its rim. */
export const shieldGuard = (clip: AnimationClip, side: 1 | -1) =>
  guardMotion(clip, side, false);

const guardMotion = (clip: AnimationClip, side: 1 | -1, round: boolean) => {
  const cache = round ? roundGuards : side === 1 ? left : right;
  const casting = round && clip.name === "spellcast";
  const previous = cache.get(clip);
  if (previous) return previous;
  // Compensate for torso yaw and the mounting angle at full extension.
  // The round shield has an upright handle and needs a slight upward tilt.
  const face = new Quaternion()
    .setFromAxisAngle(yaw, (round ? 0.75 : 0.63) - (side * Math.PI) / 2)
    .multiply(
      round ? new Quaternion().setFromAxisAngle(roll, 0.26) : shieldTilt(side).invert(),
    );
  const shoulderYaw = round ? 0.48 : side === 1 ? 0.4 : 0.93;
  // Reduce the off-hand bend to clear the forearm plate. The wrist still
  // compensates for both arm joints to keep the shield facing forward.
  const elbowPitch = side === 1 ? -0.27 : -0.57;
  const tracks = clip.tracks.map((track) => {
    if (!(track instanceof QuaternionKeyframeTrack)) return track;
    const match = /^(arm|elbow|hand)(-?1)\.quaternion$/.exec(track.name);
    if (!match) return track;
    const joint = match[1];
    const guarding = Number(match[2]) === side;
    if (casting && !guarding) return track;
    const adjusted = track.clone();
    const upper = new Quaternion(),
      lower = new Quaternion(),
      rotation = new Quaternion();
    for (const [i, t] of track.times.entries()) {
      const phase = t / clip.duration;
      // Start above the thigh so the lower rim clears the leg during the lift.
      const lift =
        0.36 +
        0.64 * MathUtils.smoothstep(phase, 0, 0.42) -
        0.25 * MathUtils.smoothstep(phase, 0.68, 1);
      if (guarding) {
        // The round rim clears the cuff with a shallower elbow bend. A cast
        // returns to its starting height while a block holds the shield up.
        const reach = casting ? Math.sin(phase * Math.PI) ** 2 : lift;
        upper
          .setFromAxisAngle(yaw, shoulderYaw)
          .multiply(rotation.setFromAxisAngle(roll, side * 0.16))
          .multiply(
            rotation.setFromAxisAngle(
              pitch,
              round ? -0.75 - 0.46 * reach : -0.48 - 0.8 * lift,
            ),
          );
        lower
          .setFromAxisAngle(yaw, side === 1 ? -0.25 : 0.59)
          .multiply(
            rotation.setFromAxisAngle(pitch, round ? -0.26 : elbowPitch - 0.37 * lift),
          );
        if (joint === "arm") rotation.copy(upper);
        else if (joint === "elbow") rotation.copy(lower);
        else rotation.multiplyQuaternions(upper, lower).invert().multiply(face);
      } else if (joint === "arm") {
        rotation
          .setFromAxisAngle(roll, round ? -0.78 : -side * 0.65)
          .multiply(upper.setFromAxisAngle(pitch, 0.24 - 0.06 * lift));
      } else if (joint === "elbow") {
        rotation
          .setFromAxisAngle(yaw, -side * 0.82)
          .multiply(lower.setFromAxisAngle(pitch, -0.4 - 0.12 * lift));
      } else rotation.setFromAxisAngle(yaw, -side * 0.95);
      rotation.normalize().toArray(adjusted.values, i * 4);
    }
    return adjusted;
  });
  const result = new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
  cache.set(clip, result);
  return result;
};

// Local wrist turns keep the fingers on the handle while the rim clears the cuff.
const wristTurn = (x: number, y: number, z: number) => {
  const axis = new Vector3(x, y, z);
  const angle = MathUtils.degToRad(axis.length());
  return new Quaternion().setFromAxisAngle(axis.normalize(), angle);
};
const ready = wristTurn(0, 0, -15);
const roundShieldTurns = new Map([
  ["idle", wristTurn(-20, -15, -10)],
  ["combat", ready],
  ["hurt", wristTurn(-10, -10, -10)],
  ["slash", ready],
  ["thrust", wristTurn(20, 30, -50)],
  ["shoot", wristTurn(0, -15, -15)],
  ["crossbow", wristTurn(0, 0, -40)],
]);
const roundShieldClips = new WeakMap<AnimationClip, AnimationClip>();

/** Fit the off-hand round shield without changing the shared hand animation. */
export const fitRoundShieldMotion = (clip: AnimationClip) => {
  if (clip.name === "block" || clip.name === "spellcast")
    return guardMotion(clip, 1, true);
  const turn = roundShieldTurns.get(clip.name);
  if (!turn) return clip;
  const cached = roundShieldClips.get(clip);
  if (cached) return cached;
  const wrist = clip.tracks.find((track) => track.name === "hand1.quaternion");
  if (!(wrist instanceof QuaternionKeyframeTrack)) return clip;
  const adjusted = wrist.clone();
  const rotation = new Quaternion();
  for (let i = 0; i < wrist.values.length; i += 4) {
    rotation
      .fromArray(wrist.values, i)
      .multiply(turn)
      .normalize()
      .toArray(adjusted.values, i);
  }
  const tracks = clip.tracks.map((track) => (track === wrist ? adjusted : track));
  const result = new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
  roundShieldClips.set(clip, result);
  return result;
};
