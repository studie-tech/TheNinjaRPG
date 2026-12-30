import {
  BufferImageSource,
  Container,
  Geometry,
  getMaxFragmentPrecision,
  Mesh,
  RenderTexture,
  Shader,
  Sprite,
  Texture,
  UniformGroup,
} from "pixi.js";
import type { BloodrightArt } from "@/libs/bloodrightArt";
import {
  BLOODRIGHT_EMBLEM_EDGE,
  BLOODRIGHT_LIGHT_TRAVEL_MS,
  type BloodrightFrame,
  bloodrightRing,
} from "@/libs/bloodrightLayout";
import { AMBIENT_FRAME_RATE, MAX_FRAME_RATE } from "@/libs/rendering/frameLoop";
import { createGlowTexture } from "@/libs/rendering/primitives/shadow";
import { createGameRenderer } from "@/libs/rendering/runtime";
import {
  BLOODRIGHT_BEAMS,
  BLOODRIGHT_STAGES,
  BRANCH_REACH,
  bloodrightBranchFragment,
  bloodrightEmblemFragment,
  bloodrightLightFragment,
  bloodrightQuadVertex,
  EMBLEM_SIZE,
} from "@/libs/rendering/scenes/bloodrightShaders";
import { parseHexColor } from "@/utils/color";

/**
 * The light behind a Bloodright picture: a shaft and a glowing branch for each active
 * option, and the emblem that gains one part per option and flares when complete. It draws
 * under the page's own option buttons, which carry every name, value and action.
 * Activating an option runs light down its branch that lights the next part on arrival;
 * reduced motion shows the finished picture at once and holds it still. Everything is
 * placed in picture units and scaled to the mount's width.
 */
