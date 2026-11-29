import alea from "alea";
import { Container, Graphics, RenderLayer, Sprite, Text, Texture } from "pixi.js";
import {
  SB_PROP_ART,
  type SbPropArtName,
  type SbSfx,
  TD_SHURIKEN_IMAGE_URL,
} from "@/drizzle/constants";
import type { LpcCatalog } from "@/libs/lpc/catalog";
import { lpcFacing } from "@/libs/lpc/catalog";
import {
  createLpcCharacter,
  type LpcCharacter,
} from "@/libs/rendering/primitives/character";
import {
  createGlowTexture,
  createSoftShadowTexture,
} from "@/libs/rendering/primitives/shadow";
import { createWorldSprites } from "@/libs/rendering/primitives/sprites";
import { createHexTerrain } from "@/libs/rendering/primitives/terrain";
import { createProjectedWorldLighting } from "@/libs/rendering/projectedWorldLighting";
import { createGameRenderer } from "@/libs/rendering/runtime";
import { createTowerDefenseFx } from "@/libs/rendering/scenes/towerDefenseFx";
import { prepareTowerDefenseTerrain } from "@/libs/rendering/scenes/towerDefenseTerrain";
import { createRenderScope } from "@/libs/rendering/scope";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import {
  SB_GUARD_INFO,
  SB_REGION_INFO,
  SB_TICK_SECONDS,
  type SbRegion,
} from "@/libs/silentBlade/content";
import { type SbLevel, type SbLevelRef, sbLevel } from "@/libs/silentBlade/level";
import {
  inCircle,
  SB_DIRECTIONS,
  type SbBlock,
  type SbCircle,
} from "@/libs/silentBlade/nav";
import {
  type SbEvent,
  type SbGuard,
  type SbState,
  sbBushesHide,
  sbHeroStep,
} from "@/libs/silentBlade/sim";
import type {
  LpcAnimation,
  LpcDirection,
  SpriteAppearance,
  SpriteLayer,
} from "@/validators/lpc";

export interface SilentBladeSceneView {
  state: SbState | null;
  /** Real seconds simulated past `state.tick`, for smooth motion between ticks. */
  pending: number;
  /** Whether the contract has begun; before the first step the camera shows the camp. */
  started: boolean;
}

/** Units the camera shows across the shorter of its two spans while playing. */
const VIEW_UNITS = 12.5;
/** The LPC sheet's feet sit this far below its frame's centre, in frame heights. */
const LPC_FOOT = 60 / 64 - 0.5;
const HERO_SCALE = 1.45;
const GUARD_SCALE = 1.45;
const CAPTAIN_SCALE = 1.75;
/** How long the field keeps animating after the run ends, for its closing effects. */
const GAME_OVER_SETTLE_MS = 2_500;
/** Screen-edge pointers: how far in from the edge they sit, in CSS pixels. */
const POINTER_INSET = 22;
/**
 * What the HUD covers, in CSS pixels: the band along the top holding the hearts, the
 * buttons and the centred plate, and the smoke button's corner.
 */
const HUD_BAND = 56;
/** The HUD plate's extra line counting down to dawn, under the dawn deadline. */
const DAWN_LINE = 20;
const SMOKE_CORNER = 96;
/** Share of the field's height above the briefing, which the camp overview fills. */
const OVERVIEW_FIELD = 0.64;
/** Rays a vision cone is traced with. */
const CONE_RAYS = 44;

/** Cone colours by how much an outlaw has noticed. */
const CONE_CALM = 0xffe27a;
/** A calm cone's outline, darker so it reads on sand and snow too. */
const CONE_CALM_EDGE = 0xb07a10;
const CONE_WARY = 0xffa53b;
const CONE_ALERT = 0xff1a1a;

/**
 * Renders a Silent Blade contract from the deterministic simulation: the camp on the
 * region's hex terrain, the outlaws and the cones they see along, the infiltrator, kunai,
 * smoke and pouches. Before the contract begins the camera shows the whole camp; once it
 * begins it follows the infiltrator. `onFrame` advances the run and `getView` exposes it.
 */
