import { type Camera, type Object3D, Vector3 } from "three";
import { createWorldEffectParticles } from "@/libs/rendering/world3d/effectParticles";
import type { NpcWalk } from "@/libs/sector-map/world-types";

export const smokeLifetime = 920;

type Cast = NonNullable<NpcWalk["smokeCast"]>;

/** Sample a single throw by scene time. A slow frame can skip a phase without delaying the hit. */
export const createSmokeCast = (
  cue: Cast,
  target: { x: number; y: number; z: number },
) => {
  const particles = createWorldEffectParticles(64);
  const ground = new Vector3(target.x, target.y + 0.06, target.z);
  const launch = new Vector3(),
    head = new Vector3(),
    a = new Vector3(),
    b = new Vector3();
  const arc = (v: Vector3, t: number) => {
    v.lerpVectors(launch, ground, t);
    v.y += 1.65 * t * (1 - t);
    return v;
  };
  let hand: Object3D | undefined;
  let released = false;
  const core = (size: number) => {
    particles.puff(head, size * 3, 0x7725ff, 0.52);
    particles.puff(head, size * 1.65, 0xbf89ff, 0.95);
    particles.puff(head, size, 0xfffaff, 1);
  };
  return {
    cue,
    container: particles.container,
    dispose: particles.dispose,
    draw: (clock: number, camera: Camera, actor: Object3D) => {
      const elapsed = clock - cue.impactAt;
      particles.begin(camera);
      if (elapsed < 0) {
        if (!released) {
          hand ??= actor.getObjectByName("RightHand");
          if (hand) hand.getWorldPosition(launch);
          else actor.getWorldPosition(launch).y += 1.2;
          released = clock >= cue.releaseAt;
        }
        if (!released) {
          const t = (clock - cue.startAt) / (cue.releaseAt - cue.startAt);
          head.copy(launch);
          // Sparks spiral into the palm as the arm draws back.
          for (let i = 0; i < 12; i++) {
            const angle = i * 2.4 + t * 5;
            const r = (1 - ((i / 12 + t) % 1)) * 0.52;
            a.set(Math.cos(angle), Math.sin(angle), Math.sin(i * 5))
              .multiplyScalar(r)
              .add(head);
            b.lerpVectors(a, head, 0.36);
            particles.beam(a, b, 0.035, 0xedcaff, t);
          }
          core(0.28 * Math.sqrt(t));
        } else {
          const t = (clock - cue.releaseAt) / (cue.impactAt - cue.releaseAt);
          arc(head, t);
          // Keep the curved trail in world space while the camera pans.
          a.copy(head);
          for (let i = 1; i <= 8; i++) {
            arc(b, t * (1 - i / 8));
            const width = 1 - i / 10;
            particles.beam(a, b, 0.42 * width, 0x7d36ff, 0.86);
            particles.beam(a, b, 0.11 * width, 0xffdbff, 1);
            particles.puff(b, 0.36 * width, 0xbe75ff, width);
            a.copy(b);
          }
          core(0.24);
        }
      } else {
        const t = elapsed / smokeLifetime;
        const burst = 1 - (1 - t) ** 4;
        particles.disc(ground, 3.6 * burst, 0xc499ff, (1 - t) ** 2);
        particles.disc(ground, 2.5 * burst, 0x8538ef, 0.65 * (1 - t), false);
        // Curl outwards to leave a clear silhouette as the double becomes attackable.
        for (let i = 0; i < 18; i++) {
          const angle = i * 2.4 + t;
          const radius = burst * (0.32 + (i % 5) * 0.16) + t * 0.5;
          a.set(
            Math.cos(angle) * radius,
            (i % 4) * 0.14 * burst + t * t,
            Math.sin(angle) * radius,
          ).add(ground);
          particles.puff(
            a,
            (0.45 + burst) * (1 - t * 0.5),
            i % 3 ? 0x2a154e : 0x9553ce,
            (1 - t) * 0.92,
          );
          b.subVectors(a, ground).multiplyScalar(1.7);
          b.y += burst * (0.2 + (i % 6) * 0.32);
          b.add(ground);
          a.lerpVectors(b, ground, 0.46 * (1 - t) ** 3);
          particles.beam(a, b, 0.052, 0xffdcff, 1 - t);
          particles.puff(b, 0.095, 0xe9aaff, 1 - t);
        }
        head.copy(ground).y += 0.36;
        core(1.12 * (1 - burst));
      }
      particles.commit();
    },
  };
};
