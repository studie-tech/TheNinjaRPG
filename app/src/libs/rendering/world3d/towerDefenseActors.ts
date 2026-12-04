import type { AnimationClip } from "three";
import { Group, Matrix4, Quaternion, Vector3 } from "three";
import { acquireCharacterModelAnimation } from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { createCharacterCrowd } from "@/libs/rendering/world3d/characterCrowd";
import { TOWER_DEFENSE_UNIT } from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_MAX_ALIVE } from "@/libs/towerDefense/balance";
import type { TdEnemyKind } from "@/libs/towerDefense/content";
import { type TdEnemy, type TdState, tdIsPhased } from "@/libs/towerDefense/sim";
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
        { profile: "body", color: skin },
        {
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
      ["shirt", "brown"],
      ["pants", "black"],
      ["boots", "brown"],
      ["hair-short", "black"],
      ["dagger", "silver", "HAND"],
    ]),
    look("female", "light", [
      ["shirt-sleeveless", "green"],
      ["pants", "brown"],
      ["boots", "brown"],
      ["hair-ponytail", "brown"],
      ["kerchief", "green"],
      ["dagger", "silver", "HAND"],
    ]),
    look("male", "light", [
      ["chainmail", "gray"],
      ["armarmour", "gray"],
      ["legarmour", "gray"],
      ["boots", "black"],
      ["helmet", "gray"],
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
        ["robe", "purple"],
        ["sandals", "black"],
        ["hooded-cloak", "black"],
        ["hair-long", "white"],
        ["staff", "brown", "HAND"],
      ],
      "spellcast",
    ),
    look("male", "olive", [
      ["chainmail", "gray"],
      ["legarmour", "gray"],
      ["boots", "black"],
      ["cloak", "red"],
      ["helmet-horned", "gray"],
      ["axe", "silver", "HAND"],
    ]),
  ];
};

/** One pool per appearance and physical grip shares pose tables across every live member of that role. */
export const createTowerDefenseActors = async (signal: AbortSignal) => {
  signal.throwIfAborted();
  const container = new Group(),
    looks = towerDefenseEnemyLooks(),
    groups: CrowdGroup[] = [],
    models: Awaited<ReturnType<typeof loadCharacterModelAppearance>>[] = [],
    leases: ReturnType<typeof acquireCharacterModelAnimation>[] = [],
    records = new Map<number, Actor>(),
    families = new Map<number, Map<CharacterAnimationName, CrowdGroup>>();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    for (const group of groups) group.crowd.dispose();
    for (const model of models) model.dispose();
    for (const lease of leases) lease.release();
    records.clear();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const results = await Promise.allSettled(
      looks.map(async (look, index) => {
        const names = ["walk", "combat", look.attack, "die"] as const,
          clips = new Map<CharacterAnimationName, AnimationClip>();
        await Promise.all(
          names.map(async (name) => {
            const lease = acquireCharacterModelAnimation(look.appearance.body, name);
            leases.push(lease);
            const clip = await lease.resource;
            signal.throwIfAborted();
            clips.set(name, clip);
          }),
        );
        const selected = new Map<CharacterAnimationName, CrowdGroup>();
        families.set(index, selected);
        for (const name of names) {
          if (selected.has(name)) continue;
          const model = await loadCharacterModelAppearance(
            look.appearance,
            name,
            signal,
          );
          signal.throwIfAborted();
          models.push(model);
          const matching = names.filter(
            (other) => !selected.has(other) && model.matchesAnimationLayout(other),
          );
          const crowd = createCharacterCrowd(
            model,
            matching.map((other) => {
              const clip = clips.get(other);
              if (!clip) throw new Error("Enemy motion is unavailable");
              return clip;
            }),
            TD_MAX_ALIVE * 2,
            { effects: true },
          );
          const group = { crowd, durations: clips };
          groups.push(group);
          container.add(crowd.container);
          for (const other of matching) selected.set(other, group);
        }
      }),
    );
    for (const result of results) if (result.status === "rejected") throw result.reason;
    signal.throwIfAborted();
    const matrix = new Matrix4(),
      q = new Quaternion(),
      up = new Vector3(0, 1, 0),
      scale = new Vector3(),
      position = new Vector3();
    return {
      container,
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
          record.gait += (jump * travel * TOWER_DEFENSE_UNIT) / 1.15;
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
      render: (state: TdState, now: number, reduced: boolean, point: Point) => {
        for (const group of groups) group.crowd.begin();
        for (const record of records.values()) {
          const enemy = record.enemy,
            family = enemyFamily(enemy.kind),
            look = looks[family],
            variants = families.get(family);
          if (!look || !variants) continue;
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
          const group = variants.get(animation);
          if (!group) continue;
          const duration = group.durations.get(animation)?.duration ?? 1;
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
          const size = 1.5 * enemy.size * (enemy.boss ? 1.25 : 1);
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
          group.crowd.add(
            matrix.compose(point(record.x, record.y, 0, position), q, scale),
            animation,
            seconds,
            record.downAt === undefined && !attacking,
            { opacity, tint },
          );
        }
        for (const group of groups) group.crowd.commit();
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
type CrowdGroup = {
  crowd: ReturnType<typeof createCharacterCrowd>;
  durations: Map<CharacterAnimationName, AnimationClip>;
};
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
