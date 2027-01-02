import {
  AnimationClip,
  AnimationMixer,
  Bone,
  type BufferGeometry,
  Group,
  LoopOnce,
  Matrix4,
  Mesh,
  Object3D,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import { characterContactGeometry } from "@/libs/rendering/world3d/characterSilhouette";
import {
  fittedHeight,
  readFittedAppearance,
} from "@/libs/rendering/world3d/fittedAppearance";
import archery from "@/libs/rendering/world3d/fittedArchery.json";
import { createFittedLook } from "@/libs/rendering/world3d/fittedLook";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import {
  ARCHER_ENTRY,
  ARCHER_RELEASE,
} from "@/libs/rendering/world3d/towerDefenseArcher";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterBody, SpriteAppearance } from "@/validators/characterSprites";

const arrowPoint = 0.23094;

/** Build the bow and its draw with the same joints as the archer. The arrow's
 * tip is also the starting position of the projectile on its first free tick. */
export const loadFittedArcher = async (
  appearance: SpriteAppearance,
  detail: CharacterModelDetail,
  signal: AbortSignal,
  sources: CharacterModelSources | undefined,
  invalidate: () => void,
  onError: (error: unknown) => void,
) => {
  const look = await readFittedAppearance(appearance, signal, sources);
  if (
    look?.body !== "female" ||
    look.attachments?.length !== 1 ||
    look.attachments[0]?.profile !== "bow"
  )
    return;
  signal.throwIfAborted();
  const lease = acquireModelMedia(archery[look.body]);
  const releaseKit = () => lease.release(signal);
  const root = new Group();
  const mixer = new AnimationMixer(root);
  let wearer: Awaited<ReturnType<typeof createFittedLook>> | undefined;
  let skeleton: Skeleton | undefined;
  let geometry: BufferGeometry | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    skeleton?.dispose();
    geometry?.dispose();
    wearer?.dispose();
    releaseKit();
  };
  // Only release the kit here. A late wearer still needs disposal after both loads settle.
  signal.addEventListener("abort", releaseKit, { once: true });
  try {
    const [model, kit] = await Promise.allSettled([
      createFittedLook(
        { ...look, attachments: [] },
        detail,
        signal,
        invalidate,
        onError,
        detail === "distant" ? 1 : Infinity,
      ),
      lease.resource,
    ]);
    if (model.status === "rejected") throw model.reason;
    wearer = model.value;
    if (kit.status === "rejected") throw kit.reason;
    signal.throwIfAborted();
    const { scene, animations } = kit.value;
    const source = scene.getObjectByName(detail);
    if (!(source instanceof SkinnedMesh)) throw new Error("Missing archery equipment");
    const { scene: body, skeleton: bind } = wearer;
    body.scale.setScalar(fittedHeight(look.body));
    root.add(body);
    const limbs = source.skeleton.bones.map((bone) => bone.clone(false));
    const hand = limbs.find((b) => b.name === "ArcherArrow");
    if (!(hand instanceof Bone)) throw new Error("Missing arrow pivot");
    // Socket animation is in character space and independent of the shoulder
    // once the bow leaves the hand. Each detail level has its own palette.
    body.add(...limbs);
    skeleton = new Skeleton(
      [...bind.bones, ...limbs],
      [...bind.boneInverses, ...source.skeleton.boneInverses],
    );
    const equipment: BufferGeometry = source.geometry.clone();
    geometry = equipment;
    const joints = equipment.getAttribute("skinIndex");
    for (let i = 0; i < joints.count; i++)
      for (let j = 0; j < 4; j++)
        joints.setComponent(i, j, joints.getComponent(i, j) + bind.bones.length);
    const bow = new SkinnedMesh(equipment, source.material);
    bow.name = "Archery";
    body.add(bow);
    const combined = skeleton;
    body.traverse((m) => {
      if (m instanceof SkinnedMesh) {
        m.bind(combined, m.bindMatrix);
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    const clips = animations.map(
      (c) => new AnimationClip(c.name.toLowerCase(), c.duration, c.tracks),
    );
    const shot = clips.find((clip) => clip.name === "shoot");
    if (
      !shot ||
      shot.duration <= ARCHER_RELEASE ||
      !clips.some((clip) => clip.name === "draw")
    )
      throw new Error("Missing archery draw or release");
    const actions = new Map(
      clips.map((c) => {
        const action = mixer
          .clipAction(c)
          .setEffectiveWeight(0)
          .setLoop(LoopOnce, 1)
          .play();
        action.paused = true;
        action.clampWhenFinished = true;
        return [c.name, action] as const;
      }),
    );
    const pose = ({ name }: AnimationClip, time: number) => {
      const selected = actions.get(name);
      if (!selected) throw new Error("Missing archery motion");
      for (const a of actions.values()) a.setEffectiveWeight(a === selected ? 1 : 0);
      selected.time = time;
      mixer.update(0);
    };
    return {
      root,
      skeleton,
      clips,
      contact: ARCHER_RELEASE / shot.duration,
      pose,
      dispose,
      bowGrip: { hand, pivot: new Vector3(0, arrowPoint, 0) },
    };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    signal.removeEventListener("abort", releaseKit);
  }
};

/** One shared draw and release. Only the shot uses the flexible limbs.
 * The guard, walk, hit and fall keep their fitted shoulder mount. */
export const bindCombatBow = async (
  scene: Object3D,
  signal: AbortSignal,
  body: CharacterBody,
) => {
  const lease = acquireModelMedia(archery[body]);
  const carrier = new Group();
  let mesh: SkinnedMesh | undefined;
  let strap: Mesh | undefined;
  let level: CharacterModelDetail | undefined;
  const releaseMesh = () => {
    if (!mesh) return;
    mesh.removeFromParent();
    characterContactGeometry(mesh.geometry).dispose();
    mesh.skeleton.dispose();
  };
  const dispose = () => {
    if (strap) strap.visible = true;
    releaseMesh();
    carrier.removeFromParent();
    lease.release();
  };
  try {
    const { scene: kit } = await lease.resource;
    signal.throwIfAborted();
    const full = kit.getObjectByName("full");
    if (!(full instanceof SkinnedMesh)) throw new Error("Missing archery equipment");
    const sockets = full.skeleton.bones.map((bone) => bone.clone(false));
    if (!(scene.getObjectByName("Bow") instanceof Mesh))
      throw new Error("Missing stowed bow");
    const arrow = sockets.find((p) => p.name === "ArcherArrow");
    if (!arrow) throw new Error("Missing arrow pivot");
    const tip = new Object3D();
    tip.name = "ArrowTip";
    tip.position.y = arrowPoint;
    arrow.add(tip);
    carrier.add(...sockets);
    carrier.visible = false;
    scene.add(carrier);
    // These sockets are sampled in character space. During the approach
    // crossfade, keep the grip in the palm and the quiver on the back.
    const hand = scene.getObjectByName("LeftHand");
    const spine = scene.getObjectByName("Spine2");
    if (!hand || !spine) throw new Error("Missing archery joints");
    const anchors = sockets.map((bone) => ({
      bone,
      joint: bone === arrow || bone.name === "Tube" ? spine : hand,
      offset: new Matrix4(),
    }));
    const correction = new Matrix4();
    let aligning = false;
    const align = () => {
      if (!aligning) return;
      for (const { bone, joint, offset } of anchors) {
        joint.updateWorldMatrix(true, false);
        correction
          .copy(scene.matrixWorld)
          .invert()
          .multiply(joint.matrixWorld)
          .multiply(offset)
          .decompose(bone.position, bone.quaternion, bone.scale);
      }
    };
    const show = (seconds: number | undefined, detail: CharacterModelDetail) => {
      const active = seconds !== undefined;
      aligning = active && seconds < ARCHER_ENTRY;
      if (aligning) {
        for (const { bone, joint, offset } of anchors) {
          joint.updateWorldMatrix(true, false);
          bone.updateMatrix();
          offset
            .copy(joint.matrixWorld)
            .invert()
            .multiply(scene.matrixWorld)
            .multiply(bone.matrix);
        }
      }
      if (active && (level !== detail || !strap?.parent)) {
        const next = kit.getObjectByName(detail);
        const stored = scene.getObjectByName("Bow");
        if (!(next instanceof SkinnedMesh) || !(stored instanceof Mesh))
          throw new Error("Missing bow mount");
        releaseMesh();
        strap = stored;
        const palette = next.skeleton.bones.map((b) => {
          const socket = sockets.find((s) => s.name === b.name);
          if (!socket) throw new Error("Missing archery socket");
          return socket;
        });
        const geometry = next.geometry.clone();
        fitQuiver(geometry, palette);
        matchBow(geometry, characterContactGeometry(stored.geometry), detail);
        mesh = new SkinnedMesh(geometry, next.material);
        mesh.name = "Archery";
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.bind(new Skeleton(palette, next.skeleton.boneInverses), next.bindMatrix);
        carrier.add(mesh);
        level = detail;
      }
      carrier.visible = active;
      if (strap) strap.visible = !active;
    };
    return {
      show,
      align,
      dispose,
      entry: ARCHER_ENTRY,
      release: ARCHER_ENTRY + ARCHER_RELEASE,
    };
  } catch (e) {
    dispose();
    throw e;
  }
};

// Keep the rim clear of long hair. Extend the lower pocket around the
// stored arrow tip, leaving the belt clear when the torso turns.
const fitQuiver = (geometry: BufferGeometry, bones: Bone[]) => {
  const tube = bones.findIndex((b) => b.name === "Tube");
  const skin = geometry.getAttribute("skinIndex"),
    p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    if (skin.getX(i) !== tube) continue;
    const h = p.getY(i);
    const bottom = Math.min(0, h + 0.075);
    p.setY(i, h + bottom * 0.93);
    p.setX(i, p.getX(i) - 0.009 - 0.094 * bottom);
    p.setZ(i, p.getZ(i) - 0.024 + Math.min(0, h) * 0.16 - 0.256 * bottom);
  }
};

// The bent limbs retain the triangle order of the stowed bow, without
// its rigid cord and hanger. The silhouette has one wood swatch.
const matchBow = (
  held: BufferGeometry,
  stored: BufferGeometry,
  detail: CharacterModelDetail,
) => {
  const color = held.getAttribute("color"),
    dye = stored.getAttribute("color");
  const src = stored.index,
    dst = held.index;
  if (!color || !dye || !src || !dst) return;
  const copy = (i: number, j: number) =>
    color.setXYZ(i, dye.getX(j), dye.getY(j), dye.getZ(j));
  if (detail === "distant") {
    const skin = held.getAttribute("skinIndex");
    for (let i = 0; i < color.count; i++) if (skin.getX(i) < 4) copy(i, 8);
    return;
  }
  const cord = detail === "full" ? 150 : 68,
    hanger = detail === "full" ? 252 : 114;
  let next = 0;
  for (let i = 0; i < src.count; i += 3) {
    const first = src.getX(i);
    if (first >= hanger || (first >= cord && first < cord + 6)) continue;
    for (let j = 0; j < 3; j++) copy(dst.getX(next++), src.getX(i + j));
  }
};
