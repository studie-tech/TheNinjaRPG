import {
  Color,
  Group,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Plane,
  Quaternion,
  Vector3,
} from "three";
import type { TdSfx } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { MAX_FRAME_RATE, waitingFrameRate } from "@/libs/rendering/frameLoop";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { towerDefenseEventSound } from "@/libs/rendering/towerDefensePresentation";
import { bindArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import {
  characterModelDetail,
  projectedHumanScale,
} from "@/libs/rendering/world3d/characterDetail";
import { characterRightHand } from "@/libs/rendering/world3d/characterEquipment";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createCharacterMotionCrowds } from "@/libs/rendering/world3d/characterMotionCrowds";
import { registerDecoySilhouette } from "@/libs/rendering/world3d/characterSilhouette";
import {
  characterWalkCycles,
  createTravelPose,
} from "@/libs/rendering/world3d/characterWalk";
import { createWorldCombatFeedback } from "@/libs/rendering/world3d/combatFeedback";
import {
  type CombatMeterFighter,
  createWorldCombatMeters,
} from "@/libs/rendering/world3d/combatMeters";
import { equippedProjectile } from "@/libs/rendering/world3d/combatStar";
import {
  type FittedCombatOptions,
  loadFittedCombatMotion,
  unarmedGuard,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import type { FittedWalkSource } from "@/libs/rendering/world3d/fittedWalkCrowd";
import { mapTapRadius } from "@/libs/rendering/world3d/mapControls";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import {
  lightOutdoorScene,
  outdoorSunlight,
} from "@/libs/rendering/world3d/outdoorLight";
import { createWorldScene, startMinigameFrames } from "@/libs/rendering/world3d/scene";
import { createTowerDefenseActors } from "@/libs/rendering/world3d/towerDefenseActors";
import { createWorldTowerDefenseEffects } from "@/libs/rendering/world3d/towerDefenseEffects";
import {
  createTowerDefenseModels,
  TOWER_DEFENSE_HERO_HEIGHT,
} from "@/libs/rendering/world3d/towerDefenseModels";
import models from "@/libs/rendering/world3d/towerDefenseModels.json";
import { createTowerDefenseOverlay } from "@/libs/rendering/world3d/towerDefenseOverlay";
import {
  createWorldTowerDefenseTerrain,
  TOWER_DEFENSE_UNIT,
} from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_SPAWN_RADIUS, TD_TICK_SECONDS } from "@/libs/towerDefense/balance";
import { tdStageForWave } from "@/libs/towerDefense/content";
import {
  type TdEvent,
  type TdState,
  tdUltimateUnlocked,
} from "@/libs/towerDefense/sim";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

export { towerDefenseEventSound as eventSound } from "@/libs/rendering/towerDefensePresentation";

// Leave the foreground trees in front of the near plane on tall portrait screens.
const cameraOffset = new Vector3(0, 60, 68);
const sunlight = outdoorSunlight(null, true);
const morning = { sun: 0.74, ambient: 1 };
// Fit the projected approach circle, allowing room for heads, health bars and the HUD.
const diameter = 2 * TD_SPAWN_RADIUS * TOWER_DEFENSE_UNIT;
const arenaSpan = (diameter * cameraOffset.y) / cameraOffset.length() + 10;
const arenaWidth = (width: number, height: number) =>
  Math.max(diameter + 6, (arenaSpan * width) / height);
