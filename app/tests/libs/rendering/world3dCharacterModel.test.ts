import { describe, expect, it } from "bun:test";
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
        matrix = new Matrix4().fromArray(
          atlas.texture.image.data as Float32Array,
          sample.x * atlas.texture.image.width * 4 + 16,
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
    const hand = a.skeleton.bones[1];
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
    expect(b.skeleton.bones[1]?.rotation.z).toBeCloseTo(0, 6);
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
