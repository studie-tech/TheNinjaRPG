import {
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Plane,
  Quaternion,
  Vector3,
} from "three";
import type { TdSfx } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import {
  MAX_FRAME_RATE,
  renderingFrames,
  waitingFrameRate,
} from "@/libs/rendering/frameLoop";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { towerDefenseEventSound } from "@/libs/rendering/towerDefensePresentation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { createCharacterCrowd } from "@/libs/rendering/world3d/characterCrowd";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createWorldCombatFeedback } from "@/libs/rendering/world3d/combatFeedback";
import {
  type CombatMeterFighter,
  createWorldCombatMeters,
} from "@/libs/rendering/world3d/combatMeters";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { createTowerDefenseActors } from "@/libs/rendering/world3d/towerDefenseActors";
import { createWorldTowerDefenseEffects } from "@/libs/rendering/world3d/towerDefenseEffects";
import { createTowerDefenseModels } from "@/libs/rendering/world3d/towerDefenseModels";
import models from "@/libs/rendering/world3d/towerDefenseModels.json";
import { createTowerDefenseOverlay } from "@/libs/rendering/world3d/towerDefenseOverlay";
import {
  createWorldTowerDefenseTerrain,
  TOWER_DEFENSE_UNIT,
} from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_TICK_SECONDS } from "@/libs/towerDefense/balance";
import { tdStageForWave } from "@/libs/towerDefense/content";
import type { TdEvent, TdState } from "@/libs/towerDefense/sim";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

export { towerDefenseEventSound as eventSound } from "@/libs/rendering/towerDefensePresentation";

/** Live state reaches the arena without scheduling a React render. */
export interface TowerDefenseSceneView {
  state: TdState | null;
  /** Real seconds simulated past the current tick. */
  pending: number;
  reticle: { x: number; y: number } | null;
  mode: "aim" | "blink" | "trap";
}

