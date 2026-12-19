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
import { characterModelYaw } from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { sampleCharacterEquipment } from "@/libs/rendering/world3d/characterEquipment";
import { sampleCharacterFlames } from "@/libs/rendering/world3d/characterFlames";
import { sampleCharacterEyes } from "@/libs/rendering/world3d/characterShading";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import type { CharacterModelProfile } from "@/validators/characterModel";
import type { CharacterPreviewInspection } from "@/validators/characterPlayground";
import type {
  CharacterAnimationName,
  CharacterDirection,
  SpriteAppearance,
} from "@/validators/characterSprites";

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
        actor: Awaited<ReturnType<typeof loadCharacterModelAppearance>>;
        mixer: AnimationMixer;
        action: AnimationAction;
        animation: CharacterAnimationName;
        direction: CharacterDirection;
        framing: Map<CharacterDirection, Box3>;
        head?: { joint: Bone; offset: number };
      }
    | undefined;
  let pending: AbortController | undefined;
  let last = 0,
    elapsed = 0,
    request = 0;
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
      shown.animation === "stand" || shown.animation === "walk"
        ? AMBIENT_FRAME_RATE
        : MAX_FRAME_RATE;
    if (!dirty && now - presentedAt < renderingFrames.minimumInterval(rate)) return;
    dirty = false;
    const startedAt = performance.now();
    try {
      const playing =
        effects.spriteAnimations &&
        !motion.matches &&
        shown.animation !== "stand" &&
        (inspection !== undefined || settleTimer === undefined) &&
        (!inspection || inspection.playing);
      if (playing && last) elapsed += Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const time = inspection
        ? playing
          ? Math.max(0, now - (inspection.origin ?? 0)) / 1000
          : inspection.time
        : playing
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
    request++;
    pending?.abort();
    releaseShown();
    unsubscribeFrame?.();
    unsubscribeFrame = undefined;
    motion.removeEventListener("change", invalidate);
    document.removeEventListener("visibilitychange", invalidate);
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  game.setOnChange(() => {
    game.setShadows(effects.shadows);
    invalidate();
  });
  motion.addEventListener("change", invalidate);
  document.addEventListener("visibilitychange", invalidate);
  options.signal.addEventListener("abort", dispose, { once: true });
  return {
    dispose,
    /** Preview the same verified native appearance as gameplay and report its motion duration. */
    show: async (
      appearance: SpriteAppearance,
      animation: CharacterAnimationName,
      focus: "body" | "head" = "body",
    ) => {
      const id = ++request;
      holdMotion();
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      let candidate:
        | Awaited<ReturnType<typeof loadCharacterModelAppearance>>
        | undefined;
      try {
        const actor = await loadCharacterModelAppearance(
          appearance,
          animation,
          controller.signal,
          { sources: options.sources, profiles: options.getDrafts?.() },
        );
        candidate = actor;
        if (disposed || id !== request) {
          actor.dispose();
          return;
        }
        const mixer = new AnimationMixer(actor.root);
        const action = mixer.clipAction(actor.clip);
        if (animation === "die") {
          action.setLoop(LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        action.play();
        mixer.setTime(0);
        if (focus === "head") direction = 2;
        actor.root.rotation.y = characterModelYaw(inspection?.direction ?? direction);
        actor.root.updateMatrixWorld(true);
        const bounds =
          focus === "head"
            ? new Box3()
            : characterPreviewBounds(actor, mixer, action, measure);
        let head: { joint: Bone; offset: number } | undefined;
        if (focus === "head") {
          const joint = actor.skeleton.bones.find((bone) => bone.name === "head");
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
        game.fit(bounds, new Vector3(0, 0.3, 5));
        game.scene.add(actor.root);
        releaseShown();
        shown = {
          actor,
          mixer,
          action,
          animation,
          head,
          direction: inspection?.direction ?? direction,
          framing: new Map([[inspection?.direction ?? direction, bounds]]),
        };
        candidate = undefined;
        elapsed = 0;
        invalidate();
        return { duration: actor.clip.duration };
      } catch (error) {
        candidate?.dispose();
        if (disposed || id !== request) return;
        releaseShown();
        game.invalidate();
        throw error;
      } finally {
        if (pending === controller) pending = undefined;
      }
    },
    setInspection: (next?: CharacterPreviewInspection) => {
      inspection = next;
      invalidate();
    },
    rotate: () => {
      const order = [2, 3, 5, 0, 4, 1] as const;
      direction = order[(order.indexOf(direction) + 1) % order.length] ?? 2;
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
    const joints = mesh.geometry.getAttribute("skinIndex");
    for (let i = 0; i < joints.count; i++) {
      if (joints.getX(i) !== index) continue;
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
  actor: Pick<
    Awaited<ReturnType<typeof loadCharacterModelAppearance>>,
    "root" | "clip"
  >,
  mixer: AnimationMixer,
  action: AnimationAction,
  measure: ReturnType<typeof createWorldShadowBounds>,
) => {
  const bounds = new Box3(),
    at = mixer.time,
    { loop, repetitions, clampWhenFinished } = action,
    intervals = Math.ceil(actor.clip.duration * 30),
    times = new Set([
      ...Array.from(
        { length: intervals + 1 },
        (_, i) => (i / intervals) * actor.clip.duration,
      ),
      ...actor.clip.tracks.flatMap((track) => Array.from(track.times)),
    ]);
  try {
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    for (const time of [...times].sort((a, b) => a - b)) {
      action.enabled = true;
      action.paused = false;
      mixer.setTime(time);
      sampleCharacterEquipment(actor.root, mixer, actor.clip, time);
      actor.root.updateMatrixWorld(true);
      bounds.union(measure(actor.root));
    }
  } finally {
    action.reset().setLoop(loop, repetitions);
    action.clampWhenFinished = clampWhenFinished;
    action.play();
    mixer.setTime(at);
    sampleCharacterEquipment(actor.root, mixer, actor.clip, action.time);
    actor.root.updateMatrixWorld(true);
  }
  return bounds.expandByScalar(0.04);
};
