import {
  Box3,
  Color,
  Group,
  type Material,
  Mesh,
  type Object3D,
  type Sprite,
  Vector3,
} from "three";
import { SB_PROP_ART, type SbSfx, TD_SHURIKEN_IMAGE_URL } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import {
  MAX_FRAME_RATE,
  renderingFrames,
  waitingFrameRate,
} from "@/libs/rendering/frameLoop";
import {
  eventSound,
  silentBladeOutlawLooks,
  silentBladeSun,
} from "@/libs/rendering/silentBladePresentation";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import {
  acquireWorldTexture,
  loadWorldBillboard,
} from "@/libs/rendering/world3d/billboard";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import {
  createWorldSilentBladeCamp,
  SILENT_BLADE_UNIT,
} from "@/libs/rendering/world3d/silentBladeCamp";
import { createSilentBladeCones } from "@/libs/rendering/world3d/silentBladeCones";
import { createSilentBladeEffects } from "@/libs/rendering/world3d/silentBladeEffects";
import { createSilentBladeOverlay } from "@/libs/rendering/world3d/silentBladeOverlay";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import { SB_REGION_INFO, SB_TICK_SECONDS } from "@/libs/silentBlade/content";
import { type SbLevelRef, sbLevel } from "@/libs/silentBlade/level";
import { SB_DIRECTIONS } from "@/libs/silentBlade/nav";
import {
  type SbEvent,
  type SbState,
  sbHeroHidden,
  sbHeroStep,
} from "@/libs/silentBlade/sim";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

/** Live simulation state reaches the scene without scheduling a React render. */
export interface SilentBladeSceneView {
  state: SbState | null;
  pending: number;
  /** The first step leaves the camp overview and starts the run's clock. */
  started: boolean;
}

const VIEW_UNITS = 12.5;
const SETTLE_MS = 2500;

