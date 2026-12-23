import { type Camera, Matrix4, Quaternion, Vector3 } from "three";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { createCharacterMotionCrowds } from "@/libs/rendering/world3d/characterMotionCrowds";
import { characterWalkCycles } from "@/libs/rendering/world3d/characterWalk";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { createArcherClock } from "@/libs/rendering/world3d/towerDefenseArcher";
import { TOWER_DEFENSE_UNIT } from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_MAX_ALIVE, TD_TICK_SECONDS } from "@/libs/towerDefense/balance";
import { TD_ENEMIES, type TdEnemyKind } from "@/libs/towerDefense/content";
import {
  type TdEnemy,
  type TdState,
  tdEnemyStep,
  tdIsPhased,
} from "@/libs/towerDefense/sim";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

/** Visual archetypes are independent of run arithmetic and keep ranged, armoured and caster roles recognisable. */
export const towerDefenseEnemyLooks = (): EnemyLook[] => {
  const look = (
    body: "male" | "female",
    skin: string,
    parts: [string, string, string?][],
    attack: CharacterAnimationName = "slash",
  ): EnemyLook => ({
    attack,
    appearance: {
      version: 1,
      body,
      layers: [
        { slot: "body", profile: "body", color: skin },
        {
          slot: "head",
          profile: body === "male" ? "head-hard" : "head-soft",
          color: skin,
          eyes: "brown",
        },
        ...parts.map(([profile, color, slot]) => ({
          profile,
          color,
          ...(slot ? { slot } : {}),
          ...(slot === "OFFHAND" ? { mirror: true } : {}),
        })),
      ],
    },
  });
  return [
    look("male", "olive", [
      ["shirt", "brown", "shirt"],
      ["pants", "black", "legs"],
      ["boots", "brown", "feet"],
      ["hair-short", "black", "hair"],
      ["dagger", "silver", "HAND"],
    ]),
    look("female", "light", [
      ["shirt-sleeveless", "green", "shirt"],
      ["pants", "brown", "legs"],
      ["boots", "brown", "feet"],
      ["hair-ponytail", "brown", "hair"],
      ["kerchief", "green", "HEAD"],
      ["dagger", "silver", "HAND"],
    ]),
    look("male", "light", [
      ["chainmail", "gray", "CHEST"],
      ["pants", "black", "legs"],
      ["armarmour", "gray", "ARMS"],
      ["legarmour", "gray", "SHINS"],
      ["boots", "black", "feet"],
      ["helmet", "gray", "HEAD"],
      ["sword", "silver", "HAND"],
      ["shield", "gray", "OFFHAND"],
    ]),
    look(
      "female",
      "olive",
      [
        ["leather", "brown", "CHEST"],
        ["pants", "green", "legs"],
        ["boots", "brown", "feet"],
        ["hair-braid", "brown", "hair"],
        ["bow", "brown", "HAND"],
      ],
      "shoot",
    ),
    look(
      "female",
      "light",
      [
        ["robe", "purple", "CHEST"],
        ["pants", "black", "legs"],
        ["sandals", "black", "feet"],
        ["hooded-cloak", "black", "BACK"],
        ["hair-long", "white", "hair"],
        ["staff", "brown", "HAND"],
      ],
      "spellcast",
    ),
    look("male", "olive", [
      ["chainmail", "gray", "CHEST"],
      ["pants", "black", "legs"],
      ["legarmour", "gray", "SHINS"],
      ["boots", "black", "feet"],
      ["cloak", "red", "BACK"],
      ["helmet-horned", "gray", "HEAD"],
      ["axe", "silver", "HAND"],
    ]),
  ];
};

// A movement tick that reaches the stopping radius cannot also deal damage.
// Anticipate only the last two steps so a planted stance never travels a full stride.
const windupTicks = (enemy: TdEnemy, tick: number, gap: number) => {
  if (gap <= 0) return 1;
  for (let step = 1; step <= 2; step++) {
    gap -= tdEnemyStep(enemy, tick + step);
    if (gap <= 0) return step + 1;
  }
  return Infinity;
};

