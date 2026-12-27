import type { Camera, Texture } from "three";
import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";
import type { HitSeverity } from "@/libs/combat/playback";
import {
  HEAL,
  NUMBER_POOL_SIZE,
  overshoot,
  SEVERITY,
  SHAKE_MS,
} from "@/libs/rendering/combatFeedbackStyle";
import glyphs from "@/libs/rendering/world3d/combatGlyphs.json";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";

const MAX_GLYPHS = 24;

/** Pool damage/healing glyphs in one unlit camera-facing draw, with the shared combat lettering and timing. */
export const createWorldCombatFeedback = (options: {
  signal: AbortSignal;
  invalidate: () => void;
  onError: (error: unknown) => void;
  /** World-space size of the number's reference unit, independent of terrain cell size. */
  unit?: number;
  meterHeightPixels?: (userId: string) => number;
}) => {
  options.signal.throwIfAborted();
  const container = new Group(),
    unit = options.unit ?? 1,
    sampler = { value: null as Texture | null },
    capacity = NUMBER_POOL_SIZE * MAX_GLYPHS,
    geometry = new PlaneGeometry(1, 1),
    rects = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4),
    alphas = new InstancedBufferAttribute(new Float32Array(capacity), 1),
    material = new ShaderMaterial({
      uniforms: { atlas: sampler },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `
        attribute vec4 glyphRect;
        attribute float glyphAlpha;
        varying vec2 atlasUv;
        varying float opacity;
        void main() {
          atlasUv = glyphRect.xy + uv * glyphRect.zw;
          opacity = glyphAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D atlas;
        varying vec2 atlasUv;
        varying float opacity;
        void main() {
          vec4 texel = texture2D(atlas, atlasUv);
          if (texel.a * opacity < 0.02) discard;
          gl_FragColor = vec4(texel.rgb, texel.a * opacity);
          #include <colorspace_fragment>
        }
      `,
    }),
    mesh = new InstancedMesh(geometry, material, capacity),
    records: NumberRecord[] = [],
    tops = new Map<string, number>();
  geometry.setAttribute("glyphRect", rects.setUsage(DynamicDrawUsage));
  geometry.setAttribute("glyphAlpha", alphas.setUsage(DynamicDrawUsage));
  mesh.name = "combat-damage-numbers";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.renderOrder = 1001;
  mesh.frustumCulled = false;
  mesh.count = 0;
  container.add(mesh);
  const matrix = new Matrix4(),
    cameraRotation = new Quaternion(),
    rotation = new Quaternion(),
    tilt = new Quaternion(),
    right = new Vector3(),
    up = new Vector3(),
    cameraUp = new Vector3(),
    cameraRight = new Vector3(),
    projected = new Vector3(),
    base = new Vector3(),
    axis = new Vector3(0, 0, 1),
    position = new Vector3(),
    scale = new Vector3();
  const shake = { x: 0, y: 0 };
  let now = 0,
    shakeAt = 0,
    shakeSize = 0,
    disposed = false,
    missing = false,
    retryAt = 0;
  let lease: ReturnType<typeof acquireModelTexture> | undefined,
    texture: Awaited<ReturnType<typeof acquireModelTexture>["resource"]> | undefined,
    pending: Promise<void> = Promise.resolve();
  const load = () => {
    if (disposed || lease || performance.now() < retryAt) return;
    lease = acquireModelTexture(glyphs.media);
    const current = lease;
    pending = current.resource
      .then((source) => {
        if (disposed) return;
        // The image lease owns the shared source; this scene owns only its sampler clone.
        texture = source.clone();
        texture.colorSpace = SRGBColorSpace;
        texture.minFilter = texture.magFilter = LinearFilter;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;
        sampler.value = texture;
        missing = false;
        options.invalidate();
      })
      .catch((error: unknown) => {
        if (disposed) return;
        current.release();
        lease = undefined;
        missing = true;
        retryAt = performance.now() + 30000;
        options.onError(error);
      });
  };
  const reset = () => {
    records.length = 0;
    mesh.count = 0;
    shakeSize = 0;
    shake.x = shake.y = 0;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    reset();
    mesh.dispose();
    geometry.dispose();
    material.dispose();
    texture?.dispose();
    lease?.release(options.signal.aborted ? "cancelQueued" : undefined);
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  load();
  return {
    container,
    shake,
    ready: () => pending,
    reset,
    dispose,
    active: () => records.length,
    get missingAssets() {
      return Number(missing);
    },
    /** A burst recycles the oldest number and stacks each fighter's concurrent hits in separate lanes. */
    show: (hit: WorldCombatHit) => {
      if (disposed || !Number.isFinite(hit.amount) || hit.amount === 0) return;
      load();
      if (records.length === NUMBER_POOL_SIZE) records.shift();
      const healing = hit.amount > 0,
        grade = healing ? HEAL : SEVERITY[hit.severity],
        raw = Math.abs(hit.amount).toLocaleString("en-US"),
        text =
          (healing ? "+" : "") +
          (raw.length > MAX_GLYPHS - 2 ? Math.abs(hit.amount).toExponential(2) : raw) +
          (!healing && hit.severity === "crushing" ? "!" : ""),
        indices = [...text].map((character) => glyphs.characters.indexOf(character)),
        width = indices.reduce((sum, index) => sum + (glyphs.advances[index] ?? 0), 0);
      let x = -width / 2;
      const letters = indices.map((index) => {
        const advance = glyphs.advances[index] ?? 0,
          letter = { index, x: x + advance / 2 };
        x += advance;
        return letter;
      });
      records.push({
        ...hit,
        letters,
        row: glyphs.tones.indexOf(healing ? "heal" : hit.severity),
        width,
        lift: 0,
        sampleAt: now,
        grade,
        at: now,
        healing,
      });
      const kick = healing ? 0 : SEVERITY[hit.severity].shake;
      if (kick >= shakeSize * (1 - (now - shakeAt) / SHAKE_MS)) {
        shakeSize = kick;
        shakeAt = now;
      }
      options.invalidate();
    },
    /** Sample the presentation clock, retaining screen readability at every camera zoom. */
    animate: (
      clock: number,
      reducedMotion: boolean,
      pixelsPerMetre: number,
      camera: Camera,
      viewport?: { width: number; height: number },
      reserve?: (centre: Vector3, halfHeightPixels: number) => void,
    ) => {
      if (disposed) return;
      now = clock;
      const density = Math.max(0.001, pixelsPerMetre);
      camera.getWorldQuaternion(cameraRotation);
      cameraUp.set(0, 1, 0).applyQuaternion(cameraRotation);
      cameraRight.set(1, 0, 0).applyQuaternion(cameraRotation);
      const burstLimit = viewport
        ? Math.max(1, Math.min(1.65, viewport.height / 220))
        : 1.65;
      tops.clear();
      let count = 0,
        kept = 0;
      for (const entry of records) {
        const progress = Math.max(0, clock - entry.at) / entry.grade.life;
        if (progress >= 1) continue;
        records[kept++] = entry;
        if (!texture) continue;
        // Scale the digit burst in screen space so zooming to a fighter keeps the contact visible.
        const size = Math.max(unit * entry.grade.size, entry.grade.minPx / density),
          pop = reducedMotion
            ? 1
            : 1.55 - 0.55 * overshoot(Math.min(1, progress / 0.14)),
          peak = (burstLimit * entry.grade.minPx) / density,
          factor =
            (Math.min(size * pop, peak) / glyphs.fontSize) * (1 - progress * 0.12),
          arc = reducedMotion ? 0 : progress * (2 - progress),
          direction = entry.dirX < 0 ? 1 : -1;
        tilt.setFromAxisAngle(
          axis,
          reducedMotion || entry.healing ? 0 : direction * 0.12,
        );
        rotation.copy(cameraRotation).multiply(tilt);
        right.set(1, 0, 0).applyQuaternion(rotation);
        up.set(0, 1, 0).applyQuaternion(rotation);
        base.set(entry.x, entry.y, entry.z);
        const head = base.dot(cameraUp);
        if (!entry.healing) {
          base.x += entry.dirX * unit * 0.75 * arc;
          base.z += entry.dirZ * unit * 0.75 * arc;
        }
        base.addScaledVector(up, unit * 0.85 * arc);
        // Different hit ages/pop sizes must not make a heal overlap an earlier damage number.
        const angle = reducedMotion || entry.healing ? 0 : 0.12,
          halfHeight =
            (factor *
              (Math.cos(angle) * glyphs.cellHeight +
                Math.sin(angle) * (entry.width + glyphs.cellWidth))) /
            2,
          centre = base.dot(cameraUp),
          meters = (options.meterHeightPixels?.(entry.userId) ?? 0) / density,
          previousTop = tops.get(entry.userId) ?? head,
          adjusted = Math.max(head + meters, previousTop) + halfHeight + 4 / density;
        // Ease out acquired spacing when an older number retires instead of dropping the newer one.
        entry.lift = Math.max(
          entry.lift * Math.exp(-Math.max(0, clock - entry.sampleAt) / 180),
          adjusted - centre,
        );
        entry.sampleAt = clock;
        base.addScaledVector(cameraUp, entry.lift);
        // Near the top edge, carry the burst beside the meter instead of clipping the digits.
        if (viewport?.height && viewport.width && !tops.has(entry.userId)) {
          projected.copy(base).project(camera);
          const margin = 4;
          const space = ((1 - projected.y) * viewport.height) / 2;
          const over = halfHeight * density + margin - space;
          if (over > 0) {
            const halfWidth = (factor * density * (entry.width + glyphs.cellWidth)) / 2;
            const x = ((1 + projected.x) * viewport.width) / 2;
            const gap = halfWidth + Math.max(16, density * 0.6);
            const side =
              x + gap + halfWidth > viewport.width ||
              (x < viewport.width / 2 && x > gap + halfWidth)
                ? -1
                : 1;
            const shift = side * gap * Math.min(1, over / 8);
            base.addScaledVector(cameraRight, shift / density);
            base.addScaledVector(cameraUp, -over / density);
          }
        }
        tops.set(entry.userId, base.dot(cameraUp) + halfHeight);
        reserve?.(base, halfHeight * density);
        for (const letter of entry.letters) {
          position.copy(base).addScaledVector(right, letter.x * factor);
          scale.set(glyphs.cellWidth * factor, glyphs.cellHeight * factor, 1);
          mesh.setMatrixAt(count, matrix.compose(position, rotation, scale));
          rects.setXYZW(
            count,
            (letter.index * glyphs.cellWidth) / glyphs.media.width,
            1 - ((entry.row + 1) * glyphs.cellHeight) / glyphs.media.height,
            glyphs.cellWidth / glyphs.media.width,
            glyphs.cellHeight / glyphs.media.height,
          );
          alphas.setX(count++, progress < 0.7 ? 1 : (1 - progress) / 0.3);
        }
      }
      records.length = kept;
      mesh.count = count;
      // An idle battlefield keeps its glyph buffers untouched instead of resubmitting an empty pool.
      if (count > 0)
        mesh.instanceMatrix.needsUpdate = rects.needsUpdate = alphas.needsUpdate = true;
      const age = Math.max(0, clock - shakeAt) / SHAKE_MS,
        reach = !reducedMotion && age < 1 ? shakeSize * unit * (1 - age) ** 2 : 0;
      shake.x = reach && Math.sin(clock * 0.09) * reach;
      shake.y = reach && Math.cos(clock * 0.113) * reach;
    },
  };
};

type NumberRecord = WorldCombatHit & {
  letters: { index: number; x: number }[];
  row: number;
  width: number;
  lift: number;
  sampleAt: number;
  grade: { size: number; minPx: number; life: number };
  at: number;
  healing: boolean;
};

/** Health change positioned above a physical fighter; direction lies on the X/Z ground plane. */
export type WorldCombatHit = {
  userId: string;
  amount: number;
  severity: HitSeverity;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
};
