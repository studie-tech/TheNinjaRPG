import {
  Box3,
  Color,
  FogExp2,
  Group,
  type Material,
  Mesh,
  type Object3D,
  Vector3,
} from "three";
import type { SbSfx } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { MAX_FRAME_RATE, waitingFrameRate } from "@/libs/rendering/frameLoop";
import {
  eventSound,
  silentBladeInfiltrator,
  silentBladeOutlawLooks,
  silentBladeRayReach,
  silentBladeSun,
} from "@/libs/rendering/silentBladePresentation";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { bindArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import {
  characterModelDetail,
  projectedHumanScale,
} from "@/libs/rendering/world3d/characterDetail";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createCharacterOcclusion } from "@/libs/rendering/world3d/characterOcclusion";
import {
  bindIdlePivot,
  characterWalkCycles,
  createTravelPose,
  createTravelTurn,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import {
  createChaseCamera,
  travelPixelsPerMetre,
} from "@/libs/rendering/world3d/exploration";
import {
  loadFittedCombatMotion,
  primaryBlade,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import type { CombatRender } from "@/libs/rendering/world3d/fittedCombatMotion";
import { kickContact } from "@/libs/rendering/world3d/fittedLowKick";
import { createGroundContacts } from "@/libs/rendering/world3d/groundContacts";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { lightOutdoorScene } from "@/libs/rendering/world3d/outdoorLight";
import { createWorldScene, startMinigameFrames } from "@/libs/rendering/world3d/scene";
import {
  createWorldSilentBladeCamp,
  SILENT_BLADE_UNIT,
} from "@/libs/rendering/world3d/silentBladeCamp";
import { createSilentBladeCones } from "@/libs/rendering/world3d/silentBladeCones";
import { createSilentBladeEffects } from "@/libs/rendering/world3d/silentBladeEffects";
import { createSilentBladeHound } from "@/libs/rendering/world3d/silentBladeHound";
import { createSilentBladeOverlay } from "@/libs/rendering/world3d/silentBladeOverlay";
import { createSilentBladeProjectiles } from "@/libs/rendering/world3d/silentBladeProjectiles";
import { createSectorSky } from "@/libs/rendering/world3d/sky";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import {
  SB_BITE,
  SB_HERO,
  SB_REGION_INFO,
  SB_TICK_SECONDS,
} from "@/libs/silentBlade/content";
import { type SbLevelRef, sbLevel } from "@/libs/silentBlade/level";
import { blockExtents, SB_DIRECTIONS } from "@/libs/silentBlade/nav";
import {
  type SbEvent,
  type SbState,
  sbHeroDestination,
  sbHeroHidden,
  sbTakedownProgress,
} from "@/libs/silentBlade/sim";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Live simulation state reaches the scene without scheduling a React render. */
export interface SilentBladeSceneView {
  state: SbState | null;
  pending: number;
  /** The first step leaves the camp overview and starts the run's clock. */
  started: boolean;
  turn?: number;
}

const VIEW_UNITS = 12.5;
const SETTLE_MS = 2500;
// Median backward paw travel per run cycle during ground contact.
const HOUND_STRIDE_METRES = 1.95;

/** Render the deterministic stealth run with physical hex ground, cover and independently posed modular figures. */
export const createSilentBladeScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  sources?: CharacterModelSources;
  onError: (error: unknown) => void;
  level: SbLevelRef;
  appearance?: SpriteAppearance;
  onFrame: (delta: number, yaw: number) => void;
  playSound?: (cue: SbSfx, volume: number) => void;
  getView: () => SilentBladeSceneView;
}) => {
  options.signal.throwIfAborted();
  const owner = new AbortController(),
    signal = owner.signal;
  const game = createWorldScene({
    ...options,
    signal,
    surface: "silent-blade",
    stencil: true,
    height: () => Math.max(1, options.mount.clientHeight),
  });
  game.controls.enabled = false;
  game.canvas.setAttribute(
    "aria-label",
    "Silent Blade camp. Move with arrows, WASD or drag. Right-drag or Q and E to turn. Scroll or pinch to zoom.",
  );
  const level = sbLevel(options.level),
    region = SB_REGION_INFO[level.region],
    looks = silentBladeOutlawLooks(level.region);
  game.scene.background = new Color(
    region.biome === "snow"
      ? "#d3dce2"
      : region.biome === "dessert"
        ? "#d6c6a5"
        : "#a7b493",
  );
  game.scene.fog = null;
  const sun = silentBladeSun(region.sun),
    motion = matchMedia("(prefers-reduced-motion: reduce)");
  const actors = new Map<number, Actor>();
  const cones = createSilentBladeCones(level.guards.length),
    effects = createSilentBladeEffects();
  let overlay: ReturnType<typeof createSilentBladeOverlay>;
  try {
    overlay = createSilentBladeOverlay(options.mount);
  } catch (error) {
    cones.dispose();
    effects.dispose();
    game.dispose();
    throw error;
  }
  game.scene.add(cones.container, effects.container);
  let camp: Awaited<ReturnType<typeof createWorldSilentBladeCamp>> | undefined;
  let projectile: Awaited<ReturnType<typeof createSilentBladeProjectiles>> | undefined;
  let wake = () => {};
  let hero: Actor | undefined,
    presented = -Infinity,
    overAt: number | undefined;
  let hurtAt = -Infinity,
    flashAt = -Infinity,
    flashDuration = 0,
    flashStrength = 0;
  const sounds = new Map<string, number>(),
    viewTarget = new Vector3(),
    cameraOffset = new Vector3(0, 30, 18),
    actorProjection = projectedHumanScale(cameraOffset.z / cameraOffset.length());
  let overviewWidth = 0,
    overviewHeight = 0,
    overview: { units: number; target: Vector3 } | undefined;
  const weather = createWorldWeather3d({
    scene: game.scene,
    signal,
    invalidate: () => wake(),
  });
  const dispose = () => {
    if (signal.aborted) return;
    owner.abort();
    hero?.motion.dispose();
    for (const actor of actors.values()) {
      actor.motion.dispose();
    }
    projectile?.dispose();
    camp?.dispose();
    cones.dispose();
    effects.dispose();
    overlay.dispose();
    weather.dispose();
    game.dispose();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const updateDetail = (current: Actor, pixelsPerMetre: number) => {
    if (!current.setDetail) return;
    const pixels = current.root.scale.y * 1.8 * pixelsPerMetre;
    current.detail = characterModelDetail(pixels, current.detail, game.detail.models);
    current.setDetail(current.detail, pixels);
  };
  const initialPixels =
    (Math.min(options.mount.clientWidth, options.mount.clientHeight) *
      game.modelPixelRatio *
      actorProjection) /
    ((options.getView().started ? VIEW_UNITS : Math.max(VIEW_UNITS, level.half * 2)) *
      SILENT_BLADE_UNIT);
  const blendFighter = (
    fighter: NonNullable<Awaited<ReturnType<typeof loadFittedCombatMotion>>>,
  ): Actor["motion"] => {
    const pose = createTravelPose();
    return {
      ...fighter,
      render(name, seconds, loop, stride, ...path) {
        let ready = false;
        const blending = pose(
          fighter.root,
          name,
          presented,
          motion.matches || !game.visualEffects.spriteAnimations,
          () => {
            ready = fighter.render(name, seconds, loop, stride, ...path);
            return ready;
          },
          name === "walk" || name === "slash" ? 90 : 220,
        );
        if (blending) fighter.finishPoseBlend();
        return ready;
      },
    };
  };
  const actor = async (
    appearance: SpriteAppearance,
    x: number,
    y: number,
    scale: number,
    action: "slash" | "combat",
  ): Promise<Actor> => {
    const root = new Group();
    root.scale.setScalar(scale);
    const height = scale * 1.8 * initialPixels;
    const detail = characterModelDetail(height, undefined, game.detail.models);
    const setup = {
      sources: options.sources,
      detail,
      appearance,
      signal,
      invalidate: () => wake(),
      onError: (error: unknown) =>
        reportRendererFailure(error, { surface: "silent-blade", phase: "init" }),
    };
    // A patrol needs the grip but never uses the player's strike.
    const armed = action === "slash" ? silentBladeInfiltrator(appearance) : appearance;
    let drawn = action === "slash" ? primaryBlade(armed, "ambush") : undefined;
    const combat = {
      ...setup,
      height,
      patrol: action === "combat",
      lowStrike:
        action === "slash" && level.guards.some(({ kind }) => kind === "hound"),
      cues: new Set(["idle", "walk", "combat", action, "hurt", "die"] as const),
    };
    let fitted =
      drawn || combat.patrol
        ? await loadFittedCombatMotion({ ...combat, appearance: armed })
        : undefined;
    if (!fitted && action === "slash" && options.appearance && !signal.aborted) {
      fitted = await loadFittedCombatMotion({ ...combat, ambushKnife: true });
      if (fitted) drawn = "dagger";
    }
    signal.throwIfAborted();
    const model =
      fitted ??
      (await createCharacterModelMotion({ ...setup, animation: "idle", travel: true }));
    signal.throwIfAborted();
    root.add(model.root);
    game.scene.add(root);
    for (const name of ["walk", action, "hurt", "die"] as const)
      void model.prepare(name).catch((error: unknown) => {
        if (!signal.aborted)
          reportRendererFailure(error, { surface: "silent-blade", phase: "init" });
      });
    const contact = action === "slash" ? fitted?.contact("slash") : undefined;
    return {
      root,
      cloak: appearance.layers.some(({ profile }) => profile === "hooded-cloak"),
      motion: fitted ? blendFighter(fitted) : model,
      strike:
        drawn && contact !== undefined && fitted?.bladeDistance
          ? {
              weapon: drawn,
              seconds: contact * fitted.duration("slash"),
            }
          : undefined,
      detail,
      setDetail: model.setDetail,
      x,
      y,
      downAt: 0,
      biteAt: -Infinity,
      gait: 0,
      patrolSpeed: 0,
      materials: new WeakMap(),
      ghost: false,
    };
  };
  try {
    const pending = [
      createWorldSilentBladeCamp(level, signal).then((model) => {
        camp = model;
        bindArenaScenery(game, model);
        game.scene.add(model.container);
      }),
      actor(
        options.appearance ?? resolveSpriteAppearance({ gender: "Male" }),
        level.start.x,
        level.start.y,
        1.12,
        "slash",
      ).then((a) => {
        hero = a;
      }),
      createSilentBladeProjectiles(level, signal).then((p) => {
        projectile = p;
        game.scene.add(p.container);
      }),
      ...level.guards.map(async (guard, index) => {
        let a: Actor;
        if (guard.kind === "hound") {
          const model = await createSilentBladeHound(signal);
          signal.throwIfAborted();
          const root = new Group();
          root.add(model.root);
          game.scene.add(root);
          a = {
            root,
            motion: model,
            x: guard.x,
            y: guard.y,
            downAt: 0,
            biteAt: -Infinity,
            gait: index * 0.17,
            patrolSpeed: 0,
            materials: new WeakMap(),
            ghost: false,
          };
        } else
          a = await actor(
            guard.kind === "captain"
              ? looks.captain
              : (looks.crew[index % looks.crew.length] ?? looks.captain),
            guard.x,
            guard.y,
            guard.kind === "captain" ? 1.2 : 1,
            "combat",
          );
        a.turn = createTravelTurn();
        if (a.motion.finishPoseBlend) a.pivot = bindIdlePivot(a.motion.root);
        actors.set(index + 1, a);
      }),
    ];
    const results = await Promise.allSettled(pending);
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    if (!camp || !hero || !projectile) throw new Error("The camp is unavailable");
    const world = camp,
      player = hero,
      blade = projectile;
    const orbit = createChaseCamera(game.canvas, 0, () => wake(), world.cameraLimit, {
      joystick: true,
      maxDistance: 32,
    });
    signal.addEventListener("abort", orbit.dispose, { once: true });
    const contacts = createGroundContacts(world.container),
      turnHero = createTravelTurn();
    let striking = false;
    signal.addEventListener("abort", contacts.dispose, { once: true });
    const silhouette = createCharacterOcclusion(player.root);
    game.scene.add(silhouette.container);
    signal.addEventListener("abort", silhouette.dispose, { once: true });
    const sky = createSectorSky(game.scene, signal),
      fog = new FogExp2(0x91b2ec, 0.026),
      daylight = { sun: 0.74, ambient: 1 },
      climate =
        region.biome === "snow"
          ? "winter"
          : region.biome === "dessert"
            ? "arid"
            : "temperate";
    let camera: typeof game.camera | typeof orbit.camera = game.camera;
    const shadow = (actor: Actor) => {
      const { position, scale } = actor.root;
      if (game.detail.contacts === "on")
        contacts.add(position.x, position.y, position.z, scale.y);
    };
    const cue = (event: SbEvent, now: number) => {
      const sound = eventSound(event);
      if (sound && options.playSound) {
        const [name, volume, gap] = sound;
        if (now - (sounds.get(name) ?? -Infinity) >= gap) {
          sounds.set(name, now);
          options.playSound(name, volume);
        }
      }
      effects.event(event, now);
      overlay.event(event, now);
      if (event.type === "hurt") hurtAt = now;
      if (event.type === "strike") hurtAt = -Infinity;
      if (event.type === "takedown") {
        const a = actors.get(event.id);
        if (a) a.downAt = now;
      }
      if (event.type === "bite") {
        const a = actors.get(event.id);
        if (a) a.biteAt = now;
      }
      if (event.type === "alert" || event.type === "hurt" || event.type === "over") {
        flashAt = now;
        flashDuration = event.type === "over" ? 900 : 300;
        flashStrength =
          event.type === "alert" ? 0.12 : event.type === "hurt" ? 0.28 : 0.35;
      }
    };
    const screen = (x: number, y: number, above = 0) => {
      const p = world.point(x, y, above).project(camera);
      // A point behind the eye projects backwards. Keep its edge arrow on the
      // correct side of the player and its label outside the viewport.
      if (p.z > 1 || p.z < -1) {
        const yaw = orbit.yaw(),
          dx = x - player.x,
          dy = y - player.y;
        return p.set(
          width / 2 + (dx * Math.cos(yaw) + dy * Math.sin(yaw)) * height,
          height / 2 + Math.max(1, dx * Math.sin(yaw) - dy * Math.cos(yaw)) * height,
          2,
        );
      }
      return p.set(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, p.z);
    };
    let width = 1,
      height = 1;
    const makeOverview = () => {
      game.camera.position.copy(cameraOffset);
      game.camera.lookAt(0, 0, 0);
      game.camera.updateMatrixWorld(true);
      const box = new Box3();
      const include = (x: number, y: number, h: number) => {
        box.expandByPoint(
          world.point(x, y, h).applyMatrix4(game.camera.matrixWorldInverse),
        );
      };
      include(level.start.x, level.start.y, 0);
      include(level.start.x, level.start.y, 2.7);
      for (const guard of level.guards)
        for (const p of [guard, ...guard.route]) {
          include(p.x, p.y, 0);
          include(p.x, p.y, 2.8);
        }
      for (const p of level.pouches) include(p.x, p.y, 0.8);
      for (const b of level.blocks) {
        if (b.kind !== "hut") continue;
        const extent = blockExtents(b);
        for (const x of [b.x - extent.x, b.x + extent.x])
          for (const y of [b.y - extent.y, b.y + extent.y]) include(x, y, 3);
      }
      const size = box.getSize(new Vector3()),
        centre = box.getCenter(new Vector3()),
        hud = 56 + (level.deadline === null ? 0 : 20),
        bottom = height * 0.64;
      const ppm = Math.max(
        0.01,
        Math.min((width - 28) / (size.x + 2), (bottom - hud) / (size.y + 2)),
      );
      const up = new Vector3(0, 1, 0).applyQuaternion(game.camera.quaternion),
        right = new Vector3(1, 0, 0).applyQuaternion(game.camera.quaternion);
      return {
        units: Math.max(VIEW_UNITS, Math.min(width, height) / ppm / SILENT_BLADE_UNIT),
        target: right
          .multiplyScalar(centre.x)
          .addScaledVector(up, centre.y + ((hud + bottom) / 2 - height / 2) / ppm),
      };
    };
    wake = startMinigameFrames({
      game,
      signal,
      motion,
      onError: options.onError,
      frameRate: () => {
        const initial = options.getView();
        return initial.started || initial.state?.over
          ? MAX_FRAME_RATE
          : waitingFrameRate(motion.matches || !game.visualEffects.spriteAnimations);
      },
      render: (frame, delta, stop) => {
        const { now } = frame;
        presented = now;
        const input = options.getView();
        if (input.started && input.turn) orbit.rotate(input.turn, delta);
        options.onFrame(delta, orbit.yaw());
        const view = options.getView(),
          state = view.state;
        const rect = game.canvas.getBoundingClientRect();
        width = Math.max(1, rect.width);
        height = Math.max(1, rect.height);
        if (!state) {
          game.renderNow(frame);
          return;
        }
        const reduced = motion.matches || !game.visualEffects.spriteAnimations;
        for (const event of state.events) cue(event, now);
        state.events.length = 0;
        const live = view.started && !state.over,
          ahead = live ? Math.min(1, view.pending / SB_TICK_SECONDS) : 0;
        const next = live ? sbHeroDestination(state) : undefined,
          dx = next ? next.x - state.hero.x : 0,
          dy = next ? next.y - state.hero.y : 0,
          walking = dx * dx + dy * dy > 1e-10;
        const x = state.hero.x + dx * ahead,
          y = state.hero.y + dy * ahead;
        const stride =
          walking && !reduced
            ? advanceGait(
                player,
                Math.hypot(x - player.x, y - player.y),
                Math.hypot(dx, dy) / SB_TICK_SECONDS,
                delta,
              )
            : undefined;
        player.x = x;
        player.y = y;
        player.root.position.copy(world.point(player.x, player.y));
        if (view.started) {
          if (camera !== orbit.camera) {
            camera = orbit.camera;
            game.setPerspective(camera);
            game.scene.fog = fog;
          }
          orbit.setEnabled(live);
          orbit.follow(player.root.position, now, undefined, reduced);
          viewTarget.copy(orbit.target);
          fog.density = Math.min(0.026, 0.32 / camera.position.distanceTo(viewTarget));
        } else {
          if (width !== overviewWidth || height !== overviewHeight || !overview) {
            overviewWidth = width;
            overviewHeight = height;
            overview = makeOverview();
          }
          const span = overview.units * SILENT_BLADE_UNIT;
          viewTarget.copy(overview.target);
          game.camera.left = (-span * Math.max(1, width / height)) / 2;
          game.camera.right = -game.camera.left;
          game.camera.top = (span * Math.max(1, height / width)) / 2;
          game.camera.bottom = -game.camera.top;
          game.camera.zoom = 1;
          game.camera.position.copy(viewTarget).add(cameraOffset);
          game.camera.lookAt(viewTarget);
          game.camera.updateProjectionMatrix();
          game.camera.updateMatrixWorld(true);
        }
        game.controls.target.copy(viewTarget);
        sky(
          view.started ? orbit.camera : undefined,
          sun,
          undefined,
          reduced ? 0 : now / 1000,
          game.detail.sky === "simple" ? "low" : game.quality,
          climate,
        );
        const modelHeight = height * game.modelPixelRatio;
        updateDetail(
          player,
          travelPixelsPerMetre(camera, modelHeight, player.root.position, true),
        );
        const direction = SB_DIRECTIONS[state.hero.facing];
        const grab = sbTakedownProgress(state, ahead);
        // The strike and its release must face the simulation's victim and exit headings exactly.
        if (direction)
          turnHero(
            player.root,
            Math.atan2(direction.x, -direction.y),
            now,
            reduced || striking || !!state.hero.takedown,
            115,
          );
        striking = !!state.hero.takedown;
        if (state.over) overAt ??= now;
        else overAt = undefined;
        // The last takedown can start a guard's fall on the winning tick.
        // Settle only after every visible fall reaches its final pose.
        let settleAt = overAt === undefined ? Infinity : overAt + SETTLE_MS;
        let guardTurn = 0;
        const model = player.motion;
        if (state.over && !state.won) {
          if (!reduced && overAt !== undefined)
            settleAt = Math.max(settleAt, overAt + model.duration("die") * 1000);
          model.render(
            "die",
            reduced ? model.duration("die") : (now - (overAt ?? now)) / 1000,
            false,
          );
        } else if (grab !== undefined) {
          const strike = player.strike;
          if (strike && !reduced) {
            // Centre the first cut on the grab. The full combo includes a second
            // attack and a long recovery after control returns to the player.
            const step = bladeStep(player, state, grab, strike, actors);
            if (step) {
              player.root.position.copy(world.point(step.x, step.y));
              guardTurn = step.turn;
            }
            const offset = (grab - 0.5) * 0.8;
            if (step?.hound)
              model.render(
                "slash",
                kickContact + offset,
                false,
                undefined,
                standingKick,
              );
            else model.render("slash", strike.seconds + offset, false);
          } else
            model.render("slash", reduced ? 0 : grab * model.duration("slash"), false);
        } else if (now - hurtAt < model.duration("hurt") * 1000) {
          model.render("hurt", reduced ? 0 : (now - hurtAt) / 1000, false);
        } else if (walking) {
          model.render(
            "walk",
            reduced ? 0 : player.gait * model.duration("walk"),
            true,
            stride,
          );
        } else {
          // A lowered swing grip would sweep the thigh as the fighter recoils.
          const ready = player.strike && player.strike.weapon !== "dagger";
          model.render(ready ? "combat" : "idle", reduced ? 0 : now / 1000, true);
        }
        contacts.begin(actors.size + 1);
        shadow(player);
        const hidden = sbHeroHidden(state);
        ghostActor(player, hidden);
        const smoothing = 1 - Math.exp(-Math.min(0.1, delta) * 18);
        for (const guard of state.guards) {
          const a = actors.get(guard.id);
          if (!a) continue;
          const dx = guard.x - a.x,
            dy = guard.y - a.y,
            moving = Math.abs(dx) + Math.abs(dy) > 0.006;
          a.x += dx * smoothing;
          a.y += dy * smoothing;
          a.root.position.copy(world.point(a.x, a.y));
          updateDetail(
            a,
            travelPixelsPerMetre(camera, modelHeight, a.root.position, true),
          );
          if (guard.state !== "down") shadow(a);
          a.pivot?.restore();
          const before = a.root.rotation.y;
          // Ease patrol ticks within one sight sample. A takedown owns both
          // actors' exact headings from contact until the defender falls.
          const down = guard.state === "down",
            stunned = state.tick < guard.stunUntil;
          const scanning =
            live &&
            !reduced &&
            !moving &&
            !stunned &&
            (guard.state === "calm" || guard.state === "search");
          if (!down)
            a.turn?.(
              a.root,
              Math.atan2(guard.fx, -guard.fy) +
                (guard.id === state.hero.takedown?.id ? guardTurn : 0),
              now,
              !scanning,
              SB_TICK_SECONDS * 1000,
              0,
            );
          if (!scanning) a.sweep = undefined;
          const biteLength = SB_BITE.everySeconds * 0.8,
            biting =
              guard.kind === "hound" && !stunned && now - a.biteAt < biteLength * 1000;
          const guardModel = a.motion;
          if (down) {
            if (!reduced && overAt !== undefined)
              settleAt = Math.max(
                settleAt,
                a.downAt + guardModel.duration("die") * 1000,
              );
            guardModel.render(
              "die",
              reduced ? guardModel.duration("die") : Math.max(0, now - a.downAt) / 1000,
              false,
            );
          } else if (guard.state === "grabbed") {
            guardModel.render(
              "hurt",
              reduced ? 0 : (grab ?? 0) * guardModel.duration("hurt"),
              false,
            );
          } else if (biting) {
            guardModel.render(
              "slash",
              reduced
                ? 0
                : ((now - a.biteAt) / 1000 / biteLength) * guardModel.duration("slash"),
              false,
            );
          } else if (moving && !stunned) {
            const distance = Math.hypot(dx, dy) * smoothing;
            if (guard.kind === "hound") {
              a.gait += (distance * SILENT_BLADE_UNIT) / HOUND_STRIDE_METRES;
              guardModel.render(
                "walk",
                reduced ? 0 : a.gait * guardModel.duration("walk"),
                true,
              );
            } else {
              // Filter the speed ripple between patrol ticks, but advance the feet by the exact displacement.
              const speed = delta > 0 ? distance / delta : 0;
              a.patrolSpeed += (speed - a.patrolSpeed) * (1 - Math.exp(-delta * 9));
              const step = advanceGait(a, distance, a.patrolSpeed, delta);
              guardModel.render(
                "walk",
                reduced ? 0 : a.gait * guardModel.duration("walk"),
                true,
                step,
              );
            }
          } else {
            a.patrolSpeed = 0;
            guardModel.render(
              guard.state === "alert" ? "combat" : "idle",
              reduced ? 0 : now / 1000,
              true,
            );
            if (scanning && a.pivot) {
              // Sentries receive only the current heading. Estimate the next
              // foot plant from the arc already swept during this pair of steps.
              const yaw = a.root.rotation.y;
              if (!a.sweep && Math.abs(yaw - before) > 0.001)
                a.sweep = { start: now, from: before };
              if (a.sweep) {
                const phase = (now - a.sweep.start) / 560;
                const change = yaw - a.sweep.from;
                const arc = Math.atan2(Math.sin(change), Math.cos(change));
                if (phase >= 1) a.sweep = undefined;
                else if (Math.abs(arc) > 0.02) {
                  const stride =
                    Math.sign(arc) *
                    Math.min(1.15, Math.abs(arc) / Math.max(phase, 0.3));
                  a.pivot.apply(stride, phase, arc);
                  guardModel.finishPoseBlend?.();
                }
              }
            }
          }
        }
        blade.update(state.kunai, ahead, now, reduced, world.point);
        world.syncPouches(state.pouches);
        cones.update(state, actors, world.point);
        const pixelsPerMetre = travelPixelsPerMetre(
          camera,
          height,
          player.root.position,
        );
        contacts.finish();
        silhouette.render();
        world.setLocalLights(game.visualEffects.localLights);
        weather.update({
          frame: { now, delta, reducedMotion: motion.matches },
          weather: { kind: "clear", intensity: 0 },
          enabled: game.visualEffects.weather,
          quality: game.quality,
          breezy: game.visualEffects.wind,
          shadows: game.visualEffects.shadows && game.visualEffects.sunlight,
          camera,
          target: viewTarget,
          sun,
          brightness: 1,
          pixelsPerMetre,
        });
        lightOutdoorScene(game, viewTarget, sun, daylight, undefined, climate);
        effects.update(state, now, camera, world.point, reduced);
        overlay.render({
          state,
          started: view.started,
          tactical: !view.started || pixelsPerMetre * 1.8 < 60,
          now,
          reduced,
          width,
          height,
          project: screen,
          projectActor: (id, above = 0) => {
            const actor = id === null ? player : actors.get(id);
            return screen(actor?.x ?? state.hero.x, actor?.y ?? state.hero.y, above);
          },
          hidden,
          flash: Math.max(0, 1 - (now - flashAt) / flashDuration) * flashStrength,
          won: state.over && state.won,
        });
        game.renderNow(frame);
        if (now >= settleAt) {
          stop();
        }
      },
    });
    return { dispose, setPaused: game.setPaused };
  } catch (error) {
    dispose();
    throw error;
  }
};

// A guard rolls a shoulder into the cut. Use the nearest measured stance,
// since interpolating across a raised forearm can put the grip inside it.
// Each row holds the guard's facing relative to the attack (degrees from
// behind), male and female root gaps (mm), then blade aim and optional
// follow-through (radians). Captains have a larger reach than patrols.
const daggerStances = {
  male: {
    patrol: [
      [0, 1285, 1230, 0.12],
      [30, 1235, 1170, 0.18],
      [60, 1095, 1035, 0.06],
      [90, 1085, 1020, 0.03],
      [120, 1110, 1020, 0.03],
      [141, 1065, 955, 0.12],
      [180, 1120, 1095, -0.03],
      [210, 1185, 1115, 0.03],
      [240, 1185, 1110, 0.03],
      [270, 1205, 1115, 0.03],
      [300, 1250, 1160, 0.03],
      [330, 1285, 1225, 0.03],
    ],
    captain: [
      [0, 1285, 1210, 0.09, -0.15],
      [30, 1240, 1170, 0.03, -0.06],
      [60, 1240, 1150, 0.12, 0.09],
      [90, 1330, 1200, 0.03, 0.12],
      [120, 1545, 1430, -0.06],
      [150, 1810, 1605, 0.03],
      [180, 1170, 1120, 0],
      [210, 1200, 1125, 0.03],
      [240, 1245, 1140, 0.03],
      [270, 1315, 1205, 0.03],
      [279, 1355, 1230, 0.03],
      [321, 1390, 1340, 0.09, -0.15],
      [333, 1370, 1305, 0.21],
    ],
  },
  female: {
    patrol: [
      [0, 1080, 1045, 0.03],
      [30, 1100, 1040, 0.03],
      [60, 1110, 1040, 0.03],
      [90, 1120, 1050, 0.03],
      [120, 1125, 1060, 0.03],
      [150, 1145, 1070, 0.03],
      [180, 1170, 1100, 0.03],
      [210, 1160, 1115, 0.03],
      [240, 1135, 1090, 0.03],
      [270, 1120, 1075, 0.03],
      [300, 1105, 1070, 0.03],
      [330, 1090, 1065, 0.03],
    ],
    captain: [
      [0, 1230, 1145, 0.15, 0.24],
      [30, 1330, 1225, 0.18, 0.27],
      [66, 1280, 1210, 0, -0.18],
      [90, 1260, 1185, 0.18],
      [120, 1255, 1180, 0.15],
      [141, 1205, 1130, 0.18, 0.21],
      [159, 1470, 1425, -0.15, 0.03],
      [180, 1495, 1445, 0.06, 0.21],
      [225, 1060, 1050, -0.15],
      [240, 1115, 1085, -0.12],
      [270, 1170, 1090, 0.03],
      [303, 1235, 1190, 0.03],
      [330, 1265, 1200, 0.03],
    ],
  },
} as const;

// Swing from outside the guard's raised forearm. Each row gives the guard
// heading, sword or katana reach on both bodies, axe reach on both bodies
// (all in millimetres, male first), aim in radians, and an optional male axe
// aim when the shorter edge would pass behind the captain's shoulder.
const slashStances = {
  male: {
    patrol: [
      [0, 1435, 1365, 1285, 1195, -0.08],
      [30, 1385, 1300, 1200, 1140, 0.0],
      [60, 1300, 1210, 1155, 1110, 0.0],
      [90, 1215, 1190, 1225, 1135, 0.0],
      [120, 1370, 1455, 1325, 1205, 0.08],
      [150, 1550, 1640, 1490, 1325, 0.0],
      [195, 1045, 1205, 1450, 1535, 0.08],
      [240, 1105, 1105, 1085, 1080, 0.0],
      [270, 1190, 1180, 1140, 1115, 0.0],
      [285, 1240, 1230, 1185, 1145, 0.0],
      [330, 1380, 1345, 1280, 1200, 0.08],
    ],
    captain: [
      [0, 1465, 1410, 1370, 1335, 0.0],
      [30, 1435, 1350, 1265, 1210, 0.0],
      [60, 1385, 1335, 1285, 1230, 0.0],
      [75, 1370, 1325, 1280, 1265, 0.0],
      [105, 1320, 1250, 1180, 1190, 0.16, 0.06],
      [150, 1740, 1260, 1180, 1145, -0.08],
      [180, 1750, 1210, 1175, 1125, 0.08],
      [225, 1275, 1230, 1180, 1145, 0.0],
      [240, 1270, 1255, 1195, 1155, 0.0],
      [270, 1315, 1330, 1300, 1230, 0.0],
      [285, 1355, 1375, 1415, 1405, 0.08],
      [345, 1480, 1435, 1570, 1515, 0.0],
    ],
  },
  female: {
    patrol: [
      [0, 1115, 1185, 1095, 1140, 0.16],
      [45, 1090, 1165, 1140, 1145, 0.16],
      [60, 1120, 1200, 1185, 1155, -0.08],
      [90, 1115, 1185, 1155, 1130, -0.08],
      [105, 1110, 1175, 1130, 1120, -0.08],
      [150, 1145, 1190, 1145, 1330, -0.24],
      [180, 1115, 1225, 1165, 1425, -0.16],
      [210, 1095, 1180, 1145, 1085, -0.16],
      [240, 1045, 1115, 1070, 950, 0.08],
      [270, 1075, 1140, 1080, 960, 0.08],
      [300, 1100, 1175, 1100, 1000, 0.08],
      [330, 1105, 1175, 1110, 1080, 0.16],
    ],
    captain: [
      [0, 1465, 1470, 1425, 1420, -0.08],
      [30, 1490, 1460, 1445, 1400, 0.08],
      [60, 1490, 1460, 1430, 1395, 0.0],
      [90, 1385, 1365, 1355, 1265, 0.08],
      [120, 1315, 1370, 1290, 1100, -0.08],
      [135, 1385, 1390, 1240, 1015, 0.08],
      [165, 1590, 1560, 1370, 1020, -0.16],
      [225, 1250, 1345, 1150, 920, 0.0],
      [240, 1195, 1285, 1190, 990, 0.0],
      [270, 1090, 1155, 1175, 1030, 0.16],
      [315, 1305, 1320, 1290, 1215, 0.0],
    ],
  },
} as const;

// Without a mantle the same cut reaches the upper back later in the swing.
const openBack = [
  [0, 1420, 1400, 1290, 1240, -0.08],
  [30, 1395, 1345, 1260, 1220, 0.0],
  [45, 1380, 1350, 1275, 1220, 0.0],
  [90, 1320, 1370, 1230, 1140, 0.16],
  [120, 1305, 1370, 1290, 1100, -0.08],
  [135, 1385, 1390, 1240, 1020, 0.08],
  [165, 1590, 1560, 1370, 1020, -0.16],
  [225, 1250, 1340, 1155, 985, 0.0],
  [240, 1195, 1310, 1260, 1085, -0.16],
  [285, 1120, 1185, 1230, 1185, 0.16],
  [300, 1225, 1280, 1295, 1245, 0.0],
  [330, 1330, 1330, 1300, 1215, 0.08],
] as const;

// A standing kick reaches the hound's flank below a sword swing. Keep the
// guard slightly closed to clear a belt knife, then tuck the leg back
// before the player returns to the simulation position.
const standingKick = (seconds: number) => ({
  x: 0,
  z: 0,
  yaw: 0,
  step: undefined,
  guardWeight:
    0.1 + 0.75 * Math.min(1, Math.max(0, (seconds - kickContact - 0.12) / 0.28)),
});

// Heading and root spacing to the hound's body in mm, excluding ears and tail.
const houndStances = [
  [0, 1705, 1550],
  [30, 1720, 1690],
  [60, 1605, 1535],
  [90, 1605, 1475],
  [120, 1670, 1525],
  [150, 1915, 1775],
  [180, 1935, 1795],
  [210, 1745, 1675],
  [240, 1545, 1475],
  [270, 1535, 1420],
  [300, 1630, 1450],
  [330, 1775, 1650],
] as const;

// Only the rendered footwork closes the gap. Keep the camera, detection
// and the next legal step at the simulation position.
const bladeStep = (
  player: Actor,
  state: SbState,
  grab: number,
  { weapon }: NonNullable<Actor["strike"]>,
  actors: ReadonlyMap<number, Actor>,
) => {
  const victim = state.guards.find((g) => g.id === state.hero.takedown?.id);
  if (!victim) return;
  const dx = victim.x - player.x;
  const dy = victim.y - player.y;
  const distance = Math.hypot(dx, dy);
  if (!distance) return;
  const hound = victim.kind === "hound";
  let bias = 0;
  let gap = distance * SILENT_BLADE_UNIT;
  const facing = victim.fx * dx + victim.fy * dy;
  const side = victim.fy * dx - victim.fx * dy;
  const angle = Math.atan2(side, facing) * (180 / Math.PI);
  const guard = actors.get(victim.id);
  const body = guard?.motion.humanBody ?? "male";
  const role = victim.kind === "captain" ? "captain" : "patrol";
  const female = player.motion.humanBody === "female";
  const stances = hound
    ? houndStances
    : weapon === "dagger"
      ? daggerStances[body][role]
      : body === "female" && role === "captain" && !guard?.cloak
        ? openBack
        : slashStances[body][role];
  let nearest = 180;
  for (const row of stances) {
    const delta = ((row[0] - angle + 540) % 360) - 180;
    if (Math.abs(delta) >= Math.abs(nearest)) continue;
    nearest = delta;
    if (row.length === 3) {
      gap = (female ? row[2] : row[1]) / 1000;
      bias = female ? -0.26 : -0.29;
    } else if (row.length === 6 || row.length === 7) {
      const [, swordMale, swordFemale, axeMale, axeFemale, aim, axeAim = aim] = row;
      const spacing =
        weapon === "axe"
          ? female
            ? axeFemale
            : axeMale
          : female
            ? swordFemale
            : swordMale;
      gap = spacing / 1000;
      bias = weapon === "axe" && !female ? axeAim : aim;
    } else {
      const [, maleGap, femaleGap, aim, finish = aim] = row;
      const follow = Math.max(0, Math.min(1, (grab - 0.25) * 2));
      gap = (female ? femaleGap : maleGap) / 1000;
      bias = aim + (finish - aim) * follow;
    }
  }
  const turn = nearest * (Math.PI / 180) * Math.min(1, grab * 6);
  // At close quarters the same step makes room for the grip.
  const u = Math.min(1, Math.min(grab, 1 - grab) / 0.25);
  const amount = u * u * (3 - 2 * u);
  player.root.rotation.y = Math.atan2(dx, -dy) - bias;
  const advance = distance - gap / SILENT_BLADE_UNIT;
  const ux = (Math.sign(advance) * dx) / distance;
  const uy = (Math.sign(advance) * dy) / distance;
  const travel = stepReach(state, player, ux, uy, Math.abs(advance));
  return {
    turn,
    hound,
    x: player.x + ux * travel * amount,
    y: player.y + uy * travel * amount,
  };
};

// Sweep the full step before easing it. Resolving its endpoint alone can
// change the line of the blade or put the player on the far side of cover.
const stepReach = (
  { level }: SbState,
  { x, y }: Pick<Actor, "x" | "y">,
  dx: number,
  dy: number,
  distance: number,
) => {
  const edge = level.half - SB_HERO.radius;
  const limit = Math.min(
    distance,
    dx ? (edge - Math.sign(dx) * x) / Math.abs(dx) : Infinity,
    dy ? (edge - Math.sign(dy) * y) / Math.abs(dy) : Infinity,
  );
  // Allow travel away from an already touching wall, stopping just short on entry.
  const reach = silentBladeRayReach(
    level.blocks,
    level.ponds,
    x,
    y,
    dx,
    dy,
    limit,
    SB_HERO.radius - 1e-8,
  );
  return reach < distance ? Math.max(0, reach - 1e-7) : distance;
};

/** Hidden figures remain identifiable through their cover; source materials and other actors stay untouched. */
const ghostActor = (actor: Actor, hidden: boolean) => {
  const current = actor.motion.root.children[0];
  if (actor.ghost === hidden && actor.appearanceRoot === current) return;
  actor.appearanceRoot = current;
  actor.root.traverse((object) => {
    if (!(object instanceof Mesh) || !object.visible) return;
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material]) {
      if (!("opacity" in material)) continue;
      let original = actor.materials.get(material);
      if (!original) {
        original = {
          transparent: material.transparent,
          depthWrite: material.depthWrite,
          depthTest: material.depthTest,
          opacity: material.opacity,
        };
        actor.materials.set(material, original);
      }
      const transparent = hidden || original.transparent;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.needsUpdate = true;
      }
      material.opacity = hidden ? original.opacity * 0.55 : original.opacity;
      material.depthWrite = hidden ? false : original.depthWrite;
      material.depthTest = hidden ? false : original.depthTest;
    }
    object.renderOrder = hidden ? 40 : 0;
  });
  actor.ghost = hidden;
};

