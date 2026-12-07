import { Container, Rectangle, Sprite, Texture } from "pixi.js";
import {
  CHARACTER_ATTACK_FRAME_MS,
  type CharacterCatalog,
  characterFrame,
  characterFrameDuration,
  characterOppositeFacing,
  spriteBodyPartMasks,
  spriteLayerSheets,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import { loadCharacterMapCatalog } from "@/libs/characterSprites/mapAssets";
import { readTexturePixels, sharedFrameTexture } from "@/libs/rendering/assets";
import type { CompositeCell } from "@/libs/rendering/characterComposites";
import {
  type CharacterDepthLayer,
  composeCharacterPixels,
} from "@/libs/rendering/characterDepth";
import { characterFrameOffset } from "@/libs/rendering/characterFrame";
import { acquireCharacterAtlas } from "@/libs/rendering/characterTextures";
import { createWindSprite } from "@/libs/rendering/primitives/windSprites";
import type { GameFrame, GameRenderer } from "@/libs/rendering/runtime";
import { createRenderScope } from "@/libs/rendering/scope";
import type {
  CharacterAnimationName,
  CharacterDirection,
  SpriteAppearance,
  SpriteLayer,
} from "@/validators/characterSprites";

/**
 * Acquire shared atlas leases and build a unit-square actor with lazily cached frame views.
 * Movement mode omits attack atlases; combat leases only sheets for its current pose.
 * Image sources own shared frame views until eviction.
 * With the renderer's composites, movement-mode actors draw one composited frame: their layers
 * stay in an offscreen rig (still posed every frame, so `layers` keep describing the figure).
 */
export const createLayeredCharacter = async (
  game: GameRenderer,
  appearance: SpriteAppearance,
  mode: "all" | "travel" | "combat" = "all",
  detail: 32 | 64 | 128 = 128,
) => {
  const base = game.characterCatalog;
  if (!base) throw new Error("Character catalog unavailable");
  await base.ensureProfiles?.(appearance.layers.map((layer) => layer.profile));
  const characterCatalog =
    mode === "travel" && detail !== 128
      ? await loadCharacterMapCatalog(base, appearance, detail, game.signal).catch(
          (cause: unknown) => {
            if (game.signal.aborted) throw cause;
            // Full artwork preserves a usable character when a smaller immutable tier is unavailable.
            console.warn("Map character detail unavailable; using full artwork", cause);
            return base;
          },
        )
      : base;
  const visibleLayers = visibleSpriteLayers(characterCatalog, appearance);
  const bodyMasks = spriteBodyPartMasks(characterCatalog, visibleLayers);
  const parts = visibleLayers.flatMap((layer) => {
    const selected = spriteLayerSheets(
      characterCatalog,
      appearance,
      layer,
      mode === "combat" ? "all" : mode,
    );
    const hasOffhand = !!layer.mirror && selected.every((sheet) => !!sheet.offhand);
    // Two-handed ranged poses use their authored primary grip even when carried in the off hand.
    const ranged = (sheet: (typeof selected)[number]) =>
      (characterCatalog.designs[layer.profile]?.twoHandedAnimations ?? []).some(
        (state) => characterCatalog.layouts[sheet.layout]?.clips[state],
      );
    const primary = hasOffhand ? selected.filter(ranged) : [];
    const sheets = hasOffhand
      ? selected.map((sheet) => ({
          ...sheet.offhand!,
          ...(sheet.component ? { component: sheet.component } : {}),
          ...(sheet.dyeRegions ? { dyeRegions: sheet.dyeRegions } : {}),
        }))
      : selected;
    // Oversized weapons split held and attack poses across separate sheets.
    return [...sheets, ...primary].map((sheet, index) => ({
      layer: hasOffhand ? { ...layer, mirror: false } : layer,
      sourceLayer: layer,
      primaryGrip: index >= sheets.length,
      handed:
        !!selected[0]?.offhand &&
        characterCatalog.designs[layer.profile]?.category !== "accessory",
      bodyRegions: sheet.bodyRegions
        ? new Set([
            ...(bodyMasks.get(layer) ?? []),
            ...(sheet.dyeRegions
              ? Array.from({ length: 16 }, (_, i) => i).filter(
                  (region) => !sheet.dyeRegions!.includes(region),
                )
              : []),
          ])
        : undefined,
      sheet,
      authored: new Set(
        sheets
          .filter((candidate) => candidate.component === sheet.component)
          .flatMap((candidate) =>
            Object.keys(characterCatalog.layouts[candidate.layout]?.clips ?? {}),
          ),
      ),
    }));
  });
  const needsPixels = parts.some((part) => part.sheet.depth || part.sheet.fourTone);
  // A unit-square root preserves the existing actor/hit-testing contract.
  const sprite = new Container({ boundsArea: new Rectangle(-0.5, -0.5, 1, 1) });
  const depthComposition = parts.some(
    (part) =>
      part.sheet.depth || (part.sheet.fourTone && !part.sheet.fourTone.original),
  );
  const hasStandardLayers = parts.some(
    (part) =>
      !part.sheet.depth && (!part.sheet.fourTone || part.sheet.fourTone.original),
  );
  const composites =
    mode === "travel" || depthComposition ? game.characterComposites : undefined;
  if (depthComposition && !composites)
    throw new Error("Character compositor unavailable");
  const rig = composites ? new Container() : sprite;
  rig.sortableChildren = true;
  // A still wind sprite shares the scenery's batches, so actors between trees add no draw calls.
  const body = composites ? createWindSprite(game.renderer, Texture.EMPTY, 0) : null;
  if (body) {
    body.anchor.set(0.5);
    body.scale.set(1 / (composites?.pixelsPerUnit ?? 64));
    body.label = "composite";
    sprite.addChild(body);
  }
  const layers = parts.map((part) => {
    const child = new Sprite(Texture.EMPTY);
    child.anchor.set(0.5);
    const pixelsPerUnit =
      characterCatalog.layouts[part.sheet.layout]?.pixelsPerUnit ?? 64;
    child.scale.set((part.layer.mirror ? -1 : 1) / pixelsPerUnit, 1 / pixelsPerUnit);
    child.zIndex = part.sheet.z;
    rig.addChild(child);
    return {
      ...part,
      child,
      texture: Texture.EMPTY,
      depthTexture: null as Texture | null,
      pixels: undefined as Uint8Array | undefined,
      depth: undefined as Uint8Array | undefined,
    };
  });
  /** Painted poses by state, direction and step; a walking cycle repeats the same few. */
  const paints = new Map<
    string,
    {
      textures: (Texture | null)[];
      mirrors: boolean[];
      offsets: { x: number; y: number }[];
      depthLayers: CharacterDepthLayer[];
      key: string;
    }
  >();
  let shown: CompositeCell | null = null,
    shownEpoch = -1,
    poseKey = "";
  /** The requested frame while the compositor has yet to draw it. */
  let awaited: CompositeCell | null = null,
    awaitedEpoch = -1;
  let rasterize: (() => Uint8Array) | undefined;
  const display = (cell: CompositeCell) => {
    if (cell !== awaited || !body) return;
    awaited = null;
    if (shown) composites?.release(shown);
    shown = cell;
    shownEpoch = awaitedEpoch;
    body.texture = cell.texture;
  };
  /** Show the composited frame of the rig's current pose, requesting it when new or lost. */
  const present = () => {
    if (!composites || !body) return false;
    const epoch = composites.epoch();
    if (!awaited && shown?.key === poseKey && shownEpoch === epoch) return false;
    if (awaited?.key === poseKey && awaitedEpoch === epoch) return false;
    const next = composites.acquire(poseKey, rig, rasterize, display);
    if (awaited) composites.release(awaited);
    awaited = next;
    awaitedEpoch = epoch;
    // A full atlas keeps the previous frame on screen rather than a blank figure.
    if (!next) return false;
    // A frame still to be drawn replaces the previous one once it is.
    if (!next.isPending) display(next);
    return true;
  };
  const heldLayers = [
    ...new Set(parts.filter((part) => part.handed).map((part) => part.sourceLayer)),
  ];
  const heldByPose = new Map<CharacterAnimationName, Set<SpriteLayer>>();
  /** Physical hand equipment owns its grips; a throw temporarily reserves the throwing hand. */
  const heldFor = (animation: CharacterAnimationName) => {
    const cached = heldByPose.get(animation);
    if (cached) return cached;
    const selected = new Set<SpriteLayer>();
    const occupied = new Set<"left" | "right">();
    const ranked = heldLayers
      .map((layer) => {
        const both =
          characterCatalog.designs[layer.profile]?.twoHandedAnimations?.includes(
            animation,
          ) &&
          parts.some(
            (part) => part.sourceLayer === layer && part.authored.has(animation),
          );
        const physical = layer.slot === "HAND_1" || layer.slot === "HAND_2";
        // Two-handed poses lead within each tier; utility silhouettes use unclaimed grips.
        const priority = (physical ? 0 : 2) + (both ? 0 : 1);
        return {
          layer,
          both,
          priority: layer.slot === "THROWN" && animation === "throw" ? -1 : priority,
        };
      })
      .sort((a, b) => a.priority - b.priority);
    for (const { layer, both } of ranked) {
      const hands: ("left" | "right")[] = both
        ? ["left", "right"]
        : [layer.mirror ? "left" : "right"];
      if (hands.some((hand) => occupied.has(hand))) continue;
      for (const hand of hands) occupied.add(hand);
      selected.add(layer);
    }
    heldByPose.set(animation, selected);
    return selected;
  };
  const gripOwners = new Map<CharacterAnimationName, (typeof parts)[number]>();
  for (const part of parts.filter((part) => !part.primaryGrip))
    for (const state of characterCatalog.designs[part.layer.profile]
      ?.twoHandedAnimations ?? []) {
      if (
        !part.authored.has(state) ||
        gripOwners.has(state) ||
        !heldFor(state).has(part.sourceLayer)
      )
        continue;
      gripOwners.set(state, part);
    }
  const durations: Partial<Record<CharacterAnimationName, number>> = {};
  const poseOwners = new Map<CharacterAnimationName, (typeof parts)[number]>();
  // Every visible profile must agree on a pose; legacy gear stays attached to the neutral outfit.
  const hasIdle = parts.every(
    (part) =>
      (part.handed && !heldFor("idle").has(part.sourceLayer)) ||
      part.authored.has("idle"),
  );
  const hasCombatIdle = parts.every(
    (part) =>
      (part.handed && !heldFor("combat").has(part.sourceLayer)) ||
      part.authored.has("combat"),
  );
  for (const part of parts.filter((part) => !part.primaryGrip))
    for (const [animation, directions] of Object.entries(
      characterCatalog.layouts[part.sheet.layout]!.clips,
    ))
      if (!["stand", "idle", "combat", "walk"].includes(animation)) {
        const state = animation as CharacterAnimationName;
        if (part.handed && !heldFor(state).has(part.sourceLayer)) continue;
        durations[state] = Math.max(
          durations[state] ?? 0,
          ...directions.map(
            (frames) =>
              frames.length *
              characterFrameDuration(
                state,
                characterCatalog.layouts[part.sheet.layout],
              ),
          ),
        );
        if (
          !poseOwners.has(state) &&
          characterCatalog.layouts[part.sheet.layout]?.bodyPoses?.[state]
        )
          poseOwners.set(
            state,
            parts.find(
              (candidate) =>
                candidate.primaryGrip &&
                candidate.sourceLayer === part.sourceLayer &&
                characterCatalog.layouts[candidate.sheet.layout]?.bodyPoses?.[state],
            ) ?? part,
          );
      }
  for (const [animation, part] of poseOwners)
    durations[animation] = Math.max(
      ...characterCatalog.layouts[part.sheet.layout]!.bodyPoses![animation]!.frames.map(
        (frames) => frames.length * CHARACTER_ATTACK_FRAME_MS,
      ),
    );
  let state: CharacterAnimationName = "idle",
    direction: CharacterDirection = 2,
    startedAt = 0,
    disposed = false;
  // One actor-wide phase keeps its layers together; independent cycles avoid synchronized crowds.
  let idlePhase = Math.random();
  let idleDuration = 1600 + Math.random() * 2000;
  const frameDuration = (animation: CharacterAnimationName) => {
    const durations = parts.flatMap((part) => {
      if (part.handed && !heldFor(animation).has(part.sourceLayer)) return [];
      const layout = characterCatalog.layouts[part.sheet.layout];
      return layout?.clips[animation]
        ? [characterFrameDuration(animation, layout)]
        : [];
    });
    return durations.length
      ? Math.min(...durations)
      : characterFrameDuration(animation);
  };
  const idleFrames = (animation: CharacterAnimationName) =>
    Math.max(
      1,
      ...parts.flatMap((part) =>
        part.handed && !heldFor(animation).has(part.sourceLayer)
          ? []
          : (characterCatalog.layouts[part.sheet.layout]?.clips[animation] ?? []).map(
              (frames) => frames.length,
            ),
      ),
    );
  let paintedState: CharacterAnimationName | undefined,
    paintedDirection: CharacterDirection | undefined;
  let paintedStep = -1,
    paintedReducedMotion = false;
  const sheetScopes = new Map<(typeof layers)[number], GameRenderer>();
  const layerListeners = new Set<() => void>();
  let loading: Promise<void> | undefined;
  let loadedKey = "";
  const failed = new Set<string>();
  const selections = new Map<CharacterAnimationName, typeof layers>();
  /** Select the same authored sheets paint uses, including equipment-driven body poses. */
  const sheetsFor = (animation: CharacterAnimationName) => {
    const cached = selections.get(animation);
    if (cached) return cached;
    const owner = poseOwners.get(animation);
    const pose =
      owner && characterCatalog.layouts[owner.sheet.layout]!.bodyPoses![animation];
    const grip = gripOwners.get(animation);
    const selected = layers.filter((entry) => {
      const primary =
        !!grip &&
        entry.sourceLayer === grip.sourceLayer &&
        !!entry.sourceLayer.mirror &&
        entry.handed;
      if (
        (entry.handed && !heldFor(animation).has(entry.sourceLayer)) ||
        entry.primaryGrip !== primary
      )
        return false;
      const custom =
        characterCatalog.layouts[entry.sheet.layout]?.bodyPoses?.[animation];
      const sampled = pose && !custom ? pose.animation : animation;
      return (
        !entry.authored.has(sampled) ||
        !!characterCatalog.layouts[entry.sheet.layout]?.clips[sampled]
      );
    });
    selections.set(animation, selected);
    return selected;
  };
  const sampleIdle = (animation: CharacterAnimationName) =>
    animation === "idle" || animation === "combat"
      ? animation === "combat" && hasCombatIdle
        ? "combat"
        : hasIdle
          ? "idle"
          : "stand"
      : animation;
  const keyFor = (selected: typeof layers) =>
    selected.map((entry) => layers.indexOf(entry)).join(",");
  /** Keep one complete pose available while its successor loads, then retire unused sheets. */
  const loadSheets = async (selected: typeof layers, key: string) => {
    const acquired = new Map<(typeof layers)[number], GameRenderer>();
    try {
      const results = await Promise.allSettled(
        selected.map(async (entry) => {
          if (sheetScopes.has(entry)) return;
          const scope = mode === "combat" ? createRenderScope(game) : game;
          acquired.set(entry, scope);
          const lease = entry.sheet.fourTone
            ? acquireCharacterAtlas(entry.sheet)
            : null;
          if (lease) scope.own(lease.release);
          const { texture, depthTexture } = lease
            ? await lease.resource
            : await Promise.all([
                scope.assets.texture(entry.sheet.image, 0, "nearest"),
                entry.sheet.depth
                  ? scope.assets.texture(entry.sheet.depth, 0, "nearest")
                  : null,
              ]).then(([texture, depthTexture]) => ({ texture, depthTexture }));
          if (scope.isDisposed())
            throw new DOMException("Character cancelled", "AbortError");
          if (
            depthTexture &&
            (texture.source.pixelWidth !== depthTexture.source.pixelWidth ||
              texture.source.pixelHeight !== depthTexture.source.pixelHeight)
          )
            throw new Error("Character colour and depth dimensions must match");
          return {
            entry,
            texture,
            depthTexture,
            pixels: needsPixels ? characterPixels(texture) : undefined,
            depth: depthTexture ? characterPixels(depthTexture) : undefined,
          };
        }),
      );
      const failure = results.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
      if (game.isDisposed())
        throw new DOMException("Character cancelled", "AbortError");
      // Cached paints and shadow materials must let go before their source leases retire.
      paints.clear();
      rasterize = undefined;
      paintedState = undefined;
      for (const entry of layers) {
        entry.child.texture = Texture.EMPTY;
        entry.child.visible = false;
        if (!selected.includes(entry)) {
          entry.texture = Texture.EMPTY;
          entry.depthTexture = null;
          entry.pixels = entry.depth = undefined;
        }
      }
      for (const result of results)
        if (result.status === "fulfilled" && result.value) {
          const { entry, ...resource } = result.value;
          Object.assign(entry, resource);
        }
      for (const [entry, scope] of acquired) sheetScopes.set(entry, scope);
      acquired.clear();
      loadedKey = key;
      const retiring: GameRenderer[] = [];
      for (const [entry, scope] of sheetScopes)
        if (!selected.includes(entry)) {
          sheetScopes.delete(entry);
          retiring.push(scope);
        }
      for (const notify of layerListeners) notify();
      for (const scope of retiring) scope.dispose();
      if (mode === "combat") game.invalidate();
    } finally {
      if (mode === "combat") for (const scope of acquired.values()) scope.dispose();
    }
  };
  /** Starts a pose's artwork request; action clocks wait for its complete outfit. */
  const readyFor = (animation: CharacterAnimationName) => {
    if (mode !== "combat") return true;
    const selected = sheetsFor(sampleIdle(animation));
    const key = keyFor(selected);
    if (loadedKey === key || failed.has(key)) return true;
    if (!loading) {
      loading = loadSheets(selected, key)
        .catch((error: unknown) => {
          if (!game.isDisposed()) {
            failed.add(key);
            console.warn(
              "Character pose unavailable; retaining its visible pose",
              error,
            );
          }
        })
        .finally(() => {
          loading = undefined;
          game.invalidate();
        });
    }
    return false;
  };
  const initialSheets = mode === "combat" ? sheetsFor(sampleIdle("idle")) : layers;
  await loadSheets(initialSheets, keyFor(initialSheets));
  /**
   * Restart retriggers the same animation for a new cue; elapsed time comes from the scene clock.
   * Returns whether the figure's pose or composited frame changed.
   */
  const render = (
    frame: GameFrame,
    nextState: CharacterAnimationName = "idle",
    nextDirection: CharacterDirection = direction,
    restart = false,
    rate = 1,
    poseElapsed?: number,
  ) => {
    if (disposed) return false;
    if (state !== nextState || restart) {
      state = nextState;
      startedAt = frame.now;
    }
    direction = nextDirection;
    const idling = state === "idle" || state === "combat";
    if (idling && !frame.reducedMotion) {
      idlePhase += (Math.max(0, frame.delta) * 1000) / idleDuration;
      if (idlePhase >= 1) {
        idlePhase %= 1;
        idleDuration = 1600 + Math.random() * 2000;
      }
    }
    // Outfits without compatible idle artwork keep their neutral pose and planted feet.
    const sampleState = idling
      ? state === "combat" && hasCombatIdle
        ? "combat"
        : hasIdle
          ? "idle"
          : "stand"
      : state;
    if (!readyFor(sampleState) || failed.has(keyFor(sheetsFor(sampleState))))
      return false;
    const elapsed =
      poseElapsed ??
      (idling
        ? frame.reducedMotion
          ? 0
          : idlePhase * idleFrames(sampleState) * frameDuration(sampleState)
        : (frame.now - startedAt) * rate);
    const sampleStep = frame.reducedMotion
      ? 0
      : Math.floor(Math.max(0, elapsed) / frameDuration(sampleState));
    if (
      paintedState === sampleState &&
      paintedDirection === direction &&
      paintedStep === sampleStep &&
      paintedReducedMotion === frame.reducedMotion
    )
      return present();
    paintedState = sampleState;
    paintedDirection = direction;
    paintedStep = sampleStep;
    paintedReducedMotion = frame.reducedMotion;
    // A pose holds every layer until its authored boundary; movement still updates the actor root each frame.
    // A custom weapon drives the body timeline while retaining its own authored columns.
    const poseOwner = poseOwners.get(sampleState);
    const pose =
      poseOwner &&
      characterCatalog.layouts[poseOwner.sheet.layout]!.bodyPoses![sampleState]!;
    const step = frame.reducedMotion
      ? 0
      : Math.floor(Math.max(0, elapsed) / CHARACTER_ATTACK_FRAME_MS);
    // Without a body pose every layer samples its own clip at the pose's step.
    const paintKey = `${sampleState}:${direction}:${sampleStep}:${pose ? step : ""}:${Number(frame.reducedMotion)}`;
    let painted = paints.get(paintKey);
    if (!painted) {
      painted = paint(sampleState, direction, elapsed, step, frame.reducedMotion);
      paints.set(paintKey, painted);
      // Unusual mixed clip lengths and long-running scenes must not retain an unbounded pose history.
      if (paints.size > 256) paints.delete(paints.keys().next().value!);
    }
    for (const [index, entry] of layers.entries()) {
      const texture = painted.textures[index];
      entry.child.visible = !!texture;
      if (texture && entry.child.texture !== texture) entry.child.texture = texture;
      entry.child.scale.x =
        (painted.mirrors[index] ? -1 : 1) /
        (characterCatalog.layouts[entry.sheet.layout]?.pixelsPerUnit ?? 64);
      const origin = painted.offsets[index];
      if (origin) entry.child.position.set(origin.x, origin.y);
    }
    poseKey = painted.key;
    const sampledLayers = painted.depthLayers;
    rasterize = depthComposition
      ? () =>
          composeCharacterPixels(
            sampledLayers,
            composites!.cellSize,
            composites!.pixelsPerUnit,
          )
      : undefined;
    present();
    return true;
  };
  /** Layer frames of one sampled pose, and its composite key. */
  const paint = (
    sampleState: CharacterAnimationName,
    direction: CharacterDirection,
    elapsed: number,
    step: number,
    reducedMotion: boolean,
  ) => {
    const poseOwner = poseOwners.get(sampleState);
    const pose =
      poseOwner &&
      characterCatalog.layouts[poseOwner.sheet.layout]!.bodyPoses![sampleState]!;
    // A bow/crossbow needs both hands. Other carried items leave the pose until its clip ends.
    const gripOwner = gripOwners.get(sampleState);
    const twoHanded = !!gripOwner;
    const opposite = characterOppositeFacing(direction);
    const poseDirection = poseOwner?.layer.mirror && !twoHanded ? opposite : direction;
    const poseLayout = poseOwner && characterCatalog.layouts[poseOwner.sheet.layout];
    const poseRow =
      poseLayout?.facings?.[poseDirection]?.row ??
      (poseDirection === 4 ? 1 : poseDirection === 5 ? 3 : poseDirection);
    const poses = pose?.frames[poseRow];
    const poseStep = poses?.[Math.min(step, poses.length - 1)];
    const textures: (Texture | null)[] = [];
    const mirrors: boolean[] = [];
    const offsets: { x: number; y: number }[] = [];
    const depthLayers: CharacterDepthLayer[] = [];
    // Layer textures and mirroring identify a frame; identical outfits share its composite.
    let key = "";
    for (const entry of layers) {
      const ownsPose = entry.sourceLayer === gripOwner?.sourceLayer;
      const usePrimary =
        twoHanded && ownsPose && !!entry.sourceLayer.mirror && entry.handed;
      if (
        (entry.handed && !heldFor(sampleState).has(entry.sourceLayer)) ||
        entry.primaryGrip !== usePrimary
      ) {
        textures.push(null);
        mirrors.push(false);
        offsets.push({ x: 0, y: 0 });
        continue;
      }
      const mirror = twoHanded && ownsPose ? false : !!entry.layer.mirror;
      const facing = mirror ? opposite : direction;
      const customPose =
        characterCatalog.layouts[entry.sheet.layout]?.bodyPoses?.[sampleState];
      const usesBodyPose = pose && !customPose;
      const animation = usesBodyPose ? pose.animation : sampleState;
      if (
        entry.authored.has(animation) &&
        !characterCatalog.layouts[entry.sheet.layout]?.clips[animation]
      ) {
        textures.push(null);
        mirrors.push(false);
        offsets.push({ x: 0, y: 0 });
        continue;
      }
      const layout = characterCatalog.layouts[entry.sheet.layout];
      const row =
        layout?.facings?.[facing]?.row ??
        (facing === 4 ? 1 : facing === 5 ? 3 : facing);
      const customFrames = customPose?.frames[row];
      const customStep = customFrames && Math.min(step, customFrames.length - 1);
      // Paired weapons retain their timing when compatible, otherwise match the shared body pose.
      const weaponStep =
        customFrames && customStep !== undefined
          ? customFrames[customStep] === poseStep
            ? customStep
            : customFrames.indexOf(poseStep ?? 0)
          : undefined;
      // Flipping an off-hand pose reverses its horizontal facing, so sample the opposite row first.
      const sample = characterFrame(
        characterCatalog,
        entry.sheet,
        animation,
        facing,
        weaponStep !== undefined
          ? Math.max(0, weaponStep) * CHARACTER_ATTACK_FRAME_MS
          : usesBodyPose
            ? (poseStep ?? 0) * CHARACTER_ATTACK_FRAME_MS
            : elapsed,
        usesBodyPose || customPose ? false : reducedMotion,
      );
      const texture =
        sample && entry.texture !== Texture.EMPTY
          ? sharedFrameTexture(
              entry.texture.source,
              sample,
              { width: sample.size, height: sample.size },
              sample.trim,
            )
          : null;
      textures.push(texture);
      const mirrored = mirror !== !!sample?.mirror;
      mirrors.push(mirrored);
      const origin = sample
        ? characterFrameOffset(sample, layout?.pixelsPerUnit ?? 64, mirrored)
        : { x: 0, y: 0 };
      offsets.push(origin);
      const standardZ =
        hasStandardLayers && entry.depth
          ? standardCharacterZ(
              characterCatalog.designs[entry.layer.profile]!,
              entry.sheet.component,
            )
          : undefined;
      if (sample && entry.pixels)
        depthLayers.push({
          pixels: entry.pixels,
          depth: entry.depth,
          width: entry.texture.source.pixelWidth,
          height: entry.texture.source.pixelHeight,
          pixelsPerUnit: layout?.pixelsPerUnit ?? 64,
          mirror: mirrored,
          z: entry.sheet.z,
          ...(standardZ === undefined ? {} : { standardZ }),
          ...(entry.sheet.fourTone && !entry.sheet.fourTone.original
            ? { fourTone: true }
            : {}),
          ...(entry.sheet.intensityTint && !entry.sheet.fourTone
            ? { intensityTint: entry.sheet.intensityTint }
            : {}),
          ...(entry.bodyRegions ? { bodyRegions: entry.bodyRegions } : {}),
          frame: sample,
        });
      if (texture)
        key += `${texture.uid}${mirrored ? "m" : ""}:${entry.depthTexture?.source.uid ?? ""}:${entry.sheet.z}:${layout?.pixelsPerUnit ?? 64}:${origin.x}:${origin.y}:${entry.bodyRegions ? [...entry.bodyRegions].join(".") : "-"}:${entry.sheet.intensityTint?.join("/") ?? "-"}${standardZ === undefined ? "" : `:s${standardZ}`},`;
    }
    return { textures, mirrors, offsets, depthLayers, key };
  };
  render({ now: 0, delta: 0, reducedMotion: true });
  game.own(() => {
    disposed = true;
    layerListeners.clear();
    paints.clear();
    rasterize = undefined;
    if (mode === "combat") for (const scope of sheetScopes.values()) scope.dispose();
    sheetScopes.clear();
    if (shown) composites?.release(shown);
    if (awaited) composites?.release(awaited);
    shown = awaited = null;
    if (rig !== sprite && !rig.destroyed)
      rig.destroy({ children: true, texture: false, textureSource: false });
    if (!sprite.destroyed)
      sprite.destroy({ children: true, texture: false, textureSource: false });
  });
  return {
    sprite,
    render,
    durations,
    readyFor,
    /** Rebind physical materials when the active native sheets change. */
    subscribeLayers: (listener: () => void) => {
      layerListeners.add(listener);
      listener();
      return () => {
        layerListeners.delete(listener);
      };
    },
    hasHeadgear: appearance.layers.some(
      (layer) => characterCatalog.designs[layer.profile]?.category === "headgear",
    ),
    get layers() {
      return layers
        .filter((entry) => sheetScopes.has(entry))
        .map(({ child, sheet, texture }) => ({
          sprite: child,
          image: sheet.image,
          texture,
        }));
    },
  };
};

export type LayeredCharacter = Awaited<ReturnType<typeof createLayeredCharacter>>;

const decodedCharacterPixels = new WeakMap<Texture["source"], Uint8Array>();
/** Atlas views share one decoded buffer, which leaves memory with the leased source. */
const characterPixels = (texture: Texture) => {
  let pixels = decodedCharacterPixels.get(texture.source);
  if (!pixels) {
    const resource = texture.source.resource;
    // Compositing reads these buffers without changing them; typed atlases need no second RGBA copy.
    pixels =
      resource instanceof Uint8Array &&
      resource.length === texture.source.pixelWidth * texture.source.pixelHeight * 4
        ? resource
        : readTexturePixels(
            texture,
            texture.source.pixelWidth,
            texture.source.pixelHeight,
          );
    decodedCharacterPixels.set(texture.source, pixels);
  }
  return pixels;
};

// The authored role order also underlies the PNG editor's default foreground z of 140.
const standardCharacterLayers: Readonly<Record<string, number>> = {
  body: 10,
  feet: 15,
  sandals: 15,
  legs: 20,
  pants: 20,
  shirt: 35,
  head: 100,
  scar: 106,
  tattoo: 106,
  beard: 110,
  hair: 120,
  headgear: 130,
  bandana: 130,
};

/** Translate native component roles only when a standard PNG needs a relative placement. */
const standardCharacterZ = (
  design: CharacterCatalog["designs"][string],
  component?: string,
) => {
  const componentZ = component ? standardCharacterLayers[component] : undefined;
  const categoryZ = standardCharacterLayers[design.category];
  if (componentZ !== undefined) return componentZ;
  if (categoryZ !== undefined) return categoryZ;
  const slots = design.replacementSlots.flatMap(
    (slot) => standardCharacterLayers[slot] ?? [],
  );
  return slots.length ? Math.max(...slots) : 140;
};