/** Render the deterministic stealth run with physical hex ground, cover and independently posed modular figures. */
export const createSilentBladeScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  level: SbLevelRef;
  appearance?: SpriteAppearance;
  onFrame: (delta: number) => void;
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
    height: () => Math.max(1, options.mount.clientHeight),
  });
  game.controls.enabled = false;
  game.canvas.setAttribute(
    "aria-label",
    "Silent Blade camp. Move with arrow keys, WASD or the camp joystick.",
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
  const actors = new Map<number, Actor>(),
    leases: ReturnType<typeof acquireWorldTexture>[] = [];
  const projectiles = new Map<number, Sprite>(),
    spareProjectiles: Sprite[] = [];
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
  let projectile: Awaited<ReturnType<typeof loadWorldBillboard>> | undefined;
  let wake = () => {};
  let hero: Actor | undefined,
    disposed = false,
    unsubscribe: (() => void) | undefined,
    last = 0,
    presented = -Infinity,
    overAt: number | undefined;
  let heroCue: CharacterAnimationName = "idle",
    heroCueAt = 0,
    heroCueUntil = 0,
    flashAt = -Infinity,
    flashDuration = 0,
    flashStrength = 0;
  const sounds = new Map<string, number>(),
    viewTarget = new Vector3(),
    target = new Vector3(),
    cameraOffset = new Vector3(0, 30, 18);
  let units = 0,
    overviewWidth = 0,
    overviewHeight = 0,
    overview: { units: number; target: Vector3 } | undefined;
  const weather = createWorldWeather3d({
    scene: game.scene,
    signal,
    invalidate: () => wake(),
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe?.();
    unsubscribe = undefined;
    owner.abort();
    hero?.motion?.dispose();
    hero?.fallback?.dispose();
    for (const actor of actors.values()) {
      actor.motion?.dispose();
      actor.fallback?.dispose();
    }
    for (const lease of leases) lease.release();
    projectile?.dispose();
    projectiles.clear();
    spareProjectiles.length = 0;
    camp?.dispose();
    cones.dispose();
    effects.dispose();
    overlay.dispose();
    weather.dispose();
    game.dispose();
    motion.removeEventListener("change", wake);
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const actor = async (
    appearance: SpriteAppearance,
    x: number,
    y: number,
    scale: number,
  ): Promise<Actor> => {
    const root = new Group();
    root.scale.setScalar(scale);
    const model = await createCharacterModelMotion({
      appearance,
      animation: "idle",
      signal,
      invalidate: () => wake(),
      onError: (error) =>
        reportRendererFailure(error, { surface: "silent-blade", phase: "init" }),
    });
    signal.throwIfAborted();
    root.add(model.root);
    game.scene.add(root);
    for (const name of ["walk", "slash", "hurt", "die", "combat"] as const)
      void model.prepare(name).catch((error: unknown) => {
        if (!signal.aborted)
          reportRendererFailure(error, { surface: "silent-blade", phase: "init" });
      });
    return {
      root,
      motion: model,
      x,
      y,
      downAt: 0,
      materials: new WeakMap(),
      ghost: false,
    };
  };
  try {
    const pending = [
      createWorldSilentBladeCamp(level, signal).then((model) => {
        camp = model;
        game.scene.add(model.container);
      }),
      actor(
        options.appearance ?? resolveSpriteAppearance({ gender: "Male" }),
        level.start.x,
        level.start.y,
        1.12,
      ).then((a) => {
        hero = a;
      }),
      loadWorldBillboard(TD_SHURIKEN_IMAGE_URL, 0.45 * SILENT_BLADE_UNIT, signal).then(
        (p) => {
          projectile = p;
        },
      ),
      ...level.guards.map(async (guard, index) => {
        let a: Actor;
        if (guard.kind === "hound") {
          const fallback = await loadWorldBillboard(
            SB_PROP_ART["hound-stand"].url,
            0.95,
            signal,
          );
          const images = await Promise.all(
            (["hound-stand", "hound-run1", "hound-run2"] as const).map(async (id) => {
              const lease = acquireWorldTexture(SB_PROP_ART[id].url, 256);
              leases.push(lease);
              return lease.resource;
            }),
          );
          const root = new Group();
          root.add(fallback.sprite);
          game.scene.add(root);
          a = {
            root,
            fallback,
            images,
            x: guard.x,
            y: guard.y,
            downAt: 0,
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
          );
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
      if (event.type === "strike" || event.type === "hurt") {
        heroCue = event.type === "strike" ? "slash" : "hurt";
        heroCueAt = now;
        heroCueUntil =
          now + Math.max(400, (player.motion?.duration(heroCue) ?? 0.6) * 1000);
      }
      if (event.type === "takedown") {
        const a = actors.get(event.id);
        if (a) a.downAt = now;
      }
      if (event.type === "alert" || event.type === "hurt" || event.type === "over") {
        flashAt = now;
        flashDuration = event.type === "over" ? 900 : 300;
        flashStrength =
          event.type === "alert" ? 0.12 : event.type === "hurt" ? 0.28 : 0.35;
      }
    };
    const screen = (x: number, y: number, above = 0) => {
      const p = world.point(x, y, above).project(game.camera);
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
      for (const b of level.blocks)
        if (b.kind === "hut")
          for (const x of [b.x - b.hw, b.x + b.hw])
            for (const y of [b.y - b.hh, b.y + b.hh]) include(x, y, 3);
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
    const tick = (now: number) => {
      if (disposed || !game.isActive()) {
        unsubscribe?.();
        unsubscribe = undefined;
        last = 0;
        return;
      }
      const initial = options.getView(),
        rate =
          initial.started || initial.state?.over
            ? MAX_FRAME_RATE
            : waitingFrameRate(motion.matches || !game.visualEffects.spriteAnimations);
      if (now - presented < renderingFrames.minimumInterval(rate)) return;
      const startedAt = performance.now(),
        delta = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      presented = now;
      try {
        options.onFrame(delta);
        const view = options.getView(),
          state = view.state;
        const rect = game.canvas.getBoundingClientRect();
        width = Math.max(1, rect.width);
        height = Math.max(1, rect.height);
        if (!state) {
          game.renderNow({ now, startedAt, rate });
          return;
        }
        const reduced = motion.matches || !game.visualEffects.spriteAnimations;
        for (const event of state.events) cue(event, now);
        state.events.length = 0;
        const live = view.started && !state.over,
          ahead = live ? Math.min(1, view.pending / SB_TICK_SECONDS) : 0;
        const walking = state.hero.takedown
            ? undefined
            : SB_DIRECTIONS[state.hero.move],
          step = walking ? sbHeroStep(state) * ahead : 0;
        player.x = state.hero.x + (walking?.x ?? 0) * step;
        player.y = state.hero.y + (walking?.y ?? 0) * step;
        player.root.position.copy(world.point(player.x, player.y));
        const direction = SB_DIRECTIONS[state.hero.facing];
        if (direction) player.root.rotation.y = Math.atan2(direction.x, -direction.y);
        const cued = now < heroCueUntil,
          animation: CharacterAnimationName =
            state.over && !state.won
              ? "die"
              : cued
                ? heroCue
                : walking && live
                  ? "walk"
                  : "idle";
        if (state.over) overAt ??= now;
        else overAt = undefined;
        const seconds = reduced
          ? 0
          : animation === "die"
            ? (now - (overAt ?? now)) / 1000
            : cued
              ? (now - heroCueAt) / 1000
              : now / 1000;
        player.motion?.render(
          animation,
          seconds,
          animation !== "die" && animation !== "slash" && animation !== "hurt",
        );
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
          if (guard.state !== "down")
            a.root.rotation.y = Math.atan2(guard.fx, -guard.fy);
          const down = guard.state === "down",
            stunned = state.tick < guard.stunUntil;
          const name: CharacterAnimationName = down
            ? "die"
            : guard.state === "grabbed"
              ? "hurt"
              : moving && !stunned
                ? "walk"
                : guard.state === "alert"
                  ? "combat"
                  : "idle";
          a.motion?.render(
            name,
            reduced ? 0 : down ? Math.max(0, now - a.downAt) / 1000 : now / 1000,
            !down,
          );
          if (a.fallback) {
            a.root.rotation.y = 0;
            const image =
              moving && !reduced
                ? a.images?.[1 + (Math.floor(now / 110) % 2)]
                : a.images?.[0];
            if (image) a.fallback.sprite.material.map = image;
            a.fallback.sprite.scale.x =
              Math.abs(a.fallback.sprite.scale.x) * (guard.fx < 0 ? -1 : 1);
            a.fallback.sprite.scale.y = down ? 0.5 : 0.95;
          }
        }
        const active = new Set<number>();
        for (const k of state.kunai) {
          active.add(k.id);
          let sprite = projectiles.get(k.id);
          if (!sprite) {
            sprite = spareProjectiles.pop() ?? blade.sprite.clone();
            projectiles.set(k.id, sprite);
            game.scene.add(sprite);
          }
          sprite.position.copy(world.point(k.x + k.vx * ahead, k.y + k.vy * ahead, 1));
        }
        blade.sprite.material.rotation = reduced ? 0 : now / 45;
        for (const [id, sprite] of projectiles)
          if (!active.has(id)) {
            sprite.removeFromParent();
            projectiles.delete(id);
            spareProjectiles.push(sprite);
          }
        world.syncPouches(state.pouches);
        cones.update(state, actors, world.point);
        if (width !== overviewWidth || height !== overviewHeight || !overview) {
          overviewWidth = width;
          overviewHeight = height;
          overview = makeOverview();
        }
        const targetUnits = view.started ? VIEW_UNITS : overview.units;
        target.copy(
          view.started ? world.point(player.x, player.y, 0.8) : overview.target,
        );
        if (view.started) {
          const halfWidth =
              (targetUnits * SILENT_BLADE_UNIT * Math.max(1, width / height)) / 2,
            halfDepth =
              (targetUnits * SILENT_BLADE_UNIT * Math.max(1, height / width)) /
              2 /
              0.857;
          // The generated ground apron keeps the infiltrator in view near camp edges on tall phones.
          const room = (level.half + 7) * SILENT_BLADE_UNIT;
          target.x = clampRoom(target.x, room - halfWidth);
          target.z = clampRoom(target.z, room - halfDepth);
        }
        if (units === 0) {
          units = targetUnits;
          viewTarget.copy(target);
        } else {
          const ease = 1 - Math.exp(-delta * (view.started ? 8 : 3));
          units += (targetUnits - units) * ease;
          viewTarget.lerp(target, ease);
        }
        const span = units * SILENT_BLADE_UNIT;
        game.camera.left = (-span * Math.max(1, width / height)) / 2;
        game.camera.right = -game.camera.left;
        game.camera.top = (span * Math.max(1, height / width)) / 2;
        game.camera.bottom = -game.camera.top;
        game.camera.zoom = 1;
        game.camera.position.copy(viewTarget).add(cameraOffset);
        game.controls.target.copy(viewTarget);
        game.camera.lookAt(viewTarget);
        game.camera.updateProjectionMatrix();
        game.camera.updateMatrixWorld(true);
        weather.update({
          frame: { now, delta, reducedMotion: motion.matches },
          weather: { kind: "clear", intensity: 0 },
          enabled: game.visualEffects.weather,
          camera: game.camera,
          target: viewTarget,
          sun,
          brightness: 1,
          pixelsPerMetre: Math.min(width, height) / span,
        });
        game.lighting.sun.target.position.copy(viewTarget);
        game.lighting.sun.position
          .copy(viewTarget)
          .add(new Vector3(sun.x * 35, sun.z * 35, -sun.y * 35));
        game.lighting.sun.intensity = game.visualEffects.sunlight ? 3 : 0;
        game.lighting.ambient.intensity = 1.6;
        game.setShadows(game.visualEffects.shadows && game.visualEffects.sunlight);
        effects.update(state, now, game.camera, world.point, reduced);
        overlay.render({
          state,
          started: view.started,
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
        game.renderNow({ now, startedAt, rate });
        if (overAt !== undefined && now - overAt > SETTLE_MS) {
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

/** Hidden figures remain identifiable through their cover; source materials and other actors stay untouched. */
const ghostActor = (actor: Actor, hidden: boolean) => {
  const current = actor.motion?.root.children[0];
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

const clampRoom = (value: number, limit: number) =>
  limit <= 0 ? 0 : Math.max(-limit, Math.min(limit, value));

type Actor = {
  root: Group;
  motion?: Awaited<ReturnType<typeof createCharacterModelMotion>>;
  fallback?: Awaited<ReturnType<typeof loadWorldBillboard>>;
  images?: Awaited<ReturnType<typeof acquireWorldTexture>["resource"]>[];
  x: number;
  y: number;
  downAt: number;
  materials: WeakMap<
    Material,
    { transparent: boolean; depthWrite: boolean; depthTest: boolean; opacity: number }
  >;
  ghost: boolean;
  appearanceRoot?: Object3D;
};