export const createSilentBladeScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  level: SbLevelRef;
  lpcCatalog?: LpcCatalog;
  appearance?: SpriteAppearance;
  onFrame: (delta: number) => void;
  /** Play a game sound effect; the caller applies the player's sound settings. */
  playSound?: (cue: SbSfx, volume: number) => void;
  getView: () => SilentBladeSceneView;
}) => {
  const level = sbLevel(options.level);
  const region = SB_REGION_INFO[level.region];
  const game = await createGameRenderer({
    lpcCatalog: options.lpcCatalog,
    surface: "silent-blade",
    mount: options.mount,
    signal: options.signal,
    onError: options.onError,
    background: 0x0b0d16,
    height: () => Math.max(1, options.mount.clientHeight),
  });
  try {
    const scope = createRenderScope(game);
    const camera = new Container();
    const world = new Container({ isRenderGroup: true });
    const terrainLayer = new Container();
    const cones = new Graphics();
    const groundFx = new Graphics();
    const pickupGlowLayer = new Container({ label: "silent-blade-pickup-glows" });
    const actorLayer = new Container({ label: "silent-blade-actors" });
    const sceneryGround = new RenderLayer();
    const depthLayer = new RenderLayer({ sortableChildren: true });
    const unlitLayer = new RenderLayer();
    const smokeLayer = new Container({ label: "silent-blade-smoke" });
    const projectileLayer = new Container();
    const overlay = new Container({ label: "silent-blade-overlay" });
    const fx = createTowerDefenseFx();
    game.own(fx.dispose);
    world.addChild(
      terrainLayer,
      cones,
      groundFx,
      pickupGlowLayer,
      actorLayer,
      depthLayer,
      unlitLayer,
      smokeLayer,
      projectileLayer,
      fx.container,
      overlay,
    );
    camera.addChild(world);
    const sky = new Graphics();
    const vignetteTexture = createVignetteTexture();
    const vignette = new Sprite(vignetteTexture);
    game.own(() => vignetteTexture.destroy(true));
    const screenFlash = new Graphics();
    const pointers = new Graphics();
    game.stage.addChild(camera, sky, vignette, screenFlash, pointers);

    // Terrain: the region's biome, one hex per unit. Trees and rocks are the terrain's own
    // scenery, drawn exactly where the simulation collides with them; huts, crates, bushes
    // and the camp's lanterns join the same lit scenery.
    const half = level.half;
    const terrain = prepareTowerDefenseTerrain(
      `silentBlade:${level.key}`,
      Math.ceil(2 * half + 30),
      { units: half + 0.5 },
      region.biome,
      {
        half,
        ponds: level.ponds,
        obstacles: level.blocks
          .filter((block) => block.kind === "tree" || block.kind === "rock")
          .map((block) => ({
            x: block.x,
            y: block.y,
            kind: block.kind === "tree" ? ("tree" as const) : ("rock" as const),
          })),
      },
    );
    const { unitPx, center } = terrain;
    const scenery = [...terrain.scenery, ...campScenery(level, center, unitPx)].sort(
      (a, b) => b.groundY - a.groundY,
    );
    const lighting = createProjectedWorldLighting(game, terrainLayer);
    // Every artwork load starts now, so a cold start waits on one round trip, not five.
    const looks = outlawLooks(level.region);
    const propArt = Promise.all([
      game.assets.texture(TD_SHURIKEN_IMAGE_URL, 64).catch(() => Texture.WHITE),
      SB_PROP_ART.pouch
        ? game.assets.texture(SB_PROP_ART.pouch.url, 128).catch(() => null)
        : Promise.resolve(null),
    ]);
    const heroBody =
      options.appearance && game.lpcCatalog
        ? createLpcCharacter(game, options.appearance, "all").catch(() => null)
        : null;
    const houndLoad = level.guards.some((guard) => guard.kind === "hound")
      ? Promise.all(
          (["hound-stand", "hound-run1", "hound-run2"] as const).map((name) => {
            const art = SB_PROP_ART[name];
            return art ? game.assets.texture(art.url, 160).catch(() => null) : null;
          }),
        )
      : [null, null, null];
    const guardBodies = level.guards.map((guard, index) => {
      const look =
        guard.kind === "captain"
          ? looks.captain
          : looks.crew[index % looks.crew.length];
      return guard.kind !== "hound" && game.lpcCatalog && look
        ? createLpcCharacter(game, look, "all").catch(() => null)
        : null;
    });
    const [hexes, sprites] = await Promise.all([
      createHexTerrain(scope, terrain.terrain),
      createWorldSprites(scope, scenery, lighting),
    ]);
    if (game.isDisposed())
      throw new DOMException("Silent Blade cancelled", "AbortError");
    lighting.container.addChild(hexes.container, sprites.container, sceneryGround);
    game.own(lighting.registerTerrain(hexes.container, terrain.terrain));
    terrainLayer.addChild(lighting.container);
    terrainLayer.scale.set(1 / unitPx);
    terrainLayer.position.set(-center.x / unitPx, -center.y / unitPx);
    sprites.attachLayers({ ground: sceneryGround, world: depthLayer, ui: unlitLayer });
    const depthOf = (y: number) => -(y * unitPx + center.y);
    // Blocks and bushes whose artwork is unavailable still show where they stand.
    world.addChildAt(drawMissingProps(level), 2);

    const contactTexture = createSoftShadowTexture();
    const glow = createGlowTexture();
    game.own(() => {
      contactTexture.destroy(true);
      glow.destroy(true);
    });
    const contact = (width: number) => {
      const sprite = new Sprite(contactTexture);
      sprite.anchor.set(0.5);
      sprite.width = width;
      sprite.height = width * 0.36;
      return sprite;
    };
    const [kunaiTexture, pouchTexture] = await propArt;
    if (game.isDisposed())
      throw new DOMException("Silent Blade cancelled", "AbortError");

    // The infiltrator, with a soft ring that picks it out of the camp.
    const heroRoot = new Container();
    const heroRing = new Graphics()
      .ellipse(0, 0, 0.5, 0.21)
      .stroke({ color: 0xe8fbff, alpha: 0.85, width: 0.05 });
    const youBeacon = new Graphics();
    const youLabel = new Text({
      text: "YOU\n▼",
      style: {
        align: "center",
        lineHeight: 44,
        fontFamily: "Arial Black, Arial, sans-serif",
        fontSize: 48,
        fontWeight: "900",
        fill: 0x7fe0ff,
        stroke: { color: 0x04121a, width: 8 },
      },
    });
    youLabel.anchor.set(0.5, 1);
    youLabel.scale.set(0.011, -0.011);
    heroRoot.addChild(contact(0.95), heroRing, youBeacon, youLabel);
    // In smoke a second, whiter ring is drawn above the cloud so the infiltrator stays found.
    const smokeRing = new Graphics()
      .ellipse(0, 0, 0.52, 0.22)
      .stroke({ color: 0xffffff, alpha: 0.95, width: 0.08 });
    smokeRing.visible = false;
    overlay.addChild(smokeRing);
    actorLayer.addChild(heroRoot);
    depthLayer.attach(heroRoot);
    const hero: LpcCharacter | null = await heroBody;
    if (game.isDisposed())
      throw new DOMException("Silent Blade cancelled", "AbortError");
    if (hero) {
      hero.sprite.scale.set(HERO_SCALE, -HERO_SCALE);
      hero.sprite.position.set(0, LPC_FOOT * HERO_SCALE);
      heroRoot.addChild(hero.sprite);
    } else
      heroRoot.addChild(
        new Graphics()
          .circle(0, 0.45, 0.35)
          .fill(0x1b1f33)
          .stroke({ color: 0xffffff, width: 0.05 }),
      );
    let heroAnimation: LpcAnimation = "idle",
      heroAnimationUntil = 0,
      heroDirection: LpcDirection = 0,
      heroRestart = false,
      hurtUntil = 0;
    const cueHero = (animation: LpcAnimation, now: number) => {
      heroAnimation = animation;
      heroAnimationUntil = now + (hero?.durations[animation] ?? 400);
      heroRestart = true;
    };

    // Outlaws: dressed by region and kind, each with its cone, mark and alarm sign.
    // Hounds: a standing pose and two gallop frames, mirrored to their heading.
    const houndArt = await houndLoad;
    const views = new Map<number, GuardView>();
    const initial = options.getView().state;
    if (initial)
      await Promise.all(
        initial.guards.map(async (guard, index) => {
          const root = new Container();
          const markRing = new Graphics()
            .ellipse(0, 0, 0.62, 0.26)
            .stroke({ color: 0xff4d4d, alpha: 0.9, width: 0.06 });
          root.addChild(contact(guard.kind === "hound" ? 0.8 : 0.95));
          if (guard.target) root.addChild(markRing);
          let body: LpcCharacter | null = null;
          let fallback: Graphics | null = null;
          const hound = guard.kind === "hound" ? new Sprite(Texture.EMPTY) : null;
          if (hound) {
            hound.anchor.set(0.5, 1);
            root.addChild(hound);
          } else body = (await guardBodies[index]) ?? null;
          if (body) {
            const scale = guard.kind === "captain" ? CAPTAIN_SCALE : GUARD_SCALE;
            body.sprite.scale.set(scale, -scale);
            body.sprite.position.set(0, LPC_FOOT * scale);
            root.addChild(body.sprite);
          } else if (!hound) {
            fallback = new Graphics()
              .circle(0, 0.45, 0.35)
              .fill(guard.target ? 0x7a2b2b : 0x4a3b2b)
              .stroke({ color: 0x000000, width: 0.05 });
            root.addChild(fallback);
          }
          const sign = new Text({
            text: "?",
            style: {
              fontFamily: "Arial Black, Arial, sans-serif",
              fontSize: 64,
              fontWeight: "900",
              fill: 0xffd36b,
              stroke: { color: 0x1a0d00, width: 10 },
            },
          });
          sign.anchor.set(0.5, 1);
          sign.scale.set(0.011, -0.011);
          sign.visible = false;
          const meter = new Graphics();
          const marker = new Graphics();
          root.addChild(meter, sign, marker);
          actorLayer.addChild(root);
          depthLayer.attach(root);
          views.set(guard.id, {
            root,
            body,
            hound,
            fallback,
            sign,
            meter,
            marker,
            markRing: guard.target ? markRing : null,
            x: guard.x,
            y: guard.y,
            direction: lpcFacing(guard.fx, guard.fy),
            downAt: 0,
            bodyDone: false,
          });
        }),
      );
    if (game.isDisposed())
      throw new DOMException("Silent Blade cancelled", "AbortError");

    // Kunai and smoke, pooled across frames.
    const kunaiSprites = new Map<number, Sprite>();
    const spareKunai: Sprite[] = [];
    const smokeSprites = new Map<number, Sprite[]>();
    const pouchViews = new Map<number, { item: Sprite | null; glow: Sprite }>();

    let viewScale = 1;
    let width = 1,
      height = 1;
    const resize = (nextWidth: number, nextHeight: number) => {
      width = nextWidth;
      height = nextHeight;
      sky.clear().rect(0, 0, width, height).fill(0xffffff);
      screenFlash.clear().rect(0, 0, width, height).fill(0xffffff);
      screenFlash.alpha = 0;
      vignette.width = width;
      vignette.height = height;
    };
    game.setResize(resize);

    // Each event kind keeps its own gap, so a busy moment stays a rhythm.
    const lastSound = new Map<string, number>();
    const handleEvent = (event: SbEvent, state: SbState, now: number) => {
      const cue = eventSound(event);
      if (cue && options.playSound) {
        const [name, volume, gapMs] = cue;
        if (now - (lastSound.get(name) ?? Number.NEGATIVE_INFINITY) >= gapMs) {
          lastSound.set(name, now);
          options.playSound(name, volume);
        }
      }
      switch (event.type) {
        case "strike":
          cueHero("slash", now);
          break;
        case "takedown": {
          const view = views.get(event.id);
          if (view) view.downAt = now;
          fx.burst(event.x, event.y + 0.5, {
            color: event.target ? 0xff4d4d : 0xd9d9d9,
            count: event.target ? 18 : 10,
            speed: 2.4,
            size: 0.3,
            life: 0.45,
          });
          fx.ring(event.x, event.y, {
            to: 0.9,
            color: 0xffffff,
            life: 0.35,
            width: 0.06,
          });
          if (event.target) fx.shake(0.12, 0.18);
          break;
        }
        case "noise":
          fx.ring(event.x, event.y, {
            to: event.radius,
            color: event.kind === "splash" ? 0x8fd3ff : 0xfff1b8,
            fill: 0.05,
            life: 0.7,
            width: 0.05,
          });
          break;
        case "alert":
          fx.flash(0xff2a2a, 0.12, 0.25);
          break;
        case "hurt":
          hurtUntil = now + 240;
          fx.flash(0xff2a2a, 0.28, 0.3);
          fx.shake(0.14, 0.18);
          cueHero("hurt", now);
          break;
        case "deflect":
          fx.burst(event.x, event.y, {
            color: 0xffe9a8,
            count: 5,
            speed: 2,
            size: 0.18,
            life: 0.25,
          });
          break;
        case "smoke":
          fx.burst(event.x, event.y + 0.4, {
            color: 0xc9c9d6,
            count: 26,
            speed: event.radius * 1.4,
            size: 0.7,
            life: 0.8,
          });
          break;
        case "substitute":
          fx.burst(event.x, event.y + 0.5, {
            color: 0xd9b27a,
            count: 16,
            speed: 2.5,
            size: 0.35,
            life: 0.5,
          });
          fx.burst(event.x, event.y + 0.5, {
            color: 0xe6e6f0,
            count: 20,
            speed: 1.8,
            size: 0.6,
            life: 0.7,
          });
          break;
        case "pouch":
          fx.burst(event.x, event.y + 0.3, {
            color: 0xffd36b,
            count: 12,
            speed: 2,
            size: 0.25,
            life: 0.5,
          });
          fx.ryo(event.x, event.y + 1, event.value, "marks");
          break;
        case "over":
          if (event.won) fx.flash(0xfff3c4, 0.35, 0.9);
          else fx.flash(0x000000, 0.5, 1.2);
          break;
        case "suspect":
        case "body":
        case "bite":
        case "throw":
        case "bush":
          break;
      }
      void state;
    };

    let overSince: number | null = null;
    let heroX = level.start.x,
      heroY = level.start.y;
    // The camera eases from the camp overview to the infiltrator.
    let cameraX = 0,
      cameraY = 0,
      cameraUnits = 0;
    const lightView = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    const sun = sunFor(region.sun);
    game.setUpdate((frame) => {
      options.onFrame(frame.delta);
      const view = options.getView();
      const state = view.state;
      const now = frame.now;
      const reduced = frame.reducedMotion || !game.visualEffects.spriteAnimations;
      if (!state) {
        game.setAnimating(true);
        return;
      }
      for (const event of state.events) handleEvent(event, state, now);
      state.events.length = 0;
      const live = view.started && !state.over;
      const ahead = live ? Math.min(1, view.pending / SB_TICK_SECONDS) : 0;
      const smoothing = 1 - Math.exp(-Math.min(0.1, frame.delta) * 18);

      // Infiltrator: where the simulation has it, carried along its walk between ticks.
      const { hero: runner } = state;
      const walking = runner.takedown ? undefined : SB_DIRECTIONS[runner.move];
      const step = walking ? sbHeroStep(state) * ahead : 0;
      heroX = runner.x + (walking?.x ?? 0) * step;
      heroY = runner.y + (walking?.y ?? 0) * step;
      heroRoot.position.set(heroX, heroY);
      heroRoot.zIndex = depthOf(heroY);
      const facing = SB_DIRECTIONS[runner.facing];
      if (facing) heroDirection = lpcFacing(facing.x, facing.y, heroDirection);
      const cued = now <= heroAnimationUntil;
      if (state.over && !state.won) heroAnimation = "hurt";
      else if (!cued) heroAnimation = walking && live ? "walk" : "idle";
      hero?.render(
        reduced ? { ...frame, reducedMotion: true } : frame,
        heroAnimation,
        heroDirection,
        heroRestart,
      );
      heroRestart = false;
      // Hidden in a bush and still, the infiltrator fades into the leaves; it still draws
      // over them, ghosted, so the player never loses their own character.
      const hidden =
        runner.inBush && (runner.move < 0 || !!runner.takedown) && sbBushesHide(state);
      if (runner.inBush) heroRoot.zIndex = Number.MAX_SAFE_INTEGER;
      // Only the body fades; its ring stays bright, so it is found even in smoke.
      if (hero) hero.sprite.alpha = hidden ? 0.55 : 1;
      if (hero)
        hero.sprite.tint = now < hurtUntil ? 0xff8080 : hidden ? 0x9aa6c8 : 0xffffff;
      heroRing.tint = hidden ? 0x8fd3ff : 0xffffff;
      heroRing.alpha = 0.9;
      smokeRing.visible = state.smokes.some((cloud) => inCircle(cloud, heroX, heroY));
      smokeRing.position.set(heroX, heroY);
      // Before the first step a beacon shows where the infiltrator waits.
      youBeacon.visible = youLabel.visible = !view.started;
      if (!view.started) {
        const beat = reduced ? 0.5 : (now / 900) % 1;
        youBeacon
          .clear()
          .ellipse(0, 0, 0.6 + beat * 1.4, (0.6 + beat * 1.4) * 0.42)
          .stroke({ color: 0x7fe0ff, alpha: 0.9 * (1 - beat), width: 0.08 });
        youLabel.position.set(0, 1.45 + (reduced ? 0 : Math.sin(now / 300) * 0.05));
      }

      // Outlaws and their cones
      cones.clear();
      for (const guard of state.guards) {
        const guardView = views.get(guard.id);
        if (!guardView) continue;
        guardView.x += (guard.x - guardView.x) * smoothing;
        guardView.y += (guard.y - guardView.y) * smoothing;
        guardView.root.position.set(guardView.x, guardView.y);
        guardView.root.zIndex = depthOf(guardView.y);
        drawGuard(guardView, guard, state, now, reduced, frame);
        if (guard.state !== "down" && guard.state !== "grabbed")
          drawCone(cones, guard, guardView, state, level, now, reduced);
      }

      drawKunai(state, ahead, now);
      drawSmoke(state, now, reduced);
      drawPouches(state, now, reduced);

      // Camera: the whole camp before the contract begins, then the infiltrator.
      const overview = frameOverview(level, width, height);
      const targetUnits = view.started
        ? VIEW_UNITS
        : Math.min(
            overview.units,
            // Never so wide that the view runs past the terrain's edge.
            (2 * terrain.reach.y * Math.min(width, height)) / Math.max(1, height),
            (2 * terrain.reach.x * Math.min(width, height)) / Math.max(1, width),
          );
      const targetX = view.started ? heroX : overview.x,
        targetY = view.started
          ? heroY + 0.5
          : overview.y +
            ((Math.max(1, height) * (OVERVIEW_FIELD - 1)) / 2 + HUD_BAND / 2) /
              (Math.max(1, Math.min(width, height)) / targetUnits);
      if (cameraUnits === 0) {
        cameraUnits = targetUnits;
        cameraX = targetX;
        cameraY = targetY;
      } else {
        const ease = 1 - Math.exp(-Math.min(0.1, frame.delta) * (view.started ? 6 : 3));
        cameraUnits += (targetUnits - cameraUnits) * ease;
        cameraX +=
          (targetX - cameraX) * (view.started ? Math.max(ease, smoothing) : ease);
        cameraY +=
          (targetY - cameraY) * (view.started ? Math.max(ease, smoothing) : ease);
      }
      viewScale = Math.min(width, height) / cameraUnits;
      world.scale.set(viewScale, -viewScale);
      const halfWidth = width / 2 / viewScale,
        halfHeight = height / 2 / viewScale;
      // Playing, the camera keeps to the camp and a little of the woods around it, and the
      // camp's top edge stops below the HUD band; the overview may show more woods so the
      // camp clears the briefing.
      const roomX = view.started
          ? Math.min(terrain.reach.x, half + 1.5)
          : terrain.reach.x,
        roomY = view.started ? Math.min(terrain.reach.y, half + 1.5) : terrain.reach.y,
        hudRoom = view.started ? hudBand(state) / viewScale : 0,
        // The overview may lower the camera past the woods' edge by the strip the
        // briefing covers, so a deep camp still clears it.
        briefingRoom = view.started
          ? 0
          : ((1 - OVERVIEW_FIELD) * Math.max(1, height)) / viewScale;
      const clampedX = clampTo(cameraX, roomX - halfWidth),
        clampedY = Math.max(
          -Math.max(0, roomY - halfHeight) - briefingRoom,
          Math.min(Math.max(0, roomY - halfHeight + hudRoom), cameraY),
        );

      lightView.minX = center.x + (clampedX - halfWidth - 2) * unitPx;
      lightView.maxX = center.x + (clampedX + halfWidth + 2) * unitPx;
      lightView.minY = center.y + (clampedY - halfHeight - 2) * unitPx;
      lightView.maxY = center.y + (clampedY + halfHeight + 2) * unitPx;
      sprites.setViewport(lightView, unitPx);
      lighting.update(sun, lightView);

      const shake = fx.update(frame, reduced);
      camera.position.set(
        width / 2 - (clampedX - shake.offsetX) * viewScale,
        height / 2 + (clampedY + shake.offsetY) * viewScale,
      );
      sky.blendMode = "multiply";
      sky.tint = region.dusk;
      sky.alpha = sun.warmth * 0.18;
      screenFlash.tint = shake.overlay?.color ?? 0xffffff;
      screenFlash.alpha = shake.overlay?.alpha ?? 0;
      pointers.clear();
      if (view.started) drawPointers(state, clampedX, clampedY, now);

      if (state.over) overSince ??= now;
      else overSince = null;
      game.setAnimating(overSince === null || now - overSince < GAME_OVER_SETTLE_MS);
    });

    /** An outlaw's body, facing, alarm sign, suspicion meter and target mark. */
    const drawGuard = (
      view: GuardView,
      guard: SbGuard,
      state: SbState,
      now: number,
      reduced: boolean,
      frame: Parameters<NonNullable<LpcCharacter["render"]>>[0],
    ) => {
      const down = guard.state === "down";
      const grabbed = guard.state === "grabbed";
      const stunned = state.tick < guard.stunUntil;
      const moving =
        !down &&
        !grabbed &&
        !stunned &&
        (Math.abs(guard.x - view.x) > 0.01 || Math.abs(guard.y - view.y) > 0.01);
      if (!down) view.direction = lpcFacing(guard.fx, guard.fy, view.direction);
      if (view.body) {
        if (down) {
          // Fallen: the hurt pose plays once and holds its last frame.
          if (!view.bodyDone) {
            view.body.render(frame, "hurt", view.direction, view.downAt === now);
            if (now - view.downAt > (view.body.durations.hurt ?? 600) - 40)
              view.bodyDone = true;
          }
          view.body.sprite.tint = 0x9a8f86;
        } else {
          const animation: LpcAnimation = grabbed
            ? "hurt"
            : moving
              ? "walk"
              : guard.state === "alert"
                ? "combat"
                : "idle";
          view.body.render(
            reduced ? { ...frame, reducedMotion: true } : frame,
            animation,
            view.direction,
          );
          view.body.sprite.tint = stunned ? 0xa8b4c8 : 0xffffff;
        }
      } else if (view.hound) {
        const [stand, runA, runB] = houndArt;
        const running = moving && !reduced;
        const texture =
          (running ? (Math.floor(now / 110) % 2 === 0 ? runA : runB) : stand) ?? stand;
        view.hound.visible = !!texture;
        if (texture) {
          const width = 1.25;
          const facing = guard.fx < 0 ? -1 : 1;
          view.hound.texture = texture;
          view.hound.scale.set(
            (width / Math.max(1, texture.width)) * facing,
            (-width / Math.max(1, texture.width)) * (down ? 0.5 : 1),
          );
          view.hound.position.set(0, 0);
        }
        view.hound.tint = down ? 0x7a7068 : stunned ? 0xa8b4c8 : 0xffffff;
      }
      view.root.alpha = down ? Math.max(0.55, 1 - (now - view.downAt) / 1500) : 1;
      if (view.markRing) {
        view.markRing.visible = !down;
        const pulse = reduced ? 0.5 : 0.5 + Math.sin(now / 220) * 0.5;
        view.markRing.alpha = 0.55 + pulse * 0.4;
        view.markRing.scale.set(1 + pulse * 0.08);
      }
      // A red mark floats over each target still standing.
      view.marker.clear();
      const signing =
        !down &&
        !grabbed &&
        (guard.state === "suspicious" ||
          guard.state === "search" ||
          guard.state === "alert" ||
          stunned);
      if (guard.target && !down && !signing) {
        const top = markerHeight(guard);
        const bob = reduced ? 0 : Math.sin(now / 260 + guard.id) * 0.06;
        const y = top + bob;
        view.marker
          .poly([0, y - 0.16, 0.13, y, 0, y + 0.16, -0.13, y])
          .fill({ color: 0xff4d4d })
          .stroke({ color: 0x2a0000, width: 0.04 });
      }
      // The alarm sign: "?" while it wonders, "!" once it raises the alarm.
      const wary =
        !down && !grabbed && (guard.state === "suspicious" || guard.state === "search");
      const alarmed = !down && !grabbed && guard.state === "alert";
      view.sign.visible = wary || alarmed || stunned;
      // The sign floats above the target mark; its ring fills with suspicion.
      const signBase = markerHeight(guard);
      if (view.sign.visible) {
        view.sign.text = stunned ? "~" : alarmed ? "!" : "?";
        view.sign.style.fill = alarmed ? 0xff4d4d : stunned ? 0xb8c4ff : 0xffd36b;
        view.sign.position.set(0, signBase);
      }
      view.meter.clear();
      if (wary && guard.suspicion > 0.02) {
        const cy = signBase + 0.36,
          radius = 0.46;
        const start = Math.PI / 2;
        const end = start - Math.PI * 2 * Math.min(1, guard.suspicion);
        view.meter
          .circle(0, cy, radius)
          .fill({ color: 0x000000, alpha: 0.35 })
          .stroke({ color: 0x000000, alpha: 0.45, width: 0.09 })
          .moveTo(Math.cos(start) * radius, cy + Math.sin(start) * radius)
          .arc(0, cy, radius, start, end, true)
          .stroke({ color: guard.suspicion > 0.6 ? CONE_WARY : 0xffd36b, width: 0.09 });
      }
    };

    const coneBlocks: SbBlock[] = [];
    /** A cone of sight traced against the camp's blocks and smoke, coloured by alarm. */
    const drawCone = (
      graphics: Graphics,
      guard: SbGuard,
      view: GuardView,
      state: SbState,
      camp: SbLevel,
      now: number,
      reduced: boolean,
    ) => {
      const info = SB_GUARD_INFO[guard.kind];
      const spec = camp.guards[guard.id - 1];
      if (!spec) return;
      const alert = guard.state === "alert";
      const stunned = state.tick < guard.stunUntil;
      const range = spec.range * (alert ? 1.15 : 1);
      const half = Math.acos(
        Math.max(-1, Math.min(1, alert ? info.cosHalf - 0.3 : info.cosHalf)),
      );
      const heading = Math.atan2(guard.fy, guard.fx);
      const ox = view.x,
        oy = view.y + 0.15;
      // Only blocks within the cone's range can stop one of its rays.
      coneBlocks.length = 0;
      for (const block of camp.blocks) {
        const extent = range + Math.max(block.hw, block.hh);
        if (Math.abs(block.x - ox) <= extent && Math.abs(block.y - oy) <= extent)
          coneBlocks.push(block);
      }
      const points: number[] = [ox, oy];
      for (let ray = 0; ray <= CONE_RAYS; ray++) {
        const angle = heading - half + (2 * half * ray) / CONE_RAYS;
        const dx = Math.cos(angle),
          dy = Math.sin(angle);
        const reach = rayReach(coneBlocks, state.smokes, ox, oy, dx, dy, range);
        points.push(ox + dx * reach, oy + dy * reach);
      }
      const color = alert
        ? CONE_ALERT
        : guard.state === "suspicious" || guard.state === "search"
          ? CONE_WARY
          : CONE_CALM;
      const flicker = reduced ? 0 : Math.sin(now / 140 + guard.id) * 0.02;
      const pulse = reduced ? 0.5 : 0.5 + Math.sin(now / 110) * 0.5;
      graphics
        .poly(points)
        .fill({
          color,
          alpha: (stunned ? 0.06 : alert ? 0.22 + pulse * 0.06 : 0.24) + flicker,
        })
        .stroke({
          color: alert ? 0xff1f1f : color === CONE_CALM ? CONE_CALM_EDGE : color,
          alpha: stunned ? 0.2 : alert ? 0.95 : 0.75,
          width: alert ? 0.06 : 0.045,
        });
      // While it stares, a line runs from its eyes to what it is staring at.
      if (!alert && guard.lastSeen === state.tick && guard.suspicion > 0.02)
        graphics
          .moveTo(ox, oy + 0.9)
          .lineTo(state.hero.x, state.hero.y + 0.7)
          .stroke({
            color: CONE_WARY,
            alpha: 0.35 + guard.suspicion * 0.5,
            width: 0.06,
          });
      // Suspicion fills the cone from the outlaw outward.
      if (!alert && guard.suspicion > 0.02) {
        const share = Math.min(1, guard.suspicion);
        const inner: number[] = [ox, oy];
        for (let index = 2; index < points.length; index += 2) {
          const px = points[index] ?? ox,
            py = points[index + 1] ?? oy;
          inner.push(ox + (px - ox) * share, oy + (py - oy) * share);
        }
        graphics.poly(inner).fill({ color: CONE_WARY, alpha: 0.28 });
      }
    };

    const drawKunai = (state: SbState, ahead: number, now: number) => {
      const flying = new Set<number>();
      for (const kunai of state.kunai) {
        flying.add(kunai.id);
        let sprite = kunaiSprites.get(kunai.id);
        if (!sprite) {
          sprite =
            spareKunai.pop() ?? new Sprite({ texture: kunaiTexture, anchor: 0.5 });
          sprite.width = sprite.height = 0.45;
          projectileLayer.addChild(sprite);
          kunaiSprites.set(kunai.id, sprite);
        }
        sprite.position.set(
          kunai.x + kunai.vx * ahead,
          kunai.y + 0.5 + kunai.vy * ahead,
        );
        sprite.rotation = now / 45;
      }
      for (const [id, sprite] of kunaiSprites)
        if (!flying.has(id)) {
          sprite.removeFromParent();
          kunaiSprites.delete(id);
          spareKunai.push(sprite);
        }
    };

    /** Smoke clouds: overlapping soft puffs that drift and thin out as the cloud ends. */
    const drawSmoke = (state: SbState, now: number, reduced: boolean) => {
      const alive = new Set<number>();
      for (const cloud of state.smokes) {
        alive.add(cloud.id);
        let puffs = smokeSprites.get(cloud.id);
        if (!puffs) {
          const random = alea(`smoke:${cloud.id}`);
          puffs = Array.from({ length: 9 }, () => {
            const puff = new Sprite(glow);
            puff.anchor.set(0.5);
            puff.tint = 0x7d8290;
            puff.label = `${(random() * 2 - 1) * 0.8},${(random() * 2 - 1) * 0.8},${random()}`;
            smokeLayer.addChild(puff);
            return puff;
          });
          smokeSprites.set(cloud.id, puffs);
        }
        const left = (cloud.until - state.tick) * SB_TICK_SECONDS;
        const fade = Math.min(1, left / 0.8);
        for (const puff of puffs) {
          const [sx, sy, phase] = puff.label.split(",").map(Number);
          const drift = reduced ? 0 : Math.sin(now / 700 + (phase ?? 0) * 6) * 0.15;
          puff.position.set(
            cloud.x + (sx ?? 0) * cloud.radius + drift,
            cloud.y + 0.6 + (sy ?? 0) * cloud.radius * 0.7,
          );
          puff.width = puff.height = cloud.radius * (1.4 + (phase ?? 0) * 0.6);
          puff.alpha = 0.62 * fade;
        }
      }
      for (const [id, puffs] of smokeSprites)
        if (!alive.has(id)) {
          for (const puff of puffs) puff.destroy();
          smokeSprites.delete(id);
        }
    };

    const drawPouches = (state: SbState, now: number, reduced: boolean) => {
      const lying = new Set<number>();
      for (const pouch of state.pouches) {
        lying.add(pouch.id);
        let view = pouchViews.get(pouch.id);
        if (!view) {
          const glowSprite = new Sprite(glow);
          glowSprite.anchor.set(0.5);
          glowSprite.blendMode = "add";
          glowSprite.tint = 0xffd36b;
          pickupGlowLayer.addChild(glowSprite);
          let item: Sprite | null = null;
          if (pouchTexture) {
            item = new Sprite(pouchTexture);
            item.anchor.set(0.5, 1);
            const size = 0.62;
            item.scale.set(size / pouchTexture.width, -size / pouchTexture.height);
            actorLayer.addChild(item);
            depthLayer.attach(item);
          }
          view = { item, glow: glowSprite };
          pouchViews.set(pouch.id, view);
        }
        const bob = reduced ? 0 : Math.sin(now / 300 + pouch.id) * 0.05;
        view.glow.position.set(pouch.x, pouch.y + 0.3);
        const pulse = reduced ? 0.5 : 0.5 + Math.sin(now / 240 + pouch.id) * 0.5;
        view.glow.width = view.glow.height = 1.1 + pulse * 0.25;
        view.glow.alpha = 0.45 + pulse * 0.2;
        if (view.item) {
          view.item.position.set(pouch.x, pouch.y + 0.05 + bob);
          // Above the scenery, so no canopy ever hides a pouch.
          view.item.zIndex = Number.MAX_SAFE_INTEGER - 1;
        }
      }
      for (const [id, view] of pouchViews)
        if (!lying.has(id)) {
          view.glow.destroy();
          view.item?.destroy();
          pouchViews.delete(id);
        }
    };

    /** Arrows on the screen's edge toward targets and pouches outside the view. */
    const drawPointers = (state: SbState, camX: number, camY: number, now: number) => {
      const placed: { x: number; y: number }[] = [];
      // Larger on a wide desktop stage, where the field is drawn bigger.
      const grow = width >= 640 ? 1.3 : 1;
      const point = (x: number, y: number, color: number, size: number) => {
        const sx = width / 2 + (x - camX) * viewScale,
          sy = height / 2 - (y - camY) * viewScale;
        if (sx >= 0 && sx <= width && sy >= 0 && sy <= height) return;
        const dx = sx - width / 2,
          dy = sy - height / 2;
        // The pointers ride the edge of the field below the HUD and clear of the smoke button.
        const left = POINTER_INSET,
          right = width - POINTER_INSET,
          top = hudBand(state) + size,
          bottom = height - POINTER_INSET - 4;
        const scale = Math.min(
          (dx > 0 ? right - width / 2 : width / 2 - left) / Math.max(1, Math.abs(dx)),
          (dy > 0 ? bottom - height / 2 : height / 2 - top) / Math.max(1, Math.abs(dy)),
        );
        let px = width / 2 + dx * scale,
          py = height / 2 + dy * scale;
        if (px > width - SMOKE_CORNER && py > height - SMOKE_CORNER) {
          if (Math.abs(dx) > Math.abs(dy)) py = height - SMOKE_CORNER;
          else px = width - SMOKE_CORNER;
        }
        // Pointers that would overlap slide apart along the edge they ride.
        const alongTop = py <= top + size || py >= bottom - size;
        for (let tries = 0; tries < 6; tries++) {
          const clash = placed.some(
            (other) =>
              Math.abs(other.x - px) < size * 2.2 &&
              Math.abs(other.y - py) < size * 2.2,
          );
          if (!clash) break;
          if (alongTop) px += px < width / 2 ? size * 2.4 : -size * 2.4;
          else py += py < height / 2 ? size * 2.4 : -size * 2.4;
        }
        placed.push({ x: px, y: py });
        const length = Math.hypot(dx, dy) || 1;
        const ux = dx / length,
          uy = dy / length;
        const tip = size * (1 + Math.sin(now / 160) * 0.12);
        pointers
          .poly([
            px + ux * tip,
            py + uy * tip,
            px - uy * tip * 0.55 - ux * tip * 0.8,
            py + ux * tip * 0.55 - uy * tip * 0.8,
            // A notch in the back makes it a chevron that reads as a direction.
            px - ux * tip * 0.35,
            py - uy * tip * 0.35,
            px + uy * tip * 0.55 - ux * tip * 0.8,
            py - ux * tip * 0.55 - uy * tip * 0.8,
          ])
          .fill({ color, alpha: 0.95 })
          .stroke({ color: 0xffffff, alpha: 0.9, width: 2.5 });
      };
      for (const guard of state.guards)
        if (guard.target && guard.state !== "down")
          point(guard.x, guard.y + 1, 0xff4d4d, 13 * grow);
      for (const pouch of state.pouches) {
        point(pouch.x, pouch.y, 0xf5b301, 9 * grow);
      }
    };

    return { dispose: game.dispose };
  } catch (error) {
    game.dispose();
    throw error;
  }
};