/** Present the deterministic defence simulation with native hex ground, modular crowds and physical sentries. */
export const createTowerDefenseScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  sources?: CharacterModelSources;
  onError: (error: unknown) => void;
  seed: string;
  appearance?: SpriteAppearance;
  onFrame: (delta: number) => void;
  playSound?: (cue: TdSfx, volume: number) => void;
  getView: () => TowerDefenseSceneView;
  onTap: (
    point: { x: number; y: number },
    hit: { enemyId?: number; lootId?: number },
  ) => void;
}) => {
  options.signal.throwIfAborted();
  const owner = new AbortController(),
    signal = owner.signal,
    game = createWorldScene({
      ...options,
      signal,
      surface: "tower-defense",
      height: () => Math.max(1, options.mount.clientHeight),
    });
  game.controls.enabled = false;
  game.scene.fog = null;
  game.canvas.setAttribute(
    "aria-label",
    "Shuriken Siege battlefield. Select an enemy, aim, blink or place a trap.",
  );
  const motion = matchMedia("(prefers-reduced-motion: reduce)"),
    effects = createWorldTowerDefenseEffects(),
    meters = createWorldCombatMeters(),
    heroRoot = new Group();
  heroRoot.scale.setScalar(1.5);
  game.scene.add(effects.container, meters.container, heroRoot);
  let wake = () => {},
    disposed = false,
    unsubscribe: (() => void) | undefined,
    last = 0,
    presented = -Infinity,
    overAt: number | undefined,
    width = 1,
    height = 1,
    pixelsPerMetre = 1,
    heroX = 0,
    heroY = 0,
    heroCue: CharacterAnimationName = "combat",
    heroCueAt = 0,
    heroCueUntil = 0,
    lastHeroThrow = -Infinity;
  const sounds = new Map<string, number>(),
    target = new Vector3(),
    groundPlane = new Plane(new Vector3(0, 1, 0), 0),
    background = new Color(),
    tint = new Color(),
    appearance = options.appearance ?? resolveSpriteAppearance({ gender: "Male" });
  let terrain: Awaited<ReturnType<typeof createWorldTowerDefenseTerrain>> | undefined,
    actors: Awaited<ReturnType<typeof createTowerDefenseActors>> | undefined,
    props: Awaited<ReturnType<typeof createTowerDefenseModels>> | undefined,
    hero: Awaited<ReturnType<typeof createCharacterModelMotion>> | undefined,
    clones: Awaited<ReturnType<typeof createClones>> | undefined,
    overlay: ReturnType<typeof createTowerDefenseOverlay> | undefined,
    feedback: ReturnType<typeof createWorldCombatFeedback> | undefined;
  const report = (error: unknown) => {
    if (!signal.aborted)
      reportRendererFailure(error, { surface: "tower-defense", phase: "init" });
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe?.();
    unsubscribe = undefined;
    owner.abort();
    terrain?.dispose();
    actors?.dispose();
    props?.dispose();
    hero?.dispose();
    clones?.dispose();
    effects.dispose();
    meters.dispose();
    overlay?.dispose();
    feedback?.dispose();
    game.canvas.removeEventListener("pointerdown", onPointer);
    motion.removeEventListener("change", wake);
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  const screen = (x: number, y: number, above = 0) => {
    if (!terrain) return new Vector3();
    const p = terrain.point(x, y, above).project(game.camera);
    return p.set(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, p.z);
  };
  const onPointer = (event: PointerEvent) => {
    if (event.button !== 0 || !terrain || !actors) return;
    const state = options.getView().state;
    if (!state || !game.rayAt(event).ray.intersectPlane(groundPlane, target)) return;
    const point = {
        x: target.x / TOWER_DEFENSE_UNIT,
        y: -target.z / TOWER_DEFENSE_UNIT,
      },
      rect = game.canvas.getBoundingClientRect(),
      x = event.clientX - rect.left,
      y = event.clientY - rect.top;
    let enemyId: number | undefined,
      lootId: number | undefined,
      closest = 1.2;
    for (const item of state.loot) {
      const p = screen(item.x, item.y, 0.7);
      if (Math.hypot(p.x - x, p.y - y) < 0.9 * TOWER_DEFENSE_UNIT * pixelsPerMetre)
        lootId = item.id;
    }
    for (const enemy of state.enemies) {
      const at = actors.records.get(enemy.id) ?? enemy,
        p = screen(at.x, at.y, enemy.size * 1.5),
        distance =
          Math.hypot(p.x - x, p.y - y) /
          (Math.max(0.8, enemy.size) * TOWER_DEFENSE_UNIT * pixelsPerMetre);
      if (distance < closest) {
        closest = distance;
        enemyId = enemy.id;
      }
    }
    options.onTap(point, { enemyId, lootId });
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  try {
    overlay = createTowerDefenseOverlay(options.mount);
    feedback = createWorldCombatFeedback({
      signal,
      invalidate: () => wake(),
      onError: report,
      unit: 1.2,
    });
    game.scene.add(feedback.container);
    const initialWidth = Math.max(1, game.canvas.clientWidth),
      initialHeight = Math.max(1, game.canvas.clientHeight),
      initialSpan = Math.max(28.5, (22.5 * initialWidth) / initialHeight),
      initialDetail = characterModelDetail((2.7 * initialWidth) / initialSpan),
      crowdOptions = {
        detail: initialDetail,
        invalidate: () => wake(),
        onError: report,
      };
    let heroDetail = initialDetail;
    const results = await Promise.allSettled([
      createWorldTowerDefenseTerrain(options.seed, signal).then((value) => {
        terrain = value;
        game.scene.add(value.container);
      }),
      createTowerDefenseActors(signal, options.sources, crowdOptions).then((value) => {
        actors = value;
        game.scene.add(value.container);
      }),
      createTowerDefenseModels(models, signal).then((value) => {
        props = value;
        game.scene.add(value.container);
      }),
      createCharacterModelMotion({
        sources: options.sources,
        appearance,
        animation: "combat",
        detail: initialDetail,
        signal,
        invalidate: () => wake(),
        onError: report,
      }).then(async (value) => {
        hero = value;
        heroRoot.add(value.root);
        await Promise.all(
          (["walk", "slash", "spellcast", "hurt", "die"] as const).map((name) =>
            value.prepare(name),
          ),
        );
      }),
      createClones(appearance, signal, options.sources).then((value) => {
        clones = value;
        game.scene.add(value.container);
      }),
      feedback.ready(),
    ]);
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    if (!terrain || !actors || !props || !hero || !clones)
      throw new Error("The battlefield is unavailable");
    const world = terrain,
      crowd = actors,
      equipment = props,
      player = hero,
      ghosts = clones,
      hud = overlay,
      numbers = feedback;
    groundPlane.constant = -world.point(0, 0).y;
    const cueHero = (name: CharacterAnimationName, now: number) => {
      heroCue = name;
      heroCueAt = now;
      heroCueUntil = now + Math.max(300, player.duration(name) * 1000);
    };
    const event = (value: TdEvent, state: TdState, now: number) => {
      const sound = towerDefenseEventSound(value);
      if (sound && options.playSound) {
        const [name, volume, gap] = sound,
          key = `${value.type}:${name}`;
        if (now - (sounds.get(key) ?? -Infinity) >= gap) {
          sounds.set(key, now);
          options.playSound(name, volume);
        }
      }
      effects.event(
        value,
        state,
        now,
        world.point,
        value.type === "jutsu" && value.from === "sentry"
          ? equipment.discharge(value.x, value.y)
          : undefined,
      );
      hud.event(value, now);
      if (value.type === "throw" || value.type === "enemyShot") {
        equipment.launch(value, state, world.point, crowd.records, {
          x: heroX,
          y: heroY,
        });
        if (value.type === "enemyShot") crowd.attack(value.sourceId, now);
        else if (value.from === "hero") {
          lastHeroThrow = now;
          const to = crowd.records.get(value.targetId);
          if (to) heroRoot.rotation.y = Math.atan2(to.x - heroX, -(to.y - heroY));
          if (now > heroCueUntil - 120) cueHero("slash", now);
        }
      } else if (value.type === "hit" && value.amount > 0) {
        const at = crowd.records.get(value.targetId) ?? value,
          p = world.point(at.x, at.y, 2);
        numbers.show({
          userId: String(value.targetId),
          x: p.x,
          y: p.y,
          z: p.z,
          amount: -value.amount,
          severity: value.crit ? "crushing" : "light",
          dirX: 0,
          dirZ: 0,
        });
      } else if (value.type === "heroHit") cueHero("hurt", now);
      else if (
        value.type === "art" ||
        value.type === "ultimate" ||
        (value.type === "jutsu" && value.from === "hero")
      )
        cueHero("spellcast", now);
    };
    const meterIds = new Set<string>();
    const tick = (now: number) => {
      if (disposed || !game.isActive()) {
        unsubscribe?.();
        unsubscribe = undefined;
        last = 0;
        return;
      }
      const initial = options.getView(),
        rate =
          initial.state?.offer && !initial.state.over
            ? waitingFrameRate(motion.matches || !game.visualEffects.spriteAnimations)
            : MAX_FRAME_RATE;
      if (now - presented < renderingFrames.minimumInterval(rate)) return;
      const startedAt = performance.now(),
        delta = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = presented = now;
      try {
        options.onFrame(delta);
        const view = options.getView(),
          state = view.state,
          rect = game.canvas.getBoundingClientRect();
        width = Math.max(1, rect.width);
        height = Math.max(1, rect.height);
        const spanX = Math.max(28.5, (22.5 * width) / height),
          spanY = (spanX * height) / width;
        game.camera.left = -spanX / 2;
        game.camera.right = spanX / 2;
        game.camera.top = spanY / 2;
        game.camera.bottom = -spanY / 2;
        game.camera.position.set(0, 30, 18);
        game.camera.lookAt(0, 0, 0);
        game.controls.target.set(0, 0, 0);
        game.camera.zoom = 1;
        game.camera.updateProjectionMatrix();
        game.camera.updateMatrixWorld(true);
        pixelsPerMetre = width / spanX;
        heroDetail = characterModelDetail(2.7 * pixelsPerMetre, heroDetail);
        hero?.setDetail(heroDetail);
        if (!state) {
          game.renderNow({ now, startedAt, rate });
          return;
        }
        const reduced = motion.matches || !game.visualEffects.spriteAnimations,
          smoothing = 1 - Math.exp(-delta * 18),
          snap = Math.hypot(state.hero.x - heroX, state.hero.y - heroY) > 3;
        heroX += (state.hero.x - heroX) * (snap ? 1 : smoothing);
        heroY += (state.hero.y - heroY) * (snap ? 1 : smoothing);
        heroRoot.position.copy(world.point(heroX, heroY));
        crowd.sync(state, delta, now);
        equipment.sync(state, world.point, crowd.records);
        numbers.animate(now, reduced, pixelsPerMetre, game.camera);
        for (const value of state.events) event(value, state, now);
        state.events.length = 0;
        if (state.over) overAt ??= now;
        else overAt = undefined;
        if (now - lastHeroThrow > 1200) {
          let closest = Infinity;
          for (const enemy of state.enemies) {
            const at = crowd.records.get(enemy.id) ?? enemy,
              distance = (at.x - heroX) ** 2 + (at.y - heroY) ** 2;
            if (distance < closest) {
              closest = distance;
              heroRoot.rotation.y = Math.atan2(at.x - heroX, -(at.y - heroY));
            }
          }
        }
        const cued = now < heroCueUntil,
          animation = state.over && !state.won ? "die" : cued ? heroCue : "combat";
        player.render(
          animation,
          animation === "die"
            ? reduced
              ? player.duration("die")
              : (now - (overAt ?? now)) / 1000
            : reduced
              ? 0
              : cued
                ? (now - heroCueAt) / 1000
                : now / 1000,
          !cued && animation !== "die",
        );
        crowd.render(state, now, reduced, world.point, pixelsPerMetre);
        ghosts.render(state, now, reduced, world.point, heroX, heroY);
        equipment.render(
          state.tick + Math.min(1, view.pending / TD_TICK_SECONDS),
          now,
          reduced,
          world.point,
          crowd.records,
          { x: heroX, y: heroY },
        );
        const fighters: CombatMeterFighter[] = [],
          liveIds = new Set(state.enemies.map((enemy) => String(enemy.id)));
        for (const id of meterIds)
          if (!liveIds.has(id)) {
            meters.remove(id);
            meterIds.delete(id);
          }
        for (const enemy of state.enemies) {
          const id = String(enemy.id),
            at = crowd.records.get(enemy.id) ?? enemy;
          meterIds.add(id);
          meters.set(id, {
            health: enemy.hp / enemy.maxHp,
            ...(enemy.maxShield > 0 ? { chakra: enemy.shield / enemy.maxShield } : {}),
          });
          fighters.push({
            id,
            head: world.point(at.x, at.y, 3 * enemy.size * (enemy.boss ? 1.25 : 1)),
            visible: true,
            show:
              enemy.hp < enemy.maxHp || enemy.boss || enemy.elite || enemy.shield > 0,
          });
        }
        meters.render(fighters, game.camera, pixelsPerMetre, delta * 1000, reduced);
        const stage = tdStageForWave(state.wave),
          dream = state.tick < state.tsukuyomiUntil;
        background.setHex(dream ? 0x8b0f2e : stage.sky);
        game.scene.background = background;
        tint.setHex(stage.ground);
        game.lighting.sun.color.copy(tint);
        game.lighting.sun.position.set(20, 34, 20);
        game.lighting.sun.intensity = game.visualEffects.sunlight ? 2.8 : 0;
        game.lighting.ambient.intensity = 1.7;
        game.setShadows(game.visualEffects.shadows && game.visualEffects.sunlight);
        const flash = effects.render(
          state,
          view,
          now,
          game.camera,
          world.point,
          reduced,
        );
        hud.render({
          state,
          now,
          reduced,
          width,
          height,
          project: screen,
          actors: crowd.records,
          flash,
        });
        game.renderNow({ now, startedAt, rate });
        if (overAt !== undefined && now - overAt > 2000) {
          unsubscribe?.();
          unsubscribe = undefined;
          last = 0;
        }
      } catch (error) {
        unsubscribe?.();
        unsubscribe = undefined;
        options.onError(error);
      }
    };
    wake = () => {
      if (disposed || !game.isActive()) {
        unsubscribe?.();
        unsubscribe = undefined;
        return;
      }
      if (!unsubscribe) {
        last = 0;
        presented = -Infinity;
        unsubscribe = renderingFrames.subscribe(tick);
      }
    };
    game.canvas.addEventListener("pointerdown", onPointer);
    game.setOnChange(wake);
    motion.addEventListener("change", wake);
    wake();
    return { dispose, setPaused: game.setPaused };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** Clone decoys share the hero's complete outfit and one pose table; translucent instance materials are scene-owned. */
const createClones = async (
  appearance: SpriteAppearance,
  signal: AbortSignal,
  sources?: CharacterModelSources,
) => {
  const model = await loadCharacterModelAppearance(appearance, "walk", signal, {
    sources,
  });
  let crowd: ReturnType<typeof createCharacterCrowd>;
  try {
    crowd = createCharacterCrowd(model, [model.clip], 6);
  } catch (error) {
    model.dispose();
    throw error;
  }
  crowd.container.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = false;
    for (const material of Array.isArray(node.material)
      ? node.material
      : [node.material])
      if (
        material instanceof MeshStandardMaterial ||
        material instanceof MeshBasicMaterial
      ) {
        material.transparent = true;
        material.opacity = 0.5;
        material.depthWrite = false;
        material.color.multiply(new Color(0x9fbfff));
      }
  });
  const matrix = new Matrix4(),
    position = new Vector3(),
    q = new Quaternion(),
    up = new Vector3(0, 1, 0),
    scale = new Vector3(1.5, 1.5, 1.5);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    crowd.dispose();
    model.dispose();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  return {
    container: crowd.container,
    dispose,
    render: (
      state: TdState,
      now: number,
      reduced: boolean,
      point: (x: number, y: number, above?: number, target?: Vector3) => Vector3,
      heroX: number,
      heroY: number,
    ) => {
      crowd.begin();
      if (state.tick < state.clonesUntil)
        for (let i = 0; i < 6; i++) {
          const angle = (i * Math.PI) / 3 + (reduced ? 0 : now / 1500);
          point(
            heroX + Math.cos(angle) * 1.6,
            heroY + Math.sin(angle) * 1.6,
            0,
            position,
          );
          q.setFromAxisAngle(up, -angle);
          crowd.add(
            matrix.compose(position, q, scale),
            "walk",
            reduced ? 0 : now / 1000 + i * 0.13,
          );
        }
      crowd.commit();
    },
  };
};