export const createBloodrightScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  /** Every option, clockwise from the top of the ring. */
  optionIds: readonly string[];
  frame: BloodrightFrame;
  art: BloodrightArt;
  active: readonly string[];
}) => {
  // The branch animation exceeds mediump range. Let the picture show its still emblem.
  if (getMaxFragmentPrecision() !== "highp")
    throw new Error("Bloodright requires highp fragment precision");
  const { art, frame: picture, optionIds } = options;
  const { width, height, centerX, centerY } = picture;
  const hue = colorChannels(art.color);
  const ground = hue.map((value, index) => value * 0.06 + (GROUND[index] ?? 0));
  const game = await createGameRenderer({
    surface: "bloodright",
    mount: options.mount,
    signal: options.signal,
    onError: options.onError,
    height: (mountWidth) => Math.round((mountWidth * height) / width),
    background: packColor(ground.map((value) => value * 0.78)),
    // The picture scrolls with its page.
    touchAction: "auto",
  });
  game.setAnimating(false);
  try {
    const [crest, star] = await Promise.all([
      game.assets.texture(art.crest, 0),
      game.assets.texture(art.star, 0),
    ]);
    if (game.isDisposed()) throw new DOMException("Scene disposed", "AbortError");

    const noise = createNoiseTexture();
    const glow = createGlowTexture();

    // Soft light is drawn once at CSS density and again only while it changes.
    const lightTexture = RenderTexture.create({ width, height, antialias: false });
    const light = new UniformGroup({
      uHue: vec3(hue),
      uFull: float(0),
      uIsEmber: float(art.isEmber ? 1 : 0),
      uGround: vec3(ground),
      uCenter: {
        value: new Float32Array([centerX, centerY]),
        type: "vec2<f32>" as const,
      },
      uWarmth: float(0),
      uSurge: float(1),
      uWave: { value: new Float32Array(2), type: "vec2<f32>" as const },
      uBeams: vec4Array(BLOODRIGHT_BEAMS),
    });
    const lightQuad = createQuad(
      bloodrightLightFragment,
      { light, uNoise: noise.source },
      [0, 0, width, height],
    );

    const ring = bloodrightRing(optionIds.length, picture);
    const emblem = new UniformGroup({
      uHue: vec3(hue),
      uTime: float(0),
      uFull: float(0),
      uIsTinted: float(art.isTinted ? 1 : 0),
      uIsEmber: float(art.isEmber ? 1 : 0),
      uBranches: float(optionIds.length),
      uBranchStart: float(ring.branchStart),
      uStages: vec4Array(BLOODRIGHT_STAGES),
    });
    const half = EMBLEM_SIZE / 2;
    const emblemQuad = createQuad(
      bloodrightEmblemFragment,
      { emblem, uNoise: noise.source, uCrest: crest.source, uStar: star.source },
      [-half, -half, half, half],
    );
    emblemQuad.mesh.position.set(centerX, centerY);

    const branches = ring.places.map(({ angle }, index) => {
      const uniforms = new UniformGroup({
        uHue: vec3(hue),
        uLevel: float(0),
        uRun: float(1),
        uAge: float(0),
        uStart: float(ring.branchStart),
      });
      const quad = createQuad(bloodrightBranchFragment, { branch: uniforms }, [
        BLOODRIGHT_EMBLEM_EDGE - BRANCH_REACH,
        -BRANCH_REACH,
        ring.branchStart + BRANCH_REACH,
        BRANCH_REACH,
      ]);
      quad.mesh.position.set(centerX, centerY);
      quad.mesh.rotation = angle - Math.PI / 2;
      return {
        id: optionIds[index] ?? "",
        angle,
        uniforms,
        quad,
        line: createLevel(),
        beam: createLevel(),
        preview: createLevel(),
        litAt: 0,
        isArriving: false,
      };
    });

    const root = new Container({ label: "bloodright-picture" });
    const flare = new Sprite(glow);
    const flash = new Sprite(glow);
    for (const sprite of [flare, flash]) {
      sprite.anchor.set(0.5);
      sprite.blendMode = "screen";
      sprite.visible = false;
    }
    flare.position.set(centerX, centerY);
    flare.tint = packColor(paler(hue, 0.35));
    flash.tint = packColor(paler(hue, 0.5));
    const sparks = createSparks(glow, hue, picture);
    root.addChild(
      new Sprite(lightTexture),
      emblemQuad.mesh,
      ...branches.map(({ quad }) => quad.mesh),
      flare,
      flash,
      sparks.container,
    );
    game.stage.addChild(root);
    game.own(() => {
      for (const { dispose } of [
        lightQuad,
        emblemQuad,
        ...branches.map(({ quad }) => quad),
      ])
        dispose();
      for (const texture of [lightTexture, noise, glow]) texture.destroy(true);
    });

    const stages = Array.from({ length: BLOODRIGHT_STAGES }, createLevel);
    const full = createLevel();
    const warmth = createLevel();
    let active = new Set<string>();
    let requested: readonly string[] | null = null;
    let previewed: string | null = null;
    let flareFrom = Number.POSITIVE_INFINITY;
    let isBurstDue = false;
    let quietFrom = 0;
    let lightDrawnAt = Number.NEGATIVE_INFINITY;
    let flashFrom = Number.NEGATIVE_INFINITY;

    game.setResize((mountWidth) => root.scale.set(mountWidth / width));

    const apply = (ids: readonly string[], time: number) => {
      // An active option missing from the ring still counts toward the emblem.
      const next = new Set(ids);
      const hasActivation = ids.some((id) => !active.has(id));
      if (!hasActivation && next.size === active.size) return;
      const before = Math.min(active.size, BLOODRIGHT_STAGES);
      const after = Math.min(next.size, BLOODRIGHT_STAGES);
      const arrival = time + RUN_SECONDS;
      for (const branch of branches) {
        const isOn = next.has(branch.id);
        if (isOn === active.has(branch.id)) continue;
        if (isOn) {
          moveLevel(branch.line, 1, time, 0);
          moveLevel(branch.beam, 1, arrival, BURN_SECONDS, 0.9);
          branch.litAt = time;
          branch.isArriving = true;
        } else {
          moveLevel(branch.line, 0, time, COOL_SECONDS * 0.8);
          moveLevel(branch.beam, 0, time, COOL_SECONDS);
          branch.isArriving = false;
        }
      }
      // The emblem grows by how many options are active, never by which ones.
      stages.forEach((stage, index) => {
        if (index >= before && index < after)
          moveLevel(stage, 1, arrival, BURN_SECONDS, 1.2);
        else if (index >= after && index < before)
          moveLevel(stage, 0, time, COOL_SECONDS);
      });
      if (after !== before)
        moveLevel(
          warmth,
          (after / BLOODRIGHT_STAGES) * 0.55,
          after > before ? arrival : time,
          after > before ? BURN_SECONDS : COOL_SECONDS,
        );
      const isComplete = after === BLOODRIGHT_STAGES;
      if (isComplete && before < BLOODRIGHT_STAGES) {
        flareFrom = time + FLARE_DELAY;
        moveLevel(full, 1, flareFrom, 0.5);
        isBurstDue = true;
      } else if (!isComplete && before === BLOODRIGHT_STAGES) {
        moveLevel(full, 0, time, COOL_SECONDS);
        flareFrom = Number.POSITIVE_INFINITY;
        isBurstDue = false;
      }
      active = next;
      // A partial refund can overlap another branch's activation.
      if (hasActivation) quietFrom = time + 6;
      else
        quietFrom = Math.max(active.size ? quietFrom : 0, time + REFUND_FADE_SECONDS);
      lightDrawnAt = Number.NEGATIVE_INFINITY;
    };

    const settleMotion = (time: number) => {
      // Motion can stop between activation and arrival, with no change to the active set.
      for (const level of [...stages, full, warmth])
        moveLevel(level, level.to, time, 0);
      for (const branch of branches) {
        for (const level of [branch.line, branch.beam, branch.preview])
          moveLevel(level, level.to, time, 0);
        branch.litAt = time - RUN_SECONDS;
        branch.isArriving = false;
      }
      flareFrom = Number.POSITIVE_INFINITY;
      flashFrom = Number.NEGATIVE_INFINITY;
      isBurstDue = false;
      quietFrom = time;
    };

    // Restore saved choices before the first frame can receive a new activation.
    apply(options.active, 0);
    settleMotion(0);
    game.setUpdate((frame) => {
      const time = frame.now / 1000;
      const isStill = frame.reducedMotion || !game.visualEffects.spriteAnimations;
      if (requested) {
        apply(requested, time);
        requested = null;
      }
      for (const branch of branches) {
        const isPreviewed = branch.id === previewed && !active.has(branch.id);
        if (branch.preview.to === Number(isPreviewed)) continue;
        moveLevel(branch.preview, Number(isPreviewed), time, 0.25);
        quietFrom = Math.max(quietFrom, time + 0.4);
      }
      if (isStill) settleMotion(time);
      const complete = levelAt(full, time);
      const sinceFlare = time - flareFrom;
      const surge = sinceFlare < 0 ? 1 : 1 + 0.4 * Math.exp(-sinceFlare * 1.9);
      const isBusy = time < quietFrom;
      const isAnimating = !isStill && (isBusy || active.size > 0 || previewed !== null);

      let beam = 0;
      light.uniforms.uBeams.fill(0);
      for (const branch of branches) {
        const { uniforms } = branch.uniforms;
        const progress = Math.min(1, (time - branch.litAt) / RUN_SECONDS);
        const preview = levelAt(branch.preview, time);
        const level = Math.max(levelAt(branch.beam, time), preview * 0.3);
        if (level > 0.002 && beam < BLOODRIGHT_BEAMS)
          light.uniforms.uBeams.set(
            [branch.angle, level, heatAt(branch.beam, time)],
            beam++ * 4,
          );
        uniforms.uLevel = Math.max(levelAt(branch.line, time), preview * 0.4);
        uniforms.uRun = progress * progress * (1.6 - 0.6 * progress);
        uniforms.uAge = isStill ? 0 : (time - branch.litAt) % BEAD_CYCLE_SECONDS;
        branch.uniforms.update();
        branch.quad.mesh.visible = uniforms.uLevel > 0.01;
        if (branch.isArriving && progress >= 1) {
          branch.isArriving = false;
          flashFrom = time;
          flash.position.set(
            centerX + Math.sin(branch.angle) * BLOODRIGHT_EMBLEM_EDGE,
            centerY - Math.cos(branch.angle) * BLOODRIGHT_EMBLEM_EDGE,
          );
        }
        if (isStill || !branch.line.to) continue;
        const rate = branch.isArriving ? 26 / RUN_SECONDS : active.size && 13;
        if (Math.random() < frame.delta * rate)
          sparks.add(branch.angle, branch.isArriving ? "run" : "drift");
        // A slow frame owes the arriving light more than one spark.
        if (branch.isArriving && Math.random() < frame.delta * rate - 1)
          sparks.add(branch.angle, "run");
      }
      // A restored context has an empty light texture. A still scene gets only one frame.
      if (!isAnimating || isBusy || time - lightDrawnAt > LIGHT_REFRESH_SECONDS) {
        lightDrawnAt = time;
        light.uniforms.uFull = complete;
        light.uniforms.uWarmth = levelAt(warmth, time);
        light.uniforms.uSurge = surge;
        const fade = sinceFlare < 0 ? 0 : Math.max(0, 1 - sinceFlare / WAVE_SECONDS);
        light.uniforms.uWave[0] = 40 + 560 * (1 - fade ** 1.7);
        light.uniforms.uWave[1] = 0.42 * fade * fade;
        light.update();
        game.renderer.render({ container: lightQuad.mesh, target: lightTexture });
      }

      // The art shimmers in steps, like embers.
      emblem.uniforms.uTime = isStill
        ? STILL_CLOCK
        : Math.floor((time % CLOCK_SECONDS) * 8) / 8;
      emblem.uniforms.uFull = complete;
      stages.forEach((stage, index) => {
        emblem.uniforms.uStages[index * 4] = levelAt(stage, time);
        emblem.uniforms.uStages[index * 4 + 1] = isStill
          ? 0
          : heatAt(stage, time) + (surge - 1) * 1.1;
      });
      emblem.update();

      const flashAge = (time - flashFrom) / 0.4;
      flash.visible = flashAge < 1;
      if (flash.visible) {
        flash.setSize(GLOW_SPREAD * (13.3 + 12 * flashAge));
        flash.alpha = (1 - flashAge) ** 2;
      }
      const flareAge = sinceFlare / 0.8;
      flare.visible = flareAge >= 0 && flareAge < 1;
      if (flare.visible) {
        flare.setSize(GLOW_SPREAD * (50 + 69 * flareAge));
        flare.alpha = 0.85 * (1 - flareAge) ** 2;
      }
      if (isBurstDue && sinceFlare >= 0) {
        isBurstDue = false;
        for (let index = 0; index < 120; index++)
          sparks.add(Math.random() * Math.PI * 2, "flare");
      }
      // The runtime caps delta on slow frames. Retire lingering sparks before pausing.
      sparks.update(isAnimating ? frame.delta : Number.POSITIVE_INFINITY);
      game.setAnimating(isAnimating, isBusy ? MAX_FRAME_RATE : AMBIENT_FRAME_RATE);
    });
    game.invalidate();

    return {
      dispose: game.dispose,
      /** Shows these options as active; newly added ones are lit by light from their circle. */
      setActive: (ids: readonly string[]) => {
        requested = ids;
        game.invalidate();
      },
      /** Glows faintly along the branch of an option the player is considering. */
      setPreview: (id: string | null) => {
        previewed = id;
        game.invalidate();
      },
    };
  } catch (error) {
    game.dispose();
    throw error;
  }
};