const actorProjection = projectedHumanScale(cameraOffset.z / cameraOffset.length());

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
  const { controls, camera } = game;
  // Keep the approach lanes fixed. OrbitControls handles wheel and two-finger zoom.
  controls.enableRotate = false;
  controls.enablePan = false;
  controls.minZoom = 1;
  controls.maxZoom = 3;
  controls.zoomSpeed = 1.8;
  game.scene.fog = null;
  game.canvas.setAttribute(
    "aria-label",
    "Shuriken Siege battlefield. Select an enemy, aim, blink or place a trap. Scroll or pinch to zoom.",
  );
  const motion = matchMedia("(prefers-reduced-motion: reduce)"),
    effects = createWorldTowerDefenseEffects(),
    meters = createWorldCombatMeters(),
    heroRoot = new Group();
  heroRoot.scale.setScalar(1.5);
  game.scene.add(effects.container, meters.container, heroRoot);
  let wake = () => {},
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
    hero: Awaited<ReturnType<typeof createSiegeHero>> | undefined,
    clones: Awaited<ReturnType<typeof createClones>> | undefined,
    overlay: ReturnType<typeof createTowerDefenseOverlay> | undefined,
    feedback: ReturnType<typeof createWorldCombatFeedback> | undefined;
  const report = (error: unknown) => {
    if (!signal.aborted)
      reportRendererFailure(error, { surface: "tower-defense", phase: "init" });
  };
  const pointerEvents = [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
  ] as const;
  const dispose = () => {
    if (signal.aborted) return;
    owner.abort();
    terrain?.dispose();
    actors?.dispose();
    props?.dispose();
    hero?.player.dispose();
    clones?.dispose();
    effects.dispose();
    meters.dispose();
    for (const type of pointerEvents) game.canvas.removeEventListener(type, onPointer);
    overlay?.dispose();
    feedback?.dispose();
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  const screen = (x: number, y: number, above = 0) => {
    if (!terrain) return new Vector3();
    const p = terrain.point(x, y, above).project(game.camera);
    return p.set(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, p.z);
  };
  const tap = (event: PointerEvent) => {
    if (!controls.enabled || !terrain || !actors) return;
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
  // A second finger can turn a tap into a pinch. Never spend a trap or blink
  // until a single touch ends, but keep mouse targeting immediate.
  let touch: PointerEvent | undefined;
  const onPointer = (event: PointerEvent) => {
    if (event.type === "pointerdown") {
      if (event.pointerType === "touch")
        touch = event.isPrimary && controls.enabled ? event : undefined;
      else if (event.button === 0) tap(event);
      return;
    }
    if (!touch || touch.pointerId !== event.pointerId) return;
    if (
      event.type === "pointercancel" ||
      Math.hypot(event.clientX - touch.clientX, event.clientY - touch.clientY) >=
        mapTapRadius(false)
    )
      touch = undefined;
    else if (event.type === "pointerup") {
      touch = undefined;
      tap(event);
    }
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
      initialSpan = arenaWidth(initialWidth, initialHeight),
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
    // Guard Hall unlocks are fixed for the run. A restored session may still be loading.
    const run = options.getView().state;
    const canClone = !run || tdUltimateUnlocked(run.config, "clones");
    // Start independent loadouts in parallel. The fitted rig makes the final
    // decision after resolving hidden layers and the projectile socket.
    const borrowed = canClone && unarmedGuard(appearance, "volley");
    const decoys = async (source?: FittedWalkSource) => {
      const next = await createClones(
        appearance,
        signal,
        options.sources,
        crowdOptions,
        initialPixels,
        source,
      );
      if (signal.aborted) {
        next.dispose();
        signal.throwIfAborted();
      }
      clones = next;
      game.scene.add(clones.container);
    };
    let heroDetail = initialDetail;
    const results = await Promise.allSettled([
      createWorldTowerDefenseTerrain(options.seed, signal).then((value) => {
        terrain = value;
        bindArenaScenery(game, value);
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
      createSiegeHero({
        sources: options.sources,
        appearance,
        detail: initialDetail,
        height: initialPixels,
        signal,
        invalidate: () => wake(),
        onError: report,
      }).then((value) => {
        hero = value;
        heroRoot.add(value.player.root);
        if (borrowed) return decoys(value.volley?.walk);
      }),
      canClone && !borrowed ? decoys() : undefined,
      feedback.ready(),
    ]);
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    if (!terrain || !actors || !props || !hero)
      throw new Error("The battlefield is unavailable");
    const world = terrain,
      crowd = actors,
      equipment = props,
      { player, volley } = hero,
      pose = createTravelPose(),
      ghosts = clones,
      hud = overlay,
      numbers = feedback;
    if (volley) {
      const item = equippedProjectile(player.root);
      if (item && (item.name === "Kunai" || item.name === "ThrownDagger"))
        equipment.equipKnife(item, cameraOffset);
    }
    groundPlane.constant = -world.point(0, 0).y;
    const cueHero = (name: CharacterAnimationName, now: number) => {
      // Consecutive hits must not pin the rig to the first recoil frame.
      if (now < heroCueUntil && (heroCue === "hurt" || heroCue === name)) return;
      heroCue = name;
      heroCueAt = now;
      heroCueUntil =
        now + (name === "throw" ? 300 : Math.max(300, player.duration(name) * 1000));
    };
    const wrist = new Vector3();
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
      if (value.type === "enemyShot") crowd.attack(value.sourceId, now);
      else if (value.type === "throw" && value.from === "hero") {
        // The simulation emits the focused target first. Secondary stars
        // share that facing and the full, uninterrupted attack gesture.
        if (lastHeroThrow === now) return;
        lastHeroThrow = now;
        const to = crowd.records.get(value.targetId);
        if (to) heroRoot.rotation.y = Math.atan2(to.x - heroX, -(to.y - heroY));
        // Quick Draw can fire every tick. Let one sweep carry several stars
        // and give the arm time to return before starting another.
        if (
          now >= heroCueUntil &&
          (heroCue !== "throw" || now - heroCueAt >= volleyInterval)
        )
          cueHero(volley ? "throw" : "slash", now);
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
    let meterIds = new Set<number>();
    for (const type of pointerEvents) game.canvas.addEventListener(type, onPointer);
    wake = startMinigameFrames({
      game,
      signal,
      motion,
      onError: options.onError,
      frameRate: () => {
        const initial = options.getView();
        return initial.state?.offer && !initial.state.over
          ? waitingFrameRate(motion.matches || !game.visualEffects.spriteAnimations)
          : MAX_FRAME_RATE;
      },
      render: (frame, delta, stop) => {
        const { now } = frame;
        options.onFrame(delta);
        const view = options.getView(),
          state = view.state,
          rect = game.canvas.getBoundingClientRect();
        width = Math.max(1, rect.width);
        height = Math.max(1, rect.height);
        const reduced = motion.matches || !game.visualEffects.spriteAnimations;
        const spanX = arenaWidth(width, height),
          spanY = (spanX * height) / width;
        if (state) {
          const smoothing = 1 - Math.exp(-delta * 18),
            snap = Math.hypot(state.hero.x - heroX, state.hero.y - heroY) > 3;
          heroX += (state.hero.x - heroX) * (snap ? 1 : smoothing);
          heroY += (state.hero.y - heroY) * (snap ? 1 : smoothing);
          heroRoot.position.copy(world.point(heroX, heroY));
        }
        camera.left = -spanX / 2;
        camera.right = spanX / 2;
        camera.top = spanY / 2;
        camera.bottom = -spanY / 2;
        // Zoom about the defender. Blinking keeps the same screen displacement
        // at every magnification and zooming out restores the whole spawn circle.
        controls.target.copy(heroRoot.position).multiplyScalar(1 - 1 / camera.zoom);
        camera.position.copy(cameraOffset).add(controls.target);
        camera.lookAt(controls.target);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        pixelsPerMetre = (width * camera.zoom) / spanX;
        const modelPixels = pixelsPerMetre * game.modelPixelRatio * actorProjection,
          heroPixels = 2.7 * modelPixels;
        const detail = characterModelDetail(heroPixels, heroDetail, game.detail.models);
        player.setDetail(detail, heroPixels);
        if (detail !== heroDetail) {
          heroDetail = detail;
          void ghosts?.setDetail(detail);
        }
        if (!state) {
          game.renderNow(frame);
          return;
        }
        const liveIds = crowd.sync(state, delta, now, reduced);
        const frameTick = state.tick + Math.min(1, view.pending / TD_TICK_SECONDS);
        ghosts?.render(
          state,
          frameTick,
          reduced,
          world.point,
          heroX,
          heroY,
          heroPixels,
        );
        equipment.sync(state, world.point, crowd.records);
        numbers.animate(now, reduced, pixelsPerMetre, game.camera);
        for (const value of state.events) event(value, state, now);
        if (state.over) overAt ??= now;
        else overAt = undefined;
        const aim = now - lastHeroThrow > 1200;
        // A full charge can wait indefinitely. Wind up only as a shot comes due.
        const untilShot = (1 - state.hero.shotAcc) / state.stats.rate - view.pending;
        const charging =
          volley &&
          !reduced &&
          !state.over &&
          !state.offer &&
          now >= heroCueUntil &&
          now - lastHeroThrow >= volleyInterval &&
          untilShot > 0 &&
          untilShot <= 0.2;
        let closest = Infinity;
        if (aim || charging) {
          for (const enemy of state.enemies) {
            const at = crowd.records.get(enemy.id) ?? enemy,
              distance = (at.x - heroX) ** 2 + (at.y - heroY) ** 2;
            if (distance < closest) {
              closest = distance;
              if (aim) heroRoot.rotation.y = Math.atan2(at.x - heroX, -(at.y - heroY));
            }
          }
        }
        let animation: CharacterAnimationName =
            volley && !state.enemies.length ? "idle" : "combat",
          seconds = now / 1000;
        if (state.over && !state.won) {
          animation = "die";
          seconds = reduced ? player.duration("die") : (now - (overAt ?? now)) / 1000;
        } else if (now < heroCueUntil) {
          animation = heroCue;
          seconds = (now - heroCueAt) / 1000;
          if (animation === "throw" && volley) seconds += volley.release;
        } else if (charging && closest < state.stats.range ** 2) {
          animation = "throw";
          seconds = Math.max(0, volley.release - untilShot);
        }
        if (reduced && animation !== "die")
          seconds = animation === "throw" && volley ? volley.release : 0;
        const blending = pose(
          player.root,
          animation,
          now,
          reduced || !volley,
          () =>
            player.render(
              animation,
              seconds,
              animation === "combat" || animation === "idle",
            ),
          animation === "throw" ? 80 : 140,
        );
        if (blending) volley?.finishPoseBlend();
        // An offscreen raider may still cast a shadow into the arena.
        const shadows = game.visualEffects.shadows && game.visualEffects.sunlight;
        crowd.render(
          state,
          now,
          reduced,
          world.point,
          modelPixels,
          game.camera,
          shadows,
          frameTick,
        );
        // A volley shares the displayed pose, including any turn or reaction
        // selected by another event on the same frame.
        let heroHand: Vector3 | undefined;
        for (const shot of state.events) {
          if (shot.type !== "throw" && shot.type !== "enemyShot") continue;
          const clone =
            shot.type === "throw" && shot.from === "clone"
              ? ghosts?.nearest(crowd.records.get(shot.targetId))
              : undefined;
          const fromHero = shot.type === "throw" && shot.from === "hero";
          if (fromHero)
            heroHand ??= characterRightHand(player.root)?.getWorldPosition(wrist);
          equipment.launch(
            clone ? { ...shot, x: clone.x, y: clone.y } : shot,
            state,
            world.point,
            crowd.records,
            { x: heroX, y: heroY },
            shot.type === "enemyShot"
              ? crowd.records.get(shot.sourceId)?.bowGrip
              : fromHero
                ? heroHand
                : clone?.rightHand,
          );
        }
        state.events.length = 0;
        equipment.render(
          frameTick,
          now,
          reduced,
          world.point,
          crowd.records,
          {
            x: heroX,
            y: heroY,
          },
          pixelsPerMetre * game.modelPixelRatio,
        );
        for (const id of meterIds) if (!liveIds.has(id)) meters.remove(String(id));
        meterIds = liveIds;
        const fighters: CombatMeterFighter[] = [];
        for (const enemy of state.enemies) {
          const id = String(enemy.id),
            at = crowd.records.get(enemy.id) ?? enemy;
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
        lightOutdoorScene(
          game,
          game.controls.target,
          sunlight,
          morning,
          undefined,
          "temperate",
        );
        game.lighting.sun.color.multiply(tint);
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
        game.renderNow(frame);
        if (
          overAt !== undefined &&
          now - overAt > 2000 &&
          (animation !== "die" || seconds >= player.duration("die"))
        ) {
          stop();
        }
      },
    });
    return {
      dispose,
      setPaused: (paused: boolean) => {
        if (paused) touch = undefined;
        controls.enabled = !paused;
        game.setPaused(paused);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

const volleyInterval = 540;
const reactions = ["spellcast", "hurt", "die"] as const;

const createSiegeHero = async (setup: Omit<FittedCombatOptions, "cues">) => {
  const { appearance, signal } = setup;
  if (unarmedGuard(appearance, "volley")) {
    // Siege supplies its own ammunition even for an empty inventory.
    const star = { slot: "THROWN", profile: "shuriken", color: "gray" } as const;
    const equipped = appearance.layers.some(({ slot }) => slot === "THROWN");
    const player = await loadFittedCombatMotion({
      ...setup,
      appearance: equipped
        ? appearance
        : { ...appearance, layers: [...appearance.layers, star] },
      cues: new Set(["throw", ...reactions]),
    });
    if (player) {
      const contact = player.contact("throw");
      if (contact !== undefined) {
        const item =
          equipped && player.crowdWalk ? equippedProjectile(player.root) : undefined;
        return {
          player,
          volley: {
            release: contact * player.duration("throw"),
            walk: player.crowdWalk && {
              root: player.root,
              clip: player.crowdWalk,
              throwClip: player.crowdThrow,
              belt:
                item &&
                new Matrix4().compose(item.position, item.quaternion, item.scale),
              currentDetail: player.currentDetail,
              strideLengths: player.strideLengths,
            },
            finishPoseBlend: player.finishPoseBlend,
          },
        };
      }
      player.dispose();
    }
  }
  signal.throwIfAborted();
  const player = await createCharacterModelMotion({ ...setup, animation: "combat" });
  await Promise.all(
    (["slash", ...reactions] as const).map((name) => player.prepare(name)),
  );
  return { player, volley: undefined };
};

/** The six decoys share one rig and follow the hero’s geometry tier. */
const createClones = async (
  appearance: SpriteAppearance,
  signal: AbortSignal,
  sources: CharacterModelSources | undefined,
  options: Parameters<typeof createCharacterMotionCrowds>[4] = {},
  initialPixels = Infinity,
  source?: FittedWalkSource,
) => {
  const positions = Array.from({ length: 6 }, () => ({
    x: 0,
    y: 0,
    rightHand: new Vector3(),
    launches: 0,
    forwardX: 0,
    forwardY: 0,
    lastThrow: -Infinity,
    elapsed: Infinity,
  }));
  const radius = 1.6;
  let clock = -Infinity;
  let canThrow = false;
  const tinted = new WeakSet<Material>();
  const heights = new Float32Array(1);
  const factory = source
    ? await import("@/libs/rendering/world3d/fittedWalkCrowd")
    : undefined;
  signal.throwIfAborted();
  const shared =
    source &&
    factory?.createFittedWalkCrowd(source, positions.length, options.invalidate);
  const crowd =
    shared ??
    (await createCharacterMotionCrowds(
      [{ appearance, animations: ["walk"] }],
      positions.length,
      signal,
      sources,
      {
        ...options,
        invalidate: () => {
          tintClones(crowd.container, tinted);
          if (!crowd.container.visible) crowd.commit(heights, "silhouette");
          else options.invalidate?.();
        },
      },
    ));
  tintClones(crowd.container, tinted);
  crowd.container.visible = false;
  heights[0] = initialPixels;
  crowd.commit(heights, "silhouette");
  const matrix = new Matrix4(),
    position = new Vector3(),
    q = new Quaternion(),
    up = new Vector3(0, 1, 0),
    scale = new Vector3(1.5, 1.5, 1.5);
  return {
    container: crowd.container,
    dispose: crowd.dispose,
    setDetail: (detail: CharacterModelDetail) =>
      "setDetail" in crowd ? crowd.setDetail(0, detail) : undefined,
    nearest: (target?: { x: number; y: number }) => {
      if (!target || !crowd.container.visible) return;
      // Each visible decoy contributes one hand before the next round.
      // Otherwise several stars can follow the exact same path to one target.
      let closest = Infinity,
        origin: (typeof positions)[number] | undefined;
      for (const at of positions) {
        // Prefer a free hand already facing the target. Avoid starting a new
        // sweep while the previous arm is still following through.
        const dx = at.x - target.x,
          dy = at.y - target.y;
        const d = canThrow
          ? Math.hypot(dx + 3 * at.forwardX, dy + 3 * at.forwardY) +
            (at.elapsed < volleyInterval / 1000 ? 8 : 0)
          : Math.hypot(dx, dy);
        if (
          !origin ||
          at.launches < origin.launches ||
          (at.launches === origin.launches && d < closest)
        ) {
          closest = d;
          origin = at;
        }
      }
      if (origin) {
        origin.launches++;
        if (canThrow && origin.elapsed >= volleyInterval / 1000)
          origin.lastThrow = clock;
      }
      return origin;
    },
    render: (
      state: TdState,
      tick: number,
      reduced: boolean,
      point: (x: number, y: number, above?: number, target?: Vector3) => Vector3,
      heroX: number,
      heroY: number,
      heroPixels: number,
    ) => {
      if (shared?.sync()) {
        tintClones(crowd.container, tinted);
        heights[0] = heroPixels;
        crowd.commit(heights, "silhouette");
      }
      crowd.container.visible = state.tick < state.clonesUntil;
      if (!crowd.container.visible) {
        clock = -Infinity;
        if (heights[0] !== Math.fround(heroPixels)) {
          heights[0] = heroPixels;
          crowd.commit(heights, "silhouette");
        }
        return;
      }
      const orbit = reduced ? 0 : (tick * TD_TICK_SECONDS) / 1.5;
      const cycles = characterWalkCycles(
        orbit * radius * TOWER_DEFENSE_UNIT,
        scale.x,
        Infinity,
        appearance.body,
        undefined,
        source?.strideLengths,
      );
      const walk = cycles * crowd.duration(0, "walk");
      const throwing = state.events.some(
        (value) => value.type === "throw" && value.from === "clone",
      );
      const now = tick * TD_TICK_SECONDS;
      const entering = !Number.isFinite(clock) || clock > now;
      clock = now;
      canThrow = !!source?.throwClip && throwing && !reduced;
      crowd.begin();
      for (const [i, at] of positions.entries()) {
        const angle = (i * 2 * Math.PI) / positions.length + orbit;
        at.forwardX = -Math.sin(angle);
        at.forwardY = Math.cos(angle);
        at.x = heroX + at.forwardY * radius;
        at.y = heroY - at.forwardX * radius;
        if (entering || reduced) at.lastThrow = -Infinity;
        at.elapsed = clock - at.lastThrow;
        point(at.x, at.y, 0, position);
        if (throwing) {
          at.launches = 0;
          // A layout without a hand still launches from the chosen decoy.
          at.rightHand.copy(position);
          at.rightHand.y += TOWER_DEFENSE_HERO_HEIGHT;
        }
        // Positive arena Y runs along negative world Z. Face the orbit tangent.
        q.setFromAxisAngle(up, angle + Math.PI);
        crowd.add(
          0,
          matrix.compose(position, q, scale),
          "walk",
          reduced ? 0 : walk + i * 0.13,
          true,
          throwing || shared ? at : undefined,
        );
      }
      heights[0] = heroPixels;
      crowd.commit(heights);
    },
  };
};

/** A silhouette refresh reuses materials, while a new model brings fresh ones. */
const tintClones = (container: Group, tinted: WeakSet<Material>) => {
  const tint = new Color(0x9fbfff);
  container.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = false;
    registerDecoySilhouette(node);
    for (const material of Array.isArray(node.material)
      ? node.material
      : [node.material])
      if (
        material instanceof MeshStandardMaterial ||
        material instanceof MeshLambertMaterial ||
        material instanceof MeshBasicMaterial
      ) {
        if (tinted.has(material)) continue;
        tinted.add(material);
        material.alphaHash = false;
        // Render both sides together so each translucent item costs one draw
        // across the entire group, including double-sided weapon mounts.
        material.forceSinglePass = true;
        material.transparent = true;
        material.opacity = 0.5;
        material.depthWrite = false;
        material.color.multiply(tint);
      }
  });
};
