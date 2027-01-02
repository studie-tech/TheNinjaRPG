import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";

/** Fallback build-up for a form without an authored arrival clip. */
export const TRANSFORMATION_CLIP_MS = 2200;
const FLASH_MS = 520;
const BANNER_POP_MS = 220;

/** Every tier is a bigger event than the last; the top one breaks the field open. */
export const TRANSFORMATION_TIERS: Record<number, TransformationTier> = {
  1: { rings: 1, arcs: 5, sparks: 36, hold: 1300, dim: 0.5, shake: 0.05 },
  2: { rings: 2, arcs: 8, sparks: 54, hold: 1450, dim: 0.6, shake: 0.09 },
  3: { rings: 3, arcs: 11, sparks: 76, hold: 1600, dim: 0.7, shake: 0.14 },
  4: {
    rings: 5,
    arcs: 18,
    sparks: 120,
    hold: 2600,
    dim: 0.82,
    shake: 0.24,
    wild: true,
  },
};

/** The fighter that has just arrived by transformation between two shown battles. */
export const findTransformation = (
  previous: ReturnedBattle,
  next: ReturnedBattle,
): ReturnedUserState | undefined =>
  previous.id !== next.id
    ? undefined
    : next.usersState.find(
        (user) =>
          user.transformation &&
          TRANSFORMATION_TIERS[user.transformation.tier] &&
          !previous.usersState.some((row) => row.userId === user.userId),
      );

/** Scene-time strengths of each layer, from the clip's start to the end of the banner. */
export const transformationEnvelope = (
  elapsed: number,
  clipMs: number,
  stage: Pick<TransformationTier, "hold" | "dim" | "shake">,
) => {
  const charge = Math.min(1, Math.max(0, elapsed / clipMs));
  const after = elapsed - clipMs;
  const total = clipMs + stage.hold;
  const fade = after > 0 ? Math.max(0, 1 - after / stage.hold) : 1;
  return {
    charge,
    burst: after >= 0,
    /** 0 to 1 through the burst's expansion. */
    burstProgress: after >= 0 ? Math.min(1, after / stage.hold) : 0,
    dim: stage.dim * Math.min(1, elapsed / 400) * fade,
    flash: after >= 0 && after < FLASH_MS ? (1 - after / FLASH_MS) ** 2 : 0,
    banner:
      after < 0
        ? 0
        : Math.min(1, after / BANNER_POP_MS) *
          Math.min(1, (1 - after / stage.hold) * 4),
    shake: stage.shake * (after < 0 ? charge ** 2 : Math.max(0, 1 - after / 700) * 1.6),
    finished: elapsed >= total,
  };
};

export type TransformationTier = {
  rings: number;
  arcs: number;
  sparks: number;
  /** Milliseconds from the burst until the field returns to the fight. */
  hold: number;
  dim: number;
  shake: number;
  wild?: boolean;
};
