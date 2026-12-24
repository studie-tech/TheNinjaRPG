import { Color, Group, TOUCH, Vector3 } from "three";
import type { CsSfx } from "@/drizzle/constants";
import {
  CS_SPAWN_DISTANCE,
  CS_STAGE_INFO,
  CS_TARGET_RANGE,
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
import { MAX_FRAME_RATE, waitingFrameRate } from "@/libs/rendering/frameLoop";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { bindArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import { createChakraStormActors } from "@/libs/rendering/world3d/chakraStormActors";
import { createChakraStormEffects } from "@/libs/rendering/world3d/chakraStormEffects";
import { createChakraStormModels } from "@/libs/rendering/world3d/chakraStormModels";
import models from "@/libs/rendering/world3d/chakraStormModels.json";
import { createChakraStormOverlay } from "@/libs/rendering/world3d/chakraStormOverlay";
import {
  CHAKRA_STORM_MARGIN,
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
  createTravelPose,
  createTravelTurn,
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
import { configureMapControls } from "@/libs/rendering/world3d/mapControls";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { lightOutdoorScene } from "@/libs/rendering/world3d/outdoorLight";
import { createWorldScene, startMinigameFrames } from "@/libs/rendering/world3d/scene";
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
  /** Keyboard rotation about the hero, independent of the recorded move. */
  turn?: number;
}

// Show approaching enemies on the long side of a 4:3 field. Limit the
// ground diagonal so a corner orbit cannot expose the edge of the terrain.
const fieldSpan = 1.5 * CS_SPAWN_DISTANCE * UNIT;
const fieldWidth = (aspect: number, polar: number, zoom: number) =>
  Math.min(
    fieldSpan * Math.max(1, aspect),
    (2 * (CHAKRA_STORM_MARGIN - 3) * UNIT * zoom) /
      Math.hypot(1, 1 / (aspect * Math.cos(polar))),
  );

/** Present scouting with native terrain, modular raiders, physical pickups and metric attack telegraphs. */
export const createChakraStormScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  sources?: CharacterModelSources;
  onError: (error: unknown) => void;
  seed: string;
  stage: CsStage;
  appearance?: SpriteAppearance;
  onFrame: (delta: number, yaw: number) => void;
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
  const { controls, camera } = game;
  configureMapControls(controls);
  controls.stopListenToKeyEvents();
  controls.enablePan = false;
  controls.mouseButtons.LEFT = null;
  controls.touches.ONE = null;
  controls.touches.TWO = TOUCH.DOLLY_ROTATE;
  controls.rotateSpeed = 0.61;
  controls.zoomSpeed = 1.8;
  controls.minPolarAngle = 0.28;
  controls.maxPolarAngle = 1.04;
  controls.minZoom = 0.82;
  controls.maxZoom = 3;
  camera.position.set(0, 30, 26);
  controls.update();
  game.scene.fog = null;
  game.canvas.setAttribute(
    "aria-label",
    "Chakra Storm battlefield. Move with arrows, WASD or drag. Right-drag or Q and E to turn. Scroll or pinch to zoom.",
  );
  const motion = matchMedia("(prefers-reduced-motion: reduce)"),
    effects = createChakraStormEffects(),
    meters = createWorldCombatMeters(),
    heroRoot = new Group(),
    target = controls.target,
    cameraOffset = new Vector3(),
    background = new Color(),
    stage = CS_STAGE_INFO[options.stage],
    climate =
      stage.biome === "snow"
        ? "winter"
        : stage.biome === "dessert"
          ? "arid"
          : "temperate",
    daylight = { sun: 0.74, ambient: 1 },
    dusk = new Color(stage.dusk),
    sounds = new Map<string, number>();
  const silhouette = createCharacterOcclusion(heroRoot);
  heroRoot.scale.setScalar(1.5);
  game.scene.add(heroRoot, effects.container, meters.container, silhouette.container);
  let meterIds = new Set<number>(),
    wake = () => {},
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
    hero:
      | (Awaited<ReturnType<typeof createCharacterModelMotion>> & {
          finishPoseBlend?: () => void;
        })
      | undefined,
    overlay: ReturnType<typeof createChakraStormOverlay> | undefined,
    feedback: ReturnType<typeof createWorldCombatFeedback> | undefined,
    weather: ReturnType<typeof createWorldWeather3d> | undefined;
  const report = (error: unknown) => {
    if (!signal.aborted)
      reportRendererFailure(error, { surface: "chakra-storm", phase: "init" });
  };
  const dispose = () => {
    if (signal.aborted) return;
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
      initialSpan = fieldWidth(
        initialWidth / initialHeight,
        controls.getPolarAngle(),
        camera.zoom,
      ),
      actorProjection = projectedHumanScale(Math.sin(controls.getPolarAngle())),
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
      turnHero = createTravelTurn(),
      pose = createTravelPose(),
      hud = overlay,
      numbers = feedback,
      sky = weather;
    const project = (x: number, y: number, above = 0) => {
      const p = world.point(x, y, above).project(game.camera);
      return p.set(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, p.z);
    };
    wake = startMinigameFrames({
      game,
      signal,
      motion,
      onError: options.onError,
      frameRate: () => {
        const initial = options.getView();
        return initial.state?.draft && !initial.state.over
          ? waitingFrameRate(motion.matches || !game.visualEffects.spriteAnimations)
          : MAX_FRAME_RATE;
      },
      render: (frame, delta, stop) => {
        const { now } = frame;
        const turn = options.getView().turn;
        if (turn) controls.rotateLeft(turn * delta * 2.2);
        options.onFrame(delta, controls.getAzimuthalAngle());
        const view = options.getView(),
          state = view.state,
          rect = game.canvas.getBoundingClientRect();
        width = Math.max(1, rect.width);
        height = Math.max(1, rect.height);
        if (!state) {
          game.renderNow(frame);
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

        // Translate both ends of the orbit together, preserving the player's
        // heading, elevation and zoom while following the interpolated feet.
        cameraOffset.subVectors(camera.position, target);
        target.set(heroX * UNIT, 1.1, -heroY * UNIT);
        camera.position.copy(target).add(cameraOffset);
        const polar = controls.getPolarAngle();
        const aspect = width / height;
        const spanX = fieldWidth(aspect, polar, camera.zoom);
        camera.right = spanX / 2;
        camera.left = -camera.right;
        camera.top = camera.right / aspect;
        camera.bottom = -camera.top;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        const pixelsPerMetre = (width * camera.zoom) / spanX,
          actorProjection = projectedHumanScale(Math.sin(polar)),
          modelPixels = pixelsPerMetre * game.modelPixelRatio * actorProjection,
          heroPixels = 2.7 * modelPixels;
        heroDetail = characterModelDetail(heroPixels, heroDetail, game.detail.models);
        player.setDetail(heroDetail, heroPixels);
        const liveIds = crowd.sync(state, delta, now);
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
        for (const id of meterIds) if (!liveIds.has(id)) meters.remove(String(id));
        meterIds = liveIds;
        const fighters: CombatMeterFighter[] = [];
        let closest = CS_TARGET_RANGE ** 2,
          heading: number | undefined;
        for (const enemy of state.enemies)
          if (enemy.hp > 0) {
            const id = String(enemy.id),
              at = crowd.records.get(enemy.id) ?? enemy;
            if (!walking && !state.over) {
              const x = at.x - heroX,
                y = at.y - heroY,
                distance = x * x + y * y;
              if (distance < closest) {
                closest = distance;
                heading = Math.atan2(x, -y);
              }
            }
            meters.set(id, { health: enemy.hp / enemy.maxHp });
            fighters.push({
              id,
              head: world.point(at.x, at.y, (3 * enemy.radius) / 0.4),
              visible: true,
              show: enemy.elite || enemy.kind === "boss" || enemy.hp < enemy.maxHp,
            });
          }
        // A stationary caster guards the nearest threat. Movement always owns the facing.
        const facing = CS_DIRECTIONS[state.hero.facing];
        if (walking && facing) heading = Math.atan2(facing.x, -facing.y);
        turnHero(heroRoot, heading ?? heroRoot.rotation.y, now, reduced, 135);
        const guard = heading === undefined ? "idle" : "combat",
          cued = now < heroCueUntil,
          animation: CharacterAnimationName =
            state.over && !state.won
              ? "die"
              : cued && heroCue === "hurt"
                ? "hurt"
                : walking
                  ? "walk"
                  : cued
                    ? heroCue
                    : guard;
        const blending = pose(player.root, animation, now, reduced, () =>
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
            animation === "walk" || animation === "combat" || animation === "idle",
            animation === "walk" ? stride : undefined,
          ),
        );
        if (blending) player.finishPoseBlend?.();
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
        lightOutdoorScene(game, target, sun, daylight, undefined, climate);
        game.lighting.sun.color.lerp(dusk, sun.warmth * 0.35);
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
        game.renderNow(frame);
        if (
          overAt !== undefined &&
          now - overAt > 2500 &&
          (animation !== "die" ||
            reduced ||
            now - overAt >= player.duration("die") * 1000)
        ) {
          stop();
        }
      },
    });
    return {
      dispose,
      setPaused: (paused: boolean) => {
        controls.enabled = !paused;
        game.setPaused(paused);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

const heroActions = ["idle", "walk", "spellcast", "hurt", "die"] as const;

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
