import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import type { Object3D } from "three";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  LoopOnce,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  RepeatWrapping,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Texture,
  Vector3,
} from "three";
import {
  characterEquipmentSockets,
  sampleCharacterEquipment,
} from "@/libs/rendering/world3d/characterEquipment";
import {
  composeCharacterGroundMotion,
  configureCharacterGroundContact,
} from "@/libs/rendering/world3d/characterGroundContact";
import { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import { createCharacterPoseAtlas } from "@/libs/rendering/world3d/characterPoseAtlas";
import {
  createCharacterSilhouette,
  prepareCreatureSilhouette,
} from "@/libs/rendering/world3d/characterSilhouette";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import { deferred } from "../../setup/deferred";
import { poseMatrix } from "./characterPoseFixture";

const template = () => {
  const root = new Group(),
    hip = new Bone(),
    hand = new Bone();
  hip.name = "hip";
  hand.name = "hand";
  hand.position.y = 1;
  hip.add(hand);
  root.add(hip);
  root.updateMatrixWorld(true);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 1, 0, 0.1, 1, 0, 0, 1.1, 0]), 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial());
  root.add(mesh);
  mesh.bind(new Skeleton([hip, hand]), new Matrix4());
  return { root, mesh, hip, hand };
};

describe("3D character assembly", () => {
  it("loads the packed rigid hand cut before drawing, with and without a private dye buffer", async () => {
    const geometry = new SphereGeometry(1, 18, 12);
    const position = geometry.getAttribute("position").array;
    const uv = geometry.getAttribute("uv").array;
    const indices = Uint32Array.from(geometry.index!.array);
    const cut = Uint16Array.from(indices.subarray(0, 60));
    geometry.setAttribute(
      "color",
      new BufferAttribute(new Float32Array(position.length).fill(1), 3),
    );
    for (const name of ["_surface", "_body_region", "_dye_channel", "_dye_shade"])
      geometry.setAttribute(
        name,
        new BufferAttribute(
          new Uint8Array(position.length / 3).fill(name === "_surface" ? 4 : 1),
          1,
        ),
      );
    const signature = createHash("sha256")
      .update(
        JSON.stringify([
          "mesh-28-v1",
          position.length,
          uv.length,
          indices.length,
          cut.byteLength,
        ]),
      )
      .update(position)
      .update(uv)
      .update(indices)
      .update(cut)
      .digest("hex");
    geometry.userData.small28 = {
      v: 1,
      h: signature,
      i: Buffer.from(cut.buffer).toString("base64"),
    };
    const material = new MeshStandardMaterial();
    for (const dyed of [true, false]) {
      const rig = template();
      const source = new Mesh(geometry, material);
      const actor = createCharacterModel(rig.root, [
        {
          root: rig.root,
          meshes: [rig.mesh],
          attachments: [{ node: source, bone: "hand" }],
          colors: dyed ? { base: [1, 0, 0] } : undefined,
        },
      ]);
      const view = createCharacterSilhouette();
      try {
        const held = actor.root.getObjectByName("hand")?.children[0];
        if (!(held instanceof Mesh)) throw new Error("Missing hand equipment");
        const resident = held.geometry;
        expect(resident === geometry).toBe(!dyed);
        await prepareCreatureSilhouette(actor.root);
        view.update(actor.root, 28);
        expect(held.geometry.index.array).toEqual(cut);
        expect(held.geometry.attributes === resident.attributes).toBeTrue();
        expect(geometry.index!.count).toBe(indices.length);
        view.update(actor.root, 80);
        expect(held.geometry).toBe(resident);
      } finally {
        view.restore();
        actor.dispose();
        rig.mesh.geometry.dispose();
        rig.mesh.material.dispose();
        rig.mesh.skeleton.dispose();
      }
    }
    geometry.dispose();
    material.dispose();
  });

  it("reduces a hidden attachment without simplifying the template sharing its geometry", async () => {
    const rig = template();
    const geometry = new SphereGeometry(1, 18, 12);
    const source = new Mesh(geometry, rig.mesh.material);
    const actor = createCharacterModel(new Group().add(source, rig.root), [
      {
        root: rig.root,
        meshes: [rig.mesh],
        attachments: [{ node: source, bone: "hand" }],
      },
    ]);
    const ready = deferred();
    const view = createCharacterSilhouette(ready.resolve);
    try {
      const base = actor.root.children[0];
      const held = actor.root.getObjectByName("hand")?.children[0];
      if (!(base instanceof Mesh) || !(held instanceof Mesh))
        throw new Error("Missing template or attachment");
      expect(base.visible).toBe(false);
      expect(source.visible).toBe(true);
      held.visible = false;
      view.update(actor.root, 28);
      await ready.promise;
      held.visible = true;
      expect(base.geometry).toBe(geometry);
      expect(held.geometry.index.count).toBeLessThan(geometry.index!.count);
      view.restore();
      expect(held.geometry).toBe(geometry);
    } finally {
      view.restore();
      actor.dispose();
      rig.mesh.skeleton.dispose();
      rig.mesh.geometry.dispose();
      (rig.mesh.material as MeshStandardMaterial).dispose();
      geometry.dispose();
    }
  });

  it.each([false, true])(
    "packs only drawn vertices after fitting and dyeing while preserving active floor offsets %s",
    (active) => {
      const source = paletteFixture(3, [0, 1, 2]);
      const g = source.mesh.geometry;
      // Only a hidden vertex extends the bounds of the middle joint.
      g.getAttribute("position").setX(4, 2);
      g.setIndex([0, 1, 2, 3, 4, 5, 8, 6, 7]);
      g.addGroup(0, 6, 0);
      g.addGroup(6, 3, 0);
      g.setAttribute(
        "_body_region",
        new BufferAttribute(new Uint8Array([0, 0, 0, 1, 1, 1, 2, 2, 2]), 1),
      );
      g.setAttribute("_surface", new BufferAttribute(new Uint8Array(9).fill(2), 1));
      g.setAttribute("_dye_channel", new BufferAttribute(new Uint8Array(9), 1));
      g.setAttribute(
        "_dye_shade",
        new BufferAttribute(new Float32Array(9).fill(0.5), 1),
      );
      g.setAttribute("color", new BufferAttribute(new Float32Array(27), 3));
      g.setAttribute(
        "uv",
        new BufferAttribute(
          Uint16Array.from({ length: 18 }, (_, i) => i),
          2,
          true,
        ),
      );
      const floor = new Float32Array(9);
      floor[4] = 0.005;
      if (active) floor[8] = 0.003;
      g.setAttribute("_cloth_floor", new BufferAttribute(floor, 1));
      const model = createCharacterModel(
        source.root,
        [
          {
            root: source.root,
            meshes: [source.mesh],
            attachments: [],
            hiddenRegions: new Set([1]),
            colors: { hair: [1, 0.5, 0] },
          },
        ],
        undefined,
        true,
      );
      const visible: SkinnedMesh[] = [];
      model.root.traverseVisible((node) => {
        if (node instanceof SkinnedMesh) visible.push(node);
      });
      expect(visible).toHaveLength(1);
      const packed = visible[0]?.geometry;
      if (!packed) throw new Error("Missing fitted mesh");
      expect(packed.getAttribute("position").count).toBe(6);
      expect(Array.from(packed.index?.array ?? [])).toEqual([0, 1, 2, 5, 3, 4]);
      expect(packed.groups.map((group) => [group.start, group.count])).toEqual([
        [0, 3],
        [3, 3],
      ]);
      expect(packed.getAttribute("uv").normalized).toBe(true);
      expect(packed.getAttribute("uv").array).toEqual(
        new Uint16Array([0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17]),
      );
      expect(packed.getAttribute("skinIndex").getX(4)).toBe(2);
      expect(packed.getAttribute("skinWeight").getX(4)).toBe(1);
      expect(packed.getAttribute("color").getY(5)).toBe(0.25);
      expect(packed.getAttribute("_surface").getX(5)).toBe(2);
      expect(packed.hasAttribute("_cloth_floor")).toBe(active);
      if (active)
        expect(packed.getAttribute("_cloth_floor").getX(5)).toBeCloseTo(0.003, 6);
      for (const label of ["_dye_region", "_body_region", "_dye_channel", "_dye_shade"])
        expect(packed.hasAttribute(label)).toBe(false);
      expect(g.getAttribute("_body_region").count).toBe(9);
      expect(g.getAttribute("color").getY(8)).toBe(0);
      expect(g.getAttribute("_cloth_floor").getX(4)).toBeCloseTo(0.005, 6);
      expect(g.index?.count).toBe(9);
      const bounds = createWorldShadowBounds();
      expect(bounds(model.root).max.x).toBeCloseTo(2);
      const covered = model.root.getObjectByName("joint_1");
      if (!covered) throw new Error("Missing covered joint");
      covered.position.x = 1;
      model.root.updateMatrixWorld(true);
      expect(bounds(model.root).max.x).toBeCloseTo(3);
      expect(createWorldShadowBounds(true)(model.root).max.x).toBeCloseTo(3);
      model.dispose();
      source.dispose();
    },
  );

  it("keeps one merged skin without retaining decoded parts or releasing leased geometry", () => {
    const source = paletteFixture(2, [1]);
    let released = 0;
    source.mesh.geometry.addEventListener("dispose", () => released++);
    const piece = { root: source.root, meshes: [source.mesh], attachments: [] };
    const actor = createCharacterModel(source.root, [piece, piece]);
    try {
      const skins: SkinnedMesh[] = [];
      actor.root.traverse((node) => {
        if (node instanceof SkinnedMesh && node.skeleton === actor.skeleton)
          skins.push(node);
      });
      expect(skins).toHaveLength(1);
      expect(skins[0]?.geometry.getAttribute("position").count).toBe(6);
      expect(skins[0]?.visible).toBe(true);
      actor.dispose();
      expect(released).toBe(0);
      expect(source.mesh.geometry.getAttribute("position").count).toBe(3);
    } finally {
      actor.dispose();
      source.dispose();
    }
    expect(released).toBe(1);
  });

  it("retains animated hierarchy parents while compacting independently baked garments and crowd poses", () => {
    const body = paletteFixture(127, [1]);
    body.bones[0]!.add(...body.bones.slice(1));
    const garments = ["hair", "cape"].map((name) => {
      const source = paletteFixture(
        10,
        Array.from({ length: 9 }, (_, i) => i + 1),
      );
      source.bones[0]!.name = "joint_1";
      source.bones[0]!.add(...source.bones.slice(1));
      for (const [index, bone] of source.bones.entries())
        if (index) {
          bone.name = `cloth_${name}_${index}`;
          bone.userData.characterCloth = { length: 0.1, animationOnly: true };
        }
      return source;
    });
    const actor = createCharacterModel(
      body.root,
      [body, ...garments].map((source) => ({
        root: source.root,
        meshes: [source.mesh],
        attachments: [],
      })),
    );
    const clip = new AnimationClip("walk", 1, [
      new NumberKeyframeTrack("joint_0.position[x]", [0, 1], [0, 0.5]),
    ]);
    const atlas = createCharacterPoseAtlas(actor, [clip]);
    try {
      expect(actor.skeleton.bones).toHaveLength(19);
      expect(atlas.texture.image.width).toBe(19 * 3);
      expect(actor.skeleton.getBoneByName("joint_0")).toBeUndefined();
      const parent = actor.root.getObjectByName("joint_0")!;
      expect(parent).toBeInstanceOf(Bone);
      expect(actor.root.getObjectByName("cloth_hair_9")?.parent?.name).toBe("joint_1");
      expect(actor.root.getObjectByName("cloth_cape_9")?.parent?.name).toBe("joint_1");
      const sample = atlas.sample("walk", 1, false);
      const matrix = poseMatrix(atlas, sample.x, 0);
      expect(new Vector3().applyMatrix4(matrix).x).toBeCloseTo(0.5, 6);
      parent.position.x = 0.5;
      actor.root.updateMatrixWorld(true);
      actor.root.traverseVisible((node) => {
        if (node instanceof SkinnedMesh)
          expect(node.getVertexPosition(0, new Vector3()).x).toBeCloseTo(0.5, 6);
      });
      expect(body.bones[0]!.position.x).toBe(0);
      expect(body.root.getObjectByName("cloth_hair_1")).toBeUndefined();
      expect(garments[0]!.mesh.geometry.getAttribute("skinIndex").getX(0)).toBe(1);
    } finally {
      atlas.dispose();
      actor.dispose();
      for (const source of [body, ...garments]) source.dispose();
    }
  });

  it.each([false, true])(
    "enforces the 128-joint GPU budget including unweighted rigid attachments: %s",
    (attachment) => {
      const body = paletteFixture(
        128,
        Array.from({ length: attachment ? 127 : 128 }, (_, i) => i),
      );
      const cloth = paletteFixture(2, [1]);
      cloth.bones[0]!.name = "joint_0";
      cloth.bones[1]!.name = "cloth_extra";
      cloth.bones[0]!.add(cloth.bones[1]!);
      cloth.bones[1]!.userData.characterCloth = { length: 0.1, animationOnly: true };
      const pieces = [body, cloth].map((source) => ({
        root: source.root,
        meshes: [source.mesh],
        attachments: [],
      }));
      try {
        if (attachment) {
          const valid = createCharacterModel(body.root, pieces);
          expect(valid.skeleton.bones).toHaveLength(128);
          valid.dispose();
        }
        const node = new Group();
        expect(() =>
          createCharacterModel(body.root, [
            ...pieces,
            {
              root: body.root,
              meshes: [],
              attachments: attachment ? [{ node, bone: "joint_127" }] : [],
            },
          ]),
        ).toThrow("128 weighted or attachment joints");
        expect(body.bones).toHaveLength(128);
        expect(body.root.getObjectByName("cloth_extra")).toBeUndefined();
        expect(node.parent).toBeNull();
      } finally {
        body.dispose();
        cloth.dispose();
      }
    },
  );

  it("remaps secondary influences without changing shared source attributes", () => {
    const body = paletteFixture(10, [9]),
      geometry = body.mesh.geometry,
      count = geometry.getAttribute("position").count;
    geometry.getAttribute("skinWeight").array.fill(0);
    for (let i = 0; i < count; i++) geometry.getAttribute("skinWeight").setX(i, 0.5);
    geometry.setAttribute(
      "joints_1",
      new BufferAttribute(
        Uint16Array.from(Array.from({ length: count }, () => [5, 0, 0, 0]).flat()),
        4,
      ),
    );
    geometry.setAttribute(
      "weights_1",
      new BufferAttribute(
        Float32Array.from(Array.from({ length: count }, () => [0.5, 0, 0, 0]).flat()),
        4,
      ),
    );
    const actor = createCharacterModel(body.root, [
      { root: body.root, meshes: [body.mesh], attachments: [] },
    ]);
    try {
      expect(actor.skeleton.bones.map((bone) => bone.name)).toEqual([
        "joint_5",
        "joint_9",
      ]);
      actor.root.getObjectByName("joint_5")!.position.y = 2;
      actor.root.getObjectByName("joint_9")!.position.y = 4;
      actor.root.updateMatrixWorld(true);
      actor.root.traverseVisible((node) => {
        if (!(node instanceof SkinnedMesh)) return;
        expect(node.geometry.getAttribute("skinIndex").getX(0)).toBe(1);
        expect(node.geometry.getAttribute("skinIndex1").getX(0)).toBe(0);
        expect(node.getVertexPosition(0, new Vector3()).y).toBeCloseTo(3, 6);
      });
      expect(geometry.getAttribute("skinIndex").getX(0)).toBe(9);
      expect(geometry.getAttribute("joints_1").getX(0)).toBe(5);
      expect(body.bones.every((bone) => bone.position.y === 0)).toBe(true);
    } finally {
      actor.dispose();
      body.dispose();
    }
  });

  it("keeps CPU skinning and crowd bone tables on the same grounded pose", () => {
    const rig = template(),
      actor = createCharacterModel(rig.root, [
        { root: rig.root, meshes: [rig.mesh], attachments: [] },
      ]);
    actor.root.position.set(2, 3, -4);
    configureCharacterGroundContact(actor.root);
    const source = "e".repeat(64),
      base = new AnimationClip("die", 1, [
        new NumberKeyframeTrack("hip.position[y]", [0, 1], [0, -1.02]),
      ]),
      clip = composeCharacterGroundMotion(base, source, [
        {
          version: 1,
          motions: {
            die: [{ source, times: [0, 1], heights: [0, 0.04] }],
          },
        },
      ]),
      mixer = new AnimationMixer(actor.root);
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    mixer.setTime(1);
    actor.root.updateMatrixWorld(true);
    const points: Vector3[] = [];
    actor.root.traverseVisible((node) => {
      if (node instanceof SkinnedMesh)
        points.push(
          node.getVertexPosition(0, new Vector3()).applyMatrix4(node.matrixWorld),
        );
    });
    expect(points).toHaveLength(1);
    expect(points[0]!.y).toBeCloseTo(3.02);
    expect(actor.root.position.toArray()).toEqual([2, 3, -4]);
    mixer.stopAllAction();
    const atlas = createCharacterPoseAtlas(actor, [clip]);
    try {
      const sample = atlas.sample("die", 1, false),
        matrix = poseMatrix(
          atlas,
          sample.x,
          actor.skeleton.bones.findIndex((bone) => bone.name === "hand"),
        );
      expect(new Vector3(0, 1, 0).applyMatrix4(matrix).y).toBeCloseTo(0.02);
      expect(rig.root.getObjectByName("character_ground_contact")).toBeUndefined();
      expect(rig.hip.position.y).toBe(0);
    } finally {
      atlas.dispose();
      mixer.uncacheRoot(actor.root);
      actor.dispose();
      rig.mesh.skeleton.dispose();
      rig.mesh.geometry.dispose();
      (rig.mesh.material as MeshStandardMaterial).dispose();
    }
  });
  it.each([
    ["headAttach", undefined, false],
    ["hand_r", false, false],
    ["hand_l", false, false],
    ["hand_r", false, true],
  ] as const)(
    "keeps worn pieces on %s (fixed %s, grounded %s)",
    (bone, fixedDrop, grounded) => {
      const rig = template(),
        source = new Group(),
        hat = new Group(),
        fixed = new Group(),
        geometry = new BoxGeometry(0.7, 0.2, 0.7),
        material = new MeshStandardMaterial();
      rig.hand.name = bone;
      hat.name = "Hat";
      fixed.name = "Fixed accessory";
      hat.position.y = 0.14;
      hat.add(new Mesh(geometry, material));
      source.add(hat, fixed);
      const local = hat.position.clone(),
        actor = createCharacterModel(rig.root, [
          { root: rig.root, meshes: [rig.mesh], attachments: [] },
          {
            root: source,
            meshes: [],
            attachments: [
              {
                node: hat,
                bone,
                dropOnDefeat: bone === "headAttach" ? true : undefined,
              },
              { node: fixed, bone, dropOnDefeat: fixedDrop },
            ],
          },
        ]),
        dropped = actor.root.getObjectByName("Hat")!,
        attached = actor.root.getObjectByName("Fixed accessory")!,
        head = actor.root.getObjectByName(bone)!,
        mixer = new AnimationMixer(actor.root),
        rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI),
        bodyClip = new AnimationClip("die", 1, [
          new NumberKeyframeTrack(`${bone}.position[y]`, [0, 1], [1, 0.05]),
          new QuaternionKeyframeTrack(
            `${bone}.quaternion`,
            [0, 1],
            [0, 0, 0, 1, ...rotation.toArray()],
          ),
        ]);
      if (grounded) configureCharacterGroundContact(actor.root);
      const motionHash = "e".repeat(64),
        clip = composeCharacterGroundMotion(
          bodyClip,
          motionHash,
          grounded
            ? [
                {
                  version: 1,
                  motions: {
                    die: [{ source: motionHash, times: [0, 1], heights: [0, 0.05] }],
                  },
                },
              ]
            : [],
        ),
        action = mixer.clipAction(clip);
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      const sample = (seconds: number) => {
        action.enabled = true;
        action.paused = false;
        mixer.setTime(seconds);
        sampleCharacterEquipment(actor.root, mixer, clip, seconds);
        actor.root.updateMatrixWorld(true);
      };
      try {
        expect(characterEquipmentSockets(actor.root)).toEqual([dropped]);
        sample(1);
        expect(dropped.parent).toBe(actor.root);
        expect(attached.parent).toBe(head);
        if (grounded) expect(head.getWorldPosition(new Vector3()).y).toBeCloseTo(0.1);
        const mesh = dropped.children[0] as Mesh,
          positions = geometry.getAttribute("position"),
          point = new Vector3();
        let minimum = Infinity;
        for (let i = 0; i < positions.count; i++)
          minimum = Math.min(
            minimum,
            point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).y,
          );
        expect(minimum).toBeCloseTo(0.01, 5);
        // Hand releases can land on either side; the original headgear has a rightward fall.
        const x = new Vector3().setFromMatrixPosition(mesh.matrixWorld).x;
        expect(bone === "headAttach" ? x : Math.abs(x)).toBeGreaterThan(
          bone === "headAttach" ? 0.3 : 0.1,
        );
        sample(0.1);
        expect(dropped.parent).toBe(head);
        expect(dropped.position.toArray()).toEqual(local.toArray());
        expect(attached.parent).toBe(head);
        expect(hat.parent).toBe(source);
        expect(hat.position.toArray()).toEqual(local.toArray());
        const atlas = createCharacterPoseAtlas(actor, [clip]);
        try {
          expect(atlas.attachments.has(dropped)).toBe(true);
          expect(dropped.parent).toBe(head);
        } finally {
          atlas.dispose();
        }
      } finally {
        mixer.stopAllAction();
        mixer.uncacheRoot(actor.root);
        actor.dispose();
        geometry.dispose();
        material.dispose();
      }
    },
  );
  it("batches equivalent label encodings and leased materials without reading pixels, keeping different samplers separate", () => {
    const rig = template(),
      garment = template();
    const texture = new Texture({ width: 1, height: 1 } as never);
    const sampler = texture.clone();
    rig.mesh.material = new MeshStandardMaterial({ map: texture });
    garment.mesh.material = new MeshStandardMaterial({ map: sampler });
    rig.mesh.material.name = "body";
    garment.mesh.material.name = "garment";
    for (const [name, value] of [
      ["_surface", 4],
      ["_body_region", 5],
      ["_dye_channel", 7],
      ["_dye_region", 5],
    ] as const) {
      rig.mesh.geometry.setAttribute(
        name,
        new BufferAttribute(new Float32Array(3).fill(value), 1),
      );
      garment.mesh.geometry.setAttribute(
        name,
        new InterleavedBufferAttribute(
          new InterleavedBuffer(new Uint8Array(3).fill(value), 1),
          1,
          0,
        ),
      );
    }
    rig.mesh.geometry.deleteAttribute("_dye_region");
    const pieces = [rig, garment].map((entry) => ({
      root: entry.root,
      meshes: [entry.mesh],
      attachments: [],
    }));
    const batched = createCharacterModel(rig.root, pieces);
    const visible: SkinnedMesh[] = [];
    batched.root.traverseVisible((node) => {
      if (node instanceof SkinnedMesh) visible.push(node);
    });
    expect(visible).toHaveLength(1);
    expect(visible[0]?.geometry.getAttribute("position").count).toBe(6);
    expect(visible[0]?.geometry.getAttribute("_dye_channel").getX(0)).toBe(7);
    expect(visible[0]?.geometry.getAttribute("_dye_region").getX(0)).toBe(5);
    expect(rig.mesh.geometry.hasAttribute("_dye_region")).toBe(false);
    expect(rig.mesh.geometry.getAttribute("_surface").array).toBeInstanceOf(
      Float32Array,
    );
    batched.dispose();
    sampler.wrapS = RepeatWrapping;
    const separate = createCharacterModel(rig.root, pieces);
    let count = 0;
    separate.root.traverseVisible((node) => {
      if (node instanceof SkinnedMesh) count++;
    });
    expect(count).toBe(2);
    expect(texture.source).toBe(sampler.source);
    expect(rig.mesh.geometry.getAttribute("position").count).toBe(3);
    separate.dispose();
    texture.dispose();
    sampler.dispose();
  });
  it("keeps independent skin and rigid equipment palettes without changing source colours", () => {
    const rig = template();
    const geometry = rig.mesh.geometry;
    geometry.setAttribute(
      "color",
      new BufferAttribute(new Float32Array(9).fill(0.5), 3),
    );
    for (const [name, value] of [
      ["_surface", 4],
      ["_body_region", 1],
      ["_dye_channel", 1],
      ["_dye_shade", 1],
    ] as const)
      geometry.setAttribute(
        name,
        new BufferAttribute(new Uint8Array(3).fill(value), 1),
      );
    const socket = new Group();
    socket.add(new Mesh(geometry, rig.mesh.material));
    const piece = {
      root: rig.root,
      meshes: [rig.mesh],
      attachments: [{ node: socket, bone: "hand" }],
    };
    const a = createCharacterModel(rig.root, [
      { ...piece, colors: { base: [1, 0, 0] } },
    ]);
    const b = createCharacterModel(rig.root, [
      { ...piece, colors: { base: [0, 0, 1] } },
    ]);
    const colors = (root: Object3D) => {
      const values: number[][] = [];
      root.traverseVisible((object) => {
        if (object instanceof Mesh) {
          const color = object.geometry.getAttribute("color");
          if (color) values.push([color.getX(0), color.getY(0), color.getZ(0)]);
        }
      });
      return values;
    };
    expect(colors(a.root)).toEqual([
      [1, 0, 0],
      [1, 0, 0],
    ]);
    expect(colors(b.root)).toEqual([
      [0, 0, 1],
      [0, 0, 1],
    ]);
    expect(geometry.getAttribute("color").getX(0)).toBe(0.5);
    a.dispose();
    b.dispose();
    expect(geometry.getAttribute("color").getX(0)).toBe(0.5);
  });

  it("angles the back polearm past the helmet without scaling it or changing other chest mounts", () => {
    const rig = template();
    rig.hand.name = "chest";
    const socket = new Group();
    socket.name = "shaft";
    const rest = new Vector3(-0.012, 0.148, -0.263);
    socket.position.copy(rest);
    socket.add(new Mesh(new BoxGeometry(), rig.mesh.material));
    for (const backPolearm of [true, false]) {
      const actor = createCharacterModel(
        rig.root,
        [
          {
            root: rig.root,
            meshes: [rig.mesh],
            backPolearm,
            attachments: [{ node: socket, bone: "chest" }],
          },
        ],
        undefined,
        true,
      );
      const mount = actor.root.getObjectByName("shaft");
      if (!mount) throw Error("Missing mounted shaft");
      expect(mount.parent?.name).toBe("chest");
      expect(mount.scale.equals(socket.scale)).toBe(true);
      expect(characterEquipmentSockets(actor.root)).toHaveLength(0);
      if (backPolearm) {
        expect(mount.position.y).toBeLessThan(0);
        expect(new Vector3(0, 1, 0).applyQuaternion(mount.quaternion).x).toBeCloseTo(
          Math.sin(Math.PI / 18),
        );
      } else expect(mount.position.equals(rest)).toBe(true);
      expect(socket.position.equals(rest)).toBe(true);
      expect(socket.quaternion.w).toBe(1);
      actor.dispose();
    }
  });

  it("seats the card fan between the curled fingers without moving the template", () => {
    const rig = template();
    rig.hand.name = "hand1";
    const socket = new Group();
    socket.name = "cards";
    const pivot = new Vector3(-0.01, -0.066, 0);
    socket.position.copy(pivot);
    socket.add(new Mesh(new BoxGeometry(), rig.mesh.material));
    const actor = createCharacterModel(
      rig.root,
      [
        {
          root: rig.root,
          meshes: [rig.mesh],
          cardFanGrip: true,
          attachments: [{ node: socket, bone: "hand_l" }],
        },
      ],
      undefined,
      true,
    );
    const grip = actor.root.getObjectByName("cards");
    if (!grip) throw new Error("Missing card fan");
    expect(grip.position.distanceTo(new Vector3(-0.017, -0.086, -0.016))).toBeLessThan(
      1e-6,
    );
    expect(socket.position.equals(pivot)).toBe(true);
    expect(new Vector3(0, -1, 0).applyQuaternion(grip.quaternion).x).toBeGreaterThan(
      0.5,
    );
    expect(socket.quaternion.w).toBe(1);
    actor.dispose();
  });

  it("centres a tilted carrying handle in the fitted left palm", () => {
    const rig = template();
    rig.hand.name = "hand1";
    const socket = new Group();
    socket.name = "load";
    socket.add(new Mesh(new BoxGeometry(), rig.mesh.material));
    const actor = createCharacterModel(
      rig.root,
      [
        {
          root: rig.root,
          meshes: [rig.mesh],
          handleGrip: true,
          attachments: [{ node: socket, bone: "hand_l" }],
        },
      ],
      undefined,
      true,
    );
    const grip = actor.root.getObjectByName("load");
    if (!grip) throw new Error("Missing load");
    const centre = new Vector3(0.02, -0.08, 0)
      .applyQuaternion(grip.quaternion)
      .add(grip.position);
    expect(centre.distanceTo(new Vector3(-0.008, -0.092, 0.006))).toBeLessThan(1e-6);
    expect(new Vector3(0, -1, 0).applyQuaternion(grip.quaternion).x).toBeGreaterThan(
      0.3,
    );
    expect(socket.position.length()).toBe(0);
    expect(socket.quaternion.w).toBe(1);
    actor.dispose();
  });

  it("seats the canister across the palm without moving the source socket", () => {
    const rig = template();
    rig.hand.name = "hand-1";
    const socket = new Group();
    socket.name = "canister";
    socket.add(new Mesh(new BoxGeometry(), rig.mesh.material));
    const actor = createCharacterModel(
      rig.root,
      [
        {
          root: rig.root,
          meshes: [rig.mesh],
          canisterGrip: true,
          attachments: [{ node: socket, bone: "hand_r" }],
        },
      ],
      undefined,
      true,
    );
    const grip = actor.root.getObjectByName("canister");
    if (!grip) throw new Error("Missing canister");
    const centre = new Vector3(0.01, -0.0015, 0.07)
      .applyQuaternion(grip.quaternion)
      .add(grip.position);
    expect(centre.distanceTo(new Vector3(0.011, -0.083, 0))).toBeLessThan(1e-6);
    expect(new Vector3(0, 1, 0).applyQuaternion(grip.quaternion).z).toBeCloseTo(1);
    expect(socket.position.length()).toBe(0);
    expect(socket.quaternion.w).toBe(1);
    actor.dispose();
  });

  it("maps canonical grips into both fitted palms without moving native sockets", () => {
    for (const [bone, alias, side] of [
      ["hand_r", "hand-1", 1],
      ["hand_l", "hand1", -1],
    ] as const) {
      const rig = template();
      rig.hand.name = alias;
      const socket = new Group();
      socket.name = "grip";
      socket.position.set(-side * 0.1, 0.022, -0.01);
      socket.add(new Mesh(new BoxGeometry(), rig.mesh.material));
      for (const [canonicalHands, broadswordGrip, bowGrip, crossbowGrip] of [
        [true, false, false, false],
        [true, true, false, false],
        [true, false, true, false],
        [true, false, false, true],
        [false, false, false, false],
      ] as const) {
        const actor = createCharacterModel(
          rig.root,
          [
            {
              root: rig.root,
              meshes: [rig.mesh],
              canonicalHands,
              broadswordGrip,
              bowGrip,
              crossbowGrip,
              attachments: [{ node: socket, bone }],
            },
          ],
          undefined,
          true,
        );
        const grip = actor.root.getObjectByName("grip");
        if (!grip) throw new Error("Missing grip");
        expect(grip.parent?.name).toBe(alias);
        const target = canonicalHands
          ? new Vector3(
              side * 0.022,
              broadswordGrip ? -0.086 : -0.084,
              broadswordGrip ? 0.014 : 0.01,
            )
          : socket.position;
        const forward = new Vector3(0, 0, 1).applyQuaternion(grip.quaternion);
        if (crossbowGrip && bone === "hand_r") {
          const handle = new Vector3(-0.011, -0.011, 0.01)
            .applyQuaternion(grip.quaternion)
            .add(grip.position);
          expect(handle.distanceTo(new Vector3(0.011, -0.095, 0))).toBeLessThan(1e-6);
          const stock = new Vector3(-1, 0, 0).applyQuaternion(grip.quaternion);
          expect(stock.x).toBeCloseTo(-0.643, 3);
        } else if (bowGrip && bone === "hand_r") {
          expect(actor.bowGrip).toBeUndefined();
          // The handle remains centred at the knuckles as the bow turns out.
          const handle = new Vector3(0, -0.011, 0.01)
            .applyQuaternion(grip.quaternion)
            .add(grip.position);
          expect(handle.distanceTo(new Vector3(0.011, -0.084, 0))).toBeLessThan(1e-6);
          expect(forward.x).toBeLessThan(-0.35);
        } else if (bowGrip) {
          const handle = new Vector3(-0.004, -0.01, 0.01)
            .applyQuaternion(grip.quaternion)
            .add(grip.position);
          expect(handle.distanceTo(new Vector3(-0.012, -0.08, 0))).toBeLessThan(1e-6);
          expect(actor.bowGrip?.hand).toBe(actor.skeleton.getBoneByName(alias));
          expect(actor.bowGrip?.pivot.distanceTo(handle)).toBeLessThan(1e-6);
          const string = new Vector3(0.535, 0.095, 0.047)
            .normalize()
            .applyQuaternion(grip.quaternion);
          const towardWrist = new Vector3(0.095, 0.535, 0.047).normalize();
          expect(string.dot(towardWrist)).toBeGreaterThan(0.999);
        } else {
          expect(grip.position.distanceTo(target)).toBeLessThan(1e-6);
          expect(forward.z).toBeCloseTo(canonicalHands ? -1 : 1);
        }
        actor.dispose();
      }
      expect(socket.position.toArray()).toEqual([-side * 0.1, 0.022, -0.01]);
      expect(socket.quaternion.w).toBe(1);
    }
  });

  it("keeps independent poses, clothes and hand attachments aligned without owning source resources", () => {
    const rig = template(),
      garment = template();
    const socket = new Group();
    socket.position.set(0.05, 0.02, 0);
    const weapon = new Mesh(new BoxGeometry(0.1, 0.6, 0.1), garment.mesh.material);
    socket.add(weapon);
    const pieces = [
      {
        root: garment.root,
        meshes: [garment.mesh],
        attachments: [{ node: socket, bone: "hand" }],
      },
    ];
    const a = createCharacterModel(rig.root, pieces);
    const b = createCharacterModel(rig.root, pieces);
    const hand = a.root.getObjectByName("hand");
    if (!hand) throw new Error("Missing actor hand");
    a.root.position.set(4, 2, -3);
    hand.rotation.z = Math.PI / 2;
    a.root.updateMatrixWorld(true);
    b.root.updateMatrixWorld(true);
    const dressed = a.root.children
      .flatMap((child) => child.children)
      .find((child) => child instanceof SkinnedMesh);
    if (!(dressed instanceof SkinnedMesh)) throw new Error("Missing garment");
    const vertex = new Vector3().fromBufferAttribute(
      dressed.geometry.getAttribute("position"),
      0,
    );
    dressed.localToWorld(dressed.applyBoneTransform(0, vertex));
    expect(vertex.distanceTo(new Vector3(4, 3, -3))).toBeLessThan(1e-5);
    const attached = hand.children.find((child) => child instanceof Group);
    if (!attached) throw new Error("Missing weapon socket");
    const position = attached.getWorldPosition(new Vector3());
    expect(position.distanceTo(new Vector3(3.98, 3.05, -3))).toBeLessThan(1e-5);
    expect(b.root.getObjectByName("hand")?.rotation.z).toBeCloseTo(0, 6);
    expect(rig.hand.rotation.z).toBe(0);
    expect(garment.mesh.visible).toBe(true);
    expect(socket.parent).toBeNull();
    let sourceDisposals = 0,
      instanceDisposals = 0;
    garment.mesh.geometry.addEventListener("dispose", () => sourceDisposals++);
    garment.mesh.material.addEventListener("dispose", () => sourceDisposals++);
    weapon.geometry.addEventListener("dispose", () => sourceDisposals++);
    dressed.geometry.addEventListener("dispose", () => instanceDisposals++);
    a.dispose();
    a.dispose();
    expect(instanceDisposals).toBe(1);
    expect(sourceDisposals).toBe(0);
    expect(b.root.parent).toBeNull();
    b.dispose();
  });

  it("rejects equipment on a missing joint without modifying the shared template", () => {
    const rig = template();
    const socket = new Group();
    expect(() =>
      createCharacterModel(rig.root, [
        {
          root: rig.root,
          meshes: [],
          attachments: [{ node: socket, bone: "unavailable" }],
        },
      ]),
    ).toThrow("attachment joint");
    expect(rig.mesh.visible).toBe(true);
    expect(rig.root.children).toHaveLength(2);
    expect(socket.parent).toBeNull();
  });
});

/** Independently owned source rig with one triangle per selected joint. */
const paletteFixture = (count: number, weighted: number[]) => {
  const root = new Group(),
    bones = Array.from({ length: count }, (_, i) => {
      const bone = new Bone();
      bone.name = `joint_${i}`;
      root.add(bone);
      return bone;
    }),
    geometry = new BufferGeometry(),
    vertices = weighted.length * 3,
    joints = new Uint16Array(vertices * 4),
    weights = new Float32Array(vertices * 4);
  geometry.setAttribute(
    "position",
    new BufferAttribute(
      Float32Array.from(weighted.flatMap(() => [0, 0, 0, 0.1, 0, 0, 0, 0.1, 0])),
      3,
    ),
  );
  for (let i = 0; i < vertices; i++) {
    joints[i * 4] = weighted[Math.floor(i / 3)]!;
    weights[i * 4] = 1;
  }
  geometry.setAttribute("skinIndex", new BufferAttribute(joints, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(weights, 4));
  const material = new MeshStandardMaterial(),
    mesh = new SkinnedMesh(geometry, material);
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones), new Matrix4());
  return {
    root,
    bones,
    mesh,
    dispose: () => {
      mesh.skeleton.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
};