/** A quad with its own shader, in local pixels from the first corner to the second. */
const createQuad = (
  fragment: string,
  resources: Record<string, unknown>,
  [left, top, right, bottom]: readonly [number, number, number, number],
) => {
  const geometry = new Geometry({
    attributes: {
      aPosition: {
        buffer: new Float32Array([left, top, right, top, right, bottom, left, bottom]),
        format: "float32x2",
      },
    },
    indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
  });
  const shader = Shader.from({
    gl: { vertex: bloodrightQuadVertex, fragment },
    resources,
  });
  const mesh = new Mesh({ geometry, shader, eventMode: "none" });
  return {
    mesh,
    dispose: () => {
      if (!mesh.destroyed) mesh.destroy();
      geometry.destroy(true);
      shader.destroy();
    },
  };
};

/** Pooled streaks that drift outward from the branches and burst from the emblem. */
const createSparks = (texture: Texture, hue: Channels, frame: BloodrightFrame) => {
  const container = new Container({ label: "bloodright-sparks" });
  const live: SparkState[] = [];
  const idle: Sprite[] = [];
  const tints = [paler(hue, 0.55), paler(hue, 0.2), hue].map(packColor);
  return {
    container,
    add: (angle: number, kind: keyof typeof SPARKS) => {
      if (live.length >= MAX_SPARKS) return;
      const { spread, start, travel, life, size, curve } = SPARKS[kind];
      const sprite = idle.pop() ?? new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.blendMode = "screen";
      sprite.visible = true;
      if (!sprite.parent) container.addChild(sprite);
      live.push({
        sprite,
        age: 0,
        angle: angle + between(-spread, spread),
        start: between(start, 1) * SPARK_ORIGIN,
        travel: between(...travel),
        life: between(...life),
        size: between(...size),
        curve: between(-curve, curve),
      });
    },
    update: (delta: number) => {
      for (let index = live.length - 1; index >= 0; index--) {
        const spark = live[index];
        if (!spark) continue;
        const { sprite } = spark;
        spark.age += delta;
        const progress = spark.age / spark.life;
        if (progress >= 1) {
          sprite.visible = false;
          idle.push(sprite);
          live.splice(index, 1);
          continue;
        }
        const angle = spark.angle + spark.curve * progress * 0.3;
        const radius = spark.start + spark.travel * (1 - (1 - progress) ** 2);
        const size = spark.size * (1 - 0.45 * progress);
        sprite.position.set(
          frame.centerX + Math.sin(angle) * radius,
          frame.centerY - Math.cos(angle) * radius - 4.7 * progress ** 2,
        );
        sprite.rotation = angle - Math.PI / 2;
        sprite.setSize(size * 5 * (1 + spark.travel / 47), size * 3.8);
        sprite.tint = tints[progress < 0.12 ? 0 : progress < 0.5 ? 1 : 2] ?? 0xffffff;
        sprite.alpha = (1 - progress) ** 1.3 * Math.min(1, progress * 8);
      }
    },
  };
};
const between = (low: number, high: number) => low + Math.random() * (high - low);

