import {
  type AnimationAction,
  AnimationMixer,
  type Bone,
  Box3,
  LoopOnce,
  type Object3D,
  SkinnedMesh,
  Vector3,
} from "three";
import {
  AMBIENT_FRAME_RATE,
  MAX_FRAME_RATE,
  renderingFrames,
} from "@/libs/rendering/frameLoop";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { characterModelYaw } from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { sampleCharacterEquipment } from "@/libs/rendering/world3d/characterEquipment";
import { sampleCharacterFlames } from "@/libs/rendering/world3d/characterFlames";
import { hasFittedBody } from "@/libs/rendering/world3d/characterRig";
import { sampleCharacterEyes } from "@/libs/rendering/world3d/characterShading";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import { canPlaySpriteAnimations } from "@/libs/visualEffects";
import type {
  CharacterModelDetail,
  CharacterModelProfile,
} from "@/validators/characterModel";
import type { CharacterPreviewInspection } from "@/validators/characterPlayground";
import type {
  CharacterAnimationName,
  CharacterDirection,
  SpriteAppearance,
} from "@/validators/characterSprites";

type PreviewActor = Pick<
  Awaited<ReturnType<typeof loadCharacterModelAppearance>>,
  "root" | "clip" | "skeleton" | "dispose"
> & {
  setProjection?: (pixels: number) => void;
  sampleGarment?: (time?: number, framing?: boolean) => void;
};

