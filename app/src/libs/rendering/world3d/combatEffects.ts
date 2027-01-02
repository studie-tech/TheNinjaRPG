import type { Grid } from "honeycomb-grid";
import type { Camera, Ray } from "three";
import { Group, Vector3 } from "three";
import { isCombatSfx } from "@/libs/combat/constants";
import { projectileTravelMs } from "@/libs/combat/projectiles";
import type { GroundEffect, UserEffect } from "@/libs/combat/types";
import type { TerrainHex } from "@/libs/hexgrid";
import {
  STILL_EFFECT_MARKER,
  stillEffectMarkerScale,
} from "@/libs/rendering/animation";
import {
  type CombatEffectSnapshot,
  planCombatEffects,
} from "@/libs/rendering/combatEffectPlan";
import { type CombatArt, resolveCombatArt } from "@/libs/rendering/world3d/combatArt";
import { createCombatArts } from "@/libs/rendering/world3d/combatArts";
import { createWorldCombatMeters } from "@/libs/rendering/world3d/combatMeters";
import { createWorldEffectClip } from "@/libs/rendering/world3d/effectClip";
import { createWorldEffectDecal } from "@/libs/rendering/world3d/effectDecal";
import { createWorldEffectSprites } from "@/libs/rendering/world3d/effectSprites";
import {
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import type { BarrierTagType } from "@/validators/combat";
import { type CombatGroundTile, createCombatGround } from "./combatGround";
import { combatGroundStyle } from "./combatGroundStyle";

const HEX_DEPTH = Math.sqrt(3) * WORLD_HEX_RADIUS;
const PROJECTILE_OFFSET = new Vector3(0, 1.6, 0);

/** Present authoritative effect identities on physical terrain, retaining cast audio and projectile arrival clocks. */
export const createWorldCombatEffects = (options: {
  grid: Grid<TerrainHex>;
  signal: AbortSignal;
  invalidate: () => void;
  onError: (error: unknown) => void;
  play: (url: string, volume: number) => void;
  /** Attached overlays follow the fighter's presented motion rather than jumping to the next logical tile. */
  position: (userId: string) => Vector3 | undefined;
  /** World position of the weapon at release, sampled after the fighter pose. */
  projectileOrigin?: (userId: string) => Vector3 | undefined;
}) => {
  options.signal.throwIfAborted();
  const container = new Group(),
    sprites = createWorldEffectSprites(),
    arts = createCombatArts(),
    fields = createCombatGround(),
    meters = createWorldCombatMeters(),
    records = new Map<string, EffectRecord>(),
    volleys = new Map<string, EffectRecord[]>(),
    cameraRight = new Vector3(),
    screenFrom = new Vector3(),
    screenTo = new Vector3(),
    presented = new Vector3();
  const barriers: NonNullable<EffectRecord["meter"]>[] = [];
  container.add(sprites.container, meters.container, arts.container, fields.container);
  let snapshot: CombatEffectSnapshot | undefined,
    assets = new Map<string, CombatEffectSnapshot["assets"][number]>(),
    queued: { url: string; volume: number }[] = [],
    flushAt: number | null = null,
    wasMoving = false,
    playing = false,
    loopFrameRate = 0,
    disposed = false;
  const point = (tile: TerrainHex) => {
    const at = worldGroundPoint(tile, tile.width);
    return new Vector3(at.x, worldGroundHeight(tile), at.z);
  };
  const release = (record: EffectRecord) => {
    record.controller.abort();
    record.root.removeFromParent();
    record.ground.removeFromParent();
    meters.remove(record.effect.id);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const record of records.values()) release(record);
    records.clear();
    volleys.clear();
    sprites.dispose();
    arts.dispose();
    fields.dispose();
    meters.dispose();
    queued = [];
    flushAt = null;
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const sound = (id: string, moving: boolean) => {
    if (!isCombatSfx(id)) return;
    const asset = assets.get(id);
    if (!asset?.url || !snapshot?.sound) return;
    if (moving) queued.push({ url: asset.url, volume: snapshot.volume });
    else options.play(asset.url, snapshot.volume);
  };
  const sync = (next: CombatEffectSnapshot, initial = false) => {
    if (disposed) return Promise.resolve();
    if (initial || !next.sound) {
      queued = [];
      flushAt = null;
    }
    snapshot = next;
    const plan = planCombatEffects(next, options.grid, worldGroundHeight);
    assets = plan.assets;
    for (const [id, record] of records)
      if (!plan.live.has(id)) {
        release(record);
        records.delete(id);
      } else {
        record.displayed = false;
        record.root.visible = record.ground.visible = false;
      }
    volleys.clear();
    const pending: Promise<void>[] = [];
    const cells: CombatGroundTile[] = [];
    for (const { effect, tile } of plan.displayed) {
      if (
        !effect.staticAssetPath &&
        !effect.staticAnimation &&
        !effect.appearAnimation &&
        !effect.projectileAnimation &&
        !effect.disappearAnimation &&
        !effect.appearSfx &&
        !effect.disappearSfx
      )
        continue;
      const caster = effect.projectileOnly
        ? next.battle.usersState.find((user) => user.userId === effect.creatorId)
        : undefined;
      const cast = effect.projectileOnly
        ? JSON.stringify([
            next.battle.id,
            effect.creatorId,
            caster?.spriteAction?.id,
            effect.soundOrigin?.actionId ?? effect.actionId,
            effect.soundOrigin?.createdRound ?? effect.createdRound,
          ])
        : undefined;
      const staticAsset = plan.assets.get(effect.staticAssetPath ?? "");
      // Held barricades can occupy the loop slot without separate ground artwork.
      const held =
        !staticAsset && effect.staticAnimation
          ? plan.assets.get(effect.staticAnimation)?.name
          : undefined;
      const name =
        staticAsset?.name ??
        (held && /gunwale barrier \(held\)/i.test(held) ? held : undefined);
      const style =
        !effect.projectileOnly && name ? combatGroundStyle(name) : undefined;
      const depleted = effect.power !== undefined && effect.power <= 0;
      if (style && !depleted)
        cells.push({
          id: effect.id,
          style,
          tile,
          outerEdges: plan.boundaries.get(effect.id),
          opacity: effect.groundOpacity,
          feather: effect.groundFeather,
        });
      // Surface-only tiles have no independent clock, audio queue or meter to maintain.
      if (
        style &&
        effect.type !== "barrier" &&
        !effect.staticAnimation &&
        !effect.appearAnimation &&
        !effect.appearSfx &&
        !effect.disappearSfx
      )
        continue;
      let record = records.get(effect.id);
      if (record && record.volley?.cast !== cast) {
        release(record);
        records.delete(effect.id);
        record = undefined;
      }
      if (!record) {
        const root = new Group(),
          ground = new Group(),
          controller = new AbortController();
        root.visible = ground.visible = false;
        record = {
          root,
          ground,
          controller,
          effect,
          tile,
          clips: [],
          ready: false,
          failed: false,
          displayed: true,
          depleted: false,
          startedAt: null,
          suppressArrival: initial,
          events:
            !initial && !effect.projectileOnly && next.sound && effect.appearSfx
              ? [
                  plan.soundEvent(
                    effect,
                    effect.appearSfx,
                    effect.soundOrigin?.phase ?? "appear",
                  ),
                ]
              : [],
        };
        records.set(effect.id, record);
        const current = record,
          origin = point(tile),
          signal = controller.signal;
        const surface = effect.groundStyle === "SURFACE";
        const addClip = async (id: string | undefined, loop: boolean) => {
          const asset = plan.assets.get(id ?? "");
          // Some effects store the built-in cue name directly instead of an asset ID.
          const name = asset?.name ?? (id === "hit" || id === "smoke" ? id : undefined);
          if (name) {
            if (name === "Blank Animation") return;
            const art = resolveCombatArt(name, effect.animationScale);
            if (art) {
              // The native warning already carries its own pulsing rim and glints.
              if (
                loop &&
                art.family === "field" &&
                (style === "heavy" || style === "safe" || style === "bind")
              )
                return;
              if (loop) current.loop = art;
              else current.impact = art;
              return;
            }
          }
          if (!asset) return;
          const size = HEX_DEPTH * (effect.animationScale ?? 1);
          const clip = await createWorldEffectClip(sprites, asset, {
            size,
            loop,
            signal,
          });
          if (!loop && current.suppressArrival) {
            clip.dispose();
            return;
          }
          clip.sprite.userData.effectId = effect.id;
          clip.sprite.priority = loop ? 2 : 1;
          if (surface) {
            clip.sprite.renderOrder = 6;
            clip.sprite.billboard = false;
            clip.sprite.rotation.x = -Math.PI / 2;
            clip.sprite.position.y = 0.035;
            clip.sprite.opacity = effect.groundOpacity ?? 1;
            current.ground.add(clip.sprite);
          } else {
            // The quad's lower edge stays above the ground instead of slicing through its artwork.
            clip.sprite.position.y =
              size / 2 - HEX_DEPTH * (effect.animationOffsetY ?? 0);
            root.add(clip.sprite);
          }
          current.clips.push({
            ...clip,
            badge: !surface,
            scale: clip.sprite.scale.clone(),
            position: clip.sprite.position.clone(),
            opacity: clip.sprite.opacity,
          });
        };
        const loads: Promise<unknown>[] = [];

        if (effect.projectileOnly) {
          const from =
            caster &&
            options.grid.getHex({ col: caster.longitude, row: caster.latitude });
          const asset = plan.assets.get(effect.projectileAnimation ?? "");
          if (caster && from && asset)
            loads.push(
              (async () => {
                const art = asset.name
                  ? resolveCombatArt(
                      asset.name,
                      effect.projectileScale,
                      true,
                      effect.soundOrigin?.actionId ?? effect.actionId,
                    )
                  : undefined;
                const clip = art
                  ? undefined
                  : await createWorldEffectClip(sprites, asset, {
                      size: HEX_DEPTH * 0.65 * (effect.projectileScale ?? 1),
                      loop: true,
                      fitContent: true,
                      signal,
                    });
                if (clip) {
                  clip.sprite.userData.effectId = effect.id;
                  root.add(clip.sprite);
                }
                current.projectile = {
                  art,
                  clip,
                  from: point(from).add(PROJECTILE_OFFSET),
                  to: origin.clone().add(PROJECTILE_OFFSET),
                  duration: projectileTravelMs(caster, {
                    longitude: tile.col,
                    latitude: tile.row,
                  }),
                };
              })(),
            );
        } else {
          if (staticAsset && !style)
            loads.push(
              (async () => {
                if (
                  effect.groundStyle === "SURFACE" ||
                  effect.groundStyle === "DECAL"
                ) {
                  const decal = await createWorldEffectDecal(
                    sprites,
                    staticAsset.image,
                    tile,
                    {
                      opacity: effect.groundOpacity ?? 1,
                      feather: effect.groundFeather ?? 0,
                      outerEdges: plan.boundaries.get(effect.id),
                      signal,
                    },
                  );
                  decal.sprite.position.sub(origin);
                  decal.sprite.userData.effectId = effect.id;
                  current.ground.add(decal.sprite);
                  current.decal = decal;
                  if (current.outerEdges) decal.setOuterEdges(current.outerEdges);
                } else {
                  const clip = await createWorldEffectClip(
                    sprites,
                    { ...staticAsset, frames: 1 },
                    { size: HEX_DEPTH, loop: true, fitContent: true, signal },
                  );
                  clip.sprite.position.y = clip.sprite.scale.y / 2;
                  clip.sprite.userData.effectId = effect.id;
                  root.add(clip.sprite);
                  current.clips.push({
                    ...clip,
                    badge: false,
                    scale: clip.sprite.scale.clone(),
                    position: clip.sprite.position.clone(),
                    opacity: clip.sprite.opacity,
                  });
                }
              })(),
            );
          if (!initial) loads.push(addClip(effect.appearAnimation, false));
          if (effect.staticAnimation && !(held && style))
            loads.push(addClip(effect.staticAnimation, true));
        }
        pending.push(
          Promise.allSettled(loads).then((results) => {
            if (signal.aborted) return;
            for (const result of results)
              if (result.status === "rejected") {
                current.failed = true;
                options.onError(result.reason);
              }
            // Native fields and particles need no sprite transforms in the scene graph.
            if (root.children.length) sprites.container.add(root);
            if (ground.children.length) sprites.container.add(ground);
            current.ready = true;
            options.invalidate();
          }),
        );
      }
      if (cast) {
        const members = volleys.get(cast);
        if (members) members.push(record);
        else volleys.set(cast, [record]);
      }
      if (initial) {
        record.suppressArrival = true;
        record.impact = undefined;
        record.events.length = 0;
        record.clips = record.clips.filter((clip) => {
          if (clip.loop) return true;
          clip.dispose();
          return false;
        });
      }

      if (depleted && !record.depleted && !initial && next.sound && effect.disappearSfx)
        record.events.push(plan.soundEvent(effect, effect.disappearSfx, "disappear"));
      record.depleted = depleted;
      record.displayed = true;
      record.effect = effect;
      record.tile = tile;
      record.outerEdges = plan.boundaries.get(effect.id);
      if (record.outerEdges) record.decal?.setOuterEdges(record.outerEdges);
      record.ground.position.copy(point(tile));
      record.root.position.copy(record.ground.position);
    }
    fields.sync(cells);
    // Only a retained effect can carry a launch across a refresh. A later
    // occurrence of the same action gets a fresh clock.
    for (const [cast, members] of volleys) {
      const volley = members.find((record) => record.volley)?.volley ?? {
        cast,
        startedAt: null,
        duration: 0,
      };
      for (const record of members) record.volley = volley;
    }
    return Promise.all(pending).then(() => {});
  };
  return {
    container,
    sync,
    dispose,
    /** Advance only the renderer clock; authoritative battle transitions remain in shared combat playback. */
    animate: (input: {
      now: number;
      reducedMotion: boolean;
      moving: boolean;
      hoveredId: string | null;
      camera: Camera;
      pixelsPerMetre: number;
    }) => {
      if (disposed) return;
      const { now, reducedMotion, moving, hoveredId, camera } = input;
      if (wasMoving && !moving && queued.length) flushAt = now + 50;
      wasMoving = moving;
      playing = false;
      loopFrameRate = 0;
      if (flushAt !== null && now >= flushAt && !moving) {
        flushAt = null;
        const sounds = queued;
        queued = [];
        if (snapshot?.sound)
          for (const sound of sounds) options.play(sound.url, sound.volume);
      }
      camera.updateWorldMatrix(true, false);
      cameraRight.setFromMatrixColumn(camera.matrixWorld, 0);
      barriers.length = 0;
      arts.begin();
      fields.animate(now, reducedMotion);
      // Playback applies one health change for the cast. Let every loaded
      // projectile reach its own endpoint on that frame, even after cold loads.
      for (const members of volleys.values()) {
        const first = members[0];
        const volley = first?.volley;
        if (!first || !volley || volley.startedAt !== null) continue;
        if (volley.origin === undefined)
          volley.origin =
            options.projectileOrigin?.(first.effect.creatorId)?.clone() ??
            options.position(first.effect.creatorId)?.clone().add(PROJECTILE_OFFSET) ??
            null;
        if (!members.every((record) => record.ready)) continue;
        for (const record of members)
          volley.duration = Math.max(volley.duration, record.projectile?.duration ?? 0);
        if (volley.duration > 0) volley.startedAt = now;
      }
      for (const [id, record] of records) {
        if (!record.ready || record.volley?.startedAt === null) continue;
        record.startedAt ??= record.volley?.startedAt ?? now;
        const { root, ground } = record;
        const attached =
          "targetId" in record.effect && options.position(record.effect.targetId);
        root.position.copy(attached || ground.position);
        for (const event of record.events) {
          if (event.emitted.has(event.key)) continue;
          event.emitted.add(event.key);
          sound(event.id, moving);
        }
        record.events.length = 0;
        root.visible = ground.visible = record.displayed && !record.depleted;
        if (record.projectile && record.volley) {
          const { clip, art, to } = record.projectile;
          const from = record.volley.origin ?? record.projectile.from;
          const duration = record.volley.duration;
          const elapsed = now - record.startedAt,
            progress = reducedMotion ? 1 : Math.max(0, Math.min(1, elapsed / duration));
          if (art && root.visible && progress < 1) {
            arts.draw(camera, art, progress, from, to, "flight");
            playing = true;
          }
          if (clip) {
            clip.renderAt(elapsed, reducedMotion);
            clip.sprite.position.copy(
              presented.copy(from).lerp(to, progress).sub(root.position),
            );
            screenFrom.copy(from).project(camera);
            screenTo.copy(to).project(camera);
            const projection = camera.projectionMatrix.elements;
            const aspect = Math.abs((projection[5] ?? 1) / (projection[0] || 1));
            clip.sprite.angle = Math.atan2(
              screenTo.y - screenFrom.y,
              (screenTo.x - screenFrom.x) * aspect,
            );
            clip.sprite.visible = progress < 1 && !reducedMotion;
            if (root.visible && clip.sprite.visible) playing = true;
          }
        }
        if (record.impact || record.loop) {
          const elapsed = (now - record.startedAt) / 1000;
          const surface = record.effect.groundStyle === "SURFACE";
          const at = surface ? ground.position : root.position;
          const opacity = surface ? record.effect.groundOpacity : 1;
          if (record.impact) {
            const release = record.effect.soundOrigin?.phase === "disappear";
            if (reducedMotion || elapsed >= (release ? 0.63 : 1.55))
              record.impact = undefined;
            else if (root.visible) {
              const from = options.position(record.effect.creatorId) ?? at;
              arts.draw(
                camera,
                record.impact,
                elapsed,
                from,
                at,
                release ? "release" : "impact",
                surface,
                opacity,
              );
              playing = true;
            }
          }
          if (record.loop && root.visible) {
            arts.draw(
              camera,
              record.loop,
              reducedMotion ? 0 : elapsed,
              at,
              at,
              "loop",
              surface,
              opacity,
            );
            if (!reducedMotion) loopFrameRate = Math.max(loopFrameRate, 20);
          }
        }
        let retained = 0;
        for (const clip of record.clips) {
          if (
            (reducedMotion && !clip.loop) ||
            clip.renderAt(now - (record.startedAt ?? now), reducedMotion).finished
          ) {
            clip.dispose();
            continue;
          }
          if (root.visible) {
            if (!clip.loop) playing = true;
            else if (!reducedMotion)
              loopFrameRate = Math.max(loopFrameRate, clip.frameRate);
          }
          if (clip.badge && clip.loop) {
            const shrink = reducedMotion
              ? stillEffectMarkerScale(record.effect.animationScale)
              : 1;
            clip.sprite.scale.copy(clip.scale).multiplyScalar(shrink);
            clip.sprite.opacity = reducedMotion
              ? clip.opacity * STILL_EFFECT_MARKER.alpha
              : clip.opacity;
            if (reducedMotion) {
              clip.sprite.position
                .copy(cameraRight)
                .multiplyScalar(WORLD_HEX_RADIUS * 2 * (STILL_EFFECT_MARKER.x - 0.5));
              clip.sprite.position.y += HEX_DEPTH * (1 - STILL_EFFECT_MARKER.y);
            } else clip.sprite.position.copy(clip.position);
          }
          record.clips[retained++] = clip;
        }
        record.clips.length = retained;
        if (record.effect.type === "barrier") {
          const barrier = record.effect as BarrierTagType;
          meters.set(id, {
            health: barrier.curHealth / Math.max(1, barrier.maxHealth),
          });
          record.meter ??= { id, head: new Vector3(), visible: false, show: false };
          const meter = record.meter;
          meter.head.copy(root.position);
          meter.head.y += HEX_DEPTH + 0.5;
          meter.visible = root.visible;
          meter.show = id === hoveredId;
          barriers.push(meter);
        }
      }
      meters.render(barriers, camera, input.pixelsPerMetre, 0, true);
      arts.flush();
      sprites.draw(camera);
    },
    barrierHit: fields.hit,
    hit: (ray: Ray) => {
      const node = sprites.hit(ray),
        id = node?.userData.effectId;
      const record = typeof id === "string" ? records.get(id) : undefined;
      if (record?.displayed && !record.depleted) return { id, tile: record.tile };
      // Procedural loops have no picking quad. Keep the barrier meter accessible.
      let nearest = Infinity,
        hit = null;
      for (const [id, entry] of records) {
        if (!entry.loop || !entry.displayed || entry.depleted) continue;
        presented.copy(entry.root.position);
        if (entry.effect.groundStyle !== "SURFACE") presented.y += entry.loop.scale;
        const distance = ray.origin.distanceToSquared(presented);
        if (
          distance < nearest &&
          ray.distanceSqToPoint(presented) < (1.2 * entry.loop.scale) ** 2
        ) {
          nearest = distance;
          hit = { id, tile: entry.tile };
        }
      }
      return hit;
    },
    /** Missing artwork settles flights, so an unavailable optional image cannot stall the battle. */
    projectilesArrived: (now: number) => {
      let flights = 0;
      for (const record of records.values()) {
        if (!record.volley || !record.displayed) continue;
        flights++;
        // A late addition to a running cast may catch up, never delay impact.
        const { startedAt, duration } = record.volley;
        if (startedAt === null) {
          if (!record.ready || record.projectile) return false;
        } else if (now - startedAt < duration) return false;
      }
      return flights > 0;
    },
    isPlaying: () => playing || flushAt !== null,
    clipFrameRate: () => loopFrameRate,
    get missingAssets() {
      return [...records.values()].filter((r) => r.failed).length;
    },
  };
};

type Clip = Awaited<ReturnType<typeof createWorldEffectClip>>;
type EffectRecord = {
  controller: AbortController;
  root: Group;
  ground: Group;
  effect: GroundEffect | UserEffect;
  tile: TerrainHex;
  clips: (Clip & {
    badge: boolean;
    scale: Vector3;
    position: Vector3;
    opacity: number;
  })[];
  ready: boolean;
  failed: boolean;
  displayed: boolean;
  depleted: boolean;
  suppressArrival: boolean;
  startedAt: number | null;
  volley?: {
    cast: string;
    origin?: Vector3 | null;
    startedAt: number | null;
    duration: number;
  };
  events: ReturnType<ReturnType<typeof planCombatEffects>["soundEvent"]>[];
  meter?: { id: string; head: Vector3; visible: boolean; show: boolean };
  outerEdges?: boolean[];
  decal?: Awaited<ReturnType<typeof createWorldEffectDecal>>;
  impact?: CombatArt;
  loop?: CombatArt;
  projectile?: {
    art?: CombatArt;
    clip?: Clip;
    from: Vector3;
    to: Vector3;
    duration: number;
  };
};