/**
 * Five octaves of tiling value noise. Every shaft, shimmer and burning edge samples this one
 * texture; a fixed seed keeps the picture the same on every visit.
 */
const createNoisePixels = () => {
  const values = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const smooth = (value: number) => value * value * (3 - 2 * value);
  let amplitude = 1;
  for (let cells = 5; cells <= 80; cells *= 2) {
    const lattice = Float32Array.from({ length: cells * cells }, random);
    const at = (x: number, y: number) =>
      lattice[(y % cells) * cells + (x % cells)] ?? 0;
    for (let y = 0; y < NOISE_SIZE; y++)
      for (let x = 0; x < NOISE_SIZE; x++) {
        const u = (x / NOISE_SIZE) * cells,
          v = (y / NOISE_SIZE) * cells;
        const column = Math.floor(u),
          row = Math.floor(v);
        const across = smooth(u - column),
          down = smooth(v - row);
        const top = at(column, row) * (1 - across) + at(column + 1, row) * across;
        const bottom =
          at(column, row + 1) * (1 - across) + at(column + 1, row + 1) * across;
        const index = y * NOISE_SIZE + x;
        values[index] =
          (values[index] ?? 0) + amplitude * (top * (1 - down) + bottom * down);
      }
    amplitude *= 0.55;
  }
  let low = Number.POSITIVE_INFINITY,
    high = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  const pixels = new Uint8Array(values.length * 4);
  values.forEach((value, index) => {
    pixels.fill(((value - low) / (high - low)) * 255, index * 4, index * 4 + 3);
    pixels[index * 4 + 3] = 255;
  });
  return pixels;
};