/** How high above an outlaw's feet its marks float: just over its head. */
const markerHeight = (guard: Pick<SbGuard, "kind">) =>
  guard.kind === "captain" ? 1.55 : guard.kind === "hound" ? 0.95 : 1.3;

interface GuardView {
  root: Container;
  body: LpcCharacter | null;
  hound: Sprite | null;
  fallback: Graphics | null;
  sign: Text;
  meter: Graphics;
  marker: Graphics;
  markRing: Graphics | null;
  x: number;
  y: number;
  direction: LpcDirection;
  downAt: number;
  bodyDone: boolean;
}

/** How far a ray from (ox, oy) along unit (dx, dy) travels before a block or smoke stops it. */
const rayReach = (
  blocks: readonly SbBlock[],
  smokes: readonly SbCircle[],
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  range: number,
) => {
  let reach = range;
  const circle = (cx: number, cy: number, radius: number) => {
    const fx = ox - cx,
      fy = oy - cy;
    const b = fx * dx + fy * dy;
    const c = fx * fx + fy * fy - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t < reach) reach = t;
  };
  // Slab tests on scalars: this runs for every ray of every cone each frame.
  for (const block of blocks) {
    if (block.round) {
      circle(block.x, block.y, block.hw * 0.9);
      continue;
    }
    let low = 0,
      high = reach;
    let hit = true;
    if (Math.abs(dx) < 1e-9) {
      if (ox < block.x - block.hw || ox > block.x + block.hw) hit = false;
    } else {
      const t1 = (block.x - block.hw - ox) / dx,
        t2 = (block.x + block.hw - ox) / dx;
      low = Math.max(low, Math.min(t1, t2));
      high = Math.min(high, Math.max(t1, t2));
    }
    if (Math.abs(dy) < 1e-9) {
      if (oy < block.y - block.hh || oy > block.y + block.hh) hit = false;
    } else {
      const t1 = (block.y - block.hh - oy) / dy,
        t2 = (block.y + block.hh - oy) / dy;
      low = Math.max(low, Math.min(t1, t2));
      high = Math.min(high, Math.max(t1, t2));
    }
    if (hit && low <= high && low < reach) reach = low;
  }
  for (const cloud of smokes) circle(cloud.x, cloud.y, cloud.radius * 0.85);
  return Math.max(0, reach);
};