/** An on-demand portrait keeps the visible actor until its replacement has finished loading. */
export const createCharacterModelPreviewScene = async (options: {
  sources?: CharacterModelSources;
  getDrafts?: () => ReadonlyMap<string, CharacterModelProfile> | undefined;
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
}) => {
  const game = createWorldScene({ ...options, presentation: "portrait" });
  const measure = createWorldShadowBounds(true);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const effects = game.visualEffects;
  game.setShadows(effects.shadows);
  let inspection: CharacterPreviewInspection | undefined;
  let direction: CharacterDirection = 2;
  let shown:
    | {
        actor: PreviewActor;
        detail: CharacterModelDetail;
        mixer: AnimationMixer;
        action: AnimationAction;
        animation: CharacterAnimationName;
        direction: CharacterDirection;
        framing: Map<CharacterDirection, Box3>;
        head?: { joint: Bone; offset: number };
      }
    | undefined;
  type Selection = {
    appearance: SpriteAppearance;
    animation: CharacterAnimationName;
    focus: "body" | "head";
    detail: CharacterModelDetail;
  };
  let selection: Selection | undefined;
  let pending: AbortController | undefined;
  let last = 0,
    elapsed = 0;
  let disposed = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribeFrame: (() => void) | undefined,
    presentedAt = -Infinity,
    dirty = true;
  const headCenter = new Vector3(),
    headDelta = new Vector3();
  const paint = (now: number) => {
    if (disposed || !shown || !game.isActive()) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      return;
    }
    const rate =
      shown.animation === "idle" || shown.animation === "walk"
        ? AMBIENT_FRAME_RATE
        : MAX_FRAME_RATE;
    if (!dirty && now - presentedAt < renderingFrames.minimumInterval(rate)) return;
    dirty = false;
    const startedAt = performance.now();
    try {
      const canAnimate =
        canPlaySpriteAnimations(effects, motion.matches) && shown.animation !== "stand";
      const playing =
        canAnimate && (inspection ? inspection.playing : settleTimer === undefined);
      if (playing && last) elapsed += Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const time = inspection
        ? playing
          ? Math.max(0, now - (inspection.origin ?? 0)) / 1000
          : inspection.time
        : canAnimate
          ? elapsed
          : 0;
      const facing = inspection?.direction ?? direction;
      shown.actor.root.rotation.y = characterModelYaw(facing);
      if (!shown.head && shown.direction !== facing) {
        let bounds = shown.framing.get(facing);
        if (!bounds) {
          bounds = characterPreviewBounds(
            shown.actor,
            shown.mixer,
            shown.action,
            measure,
          );
          shown.framing.set(facing, bounds);
        }
        game.fit(bounds, new Vector3(0, 0.3, 5));
        shown.direction = facing;
      }
      // Inspection can sample backwards after a clamped fall reached its final pose.
      shown.action.paused = false;
      shown.mixer.setTime(time);
      shown.actor.sampleGarment?.(shown.action.time);
      sampleCharacterEquipment(shown.actor.root, shown.mixer, shown.actor.clip, time);
      sampleCharacterEyes(shown.actor.root, shown.animation, time);
      sampleCharacterFlames(
        shown.actor.root,
        time,
        shown.animation === "die" ? time / shown.actor.clip.duration : 0,
      );
      if (shown.head) {
        shown.actor.root.updateMatrixWorld(true);
        shown.head.joint.getWorldPosition(headCenter);
        headCenter.y += shown.head.offset;
        // Translate both ends of the portrait camera without refitting or resizing each pose.
        headDelta.copy(headCenter).sub(game.controls.target);
        game.camera.position.add(headDelta);
        game.controls.target.copy(headCenter);
      }
      game.renderNow({ now, startedAt, rate: playing ? rate : 0 });
      presentedAt = now;
      if (
        !(playing && (shown.animation !== "die" || time < shown.actor.clip.duration))
      ) {
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
      }
    } catch (error) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      options.onError(error);
    }
  };
  const invalidate = () => {
    if (disposed || !game.isActive()) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      return;
    }
    dirty = true;
    if (!unsubscribeFrame) {
      last = 0;
      unsubscribeFrame = renderingFrames.subscribe(paint);
    }
  };
  const releaseShown = () => {
    if (!shown) return;
    shown.mixer.stopAllAction();
    shown.mixer.uncacheRoot(shown.actor.root);
    shown.actor.dispose();
    shown = undefined;
  };
  // Keep the figure still while appearance edits or turns continue, then resume on demand.
  const holdMotion = () => {
    if (disposed) return;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = undefined;
      invalidate();
    }, 300);
    invalidate();
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(settleTimer);
    selection = undefined;
    pending?.abort();
    releaseShown();
    unsubscribeFrame?.();
    unsubscribeFrame = undefined;
    motion.removeEventListener("change", invalidate);
    document.removeEventListener("visibilitychange", invalidate);
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  motion.addEventListener("change", invalidate);
  document.addEventListener("visibilitychange", invalidate);
  options.signal.addEventListener("abort", dispose, { once: true });
  // Portraits use a 4:5 canvas. A head crop occupies 31.5% of standing
  // height, so size its mesh by the equivalent full-body projection.
  const projectedHeight = (focus: Selection["focus"]) =>
    (options.mount.clientWidth * 1.25 * game.modelPixelRatio) /
    (focus === "head" ? 0.315 : 1);
  const projectedDetail = (
    focus: Selection["focus"],
    previous?: CharacterModelDetail,
  ) => characterModelDetail(projectedHeight(focus), previous, game.detail.models);
  const load = async (target: Selection, changingDetail = false) => {
    const { appearance, animation, focus } = target;
    // Keep an initial show() promise alive if a new size or device limit
    // supersedes its network request while the media is being decoded.
    while (!disposed && selection === target) {
      const detail = target.detail;
      if (changingDetail && shown?.detail === detail) return;
      const controller = new AbortController();
      pending = controller;
      let candidate: PreviewActor | undefined;
      try {
        const profiles = options.getDrafts?.();
        let actor: PreviewActor | undefined;
        if (
          !profiles?.size &&
          animation !== "shoot" &&
          animation !== "crossbow" &&
          hasFittedBody(appearance)
        ) {
          try {
            const { loadFittedPortrait } = await import(
              "@/libs/rendering/world3d/fittedAppearance"
            );
            actor = await loadFittedPortrait(
              appearance,
              animation,
              detail,
              controller.signal,
              options.sources,
              invalidate,
            );
          } catch (error) {
            if (controller.signal.aborted) continue;
            reportRendererFailure(error, {
              surface: "character-preview",
              phase: "init",
            });
          }
        }
        actor ??= await loadCharacterModelAppearance(
          appearance,
          animation,
          controller.signal,
          { sources: options.sources, profiles, detail },
        );
        candidate = actor;
        if (controller.signal.aborted) {
          actor.dispose();
          continue;
        }
        const mixer = new AnimationMixer(actor.root);
        const action = mixer.clipAction(actor.clip);
        if (animation === "die") {
          action.setLoop(LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        action.play();
        mixer.setTime(0);
        actor.sampleGarment?.();
        if (focus === "head" && !changingDetail) direction = 2;
        actor.root.rotation.y = characterModelYaw(inspection?.direction ?? direction);
        actor.root.updateMatrixWorld(true);
        const bounds =
          focus === "head"
            ? new Box3()
            : characterPreviewBounds(actor, mixer, action, measure);
        let head: { joint: Bone; offset: number } | undefined;
        if (focus === "head") {
          const joint = actor.skeleton.bones.find(
            (bone) => bone.name === "head" || bone.name === "Head",
          );
          if (!joint) throw new Error("Character head joint is unavailable");
          joint.getWorldPosition(headCenter);
          const height = Math.max(
            0.1,
            headCenter.y - actor.root.getWorldPosition(headDelta).y,
          );
          // Leave room for tall hairstyles without pulling the face away from the viewer.
          const lift = portraitCrownLift(actor.root, joint, headCenter, height);
          head = { joint, offset: height * 0.023 + lift };
          headCenter.y += head.offset;
          bounds.setFromCenterAndSize(
            headCenter,
            new Vector3().setScalar(height * 0.315),
          );
        }
        if (changingDetail && shown) {
          action.paused = false;
          mixer.setTime(shown.mixer.time);
          actor.sampleGarment?.(action.time);
        }
        game.fit(bounds, new Vector3(0, 0.3, 5));
        game.scene.add(actor.root);
        releaseShown();
        shown = {
          actor,
          detail,
          mixer,
          action,
          animation,
          head,
          direction: inspection?.direction ?? direction,
          framing: new Map([[inspection?.direction ?? direction, bounds]]),
        };
        candidate = undefined;
        actor.setProjection?.(projectedHeight(focus));
        if (!changingDetail) elapsed = 0;
        invalidate();
        // Standing borrows the first idle pose, with no timeline of its own.
        return { duration: animation === "stand" ? 0 : actor.clip.duration };
      } catch (error) {
        candidate?.dispose();
        if (controller.signal.aborted) continue;
        if (!changingDetail) {
          selection = undefined;
          releaseShown();
          game.invalidate();
        }
        throw error;
      } finally {
        if (pending === controller) pending = undefined;
      }
    }
  };
  game.setOnChange(() => {
    game.setShadows(effects.shadows);
    if (selection) {
      const detail = projectedDetail(selection.focus, selection.detail);
      if (shown?.detail === detail)
        shown.actor.setProjection?.(projectedHeight(selection.focus));
      if (selection.detail !== detail) {
        selection.detail = detail;
        if (pending) pending.abort();
        else {
          // A failed optional replacement keeps the last working portrait.
          void load(selection, true).catch((error: unknown) =>
            reportRendererFailure(error, {
              surface: "character-preview",
              phase: "init",
            }),
          );
        }
      }
    }
    invalidate();
  });
  return {
    dispose,
    /** Preview the same verified native appearance as gameplay and report its motion duration. */
    show: async (
      appearance: SpriteAppearance,
      animation: CharacterAnimationName,
      focus: "body" | "head" = "body",
    ) => {
      const detail = projectedDetail(
        focus,
        selection?.focus === focus ? selection.detail : undefined,
      );
      selection = { appearance, animation, focus, detail };
      pending?.abort();
      holdMotion();
      return load(selection);
    },
    setInspection: (next?: CharacterPreviewInspection) => {
      inspection = next;
      invalidate();
    },
    rotate: (steps = 1) => {
      const order = [2, 3, 5, 0, 4, 1] as const;
      const next = (order.indexOf(direction) + steps) % order.length;
      direction = order[(next + order.length) % order.length] ?? 2;
      holdMotion();
    },
  };
};

/** Measure once in the initial pose. Only skin carried by the head should influence face framing. */
const portraitCrownLift = (
  root: Object3D,
  head: Bone,
  center: Vector3,
  height: number,
) => {
  const point = new Vector3();
  let top = center.y;
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof SkinnedMesh)) return;
    const index = mesh.skeleton.bones.indexOf(head);
    if (index < 0) return;
    const influences = ["", "1"].flatMap((suffix) => {
      const joints = mesh.geometry.getAttribute(`skinIndex${suffix}`);
      const weights = mesh.geometry.getAttribute(`skinWeight${suffix}`);
      return joints && weights ? [{ joints, weights }] : [];
    });
    const count = mesh.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) {
      // Match the rig's head region across compact and eight-weight skins.
      let headWeight = 0;
      for (const { joints, weights } of influences)
        for (let lane = 0; lane < weights.itemSize; lane++)
          if (joints.getComponent(i, lane) === index)
            headWeight += weights.getComponent(i, lane);
      if (headWeight <= 0.5) continue;
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      top = Math.max(top, point.y);
    }
  });
  // Portraits have a 4:5 aspect ratio. Keep space for the hair tips as the camera turns,
  // and cap the shift so oversized headwear cannot push the chin out of frame.
  return Math.min(height * 0.115, Math.max(0, top - center.y - height * 0.215));
};

