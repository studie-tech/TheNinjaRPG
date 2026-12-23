import type { Camera } from "three";
import { Matrix4, Quaternion, Vector3 } from "three";
import {
  CS_MAX_ENEMIES,
  CS_STAGE_INFO,
  type CsEnemyKind,
  type CsStage,
} from "@/libs/chakraStorm/content";
import { type CsEnemy, type CsState, csInPond } from "@/libs/chakraStorm/sim";
import { CHAKRA_STORM_UNIT } from "@/libs/rendering/world3d/chakraStormTerrain";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { createCharacterMotionCrowds } from "@/libs/rendering/world3d/characterMotionCrowds";
import { characterWalkCycles } from "@/libs/rendering/world3d/characterWalk";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterAnimationName } from "@/validators/characterSprites";

/** Regional cloth palettes preserve the same fitted gear and distinct light, heavy and caster silhouettes. */
export const chakraStormEnemyLooks = (stage: CsStage) => {
  const [raider, scout, knight, , mystic, warlord] = towerDefenseEnemyLooks(),
    cloth =
      stage === "undercover"
        ? "purple"
        : CS_STAGE_INFO[stage].biome === "snow"
          ? "white"
          : CS_STAGE_INFO[stage].biome === "dessert"
            ? "brown"
            : stage === "akasumi"
              ? "green"
              : "red";
  if (!raider || !scout || !knight || !mystic || !warlord)
    throw new Error("Chakra Storm appearances are unavailable");
  return [raider, scout, knight, mystic, warlord].map((look) => ({
    ...look,
    appearance: {
      ...look.appearance,
      layers: look.appearance.layers.map((layer) =>
        ["shirt", "shirt-sleeveless", "robe", "cloak", "kerchief"].includes(
          layer.profile,
        )
          ? { ...layer, color: cloth }
          : layer,
      ),
    },
  }));
};

const enemyScale = (enemy: CsEnemy) => (1.5 * enemy.radius) / 0.4;