// Remounts reuse the fixed noise, while each scene owns and destroys its GPU texture.
let noisePixels: Uint8Array | undefined;
const createNoiseTexture = () => {
  noisePixels ??= createNoisePixels();
  return new Texture({
    source: new BufferImageSource({
      resource: noisePixels,
      width: NOISE_SIZE,
      height: NOISE_SIZE,
      format: "rgba8unorm",
      alphaMode: "no-premultiply-alpha",
      addressMode: "repeat",
      scaleMode: "linear",
    }),
  });
};

/** A value easing between states, with heat that cools after it arrives. */
type Level = {
  from: number;
  to: number;
  start: number;
  duration: number;
  heat: number;
};
const createLevel = (): Level => ({ from: 0, to: 0, start: 0, duration: 0, heat: 0 });
const levelAt = ({ from, to, start, duration }: Level, time: number) => {
  if (time < start) return from;
  const progress = duration ? Math.min(1, (time - start) / duration) : 1;
  return from + (to - from) * progress * progress * (3 - 2 * progress);
};
const heatAt = ({ heat, start }: Level, time: number) =>
  time < start ? 0 : heat * Math.exp(-(time - start) * 1.7);
const moveLevel = (
  level: Level,
  to: number,
  start: number,
  duration: number,
  heat = 0,
) => {
  level.from = levelAt(level, start);
  level.to = to;
  level.start = start;
  level.duration = duration;
  level.heat = heat;
};