/**
 * Huts, crates, bushes and the camp's lanterns and fires as lit world scenery. Each sits
 * on its footprint's front edge, so the infiltrator walks behind a hut and out of view.
 */
const campScenery = (
  level: SbLevel,
  center: { x: number; y: number },
  unitPx: number,
): WorldSpriteDescription[] => {
  const style = propStyle(level);
  const descriptions: WorldSpriteDescription[] = [];
  const random = alea(`silentBlade:decor:${level.key}`);
  const add = (
    id: string,
    art: SbPropArtName,
    x: number,
    footY: number,
    widthUnits: number,
    extra: Partial<WorldSpriteDescription> = {},
  ) => {
    const entry = SB_PROP_ART[art];
    if (!entry) return;
    const widthPx = widthUnits * unitPx;
    const size = (widthPx * entry.height) / entry.width;
    const groundY = center.y + footY * unitPx;
    descriptions.push({
      id,
      kind: "decoration",
      image: entry.url,
      x: center.x + x * unitPx,
      y: groundY + size / 2,
      groundY,
      size,
      preserveAspect: true,
      rendition: 256,
      shadow: 0.12,
      wind: null,
      rotation: 0,
      small: false,
      ...extra,
    });
  };
  level.blocks.forEach((block, index) => {
    if (block.kind === "hut") {
      const wide = block.hw >= block.hh;
      add(
        `hut:${index}`,
        `hut-${style}-${wide ? "wide" : "tall"}`,
        block.x,
        block.y - block.hh,
        block.hw * 2.25,
        {
          shadowCaster: "building",
        },
      );
      // A lantern by most huts, on the side away from the camp's middle.
      if (random() < 0.7) {
        const side = block.x > 0 ? -1 : 1;
        add(
          `lantern:${index}`,
          "lantern-post",
          block.x + side * (block.hw + 0.35),
          block.y - block.hh + 0.1,
          0.55,
          {
            light: 1.6,
          },
        );
      }
    } else if (block.kind === "crate")
      add(
        `crate:${index}`,
        block.hw > 0.6 ? "crates-wide" : "crate",
        block.x,
        block.y - block.hh,
        block.hw * 2.2,
      );
  });
  for (const [index, bush] of level.bushes.entries())
    add(
      `bush:${index}`,
      `bush-${style}`,
      bush.x,
      bush.y - bush.radius * 0.85,
      bush.radius * 2.5,
      {
        wind: index * 0.7,
      },
    );

  // A camp fire in the most open spot near the middle.
  const fire = openSpot(level, random);
  if (fire)
    add("campfire", "campfire", fire.x, fire.y, 0.9, { light: 3, shadow: 0.05 });
  return descriptions;
};