/** Fit the complete motion once per inspected facing; cheap bone bounds retain eight-weight garments and long rigid gear. */
const characterPreviewBounds = (
  actor: Pick<PreviewActor, "root" | "clip" | "sampleGarment">,
  mixer: AnimationMixer,
  action: AnimationAction,
  measure: ReturnType<typeof createWorldShadowBounds>,
) => {
  const bounds = new Box3(),
    at = mixer.time,
    { loop, repetitions, clampWhenFinished } = action,
    times = new Set([0, actor.clip.duration]);
  for (const track of actor.clip.tracks) {
    for (const time of track.times) times.add(time);
  }
  try {
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    const sample = (time: number) => {
      action.enabled = true;
      action.paused = false;
      mixer.setTime(time);
      actor.sampleGarment?.(time, true);
      sampleCharacterEquipment(actor.root, mixer, actor.clip, time);
      actor.root.updateMatrixWorld(true);
      bounds.union(measure(actor.root));
    };
    // Preserve every authored key. Fill only sparse gaps, allowing for Float32
    // rounding of the 30 Hz timestamps shared by the skeleton tracks.
    let previous = 0;
    for (const time of [...times].sort((a, b) => a - b)) {
      const gap = time - previous;
      const intervals = Math.ceil(gap * 30 - 0.0001);
      for (let i = 1; i < intervals; i++) sample(previous + (i * gap) / intervals);
      sample(time);
      previous = time;
    }
  } finally {
    action.reset().setLoop(loop, repetitions);
    action.clampWhenFinished = clampWhenFinished;
    action.play();
    mixer.setTime(at);
    actor.sampleGarment?.(action.time);
    sampleCharacterEquipment(actor.root, mixer, actor.clip, action.time);
    actor.root.updateMatrixWorld(true);
  }
  return bounds.expandByScalar(0.04);
};
