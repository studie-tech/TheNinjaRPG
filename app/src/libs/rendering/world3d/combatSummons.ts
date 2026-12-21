import type { Camera, Group } from "three";
import { Vector3 } from "three";
import { stillInBattle } from "@/libs/combat/inBattle";
import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";
import { createWorldEffectParticles } from "@/libs/rendering/world3d/effectParticles";

const MAX_SEALS = 8;
const SEAL_MS = 380;

/** A summon opens a seal at its feet. Recall closes it independently of the departing rig. */
export const createCombatSummons = (
  container: Group,
  isVisible: (id: string) => boolean,
) => {
  const seals = new Map<string, Seal>();
  const point = new Vector3();
  let pool: ReturnType<typeof createWorldEffectParticles> | undefined;
  const clear = () => {
    seals.clear();
    if (pool) pool.container.visible = false;
  };
  return {
    clear,
    dispose: () => pool?.dispose(),
    cancel: (id: string) => seals.delete(id),
    cue: (
      user: ReturnedUserState,
      position: Vector3,
      previous: ReturnedBattle,
      next: ReturnedBattle,
      recall: boolean,
    ) => {
      if (!user.isSummon || !user.isOriginal) return;
      // Only newly displayed effects play their arrival artwork on this transition.
      if (
        user.hidden ||
        user.leftBattle ||
        user.transformation ||
        !stillInBattle(user) ||
        seals.size >= MAX_SEALS ||
        next.groundEffects.some(
          (effect) =>
            effect.longitude === user.longitude &&
            effect.latitude === user.latitude &&
            !effect.projectileOnly &&
            (effect.appearAnimation || effect.projectileAnimation) &&
            !previous.groundEffects.some(
              (old) => old.id === effect.id && !old.projectileOnly,
            ),
        )
      )
        return;
      seals.set(user.userId, { position: position.clone(), recall });
    },
    render: (camera: Camera, now: number, low: boolean) => {
      let drawing = false;
      for (const [id, seal] of seals) {
        // Cold media wakes the scene when ready. Do not spend the effect on an empty tile.
        if (!seal.recall && !isVisible(id)) continue;
        seal.start ??= now;
        const t = (now - seal.start) / SEAL_MS;
        if (t >= 1 || t < 0) {
          seals.delete(id);
          continue;
        }
        if (!pool) {
          pool = createWorldEffectParticles(MAX_SEALS * 10);
          pool.container.name = "summon-seals";
          container.add(pool.container);
        }
        if (!drawing) pool.begin(camera);
        drawing = true;
        const { position, recall } = seal;
        const opening = recall ? 1 - t * t : 1 - (1 - t) ** 3;
        const fade = 1 - t * t;
        const radius = 0.32 + opening * 0.88;
        const tint = recall ? 0xffdca0 : 0x94edff;
        point.copy(position);
        point.y += 0.045;
        pool.disc(point, radius * 2, tint, fade * 0.85);
        pool.disc(point, radius * 1.94, tint, fade * 0.28, false);
        const wisps = low ? 3 : 8;
        for (let i = 0; i < wisps; i++) {
          const angle = (i * Math.PI * 2) / wisps + opening * 0.65;
          const distance = radius * (i % 2 ? 0.8 : 0.58);
          point.set(
            position.x + Math.cos(angle) * distance,
            position.y + 0.28 + t * (i % 2 ? 0.74 : 1.12),
            position.z + Math.sin(angle) * distance,
          );
          pool.puff(point, 0.52 + opening * 0.52, i % 2 ? tint : 0xfff8eb, fade * 0.64);
        }
      }
      if (pool) {
        if (drawing) pool.commit();
        pool.container.visible = drawing;
      }
      return drawing;
    },
  };
};

type Seal = { position: Vector3; recall: boolean; start?: number };