/** Plain shapes for the huts, crates and bushes whose artwork the build lacks. */
const drawMissingProps = (level: SbLevel) => {
  const style = propStyle(level);
  const shapes = new Graphics();
  for (const block of level.blocks) {
    if (
      block.kind === "hut" &&
      !SB_PROP_ART[`hut-${style}-${block.hw >= block.hh ? "wide" : "tall"}`]
    )
      shapes
        .rect(block.x - block.hw, block.y - block.hh, block.hw * 2, block.hh * 2)
        .fill(0x6b4423)
        .rect(
          block.x - block.hw,
          block.y - block.hh * 0.2,
          block.hw * 2,
          block.hh * 1.2,
        )
        .fill(0x8a5a2b)
        .stroke({ color: 0x2a1708, width: 0.06 });
    else if (
      block.kind === "crate" &&
      !SB_PROP_ART[block.hw > 0.6 ? "crates-wide" : "crate"]
    )
      shapes
        .rect(block.x - block.hw, block.y - block.hh, block.hw * 2, block.hh * 2)
        .fill(0xa47a45)
        .stroke({ color: 0x3a2610, width: 0.05 });
  }
  if (!SB_PROP_ART[`bush-${style}`])
    for (const bush of level.bushes)
      shapes
        .circle(bush.x, bush.y, bush.radius)
        .fill({
          color: style === "snow" ? 0x9fb8a8 : style === "desert" ? 0x8a8a3a : 0x2f6b2a,
          alpha: 0.9,
        })
        .stroke({ color: 0x14301a, width: 0.05 });
  return shapes;
};

