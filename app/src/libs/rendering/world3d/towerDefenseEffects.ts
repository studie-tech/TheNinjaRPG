import type { Camera } from "three";
import {
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { createWorldEffectParticles } from "@/libs/rendering/world3d/effectParticles";
import { TOWER_DEFENSE_UNIT } from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_HERO_ZONE } from "@/libs/towerDefense/balance";
import {
  TD_AFFIX_TINTS,
  TD_JUTSU_INFO,
  type TdElement,
} from "@/libs/towerDefense/content";
import {
  type TdEvent,
  type TdState,
  tdIsPhased,
  tdSentryPosition,
  tdSentryRange,
} from "@/libs/towerDefense/sim";

export const TOWER_DEFENSE_ELEMENT_COLORS: Record<TdElement, number> = {
  physical: 0xffffff,
  fire: 0xff7a1a,
  lightning: 0x9fd8ff,
  water: 0x4fc3ff,
  wind: 0xc8ffd4,
  earth: 0xc8945a,
};
export const TOWER_DEFENSE_LOOT_COLORS = {
  ryo: 0xffd34d,
  chakra: 0x4fc3ff,
  scroll: 0xc78cff,
  rage: 0xff4d4d,
};

/** Pool elemental bursts, physical telegraphs and beams without adding an object or frame loop for each hit. */
export const createWorldTowerDefenseEffects = () => {
  const pool = createWorldEffectParticles(2048),
    container = new Group(),
    dome = new Mesh(
      new SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new MeshStandardMaterial({
        color: 0xc8945a,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        roughness: 0.95,
      }),
    ),
    particles: Particle[] = [],
    rings: Ring[] = [],
    beams: Beam[] = [],
    position = new Vector3(),
    a = new Vector3(),
    b = new Vector3(),
    hue = new Color();
  container.add(pool.container, dome);
  dome.visible = false;
  let flash: { color: number; strength: number; at: number; life: number } | undefined;
  const burst = (
    x: number,
    y: number,
    now: number,
    color: number,
    options: {
      count?: number;
      size?: number;
      speed?: number;
      life?: number;
      height?: number;
      spread?: number;
    } = {},
  ) => {
    for (let i = 0; i < (options.count ?? 12) && particles.length < 768; i++) {
      const angle = Math.random() * Math.PI * 2,
        speed = (options.speed ?? 2) * (0.3 + Math.random() * 0.7);
      particles.push({
        x: x + (Math.random() - 0.5) * (options.spread ?? 0),
        y: y + (Math.random() - 0.5) * (options.spread ?? 0),
        height: options.height ?? 1,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        vz: 0.3 + Math.random() * speed,
        size: (options.size ?? 0.25) * (0.5 + Math.random() * 0.5),
        life: (options.life ?? 0.5) * (0.7 + Math.random() * 0.3),
        color,
        at: now,
      });
    }
  };
  const ring = (
    x: number,
    y: number,
    radius: number,
    now: number,
    color: number,
    life = 700,
    from = 0,
  ) => {
    if (rings.length < 96) rings.push({ x, y, radius, from, at: now, color, life });
  };
  const beam = (
    from: Vector3,
    to: Vector3,
    now: number,
    color: number,
    width = 0.16,
    life = 350,
  ) => {
    if (beams.length < 128)
      beams.push({ from: from.clone(), to: to.clone(), at: now, color, width, life });
  };
  const lightning = (
    from: Vector3,
    to: Vector3,
    now: number,
    color: number,
    width: number,
  ) => {
    const previous = from.clone(),
      next = new Vector3(),
      offset = new Vector3(to.z - from.z, 0, from.x - to.x).normalize();
    const jitter = Math.min(0.35, from.distanceTo(to) * 0.06);
    for (let i = 1; i <= 6; i++) {
      next.lerpVectors(from, to, i / 6);
      if (i < 6) next.addScaledVector(offset, (Math.random() * 2 - 1) * jitter);
      beam(previous, next, now, color, width);
      previous.copy(next);
    }
  };
  return {
    container,
    /** Every event is visual-only; the authoritative state owns damage, rewards and effect lifetimes. */
    event: (
      event: TdEvent,
      state: TdState,
      now: number,
      point: Point,
      discharge?: Vector3,
    ) => {
      const hero = state.hero;
      switch (event.type) {
        case "hit":
          burst(
            event.x,
            event.y,
            now,
            event.shield ? 0x6fb8ff : TOWER_DEFENSE_ELEMENT_COLORS[event.element],
            { count: event.crit ? 9 : 3, size: event.crit ? 0.28 : 0.16, height: 1.4 },
          );
          break;
        case "kill":
          burst(event.x, event.y, now, event.boss ? 0xffd36b : 0xdbcab4, {
            count: event.boss ? 60 : event.elite ? 22 : 10,
            speed: event.boss ? 6 : 3,
            life: event.boss ? 1.1 : 0.55,
          });
          if (event.boss) ring(event.x, event.y, 5, now, 0xffd36b, 1100);
          break;
        case "explosion":
          ring(
            event.x,
            event.y,
            event.radius,
            now,
            TOWER_DEFENSE_ELEMENT_COLORS[event.element],
            850,
          );
          burst(event.x, event.y, now, TOWER_DEFENSE_ELEMENT_COLORS[event.element], {
            count: 36,
            speed: Math.min(7, event.radius * 2),
            size: 0.6,
            height: 0.4,
            life: 0.8,
          });
          break;
        case "jutsu": {
          const color =
            TOWER_DEFENSE_ELEMENT_COLORS[TD_JUTSU_INFO[event.jutsu].element];
          if (event.jutsu === "fire") {
            for (const target of event.points) {
              ring(target.x, target.y, event.radius, now, color, 850);
              burst(target.x, target.y, now, color, {
                count: 18,
                size: 0.5,
                speed: 4,
                height: 0.6,
              });
            }
          } else if (event.jutsu === "lightning") {
            for (let i = 1; i < event.points.length; i++) {
              const from = event.points[i - 1],
                to = event.points[i];
              if (!from || !to) continue;
              lightning(
                i === 1 && discharge ? discharge : point(from.x, from.y, 1.9, a),
                point(to.x, to.y, 1.3, b),
                now,
                color,
                event.evolved ? 0.26 : 0.14,
              );
            }
          } else if (event.jutsu === "wind") {
            for (const target of event.points)
              beam(
                point(event.x, event.y, 1.2, a),
                point(target.x, target.y, 1.2, b),
                now,
                color,
                0.28,
              );
          } else
            ring(
              event.x,
              event.y,
              event.radius,
              now,
              color,
              event.evolved ? 1400 : 800,
            );
          burst(event.x, event.y, now, color, {
            count: event.evolved ? 45 : 24,
            size: 0.4,
            speed: 4,
            height: 0.6,
          });
          break;
        }
        case "art": {
          const colors = {
            fizzle: 0x888888,
            dragon_flame: 0xff7a1a,
            thunder_strike: 0xbfe8ff,
            water_prison: 0x4fc3ff,
            cyclone: 0xc8ffd4,
            mystic_palm: 0x7dff9c,
            earth_dome: 0xc8945a,
          };
          const color = colors[event.art],
            x =
              event.art === "mystic_palm" || event.art === "earth_dome"
                ? hero.x
                : event.x,
            y =
              event.art === "mystic_palm" || event.art === "earth_dome"
                ? hero.y
                : event.y;
          ring(
            x,
            y,
            Math.max(1.3, event.radius),
            now,
            color,
            event.art === "water_prison" ? 3000 : 1100,
            event.art === "water_prison" ? event.radius : 0,
          );
          burst(x, y, now, color, {
            count: event.art === "fizzle" ? 12 : 48,
            size: 0.45,
            speed: 4,
            life: 0.9,
            spread: event.radius,
          });
          if (event.art === "thunder_strike")
            beam(point(x, y, 14, a), point(x, y, 0.2, b), now, color, 0.4, 500);
          if (event.art === "dragon_flame")
            beam(
              point(hero.x, hero.y, 1.6, a),
              point(x, y, 0.5, b),
              now,
              color,
              0.8,
              600,
            );
          break;
        }
        case "ultimate":
          flash = {
            color:
              event.ultimate === "tsukuyomi"
                ? 0xb3001b
                : event.ultimate === "amaterasu"
                  ? 0x2a0033
                  : 0xffffff,
            strength: 0.4,
            life: 650,
            at: now,
          };
          if (event.ultimate === "amaterasu") {
            for (const enemy of state.enemies.slice(0, 80))
              burst(enemy.x, enemy.y, now, 0x6b00b3, {
                count: 5,
                size: 0.5,
                life: 1.2,
              });
          } else
            ring(
              hero.x,
              hero.y,
              event.ultimate === "tsukuyomi" ? 20 : 6,
              now,
              0xb58cff,
              1100,
            );
          break;
        case "substitution":
          burst(hero.x, hero.y, now, 0xd9dce2, {
            count: 32,
            size: 0.8,
            height: 0.5,
            life: 0.8,
          });
          if (event.perfect) ring(hero.x, hero.y, 1.5, now, 0xffffff, 500);
          break;
        case "blink":
          burst(event.fromX, event.fromY, now, 0x9fd8ff, { count: 20, size: 0.4 });
          beam(
            point(event.fromX, event.fromY, 1.3, a),
            point(event.x, event.y, 1.3, b),
            now,
            0xd8f1ff,
            0.3,
            250,
          );
          ring(event.x, event.y, 1, now, 0x9fd8ff, 450);
          break;
        case "frostPulse":
          ring(event.x, event.y, event.radius, now, 0x7fe7ff, 900);
          for (const enemy of state.enemies)
            if (event.ids.includes(enemy.id))
              burst(enemy.x, enemy.y, now, 0xd8fcff, { count: 3, size: 0.3 });
          break;
        case "heroHit":
          burst(hero.x, hero.y, now, 0xff3b3b, { count: 8, height: 1.4 });
          flash = { color: 0xff3b3b, strength: 0.15, life: 160, at: now };
          break;
        case "seal":
          burst(
            hero.x,
            hero.y,
            now,
            [0xff9f43, 0x7bed9f, 0x70a1ff, 0xeccc68][event.count - 1] ?? 0xffffff,
            { count: 8, speed: 1, height: 1.8 },
          );
          break;
        case "bossMove": {
          const enemy = state.enemies.find((e) => e.id === event.id);
          if (!enemy) break;
          ring(
            enemy.x,
            enemy.y,
            event.move === "roar" ? 6 : 2,
            now,
            event.move === "heal" ? 0x7dff9c : 0xff4d4d,
            850,
          );
          if (event.move === "heal" || event.move === "summon")
            burst(enemy.x, enemy.y, now, event.move === "heal" ? 0x7dff9c : 0xd9dce2, {
              count: 24,
              size: 0.5,
            });
          break;
        }
        case "secondWind":
        case "victory":
          flash = { color: 0xfff6c4, strength: 0.6, at: now, life: 1100 };
          ring(hero.x, hero.y, 9, now, 0xffd36b, 1400);
          break;
        case "gameOver":
          flash = { color: 0x000000, strength: 0.5, at: now, life: 1500 };
          break;
        case "loot":
          if (event.collected)
            burst(hero.x, hero.y, now, TOWER_DEFENSE_LOOT_COLORS[event.kind], {
              count: 16,
              height: 1.5,
            });
          break;
        case "throw":
        case "enemyShot":
        case "ryo":
        case "wave":
          break;
      }
    },
    /** Telegraphs and ranges are drawn first so a full cosmetic pool never drops gameplay warnings. */
    render: (
      state: TdState,
      view: {
        reticle: { x: number; y: number } | null;
        mode: "aim" | "blink" | "trap";
      },
      now: number,
      camera: Camera,
      point: Point,
      reduced: boolean,
    ) => {
      pool.begin(camera);
      const disc = (
        x: number,
        y: number,
        radius: number,
        color: number,
        opacity: number,
        edge = true,
        height = 0.04,
      ) =>
        pool.disc(
          point(x, y, height, position),
          radius * TOWER_DEFENSE_UNIT * 2,
          color,
          opacity,
          edge,
        );
      disc(
        0,
        0,
        TD_HERO_ZONE,
        view.mode === "blink" ? 0x9fd8ff : 0xffffff,
        view.mode === "blink" ? 0.7 : 0.12,
      );
      disc(state.hero.x, state.hero.y, state.stats.range, 0x8acbff, 0.34);
      // Mark the defender's footing even when several raiders close in at once.
      if (state.hero.hp > 0) {
        disc(state.hero.x, state.hero.y, 0.83, 0x102140, 0.42, false);
        disc(state.hero.x, state.hero.y, 0.72, 0x88f5ff, 0.95);
      }
      if (view.reticle)
        disc(
          view.reticle.x,
          view.reticle.y,
          0.45,
          view.mode === "trap" ? 0xffb02e : view.mode === "blink" ? 0x9fd8ff : 0xffffff,
          0.95,
        );
      for (const warning of state.telegraphs) {
        const progress = Math.min(
            1,
            (state.tick - warning.start) / Math.max(1, warning.due - warning.start),
          ),
          color = warning.kind === "cataclysm" ? 0xb57cff : 0xff2a2a;
        disc(warning.x, warning.y, warning.radius, color, 0.9);
        disc(
          warning.x,
          warning.y,
          Math.max(0.01, warning.radius * progress),
          color,
          0.24,
          false,
          0.05,
        );
        if (warning.kind === "meteor")
          pool.puff(
            point(
              warning.x + (1 - progress) * 2,
              warning.y,
              0.5 + (1 - progress) * 14,
              position,
            ),
            1.3,
            0xff7a1a,
            0.95,
          );
        if (warning.kind === "cataclysm")
          pool.puff(
            point(warning.x, warning.y, 2.5, position),
            1 + progress * 4,
            0x6b00b3,
            0.7,
          );
      }
      for (const trap of state.traps)
        disc(
          trap.x,
          trap.y,
          0.25,
          0xffb02e,
          reduced ? 0.9 : 0.65 + Math.sin(now / 120) * 0.25,
        );
      for (const item of state.loot)
        pool.puff(
          point(
            item.x,
            item.y,
            0.7 + (reduced ? 0 : Math.sin(now / 180 + item.id) * 0.1),
            position,
          ),
          0.65,
          TOWER_DEFENSE_LOOT_COLORS[item.kind],
          Math.min(1, (item.expires - state.tick) / 15),
        );
      for (let slot = 0; slot < state.stats.sentrySlots; slot++) {
        const at = tdSentryPosition(slot),
          sentry = state.sentries[slot];
        if (!sentry) disc(at.x, at.y, 0.35, 0xffffff, 0.3);
        else if (sentry.type === "sensor" || sentry.type === "frost") {
          const phase = reduced ? 1 : ((now + slot * 317) % 2400) / 2400;
          disc(
            at.x,
            at.y,
            tdSentryRange(sentry) * phase,
            sentry.type === "sensor" ? 0xd38cff : 0x7fe7ff,
            reduced ? 0.34 : (1 - phase) * 0.4,
          );
        }
      }
      for (const vortex of state.vortices) {
        const color = vortex.kind === "tempest" ? 0x9fffd0 : 0xe2ffe9;
        for (let arm = 0; arm < 3; arm++)
          for (let step = 0; step < 14; step++) {
            const f = step / 14,
              angle = (reduced ? 0 : now / 120) + (arm * Math.PI * 2) / 3 + f * 5;
            point(
              vortex.x + Math.cos(angle) * vortex.radius * f,
              vortex.y + Math.sin(angle) * vortex.radius * f,
              0.2 + f * 1.4,
              a,
            );
            const g = (step + 1) / 14,
              next = angle + 5 / 14;
            point(
              vortex.x + Math.cos(next) * vortex.radius * g,
              vortex.y + Math.sin(next) * vortex.radius * g,
              0.2 + g * 1.4,
              b,
            );
            pool.beam(a, b, 0.15, color, 0.7);
          }
      }
      for (const enemy of state.enemies) {
        if (enemy.boss || enemy.elite)
          disc(
            enemy.x,
            enemy.y,
            enemy.size * (enemy.boss ? 0.9 : 0.7),
            enemy.boss
              ? enemy.enraged
                ? 0xff2a2a
                : 0xffd36b
              : TD_AFFIX_TINTS[enemy.affixes[0] ?? "armored"],
            0.6,
          );
        if (enemy.ward)
          disc(
            enemy.x,
            enemy.y,
            enemy.size * 0.55,
            TOWER_DEFENSE_ELEMENT_COLORS[enemy.ward],
            0.55,
          );
        if (enemy.id === state.focusId)
          disc(enemy.x, enemy.y, enemy.size * 0.7, 0xffd34d, 0.9);
        if (tdIsPhased(state, enemy))
          pool.puff(
            point(enemy.x, enemy.y, enemy.size * 1.4, position),
            enemy.size * 1.6,
            0xbda6ff,
            0.3,
          );
        if (state.tick < enemy.frozenUntil || state.tick < enemy.chillUntil)
          disc(enemy.x, enemy.y, enemy.size * 0.5, 0xa2e9ff, 0.8);
        if (state.tick < enemy.stunUntil)
          pool.puff(
            point(enemy.x, enemy.y, enemy.size * 3, position),
            0.35,
            0xfff082,
            0.95,
          );
        if (state.tick < enemy.burnUntil || state.tick < enemy.flameUntil)
          pool.puff(
            point(enemy.x, enemy.y, enemy.size * 1.2, position),
            enemy.size,
            state.tick < enemy.flameUntil ? 0x6b00b3 : 0xff7a1a,
            0.45,
          );
      }
      if (state.wave >= 50) {
        const color =
          state.wave >= 500
            ? hue.setHSL((now / 8000) % 1, 1, 0.5).getHex()
            : state.wave >= 300
              ? 0xb07cff
              : state.wave >= 150
                ? 0xffa53d
                : 0x5ab0ff;
        disc(
          state.hero.x,
          state.hero.y,
          0.9 + Math.min(1.2, state.wave / 400),
          color,
          0.25,
          false,
          0.1,
        );
      }
      if (state.tick < state.hero.subUntil)
        disc(state.hero.x, state.hero.y, 0.95, 0xffffff, 0.8);
      if (state.tick < state.hero.rageUntil)
        disc(state.hero.x, state.hero.y, 1.2, 0xff3b3b, 0.4, false);
      dome.visible = state.tick < state.hero.domeUntil;
      dome.position.copy(point(state.hero.x, state.hero.y));
      dome.scale.set(2.25, 2.5, 2.25);
      for (let i = rings.length - 1; i >= 0; i--) {
        const value = rings[i];
        if (!value) continue;
        const phase = (now - value.at) / value.life;
        if (phase >= 1) {
          rings.splice(i, 1);
          continue;
        }
        disc(
          value.x,
          value.y,
          reduced ? value.radius : value.from + (value.radius - value.from) * phase,
          value.color,
          (1 - phase) * 0.85,
        );
      }
      for (let i = beams.length - 1; i >= 0; i--) {
        const value = beams[i];
        if (!value) continue;
        const phase = (now - value.at) / value.life;
        if (phase >= 1) {
          beams.splice(i, 1);
          continue;
        }
        pool.beam(value.from, value.to, value.width, value.color, (1 - phase) * 0.95);
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        if (!p) continue;
        const age = (now - p.at) / 1000;
        if (age >= p.life) {
          particles.splice(i, 1);
          continue;
        }
        const t = reduced ? 0 : age;
        pool.puff(
          point(
            p.x + p.vx * t,
            p.y + p.vy * t,
            Math.max(0.05, p.height + p.vz * t - 3 * t * t),
            position,
          ),
          p.size * (1 + t),
          p.color,
          (1 - age / p.life) * 0.8,
        );
      }
      pool.commit();
      return flash
        ? {
            color: flash.color,
            alpha: Math.max(0, 1 - (now - flash.at) / flash.life) * flash.strength,
          }
        : undefined;
    },
    dispose: () => {
      particles.length = rings.length = beams.length = 0;
      pool.dispose();
      dome.geometry.dispose();
      dome.material.dispose();
      container.removeFromParent();
    },
  };
};

type Point = (x: number, y: number, above?: number, target?: Vector3) => Vector3;
type Particle = {
  x: number;
  y: number;
  height: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  color: number;
  at: number;
};
type Ring = {
  x: number;
  y: number;
  radius: number;
  from: number;
  color: number;
  at: number;
  life: number;
};
type Beam = {
  from: Vector3;
  to: Vector3;
  width: number;
  color: number;
  at: number;
  life: number;
};
