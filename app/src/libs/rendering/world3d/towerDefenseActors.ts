import { Matrix4, Quaternion, Vector3 } from "three";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { createCharacterMotionCrowds } from "@/libs/rendering/world3d/characterMotionCrowds";
import { characterWalkCycles } from "@/libs/rendering/world3d/characterWalk";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { TOWER_DEFENSE_UNIT } from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_MAX_ALIVE } from "@/libs/towerDefense/balance";
import type { TdEnemyKind } from "@/libs/towerDefense/content";
import { type TdEnemy, type TdState, tdIsPhased } from "@/libs/towerDefense/sim";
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
        ["leather", "brown"],
        ["pants", "green"],
        ["boots", "brown"],
        ["hair-braid", "brown"],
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

const enemyScale = (enemy: TdEnemy) => 1.5 * enemy.size * (enemy.boss ? 1.25 : 1);

/** One pool per appearance and physical grip shares pose tables across every live member of that role. */
export const createTowerDefenseActors = async (
  signal: AbortSignal,
  sources?: CharacterModelSources,
  options: Parameters<typeof createCharacterMotionCrowds>[4] = {},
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
      position = new Vector3();
    return {
      container: native.container,
      dispose,
      records,
      /** Reconcile by simulation ID and interpolate without feeding display coordinates back into the rules. */
      sync: (state: TdState, delta: number, now: number) => {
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
              yaw: Math.atan2(state.hero.x - enemy.x, -(state.hero.y - enemy.y)),
              enemy,
              attackAt: -Infinity,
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
          if (record.ready !== enemy.attackReadyAt) record.attackAt = now;
          record.ready = enemy.attackReadyAt;
          record.enemy = enemy;
        }
        for (const [id, record] of records)
          if (!ids.has(id)) {
            record.downAt ??= now;
            if (now - record.downAt > 1100) records.delete(id);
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
          const detail = characterModelDetail(height, details[family]);
          if (detail !== details[family]) {
            details[family] = detail;
            void native.setDetail(family, detail);
          }
        }
        native.begin();
        for (const record of records.values()) {
          const enemy = record.enemy,
            family = enemyFamily(enemy.kind),
            look = looks[family];
          if (!look) continue;
          const attacking = now - record.attackAt < 650,
            stopped = state.tick < enemy.stunUntil || state.tick < enemy.frozenUntil;
          const animation =
            record.downAt !== undefined
              ? "die"
              : stopped
                ? "combat"
                : attacking
                  ? look.attack
                  : record.moving
                    ? "walk"
                    : "combat";
          const duration = native.duration(family, animation) || 1;
          const seconds =
            record.downAt !== undefined
              ? reduced
                ? duration
                : (now - record.downAt) / 1000
              : reduced || stopped
                ? 0
                : attacking
                  ? ((now - record.attackAt) / 650) * duration
                  : animation === "walk"
                    ? record.gait * duration
                    : now / 1000 + enemy.id * 0.13;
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
          native.add(
            family,
            matrix.compose(point(record.x, record.y, 0, position), q, scale),
            animation,
            seconds,
            record.downAt === undefined && !attacking,
            { opacity, tint },
          );
        }
        native.commit();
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
  ready: number;
  downAt?: number;
  moving: boolean;
};
type Point = (x: number, y: number, above?: number, target?: Vector3) => Vector3;