const propStyle = (level: SbLevel): "ground" | "desert" | "snow" => {
  const biome = SB_REGION_INFO[level.region].biome;
  return biome === "dessert" ? "desert" : biome === "snow" ? "snow" : "ground";
};

/** A spot clear of blocks, bushes, ponds and patrol stops, near the camp's middle. */
const openSpot = (level: SbLevel, random: () => number) => {
  for (let attempt = 0; attempt < 40; attempt++) {
    const x = (random() * 2 - 1) * level.half * 0.5,
      y = (random() * 2 - 1) * level.half * 0.5;
    const clear =
      level.blocks.every(
        (block) =>
          Math.abs(block.x - x) > block.hw + 0.9 ||
          Math.abs(block.y - y) > block.hh + 0.9,
      ) &&
      [...level.bushes, ...level.ponds].every(
        (circle) =>
          (circle.x - x) * (circle.x - x) + (circle.y - y) * (circle.y - y) >
          (circle.radius + 0.8) * (circle.radius + 0.8),
      ) &&
      level.guards.every((guard) =>
        guard.route.every(
          (stop) => (stop.x - x) * (stop.x - x) + (stop.y - y) * (stop.y - y) > 1.2,
        ),
      ) &&
      (level.start.x - x) * (level.start.x - x) +
        (level.start.y - y) * (level.start.y - y) >
        9;
    if (clear) return { x, y };
  }
  return null;
};

