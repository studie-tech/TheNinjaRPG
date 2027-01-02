import { TD_TICK_SECONDS } from "@/libs/towerDefense/balance";
import { type TdEnemy, type TdState, tdEnemyStep } from "@/libs/towerDefense/sim";

export const ARCHER_ENTRY = 0.28;
export const ARCHER_RELEASE = 31 / 30 + 0.125;
export const ARCHER_PERIOD = 52 / 30;
const draw = ARCHER_ENTRY + ARCHER_RELEASE;
const leadTicks = Math.ceil(draw / TD_TICK_SECONDS);

type Field = Pick<TdState, "tick" | "hero" | "tsukuyomiUntil">;
type Pose = { animation: "walk" | "combat" | "draw" | "shoot"; seconds: number };

/** A movement tick cannot fire, even for the last fraction of a step.
 * Match the simulation's rounding at the stopping radius. */
const releaseTick = ({ hero, tick }: Field, enemy: TdEnemy, drawing: boolean) => {
  let x = enemy.x,
    y = enemy.y,
    stride = 0;
  // A chill applied mid-draw can prolong the remaining approach.
  const end = tick + (drawing ? 2 : 1) * leadTicks;
  for (let at = tick + 1; at <= end; at++) {
    const dx = hero.x - x,
      dy = hero.y - y,
      distance = Math.sqrt(dx * dx + dy * dy);
    if (distance <= enemy.stop) return Math.max(at, enemy.attackReadyAt);
    if (at === tick + 1 || at === enemy.chillUntil || at === enemy.dashUntil)
      stride = tdEnemyStep(enemy, at);
    const step = Math.min(distance - enemy.stop, stride);
    x += (dx / distance) * step;
    y += (dy / distance) * step;
  }
  return Infinity;
};

// Absorb short cooldowns in the middle of the reload, keeping authored
// speed at release. A longer approach can simply slow the remaining draw.
const advance = (seconds: number, duration: number, remaining: number) => {
  if (remaining <= duration) return remaining * (seconds / duration);
  const edge = Math.min(0.09, duration / 10);
  const u = Math.max(0, Math.min(1, (seconds - edge) / (duration - 2 * edge)));
  return seconds + (remaining - duration) * u * u * (3 - 2 * u);
};

/** One per live archer. The returned pose is reused. Only an observed
 * attack can release the arrow, including on the first tick after thaw. */
export const createArcherClock = () => {
  const pose: Pose = { animation: "combat", seconds: 0 };
  let at: number | undefined,
    seen = -Infinity,
    lastDx = NaN,
    lastDy = NaN,
    next = Infinity,
    start = 0,
    from = 0,
    elapsed = 0,
    target = draw;
  return (
    state: Field,
    enemy: TdEnemy,
    frameTick: number,
    impact: boolean,
    reduced: boolean,
    walkSeconds?: number,
  ) => {
    const now = Math.max(frameTick, at ?? state.tick);
    if (impact) {
      target = ARCHER_PERIOD;
      elapsed = 0;
      next = Infinity;
      seen = -Infinity;
    } else if (
      state.tick < Math.max(state.tsukuyomiUntil, enemy.frozenUntil, enemy.stunUntil)
    ) {
      // Hold the submitted sample. On thaw, fit only the unplayed
      // part of the motion into the time left on the actual cooldown.
      at = undefined;
      next = Infinity;
      seen = -Infinity;
      if (reduced) {
        pose.animation = "combat";
        pose.seconds = 0;
      }
      return pose;
    } else {
      const dx = state.hero.x - enemy.x,
        dy = state.hero.y - enemy.y;
      if (state.tick !== seen || dx !== lastDx || dy !== lastDy) {
        const due = releaseTick(state, enemy, elapsed > 0 || target === ARCHER_PERIOD);
        seen = state.tick;
        lastDx = dx;
        lastDy = dy;
        if (due !== next) {
          start = at ?? state.tick;
          from = elapsed;
          next = due;
        }
      }
      if (!Number.isFinite(next)) {
        // A blink or knockback can put the archer outside draw range.
        target = draw;
        elapsed = 0;
      } else if (target === draw && elapsed === 0) {
        start = next - draw / TD_TICK_SECONDS;
        from = 0;
        elapsed = Math.max(0, (now - start) * TD_TICK_SECONDS);
      } else if (next > start) {
        elapsed =
          from +
          advance(
            (now - start) * TD_TICK_SECONDS,
            (next - start) * TD_TICK_SECONDS,
            target - from,
          );
      }
      // Fractional display time can round up before the next tick runs.
      elapsed = Math.min(target - 1e-6, elapsed);
    }
    at = now;
    if (reduced && !impact) {
      pose.animation = "combat";
      pose.seconds = 0;
    } else if (target === ARCHER_PERIOD) {
      pose.animation = "shoot";
      pose.seconds = (ARCHER_RELEASE + elapsed) % ARCHER_PERIOD;
    } else if (elapsed > 0) {
      pose.animation = "draw";
      pose.seconds = elapsed;
    } else {
      pose.animation = walkSeconds === undefined ? "combat" : "walk";
      pose.seconds = walkSeconds ?? now * TD_TICK_SECONDS + enemy.id * 0.13;
    }
    return pose;
  };
};
