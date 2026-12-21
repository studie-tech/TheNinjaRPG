import { Color, Group, Vector3 } from "three";
import type { CsSfx } from "@/drizzle/constants";
import {
  CS_ARENA_HALF,
  CS_STAGE_INFO,
  CS_TICK_SECONDS,
  type CsStage,
} from "@/libs/chakraStorm/content";
import {
  CS_DIRECTIONS,
  type CsState,
  csHeroDestination,
  csInPond,
  csSeconds,
} from "@/libs/chakraStorm/sim";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { chakraStormSun, eventSound } from "@/libs/rendering/chakraStormPresentation";
import {
  MAX_FRAME_RATE,
  renderingFrames,
  waitingFrameRate,
} from "@/libs/rendering/frameLoop";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { bindArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import { createChakraStormActors } from "@/libs/rendering/world3d/chakraStormActors";
import { createChakraStormEffects } from "@/libs/rendering/world3d/chakraStormEffects";
import { createChakraStormModels } from "@/libs/rendering/world3d/chakraStormModels";
import models from "@/libs/rendering/world3d/chakraStormModels.json";
import { createChakraStormOverlay } from "@/libs/rendering/world3d/chakraStormOverlay";
import {
  createChakraStormTerrain,
  CHAKRA_STORM_UNIT as UNIT,
} from "@/libs/rendering/world3d/chakraStormTerrain";
import {
  characterModelDetail,
  projectedHumanScale,
} from "@/libs/rendering/world3d/characterDetail";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createCharacterOcclusion } from "@/libs/rendering/world3d/characterOcclusion";
import {
  characterWalkCycles,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import { createWorldCombatFeedback } from "@/libs/rendering/world3d/combatFeedback";
import {
  type CombatMeterFighter,
  createWorldCombatMeters,
} from "@/libs/rendering/world3d/combatMeters";
import {
  type FittedCombatOptions,
  loadFittedCombatMotion,
  unarmedGuard,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

export { eventSound } from "@/libs/rendering/chakraStormPresentation";

/** Live deterministic state reaches the arena without scheduling React renders. */
export interface ChakraStormSceneView {
  state: CsState | null;
  /** Real seconds simulated past the current tick. */
  pending: number;
}

/** Present scouting with native terrain, modular raiders, physical pickups and metric attack telegraphs. */
export const createChakraStormScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  sources?: CharacterModelSources;
  onError: (error: unknown) => void;
  seed: string;
  stage: CsStage;
  appearance?: SpriteAppearance;
  onFrame: (delta: number) => void;
  playSound?: (cue: CsSfx, volume: number) => void;
  getView: () => ChakraStormSceneView;
}) => {
  options.signal.throwIfAborted();
  const owner = new AbortController(),
    signal = owner.signal,
    game = createWorldScene({
      ...options,
      signal,
      surface: "chakra-storm",
      stencil: true,
      height: () => Math.max(1, options.mount.clientHeight),
    });
  game.controls.enabled = false;
  game.scene.fog = null;
  game.canvas.setAttribute(
    "aria-label",
    "Chakra Storm battlefield. Move with arrow keys, WASD or the battlefield joystick.",
  );
  const motion = matchMedia("(prefers-reduced-motion: reduce)"),
    effects = createChakraStormEffects(),
    meters = createWorldCombatMeters(),
    heroRoot = new Group(),
    target = new Vector3(),
    cameraOffset = new Vector3(0, 30, 18),
    actorProjection = projectedHumanScale(cameraOffset.z / cameraOffset.length()),
    sunOffset = new Vector3(),
    background = new Color(),
    warm = new Color(),
    stage = CS_STAGE_INFO[options.stage],
    dusk = new Color(stage.dusk),
    sounds = new Map<string, number>(),
    meterIds = new Set<string>();
  const silhouette = createCharacterOcclusion(heroRoot);
  heroRoot.scale.setScalar(1.5);
  game.scene.add(heroRoot, effects.container, meters.container, silhouette.container);
  let wake = () => {},
    disposed = false,
    unsubscribe: (() => void) | undefined,
    last = 0,
    presented = -Infinity,
    overAt: number | undefined,
    width = 1,
    height = 1,
    heroX = 0,
    heroY = 0,
    heroSink = 0,
    gait = 0,
    previousX = 0,
    previousY = 0,
    heroCue: CharacterAnimationName = "combat",
    heroCueAt = 0,
    heroCueUntil = 0,
    soundTick = -1,
    lastWhirl = -Infinity,
    lastWade = -Infinity;
  let terrain: Awaited<ReturnType<typeof createChakraStormTerrain>> | undefined,
    actors: Awaited<ReturnType<typeof createChakraStormActors>> | undefined,
    props: Awaited<ReturnType<typeof createChakraStormModels>> | undefined,
    hero: Awaited<ReturnType<typeof createCharacterModelMotion>> | undefined,
    overlay: ReturnType<typeof createChakraStormOverlay> | undefined,
    feedback: ReturnType<typeof createWorldCombatFeedback> | undefined,
    weather: ReturnType<typeof createWorldWeather3d> | undefined;
  const report = (error: unknown) => {
    if (!signal.aborted)
      reportRendererFailure(error, { surface: "chakra-storm", phase: "init" });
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
    silhouette.dispose();
    hero?.dispose();
    effects.dispose();
    meters.dispose();
    overlay?.dispose();
    feedback?.dispose();
    weather?.dispose();
    motion.removeEventListener("change", wake);
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  try {
    overlay = createChakraStormOverlay(options.mount);
    feedback = createWorldCombatFeedback({
      signal,
      invalidate: () => wake(),
      onError: report,
      unit: 1.2,
    });
    game.scene.add(feedback.container);
    weather = createWorldWeather3d({
      scene: game.scene,
      signal,
      invalidate: () => wake(),
      onError: report,
    });
    const initialWidth = Math.max(1, game.canvas.clientWidth),
      initialHeight = Math.max(1, game.canvas.clientHeight),
      initialSpan = 15 * UNIT * Math.max(1, initialWidth / initialHeight),
      initialPixels =
        (2.7 * initialWidth * game.modelPixelRatio * actorProjection) / initialSpan,
      initialDetail = characterModelDetail(
        initialPixels,
        undefined,
        game.detail.models,
      ),
      crowdOptions = {
        modelCeiling: () => game.detail.models,
        detail: initialDetail,
        invalidate: () => wake(),
        onError: report,
      };
    let heroDetail = initialDetail;
    const results = await Promise.allSettled([
      createChakraStormTerrain(options.seed, options.stage, signal).then((value) => {
        terrain = value;
        bindArenaScenery(game, value);
        game.scene.add(value.container);
      }),
      createChakraStormActors(
        options.stage,
        signal,
        options.sources,
        crowdOptions,
      ).then((value) => {
        actors = value;
        game.scene.add(value.container);
      }),
      createChakraStormModels(models, signal).then((value) => {
        props = value;
        game.scene.add(value.container);
      }),
      createHeroMotion({
        sources: options.sources,
        appearance: options.appearance ?? resolveSpriteAppearance({ gender: "Male" }),
        detail: initialDetail,
        height: initialPixels,
        signal,
        invalidate: () => wake(),
        onError: report,
      }).then(async (value) => {
        hero = value;
        heroRoot.add(value.root);
        await Promise.all(heroActions.map((name) => value.prepare(name)));
      }),
      feedback.ready(),
    ]);
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    if (!terrain || !actors || !props || !hero)
      throw new Error("The scouting battlefield is unavailable");
    const world = terrain,
      crowd = actors,
      equipment = props,
      player = hero,
      hud = overlay,
      numbers = feedback,
      sky = weather;
    const project = (x: number, y: number, above = 0) => {
      const p = world.point(x, y, above).project(game.camera);
      return p.set(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, p.z);
    };
    const tick = (now: number) => {
      if (disposed || !game.isActive()) {
        unsubscribe?.();
        unsubscribe = undefined;
        last = 0;
        return;
      }
      const initial = options.getView(),
        rate =
          initial.state?.draft && !initial.state.over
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
        if (!state) {
          game.renderNow({ now, startedAt, rate });
          return;
        }
        const reduced = motion.matches || !game.visualEffects.spriteAnimations,
          live = !state.draft && !state.over,
          ahead = live ? Math.min(1, Math.max(0, view.pending / CS_TICK_SECONDS)) : 0,
          next = live ? csHeroDestination(state) : undefined,
          dx = next ? next.x - state.hero.x : 0,
          dy = next ? next.y - state.hero.y : 0,
          walking = dx * dx + dy * dy > 1e-10;
        heroX = state.hero.x + dx * ahead;
        heroY = state.hero.y + dy * ahead;
        // The legal step includes wading and obstacle clipping. Use its speed for
        // a stable gait even when render frames straddle a simulation tick.
        const stride =
          walking && !reduced && player.strideLengths
            ? travelStride(
                (Math.hypot(dx, dy) * UNIT) / (CS_TICK_SECONDS * heroRoot.scale.x),
              )
            : undefined;
        const travelled = Math.hypot(heroX - previousX, heroY - previousY);
        if (walking && travelled < 3)
          gait += characterWalkCycles(
            travelled * UNIT,
            heroRoot.scale.x,
            delta,
            player.humanBody,
            stride,
            player.strideLengths,
          );
        previousX = heroX;
        previousY = heroY;
        heroSink +=
          ((csInPond(state, heroX, heroY) ? -0.32 : 0) - heroSink) *
          (1 - Math.exp(-delta * 12));
        heroRoot.position.copy(world.point(heroX, heroY, heroSink));
        const facing = CS_DIRECTIONS[state.hero.facing];
        if (facing) heroRoot.rotation.y = Math.atan2(facing.x, -facing.y);
        const spanX = 15 * UNIT * Math.max(1, width / height),
          spanY = 15 * UNIT * Math.max(1, height / width),
          reach = (CS_ARENA_HALF + 8) * UNIT,
          clamp = (value: number, limit: number) =>
            limit <= 0 ? 0 : Math.max(-limit, Math.min(limit, value));
        target.set(
          clamp(heroX * UNIT, reach - spanX / 2),
          1.1,
          clamp(-heroY * UNIT, reach - spanY / 2 / 0.857),
        );
        game.camera.left = -spanX / 2;
        game.camera.right = spanX / 2;
        game.camera.top = spanY / 2;
        game.camera.bottom = -spanY / 2;
        game.camera.zoom = 1;
        game.camera.position.copy(target).add(cameraOffset);
        game.camera.lookAt(target);
        game.controls.target.copy(target);
        game.camera.updateProjectionMatrix();
        game.camera.updateMatrixWorld(true);
        const pixelsPerMetre = width / spanX,
          modelPixels = pixelsPerMetre * game.modelPixelRatio * actorProjection,
          heroPixels = 2.7 * modelPixels;
        heroDetail = characterModelDetail(heroPixels, heroDetail, game.detail.models);
        player.setDetail(heroDetail, heroPixels);
        crowd.sync(state, delta, now);
        numbers.animate(now, reduced, pixelsPerMetre, game.camera);
        let count = 0;
        for (const event of state.events) {
          const sound = eventSound(event);
          if (sound && options.playSound) {
            const [cue, volume, gap] = sound,
              key = `${event.type}:${cue}`;
            if (now - (sounds.get(key) ?? -Infinity) >= gap) {
              sounds.set(key, now);
              options.playSound(cue, volume);
            }
          }
          effects.event(event, state, now);
          if (event.type === "hit") {
            crowd.hit(event.id, now);
            if (++count <= 8 || event.crit) {
              const at = crowd.records.get(event.id) ?? event,
                p = world.point(at.x, at.y, 2);
              numbers.show({
                userId: String(event.id),
                x: p.x,
                y: p.y,
                z: p.z,
                amount: -event.amount,
                severity: event.crit ? "crushing" : "light",
                dirX: 0,
                dirZ: 0,
              });
            }
          } else if (
            event.type === "hurt" ||
            (event.type === "cast" &&
              (event.jutsu === "ember" || event.jutsu === "thunder"))
          ) {
            // The simulation can resolve several hits or auto-casts per gesture.
            // Keep each reaction intact, but let damage interrupt a cast.
            if (now < heroCueUntil && (heroCue === "hurt" || event.type === "cast"))
              continue;
            heroCue = event.type === "hurt" ? "hurt" : "spellcast";
            heroCueAt = now;
            heroCueUntil = now + Math.max(300, player.duration(heroCue) * 1000);
          }
        }
        state.events.length = 0;
        if (state.tick !== soundTick && !state.over && live) {
          soundTick = state.tick;
          const gale = state.jutsu.find((entry) => entry.id === "gale");
          if (gale && now - lastWhirl >= (gale.awakened ? 650 : 900)) {
            lastWhirl = now;
            options.playSound?.("wind", gale.awakened ? 0.16 : 0.12);
          }
          if (walking && csInPond(state, heroX, heroY) && now - lastWade >= 420) {
            lastWade = now;
            options.playSound?.("splash", 0.1);
          }
        }
        if (state.over) overAt ??= now;
        else overAt = undefined;
        const cued = now < heroCueUntil,
          animation: CharacterAnimationName =
            state.over && !state.won
              ? "die"
              : cued && heroCue === "hurt"
                ? "hurt"
                : walking
                  ? "walk"
                  : cued
                    ? heroCue
                    : "combat";
        player.render(
          animation,
          reduced
            ? animation === "die"
              ? player.duration("die")
              : 0
            : animation === "die"
              ? (now - (overAt ?? now)) / 1000
              : animation === "walk"
                ? gait * player.duration("walk")
                : cued
                  ? (now - heroCueAt) / 1000
                  : now / 1000,
          animation === "walk" || animation === "combat",
          animation === "walk" ? stride : undefined,
        );
        silhouette.render();
        crowd.render(state, now, reduced, world.point, game.camera, modelPixels);
        equipment.render(
          state,
          ahead,
          now,
          reduced,
          world.point,
          {
            x: heroX,
            y: heroY,
          },
          pixelsPerMetre * game.modelPixelRatio,
          game.camera,
        );
        const fighters: CombatMeterFighter[] = [],
          liveIds = new Set(
            state.enemies
              .filter((enemy) => enemy.hp > 0)
              .map((enemy) => String(enemy.id)),
          );
        for (const id of meterIds)
          if (!liveIds.has(id)) {
            meters.remove(id);
            meterIds.delete(id);
          }
        for (const enemy of state.enemies)
          if (enemy.hp > 0) {
            const id = String(enemy.id),
              at = crowd.records.get(enemy.id) ?? enemy;
            meterIds.add(id);
            meters.set(id, { health: enemy.hp / enemy.maxHp });
            fighters.push({
              id,
              head: world.point(at.x, at.y, (3 * enemy.radius) / 0.4),
              visible: true,
              show: enemy.elite || enemy.kind === "boss" || enemy.hp < enemy.maxHp,
            });
          }
        meters.render(fighters, game.camera, pixelsPerMetre, delta * 1000, reduced);
        const sun = game.visualEffects.dayNight
          ? chakraStormSun(stage.sun, csSeconds(state), !!stage.endless)
          : chakraStormSun([0.5, 0.5], 0, false);
        background.setHex(
          stage.biome === "snow"
            ? 0xd3dce2
            : stage.biome === "dessert"
              ? 0xd6c6a5
              : 0xa7b493,
        );
        background.multiplyScalar(sun.day);
        game.scene.background = background;
        warm.setHex(0xfff0ce).lerp(dusk, sun.warmth * 0.35);
        game.lighting.sun.color.copy(warm);
        game.lighting.sun.target.position.copy(target);
        game.lighting.sun.position
          .copy(target)
          .add(sunOffset.set(sun.x * 35, sun.z * 35, -sun.y * 35));
        game.lighting.sun.intensity = game.visualEffects.sunlight ? 2.8 * sun.day : 0;
        game.lighting.ambient.intensity = 1.6 * sun.day;
        game.setShadows(game.visualEffects.shadows && game.visualEffects.sunlight);
        sky.update({
          frame: { now, delta, reducedMotion: reduced },
          weather: { kind: "clear", intensity: 0 },
          enabled: game.visualEffects.weather,
          quality: game.quality,
          breezy: game.visualEffects.wind,
          shadows: game.visualEffects.shadows && game.visualEffects.sunlight,
          camera: game.camera,
          target,
          sun,
          brightness: sun.day,
          pixelsPerMetre,
        });
        const flash = effects.render(
          state,
          ahead,
          now,
          game.camera,
          world.point,
          { x: heroX, y: heroY },
          reduced,
        );
        hud.render({
          state,
          now,
          reduced,
          width,
          height,
          project,
          actors: crowd.records,
          flash,
        });
        game.renderNow({ now, startedAt, rate });
        if (
          overAt !== undefined &&
          now - overAt > 2500 &&
          (animation !== "die" ||
            reduced ||
            now - overAt >= player.duration("die") * 1000)
        ) {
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
    game.setOnChange(wake);
    motion.addEventListener("change", wake);
    wake();
    return { dispose, setPaused: game.setPaused };
  } catch (error) {
    dispose();
    throw error;
  }
};

const heroActions = ["walk", "spellcast", "hurt", "die"] as const;

// Pick the skeleton once, before the first tick. Every item must fit both the
// casting stance and the final fall, including attachments worn on the belt.
const createHeroMotion = async (setup: Omit<FittedCombatOptions, "cues">) => {
  if (unarmedGuard(setup.appearance, "stowed")) {
    const motion = await loadFittedCombatMotion({
      ...setup,
      cues: new Set(heroActions),
    });
    if (motion) return motion;
  }
  setup.signal.throwIfAborted();
  return createCharacterModelMotion({ ...setup, animation: "combat", travel: true });
};