/** How each region's outlaws dress: a crew of a few looks, and their captain. */
const outlawLooks = (region: SbRegion) => {
  const look = (
    body: "male" | "female",
    skin: string,
    layers: [profile: string, color: string, slot?: string][],
  ): SpriteAppearance => ({
    version: 1,
    body,
    layers: [
      { profile: "body", color: skin },
      {
        profile: body === "female" ? "head-soft" : "head-hard",
        color: skin,
        eyes: "brown",
      },
      ...layers.map(
        ([profile, color, slot]): SpriteLayer => ({
          profile,
          color,
          ...(slot ? { slot } : {}),
        }),
      ),
    ],
  });
  const crews: Record<
    SbRegion,
    { crew: SpriteAppearance[]; captain: SpriteAppearance }
  > = {
    horizon: {
      crew: [
        look("male", "light", [
          ["shirt", "brown"],
          ["pants", "brown"],
          ["boots", "brown"],
          ["kerchief", "red"],
          ["hair-messy", "brown"],
          ["club", "brown", "HAND"],
        ]),
        look("female", "olive", [
          ["shirt", "white"],
          ["pants", "gray"],
          ["sandals", "brown"],
          ["bandana", "red"],
          ["hair-ponytail", "black"],
          ["dagger", "silver", "HAND"],
        ]),
        look("male", "olive", [
          ["shirt-sleeveless", "gray"],
          ["pants", "brown"],
          ["sandals", "brown"],
          ["wide-hat", "yellow"],
          ["axe", "brown", "HAND"],
        ]),
      ],
      captain: look("male", "light", [
        ["leather", "brown"],
        ["pants", "black"],
        ["boots", "black"],
        ["cloak", "red"],
        ["beard-full", "gray"],
        ["hair-short", "gray"],
        ["saber", "silver", "HAND"],
      ]),
    },
    akasumi: {
      crew: [
        look("male", "light", [
          ["robe", "green"],
          ["sandals", "brown"],
          ["hood-sack", "brown"],
          ["dagger", "silver", "HAND"],
        ]),
        look("female", "light", [
          ["shirt", "green"],
          ["pants", "brown"],
          ["sandals", "brown"],
          ["hood", "green"],
          ["sickle", "silver", "HAND"],
        ]),
        look("male", "olive", [
          ["shirt", "brown"],
          ["pants", "green"],
          ["boots", "brown"],
          ["kerchief", "green"],
          ["hair-topknot", "black"],
          ["staff", "brown", "HAND"],
        ]),
      ],
      captain: look("female", "light", [
        ["robe", "purple"],
        ["sandals", "black"],
        ["hooded-cloak", "black"],
        ["hair-long", "white"],
        ["fan", "red", "HAND"],
      ]),
    },
    akikaze: {
      crew: [
        look("male", "olive", [
          ["leather", "brown"],
          ["pants", "brown"],
          ["boots", "brown"],
          ["helmet", "gray"],
          ["spear", "brown", "HAND"],
        ]),
        look("male", "light", [
          ["shirt", "orange"],
          ["pants", "brown"],
          ["boots", "brown"],
          ["headband-tied", "orange"],
          ["hair-short", "brown"],
          ["hammer", "brown", "HAND"],
        ]),
        look("female", "olive", [
          ["leather", "brown"],
          ["pants", "gray"],
          ["boots", "brown"],
          ["kerchief", "orange"],
          ["hair-braid", "brown"],
          ["crossbow", "brown", "HAND"],
        ]),
      ],
      captain: look("male", "olive", [
        ["chainmail", "gray"],
        ["legarmour", "gray"],
        ["boots", "black"],
        ["helmet-horned", "gray"],
        ["beard-long", "black"],
        ["axe", "silver", "HAND"],
      ]),
    },
    hyorin: {
      crew: [
        look("male", "light", [
          ["cloak", "white"],
          ["pants", "gray"],
          ["boots", "brown"],
          ["hood", "white"],
          ["spear", "brown", "HAND"],
        ]),
        look("female", "light", [
          ["shirt", "blue"],
          ["pants", "gray"],
          ["boots", "brown"],
          ["wide-hat", "white"],
          ["hair-long", "black"],
          ["crossbow", "brown", "HAND"],
        ]),
        look("male", "light", [
          ["leather", "gray"],
          ["pants", "gray"],
          ["boots", "black"],
          ["scarf", "blue"],
          ["hair-short", "black"],
          ["sword", "silver", "HAND"],
        ]),
      ],
      captain: look("female", "light", [
        ["plate", "silver"],
        ["legarmour", "silver"],
        ["boots", "black"],
        ["hooded-cloak", "white"],
        ["hair-long", "white"],
        ["katana", "silver", "HAND"],
      ]),
    },
    mei: {
      crew: [
        look("male", "black", [
          ["robe", "purple"],
          ["sandals", "brown"],
          ["kerchief", "purple"],
          ["hair-short", "black"],
          ["scimitar", "silver", "HAND"],
        ]),
        look("female", "olive", [
          ["shirt", "black"],
          ["pants", "purple"],
          ["sandals", "brown"],
          ["mask", "black"],
          ["hair-ponytail", "black"],
          ["dagger", "gold", "HAND"],
        ]),
        look("male", "olive", [
          ["leather", "black"],
          ["pants", "black"],
          ["boots", "black"],
          ["wide-hat", "black"],
          ["whip", "brown", "HAND"],
        ]),
      ],
      captain: look("female", "black", [
        ["robe", "gold"],
        ["sash", "red"],
        ["sandals", "gold"],
        ["hair-long", "black"],
        ["necklace", "gold"],
        ["rapier", "gold", "HAND"],
      ]),
    },
  };
  return crews[region];
};