const immobilized = (state: TdState, enemy: TdEnemy) =>
  state.tick < state.tsukuyomiUntil ||
  state.tick < enemy.stunUntil ||
  state.tick < enemy.frozenUntil;

const enemyScale = (enemy: { size: number; boss?: boolean }) =>
  1.5 * enemy.size * (enemy.boss ? 1.25 : 1);

/** One pool per appearance and physical grip shares pose tables across every live member of that role. */
export const createTowerDefenseActors = async (
  signal: AbortSignal,
  sources?: CharacterModelSources,
  options: Parameters<typeof createCharacterMotionCrowds>[4] & {
    modelCeiling?: () => CharacterModelDetail;
  } = {},
) => {
  signal.throwIfAborted();
  const looks = towerDefenseEnemyLooks(),
    native = await createCharacterMotionCrowds(
      looks.map((look) => ({
        appearance: look.appearance,
        animations: ["walk", "combat", look.attack, "die"],
      })),
      TD_MAX_ALIVE * 2,
      signal,
      sources,
      options,
    ),
    records = new Map<number, Actor>(),
    heights = new Float32Array(looks.length),
    details: (CharacterModelDetail | undefined)[] = Array.from(
      { length: looks.length },
      () => options.detail ?? "full",
    );
  const dispose = () => {
    native.dispose();
    records.clear();
  };
  try {
    const matrix = new Matrix4(),
      q = new Quaternion(),
      up = new Vector3(0, 1, 0),
      scale = new Vector3(),
      position = new Vector3(),
      grip = new Vector3();
    return {
      container: native.container,
      dispose,
      records,
      /** Reconcile by simulation ID and interpolate without feeding display coordinates back into the rules. */
      sync: (state: TdState, delta: number, now: number, reduced = false) => {
        const ids = new Set<number>(),
          smoothing = 1 - Math.exp(-Math.min(0.1, delta) * 18);
        for (const enemy of state.enemies) {
          ids.add(enemy.id);
          let record = records.get(enemy.id);
          if (!record) {
            record = {
              x: enemy.x,
              y: enemy.y,
              gait: enemy.id * 0.13,
              archerClock:
                enemy.kind === "archer" &&
                native.contact(enemyFamily(enemy.kind), "shoot") !== undefined
                  ? createArcherClock()
                  : undefined,
              yaw: Math.atan2(state.hero.x - enemy.x, -(state.hero.y - enemy.y)),
              enemy,
              attackAt: -Infinity,
              attackTick: -Infinity,
              windup: 0,
              animation: "combat",
              seconds: 0,
              ready: enemy.attackReadyAt,
              downAt: undefined,
              moving: false,
            };
            records.set(enemy.id, record);
          }
          const dx = enemy.x - record.x,
            dy = enemy.y - record.y,
            jump = Math.hypot(dx, dy),
            travel = jump > 3 ? 1 : smoothing;
          record.x += dx * travel;
          record.y += dy * travel;
          // A push or pull still moves a frozen enemy. It cannot turn or take a step.
          record.enemy = enemy;
          if (record.ready !== enemy.attackReadyAt) record.attackAt = now;
          record.ready = enemy.attackReadyAt;
          if (immobilized(state, enemy) && record.attackAt !== now) continue;
          record.gait += characterWalkCycles(
            jump * travel * TOWER_DEFENSE_UNIT,
            enemyScale(enemy),
          );
          record.moving = jump > 0.006;
          if (record.moving) record.yaw = Math.atan2(dx, -dy);
          else
            record.yaw = Math.atan2(
              state.hero.x - record.x,
              -(state.hero.y - record.y),
            );
        }
        for (const [id, record] of records)
          if (!ids.has(id)) {
            record.downAt ??= now;
            const lifetime = reduced
              ? 1100
              : native.duration(enemyFamily(record.enemy.kind), "die") * 1000;
            if (now - record.downAt > lifetime) records.delete(id);
          }
        // A rapid clear can overlap several fallen waves; retain at most one live-crowd's worth of death poses.
        let fallen = records.size - ids.size;
        for (const [id, record] of records) {
          if (fallen <= TD_MAX_ALIVE) break;
          if (record.downAt !== undefined) {
            records.delete(id);
            fallen--;
          }
        }
        return ids;
      },
      attack: (id: number, now: number) => {
        const record = records.get(id);
        if (record) record.attackAt = now;
      },
      /** Clamped death poses and independent distance-driven walks use the same canonical geometry as individual rigs. */
      render: (
        state: TdState,
        now: number,
        reduced: boolean,
        point: Point,
        pixelsPerMetre = Infinity,
        camera?: Camera,
        keepShadowCasters = false,
        frameTick = state.tick,
      ) => {
        // One tier per family follows its largest active silhouette, including enlarged bosses.
        heights.fill(0);
        for (const record of records.values()) {
          const family = enemyFamily(record.enemy.kind);
          heights[family] = Math.max(
            heights[family] ?? 0,
            1.8 * enemyScale(record.enemy) * pixelsPerMetre,
          );
        }
        for (let family = 0; family < looks.length; family++) {
          const height = heights[family] ?? 0;
          if (!height) continue;
          const detail = characterModelDetail(
            height,
            details[family],
            options.modelCeiling?.(),
          );
          if (detail !== details[family]) {
            details[family] = detail;
            void native.setDetail(family, detail);
          }
        }
        native.begin(camera, keepShadowCasters);
        for (const record of records.values()) {
          const enemy = record.enemy,
            family = enemyFamily(enemy.kind),
            look = looks[family];
          if (!look) continue;
          const impact = now === record.attackAt;
          // Hold the submitted sample, including the frame that released a shot.
          // A hit on the same tick, defeat or reduced motion takes precedence.
          if (record.downAt !== undefined) {
            record.animation = "die";
            record.seconds = reduced
              ? native.duration(family, "die") || 1
              : (now - record.downAt) / 1000;
          } else if (record.archerClock) {
            // The first draw begins on a specific footfall. Match the walk to
            // distance remaining so a delayed frame still arrives on that foot.
            const gap =
              Math.hypot(state.hero.x - record.x, state.hero.y - record.y) - enemy.stop;
            const stride =
              0.205 -
              (Math.max(0, gap) * TOWER_DEFENSE_UNIT) / (enemyScale(enemy) * 1.44);
            const walk = record.moving
              ? (stride - Math.floor(stride)) * native.duration(family, "walk")
              : undefined;
            const pose = record.archerClock(
              state,
              enemy,
              frameTick,
              impact,
              reduced,
              walk,
            );
            record.animation = pose.animation;
            record.seconds = pose.seconds;
          } else if (!impact && immobilized(state, enemy)) {
            if (reduced) {
              record.animation = "combat";
              record.seconds = 0;
            }
          } else {
            const contact =
              native.contact(family, look.attack) ??
              (look.attack === "shoot" ? 0.5 : 0);
            const dx = state.hero.x - enemy.x,
              dy = state.hero.y - enemy.y;
            const gap = Math.sqrt(dx * dx + dy * dy) - enemy.stop;
            // A barrage can fire independently of the enemy's ordinary cooldown.
            // Displacement cancels the recovery. The cooldown continues through a freeze.
            if (impact) record.attackTick = state.tick;
            else if (gap > 0) record.attackTick = -Infinity;
            // Let the whole motion occupy the available attack interval. The
            // displayed contact frame always belongs to the actual hit event.
            const period = Math.min(
              native.duration(family, look.attack) || 1,
              (record.ready > record.attackTick
                ? Math.min(enemy.attackTicks, record.ready - record.attackTick)
                : enemy.attackTicks) * TD_TICK_SECONDS,
            );
            let phase = impact
              ? contact
              : contact + ((frameTick - record.attackTick) * TD_TICK_SECONDS) / period;
            if (contact && phase >= 1 && !TD_ENEMIES[enemy.kind].explode && !reduced) {
              const next = Math.max(
                record.ready,
                state.tick + windupTicks(enemy, state.tick, gap),
              );
              const remaining = (next - frameTick) * TD_TICK_SECONDS;
              // A first draw starts as the last steps settle. Repeated attacks
              // can use the full windup while standing in range.
              const lead =
                gap <= 0 && record.ready > state.tick
                  ? contact * period
                  : Math.min(contact * period, 3 * TD_TICK_SECONDS);
              phase = contact * (1 - remaining / lead);
              // Settling at the stopping radius can take an extra simulation
              // tick. Hold the windup instead of drawing the weapon backwards.
              if (phase >= 0) phase = Math.max(phase, record.windup);
            }
            record.windup = phase > 0 && phase < contact ? phase : 0;
            const attacking = phase >= 0 && phase < 1;
            record.animation = attacking
              ? look.attack
              : record.moving
                ? "walk"
                : "combat";
            const duration = native.duration(family, record.animation) || 1;
            record.seconds = reduced
              ? record.animation === "shoot"
                ? contact * duration
                : 0
              : attacking
                ? phase * duration
                : record.moving
                  ? record.gait * duration
                  : now / 1000 + enemy.id * 0.13;
          }
          const { animation, seconds } = record;
          const size = enemyScale(enemy);
          scale.setScalar(size);
          q.setFromAxisAngle(up, record.yaw);
          const opacity = tdIsPhased(state, enemy)
              ? 0.25
              : enemy.camo && enemy.id !== state.focusId
                ? 0.45
                : 1,
            tint =
              state.tick < enemy.flameUntil
                ? 0x9a66ff
                : state.tick < enemy.frozenUntil || state.tick < state.tsukuyomiUntil
                  ? 0x7fb8ff
                  : state.tick < enemy.chillUntil
                    ? 0xa8e4ff
                    : state.tick < enemy.burnUntil
                      ? 0xffb27a
                      : 0xffffff;
          const bowGrip =
            animation === "shoot" && impact ? grip.setScalar(Number.NaN) : undefined;
          native.add(
            family,
            matrix.compose(point(record.x, record.y, 0, position), q, scale),
            animation,
            seconds,
            animation === "walk" || animation === "combat",
            { opacity, tint, bowGrip },
          );
          // A culled or unavailable rig leaves the output untouched.
          record.bowGrip =
            bowGrip && Number.isFinite(bowGrip.x) ? bowGrip.clone() : undefined;
        }
        // Prepare the next ordinary arrival during the opening or between
        // waves. Never resize a live family for a pending spawn.
        const next = state.spawnQueue[0];
        if (next && !next.boss && !next.affixes.length) {
          const index = enemyFamily(next.kind);
          if (!heights[index] && details[index] === "distant")
            heights[index] = 1.8 * enemyScale(TD_ENEMIES[next.kind]) * pixelsPerMetre;
        }
        native.commit(heights);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

const enemyFamily = (kind: TdEnemyKind) => {
  if (["swift", "mini", "shade", "wraith"].includes(kind)) return 1;
  if (["brute", "shieldbearer", "golem"].includes(kind)) return 2;
  if (kind === "archer") return 3;
  if (["regenerator", "medic", "summoner"].includes(kind)) return 4;
  return kind === "boss" || kind === "titan" ? 5 : 0;
};

type EnemyLook = { appearance: SpriteAppearance; attack: CharacterAnimationName };
type Actor = {
  x: number;
  y: number;
  gait: number;
  yaw: number;
  enemy: TdEnemy;
  attackAt: number;
  animation: CharacterAnimationName | "draw";
  archerClock?: ReturnType<typeof createArcherClock>;
  seconds: number;
  attackTick: number;
  windup: number;
  bowGrip?: Vector3;
  ready: number;
  downAt?: number;
  moving: boolean;
};
type Point = (x: number, y: number, above?: number, target?: Vector3) => Vector3;
