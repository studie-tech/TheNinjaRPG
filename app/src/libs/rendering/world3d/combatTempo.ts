import type { CharacterAnimationName } from "@/validators/characterSprites";

// Presentation budgets in milliseconds. Preserve short clips and give larger
// motions enough time for the draw, hand signs or weight transfer to read.
const maxDurationMs: Partial<Record<CharacterAnimationName, number>> = {
  punch: 460,
  slash: 720,
  thrust: 580,
  throw: 610,
  shoot: 660,
  crossbow: 420,
  spellcast: 860,
  block: 580,
  hurt: 520,
  die: 1180,
};

/** Limit the battlefield clock without changing the source clips shared with other scenes. */
export const combatDuration = (animation: CharacterAnimationName, clipMs: number) =>
  Math.min(clipMs, maxDurationMs[animation] ?? clipMs);

/** Sample the lunge and skeleton together. Accelerate into the measured contact,
 * hold melee extension for two frames at 60 Hz, then snap back into guard. */
export const combatPoseTime = (
  timing: { durationMs: number; clipMs: number; impact?: number },
  elapsedMs: number,
  melee: boolean,
) => {
  const { durationMs, clipMs, impact } = timing;
  if (!durationMs) return 0;
  if (!impact || impact >= 1) return elapsedMs * (clipMs / durationMs);
  const contact = durationMs * impact;
  const strike = clipMs * impact;
  if (elapsedMs < contact) {
    const t = elapsedMs / contact;
    return strike * t * (0.55 + 0.45 * t);
  }
  const recovery = durationMs - contact;
  const hold = melee ? Math.min(34, recovery * 0.2) : 0;
  const t = Math.max(0, elapsedMs - contact - hold) / (recovery - hold);
  return strike + (clipMs - strike) * t * (1.45 - 0.45 * t);
};
