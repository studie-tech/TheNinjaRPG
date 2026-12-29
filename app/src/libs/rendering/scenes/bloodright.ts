import alea from "alea";
import {
  BufferImageSource,
  Container,
  Geometry,
  Mesh,
  RenderTexture,
  Shader,
  Sprite,
  Texture,
  UniformGroup,
} from "pixi.js";
import type { BloodrightArt } from "@/libs/bloodrightArt";
import {
  BLOODRIGHT_NODE_HEIGHT,
  type BloodrightLayout,
  branchPoints,
} from "@/libs/bloodrightLayout";
import { AMBIENT_FRAME_RATE, MAX_FRAME_RATE } from "@/libs/rendering/frameLoop";
import { createGlowTexture } from "@/libs/rendering/primitives/shadow";
import { createGameRenderer } from "@/libs/rendering/runtime";
import {
  BLOODRIGHT_BEAMS,
  BLOODRIGHT_STAGES,
  BRANCH_REACH,
  bloodrightBranchFragment,
  bloodrightBranchVertex,
  bloodrightEmblemFragment,
  bloodrightLightFragment,
  bloodrightQuadVertex,
  EMBLEM_SIZE,
} from "@/libs/rendering/scenes/bloodrightShaders";
import type { ColorTheme } from "@/libs/themePreference";
import { parseHexColor } from "@/utils/color";

/**
 * The light behind a Bloodright picture: a shaft and a glowing branch for each active
 * option, and the emblem that gains one part per option and flares when complete. It draws
 * under the page's own option buttons, which carry every name, value and action.
 * Activating an option sends a pulse down its branch that lights the next part on arrival;
 * reduced motion shows the finished picture at once and holds it still.
 */