// A legal step gives the infiltrator a stable speed even between ticks.
// Patrols use the distance their smoothed positions actually covered.
const advanceGait = (actor: Actor, distance: number, speed: number, delta: number) => {
  const scale = actor.root.scale.x;
  const stride = actor.motion.strideLengths
    ? travelStride((speed * SILENT_BLADE_UNIT) / scale)
    : undefined;
  actor.gait += characterWalkCycles(
    distance * SILENT_BLADE_UNIT,
    scale,
    delta,
    actor.motion.humanBody,
    stride,
    actor.motion.strideLengths,
  );
  return stride;
};

type Actor = {
  root: Group;
  detail?: CharacterModelDetail;
  setDetail?: (detail: CharacterModelDetail, pixels: number) => void;
  motion: Pick<
    Awaited<ReturnType<typeof createCharacterModelMotion>>,
    "root" | "duration" | "dispose" | "humanBody" | "strideLengths"
  > & { render: CombatRender; finishPoseBlend?: () => void };
  turn?: ReturnType<typeof createTravelTurn>;
  pivot?: ReturnType<typeof bindIdlePivot>;
  sweep?: { start: number; from: number };
  x: number;
  y: number;
  cloak?: boolean;
  strike?: { seconds: number; weapon: string };
  downAt: number;
  biteAt: number;
  gait: number;
  patrolSpeed: number;
  materials: WeakMap<
    Material,
    { transparent: boolean; depthWrite: boolean; depthTest: boolean; opacity: number }
  >;
  ghost: boolean;
  appearanceRoot?: Object3D;
};