/** Share complete appearances and pose tables while each raider retains its own presentation record. */
export const createChakraStormActors = async (
  stage: CsStage,
  signal: AbortSignal,
  sources?: CharacterModelSources,
  options: Parameters<typeof createCharacterMotionCrowds>[4] & {
    modelCeiling?: () => CharacterModelDetail;
  } = {},
) => {
  const looks = chakraStormEnemyLooks(stage),
    native = await createCharacterMotionCrowds(
      looks.map((look) => ({
        appearance: look.appearance,
        animations: ["walk", "combat", look.attack, "die"],
      })),
      CS_MAX_ENEMIES * 2,
      signal,
      sources,
      options,
    ),
    records = new Map<number, Actor>(),
    heights = new Float32Array(looks.length),
    visible = new Uint16Array(looks.length),
    lastDense = new Float64Array(looks.length).fill(-Infinity),
    background: (CharacterModelDetail | undefined)[] = [],
    details: (CharacterModelDetail | undefined)[] = Array.from(
      { length: looks.length },
      () => options.detail ?? "full",
    ),
    matrix = new Matrix4(),
    q = new Quaternion(),
    up = new Vector3(0, 1, 0),
    scale = new Vector3(),
    position = new Vector3();
  return {
    container: native.container,
    records,
    dispose: () => {
      native.dispose();
      records.clear();
    },
    hit: (id: number, now: number) => {
      const record = records.get(id);
      if (record) record.flashUntil = now + 90;
    },
    sync: (state: CsState, delta: number, now: number) => {
      const live = new Set<number>(),
        smoothing = 1 - Math.exp(-Math.min(0.1, delta) * 20);
      for (const enemy of state.enemies) {
        if (enemy.hp <= 0) continue;
        live.add(enemy.id);
        let record = records.get(enemy.id);
        if (!record) {
          record = {
            x: enemy.x,
            y: enemy.y,
            gait: enemy.id * 0.13,
            yaw: Math.atan2(state.hero.x - enemy.x, -(state.hero.y - enemy.y)),
            enemy,
            bornAt: now,
            attackAt: -Infinity,
            strikeAt: enemy.strikeAt,
            castAt: enemy.castAt,
            flashUntil: 0,
            moving: false,
            sink: 0,
          };
          records.set(enemy.id, record);
        }
        const dx = enemy.x - record.x,
          dy = enemy.y - record.y,
          jump = Math.hypot(dx, dy),
          travel = jump > 3 ? 1 : smoothing;
        record.x += dx * travel;
        record.y += dy * travel;
        record.sink +=
          ((csInPond(state, record.x, record.y) ? -0.32 : 0) - record.sink) * smoothing;
        record.gait += characterWalkCycles(
          jump * travel * CHAKRA_STORM_UNIT,
          enemyScale(enemy),
        );
        record.moving = jump > 0.006;
        if (state.tick < enemy.windupUntil || state.tick < enemy.dashUntil)
          record.yaw = Math.atan2(enemy.dashX, -enemy.dashY);
        else if (record.moving) record.yaw = Math.atan2(dx, -dy);
        else
          record.yaw = Math.atan2(state.hero.x - record.x, -(state.hero.y - record.y));
        if (record.strikeAt !== enemy.strikeAt || record.castAt !== enemy.castAt)
          record.attackAt = now;
        record.strikeAt = enemy.strikeAt;
        record.castAt = enemy.castAt;
        record.enemy = enemy;
      }
      for (const [id, record] of records)
        if (!live.has(id)) {
          record.downAt ??= now;
          const duration = native.duration(FAMILY[record.enemy.kind], "die");
          if (now - record.downAt > duration * 1000 + 100) records.delete(id);
        }
      let fallen = records.size - live.size;
      for (const [id, record] of records) {
        if (fallen <= CS_MAX_ENEMIES) break;
        if (record.downAt !== undefined) {
          records.delete(id);
          fallen--;
        }
      }
      return live;
    },
    /** Full-clip bounds cull offscreen figures before instance submission; offscreen pointers retain their records. */
    render: (
      state: CsState,
      now: number,
      reduced: boolean,
      point: Point,
      camera: Camera,
      pixelsPerMetre = Infinity,
    ) => {
      const ceiling = options.modelCeiling?.();
      heights.fill(0);
      visible.fill(0);
      for (const record of records.values()) {
        const { enemy, x, y } = record,
          family = FAMILY[enemy.kind],
          halfHeight = 0.9 * enemyScale(enemy);
        heights[family] = Math.max(
          heights[family] ?? 0,
          2 * halfHeight * pixelsPerMetre,
        );
        // Keep threats near the hero at full scene detail without flickering at the boundary.
        const dx = x - state.hero.x,
          dy = y - state.hero.y,
          radius = (record.background ? 2.5 : 3.25) + enemy.radius;
        record.background =
          ceiling !== "distant" &&
          !enemy.elite &&
          enemy.kind !== "boss" &&
          dx * dx + dy * dy > radius * radius;
        if (!record.background || records.size < 8) continue;
        point(x, y, halfHeight, position).project(camera);
        if (Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1)
          visible[family] = (visible[family] ?? 0) + 1;
      }
      // Stage new batches across frames. Keep one spare per family between waves
      // so briefly moving the camera away doesn't rebuild a complete pose atlas.
      let requested = false;
      for (let family = 0; family < looks.length; family++) {
        const height = heights[family] ?? 0,
          detail = characterModelDetail(height, details[family], ceiling);
        if (height && detail !== details[family]) {
          details[family] = detail;
          void native.setDetail(family, detail);
        }
        const count = visible[family] ?? 0,
          current = background[family],
          // The large armour panels keep their material definition at medium.
          lower =
            detail === "full"
              ? "medium"
              : detail === "medium" &&
                  family !== FAMILY.brute &&
                  family !== FAMILY.juggernaut
                ? "distant"
                : undefined;
        if (count >= (current ? 8 : 14)) lastDense[family] = now;
        const idle = now - (lastDense[family] ?? -Infinity);
        if (
          current &&
          (idle > 30000 || (height && lower !== current) || ceiling === "distant")
        ) {
          background[family] = undefined;
          void native.setBackgroundDetail(family);
        }
        if (!requested && lower && !background[family] && count >= 14) {
          requested = true;
          background[family] = lower;
          void native.setBackgroundDetail(family, lower);
        }
      }
      native.begin(camera);
      for (const record of records.values()) {
        const enemy = record.enemy,
          family = FAMILY[enemy.kind],
          look = looks[family];
        if (!look) continue;
        const stopped =
            state.tick < enemy.stunUntil ||
            state.tick < enemy.frozenUntil ||
            !!state.draft ||
            state.over,
          attacking = !stopped && now - record.attackAt < 650,
          animation: CharacterAnimationName =
            record.downAt !== undefined
              ? "die"
              : stopped
                ? "combat"
                : attacking
                  ? look.attack
                  : record.moving
                    ? "walk"
                    : "combat",
          duration = native.duration(family, animation),
          seconds =
            record.downAt !== undefined
              ? reduced
                ? duration
                : (now - record.downAt) / 1000
              : stopped || reduced
                ? 0
                : attacking
                  ? ((now - record.attackAt) / 650) * duration
                  : animation === "walk"
                    ? record.gait * duration
                    : now / 1000 + enemy.id * 0.13;
        const size = enemyScale(enemy);
        scale.setScalar(size);
        q.setFromAxisAngle(up, record.yaw);
        const tint =
          now < record.flashUntil
            ? 0xff6b6b
            : state.tick < enemy.windupUntil
              ? 0xff7777
              : state.tick < enemy.frozenUntil
                ? 0x9fe8ff
                : state.tick < enemy.stunUntil
                  ? 0xa8e4ff
                  : state.tick < enemy.slowUntil
                    ? 0xd9b27a
                    : 0xffffff;
        native.add(
          family,
          matrix.compose(point(record.x, record.y, record.sink, position), q, scale),
          animation,
          seconds,
          record.downAt === undefined && !attacking,
          {
            tint,
            opacity: reduced ? 1 : Math.min(1, (now - record.bornAt) / 350),
            background:
              record.background && now - (lastDense[family] ?? -Infinity) < 1500,
          },
        );
      }
      native.commit(heights);
    },
  };
};

const FAMILY: Record<CsEnemyKind, number> = {
  grunt: 0,
  runner: 1,
  caster: 3,
  brute: 2,
  veteran: 2,
  juggernaut: 4,
  boss: 4,
};
type Actor = {
  x: number;
  y: number;
  gait: number;
  yaw: number;
  enemy: CsEnemy;
  bornAt: number;
  attackAt: number;
  strikeAt: number;
  castAt: number;
  flashUntil: number;
  moving: boolean;
  sink: number;
  downAt?: number;
  background?: boolean;
};
type Point = (x: number, y: number, above?: number, target?: Vector3) => Vector3;