const colorChannels = (hex: string): Channels => {
  const color = parseHexColor(hex) ?? { r: 224, g: 103, b: 60 };
  return [color.r / 255, color.g / 255, color.b / 255];
};
const paler = (channels: readonly number[], white: number) =>
  channels.map((value) => value + (1 - value) * white);
const packColor = (channels: readonly number[]) =>
  channels.reduce(
    (packed, value) =>
      (packed << 8) | Math.round(Math.max(0, Math.min(1, value)) * 255),
    0,
  );
const float = (value: number) => ({ value, type: "f32" as const });
const vec3 = (channels: readonly number[]) => ({
  value: new Float32Array(channels),
  type: "vec3<f32>" as const,
});
const vec4Array = (size: number) => ({
  value: new Float32Array(size * 4),
  type: "vec4<f32>" as const,
  size,
});

type Channels = [number, number, number];
type SparkState = {
  sprite: Sprite;
  age: number;
  angle: number;
  start: number;
  travel: number;
  life: number;
  size: number;
  curve: number;
};

/** Added to a share of the accent for the picture's darkest color. */
const GROUND = [0.042, 0.011, 0.035];
const RUN_SECONDS = BLOODRIGHT_LIGHT_TRAVEL_MS / 1000;
/** How long each part burns in after the branch light arrives. */
const BURN_SECONDS = 0.9;
const COOL_SECONDS = 0.75;
/** From the last activation until the complete emblem flares. */
const FLARE_DELAY = 1.05;
const WAVE_SECONDS = 1.2;
const LIGHT_REFRESH_SECONDS = 1;
const CLOCK_SECONDS = 4000;
const STILL_CLOCK = 20;
const NOISE_SIZE = 256;
const BEAD_CYCLE_SECONDS = 4000;
/** Size of a glow sprite whose brightness falls to about a third at one unit from its middle. */
const GLOW_SPREAD = 4;
const MAX_SPARKS = 260;
/** Radius of the emblem's art, from where sparks leave. */
const SPARK_ORIGIN = 104;
/** Sparks that follow arriving light, rise from lit branches and burst from the emblem. */
const SPARKS = {
  run: {
    spread: 0.2,
    start: 0.4,
    travel: [40, 110],
    life: [0.35, 0.75],
    size: [0.67, 1.53],
    curve: 0.8,
  },
  drift: {
    spread: 0.17,
    start: 0.35,
    travel: [20, 50],
    life: [0.6, 1.15],
    size: [0.53, 1.2],
    curve: 0.25,
  },
  flare: {
    spread: 0,
    start: 0.3,
    travel: [60, 187],
    life: [0.6, 1.3],
    size: [0.47, 1.2],
    curve: 0.3,
  },
} satisfies Record<
  string,
  {
    spread: number;
    start: number;
    travel: [number, number];
    life: [number, number];
    size: [number, number];
    curve: number;
  }
>;

/** A refund needs full speed only until the light and any sparks from the last burst fade. */
const REFUND_FADE_SECONDS = Math.max(
  COOL_SECONDS,
  ...Object.values(SPARKS).map(({ life }) => life[1]),
);

export type BloodrightScene = Awaited<ReturnType<typeof createBloodrightScene>>;
