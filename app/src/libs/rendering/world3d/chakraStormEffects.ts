import type { Camera } from "three";
import { Vector3 } from "three";
import {
  CS_BOSS_DASH_SECONDS,
  CS_BOSS_DASH_SPEED,
  CS_BOSS_WINDUP_SECONDS,
  CS_JUTSU_INFO,
  CS_TPS,
} from "@/libs/chakraStorm/content";
import { type CsEvent, type CsState, csPickupRange } from "@/libs/chakraStorm/sim";
import { chakraStormPickupLook } from "@/libs/rendering/world3d/chakraStormModels";
import { CHAKRA_STORM_UNIT as UNIT } from "@/libs/rendering/world3d/chakraStormTerrain";
import { createWorldEffectParticles } from "@/libs/rendering/world3d/effectParticles";
import { TOWER_DEFENSE_ELEMENT_COLORS } from "@/libs/rendering/world3d/towerDefenseEffects";

/** Retain attack radii and directional warnings in physical ground space; cosmetic bursts share one bounded draw. */
export const createChakraStormEffects = () => {
  const pool = createWorldEffectParticles(4096),
    bursts: Burst[] = [],
    rings: Ring[] = [],
    bolts: Bolt[] = [],
    at = new Vector3(),
    a = new Vector3(),
    b = new Vector3();
  let flash: { color: number; alpha: number; at: number; life: number } | undefined,
    auraUntil = 0,
    auraColor = 0x6fd3ff;
  const ring = (
    x: number,
    y: number,
    radius: number,
    color: number,
    now: number,
    life = 600,
  ) => {
    if (rings.length >= 128) rings.shift();
    rings.push({ x, y, radius, color, at: now, life });
  };
  const burst = (x: number, y: number, color: number, now: number, count = 12) => {
    for (let i = 0; i < count && bursts.length < 768; i++) {
      const angle = Math.random() * Math.PI * 2,
        speed = 0.6 + Math.random() * 2;
      bursts.push({
        x,
        y,
        color,
        at: now,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        vz: 0.6 + Math.random() * 2,
        life: 350 + Math.random() * 350,
      });
    }
  };
  const flare = (color: number, alpha: number, now: number, life = 600) => {
    flash = { color, alpha, at: now, life };
  };
  return {
    container: pool.container,
    event: (event: CsEvent, state: CsState, now: number) => {
      const hero = state.hero;
      switch (event.type) {
        case "hit":
          burst(
            event.x,
            event.y,
            TOWER_DEFENSE_ELEMENT_COLORS[event.element],
            now,
            event.crit ? 8 : 2,
          );
          break;
        case "kill":
          burst(
            event.x,
            event.y,
            event.elite || event.kind === "boss" ? 0xffb02e : 0xff6b6b,
            now,
            event.kind === "boss" ? 40 : event.elite ? 22 : 6,
          );
          if (event.kind === "boss") flare(0xfff3c4, 0.4, now);
          break;
        case "cast":
          if (event.jutsu === "tidal")
            burst(event.x, event.y, CS_JUTSU_INFO.tidal.glow, now, 14);
          break;
        case "chain":
          if (bolts.length >= 64) bolts.shift();
          bolts.push({
            points: event.points.map((p) => ({ ...p })),
            at: now,
            color: event.awakened ? 0xd6b4ff : CS_JUTSU_INFO.thunder.glow,
          });
          for (const p of event.points.slice(1))
            burst(p.x, p.y, CS_JUTSU_INFO.thunder.glow, now, 4);
          break;
        case "burst":
          ring(
            event.x,
            event.y,
            event.radius,
            event.awakened ? 0xffd36b : CS_JUTSU_INFO.ember.glow,
            now,
            450,
          );
          burst(
            event.x,
            event.y,
            CS_JUTSU_INFO.ember.glow,
            now,
            event.awakened ? 30 : 14,
          );
          break;
        case "bloom":
          ring(event.x, event.y, event.radius, CS_JUTSU_INFO.frost.glow, now);
          burst(event.x, event.y, 0xe8fbff, now);
          break;
        case "hurt":
          flare(0xff2a2a, 0.2, now, 250);
          break;
        case "pickup": {
          const color = chakraStormPickupLook(event).glow;
          if (event.kind === "scroll") {
            ring(hero.x, hero.y, 2.2, color, now, 700);
            burst(hero.x, hero.y, color, now, 18);
          } else if (event.kind === "onigiri") burst(hero.x, hero.y, color, now);
          else if (event.kind === "talisman") ring(hero.x, hero.y, 9, color, now, 800);
          break;
        }
        case "level":
          ring(hero.x, hero.y, 3, 0x8fd3ff, now, 700);
          auraUntil = now + 900;
          auraColor = 0x8fd3ff;
          break;
        case "awaken":
          auraColor = CS_JUTSU_INFO[event.jutsu].glow;
          auraUntil = now + 2500;
          ring(hero.x, hero.y, 6, auraColor, now, 1000);
          ring(hero.x, hero.y, 3, 0xffffff, now);
          burst(hero.x, hero.y, auraColor, now, 40);
          flare(auraColor, 0.35, now);
          break;
        case "revive":
          ring(event.x, event.y, 6, 0xfff3c4, now, 900);
          flare(0xfff3c4, 0.5, now, 800);
          break;
        case "boss":
          flare(0x400000, 0.45, now, 800);
          break;
        case "bossBurst":
          ring(event.x, event.y, 2.4, 0xd38cff, now, 400);
          break;
        case "swarm":
          flare(0x200030, 0.35, now);
          break;
        case "over":
          flare(event.won ? 0xfff3c4 : 0x000000, 0.6, now, 1200);
          break;
        case "bossWindup":
        case "elite":
          break;
      }
    },
    render: (
      state: CsState,
      ahead: number,
      now: number,
      camera: Camera,
      point: Point,
      hero: { x: number; y: number },
      reduced: boolean,
    ) => {
      pool.begin(camera);
      // Threats precede cosmetic particles so a saturated burst budget cannot hide a charge warning.
      for (const enemy of state.enemies) {
        if (enemy.hp <= 0) continue;
        const color =
          enemy.kind === "boss" ? 0xff3b3b : enemy.elite ? 0xffb02e : 0x9fe8ff;
        if (enemy.elite || enemy.kind === "boss")
          pool.disc(
            point(enemy.x, enemy.y, 0.03, at),
            enemy.radius * UNIT * 2.4,
            color,
            0.75,
          );
        if (state.tick < enemy.windupUntil) {
          const progress =
              1 -
              (enemy.windupUntil - state.tick - ahead) /
                (CS_BOSS_WINDUP_SECONDS * CS_TPS),
            length = CS_BOSS_DASH_SPEED * CS_BOSS_DASH_SECONDS;
          point(enemy.x, enemy.y, 0.045, a);
          point(
            enemy.x + enemy.dashX * length,
            enemy.y + enemy.dashY * length,
            0.045,
            b,
          );
          pool.groundLane(a, b, 1.2 * UNIT, 0xff3b3b, 0.2);
          b.lerpVectors(a, b, Math.max(0, Math.min(1, progress)));
          pool.groundLane(a, b, 1.2 * UNIT, 0xff6b6b, 0.45);
        }
        if (state.tick < enemy.frozenUntil)
          pool.puff(
            point(enemy.x, enemy.y, 1.1, at),
            enemy.radius * UNIT * 5,
            0x9fe8ff,
            0.27,
          );
      }
      pool.disc(
        point(hero.x, hero.y, 0.045, at),
        csPickupRange(state) * UNIT * 2,
        0x6fd3ff,
        0.14,
      );
      pool.disc(
        point(hero.x, hero.y, 0.05, at),
        2.1,
        now < auraUntil ? auraColor : 0x88f5ff,
        0.95,
      );
      pool.disc(
        point(hero.x, hero.y, 0.04, at),
        now < auraUntil ? 4.5 : 2.45,
        now < auraUntil ? auraColor : 0x102140,
        now < auraUntil ? 0.14 : 0.42,
        false,
      );
      for (const field of state.fields) {
        const color =
          field.kind === "fire"
            ? 0xff7a1a
            : field.pull
              ? 0xffb02e
              : CS_JUTSU_INFO.stonefang.glow;
        pool.disc(
          point(field.x, field.y, 0.04, at),
          field.radius * UNIT * 2,
          color,
          0.2,
          false,
        );
        pool.disc(at, field.radius * UNIT * 2, color, 0.7);
        if (field.kind === "fire")
          for (let i = 0; i < 9; i++) {
            const angle = i * 2.39996,
              reach = field.radius * Math.sqrt(i / 9),
              rise = reduced
                ? 0.4
                : 0.4 + (Math.sin(now / 100 + i + field.id) + 1) * 0.3;
            pool.puff(
              point(
                field.x + Math.cos(angle) * reach,
                field.y + Math.sin(angle) * reach,
                rise,
                at,
              ),
              0.8,
              i % 2 ? 0xff7a1a : 0xffd36b,
              0.45,
            );
          }
        if (field.pull)
          for (let arm = 0; arm < 3; arm++) {
            const angle = (reduced ? 0 : now / 300) + (arm * Math.PI * 2) / 3;
            point(
              field.x + Math.cos(angle) * field.radius * 1.5,
              field.y + Math.sin(angle) * field.radius * 1.5,
              0.06,
              a,
            );
            point(
              field.x + Math.cos(angle + 0.9) * field.radius * 0.6,
              field.y + Math.sin(angle + 0.9) * field.radius * 0.6,
              0.06,
              b,
            );
            pool.beam(a, b, 0.09, 0xffd36b, 0.4);
          }
      }
      for (const pulse of state.pulses) {
        pool.disc(
          point(pulse.x, pulse.y, 0.065, at),
          pulse.radius * UNIT * 2,
          pulse.mends ? 0x7dffcf : CS_JUTSU_INFO.tidal.glow,
          0.8,
        );
        pool.disc(at, pulse.radius * UNIT * 2, CS_JUTSU_INFO.tidal.glow, 0.12, false);
      }
      for (const orb of state.orbs) {
        const look = chakraStormPickupLook(orb);
        pool.disc(
          point(orb.x, orb.y, 0.045, at),
          look.size * UNIT * 1.5,
          look.glow,
          0.18,
          false,
        );
      }
      for (const projectile of state.projectiles)
        if (projectile.kind !== "shuriken") {
          const color =
            projectile.kind === "orb"
              ? 0xd04cff
              : projectile.kind === "comet"
                ? 0xff7a1a
                : CS_JUTSU_INFO.wisps.glow;
          point(
            projectile.x + projectile.vx * ahead,
            projectile.y + projectile.vy * ahead,
            1.15,
            a,
          );
          pool.puff(a, projectile.kind === "comet" ? 1.8 : 1.2, color, 0.5);
          if (!reduced) {
            point(
              projectile.x - projectile.vx * 2,
              projectile.y - projectile.vy * 2,
              1.15,
              b,
            );
            pool.beam(b, a, projectile.kind === "comet" ? 0.4 : 0.18, color, 0.6);
          }
        }
      for (let i = bolts.length - 1; i >= 0; i--) {
        const bolt = bolts[i];
        if (!bolt) continue;
        const age = (now - bolt.at) / 300;
        if (age >= 1) {
          bolts.splice(i, 1);
          continue;
        }
        for (let j = 1; j < bolt.points.length; j++) {
          const from = bolt.points[j - 1],
            to = bolt.points[j];
          if (!from || !to) continue;
          point(from.x, from.y, 1.2, a);
          for (let k = 1; k <= 6; k++) {
            point(
              from.x + ((to.x - from.x) * k) / 6,
              from.y + ((to.y - from.y) * k) / 6,
              1.2 + (k === 6 || reduced ? 0 : Math.sin(k * 11.7 + j) * 0.3),
              b,
            );
            pool.beam(a, b, 0.13, bolt.color, 1 - age);
            a.copy(b);
          }
        }
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const value = rings[i];
        if (!value) continue;
        const age = (now - value.at) / value.life;
        if (age >= 1) {
          rings.splice(i, 1);
          continue;
        }
        pool.disc(
          point(value.x, value.y, 0.08, at),
          value.radius * UNIT * 2 * (reduced ? 1 : Math.max(0.05, age)),
          value.color,
          1 - age,
        );
      }
      for (let i = bursts.length - 1; i >= 0; i--) {
        const value = bursts[i];
        if (!value) continue;
        const age = (now - value.at) / value.life;
        if (age >= 1) {
          bursts.splice(i, 1);
          continue;
        }
        const seconds = reduced ? 0 : (now - value.at) / 1000;
        pool.puff(
          point(
            value.x + value.vx * seconds,
            value.y + value.vy * seconds,
            Math.max(0.1, 0.7 + value.vz * seconds - seconds * seconds * 2),
            at,
          ),
          0.3 * (1 - age),
          value.color,
          1 - age,
        );
      }
      pool.commit();
      return flash && now - flash.at < flash.life
        ? {
            color: flash.color,
            alpha: reduced
              ? Math.min(0.15, flash.alpha)
              : flash.alpha * (1 - (now - flash.at) / flash.life),
          }
        : undefined;
    },
    dispose: () => {
      pool.dispose();
      bursts.length = rings.length = bolts.length = 0;
    },
  };
};

type Point = (x: number, y: number, above?: number, target?: Vector3) => Vector3;
type Burst = {
  x: number;
  y: number;
  color: number;
  vx: number;
  vy: number;
  vz: number;
  at: number;
  life: number;
};
type Ring = {
  x: number;
  y: number;
  radius: number;
  color: number;
  at: number;
  life: number;
};
type Bolt = { points: { x: number; y: number }[]; color: number; at: number };