/** The sun for a region's hour, from 0 at sunrise to 1 at sunset: always daylight. */
const sunFor = (progress: number) => {
  const angle = Math.PI * Math.max(0.08, Math.min(0.92, progress));
  const x = Math.cos(angle),
    y = -Math.sin(angle) * 0.65,
    z = 0.28 + Math.sin(angle) * 0.8;
  const length = Math.hypot(x, y, z);
  return {
    x: x / length,
    y: y / length,
    z: z / length,
    day: 1,
    night: 0,
    warmth: Math.max(0, 1 - Math.min(progress, 1 - progress) / 0.22),
  };
};

const createVignetteTexture = () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 80, 128, 128, 181);
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,0.42)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  return Texture.from(canvas);
};

/** Clamp to ±limit, or to the centre when the view is wider than the room for it. */
/**
 * The camera that shows the whole camp, every outlaw with its marks, the pouches and the
 * waiting infiltrator, inside the field above the briefing and below the HUD band: the
 * world point at that area's centre and the view's units across its shorter side.
 */
const frameOverview = (level: SbLevel, width: number, height: number) => {
  let minX = level.start.x - 0.8,
    maxX = level.start.x + 0.8,
    minY = level.start.y - 0.5,
    maxY = level.start.y + 2.2;
  const include = (x: number, y: number, below: number, above: number) => {
    minX = Math.min(minX, x - 0.8);
    maxX = Math.max(maxX, x + 0.8);
    minY = Math.min(minY, y - below);
    maxY = Math.max(maxY, y + above);
  };
  for (const guard of level.guards)
    for (const point of [guard, ...guard.route])
      include(point.x, point.y, 0.5, markerHeight(guard) + 0.6);
  for (const pouch of level.pouches) include(pouch.x, pouch.y, 0.4, 0.6);
  const w = Math.max(1, width),
    h = Math.max(1, height);
  const fieldHeight = Math.max(1, h * OVERVIEW_FIELD - HUD_BAND);
  const scale = Math.min(w / (maxX - minX + 1), fieldHeight / (maxY - minY + 1));
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    units: Math.max(VIEW_UNITS, Math.min(w, h) / scale),
  };
};

const clampTo = (value: number, limit: number) =>
  limit <= 0 ? 0 : Math.max(-limit, Math.min(limit, value));

/** The sound an event makes: cue, volume and the least gap between two of its kind. */
export const eventSound = (event: SbEvent): [SbSfx, number, number] | null => {
  switch (event.type) {
    case "strike":
      return ["slash", 0.5, 60];
    case "takedown":
      return ["thud", event.target ? 0.55 : 0.4, 80];
    case "suspect":
      return ["suspect", 0.25, 350];
    case "alert":
      return ["alert", 0.5, 300];
    case "body":
      return ["suspect", 0.35, 300];
    case "noise":
      return event.kind === "splash" ? ["splash", 0.18, 380] : null;
    case "throw":
      return ["throw", 0.35, 120];
    case "bite":
      return ["growl", 0.4, 400];
    case "hurt":
      return ["hurt", 0.5, 150];
    case "deflect":
      return ["clash", 0.25, 120];
    case "smoke":
      return ["smoke", 0.55, 100];
    case "substitute":
      return ["log", 0.6, 100];
    case "pouch":
      return ["coin", 0.45, 80];
    case "bush":
      return ["rustle", 0.22, 450];
    case "over":
      return event.won ? ["chime", 0.6, 0] : ["whoosh", 0.4, 0];
  }
};

/** The HUD band over a run's camp, taller when the plate counts down to dawn. */
const hudBand = (state: SbState) =>
  HUD_BAND + (state.level.deadline === null ? 0 : DAWN_LINE);