export const createBloodrightScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  layout: BloodrightLayout;
  art: BloodrightArt;
  theme: ColorTheme;
  active: readonly string[];
}) => {
  const { layout, art } = options;
  const isLight = options.theme === "light";
  const hue = colorChannels(art.color);
  const ground = hue.map((value, index) =>
    isLight ? (LIGHT_GROUND[index] ?? 1) * 0.92 + value * 0.08 : 0.03 + value * 0.055,
  );
  const game = await createGameRenderer({
    surface: "bloodright",
    mount: options.mount,
    signal: options.signal,
    onError: options.onError,
    height: () => layout.height,
    background: packColor(ground),
    // The picture scrolls with its page.
    touchAction: "auto",
  });
  try {
    const [crest, star] = await Promise.all([
      game.assets.texture(art.crest, 0),
      game.assets.texture(art.star, 0),
    ]);
    if (game.isDisposed()) throw new DOMException("Scene disposed", "AbortError");

    const noise = createNoiseTexture();
    const glow = createGlowTexture();
    game.own(() => {
      noise.destroy(true);
      glow.destroy(true);
    });

    // Broad, soft light needs few pixels, so it is drawn small and stretched.
    const lightTexture = RenderTexture.create({
      width: game.renderer.width,
      height: layout.height,
      resolution: LIGHT_RESOLUTION,
      antialias: false,
    });
    const light = new UniformGroup({
      uHue: vec3(hue),
      uTime: float(0),
      uFull: float(0),
      uDeep: vec3(ground),
      uCenter: { value: new Float32Array(2), type: "vec2<f32>" as const },
      uIsLight: float(isLight ? 1 : 0),
      uWarmth: float(0),
      uSurge: float(1),
      uWave: { value: new Float32Array(2), type: "vec2<f32>" as const },
      uBeams: vec4Array(BLOODRIGHT_BEAMS),
    });
    const lightMesh = createQuad(
      bloodrightLightFragment,
      { light, uNoise: noise.source },
      [0, 0, 1, 1],
    );
    const lightStage = new Container();
    lightStage.addChild(lightMesh.mesh);

    const emblem = new UniformGroup({
      uHue: vec3(hue),
      uTime: float(0),
      uFull: float(0),
      uIsTinted: float(art.isTinted ? 1 : 0),
      uTurn: float(0),
      uStages: vec4Array(BLOODRIGHT_STAGES),
    });
    const half = EMBLEM_SIZE / 2;
    const emblemMesh = createQuad(
      bloodrightEmblemFragment,
      {
        emblem,
        uNoise: noise.source,
        uCrest: crest.source,
        uStar: star.source,
      },
      [-half, -half, half, half],
    );
    const branchLayer = new Container({ label: "bloodright-branches" });
    const flash = new Sprite(glow);
    const flare = new Sprite(glow);
    for (const sprite of [flash, flare]) {
      sprite.anchor.set(0.5);
      sprite.tint = packColor(hotter(hue, 0.3));
      sprite.blendMode = isLight ? "normal" : "add";
      sprite.visible = false;
    }
    const sparks = createSparks(glow, hue, isLight);
    game.stage.addChild(
      new Sprite(lightTexture),
      branchLayer,
      emblemMesh.mesh,
      flash,
      flare,
      sparks.container,
    );
    game.own(() => {
      lightStage.destroy({ children: true });
      lightTexture.destroy(true);
      lightMesh.dispose();
      emblemMesh.dispose();
    });

    const branches = new Map<string, BranchState>();
    for (const branch of layout.branches)
      branches.set(branch.optionId, {
        branch,
        node: layout.nodes.find((entry) => entry.optionId === branch.optionId),
        line: createLevel(),
        beam: createLevel(),
        uniforms: createBranchUniforms(hue, isLight),
        arrival: { x: 0, y: 0, distance: 0, angle: 0 },
        boxAngle: 0,
        pulseFrom: null,
        ribbon: null,
      });
    const stages = Array.from({ length: BLOODRIGHT_STAGES }, createLevel);
    const full = createLevel();
    const warmth = createLevel();
    let active = new Set<string>();
    let requested: readonly string[] | null = options.active;
    /** The first state shown is the player's saved one, not something to celebrate. */
    let isFirst = true;
    let waveFrom = Number.NEGATIVE_INFINITY;
    let isBurstDue = false;
    let quietFrom = 0;
    let flashAt: { x: number; y: number; time: number } | null = null;
    let width = game.renderer.width;

    game.own(() => {
      for (const { ribbon } of branches.values()) ribbon?.dispose();
    });
    game.setResize((nextWidth) => {
      width = nextWidth;
      lightTexture.resize(width, layout.height, LIGHT_RESOLUTION);
      lightMesh.mesh.scale.set(width, layout.height);
      light.uniforms.uCenter[0] = width / 2;
      light.uniforms.uCenter[1] = layout.centerY;
      for (const sprite of [emblemMesh.mesh, flare])
        sprite.position.set(width / 2, layout.centerY);
      for (const entry of branches.values()) {
        const points = branchPoints(entry.branch, width);
        entry.ribbon?.dispose();
        entry.ribbon = createRibbon(points, entry.uniforms);
        branchLayer.addChild(entry.ribbon.mesh);
        entry.arrival = arrivalOf(points, width / 2, layout.centerY);
        if (entry.node)
          entry.boxAngle = Math.atan2(
            ((entry.node.x - 50) / 100) * width,
            layout.centerY - (entry.node.y + BLOODRIGHT_NODE_HEIGHT / 2),
          );
      }
    });

    const apply = (ids: readonly string[], time: number, isInstant: boolean) => {
      const next = new Set(ids.filter((id) => branches.has(id)));
      const before = Math.min(active.size, BLOODRIGHT_STAGES);
      const after = Math.min(next.size, BLOODRIGHT_STAGES);
      const arrival = time + (isInstant ? 0 : PULSE_SECONDS);
      for (const [id, entry] of branches) {
        if (next.has(id) === active.has(id)) continue;
        const isOn = next.has(id);
        moveLevel(entry.line, isOn ? 1 : 0, time, isInstant ? 0 : isOn ? 0.5 : 0.7);
        moveLevel(
          entry.beam,
          isOn ? 1 : 0,
          isOn ? arrival : time,
          isInstant ? 0 : isOn ? 1.1 : 1.5,
          isOn && !isInstant ? 1.1 : 0,
        );
        entry.pulseFrom = isOn && !isInstant ? time : null;
      }
      // The emblem grows by how many options are active, never by which ones.
      stages.forEach((stage, index) => {
        if (index >= before && index < after)
          moveLevel(
            stage,
            1,
            arrival + (isInstant ? 0 : (index - before) * 0.12),
            isInstant ? 0 : 1.15,
            isInstant ? 0 : 1.2,
          );
        else if (index >= after && index < before)
          moveLevel(stage, 0, time, isInstant ? 0 : 1.3);
      });
      moveLevel(warmth, after / BLOODRIGHT_STAGES, arrival, isInstant ? 0 : 1.2);
      const isComplete = after === BLOODRIGHT_STAGES;
      if (isComplete !== (before === BLOODRIGHT_STAGES)) {
        const from = isComplete && !isInstant ? arrival + 0.35 : time;
        moveLevel(full, isComplete ? 1 : 0, from, isInstant ? 0 : 1);
        if (isComplete && !isInstant) {
          waveFrom = from;
          isBurstDue = true;
        }
      }
      active = next;
      quietFrom = time + 4;
    };

    game.setUpdate((frame) => {
      const time = frame.now / 1000;
      const isStill = frame.reducedMotion || !game.visualEffects.spriteAnimations;
      if (requested) {
        apply(requested, time, isFirst || isStill);
        requested = null;
        isFirst = false;
      }
      // Noise repeats over whole cycles of this clock, so the light never jumps at its seam.
      const clock = isStill ? STILL_CLOCK : time % CLOCK_SECONDS;
      const sinceWave = time - waveFrom;
      const surge = sinceWave < 0 ? 1 : 1 + 0.9 * Math.exp(-sinceWave * 1.7);
      const wave = sinceWave < 0 ? 0 : Math.max(0, 1 - sinceWave / WAVE_SECONDS);
      const complete = levelAt(full, time);

      let beam = 0;
      light.uniforms.uBeams.fill(0);
      for (const entry of branches.values()) {
        const level = levelAt(entry.beam, time);
        if (level > 0.002 && beam < BLOODRIGHT_BEAMS)
          light.uniforms.uBeams.set(
            [entry.boxAngle, level, heatAt(entry.beam, time)],
            beam++ * 4,
          );
        const line = levelAt(entry.line, time);
        const uniforms = entry.uniforms.uniforms;
        const progress =
          entry.pulseFrom === null ? 1 : (time - entry.pulseFrom) / PULSE_SECONDS;
        uniforms.uTime = clock;
        uniforms.uLevel = line;
        uniforms.uPulse =
          progress < 1
            ? entry.arrival.distance * progress * progress * (1.6 - 0.6 * progress)
            : -1;
        entry.uniforms.update();
        if (entry.ribbon) entry.ribbon.mesh.visible = line > 0.01;
        if (entry.pulseFrom !== null && progress >= 1) {
          entry.pulseFrom = null;
          const { x, y, angle } = entry.arrival;
          flashAt = { x, y, time };
          sparks.burst(x, y, angle, { spread: 1.5, speed: 190, count: 26, life: 0.75 });
        }
      }
      light.uniforms.uTime = emblem.uniforms.uTime = clock;
      light.uniforms.uFull = emblem.uniforms.uFull = complete;
      light.uniforms.uWarmth = levelAt(warmth, time);
      light.uniforms.uSurge = surge;
      light.uniforms.uWave[0] =
        40 + 780 * (1 - Math.max(0, 1 - Math.max(0, sinceWave) / WAVE_SECONDS) ** 1.7);
      light.uniforms.uWave[1] = wave * wave * 1.3;
      light.update();
      game.renderer.render({ container: lightStage, target: lightTexture });

      const beat = 0.35 * Math.max(0, Math.sin(time * 1.9)) ** 6;
      stages.forEach((stage, index) => {
        const level = levelAt(stage, time);
        emblem.uniforms.uStages[index * 4] = level;
        emblem.uniforms.uStages[index * 4 + 1] = isStill
          ? 0
          : heatAt(stage, time) + (surge - 1) * 0.55 + (index ? 0 : beat * level * 0.5);
      });
      emblem.uniforms.uTurn = isStill ? 0 : (time * 0.035) % (Math.PI * 2);
      emblem.update();

      if (isBurstDue && sinceWave >= 0) {
        isBurstDue = false;
        for (let index = 0; index < 10; index++) {
          const angle = (index / 10) * Math.PI * 2;
          sparks.burst(
            width / 2 + Math.sin(angle) * 98,
            layout.centerY - Math.cos(angle) * 98,
            angle,
            { spread: 0.7, speed: 260, count: 8, life: 1.1 },
          );
        }
      }
      const flashProgress = flashAt ? (time - flashAt.time) / 0.45 : 1;
      flash.visible = flashProgress < 1;
      if (flashAt && flash.visible) {
        flash.position.set(flashAt.x, flashAt.y);
        flash.setSize(60 + 140 * flashProgress);
        flash.alpha = (1 - flashProgress) ** 2;
      }
      const flareProgress = sinceWave / 0.6;
      flare.visible = flareProgress >= 0 && flareProgress < 1;
      if (flare.visible) {
        flare.setSize(220 + 312 * flareProgress);
        flare.alpha = (1 - flareProgress) ** 2 * 0.95;
      }
      if (!isStill && active.size) {
        const isEmber =
          Math.random() < frame.delta * (1.8 * active.size + (complete > 0.5 ? 7 : 0));
        if (isEmber)
          sparks.ember(
            width / 2,
            layout.centerY,
            EMBER_RADII[Math.min(EMBER_RADII.length, active.size) - 1] ?? 34,
          );
      }
      sparks.update(isStill ? Number.POSITIVE_INFINITY : frame.delta, time);
      const isBusy = time < quietFrom || sinceWave < WAVE_SECONDS;
      game.setAnimating(!isStill, isBusy ? MAX_FRAME_RATE : AMBIENT_FRAME_RATE);
    });

    return {
      dispose: game.dispose,
      /** Shows these options as active; newly added ones are lit by a pulse. */
      setActive: (ids: readonly string[]) => {
        requested = ids;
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
  const isUnit = right === 1 && bottom === 1;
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
  mesh.label = isUnit ? "bloodright-light" : "bloodright-emblem";
  return {
    mesh,
    dispose: () => {
      if (!mesh.destroyed) mesh.destroy();
      geometry.destroy(true);
      shader.destroy();
    },
  };
};

const createBranchUniforms = (hue: Channels, isLight: boolean) =>
  new UniformGroup({
    uHue: vec3(hue),
    uTime: float(0),
    uIsLight: float(isLight ? 1 : 0),
    uLevel: float(0),
    uPulse: float(-1),
  });

/** A strip of constant width along a branch, measured from its option's box. */
const createRibbon = (
  points: readonly (readonly [number, number])[],
  uniforms: UniformGroup,
) => {
  const positions = new Float32Array(points.length * 4);
  const along = new Float32Array(points.length * 4);
  const indices = new Uint16Array(Math.max(0, points.length - 1) * 6);
  let distance = 0;
  points.forEach((point, index) => {
    const previous = points[index - 1] ?? point;
    const next = points[index + 1] ?? point;
    distance += Math.hypot(point[0] - previous[0], point[1] - previous[1]);
    const dx = next[0] - previous[0],
      dy = next[1] - previous[1];
    const length = Math.hypot(dx, dy) || 1;
    const nx = (-dy / length) * BRANCH_REACH,
      ny = (dx / length) * BRANCH_REACH;
    positions.set(
      [point[0] + nx, point[1] + ny, point[0] - nx, point[1] - ny],
      index * 4,
    );
    along.set([distance, BRANCH_REACH, distance, -BRANCH_REACH], index * 4);
    if (index) {
      const base = (index - 1) * 2;
      indices.set(
        [base, base + 1, base + 2, base + 1, base + 3, base + 2],
        (index - 1) * 6,
      );
    }
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: positions, format: "float32x2" },
      aAlong: { buffer: along, format: "float32x2" },
    },
    indexBuffer: indices,
  });
  const shader = Shader.from({
    gl: { vertex: bloodrightBranchVertex, fragment: bloodrightBranchFragment },
    resources: { branch: uniforms },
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

/** The first point of a branch inside the emblem, seen from the option's box. */
const arrivalOf = (
  points: readonly (readonly [number, number])[],
  centerX: number,
  centerY: number,
) => {
  let distance = 0;
  let previous = points[0];
  for (const point of points) {
    if (previous)
      distance += Math.hypot(point[0] - previous[0], point[1] - previous[1]);
    previous = point;
    if (Math.hypot(point[0] - centerX, point[1] - centerY) < EMBLEM_EDGE) break;
  }
  const [x, y] = previous ?? [centerX, centerY];
  return { x, y, distance, angle: Math.atan2(x - centerX, centerY - y) };
};

/** Pooled streaks: sparks thrown by an arriving pulse, and embers rising off the emblem. */
const createSparks = (texture: Texture, hue: Channels, isLight: boolean) => {
  const container = new Container({ label: "bloodright-sparks" });
  const live: SparkState[] = [];
  const idle: Sprite[] = [];
  const add = (spark: Omit<SparkState, "sprite" | "age">) => {
    if (live.length >= MAX_SPARKS) return;
    const sprite = idle.pop() ?? new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.blendMode = isLight ? "normal" : "add";
    sprite.tint = packColor(hotter(hue, isLight ? 0 : 0.45));
    sprite.visible = true;
    if (!sprite.parent) container.addChild(sprite);
    live.push({ ...spark, sprite, age: 0 });
  };
  return {
    container,
    burst: (
      x: number,
      y: number,
      angle: number,
      shape: { spread: number; speed: number; count: number; life: number },
    ) => {
      for (let index = 0; index < shape.count; index++) {
        const heading = angle + (Math.random() - 0.5) * shape.spread;
        const speed = shape.speed * (0.35 + Math.random() * 0.9);
        add({
          x,
          y,
          vx: Math.sin(heading) * speed,
          vy: -Math.cos(heading) * speed,
          life: shape.life * (0.5 + Math.random() * 0.7),
          size: 3 + Math.random() * 4,
          isEmber: false,
        });
      }
    },
    ember: (centerX: number, centerY: number, radius: number) => {
      const angle = Math.random() * Math.PI * 2;
      const distance = radius * (0.75 + Math.random() * 0.35);
      add({
        x: centerX + Math.sin(angle) * distance,
        y: centerY - Math.cos(angle) * distance,
        vx: (Math.random() - 0.5) * 14,
        vy: -14 - Math.random() * 20,
        life: 1.8 + Math.random() * 2,
        size: 3 + Math.random() * 3,
        isEmber: true,
      });
    },
    update: (delta: number, time: number) => {
      for (let index = live.length - 1; index >= 0; index--) {
        const spark = live[index];
        if (!spark) continue;
        spark.age += delta;
        const { sprite } = spark;
        if (spark.age >= spark.life) {
          sprite.visible = false;
          idle.push(sprite);
          live.splice(index, 1);
          continue;
        }
        const drag = Math.max(0, 1 - (spark.isEmber ? 0.35 : 2.4) * delta);
        spark.vx *= drag;
        spark.vy = spark.vy * drag + (spark.isEmber ? -7 : 30) * delta;
        const sway = spark.isEmber ? Math.sin(time * 2 + spark.life * 9) * 8 : 0;
        spark.x += (spark.vx + sway) * delta;
        spark.y += spark.vy * delta;
        const remaining = 1 - spark.age / spark.life;
        const speed = Math.hypot(spark.vx, spark.vy);
        sprite.position.set(spark.x, spark.y);
        sprite.rotation = Math.atan2(spark.vy, spark.vx);
        sprite.width = spark.size + speed * (spark.isEmber ? 0.02 : 0.07);
        sprite.height = spark.size;
        sprite.alpha =
          Math.min(1, remaining * 1.6) *
          (spark.isEmber ? Math.min(1, spark.age * 3) : 1);
      }
    },
  };
};

/**
 * Four octaves of tiling value noise. Every shaft, shimmer and burning edge samples this one
 * texture; a fixed seed keeps the picture the same on every visit.
 */
const createNoiseTexture = () => {
  const values = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  const random = alea("bloodright-light");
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
  return new Texture({
    source: new BufferImageSource({
      resource: pixels,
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
  time < start ? 0 : heat * Math.exp(-(time - start) * 1.5);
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
const hotter = (channels: Channels, white: number) =>
  channels.map((value) => {
    const hot = Math.min(1, value * 1.35 + 0.2);
    return hot + (1 - hot) * white;
  });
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
type BranchState = {
  branch: BloodrightLayout["branches"][number];
  node: BloodrightLayout["nodes"][number] | undefined;
  /** How far the branch itself and the light aimed at its box have lit up. */
  line: Level;
  beam: Level;
  uniforms: ReturnType<typeof createBranchUniforms>;
  /** Where a pulse meets the emblem, how far it travels there and its outward heading. */
  arrival: { x: number; y: number; distance: number; angle: number };
  boxAngle: number;
  pulseFrom: number | null;
  ribbon: ReturnType<typeof createRibbon> | null;
};
type SparkState = {
  sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  isEmber: boolean;
};

const LIGHT_GROUND = [1, 0.98, 0.94];
const LIGHT_RESOLUTION = 0.75;
/** Distance from the middle at which a branch disappears under the emblem. */
const EMBLEM_EDGE = 96;
const PULSE_SECONDS = 0.62;
const WAVE_SECONDS = 1.35;
const CLOCK_SECONDS = 4000;
const STILL_CLOCK = 20;
const NOISE_SIZE = 256;
const MAX_SPARKS = 170;
/** How far out embers rise from, by number of active options. */
const EMBER_RADII = [34, 70, 92, 112, 118];

export type BloodrightScene = Awaited<ReturnType<typeof createBloodrightScene>>;
