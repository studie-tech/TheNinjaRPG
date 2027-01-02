import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  Bone,
  Box3,
  BoxGeometry,
  Group,
  IncrementStencilOp,
  InstancedMesh,
  KeepStencilOp,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  PerspectiveCamera,
  Raycaster,
  ReplaceStencilOp,
  Skeleton,
  Sprite,
  Vector2,
  Vector3,
} from "three";
import { SECTOR_WALK_STEP_MS } from "@/drizzle/constants";
import {
  anonymousSpriteAppearance,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import { createHexGrid } from "@/libs/hexgrid";
import {
  getGlobeQuestGoals,
  getQuestMapLocations,
  getUnmarkedObjectiveIds,
} from "@/libs/mapLocations";
import * as wander from "@/libs/overworldWander";
import {
  stagePendingProps,
  stageResident,
  villageCast,
} from "@/libs/quest/villageCast";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import * as telemetry from "@/libs/rendering/telemetry";
import type { TravelActorsSnapshot } from "@/libs/rendering/travelPlacements";
import * as billboards from "@/libs/rendering/world3d/billboard";
import * as animations from "@/libs/rendering/world3d/characterAnimation";
import * as appearances from "@/libs/rendering/world3d/characterAppearance";
import * as rigs from "@/libs/rendering/world3d/characterRig";
import {
  bindIdlePivot,
  createTravelPose,
  createTravelTurn,
} from "@/libs/rendering/world3d/characterWalk";
import { createChaseCamera } from "@/libs/rendering/world3d/exploration";
import * as fitted from "@/libs/rendering/world3d/fittedAppearance";
import {
  instanceWorldModel,
  modelSightLine,
} from "@/libs/rendering/world3d/modelInstances";
import { resourceOffset } from "@/libs/rendering/world3d/resourceSites";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import { WORLD_WATER_DROP, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createWorldTravelActors } from "@/libs/rendering/world3d/travelActors";
import { createTravelJump } from "@/libs/rendering/world3d/travelJump";
import * as field from "@/libs/rendering/world3d/travelRig";
import {
  footfallSound,
  gatheringSound,
  jumpSound,
  type TravelSound,
} from "@/libs/rendering/world3d/travelSounds";
import type { TrackSurface } from "@/libs/rendering/world3d/travelTracks";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";
import { insideTravelCell } from "@/libs/sector-map/footing";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { sectorNeighborDirections } from "@/libs/sector-map/validation";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { leaderWalk, storyActorKey } from "@/libs/storyActors";
import type { CharacterModelDetail } from "@/validators/characterModel";
import { type VillagePost, villagePost } from "@/validators/encounter";
import {
  arrivalProps,
  CollectItem,
  DeliverItem,
  MoveToObjective,
  QuestTracker,
} from "@/validators/objectives";
import { deferred } from "../../setup/deferred";
import {
  letterQuest,
  trackerBladeObjective,
  trackerChallengeObjective,
  trackerKessenObjective,
  trackerStormObjective,
} from "../../setup/quest";
import { sectorMap, viewerWithRescueQuest } from "../../setup/sectorMap";
import { compile } from "../../setup/standardShader";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});
const model = (detail?: CharacterModelDetail) => {
  const root = new Group();
  const skeleton = new Skeleton();
  return {
    root,
    skeleton,
    clip: new AnimationClip("idle", 1, []),
    matchesDetail: (next: CharacterModelDetail) => !detail || next === detail,
    matchesAnimationLayout: () => true,
    dispose: vi.fn(() => {
      root.removeFromParent();
      skeleton.dispose();
    }),
  };
};
const fixture = (
  own = false,
  surface?: Parameters<typeof createWorldTravelActors>[0]["surface"],
  footing?: Parameters<typeof createWorldTravelActors>[0]["footing"],
  useField = false,
  flight?: Parameters<typeof createWorldTravelActors>[0]["flight"],
  standingOffset?: Parameters<typeof createWorldTravelActors>[0]["standingOffset"],
  streets?: Pick<
    Parameters<typeof createWorldTravelActors>[0],
    "guidePath" | "solid" | "screenCamera"
  >,
) => {
  if (!useField) vi.spyOn(rigs, "hasFittedBody").mockReturnValue(false);
  const controller = new AbortController();
  cleanups.push(() => controller.abort());
  let visibility = "outside",
    pixelsPerMetre = Infinity;
  const loaded: ReturnType<typeof model>[] = [],
    releases: ReturnType<typeof vi.fn>[] = [];
  const load = vi
    .spyOn(appearances, "loadCharacterModelAppearance")
    .mockImplementation(async (_appearance, _animation, _signal, options) => {
      const result = model(options?.detail ?? "full");
      loaded.push(result);
      return result;
    });
  const clip = vi
    .spyOn(animations, "acquireCharacterModelAnimation")
    .mockImplementation(() => {
      const release = vi.fn();
      releases.push(release);
      return { resource: Promise.resolve(new AnimationClip("walk", 1, [])), release };
    });
  vi.spyOn(telemetry, "reportRendererFailure").mockImplementation(() => {});
  const map = vi.fn((_duty: boolean): NormalizedSectorMap | undefined => undefined);
  const approachPixelsPerMetre = vi.fn(() => 0);
  const zoomingOut = vi.fn(() => false);
  const modelCeiling = vi.fn((): CharacterModelDetail => "full");
  const sound = vi.fn<(sound: TravelSound) => void>();
  const trackSurface = vi.fn<TrackSurface>(() => "snow");
  const terrain = { openWater: false };
  const actors = createWorldTravelActors({
    ...streets,
    standingOffset,
    zoomingOut,
    approachPixelsPerMetre,
    modelCeiling,
    footContacts: () => true,
    trackSurface,
    onMovementSound: sound,
    signal: controller.signal,
    invalidate: vi.fn(),
    pixelsPerMetre: () => pixelsPerMetre,
    surface,
    footing,
    flight,
    point: (_sector, x, y) => ({
      x: x * 3,
      y: terrain.openWater ? -WORLD_WATER_DROP : 0,
      z: -y * 3,
      openWater: terrain.openWater,
    }),
    map,
    near: (_point, radius) =>
      visibility === "near" || (visibility === "retained" && radius >= 10),
  });
  const snapshot: TravelActorsSnapshot = {
    sector: 724,
    grid: createHexGrid(40, 12, 12, { x: 0, y: 0 }),
    users: [
      {
        userId: own ? "viewer" : "other",
        longitude: 2,
        latitude: 2,
        status: "AWAKE",
        rank: "JONIN",
        experience: 0,
        allianceStatus: "NEUTRAL",
        curHealth: 100,
        maxHealth: 100,
        spriteAppearance: resolveSpriteAppearance({}),
      } as SectorUser,
    ],
    viewer: {
      userId: "viewer",
      rank: "JONIN",
      userQuests: [],
      questData: [],
    } as unknown as TravelActorsSnapshot["viewer"],
    showUsers: true,
    bracketFilter: null,
    unmarkedObjectiveIds: new Set<string>(),
  } satisfies TravelActorsSnapshot;
  actors.sync(snapshot);
  return {
    actors,
    terrain,
    sound,
    trackSurface,
    zoomingOut,
    approachPixelsPerMetre,
    modelCeiling,
    map,
    load,
    loaded,
    releases,
    clip,
    controller,
    snapshot,
    pickAt: (target: Mesh) => {
      const proxies = actors.proxies();
      for (const proxy of proxies) proxy.updateWorldMatrix(true, false);
      const origin = target.getWorldPosition(new Vector3());
      origin.z += 5;
      const ray = new Raycaster(origin, new Vector3(0, 0, -1));
      const [hit] = ray.intersectObjects(proxies);
      return hit && actors.hit(hit.object);
    },
    pixels: (value: number) => {
      pixelsPerMetre = value;
    },
    visible: (value: string) => {
      visibility = value;
    },
    update: (now: number) => actors.update(now, 1 / 60, false),
  };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("keeps firewood on its post and releases the woodpile when the post or scene leaves", () => {
  const { actors, snapshot, controller } = fixture(false, () => 1.5);
  const map = sectorMap(6, 6);
  const post = villagePost.parse({ side: 1, prop: "firewood" });
  map.anchors.push({ key: "yard", x: 2, y: 3, post });
  const { landmarks } = villageCast(map);
  const site = landmarks[0]!;
  expect(site).toMatchObject({ kind: "firewood", x: 2, y: 2 });
  actors.sync({ ...snapshot, landmarks });
  const pile = actors.container.getObjectByName("village-street-cargo");
  if (!(pile instanceof Mesh)) throw new Error("Missing firewood");
  const target = actors.landmark(site.key)!.root.position;
  expect(pile.getWorldPosition(new Vector3())).toEqual(target);
  const bounds = new Box3().setFromObject(pile);
  expect(bounds.min.y).toBeCloseTo(1.5);
  expect(bounds.max.y).toBeGreaterThan(2);
  const geometry = vi.spyOn(pile.geometry, "dispose");
  const material = vi.spyOn(pile.material, "dispose");
  const x = target.x;
  actors.sync({ ...snapshot, landmarks: [{ ...site, x: site.x + 1 }] });
  expect(pile.getWorldPosition(new Vector3()).x).toBeCloseTo(x + 3);
  expect(actors.landmark(site.key)?.root.position).toBe(target);
  actors.sync(snapshot);
  expect(actors.landmark(site.key)?.root.position).toBeUndefined();
  expect(geometry).toHaveBeenCalledTimes(1);
  expect(material).toHaveBeenCalledTimes(1);
  actors.sync({ ...snapshot, landmarks });
  const replacement = actors.container.getObjectByName("village-street-cargo");
  if (!(replacement instanceof Mesh)) throw new Error("Missing replacement firewood");
  const dispose = vi.spyOn(replacement.geometry, "dispose");
  controller.abort();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("places a visiting cat on the ground facing the player and removes it on departure", () => {
  const { actors, snapshot } = fixture(false, () => 1.5);
  const map = sectorMap(6, 6);
  const post = villagePost.parse({ side: 1, prop: "cat", propOnVisit: true });
  map.anchors.push({ key: "lane", x: 2, y: 3, post });
  const { landmarks } = villageCast(map);
  expect(landmarks[0]).toMatchObject({ onVisit: "lane", facing: 0 });
  actors.sync({ ...snapshot, landmarks });
  const cat = actors.container.getObjectByName("village-street-cargo");
  if (!(cat instanceof Mesh)) throw new Error("Missing cat");
  cat.updateWorldMatrix(true, false);
  expect(new Box3().setFromObject(cat).min.y).toBeCloseTo(1.5, 1);
  const dispose = vi.spyOn(cat.geometry, "dispose");
  actors.sync(snapshot);
  expect(dispose).toHaveBeenCalledTimes(1);
});

it.each([
  ["cart", 1, 0, true],
  ["cat", 0, 2, true],
  ["fieldComputer", 1, 0, true],
  ["noticeBoard", 1, 0, true],
  ["guardBoard", 0, 2, true],
  ["watchLamp", 1, 0, true],
  ["coldLamp", 0, 2, true],
  ["roadBell", 0, 2, undefined],
  ["boundBell", 1, 0, undefined],
  ["moonSignal", 0, 2, true],
  ["soundingBuoy", 1, 0, true],
  ["mooringBuoy", 0, 2, undefined],
  ["oilFlask", 1, 0, true],
  ["gingerCat", 1, 0, true],
  ["chewedRail", 1, 0, true],
  ["packGoat", 0, 2, true],
  ["iceCarving", 0, 2, true],
  ["inkCase", 1, 0, true],
  ["ledgerPacket", 1, 0, true],
  ["auditDesk", 1, 0, true],
  ["canalPost", 0, 2, true],
  ["archiveFiles", 1, 0, true],
  ["coalChute", 0, 2, true],
  ["sealedCargo", 1, 0, true],
  ["letterCrate", 0, 2, true],
  ["seedPotatoes", 1, 0, true],
  ["grainWall", 0, 2, undefined],
  ["grainDrop", 1, 0, undefined],
  ["passShutter", 0, 2, undefined],
  ["passWindow", 1, 0, undefined],
  ["raidStone", 1, 0, undefined],
  ["recoveryStone", 0, 2, undefined],
  ["blacksteelShard", 1, 0, undefined],
  ["resonantFork", 1, 0, undefined],
  ["shardCut", 0, 2, undefined],
  ["signalBeacon", 1, 0, undefined],
  ["darkBeacon", 0, 2, undefined],
  ["clawMarks", 0, 2, undefined],
  ["ironPlate", 1, 0, undefined],
  ["supplyPost", 0, 2, undefined],
  ["brokenPost", 1, 0, undefined],
  ["chalkOne", 0, 2, undefined],
  ["chalkTwo", 1, 0, undefined],
  ["chalkThree", 0, 2, undefined],
  ["chalkFour", 1, 0, undefined],
  ["mapStand", 0, 2, undefined],
  ["surveyDraft", 0, 2, undefined],
  ["koiPond", 1, 0, undefined],
  ["shrineFalls", 1, 0, undefined],
  ["satchelFalls", 0, 2, undefined],
  ["blossomBasket", 0, 2, true],
  ["taggedBasket", 0, 2, true],
  ["cutCherry", 0, 2, undefined],
  ["savedCherry", 1, 0, undefined],
  ["cornerChair", 1, 0, true],
  ["crestedPenguin", 0, 2, true],
  ["royalPenguin", 1, 0, undefined],
  ["penguin", 0, 2, true],
] as const)(
  "frames the full %s above the dialogue choices",
  (prop, side, facing, propOnVisit) => {
    const { actors, snapshot } = fixture(false, () => 1.5);
    const map = sectorMap(6, 6);
    const post = villagePost.parse({ side, prop, propOnVisit });
    map.anchors.push({ key: "garden", x: 2, y: 3, post });
    const { landmarks } = villageCast(map);
    expect(landmarks[0]).toMatchObject({
      onVisit: propOnVisit ? "garden" : undefined,
      facing,
    });
    actors.sync({ ...snapshot, landmarks });
    const site = actors.landmark(landmarks[0]!.key)!;
    expect(site.root.position).toEqual(new Vector3(6, 1.5, side ? -6 : -12));
    expect(site.closeUp).toBeTrue();
    expect(site.root.children).toHaveLength(1);
    const mesh = site.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error(`Missing ${prop}`);
    mesh.updateWorldMatrix(true, false);
    expect(new Box3().setFromObject(mesh).min.y).toBeCloseTo(1.5);
    const player = site.root.position
      .clone()
      .add(new Vector3(0, 0, side ? -3.46 : 3.46));
    const canvas = document.createElement("canvas");
    let width = 350;
    Object.defineProperties(canvas, {
      clientWidth: { get: () => width },
      clientHeight: { value: 840 },
    });
    const chase = createChaseCamera(canvas, 0, vi.fn());
    cleanups.push(chase.dispose);
    const positions = mesh.geometry.getAttribute("position");
    for (width of [350, 445, 480, 610, 700, 1440]) {
      chase.follow(player, 100, undefined, true, 0, 0, undefined, site);
      // Wide shots can put the player beside the frame instead of behind the camera.
      const foot = player.clone().applyMatrix4(chase.camera.matrixWorldInverse);
      if (site.detailScale && foot.z < 0)
        expect(Math.abs(player.clone().project(chase.camera).x)).toBeGreaterThan(1);
      else expect(foot.z).toBeGreaterThan(0);
      const frame = new Box3();
      const point = new Vector3();
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
        frame.expandByPoint(point.project(chase.camera));
      }
      expect(frame.min.x).toBeGreaterThan(-0.96);
      expect(frame.max.x).toBeLessThan(0.96);
      expect(frame.min.y).toBeGreaterThan(width <= 610 ? -0.3 : -0.55);
      expect(frame.max.y).toBeLessThan(0.96);
      const span = site.detailScale
        ? frame.max.x - frame.min.x
        : frame.max.y - frame.min.y;
      expect(span).toBeGreaterThan(0.65);
    }
  },
);

const narrowWidth = 350;
const narrowCamera = () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: narrowWidth },
    clientHeight: { value: 840 },
  });
  const chase = createChaseCamera(canvas, 0, vi.fn());
  cleanups.push(chase.dispose);
  return chase;
};

it("adds a separate white strip beside the first in the narrow recovery close-up", () => {
  const { actors, snapshot } = fixture();
  const chase = narrowCamera();
  const signal = (kind: "raidStone" | "recoveryStone") => {
    const stone = { key: "site", kind, x: 2, y: 3, facing: 2 } as const;
    actors.sync({ ...snapshot, landmarks: [stone] });
    const site = actors.landmark(stone.key)!;
    const player = site.root.position.clone().add(new Vector3(0, 0, 3.46));
    chase.follow(player, 100, undefined, true, 0, 0, undefined, site);
    const mesh = site.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error(`Missing ${kind}`);
    mesh.updateWorldMatrix(true, false);
    const colour = mesh.geometry.getAttribute("color");
    const positions = mesh.geometry.getAttribute("position");
    const left = new Box3(),
      right = new Box3();
    for (let i = 0; i < positions.count; i++) {
      if (Math.min(colour.getX(i), colour.getY(i), colour.getZ(i)) < 0.65) continue;
      const point = new Vector3().fromBufferAttribute(positions, i);
      const strip = point.x < 0.185 ? left : right;
      strip.expandByPoint(point.applyMatrix4(mesh.matrixWorld).project(chase.camera));
    }
    return { left, right };
  };
  const pending = signal("raidStone");
  expect(pending.right.isEmpty()).toBeTrue();
  const ready = signal("recoveryStone");
  expect(ready.left).toEqual(pending.left);
  for (const strip of [ready.left, ready.right]) {
    expect(strip.max.y - strip.min.y).toBeGreaterThan(0.35);
    expect(strip.max.x - strip.min.x).toBeGreaterThan(0.2);
  }
  expect(ready.right.min.x - ready.left.max.x).toBeGreaterThan(0.1);
});

it.each([false, true])(
  "keeps collection scenery beside the rolled tile through cancellation and return (third person %s)",
  async (thirdPerson) => {
    const { actors, snapshot, visible, update, pickAt, sound } = fixture(
      true,
      () => 1.5,
      (id) =>
        id === "viewer" ? { sector: 724, col: 2, row: 2, x: 0, z: 0 } : undefined,
    );
    vi.spyOn(billboards, "loadWorldBillboard").mockImplementation(async () => ({
      sprite: new Sprite(),
      dispose: vi.fn(),
    }));
    const objective = CollectItem.parse({
      id: "c1",
      task: "collect_item",
      image: "https://uploadthing.b-cdn.net/f/shard.webp",
      sectorType: "random",
      locationType: "random",
      collect_time_minutes: 0.5,
      collectProp: "blacksteelShard",
    });
    const quest = { id: "trail", content: { objectives: [objective] } };
    const tracker = QuestTracker.parse({
      id: quest.id,
      goals: [{ id: objective.id, done: false, sector: snapshot.sector }],
    });
    const viewer = {
      ...snapshot.viewer,
      sector: snapshot.sector,
      userQuests: [{ questId: quest.id, quest }],
      questData: [tracker],
    } as unknown as NonNullable<TravelActorsSnapshot["viewer"]>;
    const key = "quest:trail:c1";
    const goal = tracker.goals[0]!;
    const sync = (sector = snapshot.sector) => {
      actors.sync({ ...snapshot, viewer, sector, thirdPerson });
      return actors.landmark(key)?.root;
    };
    expect(sync()).toBeUndefined();
    goal.longitude = 2;
    goal.latitude = 2;
    const root = sync()!;
    expect(root.children[0]).toBeInstanceOf(Mesh);
    const bounds = new Box3().setFromObject(root);
    expect(bounds.min.y).toBeCloseTo(1.5);
    // A standing player clears the prop, which stays inside the portrait camera.
    expect(bounds.min.x).toBeGreaterThan(6.45);
    expect(bounds.max.x).toBeLessThan(7.3);
    for (const point of [bounds.min, bounds.max])
      expect(insideTravelCell({ x: point.x - 6, z: point.z + 6 })).toBe(true);
    expect(getQuestMapLocations(viewer, [])).toEqual([]);
    expect(getGlobeQuestGoals(viewer)[0]?.tile).toEqual({ col: 2, row: 2 });
    const structure = {
      active: true,
      questId: "other",
      objectiveId: objective.id,
      id: "quest:other:c1",
      sector: snapshot.sector + 1,
      longitude: 1,
      latitude: 1,
      name: "Tower",
      description: "",
      assetId: "tower",
      scale: 1,
    };
    snapshot.unmarkedObjectiveIds = getUnmarkedObjectiveIds([structure]);
    expect(sync() === root).toBe(true);
    expect(actors.records.has(key)).toBe(true);
    snapshot.unmarkedObjectiveIds = getUnmarkedObjectiveIds([
      { ...structure, sector: snapshot.sector },
    ]);
    expect(sync() === root).toBe(true);
    visible("near");
    update(1000);
    await settle();
    const player = actors.records.get("user:viewer")!;
    expect(player.placement.offset).toEqual({ x: 0, y: 0 });
    expect(billboards.loadWorldBillboard).not.toHaveBeenCalled();
    const marker = actors.records.get(key)!;
    marker.proxy.updateWorldMatrix(true, false);
    expect(
      new Box3()
        .setFromObject(marker.proxy)
        .containsPoint(bounds.getCenter(new Vector3())),
    ).toBe(true);
    expect(pickAt(player.proxy)).toMatchObject({
      type: "questMarker",
      questId: quest.id,
    });
    goal.timestamp = new Date(0).toISOString();
    goal.collectDeadline = new Date(30000).toISOString();
    expect(sync()).toBe(root);
    const reach = vi.fn();
    player.model!.work = reach;
    const pickup = { key, start: 0, deadline: 30000 };
    sound.mockClear();
    actors.update(2000, 0.02, false, undefined, 825, pickup);
    expect(player.yaw).toBeCloseTo(Math.PI / 2);
    expect(reach).toHaveBeenCalledWith(false, 0.5, 1);
    expect(sound).not.toHaveBeenCalled();
    reach.mockClear();
    actors.update(2050, 0.02, true, undefined, 875, pickup);
    actors.update(2100, 0.02, false, undefined, 30000, pickup);
    actors.update(2150, 0.02, false, undefined, 925, { ...pickup, key: "another" });
    actors.update(2200, 0.02, false, undefined, 975);
    goal.longitude = 3;
    expect(sync()).toBe(root);
    actors.update(2250, 0.02, false, undefined, 1025, pickup);
    goal.longitude = 2;
    expect(reach).not.toHaveBeenCalled();
    if (thirdPerson) {
      // A late arrival should give the kneeling player room beside the shard.
      const bystanders = ["other0", "other1"];
      for (const userId of bystanders)
        snapshot.users.push({ ...snapshot.users[0]!, userId });
      sync();
      for (let i = 0; i < 30; i++)
        actors.update(2300 + i * 20, 0.02, false, undefined, 1100 + i * 20, pickup);
      for (const id of bystanders) {
        const at = actors.records.get(`user:${id}`)!.root.position;
        expect(bounds.distanceToPoint(at)).toBeGreaterThan(0.7);
      }
    }
    delete goal.timestamp;
    delete goal.collectDeadline;
    expect(sync()).toBe(root);
    expect(sync(snapshot.sector + 1)).toBeUndefined();
    expect(root.parent).toBeNull();
    const recovered = sync()!;
    expect(recovered.position).toEqual(root.position);
    goal.done = true;
    expect(sync()).toBeUndefined();
    expect(recovered.parent).toBeNull();
    expect(actors.records.has(key)).toBe(false);
    goal.done = false;
    snapshot.unmarkedObjectiveIds = getUnmarkedObjectiveIds([
      {
        ...structure,
        questId: quest.id,
        id: "quest:trail:d1",
        sector: snapshot.sector,
      },
    ]);
    expect(sync()).toBeUndefined();
    expect(actors.records.has(key)).toBe(false);
    snapshot.unmarkedObjectiveIds = getUnmarkedObjectiveIds([], [objective.id]);
    expect(sync()).toBeUndefined();
    expect(actors.records.has(key)).toBe(false);
  },
);

it.each([
  trackerKessenObjective("card"),
  trackerChallengeObjective("tower"),
  trackerStormObjective("cloud"),
  trackerBladeObjective("dagger"),
])("places a $task charm at the rolled site only while it can be played", (base) => {
  const { actors, snapshot } = fixture(true);
  const objective = {
    ...base,
    sectorType: "random",
    locationType: "random",
    image: "https://uploadthing.b-cdn.net/f/mark.webp",
  };
  const quest = { id: "board", content: { objectives: [objective] } };
  const goal = {
    id: base.id,
    done: false,
    sector: snapshot.sector,
    longitude: 2,
    latitude: 2,
  };
  const tracker = { id: quest.id, goals: [goal] };
  const viewer = {
    ...snapshot.viewer,
    sector: snapshot.sector,
    userQuests: [{ questId: quest.id, quest }],
    questData: [tracker],
  } as unknown as NonNullable<TravelActorsSnapshot["viewer"]>;
  const key = `quest:board:${base.id}`;
  // The authored placeholder can itself be a valid tile.
  objective.sector = snapshot.sector;
  objective.longitude = 2;
  objective.latitude = 2;
  actors.sync({
    ...snapshot,
    viewer: {
      ...viewer,
      questData: [QuestTracker.parse({ id: quest.id, goals: [{ id: base.id }] })],
    },
  });
  expect(actors.landmark(key)).toBeUndefined();
  actors.sync({ ...snapshot, viewer });
  expect(actors.landmark(key)?.root).toBeDefined();
  expect(actors.records.get(key)?.placement.objective?.hasProp).toBe(true);
  objective.hideLocation = true;
  actors.sync({ ...snapshot, viewer });
  expect(actors.landmark(key)).toBeUndefined();
  expect(actors.records.has(key)).toBe(false);
  objective.hideLocation = false;
  goal.done = true;
  actors.sync({ ...snapshot, viewer });
  expect(actors.landmark(key)).toBeUndefined();
});

it.each(["mooringBuoy", "letterCrate", ...arrivalProps] as const)(
  "shows %s beside its active marker until the objective is complete",
  (prop) => {
    const { actors, snapshot } = fixture(true);
    const position = {
      id: "drop",
      sectorType: "specific",
      locationType: "specific",
      sector: snapshot.sector,
      longitude: 2,
      latitude: 2,
    };
    const objective =
      prop === "mooringBuoy" || prop === "letterCrate"
        ? DeliverItem.parse({
            ...position,
            task: "deliver_item",
            image: "https://uploadthing.b-cdn.net/f/mark.webp",
            deliveryProp: prop,
          })
        : MoveToObjective.parse({
            ...position,
            task: "move_to_location",
            image: "https://uploadthing.b-cdn.net/f/mark.webp",
            arrivalProp: prop,
          });
    const quest = { id: "roll", content: { objectives: [objective] } };
    const tracker = QuestTracker.parse({ id: quest.id, goals: [{ id: objective.id }] });
    const viewer = {
      ...snapshot.viewer,
      sector: snapshot.sector,
      userQuests: [{ questId: quest.id, quest }],
      questData: [tracker],
    } as unknown as NonNullable<TravelActorsSnapshot["viewer"]>;
    const key = "quest:roll:drop";
    actors.sync({ ...snapshot, viewer });
    expect(actors.landmark(key)?.root).toBeDefined();
    expect(actors.records.get(key)?.placement.objective?.hasProp).toBe(true);
    tracker.goals[0]!.done = true;
    actors.sync({ ...snapshot, viewer });
    expect(actors.landmark(key)).toBeUndefined();
  },
);

it("leaves a field letter in the logbook when it inherits the previous tile", () => {
  const { actors, snapshot } = fixture(true);
  const quest = letterQuest();
  const letter = quest.content.objectives[1]!;
  Object.assign(letter, { image: "https://uploadthing.b-cdn.net/f/reply.webp" });
  const tracker = QuestTracker.parse({
    id: quest.id,
    goals: [
      { id: "open", done: true, selectedNextObjectiveId: "read" },
      { id: "read", done: false, sector: snapshot.sector, longitude: 2, latitude: 2 },
    ],
  });
  const viewer = {
    ...snapshot.viewer,
    sector: snapshot.sector,
    userQuests: [{ questId: quest.id, quest }],
    questData: [tracker],
  } as unknown as NonNullable<TravelActorsSnapshot["viewer"]>;
  const key = "quest:letter:read";
  actors.sync({ ...snapshot, viewer });
  expect(actors.records.has(key)).toBe(false);
  // A location-bound dialogue keeps its ordinary map marker.
  Object.assign(letter, { overworldPlacementId: "merchant" });
  actors.sync({ ...snapshot, viewer });
  expect(actors.records.has(key)).toBe(true);
});

it("leaves the red cord and brass bell in place when the unlit shard comes free", () => {
  const { actors, snapshot } = fixture();
  const mount = (kind: "blacksteelShard" | "shardCut") => {
    const site = { key: "cut", kind, x: 2, y: 3, facing: 2 } as const;
    actors.sync({ ...snapshot, landmarks: [site] });
    const mesh = actors.landmark(site.key)!.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error(`Missing ${kind}`);
    const colour = mesh.geometry.getAttribute("color");
    const positions = mesh.geometry.getAttribute("position");
    const uv = mesh.geometry.getAttribute("uv");
    const cord = new Box3(),
      bell = new Box3(),
      veins = new Box3();
    const point = new Vector3();
    for (let i = 0; i < positions.count; i++) {
      const r = colour.getX(i),
        g = colour.getY(i),
        b = colour.getZ(i);
      point.fromBufferAttribute(positions, i);
      if (r > 0.5 && g < 0.1) cord.expandByPoint(point);
      if (r > 0.5 && g > 0.3) bell.expandByPoint(point);
      if (b > r && r > 2 * g) {
        veins.expandByPoint(point);
        expect(uv.getY(i)).toBe(0);
        expect(uv.getX(i)).toBe(0);
      }
    }
    return { cord, bell, veins };
  };
  const embedded = mount("blacksteelShard");
  expect(embedded.veins.max.y - embedded.veins.min.y).toBeGreaterThan(0.35);
  expect(embedded.cord.max.x - embedded.cord.min.x).toBeGreaterThan(0.35);
  expect(embedded.bell.max.x - embedded.bell.min.x).toBeGreaterThan(0.12);
  expect(embedded.bell.max.y).toBeCloseTo(embedded.cord.min.y);
  const extracted = mount("shardCut");
  expect(extracted.veins.isEmpty()).toBeTrue();
  expect(extracted.cord).toEqual(embedded.cord);
  expect(extracted.bell).toEqual(embedded.bell);
});

const replacePendingProp = (
  pendingProp: NonNullable<VillagePost["prop"]>,
  prop: NonNullable<VillagePost["prop"]>,
) => {
  const { actors, snapshot } = fixture();
  const map = sectorMap(6, 6);
  const post = villagePost.parse({ side: 1, prop });
  map.anchors.push({ key: "cut", x: 2, y: 3, post });
  const mount = (scene: NormalizedSectorMap) => {
    const { landmarks } = villageCast(scene);
    actors.sync({ ...snapshot, landmarks });
    const mesh = actors.landmark(landmarks[0]!.key)!.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error(`Missing ${prop}`);
    return mesh;
  };
  const pending = mount(stagePendingProps(map, [{ anchor: "cut", pendingProp }]));
  const permanent = mount(map);
  expect(pending.parent).toBeNull();
  return { pending, permanent };
};

const removePendingProp = (
  pendingProp: NonNullable<VillagePost["prop"]>,
  prop: NonNullable<VillagePost["prop"]>,
) => {
  const { pending, permanent: empty } = replacePendingProp(pendingProp, prop);
  for (const name of ["position", "color"]) {
    const original = pending.geometry.getAttribute(name).array;
    const remaining = empty.geometry.getAttribute(name).array;
    expect(remaining.length).toBeLessThan(original.length);
    expect(original.subarray(0, remaining.length)).toEqual(remaining);
  }
  return { pending, empty };
};

const front = (mesh: Mesh, x: number, y: number) => {
  const ray = new Raycaster(new Vector3(x, y, 1), new Vector3(0, 0, -1));
  const hit = ray.intersectObject(mesh)[0]!;
  const colour = mesh.geometry.getAttribute("color");
  return {
    z: hit.point.z,
    colour: new Vector3().fromBufferAttribute(colour, hit.face!.a),
    uv: hit.uv!,
  };
};

it("frames two inward crescents, a full moon and the trip bell at 350px", () => {
  const { actors, snapshot } = fixture();
  const chase = narrowCamera();
  const rack = { key: "rack", kind: "moonSignal", x: 2, y: 3, facing: 2 } as const;
  actors.sync({ ...snapshot, landmarks: [rack] });
  const site = actors.landmark(rack.key)!;
  const player = site.root.position.clone().add(new Vector3(0, 0, 3.46));
  chase.follow(player, 100, undefined, true, 0, 0, undefined, site);
  const mesh = site.root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing patrol signal rack");
  expect(mesh.geometry.index?.count).toBeLessThan(3 * 1000);
  mesh.updateWorldMatrix(true, false);
  const model = new Mesh(mesh.geometry, mesh.material);
  const ivoryX = (x: number, y: number) => {
    const { colour, z } = front(model, x, y);
    expect(Math.min(colour.x, colour.y, colour.z)).toBeGreaterThan(0.7);
    const point = new Vector3(x, y, z)
      .applyMatrix4(mesh.matrixWorld)
      .project(chase.camera);
    return ((point.x + 1) * narrowWidth) / 2;
  };
  ivoryX(0, 0.5);
  expect(ivoryX(0.094, 0.5) - ivoryX(-0.094, 0.5)).toBeGreaterThan(40);
  for (const s of [-1, 1]) {
    const outer = ivoryX(s * 0.41, 0.5);
    for (const y of [0.4, 0.6])
      expect(Math.abs(outer - ivoryX(s * 0.304, y))).toBeGreaterThan(20);
    expect(front(model, s * 0.304, 0.5).colour.x).toBeLessThan(0.1);
    const cord = front(model, s * 0.23, 0.269).colour;
    expect(cord.x).toBeGreaterThan(0.8);
    expect(cord.y).toBeLessThan(0.05);
  }
  const bell = front(model, 0, 0.174).colour;
  expect(bell.x).toBeGreaterThan(0.9);
  expect(bell.y).toBeGreaterThan(0.5);
});

it("floats the sounding buoy through the ocean surface with its sealed tube in reach", () => {
  let deck = false;
  const { actors, snapshot, terrain } = fixture(false, (_x, _z, height) =>
    deck ? 0.1 : height,
  );
  terrain.openWater = true;
  const buoy = { key: "buoy", kind: "soundingBuoy", x: 5, y: 5, facing: 2 } as const;
  const visit = { ...snapshot, landmarks: [buoy] };
  actors.sync(visit);
  const site = actors.landmark(buoy.key)!;
  const mesh = site.root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing sounding buoy");
  expect(mesh.geometry.index?.count).toBeLessThan(3 * 1000);
  mesh.updateWorldMatrix(true, false);
  const bounds = new Box3().setFromObject(mesh);
  const water = -WORLD_WATER_DROP;
  expect(bounds.min.y).toBeLessThan(water - 0.08);
  expect(bounds.max.y - water).toBeCloseTo(1.1, 1);
  const model = new Mesh(mesh.geometry, mesh.material);
  const line = water - site.root.position.y;
  for (const x of [-0.33, 0.33]) expect(front(model, x, line).z).toBeGreaterThan(0.2);
  const tube = front(model, 0, 0.404);
  expect(tube.colour.z).toBeGreaterThan(5 * tube.colour.x);
  for (const x of [-0.119, 0.119])
    expect(front(model, x, 0.404).z).toBeGreaterThan(tube.z);
  const wax = front(model, 0.19, 0.404);
  expect(wax.colour.x).toBeGreaterThan(0.8);
  expect(wax.colour.y).toBeLessThan(0.05);
  expect(wax.z).toBeGreaterThan(tube.z);
  expect(front(model, 0, 0.55).colour.z).toBeGreaterThan(0.8);
  expect(front(model, 0, 0.73).colour).toEqual(wax.colour);

  deck = true;
  actors.sync(visit);
  expect(site.root.position.y).toBeCloseTo(0.1);
  actors.sync(snapshot);
  expect(mesh.parent).toBeNull();
});

it("removes the data tube and both lashings while the mooring line stays attached", () => {
  const { pending, empty } = removePendingProp("soundingBuoy", "mooringBuoy");
  const loaded = new Mesh(pending.geometry, pending.material);
  const bare = new Mesh(empty.geometry, empty.material);
  for (const x of [-0.119, 0, 0.119]) {
    expect(front(loaded, x, 0.404).z).toBeGreaterThan(0.4);
    expect(front(bare, x, 0.404).z).toBeLessThan(0.25);
  }
  expect(front(bare, -0.299, 0.669)).toEqual(front(loaded, -0.299, 0.669));
});

it("clears the payment box and paper, leaving the ledge and loose stone between the sacks", () => {
  const { pending, empty } = removePendingProp("grainDrop", "grainWall");
  const drop = new Mesh(pending.geometry, pending.material);
  const wall = new Mesh(empty.geometry, empty.material);
  const stone = front(wall, 0, 0.38);
  const ledge = front(wall, 0, 0.28);
  const strap = front(drop, -0.076, 0.38);
  const paper = front(drop, 0.085, 0.481);
  expect(stone.z).toBeLessThan(front(wall, -0.2, 0.38).z);
  expect(strap.colour.x).toBeGreaterThan(0.9);
  expect(strap.z).toBeLessThan(ledge.z);
  expect(paper.colour.z).toBeGreaterThan(0.8);
  expect(paper.z).toBeLessThan(strap.z);
  expect(paper.z).toBeGreaterThan(stone.z);
});

it("replaces the red rope with a cloth sling and bamboo stake under the same blossoms", () => {
  const { pending, permanent } = replacePendingProp("cutCherry", "savedCherry");
  const flowers = (mesh: Mesh) => {
    expect(mesh.geometry.index?.count).toBeLessThan(900 * 3);
    const colour = mesh.geometry.getAttribute("color");
    const positions = mesh.geometry.getAttribute("position");
    const petals = [];
    for (let i = 0; i < positions.count; i++) {
      if (positions.getY(i) > 0.85 && colour.getX(i) > 0.95 && colour.getZ(i) > 0.3)
        petals.push(new Vector3().fromBufferAttribute(positions, i));
    }
    return petals;
  };
  const canopy = flowers(pending);
  expect(new Box3().setFromPoints(canopy).getSize(new Vector3()).x).toBeGreaterThan(1);
  expect(flowers(permanent)).toEqual(canopy);

  const bound = new Mesh(pending.geometry, pending.material);
  const saved = new Mesh(permanent.geometry, permanent.material);
  for (const height of [0.1, 0.8]) {
    const bamboo = front(saved, 0.34, height).colour;
    expect(bamboo.y).toBeGreaterThan(bamboo.x);
  }
  // Sample the front and both sides of the binding, including the outer edge of the stake.
  for (const s of [0, -1, 1]) {
    for (const model of [bound, saved]) {
      model.rotation.y = (s * Math.PI) / 2;
      model.updateMatrixWorld();
    }
    const x = s ? s * 0.075 : 0.19;
    const rope = front(bound, x, 0.68).colour;
    expect(rope.x).toBeGreaterThan(0.35);
    expect(rope.y).toBeLessThan(0.1);
    const cloth = front(saved, x, 0.68).colour;
    expect(Math.min(cloth.x, cloth.y, cloth.z)).toBeGreaterThan(0.8);
  }
});

it("exposes the sealed letter through the drop side with all six lid nails in place", () => {
  const { actors, snapshot } = fixture();
  const crate = { key: "cargo", kind: "letterCrate", x: 2, y: 3, facing: 2 } as const;
  actors.sync({ ...snapshot, landmarks: [crate] });
  const site = actors.landmark(crate.key)!;
  const mesh = site.root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing letter crate");
  expect(mesh.geometry.index?.count).toBeLessThan(3 * 700);
  mesh.updateWorldMatrix(true, false);
  const model = new Mesh(mesh.geometry, mesh.material);
  const top = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (const x of [-0.405, 0.405]) {
    for (const z of [-0.446, -0.2, 0.046]) {
      top.ray.origin.set(x, 2, z);
      const nail = top.intersectObject(model)[0]!;
      expect(nail.point.y).toBeGreaterThan(0.96);
      expect(mesh.geometry.getAttribute("color").getX(nail.face!.a)).toBeLessThan(0.3);
    }
  }
  const paper = front(model, 0.23, 0.433);
  expect(paper.colour.y).toBeGreaterThan(0.9);
  expect(front(model, 0.38, 0.433).z).toBeLessThan(paper.z);
  expect(front(model, 0, 0.1).z).toBeGreaterThan(0.4);
  const chase = narrowCamera();
  const player = site.root.position.clone().add(new Vector3(0, 0, 3.46));
  chase.follow(player, 100, undefined, true, 0, 0, undefined, site);
  const wax = (x: number) => {
    const { colour, z } = front(model, x, 0.433);
    expect(colour.x).toBeGreaterThan(0.8);
    expect(colour.y).toBeLessThan(0.05);
    return new Vector3(x, 0.433, z).applyMatrix4(mesh.matrixWorld).project(chase.camera)
      .x;
  };
  expect(((wax(0.047) - wax(-0.047)) * narrowWidth) / 2).toBeGreaterThan(18);
});

const staffedDetail = (kind: "auditDesk" | "canalPost") => {
  const { actors, snapshot } = fixture();
  const prop = {
    key: kind,
    kind,
    x: 2,
    y: 3,
    facing: 2,
    besideResident: true,
  } as const;
  actors.sync({ ...snapshot, landmarks: [prop] });
  const site = actors.landmark(prop.key)!;
  const mesh = site.root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error(`Missing ${kind}`);
  expect(mesh.geometry.index?.count).toBeLessThan(3 * 400);
  mesh.updateWorldMatrix(true, false);
  const resident = new Vector3(6, 0, -9);
  expect(new Box3().setFromObject(mesh).min.x - resident.x).toBeGreaterThan(0.4);
  const chase = narrowCamera();
  chase.follow(
    resident.add(new Vector3(0, 0, 3.46)),
    100,
    undefined,
    true,
    0,
    0,
    undefined,
    site,
  );
  return { mesh, chase, model: new Mesh(mesh.geometry, mesh.material) };
};

it("shows exactly four separate brass tags between the canal wave and level marks", () => {
  const { mesh, chase, model } = staffedDetail("canalPost");
  expect(front(model, 0, 0.912).colour.z).toBeGreaterThan(0.9);
  for (let i = 0; i < 7; i++)
    expect(front(model, -0.09, 0.163 + i * 0.046).colour.x).toBeGreaterThan(0.8);
  // Count uninterrupted spans of brass across the face above the engraved lines.
  const tags: number[][] = [];
  let span: number[] | undefined;
  for (let i = -36; i <= 36; i++) {
    const x = i / 100;
    const { colour, z } = front(model, x, 0.612);
    if (colour.x < 0.85 || colour.y < 0.45 || colour.z > 0.15) {
      span = undefined;
      continue;
    }
    if (!span) {
      span = [];
      tags.push(span);
    }
    const at = new Vector3(x, 0.612, z)
      .applyMatrix4(mesh.matrixWorld)
      .project(chase.camera);
    span.push(((at.x + 1) * narrowWidth) / 2);
  }
  expect(tags).toHaveLength(4);
  let end = 0;
  for (const tag of tags) {
    expect(tag[0]! - end).toBeGreaterThan(8);
    expect(tag.at(-1)! - tag[0]!).toBeGreaterThan(20);
    end = tag.at(-1)!;
  }
  expect(end).toBeLessThan(narrowWidth);
});

it("keeps five vermilion seals visible beside the ledger fold at a staffed post", () => {
  const { mesh, chase, model } = staffedDetail("auditDesk");
  let last = 0;
  for (let i = 0; i < 5; i++) {
    const y = 0.742 + 0.05 * i;
    const seal = front(model, 0.042, y);
    expect(seal.colour.x).toBeGreaterThan(0.8);
    expect(seal.colour.y).toBeLessThan(0.05);
    expect(front(model, 0.16, y + 0.01).colour.x).toBeLessThan(0.1);
    const at = new Vector3(0.042, y, seal.z)
      .applyMatrix4(mesh.matrixWorld)
      .project(chase.camera);
    expect(Math.abs(at.x)).toBeLessThan(0.3);
    expect(at.y).toBeLessThan(0.95);
    expect(at.y - last).toBeGreaterThan(0.03);
    last = at.y;
  }
});

it("lights the autumn index and leaves a dark passage behind the spilled coal on visits", () => {
  const { actors, snapshot } = fixture();
  const visit = (prop: "archiveFiles" | "coalChute") => {
    const map = sectorMap(6, 6);
    const post = villagePost.parse({ side: 0, prop, propOnVisit: true });
    map.anchors.push({ key: prop, x: 2, y: 3, post });
    const { landmarks } = villageCast(map);
    actors.sync({ ...snapshot, landmarks });
    const mesh = actors.landmark(landmarks[0]!.key)!.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error(`Missing ${prop}`);
    expect(mesh.geometry.index?.count).toBeLessThan(900 * 3);
    return {
      mesh,
      model: new Mesh(mesh.geometry, mesh.material),
      light: compile(mesh.material).uniforms.streetLight?.value,
    };
  };
  const desk = visit("archiveFiles");
  expect(desk.light).toBe(1);
  expect(front(desk.model, 0.353, 0.97).uv.y).toBeGreaterThan(0.5);
  const leaf = front(desk.model, 0.02, 0.97).colour;
  expect(leaf.x).toBeGreaterThan(0.9);
  expect(leaf.y).toBeLessThan(0.25);
  const brass = front(desk.model, 0.05, 0.426);
  expect(brass.colour.y).toBeGreaterThan(0.5);
  expect(front(desk.model, 0, 0.426).colour.x).toBeLessThan(0.1);
  const tie = front(desk.model, 0, 0.565);
  expect(tie.colour.x).toBeGreaterThan(10 * tie.colour.y);
  expect(tie.z).toBeLessThan(brass.z);
  expect(tie.z).toBeGreaterThan(front(desk.model, 0, 0.16).z);

  const chute = visit("coalChute");
  expect(desk.mesh.parent).toBeNull();
  expect(chute.light).toBe(0);
  const passage = front(chute.model, 0, 0.375);
  const coal = front(chute.model, -0.33, 0.05);
  expect(passage.colour.z).toBeLessThan(0.02);
  expect(coal.colour.z).toBeLessThan(0.1);
  expect(coal.z - passage.z).toBeGreaterThan(0.6);
  expect(front(chute.model, 0.09, 0.685).z).toBeGreaterThan(0.35);
  actors.sync(snapshot);
  expect(chute.mesh.parent).toBeNull();
});

it("frames a low speaking creature above the replies, measuring its pose only on entry", () => {
  const mesh = new Mesh(new BoxGeometry(0.35, 0.44, 1.68), new MeshBasicMaterial());
  const foot = new Vector3(3, 5, 6);
  mesh.position.copy(foot).y += 0.28;
  const read = vi.spyOn(mesh, "getVertexPosition");
  const canvas = document.createElement("canvas");
  const chase = createChaseCamera(canvas, 0, vi.fn());
  for (const [width, height] of [
    [390, 844],
    [592, 640],
    [1200, 865],
  ] as const) {
    Object.defineProperties(canvas, {
      clientWidth: { configurable: true, value: width },
      clientHeight: { configurable: true, value: height },
    });
    let count = 0;
    for (let frame = 1; frame <= 3; frame++) {
      chase.follow(foot, frame * 100, undefined, true, 0, 0, foot, undefined, 0, mesh);
      if (frame === 1) count = read.mock.calls.length;
      expect(read.mock.calls.length).toBe(count);
    }
    expect(count).toBe(mesh.geometry.attributes.position!.count);
    const centre = mesh.position.clone().project(chase.camera);
    expect(centre.y).toBeGreaterThan(0.29);
    expect(centre.y).toBeLessThan(0.65);
    expect(chase.obscuresSpeaker(foot)).toBe(true);
    expect(chase.obscuresSpeaker(foot.clone().add(new Vector3(0.82, 0, 0)))).toBe(true);
    expect(chase.obscuresSpeaker(foot.clone().add(new Vector3(3, 0, 0)))).toBe(false);
    for (const z of [-0.84, 0.84]) {
      const tip = mesh.position
        .clone()
        .add(new Vector3(0, 0, z))
        .project(chase.camera);
      expect(Math.abs(tip.x)).toBeLessThan(1);
      expect(tip.y).toBeGreaterThan(0.2);
    }
  }
  chase.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it("faces a remote briefing out of the pass window and a nearby listener directly", () => {
  const f = fixture(true);
  const map = sectorMap(12, 12);
  const post = villagePost.parse({
    side: 2,
    prop: "passWindow",
    resident: dutyOfficer,
  });
  map.anchors.push({ key: "pass", x: 9, y: 7, post });
  const { actors, landmarks } = villageCast(map);
  const key = landmarks[0]!.key;
  const placeListener = (viewer: SectorUser) =>
    f.actors.sync({
      ...f.snapshot,
      users: [viewer, ...actors],
      landmarks,
      speaker: { key, since: 0, silent: false },
    });
  const viewer = f.snapshot.users[0]!;
  placeListener(viewer);
  f.update(100);
  const keeper = f.actors.records.get(key)!;
  const listener = f.actors.records.get("user:viewer")!.root.position;
  const desk = f.actors.landmark(key)!.root;
  expect(keeper.yaw).toBeCloseTo(desk.rotation.y);
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const foot = keeper.root.position;
  chase.follow(listener, 100, undefined, true, 0, 0, foot, undefined, keeper.yaw);
  const view = chase.camera.position.clone().sub(foot).setY(0);
  expect(view.dot(listener.clone().sub(foot))).toBeLessThan(0);
  const centre = foot.clone().setY(foot.y + 1.37);
  const ray = new Raycaster(
    centre,
    chase.camera.position.clone().sub(centre).normalize(),
  );
  expect(ray.ray.intersectsBox(new Box3().setFromObject(desk))).toBeFalse();
  chase.dispose();
  placeListener({ ...viewer, longitude: 8, latitude: 7 });
  f.update(200);
  f.update(300);
  expect(keeper.yaw).toBeCloseTo(0);
});

it("opens the barred pass window beside its resident, lighting the lantern and exposing the register", () => {
  const f = fixture();
  const map = sectorMap(6, 6);
  const post = villagePost.parse({
    side: 0,
    prop: "passWindow",
    resident: dutyOfficer,
  });
  map.anchors.push({ key: "pass", x: 2, y: 3, post });
  const mount = (scene: NormalizedSectorMap) => {
    const { actors, landmarks } = villageCast(scene);
    f.actors.sync({ ...f.snapshot, users: actors, landmarks });
    f.update(100);
    const key = landmarks[0]!.key;
    const { root } = f.actors.landmark(key)!;
    const resident = f.actors.records.get(key)!;
    expect(root.position.distanceTo(resident.root.position)).toBeCloseTo(1.28);
    expect(root.children).toHaveLength(1);
    const mesh = root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error("Missing pass window");
    // Sample the local front with picking enabled.
    const model = new Mesh(mesh.geometry, mesh.material);
    const bounds = new Box3().setFromObject(model);
    expect(bounds.min.y).toBeCloseTo(0);
    expect(bounds.max.y).toBeCloseTo(2.08);
    expect(bounds.getSize(new Vector3()).x).toBeCloseTo(1.7);
    expect(bounds.getSize(new Vector3()).z).toBeCloseTo(0.95);
    const lamp = front(model, 0.635, 1.34);
    expect(lamp.uv.y).toBeGreaterThan(0.5);
    expect(lamp.colour.x).toBeGreaterThan(10 * lamp.colour.y);
    return { mesh, model, light: compile(mesh.material).uniforms.streetLight?.value };
  };
  const shut = mount(
    stagePendingProps(map, [{ anchor: "pass", pendingProp: "passShutter" }]),
  );
  expect(shut.light).toBe(0);
  for (const x of [-0.36, 0.36]) {
    const brass = front(shut.model, x, 1.21);
    expect(brass.colour.x).toBeGreaterThan(0.9);
    expect(brass.colour.y).toBeGreaterThan(0.5);
    expect(brass.z).toBeGreaterThan(front(shut.model, 0, 1.21).z);
    for (const y of [1.06, 1.35])
      expect(front(shut.model, x, y).z).toBeGreaterThan(brass.z);
  }
  const open = mount(map);
  expect(shut.mesh.parent).toBeNull();
  expect(open.light).toBe(1);
  for (const x of [-0.36, 0, 0.36])
    expect(front(open.model, x, 1.21).z).toBeLessThan(-0.2);
  const page = front(open.model, 0.06, 0.935);
  expect(page.z).toBeGreaterThan(0.2);
  expect(page.colour.z).toBeGreaterThan(0.6);
  expect(front(shut.model, 0.06, 0.935).z).toBeLessThan(page.z);
});

it("removes both tuning fork prongs without changing the split stone or bell", () => {
  const { pending: fork, empty } = removePendingProp("resonantFork", "shardCut");
  const positions = fork.geometry.getAttribute("position");
  const left = new Box3(),
    right = new Box3();
  for (let i = 0; i < positions.count; i++) {
    if (positions.getY(i) < 0.6) continue;
    const point = new Vector3().fromBufferAttribute(positions, i);
    (point.x < 0 ? left : right).expandByPoint(point);
  }
  expect(left.isEmpty()).toBeFalse();
  expect(right.isEmpty()).toBeFalse();
  expect(right.min.x - left.max.x).toBeGreaterThan(0.06);
  expect(new Box3().setFromObject(empty).max.y).toBeLessThan(0.6);
});

it("lifts the wolf plate and its entire violet seam off the broken post", () => {
  const { pending, empty } = removePendingProp("ironPlate", "brokenPost");
  const violet = (mesh: Mesh) => {
    const colour = mesh.geometry.getAttribute("color");
    const positions = mesh.geometry.getAttribute("position");
    const bounds = new Box3();
    for (let i = 0; i < colour.count; i++) {
      if (colour.getZ(i) > 0.9)
        bounds.expandByPoint(new Vector3().fromBufferAttribute(positions, i));
    }
    return bounds;
  };
  const seam = violet(pending);
  expect(seam.max.y - seam.min.y).toBeGreaterThan(0.2);
  expect(seam.max.x - seam.min.x).toBeGreaterThan(0.14);
  expect(violet(empty).isEmpty()).toBeTrue();
});

it("takes the three violet seals and brass bell together, leaving the splinters", () => {
  const { pending, empty } = removePendingProp("supplyPost", "brokenPost");
  empty.geometry.computeBoundingBox();
  const post = empty.geometry.boundingBox!;
  const model = new Mesh(pending.geometry, pending.material);
  const colour = model.geometry.getAttribute("color");
  const top = new Raycaster(new Vector3(0, 1, 0.175), new Vector3(0, -1, 0));
  const seals = new Set<number>();
  for (const x of [-0.14, 0, 0.14]) {
    top.ray.origin.x = x;
    const hit = top.intersectObject(model)[0]!;
    expect(colour.getZ(hit.face!.a)).toBeGreaterThan(0.85);
    seals.add(hit.point.y);
  }
  expect(seals.size).toBe(3);
  expect(Math.max(...seals)).toBeLessThan(post.max.y);
  const front = new Raycaster(new Vector3(0.036, 0.12, 1), new Vector3(0, 0, -1));
  const bell = front.intersectObject(model)[0]!;
  expect(colour.getY(bell.face!.a)).toBeGreaterThan(0.5);
  expect(bell.point.z).toBeGreaterThan(post.max.z);
});

it("exposes the socket and darkens the recessed signal when the beacon cap is lifted", () => {
  const { pending, empty } = removePendingProp("signalBeacon", "darkBeacon");
  const sample = (mesh: Mesh) => {
    const model = new Mesh(mesh.geometry, mesh.material);
    const colour = model.geometry.getAttribute("color");
    const front = new Raycaster(new Vector3(0, 0.52, 1), new Vector3(0, 0, -1));
    const slit = front.intersectObject(model)[0]!;
    front.ray.origin.x = 0.1;
    const mark = front.intersectObject(model)[0]!;
    expect(slit.point.z).toBeLessThan(mark.point.z);
    expect(colour.getX(mark.face!.a)).toBeGreaterThan(0.9);
    const top = new Raycaster(new Vector3(0, 2, 0), new Vector3(0, -1, 0));
    const centre = top.intersectObject(model)[0]!.point.y;
    top.ray.origin.x = 0.13;
    const rim = top.intersectObject(model)[0]!.point.y;
    return { blue: colour.getZ(slit.face!.a), centre, rim };
  };
  const lit = sample(pending);
  expect(lit.blue).toBeGreaterThan(0.9);
  expect(lit.centre).toBeGreaterThan(lit.rim);
  const dark = sample(empty);
  expect(dark.blue).toBeLessThan(0.1);
  expect(dark.centre).toBeLessThan(dark.rim);
});

it.each([
  ["chalkOne", 1],
  ["chalkTwo", 2],
  ["chalkThree", 3],
  ["chalkFour", 4],
] as const)("shows the %s tally on the approach side of the stone", (kind, count) => {
  const { actors, snapshot } = fixture();
  const site = { key: "corner", kind, x: 2, y: 3, facing: 2 } as const;
  actors.sync({ ...snapshot, landmarks: [site] });
  const mesh = actors.landmark(site.key)!.root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error(`Missing ${kind}`);
  const model = new Mesh(mesh.geometry, mesh.material);
  const colour = model.geometry.getAttribute("color");
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  const chalk = (x: number, y: number) => {
    ray.ray.origin.set(x, y, 1);
    const hit = ray.intersectObject(model)[0];
    return !!hit?.face && colour.getX(hit.face.a) > 0.75;
  };
  // Count above the crossing, then sample the diagonal in both gaps.
  let strokes = 0,
    inside = false;
  for (let i = -36; i <= 36; i++) {
    const white = chalk(i * 0.005, 0.426);
    if (white && !inside) strokes++;
    inside = white;
  }
  expect(strokes).toBe(Math.min(count, 3));
  if (count >= 3) {
    expect(chalk(-0.055, 0.325)).toBe(count === 4);
    expect(chalk(0.055, 0.258)).toBe(count === 4);
  }
});

it("cuts three distinct violet grooves into the face of the waymarker", () => {
  const { actors, snapshot } = fixture();
  const site = { key: "trail", kind: "clawMarks", x: 2, y: 3, facing: 2 } as const;
  actors.sync({ ...snapshot, landmarks: [site] });
  const mesh = actors.landmark(site.key)!.root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing waymarker");
  // Sample across the sign's local front. Street meshes disable their own raycasting.
  const board = new Mesh(mesh.geometry, mesh.material);
  const colour = board.geometry.getAttribute("color");
  const ray = new Raycaster(new Vector3(0, 0.4, 1), new Vector3(0, 0, -1));
  let grooves = 0,
    inside = false;
  for (let i = -36; i <= 36; i++) {
    ray.ray.origin.x = i * 0.005;
    const hit = ray.intersectObject(board)[0];
    if (!hit?.face) throw new Error("Gap in waymarker");
    const stained = colour.getZ(hit.face.a) > 0.7;
    if (stained && !inside) grooves++;
    if (stained) expect(hit.point.z).toBeLessThan(0.15);
    inside = stained;
  }
  expect(grooves).toBe(3);
});

it("relights the four paper panes without moving the watch lamp or its flask", () => {
  const { actors, snapshot } = fixture();
  const mount = (kind: "coldLamp" | "watchLamp") => {
    const site = { key: "watch", kind, x: 2, y: 3, facing: 0 } as const;
    actors.sync({ ...snapshot, landmarks: [site] });
    const mesh = actors.landmark(site.key)!.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error(`Missing ${kind}`);
    const uv = mesh.geometry.getAttribute("uv");
    let panes = 0;
    for (let i = 0; i < uv.count; i++) if (uv.getY(i) > 0.5) panes++;
    return {
      mesh,
      panes,
      light: compile(mesh.material).uniforms.streetLight?.value,
    };
  };
  const cold = mount("coldLamp");
  expect(cold.panes).toBe(0);
  expect(cold.light).toBe(0);
  const lit = mount("watchLamp");
  expect(lit.panes).toBe(16);
  expect(lit.light).toBe(1);
  expect(cold.mesh.parent).toBeNull();
  expect(lit.mesh.geometry.getAttribute("position").array).toEqual(
    cold.mesh.geometry.getAttribute("position").array,
  );
});

it.each(["koiPond", "mapStand", "sealedCargo", "seedPotatoes", "cart"] as const)(
  "keeps %s beside its resident when the post is shared",
  (prop) => {
    const f = fixture();
    const map = sectorMap(6, 6);
    const post = villagePost.parse({ side: 1, prop, resident: dutyOfficer });
    map.anchors.push({ key: "garden", x: 2, y: 3, post });
    const { actors, landmarks } = villageCast(map);
    f.actors.sync({ ...f.snapshot, users: actors, landmarks });
    f.update(100);
    const key = landmarks[0]!.key;
    const site = f.actors.landmark(key)!;
    const resident = f.actors.records.get(key)!;
    site.root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(site.root);
    expect(bounds.distanceToPoint(resident.root.position)).toBeGreaterThan(0.45);
    expect(site.root.position.distanceTo(resident.root.position)).toBeLessThan(1.2);
  },
);

it("faces each idle resident toward the approach on either column stagger", () => {
  const tiles = createHexGrid(40, 6, 6, { x: 0, y: 0 }).toArray();
  const point = (x: number, y: number) => {
    const tile = tiles.find((t) => t.col === x && t.row === y)!;
    return worldGroundPoint(tile, tile.width);
  };
  for (const x of [2, 3]) {
    const approach = point(x, 3);
    for (let side = 0; side < 6; side++) {
      const map = sectorMap(6, 6);
      const post = villagePost.parse({ side, resident: dutyOfficer });
      map.anchors.push({ key: "gate", x, y: 3, post });
      const actor = villageCast(map).actors[0]!;
      const at = point(actor.longitude, actor.latitude);
      const pole = at.z < approach.z ? "North" : "South";
      const eastWest = at.x === approach.x ? "" : at.x < approach.x ? "west" : "east";
      expect(sectorNeighborDirections[side]).toBe(`${pole}${eastWest}` as const);
      const yaw = animations.characterModelYaw(actor.npcWalk?.facing ?? 2);
      expect(
        Math.cos(yaw - Math.atan2(approach.x - at.x, approach.z - at.z)),
      ).toBeCloseTo(1);
    }
  }
});

it("keeps a blocked post and its resident visible from the assigned approach", () => {
  const f = fixture(true, undefined, undefined, false, undefined, undefined, {
    solid: (_from, to) => to.z <= -5,
  });
  const at = { x: 2, y: 2 };
  const clerk = stageResident(724, "post:desk", at, dutyOfficer, 0);
  const key = storyActorKey("post:desk");
  f.actors.sync({
    ...f.snapshot,
    landmarks: [{ ...at, key, kind: "auditDesk", facing: 2, besideResident: true }],
    users: [...f.snapshot.users, clerk],
  });
  f.update(1);
  const desk = f.actors.landmark(key)!.root.position;
  const resident = f.actors.records.get(key)!.root.position;
  expect(desk.z).toBeGreaterThan(-5);
  expect(resident.z).toBeCloseTo(desk.z);
  expect(desk.x - resident.x).toBeCloseTo(1);
  expect(clerk).toMatchObject({ longitude: 2, latitude: 2 });
});

it("keeps a loaded cart between the guide and the player, turns its wheels and parks it on arrival", () => {
  const guidePath = vi.fn(() => [
    { x: 9, z: -6 },
    { x: 12, z: -6 },
  ]);
  const f = fixture(true, undefined, undefined, false, undefined, undefined, {
    guidePath,
  });
  f.visible("near");
  const start = { x: 2, y: 2 };
  const at = { x: 4, y: 2 };
  const guide = stageResident(
    724,
    "maker",
    start,
    dutyOfficer,
    undefined,
    leaderWalk(start, at, true),
  );
  f.actors.sync({ ...f.snapshot, users: [...f.snapshot.users, guide] });
  f.update(1);
  const person = f.actors.records.get(storyActorKey("maker"))!;
  const player = f.actors.records.get("user:viewer")!;
  const axle = person.root.getObjectByName("cart-wheels")!.parent!;
  const wheel = axle.getWorldPosition(new Vector3());
  expect(wheel.x).toBeGreaterThan(player.root.position.x);
  expect(wheel.x).toBeLessThan(person.root.position.x);
  expect(wheel.y).toBeCloseTo(0.252);
  f.update(17);
  expect(guidePath).toHaveBeenCalledTimes(1);
  expect(axle.rotation.z).toBeCloseTo(0);
  const viewer = { ...f.snapshot.users[0]!, longitude: 3 };
  guidePath.mockReturnValue([{ x: 12, z: -6 }]);
  f.actors.sync({ ...f.snapshot, users: [viewer, guide] });
  f.update(33);
  expect(guidePath).toHaveBeenCalledTimes(2);
  expect(axle.rotation.z).toBeLessThan(0);
  f.actors.sync({
    ...f.snapshot,
    users: [viewer, stageResident(724, "maker", at, dutyOfficer)],
  });
  f.update(49);
  expect(person.root.getObjectByName("cart-wheels")).toBeUndefined();
  expect(person.root.getObjectByName("cart-bed")).toBeUndefined();
});

it("grounds the overturned cart and spilled parcel behind their resident on the same hex", () => {
  const f = fixture();
  const map = sectorMap(6, 6);
  const post = villagePost.parse({
    side: 1,
    prop: "overturnedCart",
    resident: dutyOfficer,
  });
  map.anchors.push({ key: "delivery", x: 2, y: 3, post });
  const { actors, landmarks } = villageCast(map);
  f.actors.sync({ ...f.snapshot, users: actors, landmarks });
  f.update(100);
  const cart = f.actors.container.getObjectByName("village-street-cargo");
  const resident = f.actors.records.get(landmarks[0]!.key);
  if (!(cart instanceof Mesh) || !resident) throw new Error("Missing cart or resident");
  cart.updateWorldMatrix(true, false);
  const positions = cart.geometry.getAttribute("position");
  const vertices = Array.from({ length: positions.count }, (_, i) =>
    new Vector3()
      .fromBufferAttribute(positions, i)
      .applyMatrix4(cart.matrixWorld)
      .sub(resident.root.position),
  );
  expect(vertices.every(insideTravelCell)).toBeTrue();
  expect(vertices.every(({ x, z }) => z > 0 && Math.hypot(x, z) > 0.45)).toBeTrue();
  const ground = vertices.filter((v) => v.y < 0.001);
  expect(Math.min(...vertices.map((v) => v.y))).toBeCloseTo(0);
  expect(ground.some((v) => v.x < -0.3)).toBeTrue();
  expect(ground.some((v) => v.x > 0.3)).toBeTrue();
  expect(vertices.some((v) => v.y > 1 && v.x < -0.5)).toBeTrue();
});

it("pauses just the addressed roaming copy and resumes its public route on close", () => {
  const f = fixture();
  f.map.mockReturnValue(sectorMap(12, 12));
  const users = [0, 1].map((npcCopy) => ({
    ...f.snapshot.users[0]!,
    isNpc: true,
    npcPlacementId: "speaker",
    npcCopy,
    npcWander: { anchor: { x: 2, y: 2 }, radius: 2, seed: "guide", wildOnly: false },
  }));
  const speaker = { key: "npc:speaker:0:0", since: 50, holdAt: 1000, silent: false };
  f.actors.sync({ ...f.snapshot, users, speaker });
  const place = (ms: number) => {
    f.actors.update(ms, 1 / 60, false, undefined, ms);
    return [...f.actors.records.values()].map(({ roam }) => roam?.cycle);
  };
  const [start] = place(1000);
  expect(start).toBeDefined();
  const [same, other] = place(56000);
  expect(same).toBe(start);
  expect(other).not.toBe(start);

  expect(f.actors.update(56000, 0, true, undefined, 56000)).toBe(false);
  expect(f.actors.patrolChanged(56000)).toBe(false);
  expect(f.actors.patrolChanged(56100)).toBe(false);
  f.actors.sync({ ...f.snapshot, users });
  expect(f.actors.patrolChanged(56100)).toBe(true);
  expect(place(56100)).toEqual([other, other]);
});

it("shares reachable tiles across a roaming group and retains each walk through fresh presence packets", () => {
  const f = fixture();
  const spots = vi.spyOn(wander, "wanderSpots");
  const map = sectorMap(12, 12);
  f.map.mockReturnValue(map);
  const route = { anchor: { x: 2, y: 2 }, radius: 2, seed: "herd", wildOnly: false };
  const update = () => {
    f.actors.sync({
      ...f.snapshot,
      users: [0, 1].map((npcMember) => ({
        ...f.snapshot.users[0]!,
        isNpc: true,
        npcPlacementId: "herd",
        npcMember,
        npcWander: structuredClone(route),
      })),
    });
    f.actors.update(100, 1 / 60, false, undefined, 1250);
    return [...f.actors.records.values()].map(({ roam }) => roam?.leg);
  };
  const [first, second] = update();
  expect(spots).toHaveBeenCalledTimes(1);
  expect(f.map).toHaveBeenCalledTimes(1);
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  expect(first?.fromOffset).not.toEqual(second?.fromOffset);
  expect(update()[0]).toBe(first);
  expect(spots).toHaveBeenCalledTimes(1);

  route.radius++;
  update();
  expect(spots).toHaveBeenCalledTimes(2);
  route.anchor.x++;
  update();
  expect(spots).toHaveBeenCalledTimes(3);
  route.wildOnly = true;
  update();
  expect(spots).toHaveBeenCalledTimes(4);
  f.map.mockReturnValue({ ...map });
  update();
  expect(spots).toHaveBeenCalledTimes(5);
});

it("pivots a herd member before departure and advances its walk by scaled hoof travel", async () => {
  const f = fixture();
  f.map.mockReturnValue(sectorMap(12, 12));
  f.visible("near");
  const anchor = { x: 2, y: 2 };
  const user = f.snapshot.users[0]!;
  user.isNpc = true;
  user.npcInteractionType = "AMBIENT";
  user.npcScale = 0.8;
  user.npcWander = { anchor, radius: 2, seed: "camel", wildOnly: false };
  user.spriteAppearance = {
    version: 1,
    body: "male",
    layers: [{ slot: "body", profile: "dune-camel", color: "brown" }],
  };
  f.actors.sync(f.snapshot);
  // A right-angle detour with a known departure, independent of the sector seed.
  vi.spyOn(wander, "wanderClock").mockImplementation((_, into) => ({ cycle: 0, into }));
  vi.spyOn(wander, "wanderLeg").mockReturnValue({
    from: anchor,
    via: { x: 3, y: 2 },
    to: { x: 3, y: 3 },
    departAt: 2000,
    walkMs: 12000 + wander.WILDLIFE_TURN_MS,
    fromOffset: { x: 0, y: 0 },
    toOffset: { x: 0, y: 0 },
  });
  const update = (ms: number, reduced = false) =>
    f.actors.update(ms, 1 / 60, reduced, undefined, ms);
  update(0);
  await settle();
  const animal = [...f.actors.records.values()][0]!;
  const root = animal.model!.root;
  expect(animal.root.scale.x).toBeCloseTo(0.8 * 1.5);
  expect(animal.roam?.config.stepMs).toBe(
    Math.round((1000 * 2 * Math.sqrt(3)) / (0.48 * 0.8 * 1.5 * 1.35)),
  );
  animal.yaw = -Math.PI / 2;
  update(100);
  update(2000 - wander.WILDLIFE_TURN_MS);
  update(2000 - wander.WILDLIFE_TURN_MS / 2);
  expect(root.rotation.y).toBeCloseTo(0);
  expect(animal.root.position.x).toBe(6);
  expect(animal.moving).toBe(true);
  update(2000);
  expect(root.rotation.y).toBeCloseTo(Math.PI / 2);
  update(3000);
  const x = animal.root.position.x;
  const phase = animal.gait;
  // Dropped frames still sample exactly the pose for the distance covered.
  update(3900);
  expect(animal.gait - phase).toBeCloseTo(
    (animal.root.position.x - x) / (0.48 * 0.8 * 1.5),
  );
  update(8000);
  update(8000 + wander.WILDLIFE_TURN_MS / 2);
  expect(root.rotation.y).toBeCloseTo(Math.PI * 0.75);
  expect(animal.root.position.toArray()).toEqual([9, 0, -6]);
  update(12000, true);
  expect(animal.root.position.toArray()).toEqual([9, 0, -9]);
  expect(animal.moving).toBe(false);
  user.npcInteractionType = "HOSTILE";
  f.actors.sync(f.snapshot);
  update(13000);
  expect(animal.root.scale.x).toBe(0.8);
  expect(animal.roam?.config.stepMs).toBeUndefined();
});

it("keeps a shoreline follower beside the leader through the end of a roaming cycle", () => {
  const f = fixture();
  f.map.mockReturnValue(sectorMap(12, 12));
  const user = f.snapshot.users[0]!;
  user.isNpc = true;
  user.npcMember = 1;
  user.npcInteractionType = "AMBIENT";
  user.npcWander = {
    anchor: { x: 0, y: 0 },
    radius: 2,
    seed: "shore",
    wildOnly: false,
  };
  user.spriteAppearance = {
    version: 1,
    body: "male",
    layers: [{ slot: "body", profile: "red-deer", color: "brown" }],
  };
  f.actors.sync(f.snapshot);
  // Only the two edge tiles are open. Member one stands to the west, outside the grid.
  vi.spyOn(wander, "wanderSpots").mockReturnValue([
    { x: 0, y: 0 },
    { x: 0, y: 1 },
  ]);
  const animal = [...f.actors.records.values()][0]!;
  const previous = animal.root.position.clone();
  for (let ms = 0; ms < 120000; ms += 100) {
    f.actors.update(ms, 0.1, false, undefined, ms);
    const at = animal.root.position;
    expect(at.x).toBeLessThan(0);
    if (ms) expect(previous.distanceTo(at)).toBeLessThan(0.2);
    previous.copy(at);
  }
  expect(animal.roam!.cycle).toBeGreaterThan(1);
});

it("retargets a village patrol immediately while retaining its normal roaming route", () => {
  const f = fixture();
  const spots = vi.spyOn(wander, "wanderSpots");
  f.map.mockReturnValue(sectorMap(12, 12, () => ({ zone: "village" })));
  const anchor = { x: 2, y: 2 };
  const pursue = (to: typeof anchor) => {
    f.actors.sync({
      ...f.snapshot,
      users: [
        {
          ...f.snapshot.users[0]!,
          isVillageDuty: true,
          npcWander: {
            anchor,
            seed: "guard",
            radius: 2,
            villageOnly: true,
            wildOnly: false,
            pursuit: { startedAt: 1000, targetUserId: "target", path: [anchor, to] },
          },
        },
      ],
    });
    f.actors.update(100, 1 / 60, false, undefined, 1000 + wander.WANDER_STEP_MS / 2);
    return [...f.actors.records.values()][0]!.root.position.toArray();
  };
  expect(pursue({ x: 3, y: 2 })).toEqual([7.5, 0, -6]);
  expect(pursue({ x: 2, y: 3 })).toEqual([6, 0, -7.5]);
  expect(f.map).toHaveBeenCalledWith(true);
  expect(spots).toHaveBeenCalledTimes(1);
});

it.each([true, false])(
  "uses the fitted body for an unmasked traveller and discards it on masking (viewer %s)",
  async (own) => {
    const resolved = vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
      body: "female",
      hair: null,
      dyes: {},
      face: undefined,
      beard: undefined,
      attachments: [],
      marks: [],
      parts: [],
    });
    const rig = {
      root: new Group(),
      humanBody: "female" as const,
      duration: () => 1,
      readyFor: () => true,
      prepare: async () => {},
      setDetail: vi.fn(),
      render: () => true,
      dispose: vi.fn(),
    };
    const create = vi.spyOn(field, "createTravelRig").mockResolvedValue(rig);
    const f = fixture(own, undefined, undefined, true);
    f.pixels(12);
    f.visible("near");
    f.update(1000);
    await settle();
    expect(create.mock.lastCall?.[0]).toMatchObject({
      body: "female",
      hair: null,
      parts: [],
    });
    expect(create.mock.lastCall?.[2]).toMatchObject({
      detail: "distant",
      height: expect.closeTo(21.6),
    });
    expect(f.load).not.toHaveBeenCalled();
    expect([...f.actors.records.values()][0]?.model).toBe(rig);
    f.snapshot.users[0] = { ...f.snapshot.users[0]!, isMasked: true };
    f.actors.sync(f.snapshot);
    f.update(1100);
    await settle();
    expect(rig.dispose).toHaveBeenCalledTimes(1);
    expect(resolved).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  },
);

it("keeps a shadow elemental’s full flame silhouette in travel", async () => {
  const f = fixture(false, undefined, undefined, true);
  const resolve = vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(undefined);
  const user = f.snapshot.users[0]!;
  user.spriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "shadow-body", color: "shadow" },
      { slot: "head", profile: "shadow-head", color: "shadow" },
      { slot: "AURA", profile: "flame-aura", color: "blue" },
    ],
  };
  f.visible("near");
  f.update(1000);
  await settle();
  expect(resolve).not.toHaveBeenCalled();
  expect(f.load.mock.calls[0]?.[0]).toEqual(user.spriteAppearance);
});

it("uses the catalogue appearance when a fitted design is unavailable", async () => {
  const f = fixture(false, undefined, undefined, true);
  const resolve = vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(undefined);
  const create = vi.spyOn(field, "createTravelRig");
  f.visible("near");
  f.update(1000);
  await settle();
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(create).not.toHaveBeenCalled();
  expect(f.load.mock.calls[0]?.[0]).toEqual(f.snapshot.users[0]?.spriteAppearance);
  expect(f.actors.records.get("user:other")?.model).toBeDefined();
});

it("staggered idle phases follow placement identity across scene loads", async () => {
  const phases = async () => {
    const f = fixture();
    f.snapshot.users.push({ ...f.snapshot.users[0]!, userId: "second", longitude: 3 });
    f.actors.sync(f.snapshot);
    f.visible("near");
    f.update(1000);
    await settle();
    const renders = [...f.actors.records.values()].map((record) =>
      vi.spyOn(record.model!, "render"),
    );
    f.update(1500);
    const times = renders.map((render) => render.mock.calls.at(-1)?.[1]);
    f.actors.update(1510, 1 / 60, true);
    for (const render of renders) expect(render).toHaveBeenLastCalledWith("idle", 0);
    return times;
  };
  const first = await phases();
  expect(first).toHaveLength(2);
  expect(first[0]).not.toBe(first[1]);
  expect(await phases()).toEqual(first);
});

it("loads the authored NPC outfit and shared walk clip instead of its image", async () => {
  const f = fixture();
  const user = f.snapshot.users[0]!;
  user.spriteAppearance = undefined;
  user.isNpc = true;
  user.avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp";
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.update(1000);
  await settle();
  const appearance = f.load.mock.calls[0]?.[0];
  expect(appearance?.layers.some((layer) => layer.profile === "scarf")).toBe(true);
  expect(f.clip).toHaveBeenCalledWith("male", "walk", undefined);
  expect([...f.actors.records.values()][0]?.model).toBeDefined();
});

it("retains a moving actor through reordered appearance fields and scale changes", async () => {
  const f = fixture();
  f.visible("near");
  f.update(1000);
  await settle();
  const user = f.snapshot.users[0];
  const record = f.actors.records.get("user:other");
  const look = user?.spriteAppearance;
  if (!user || !look || !record?.model) throw new Error("Missing traveller");
  const initial = record.model;
  user.spriteAppearance = {
    layers: look.layers,
    body: look.body,
    version: look.version,
  };
  f.actors.sync(f.snapshot);
  expect(f.actors.records.get("user:other")?.model).toBe(initial);
  user.npcScale = 1.5;
  f.actors.sync(f.snapshot);
  expect(f.actors.records.get("user:other")?.model).toBe(initial);
  expect(record.root.scale.y).toBe(1.5);
  user.spriteAppearance = resolveSpriteAppearance({ attributes: ["Bald"] });
  f.actors.sync(f.snapshot);
  f.update(1100);
  await settle();
  expect(f.actors.records.get("user:other")?.model).toBeDefined();
  expect(f.actors.records.get("user:other")?.model).not.toBe(initial);
  expect(f.loaded[0]?.dispose).toHaveBeenCalledTimes(1);
});

it("continues a stride in the visible outfit until its replacement is ready", async () => {
  const f = fixture();
  f.visible("near");
  f.update(1000);
  await settle();
  const record = f.actors.records.get("user:other")!;
  const original = record.model!;
  const steps = new Map([
    [
      "other",
      {
        from: { sector: 724, x: 2, y: 2 },
        to: { sector: 724, x: 3, y: 2 },
        startedAt: 1000,
      },
    ],
  ]);
  const walk = (phase: number) =>
    f.actors.update(1000 + SECTOR_WALK_STEP_MS * phase, 1 / 60, false, steps);
  walk(0);
  walk(0.2);
  const gait = record.gait;
  expect(gait).toBeGreaterThan(0);
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  f.snapshot.users[0]!.spriteAppearance = resolveSpriteAppearance({
    attributes: ["Bald"],
  });
  f.actors.sync(f.snapshot);
  walk(0.4);
  expect(original.root.parent).toBe(record.root);
  expect(record.root.parent).toBe(f.actors.container);
  expect(record.gait).toBeGreaterThan(gait);
  expect(f.loaded[0]?.dispose).not.toHaveBeenCalled();
  const next = model();
  held.resolve(next);
  await settle();
  walk(0.6);
  expect(f.actors.records.get("user:other")).toBe(record);
  expect(record.model?.root.parent).toBe(record.root);
  expect(record.model?.root.children).toContain(next.root);
  expect(record.gait).toBeGreaterThan(gait);
  expect(original.root.parent).toBeNull();
  expect(f.loaded[0]?.dispose).toHaveBeenCalledTimes(1);
});

it("cancels a superseded outfit and reuses the visible rig on a quick revert", async () => {
  const f = fixture();
  f.visible("near");
  f.update(1000);
  await settle();
  const user = f.snapshot.users[0]!;
  const appearance = user.spriteAppearance;
  const original = f.actors.records.get("user:other")!.model;
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  user.spriteAppearance = resolveSpriteAppearance({ attributes: ["Bald"] });
  f.actors.sync(f.snapshot);
  f.update(1050);
  user.spriteAppearance = appearance;
  f.actors.sync(f.snapshot);
  f.update(1100);
  expect(f.load.mock.calls[1]![2].aborted).toBe(true);
  const stale = model();
  held.resolve(stale);
  await settle();
  expect(stale.dispose).toHaveBeenCalledTimes(1);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.actors.records.get("user:other")?.model).toBe(original);
});

it("keeps the previous outfit through a failed replacement and retries once due", async () => {
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const f = fixture();
  f.visible("near");
  f.update(1000);
  await settle();
  const record = f.actors.records.get("user:other")!;
  const original = record.model!;
  const image = vi.spyOn(billboards, "loadWorldBillboard");
  f.load.mockRejectedValueOnce(new Error("Missing outfit"));
  f.snapshot.users[0]!.spriteAppearance = resolveSpriteAppearance({
    attributes: ["Bald"],
  });
  f.actors.sync(f.snapshot);
  f.update(1100);
  await settle();
  f.update(30999);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(image).not.toHaveBeenCalled();
  expect(record.model).toBe(original);
  expect(original.root.parent).toBe(record.root);
  f.update(31000);
  await settle();
  expect(f.load).toHaveBeenCalledTimes(3);
  expect(record.model).not.toBe(original);
  expect(record.model?.root.parent).toBe(record.root);
  expect(record.retry).toBeUndefined();
  expect(f.loaded[0]?.dispose).toHaveBeenCalledTimes(1);
});

it("drops the previous look immediately when the traveller becomes masked", async () => {
  const f = fixture();
  f.visible("near");
  f.update(1000);
  await settle();
  const user = f.snapshot.users[0]!;
  user.isMasked = true;
  f.actors.sync(f.snapshot);
  expect(f.loaded[0]?.dispose).toHaveBeenCalledTimes(1);
  expect(f.actors.records.get("user:other")?.model).toBeUndefined();
});

it("removes a personal outfit before the ANBU uniform loads and retries with the squad portrait", async () => {
  const f = fixture();
  f.visible("near");
  f.update(1000);
  await settle();
  const original = f.actors.records.get("user:other")!;
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  const sprite = new Sprite();
  const portrait = vi
    .spyOn(billboards, "loadWorldBillboard")
    .mockResolvedValue({ sprite, dispose: () => sprite.removeFromParent() });
  f.snapshot.users[0] = {
    ...f.snapshot.users[0]!,
    isMasked: false,
    username: "ANBU Member",
    avatar: "squad",
    avatarLight: "squad",
    spriteAppearance: anonymousSpriteAppearance(true),
  };
  f.actors.sync(f.snapshot);
  expect(original.root.parent).toBeNull();
  expect(f.loaded[0]?.dispose).toHaveBeenCalledTimes(1);
  f.update(1100);
  const masked = f.actors.records.get("user:other")!;
  expect(masked.model).toBeUndefined();
  expect(f.load.mock.lastCall?.[0]).toEqual(anonymousSpriteAppearance(true));
  held.reject(new Error("Uniform unavailable"));
  await settle();
  expect(masked.model).toBeUndefined();
  expect(portrait.mock.lastCall?.[0]).toBe("squad");
  expect(sprite.parent).toBe(masked.root);
  expect(masked.retry).toBeDefined();
});

it("keeps the spectate pin small up close and pickable from a distance", () => {
  const f = fixture();
  const billboard = vi.spyOn(billboards, "loadWorldBillboard");
  f.snapshot.users[0] = {
    ...f.snapshot.users[0]!,
    status: "BATTLE",
    battleId: "fight",
  };
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.pixels(150);
  f.update(1000);
  const pin = f.actors.records.get("battle:fight")!;
  expect(pin.root.position.y).toBeGreaterThan(1.8);
  expect(pin.root.scale.y * 1.8 * 150).toBeCloseTo(40);
  expect(billboard).not.toHaveBeenCalled();
  expect(f.load).not.toHaveBeenCalled();
  const marker = pin.marker!;
  f.pixels(6);
  f.update(1100);
  expect(pin.root.scale.y * 1.8 * 6).toBeCloseTo(24);
  // The blades separate and strike inside a stationary tap target.
  const strike = (1 - pin.idlePhase) * 3400;
  f.update(strike + 320);
  expect(marker.morphTargetInfluences).toEqual([1, 0]);
  f.update(strike + 500);
  expect(marker.morphTargetInfluences).toEqual([0, 1]);
  f.actors.update(strike + 510, 1 / 60, true);
  expect(marker.morphTargetInfluences).toEqual([0, 0]);
  expect(f.pickAt(pin.proxy)).toMatchObject({
    type: "battleMarker",
    battleId: "fight",
  });
  f.actors.sync({ ...f.snapshot, hideBattleMarkers: true });
  expect(f.actors.proxies()).toHaveLength(0);
  expect(marker.parent).toBeNull();
  const dispose = vi.spyOn(marker.geometry, "dispose");
  f.controller.abort();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("faces both guards inward under one spectate pin and ignores stale travel positions", async () => {
  const f = fixture(false, undefined, () => ({
    sector: 724,
    col: 2,
    row: 2,
    x: 3,
    z: 2,
  }));
  const fighter = {
    ...f.snapshot.users[0]!,
    status: "BATTLE" as const,
    battleId: "fight",
  };
  f.actors.sync({ ...f.snapshot, users: [fighter, { ...fighter, userId: "rival" }] });
  f.visible("near");
  f.pixels(6);
  f.update(1000);
  expect(f.load).not.toHaveBeenCalled();
  f.pixels(100);
  f.update(1100);
  await settle();
  f.update(1200);
  f.update(30000);
  const pin = f.actors.records.get("battle:fight")!;
  expect(f.load.mock.calls.map((call) => call[1])).toEqual(["combat", "combat"]);
  for (const name of ["other", "rival"]) {
    const fighter = f.actors.records.get(`battle:fight:${name}`)!;
    const dx = pin.root.position.x - fighter.root.position.x;
    expect(Math.abs(dx)).toBeCloseTo(0.78);
    expect(Math.sin(fighter.yaw)).toBeCloseTo(Math.sign(dx));
    expect(fighter.root.position.z).toBeCloseTo(pin.root.position.z);
    expect(f.pickAt(fighter.proxy)).toMatchObject({
      type: "battleMarker",
      battleId: "fight",
    });
  }
  f.actors.sync({ ...f.snapshot, users: [fighter] });
  expect(f.actors.records.size).toBe(1);
  for (const model of f.loaded) expect(model.dispose).toHaveBeenCalledTimes(1);
});

it("defers off-screen downloads, pauses retained poses and releases distant rigs after a grace period", async () => {
  const f = fixture();
  f.update(1000);
  expect(f.load).not.toHaveBeenCalled();
  f.visible("near");
  f.update(1100);
  await settle();
  expect(f.load).toHaveBeenCalledTimes(1);
  const record = f.actors.records.get("user:other")!;
  const old = record.model!,
    original = f.loaded[0]!;

  const pose = vi.spyOn(record.model!, "render");
  f.update(1200);
  expect(pose).toHaveBeenCalledTimes(1);
  f.visible("retained");
  f.update(8000);
  expect(record.root.visible).toBe(false);
  expect(pose).toHaveBeenCalledTimes(1);
  expect(original.dispose).not.toHaveBeenCalled();
  f.visible("outside");
  f.update(12000);
  expect(original.dispose).not.toHaveBeenCalled();
  f.update(14000);
  expect(original.dispose).toHaveBeenCalledTimes(1);
  expect(record.model).toBeUndefined();
  for (const release of f.releases) expect(release).toHaveBeenCalledTimes(1);
  f.visible("near");
  f.update(15000);
  await settle();
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(record.model).not.toBe(old);
});

it("skips hidden rig transforms while keeping picks and returning shadows current", async () => {
  let ground = 0;
  const f = fixture(false, () => ground);
  f.visible("near");
  f.update(1000);
  await settle();
  const { root, proxy, model } = f.actors.records.get("user:other")!;
  const bone = new Bone();
  const caster = new Mesh(proxy.geometry, new MeshBasicMaterial());
  cleanups.push(() => caster.material.dispose());
  caster.castShadow = true;
  bone.add(caster);
  model!.root.add(bone);
  const transforms = vi.spyOn(bone, "updateMatrixWorld");
  const shadows = createWorldShadowBounds();
  const frame = (now: number) => {
    f.update(now);
    f.actors.container.updateMatrixWorld(true);
    return shadows(root);
  };
  const initial = frame(1100).getCenter(new Vector3());
  transforms.mockClear();
  f.visible("retained");
  ground = 2;
  expect(frame(1200).isEmpty()).toBeTrue();
  expect(transforms).not.toHaveBeenCalled();
  expect(new Vector3().setFromMatrixPosition(proxy.matrixWorld).y).toBeCloseTo(
    ground + proxy.position.y,
  );
  f.visible("near");
  ground = 3;
  expect(frame(1300).getCenter(new Vector3()).y).toBeCloseTo(initial.y + ground);
  expect(transforms).toHaveBeenCalled();
  expect(f.actors.hit(proxy)).toMatchObject({ type: "avatar", key: "user:other" });
});

it("reuses distant idle transforms until the next sample, turn or change of footing", async () => {
  let ground = 0;
  const f = fixture(false, () => ground);
  f.visible("near");
  f.pixels(9);
  f.update(900);
  await settle();
  const record = f.actors.records.get("user:other")!;
  const { root, proxy, model } = record;
  const bone = new Bone();
  const caster = new Mesh(proxy.geometry, new MeshBasicMaterial());
  cleanups.push(() => caster.material.dispose());
  caster.castShadow = true;
  caster.position.x = 1;
  bone.add(caster);
  model!.root.add(bone);
  const marker = new Group();
  root.add(marker);
  const transforms = vi.spyOn(bone, "updateMatrixWorld");
  const shadows = createWorldShadowBounds();
  const frame = (now: number) => {
    f.update(now);
    f.actors.container.updateMatrixWorld();
    return shadows(root).getCenter(new Vector3());
  };
  const initial = frame(1000);
  transforms.mockClear();
  marker.position.y = 2;
  expect(frame(1000)).toEqual(initial);
  expect(transforms).not.toHaveBeenCalled();
  expect(new Vector3().setFromMatrixPosition(marker.matrixWorld).y).toBe(2);
  ground = 1;
  expect(frame(1000).y).toBeCloseTo(initial.y + 1);
  expect(new Vector3().setFromMatrixPosition(proxy.matrixWorld).y).toBeCloseTo(
    ground + proxy.position.y,
  );
  record.yaw += 0.1;
  expect(frame(1000).z).not.toBeCloseTo(initial.z);
  transforms.mockClear();
  frame(1100);
  expect(transforms).toHaveBeenCalledTimes(1);
  f.visible("retained");
  frame(1100);
  f.visible("near");
  frame(1100);
  expect(transforms).toHaveBeenCalledTimes(2);
  f.actors.container.updateMatrixWorld(true);
  expect(transforms).toHaveBeenCalledTimes(3);
});

it("picks a visible character beside a close figure's head", async () => {
  const f = fixture();
  f.actors.sync({
    ...f.snapshot,
    users: [
      ...f.snapshot.users,
      { ...f.snapshot.users[0]!, userId: "left", longitude: 3 },
    ],
  });
  f.visible("near");
  f.update(1000);
  await settle();
  const front = f.actors.records.get("user:other")!;
  const left = f.actors.records.get("user:left")!;
  front.root.position.set(0, 0, Math.sqrt(12));
  left.root.position.set(-Math.sqrt(3) / 2, 0, 0.5);
  const proxies = f.actors.proxies();
  for (const proxy of proxies) proxy.updateWorldMatrix(true, false);
  const camera = new PerspectiveCamera(49, 368 / 566);
  camera.position.set(0, 2.3, 5);
  camera.lookAt(0, 1.25, 0);
  camera.updateMatrixWorld();
  const pick = (x: number, y: number) => {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x - 195) / 184, (423 - y) / 283), camera);
    return ray.intersectObjects(proxies)[0]?.object;
  };
  expect(pick(83, 440)).toBe(left.proxy);
  expect(pick(83, 500)).toBe(left.proxy);
  expect(pick(195, 530)).toBe(front.proxy);
});

it("lets taps pass through masked patrols while keeping unmasked guards and masked players selectable", async () => {
  const f = fixture();
  const guard = { ...f.snapshot.users[0]!, isVillageDuty: true };
  const masked = {
    ...f.snapshot.users[0]!,
    isMasked: true,
    spriteAppearance: anonymousSpriteAppearance(true),
  };
  f.actors.sync({
    ...f.snapshot,
    users: [
      guard,
      { ...masked, userId: "player", longitude: 4 },
      { ...masked, userId: "patrol", longitude: 6, isVillageDuty: true },
    ],
  });
  f.visible("near");
  f.update(1000);
  await settle();
  const patrol = f.actors.records.get("user:patrol")!;
  expect(patrol.model).toBeDefined();
  expect(patrol.root.visible).toBe(true);
  expect(f.pickAt(patrol.proxy)).toBeUndefined();
  for (const key of ["user:other", "user:player"])
    expect(f.pickAt(f.actors.records.get(key)!.proxy)?.key).toBe(key);
});

it("picks a story figure through ambient wildlife until the animal becomes hostile", async () => {
  const f = fixture();
  const animal = f.snapshot.users[0]!;
  animal.isNpc = true;
  animal.npcInteractionType = "AMBIENT";
  animal.npcPlacementId = "herd";
  const story = {
    ...animal,
    latitude: 3,
    isStoryActor: true,
    npcPlacementId: "story-guide",
  };
  const snapshot = { ...f.snapshot, users: [animal, story] };
  f.actors.sync(snapshot);
  f.visible("near");
  f.update(1000);
  await settle();
  const front = f.actors.records.get("npc:herd:0:0")!;
  expect(front.model).toBeDefined();
  expect(f.pickAt(front.proxy)?.npcPlacementId).toBe("story-guide");
  animal.npcInteractionType = "HOSTILE";
  f.actors.sync(snapshot);
  expect(f.pickAt(front.proxy)?.npcPlacementId).toBe("herd");
});

it("picks an objective through the viewer standing on its tile", async () => {
  const f = fixture(true);
  vi.spyOn(billboards, "loadWorldBillboard").mockImplementation(async () => ({
    sprite: new Sprite(),
    dispose: vi.fn(),
  }));
  f.actors.sync({
    ...f.snapshot,
    viewer: viewerWithRescueQuest(f.snapshot, 2, 2),
  });
  f.visible("near");
  f.pixels(150);
  f.update(1000);
  await settle();
  const viewer = f.actors.records.get("user:viewer")!;
  expect(viewer.model).toBeDefined();
  const pin = f.actors.records.get("quest:rescue:ridge")!;
  expect(pin.root.position.y).toBeGreaterThan(1.8);
  expect(pin.root.scale.y * 1.8 * 150).toBeCloseTo(40);
  expect(f.pickAt(pin.proxy)?.questId).toBe("rescue");
  expect(f.pickAt(viewer.proxy)).toMatchObject({
    type: "questMarker",
    questId: "rescue",
  });
  f.pixels(6);
  f.update(1100);
  expect(pin.root.scale.y * 1.8 * 6).toBeCloseTo(24);
  expect(f.pickAt(pin.proxy)?.questId).toBe("rescue");
});

it("keeps the viewer loaded while the camera is panned away", async () => {
  const f = fixture(true);
  f.update(1000);
  await settle();
  expect(f.load).toHaveBeenCalledTimes(1);
  f.update(10000);
  const original = f.loaded[0]!;
  expect(original.dispose).not.toHaveBeenCalled();
});

it("keeps only the viewer's occluded silhouette and releases it with the actor", async () => {
  const f = fixture(true);
  f.snapshot.users.push({ ...f.snapshot.users[0]!, userId: "other" });
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.update(1000);
  await settle();
  const own = f.actors.records.get("user:viewer")!;
  const geometry = new BoxGeometry(),
    material = new MeshBasicMaterial();
  cleanups.push(() => {
    geometry.dispose();
    material.dispose();
  });
  own.model!.root.add(new Mesh(geometry, material));
  f.update(1100);
  const silhouette = own.occlusion!;
  expect(silhouette.container.parent).toBe(f.actors.container);
  expect(silhouette.container.children).toHaveLength(1);
  expect(material.stencilWrite).toBe(true);
  expect(material.stencilZPass).toBe(ReplaceStencilOp);
  const overlay = silhouette.container.children[0];
  if (!(overlay instanceof Mesh) || !(overlay.material instanceof MeshBasicMaterial))
    throw new Error("Missing player silhouette");
  const paint = overlay.material;
  expect(paint.depthTest).toBe(false);
  expect(material.stencilZFail).toBe(IncrementStencilOp);
  expect(paint.depthWrite).toBe(false);
  expect(paint.stencilWrite).toBe(true);
  expect(paint.stencilFunc).toBe(NotEqualStencilFunc);
  expect(paint.stencilRef).toBe(material.stencilRef);
  expect(paint.stencilWriteMask & paint.stencilRef).toBe(paint.stencilRef);
  expect(paint.stencilZPass).toBe(KeepStencilOp);
  expect(f.actors.records.get("user:other")?.occlusion).toBeUndefined();
  f.visible("outside");
  f.update(1200);
  expect(silhouette.container.visible).toBe(false);
  f.visible("near");
  f.update(1300);
  expect(own.occlusion).toBe(silhouette);
  expect(silhouette.container.visible).toBe(true);
  f.snapshot.users = f.snapshot.users.filter((user) => user.userId !== "viewer");
  f.actors.sync(f.snapshot);
  expect(silhouette.container.parent).toBeNull();
  expect(material.stencilWrite).toBe(false);
  expect(own.occlusion).toBeUndefined();
});

it("drops obsolete off-screen loads while allowing a quick return to the same outfit", async () => {
  const f = fixture();
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  f.visible("near");
  f.pixels(9);
  f.update(1000);
  const signal = f.load.mock.calls[0]![2];
  f.visible("retained");
  f.pixels(60);
  f.update(1400);
  f.visible("outside");
  f.update(1500);
  f.pixels(9);
  f.visible("near");
  f.update(1550);
  expect(signal.aborted).toBeFalse();
  expect(f.load).toHaveBeenCalledTimes(1);
  f.visible("outside");
  f.update(1900);
  expect(signal.aborted).toBeFalse();
  f.pixels(60);
  f.update(2000);
  expect(signal.aborted).toBeTrue();
  expect(f.load).toHaveBeenCalledTimes(1);
  f.visible("near");
  f.update(2100);
  const stale = model("distant");
  held.resolve(stale);
  await settle();
  expect(stale.dispose).toHaveBeenCalledTimes(1);
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual([
    "distant",
    "medium",
  ]);
  expect(f.actors.records.get("user:other")?.model?.root.children).toEqual([
    f.loaded[0]!.root,
  ]);
});

it("does not attach a late rig after leaving the retention region", async () => {
  const f = fixture();
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  f.visible("near");
  f.update(1000);
  const signal = f.load.mock.calls[0]![2];
  f.visible("outside");
  f.update(7000);
  expect(signal.aborted).toBe(true);
  const late = model();
  held.resolve(late);
  await settle();
  expect(late.dispose).toHaveBeenCalledTimes(1);
  expect(f.actors.records.get("user:other")?.model).toBeUndefined();
  expect(f.clip).not.toHaveBeenCalled();
});

it("backs off failed model and fallback downloads instead of repeating them on every frame", async () => {
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const f = fixture();
  f.load.mockRejectedValue(new Error("Unavailable model"));
  const fallback = vi
    .spyOn(billboards, "loadWorldBillboard")
    .mockRejectedValue(new Error("Unavailable avatar"));
  f.visible("near");
  f.update(1000);
  await settle();
  for (let now = 1100; now < 30000; now += 100) f.update(now);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(fallback).toHaveBeenCalledTimes(1);
  f.update(31000);
  await settle();
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(fallback).toHaveBeenCalledTimes(2);
});

it("faces a rediscovered quarry once and yields to movement inside the same tile", () => {
  const viewer = { sector: 724, col: 2, row: 2, x: 0.1, z: 0 };
  const f = fixture(
    true,
    undefined,
    (id) => (id === "viewer" ? viewer : undefined),
    false,
    undefined,
    () => ({ x: 0.6, z: -0.4 }),
  );
  const quarry = {
    track: { x: 1, y: 2 },
    approach: { x: 2, y: 2 },
    target: { x: 3, y: 2 },
    placementId: "wolf",
  };
  const scene = { ...f.snapshot, thirdPerson: true, quarry };
  f.actors.sync(scene);
  f.visible("near");
  const frame = (now: number) => f.actors.update(now, 0.02, false, undefined, now);
  frame(100);
  const hunter = f.actors.records.get("user:viewer")!;
  expect(hunter.yaw).toBeCloseTo(Math.atan2(3.5, -0.4));
  viewer.z += 0.12;
  frame(120);
  expect(hunter.yaw).toBeCloseTo(0);
  f.actors.sync({ ...scene, quarry: { ...quarry, target: { ...quarry.target } } });
  frame(140);
  expect(hunter.yaw).toBeCloseTo(0);
  f.actors.sync({ ...scene, quarry: undefined });
  frame(160);
  f.actors.sync(scene);
  frame(180);
  expect(hunter.yaw).toBeCloseTo(Math.atan2(3.5, -0.52));
  f.actors.dispose();
});

it.each([
  ["ore", true, 848, 1390],
  ["flower", false, 825, 1650],
] as const)(
  "sounds each %s stroke once and stops at the deadline",
  (kind, mining, first, period) => {
    const f = fixture(true);
    const scene = {
      ...f.snapshot,
      resources: [
        {
          sector: f.snapshot.sector,
          x: 2,
          y: 2,
          questId: "source",
          revision: 1,
          generation: 1,
          mapId: "map",
          seconds: 4,
          appearance: {
            kind,
            name: "Site",
            habitat: "shore" as const,
            color: "#333",
            accent: "#666",
          },
          timer: { id: "work", start: 1000, deadline: 5000 },
        },
      ],
    };
    f.actors.sync(scene);
    f.visible("near");
    const frame = (elapsed: number) =>
      f.actors.update(elapsed, 0.02, false, undefined, 1000 + elapsed);
    frame(first - 1);
    expect(f.sound).not.toHaveBeenCalled();
    frame(first);
    f.actors.sync(scene);
    frame(first + 10);
    expect(f.sound.mock.calls).toEqual([[gatheringSound(mining, 0)]]);
    frame(first + period);
    expect(f.sound.mock.calls[1]).toEqual([gatheringSound(mining, 1)]);
    frame(6000);
    expect(f.sound).toHaveBeenCalledTimes(2);
    f.actors.dispose();
  },
);

it("bounds simultaneous crowd noise without consuming a story actor's step", () => {
  const f = fixture(true);
  const walk = {
    tiles: [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ],
    startAt: 1000,
    stepMs: 1000,
  };
  for (let i = 0; i < 10; i++)
    f.snapshot.users.push({
      ...f.snapshot.users[0]!,
      userId: `walker-${i}`,
      npcPlacementId: `walker-${i}`,
      isNpc: true,
      isStoryActor: i === 9,
      npcWalk: walk,
    });
  f.actors.sync(f.snapshot);
  f.visible("near");
  for (let time = 980; time <= 1360; time += 20)
    f.actors.update(time, 0.02, false, undefined, time);
  expect(f.sound).toHaveBeenCalledTimes(5);
  expect(f.sound.mock.calls[4]?.[0].volume).toBeGreaterThan(
    f.sound.mock.calls[0]?.[0].volume ?? 0,
  );
  f.actors.dispose();
});

it("sounds nearby guides and quarry on their strides without replaying on sync or at a distance", () => {
  const viewer = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const f = fixture(true, undefined, (id) => (id === "viewer" ? viewer : undefined));
  const approach = { x: 2, y: 2 };
  const target = { x: 3, y: 2 };
  const walk = { tiles: [approach, target], startAt: 1000, stepMs: 650 };
  for (const id of ["guide", "wolf"])
    f.snapshot.users.push({
      ...f.snapshot.users[0]!,
      userId: id,
      isNpc: true,
      isStoryActor: true,
      npcPlacementId: id,
      npcWalk: walk,
    });
  const scene = {
    ...f.snapshot,
    thirdPerson: true,
    quarry: { track: { x: 1, y: 2 }, approach, target, placementId: "wolf" },
  };
  f.actors.sync(scene);
  f.visible("near");
  const frame = (time: number) => f.actors.update(time, 0.02, false, undefined, time);
  frame(900);
  expect(f.sound).not.toHaveBeenCalled();
  for (let time = 1000; time <= 1640; time += 20) frame(time);
  expect(f.sound.mock.calls.length).toBeGreaterThanOrEqual(4);
  f.sound.mockClear();
  f.actors.sync(scene);
  frame(1800);
  expect(f.sound).not.toHaveBeenCalled();
  viewer.col = 11;
  walk.startAt = 2000;
  for (let time = 2000; time <= 2640; time += 20) frame(time);
  expect(f.sound).not.toHaveBeenCalled();
  f.actors.dispose();
});

it("takes the final step out of a tree crown once, including a stationary guard", () => {
  const standingOffset = vi.fn(() => ({ x: 0.8, z: 0.2 }));
  const f = fixture(false, undefined, undefined, false, undefined, standingOffset);
  const actor = f.snapshot.users[0]!;
  const approach = { x: 2, y: 2 };
  const target = { x: 3, y: 2 };
  actor.isStoryActor = true;
  actor.npcPlacementId = "wolf";
  actor.npcWalk = { tiles: [approach, target], startAt: 1000, stepMs: 1000 };
  const scene = {
    ...f.snapshot,
    quarry: { track: { x: 1, y: 2 }, approach, target, placementId: "wolf" },
  };
  f.actors.sync(scene);
  f.visible("near");
  const frame = (time: number) => f.actors.update(time, 0.02, false, undefined, time);
  frame(1500);
  const root = f.actors.records.get("user:other")!.root;
  expect(root.position.x).toBeCloseTo(7.9);
  frame(2000);
  expect(root.position.x).toBeCloseTo(9.8);
  expect(root.position.z).toBeCloseTo(-5.8);
  actor.npcWalk.tiles = [target];
  f.actors.sync(scene);
  frame(2200);
  expect(root.position.x).toBeCloseTo(9.8);
  expect(standingOffset).toHaveBeenCalledTimes(1);
  f.actors.dispose();
});

it("loads a staged double without exposing its model or pick target until the reveal", async () => {
  const f = fixture();
  const user = f.snapshot.users[0]!;
  user.isStoryActor = true;
  user.npcWalk = { tiles: [{ x: 2, y: 2 }], startAt: 1000, stepMs: 1, revealAt: 3000 };
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.actors.update(1000, 0.1, false, undefined, 2000);
  await settle();
  const record = f.actors.records.get("user:other")!;
  expect(record.model).toBeDefined();
  expect(record.root.visible).toBe(false);
  expect(f.actors.proxies()).not.toContain(record.proxy);
  f.actors.update(2000, 0.1, false, undefined, 3000);
  expect(record.root.visible).toBe(true);
  expect(f.actors.proxies()).toContain(record.proxy);
});

it("aims the planted throw at the landing tile and retires the effect on skip and expiry", async () => {
  const camera = new PerspectiveCamera();
  const f = fixture(false, undefined, undefined, false, undefined, undefined, {
    screenCamera: () => camera,
  });
  const user = f.snapshot.users[0]!;
  user.isStoryActor = true;
  user.npcWalk = {
    tiles: [{ x: 2, y: 2 }],
    startAt: 1000,
    stepMs: 1,
    smokeCast: {
      target: { x: 3, y: 2 },
      startAt: 2000,
      releaseAt: 2600,
      impactAt: 2840,
    },
  };
  f.actors.sync(f.snapshot);
  f.visible("near");
  const frame = (clock: number, reduced = false) =>
    f.actors.update(clock, 0.1, reduced, undefined, clock);
  frame(1500);
  await settle();
  const record = f.actors.records.get("user:other")!;
  expect(record.smoke).toBeUndefined();
  frame(2200);
  expect(record.yaw).toBeCloseTo(Math.PI / 2);
  const effect = record.smoke?.container;
  expect(effect?.parent).toBe(f.actors.container);
  frame(2700);
  expect(record.smoke?.container).toBe(effect);
  frame(2900, true);
  expect(effect?.parent).toBeNull();
  frame(3100);
  const smoke = record.smoke?.container;
  expect(smoke?.parent).toBe(f.actors.container);
  frame(4000);
  expect(smoke?.parent).toBeNull();
});

it("uses scripted story waypoints, terrain height and fixed dialogue facing independently of idle turns", async () => {
  const f = fixture();
  const user = f.snapshot.users[0]!;
  user.isStoryActor = true;
  user.npcWalk = {
    tiles: [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: 4 },
    ],
    startAt: 1000,
    stepMs: 1000,
    facing: 4,
  };
  f.snapshot.showUsers = false;
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.actors.update(1000, 0.1, false, undefined, 1500);
  await settle();
  const record = f.actors.records.get("user:other")!;
  expect(record.root.position.toArray()).toEqual([7.5, 0, -6]);
  expect(record.yaw).toBeCloseTo(Math.PI / 2);
  f.actors.update(2000, 0.1, false, undefined, 2500);
  expect(record.root.position.toArray()).toEqual([9, 0, -9]);
  expect(Math.abs(record.yaw)).toBeCloseTo(Math.PI);
  f.actors.update(100000, 0.1, false, undefined, 4000);
  expect(record.root.position.toArray()).toEqual([9, 0, -12]);
  expect(record.yaw).toBeCloseTo((-Math.PI * 2) / 3);
  f.actors.update(200000, 0.1, false, undefined, 5000);
  expect(record.yaw).toBeCloseTo((-Math.PI * 2) / 3);
  f.actors.update(300000, 0.1, true, undefined, 1400);
  expect(record.root.position.toArray()).toEqual([6, 0, -6]);
  expect(record.moving).toBe(false);
});

it("steps into an idle turn without moving the placement or advancing the travel gait", async () => {
  const f = fixture();
  f.visible("near");
  f.update(500);
  await settle();
  const record = f.actors.records.get("user:other")!;
  record.turnAt = 1000;
  f.update(950);
  const position = record.root.position.clone(),
    yaw = record.yaw,
    model = record.model!;
  f.update(1000);
  expect(model.root.rotation.y).toBeCloseTo(yaw);
  f.update(1320);
  const halfway = model.root.rotation.y - yaw;
  expect(Math.abs(halfway)).toBeGreaterThan(0.25);
  f.update(1640);
  expect(model.root.rotation.y - yaw).toBeCloseTo(halfway * 2);
  expect(record.root.position.equals(position)).toBeTrue();
  expect(record.gait).toBe(0);
  expect(record.moving).toBeFalse();
  record.turnAt = 1800;
  f.actors.update(2000, 0.016, true);
  expect(model.root.rotation.y - yaw).toBeCloseTo(halfway * 2);
});

it.each([-1, 1])("plants one foot at a time during a stationary turn (%i)", (sign) => {
  const root = new Group(),
    hips = new Bone(),
    head = new Bone();
  hips.name = "Hips";
  head.name = "Head";
  root.add(hips);
  hips.add(head);
  const feet = ["Left", "Right"].map((side, i) => {
    const thigh = new Bone(),
      knee = new Bone(),
      foot = new Bone();
    hips.add(thigh);
    thigh.add(knee);
    knee.add(foot);
    thigh.position.x = i === 0 ? 0.09 : -0.09;
    knee.position.y = foot.position.y = -0.42;
    foot.name = `${side}Foot`;
    return foot;
  });
  const pivot = bindIdlePivot(root)!;
  const lead = feet[sign > 0 ? 0 : 1]!,
    follow = feet[sign > 0 ? 1 : 0]!;
  const start = follow.getWorldPosition(new Vector3());
  const sample = (phase: number) => {
    pivot.restore();
    root.rotation.y = sign * phase * phase * (3 - 2 * phase);
    pivot.apply(sign, phase);
  };
  sample(0.25);
  expect(lead.getWorldPosition(new Vector3()).y).toBeGreaterThan(start.y + 0.015);
  expect(follow.getWorldPosition(new Vector3()).distanceTo(start)).toBeLessThan(0.002);
  expect(sign * head.rotation.y).toBeGreaterThan(0);
  sample(0.75);
  expect(follow.getWorldPosition(new Vector3()).y).toBeGreaterThan(start.y + 0.015);
  const planted = lead.getWorldPosition(new Vector3());
  sample(1);
  expect(lead.getWorldPosition(new Vector3()).distanceTo(planted)).toBeLessThan(0.002);
  expect(head.rotation.y).toBeCloseTo(0);
  for (const foot of feet) expect(foot.parent!.rotation.x).toBeCloseTo(0);
});

it("turns across the angle seam and redirects from the displayed pose", () => {
  const root = new Group();
  const turn = createTravelTurn();
  const left = Math.PI - 0.2,
    right = -left;
  expect(turn(root, left, 0, false)).toBe(false);
  expect(root.rotation.y).toBe(left);
  expect(turn(root, right, 10, false)).toBe(true);
  expect(turn(root, right, 50, false)).toBe(true);
  expect(Math.abs(root.rotation.y)).toBeCloseTo(Math.PI);
  const displayed = root.quaternion.clone();
  expect(turn(root, 0, 50, false)).toBe(true);
  expect(root.quaternion.angleTo(displayed)).toBeCloseTo(0);
  expect(turn(root, 0, 130, false)).toBe(false);
  expect(root.rotation.y).toBe(0);
  expect(turn(root, 1, 140, true)).toBe(false);
  expect(root.rotation.y).toBe(1);
});

it.each([true, false])(
  "tracks player cadence, turns and arrival on a published edge (viewer %s)",
  async (own) => {
    const f = fixture(own);
    f.visible("near");
    f.update(900);
    await settle();
    const id = own ? "viewer" : "other";
    const record = f.actors.records.get(`user:${id}`)!;
    // Start due south to measure a right-angle turn onto this eastbound edge.
    record.yaw = 0;
    f.update(950);
    const render = vi.spyOn(record.model!, "render");
    const contact = vi.fn((_blending: boolean) => {});
    record.model!.groundPose = contact;
    const knee = new Bone();
    knee.name = "LeftLeg";
    const layout = record.model!.root.children[0] ?? new Group();
    if (!layout.parent) record.model!.root.add(layout);
    layout.add(knee);
    const steps = new Map([
      [
        id,
        {
          from: { x: 1, y: 2, sector: 724 },
          to: { x: 2, y: 2, sector: 724 },
          startedAt: 1000,
        },
      ],
    ]);
    const frame = (elapsed: number, delta: number, reduced = false) =>
      f.actors.update(1000 + elapsed, delta, reduced, steps);
    frame(0, 0);
    expect(render).toHaveBeenLastCalledWith("walk", 0, true, { gait: "walk" });
    expect(record.model!.root.rotation.y).toBeCloseTo(0);
    frame(40, 0.04);
    expect(record.model!.root.rotation.y).toBeCloseTo(Math.PI / 4);
    expect(record.gait).toBeCloseTo(0.096);
    const phase = record.gait;
    frame(40, 0.04);
    expect(record.gait).toBe(phase);
    frame(80, 0.04);
    expect(record.model!.root.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(record.gait).toBeCloseTo(0.192);
    frame(SECTOR_WALK_STEP_MS, 0.02);
    expect(record.root.position.x).toBeCloseTo(6);
    expect(render.mock.calls.at(-1)?.[0]).toBe("idle");
    expect(contact).toHaveBeenLastCalledWith(true, undefined);
    frame(SECTOR_WALK_STEP_MS + 10, 0.01, true);
    expect(contact).toHaveBeenLastCalledWith(false, undefined);
    expect(render).toHaveBeenLastCalledWith("idle", 0);
  },
);

it.each([true, false])(
  "eases ordinary walking across a remote edge and keeps sprint cadence (walking %s)",
  async (walking) => {
    const foot = {
      sector: 724,
      col: 2,
      row: 2,
      x: 0,
      z: 0,
      walking: walking || undefined,
    };
    const f = fixture(false, undefined, () => foot);
    f.visible("near");
    f.update(900);
    await settle();
    const record = f.actors.records.get("user:other")!;
    expect(record.root.position.x).toBeCloseTo(6);
    foot.col++;
    f.snapshot.users[0]!.longitude++;
    f.actors.sync(f.snapshot);
    const steps = new Map([
      [
        "other",
        {
          from: { sector: 724, x: 2, y: 2 },
          to: { sector: 724, x: 3, y: 2 },
          startedAt: 1000,
        },
      ],
    ]);
    for (let time = 1020; time <= 1600; time += 20) {
      f.actors.update(
        time,
        0.02,
        false,
        time <= 1000 + SECTOR_WALK_STEP_MS ? steps : undefined,
      );
      expect(record.root.position.x).toBeCloseTo(
        6 + Math.min(3, (time - 1000) * (walking ? 0.005 : 3 / SECTOR_WALK_STEP_MS)),
      );
    }
    foot.walking = undefined;
    foot.x = 0.4;
    for (let time = 1620; time <= 1700; time += 20) f.actors.update(time, 0.02, false);
    expect(record.root.position.x).toBeCloseTo(9.4);
    expect(record.moving).toBeFalse();
  },
);

it("blends travel starts and interrupted stops without accumulating changes on cached poses", () => {
  const pose = createTravelPose(),
    root = new Group(),
    layout = new Group(),
    joint = new Bone();
  root.add(layout);
  layout.add(joint);
  const sample = (x: number) => () => {
    joint.position.x = x;
    joint.rotation.y = x;
    return true;
  };
  const cached = () => true;
  expect(pose(root, false, 0, false, sample(0))).toBe(false);
  expect(pose(root, true, 10, false, sample(1))).toBe(true);
  expect(joint.position.x).toBe(0);
  expect(pose(root, true, 55, false, cached)).toBe(true);
  expect(joint.position.x).toBeCloseTo(0.5);
  expect(joint.rotation.y).toBeCloseTo(0.5);
  expect(pose(root, false, 55, false, sample(0))).toBe(true);
  expect(joint.position.x).toBeCloseTo(0.5);
  expect(pose(root, false, 100, false, cached)).toBe(true);
  expect(joint.position.x).toBeCloseTo(0.25);
  expect(pose(root, false, 145, false, cached)).toBe(false);
  expect(joint.position.x).toBe(0);
  expect(pose(root, true, 150, false, sample(1))).toBe(true);
  expect(pose(root, true, 160, true, cached)).toBe(false);
  expect(joint.position.x).toBe(1);
});

it.each(["right", "both"] as const)(
  "seats the %s grip while the wrist blends",
  (grip) => {
    const root = new Group();
    const scene = new Group();
    root.add(scene);
    const wrist = new Bone();
    const thumb = new Bone();
    const finger = new Bone();
    wrist.name = "RightHand";
    thumb.name = "RightHandThumb2";
    finger.name = "LeftHandIndex1";
    scene.add(wrist, finger);
    wrist.add(thumb);
    const draw = createTravelPose(root, grip);
    const sample = () => {
      wrist.rotation.y = thumb.rotation.y = finger.rotation.y = 1;
      return true;
    };
    draw(root, "slash", 0, false, sample, 200);
    draw(root, "slash", 100, false, sample, 200);
    expect(wrist.rotation.y).toBeCloseTo(0.5);
    expect(thumb.rotation.y).toBeCloseTo(1);
    expect(finger.rotation.y).toBeCloseTo(grip === "both" ? 1 : 0.5);
  },
);

it("keeps the outgoing hand pose through a grip load and skips blending on a seek", () => {
  const root = new Group();
  const scene = new Group();
  const hand = new Bone();
  root.add(scene);
  scene.add(hand);
  hand.position.x = 1;
  const draw = createTravelPose(root);
  hand.position.x = 0;
  const sample = () => true;
  expect(draw(root, "slash", 800, false, sample, 200)).toBe(true);
  expect(hand.position.x).toBe(1);
  expect(draw(root, "slash", 900, false, sample, 200)).toBe(true);
  expect(hand.position.x).toBeCloseTo(0.5);
  expect(draw(root, "slash", 1000, false, sample, 200)).toBe(false);
  expect(hand.position.x).toBe(0);
  const seek = createTravelPose(root);
  hand.position.x = 2;
  expect(seek(root, "punch", 1100, true, sample)).toBe(false);
  expect(hand.position.x).toBe(2);
});

it("continues a travel blend across detail changes and restores each rig's own sample", () => {
  const pose = createTravelPose(),
    root = new Group(),
    full = new Group(),
    distant = new Group(),
    hip = new Bone(),
    reducedHip = new Bone(),
    tassel = new Bone(),
    fringe = new Bone();
  hip.name = reducedHip.name = "hips";
  tassel.name = "tassel";
  fringe.name = "fringe";
  full.add(hip, tassel);
  distant.add(fringe, reducedHip);
  root.add(full);
  const cached = () => true;
  pose(root, false, 0, false, cached);
  pose(root, true, 10, false, () => {
    hip.position.x = 2;
    return true;
  });
  const switchTier = () => {
    root.remove(full);
    root.add(distant);
    reducedHip.position.x = 3;
    reducedHip.rotation.y = 1;
    fringe.position.y = 4;
    return true;
  };
  expect(pose(root, true, 55, false, switchTier)).toBe(true);
  expect(hip.position.x).toBe(2);
  expect(reducedHip.position.x).toBeCloseTo(1.5);
  expect(reducedHip.rotation.y).toBeCloseTo(0.5);
  expect(fringe.position.y).toBe(4);
  expect(pose(root, true, 100, false, cached)).toBe(false);
  expect(reducedHip.position.x).toBe(3);
  expect(reducedHip.rotation.y).toBeCloseTo(1);
});

it("keeps a swinging fitted toe above the local floor on a scaled actor", () => {
  const pose = createTravelPose(),
    root = new Group(),
    layout = new Group(),
    foot = new Bone();
  foot.name = "foot-1";
  root.position.y = 5;
  root.scale.setScalar(2);
  root.add(layout);
  layout.add(foot);
  const sample = (height: number, pitch: number) => () => {
    foot.position.y = height;
    foot.rotation.x = pitch;
    return true;
  };
  pose(root, false, 0, false, sample(0.09, 0));
  pose(root, true, 10, false, sample(0.18, 1));
  pose(root, true, 55, false, sample(0.18, 1));
  const toe = foot.localToWorld(new Vector3(0, -0.09, 0.19));
  expect(toe.y).toBeGreaterThanOrEqual(5);
  pose(root, true, 100, false, () => true);
  expect(foot.position.y).toBeCloseTo(0.18);
  expect(foot.rotation.x).toBeCloseTo(1);
});

it("paces story footsteps by distance and actor size, including a paused clock", async () => {
  const f = fixture();
  const user = f.snapshot.users[0]!;
  user.npcScale = 2;
  user.npcWalk = {
    tiles: [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ],
    startAt: 1000,
    stepMs: 3000,
  };
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.actors.update(1000, 0.1, false, undefined, 1100);
  await settle();
  const record = f.actors.records.get("user:other")!;
  const render = vi.spyOn(record.model!, "render");
  const sample = (now: number, clock: number) => {
    f.actors.update(now, 0.1, false, undefined, clock);
    expect(render.mock.calls.at(-1)?.[0]).toBe("walk");
    return render.mock.calls.at(-1)![1];
  };
  const time = sample(1100, 1200);
  expect(time).toBeCloseTo(0.1 / (2 * 1.54), 5);
  expect(sample(1200, 1200)).toBe(time);
  expect(sample(1300, 3200) - time).toBeCloseTo(0.24);
  f.actors.update(1400, 0.1, true, undefined, 3300);
  expect(render).toHaveBeenLastCalledWith("idle", 0);
});

it("paces distant idle poses while the viewer and returning actors sample immediately", async () => {
  const f = fixture(true);
  f.snapshot.users.push({ ...f.snapshot.users[0]!, userId: "other" });
  f.actors.sync(f.snapshot);
  f.pixels(20);
  f.visible("near");
  f.update(900);
  await settle();
  const viewer = vi.spyOn(f.actors.records.get("user:viewer")!.model!, "render");
  const other = vi.spyOn(f.actors.records.get("user:other")!.model!, "render");
  for (let i = 0; i < 60; i++) f.update(1000 + (i * 1000) / 60);
  expect(viewer).toHaveBeenCalledTimes(60);
  expect(other.mock.calls.length).toBeGreaterThanOrEqual(15);
  expect(other.mock.calls.length).toBeLessThanOrEqual(16);
  other.mockClear();
  f.visible("retained");
  f.update(2000);
  f.visible("near");
  f.update(2000);
  expect(other).toHaveBeenCalledTimes(1);
  f.actors.update(2000, 0, true);
  expect(other).toHaveBeenLastCalledWith("idle", 0);
  f.pixels(112);
  for (let i = 0; i < 5; i++) f.update(2000 + i);
  expect(other).toHaveBeenCalledTimes(7);
});

it("holds grounded idle poses through reduced-motion turns and resumes on the next frame", async () => {
  const f = fixture();
  f.visible("near");
  f.pixels(15);
  f.update(900);
  await settle();
  const actor = f.actors.records.get("user:other")!;
  const rig = actor.model!;
  const render = vi.spyOn(rig, "render");
  const ground = vi.fn();
  rig.groundPose = ground;
  f.actors.update(1000, 0, true);
  actor.yaw = 1;
  f.actors.update(1100, 0.1, true);
  expect(rig.root.rotation.y).toBe(1);
  expect(render).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenLastCalledWith("idle", 0);
  expect(ground).toHaveBeenCalledTimes(1);

  f.visible("retained");
  f.actors.update(1200, 0.1, true);
  f.visible("near");
  f.actors.update(1300, 0.1, true);
  expect(ground).toHaveBeenCalledTimes(2);
  f.update(1300);
  expect(ground).toHaveBeenCalledTimes(3);
  expect(render.mock.lastCall?.[1]).toBeGreaterThan(0);
});

it("paces tiny patrols with the scenery while pursuits and large patrols keep full rate", async () => {
  const f = fixture();
  f.map.mockReturnValue(sectorMap(12, 12, () => ({ zone: "village" })));
  const user = f.snapshot.users[0]!;
  const anchor = { x: 2, y: 2 };
  user.isVillageDuty = true;
  user.npcWander = {
    anchor,
    radius: 2,
    seed: "guard",
    villageOnly: true,
    wildOnly: false,
  };
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.pixels(28 / 1.8);
  f.actors.update(0, 0, false, undefined, 0);
  await settle();
  const guard = [...f.actors.records.values()][0]!;
  let elapsed = 0;
  let steps = 0;
  while (elapsed < 10000) {
    elapsed += 1000 / 30;
    const before = guard.root.position.clone();
    expect(f.actors.update(elapsed, 1 / 30, false, undefined, elapsed)).toBe(false);
    if (!before.equals(guard.root.position) && guard.moving) steps++;
    if (steps >= 3) break;
  }
  expect(steps).toBe(3);
  f.modelCeiling.mockReturnValue("distant");
  f.pixels(60);
  expect(f.actors.update(elapsed, 0, false, undefined, elapsed)).toBe(true);
  f.pixels(28 / 1.8);
  user.npcWander.pursuit = {
    startedAt: elapsed,
    targetUserId: "target",
    path: [anchor, { x: 3, y: 2 }],
  };
  f.actors.sync(f.snapshot);
  const mid = elapsed + wander.WANDER_STEP_MS / 2;
  expect(f.actors.update(mid, 1 / 60, false, undefined, mid)).toBe(true);
  expect(guard.root.position.x).toBeCloseTo(7.5);

  // The clock still advances when all animation and weather are off.
  expect(f.actors.update(mid - 1, 0, true, undefined, mid - 1)).toBe(false);
  expect(guard.root.position.x).toBe(6);
  expect(f.actors.patrolChanged(mid - 1)).toBe(false);
  expect(f.actors.patrolChanged(mid)).toBe(true);
  expect(f.actors.update(mid, 0, true, undefined, mid)).toBe(false);
  expect(guard.root.position.x).toBe(9);
  expect(f.actors.patrolChanged(mid + 10)).toBe(false);
  expect(f.actors.patrolChanged(mid + 60000)).toBe(true);
});

it("keeps a distant scripted walk on its exact route between rig samples", async () => {
  const f = fixture();
  f.snapshot.users[0]!.isNpc = true;
  f.snapshot.users[0]!.npcWalk = {
    tiles: [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ],
    startAt: 1000,
    stepMs: 3000,
  };
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.pixels(20);
  f.actors.update(1001, 1 / 60, false, undefined, 1001);
  await settle();
  const record = [...f.actors.records.values()][0]!;
  const render = vi.spyOn(record.model!, "render");
  for (let i = 1; i <= 60; i++) {
    const now = 1000 + (i * 1000) / 60;
    const gait = record.gait;
    expect(f.actors.update(now, 1 / 60, false, undefined, now)).toBe(true);
    expect(record.root.position.x).toBeCloseTo(6 + i / 60, 5);
    expect(record.gait).toBeGreaterThan(gait);
  }
  expect(render.mock.calls.length).toBeGreaterThanOrEqual(30);
  expect(render.mock.calls.length).toBeLessThanOrEqual(31);
});

it("binds a newly decoded distant layout even within the same idle sample", async () => {
  const f = fixture();
  f.visible("near");
  f.update(900);
  await settle();
  f.update(1000);
  const record = f.actors.records.get("user:other")!,
    original = f.loaded[0]!;
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  f.pixels(20);
  f.update(1010);
  expect(record.model?.root.children).toEqual([original.root]);
  const replacement = model("distant");
  held.resolve(replacement);
  await settle();
  f.update(1010);
  expect(record.model?.root.children).toEqual([replacement.root]);
});

it("replaces a pending travel request at the latest size before its first draw", async () => {
  const f = fixture();
  const waiting = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => waiting.promise);
  f.visible("near");
  f.pixels(120);
  f.update(1000);
  const signal = f.load.mock.calls[0]![2];
  f.pixels(20);
  f.update(1001);
  expect(signal.aborted).toBeTrue();
  await settle();
  const current = f.actors.records.get("user:other")!.model!;
  expect(current.root.children).toEqual([f.loaded[0]!.root]);
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual(["full", "distant"]);
  expect(f.load.mock.calls[1]?.[3]?.height).toBeCloseTo(36);
  const stale = model("full");
  waiting.resolve(stale);
  await settle();
  expect(stale.dispose).toHaveBeenCalledTimes(1);
  expect(f.actors.records.get("user:other")!.model).toBe(current);
});

it("keeps the ready outfit while crossing the middle tier on the way to overview", async () => {
  const f = fixture();
  f.visible("near");
  f.pixels(120);
  f.update(1000);
  await settle();
  const record = f.actors.records.get("user:other")!;
  f.zoomingOut.mockReturnValue(true);
  f.pixels(60);
  f.update(1017);
  await settle();
  expect(record.model?.root.children).toEqual([f.loaded[0]!.root]);
  expect(f.load).toHaveBeenCalledTimes(1);
  f.pixels(25);
  f.update(1034);
  await settle();
  f.update(1051);
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual(["full", "distant"]);
  expect(record.model?.root.children).toEqual([f.loaded[1]!.root]);
  expect(f.load.mock.calls[1]?.[3]?.height).toBeCloseTo(45);
  f.zoomingOut.mockReturnValue(false);
  f.pixels(60);
  f.update(1068);
  await settle();
  expect(f.load.mock.calls[2]?.[3]?.detail).toBe("medium");
});

it("discards a predicted street outfit when zoom reverses before it loads", async () => {
  const f = fixture();
  f.visible("near");
  f.pixels(25);
  f.update(1000);
  await settle();
  const record = f.actors.records.get("user:other")!;
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  f.pixels(60);
  f.approachPixelsPerMetre.mockReturnValue(120);
  f.update(1034);
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual(["distant", "full"]);
  const signal = f.load.mock.calls[1]![2];
  f.approachPixelsPerMetre.mockReturnValue(0);
  f.zoomingOut.mockReturnValue(true);
  f.update(1051);
  f.pixels(25);
  f.update(1068);
  expect(signal.aborted).toBeTrue();
  const stale = model("full");
  held.resolve(stale);
  await settle();
  f.update(1085);
  expect(stale.dispose).toHaveBeenCalledTimes(1);
  expect(record.model?.root.children).toEqual([f.loaded[0]!.root]);
  expect(f.load).toHaveBeenCalledTimes(2);
});

it("loads the near outfit directly when returning to street view", async () => {
  const f = fixture();
  f.visible("near");
  f.pixels(25);
  f.update(1000);
  await settle();
  f.approachPixelsPerMetre.mockReturnValue(120);
  f.pixels(60);
  f.update(1017);
  await settle();
  f.pixels(120);
  f.approachPixelsPerMetre.mockReturnValue(0);
  f.update(1034);
  await settle();
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual(["distant", "full"]);
});

it.each([
  ["medium", 120],
  ["full", 70],
] as const)(
  "respects the %s limit and a smaller projected silhouette at %i px/m",
  async (limit, density) => {
    const f = fixture();
    f.visible("near");
    f.pixels(25);
    f.update(1000);
    await settle();
    f.modelCeiling.mockReturnValue(limit);
    f.approachPixelsPerMetre.mockReturnValue(density);
    f.pixels(60);
    f.update(1017);
    await settle();
    expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual([
      "distant",
      "medium",
    ]);
  },
);

it("honours a lower device cap during an outward zoom", async () => {
  const f = fixture();
  f.visible("near");
  f.pixels(120);
  f.update(1000);
  await settle();
  f.zoomingOut.mockReturnValue(true);
  f.modelCeiling.mockReturnValue("medium");
  f.update(1017);
  await settle();
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual(["full", "medium"]);
});

it("loads the speaker at the close-up tier and releases the queue on framing timeout", async () => {
  const f = fixture();
  f.visible("near");
  f.pixels(20);
  f.modelCeiling.mockReturnValue("medium");
  const held = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => held.promise);
  const speaker = { key: "user:tutor", since: 1000, silent: false };
  const scene = {
    ...f.snapshot,
    users: [
      ...f.snapshot.users,
      { ...f.snapshot.users[0]!, userId: "tutor", longitude: 4 },
    ],
  };
  f.actors.sync({ ...scene, speaker: { ...speaker, onFramed: vi.fn() } });
  f.update(1000);
  f.pixels(60);
  f.update(1100);
  await settle();
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual(["medium"]);
  expect(f.actors.records.get("user:tutor")?.pending).toBeDefined();
  expect(f.actors.records.get("user:other")?.pending).toBeUndefined();

  f.actors.sync({ ...scene, speaker });
  f.pixels(400);
  f.update(3600);
  await settle();
  expect(f.actors.records.get("user:other")?.model).toBeDefined();
  held.resolve(model("medium"));
  await settle();
  expect(f.actors.records.get("user:tutor")?.model).toBeDefined();
  expect(f.load).toHaveBeenCalledTimes(2);
});

it("uses the projected tier for dialogue outside the framing wait", async () => {
  const f = fixture();
  f.pixels(20);
  f.actors.sync({
    ...f.snapshot,
    speaker: { key: "user:other", since: 1000, silent: false },
  });
  f.update(1000);
  await settle();
  expect(f.load.mock.calls.map((call) => call[3]?.detail)).toEqual(["distant"]);
});

it("requests the visible map tier first and upgrades without removing a ready actor", async () => {
  const f = fixture();
  f.visible("near");
  f.pixels(30);
  f.update(1000);
  await settle();
  expect(f.load.mock.calls[0]?.[3]?.detail).toBe("distant");
  const record = f.actors.records.get("user:other")!,
    original = f.loaded[0]!;
  f.pixels(100);
  f.update(1100);
  expect(record.model?.root.children).toEqual([original.root]);
  await settle();
  f.update(1200);
  expect(f.load.mock.calls[1]?.[3]?.detail).toBe("full");
  expect(record.model?.root.children).toEqual([f.loaded[1]!.root]);
  f.pixels(30);
  f.update(1300);
  expect(record.model?.root.children).toEqual([original.root]);
  // The fallback model switches cached layouts during rendering, even at idle time zero.
  f.actors.update(1400, 0, true);
  f.pixels(100);
  f.actors.update(1500, 0, true);
  expect(record.model?.root.children).toEqual([f.loaded[1]!.root]);
  expect(f.load).toHaveBeenCalledTimes(2);
});

it("samples bridge support after crowd offsets and returns to the water surface away from the deck", () => {
  const surface = vi.fn((x: number, _z: number, height: number) =>
    x > 5 ? 0.12 : height,
  );
  const f = fixture(false, surface);
  f.update(1000);
  const record = f.actors.records.get("user:other");
  if (!record) throw Error("Missing test actor");
  expect(record.root.position.y).toBe(0.12);
  expect(surface).toHaveBeenLastCalledWith(
    record.root.position.x,
    record.root.position.z,
    0,
  );
  const user = f.snapshot.users[0];
  if (!user) throw Error("Missing test player");
  user.longitude = 0;
  f.actors.sync(f.snapshot);
  f.update(2000);
  expect(record.root.position.y).toBe(0);
});

it("retains a single travel portrait through retries and replaces it with the moving model", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
  const f = fixture();
  const sprite = new Sprite();
  const dispose = vi.fn(() => {
    sprite.removeFromParent();
    sprite.material.dispose();
  });
  const image = vi
    .spyOn(billboards, "loadWorldBillboard")
    .mockResolvedValue({ sprite, dispose });
  const unavailable = new Error("Missing model");
  f.load.mockRejectedValueOnce(unavailable).mockRejectedValueOnce(unavailable);
  f.visible("near");
  f.update(1000);
  await settle();
  const actor = f.actors.records.get("user:other")!;
  expect(sprite.parent).toBe(actor.root);
  f.update(30999);
  expect(f.load).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(31000);
  f.update(31000);
  await settle();
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(image).toHaveBeenCalledTimes(1);
  expect(sprite.parent).toBe(actor.root);
  clock.mockReturnValue(61000);
  f.update(61000);
  expect(sprite.parent).toBe(actor.root);
  await settle();
  expect(actor.model?.root.parent).toBe(actor.root);
  expect(sprite.parent).toBeNull();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(actor.retry).toBeUndefined();
  f.update(92000);
  expect(f.load).toHaveBeenCalledTimes(3);
});

it.each([true, false])(
  "keeps a pickable map marker when all art fails and removes it on recovery (model %s)",
  async (withModel) => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    const f = fixture();
    if (!withModel) {
      f.snapshot.users[0]!.spriteAppearance = undefined;
      f.actors.sync(f.snapshot);
    }
    const error = new Error("Offline");
    f.load.mockRejectedValueOnce(error);
    const sprite = new Sprite();
    const image = vi
      .spyOn(billboards, "loadWorldBillboard")
      .mockRejectedValueOnce(error)
      .mockResolvedValue({ sprite, dispose: () => sprite.material.dispose() });
    f.visible("near");
    f.update(1000);
    expect(f.actors.proxies()).toHaveLength(0);
    await settle();
    const actor = f.actors.records.get("user:other")!;
    const marker = actor.root.children.find((child) => child !== actor.proxy);
    expect(marker?.visible).toBe(true);
    expect(actor.root.visible).toBe(true);
    const hit = f.pickAt(actor.proxy);
    expect(hit).toMatchObject({ type: "avatar", key: "user:other" });
    f.update(30999);
    expect(image).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(31000);
    f.update(31000);
    expect(marker?.parent).toBe(actor.root);
    await settle();
    expect(marker?.parent).toBeNull();
    expect((withModel ? actor.model?.root : sprite)?.parent).toBe(actor.root);
    expect(f.pickAt(actor.proxy)).toEqual(hit);
    expect(actor.retry).toBeUndefined();
  },
);

it("does not retry a successful portrait-only travel actor", async () => {
  const f = fixture();
  const sprite = new Sprite();
  const dispose = () => sprite.material.dispose();
  const image = vi
    .spyOn(billboards, "loadWorldBillboard")
    .mockResolvedValue({ sprite, dispose });
  f.snapshot.users[0]!.spriteAppearance = undefined;
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.update(1000);
  await settle();
  f.update(62000);
  expect(image).toHaveBeenCalledTimes(1);
  expect(f.load).not.toHaveBeenCalled();
});

it("anchors only close viewer contacts to the planted feet in the existing shadow batch", async () => {
  const f = fixture(true);
  f.visible("near");
  f.pixels(220);
  f.update(1000);
  await settle();
  const viewer = f.actors.records.get("user:viewer")!.model!;
  viewer.groundPose = () => {};
  const toes = ["Left", "Right"].map((side, i) => {
    const foot = new Bone(),
      toe = new Bone();
    toe.name = `${side}ToeBase`;
    foot.position.set(i ? -0.1 : 0.1, 0.12, -0.08);
    toe.position.set(0, -0.07, 0.14);
    foot.add(toe);
    viewer.root.add(foot);
    return toe;
  });
  const contacts = f.actors.container.children.find(
    (part): part is InstancedMesh => part instanceof InstancedMesh,
  )!;
  f.update(1100);
  expect(contacts.count).toBe(3);
  const position = new Vector3()
    .setFromMatrixPosition(toes[0]!.parent!.matrixWorld)
    .lerp(new Vector3().setFromMatrixPosition(toes[0]!.matrixWorld), 0.58);
  expect(contacts.instanceMatrix.array[28]).toBeCloseTo(position.x);
  expect(contacts.instanceMatrix.array[30]).toBeCloseTo(position.z);
  toes[0]!.parent!.position.y += 0.2;
  f.update(1200);
  expect(contacts.count).toBe(2);
  f.pixels(16);
  f.update(1300);
  expect(contacts.count).toBe(1);
  f.pixels(220);
  f.modelCeiling.mockReturnValue("medium");
  f.update(1400);
  expect(contacts.count).toBe(1);
});

it.each([true, false])(
  "keeps close water contacts through strides and clears them on ice (viewer %s)",
  async (own) => {
    const point = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
    const f = fixture(
      own,
      () => -WORLD_WATER_DROP,
      () => point,
    );
    f.terrain.openWater = true;
    f.trackSurface.mockReturnValue("ocean");
    const snapshot = { ...f.snapshot, thirdPerson: true };
    f.actors.sync(snapshot);
    f.visible("near");
    f.pixels(220);
    f.update(1000);
    await settle();
    const model = f.actors.records.get(own ? "user:viewer" : "user:other")!.model!;
    model.groundPose = () => {};
    const ankle = new Bone(),
      toe = new Bone();
    toe.name = "LeftToeBase";
    ankle.position.y = 0.12;
    toe.position.set(0, -0.07, 0.14);
    ankle.add(toe);
    model.root.add(ankle);
    f.update(1100);
    f.update(1200);
    const batch = f.actors.container.getObjectByName(
      "ground-contacts",
    ) as InstancedMesh;
    expect(batch.count).toBe(2);
    // The second instance encodes the planted sole's glow in its vertical scale.
    expect(batch.instanceMatrix.array[16 + 5]).toBeGreaterThan(1);
    expect(f.trackSurface).not.toHaveBeenCalled();
    expect(f.actors.container.getObjectByName("travel-tracks")).toBeUndefined();
    // The wider sprint view projects a roughly 190px character.
    f.pixels(106);
    point.x += 0.1;
    f.update(1250);
    expect(f.actors.records.get(own ? "user:viewer" : "user:other")!.moving).toBeTrue();
    expect(batch.count).toBe(2);
    expect(batch.instanceMatrix.array[16 + 5]).toBeGreaterThan(1.9);
    expect(f.trackSurface).toHaveBeenCalledTimes(own ? 1 : 0);
    ankle.position.y += 0.25;
    point.x += 0.1;
    f.update(1300);
    expect(batch.count).toBe(1);
    ankle.position.y -= 0.25;
    f.pixels(16);
    f.update(1400);
    expect(batch.count).toBe(1);
    f.pixels(220);
    f.terrain.openWater = false;
    f.trackSurface.mockReturnValue("ice");
    f.actors.sync(snapshot);
    f.update(1500);
    expect(batch.count).toBe(own ? 2 : 1);
    if (own) expect(batch.instanceMatrix.array[16 + 5]).toBe(1);
  },
);

it("plays surface contacts only for ground travel and one landing after a double jump", () => {
  const leap = createTravelJump();
  const point = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const f = fixture(
    true,
    undefined,
    () => point,
    false,
    (dt, _, y) => leap.advance(dt, y),
  );
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  let now = 1000;
  const advance = (frames: number, distance = 0) => {
    for (let i = 0; i < frames; i++) {
      point.x += distance;
      now += 17;
      f.update(now);
    }
  };
  advance(20);
  expect(f.sound).not.toHaveBeenCalled();
  advance(30, 0.08);
  expect(f.sound.mock.calls[0]?.[0].offset).toBe(
    footfallSound("snow", 1, 0, false).offset,
  );
  expect(f.sound.mock.calls[1]?.[0].offset).toBe(
    footfallSound("snow", 2, 0, false).offset,
  );
  f.sound.mockClear();
  leap.request();
  advance(12, 0.1);
  leap.request();
  advance(15, 0.1);
  expect(f.sound.mock.calls).toEqual([[jumpSound(false)], [jumpSound(true)]]);
  f.trackSurface.mockReturnValue("ocean");
  advance(90);
  expect(f.sound).toHaveBeenCalledTimes(3);
  const gait = f.actors.records.get("user:viewer")!.gait;
  expect(f.sound).toHaveBeenLastCalledWith(
    footfallSound("ocean", Math.floor(gait * 2), 0, true),
  );
});

it("shares launch effects across a double jump and skips reduced motion", async () => {
  const leap = createTravelJump();
  const point = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const f = fixture(
    true,
    undefined,
    () => point,
    false,
    (dt, _, y) => leap.advance(dt, y),
  );
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  f.visible("near");
  f.update(1000);
  await settle();
  leap.request();
  f.update(1020);
  const batch = f.actors.container.getObjectByName("travel-tracks") as InstancedMesh;
  expect(batch.visible).toBeTrue();
  const first = batch.count;
  expect(first).toBeGreaterThan(0);
  point.x += 0.1;
  f.update(1040);
  expect(batch.count).toBe(first);
  const origin = batch.instanceMatrix.array[12];
  leap.request();
  f.update(1060);
  expect(batch.count).toBeGreaterThan(first);
  expect(batch.instanceMatrix.array[12]).toBe(origin);
  expect(batch.instanceMatrix.array[first * 16 + 13]).toBeGreaterThan(0.5);
  expect(f.trackSurface).toHaveBeenCalledTimes(1);
  f.update(1600);
  expect(batch.visible).toBeFalse();
  leap.reset();
  leap.request();
  f.actors.update(1700, 0.016, true);
  expect(f.trackSurface).toHaveBeenCalledTimes(1);
  expect(batch.visible).toBeFalse();
});

it("leaves one stationary print per planted foot and retires it with the viewer effects", async () => {
  const point = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const f = fixture(true, undefined, () => point);
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  f.visible("near");
  f.pixels(220);
  f.update(1000);
  await settle();
  const model = f.actors.records.get("user:viewer")!.model!;
  model.groundPose = () => {};
  const ankle = new Bone(),
    toe = new Bone();
  toe.name = "LeftToeBase";
  ankle.position.y = 0.12;
  toe.position.set(0, -0.07, 0.14);
  ankle.add(toe);
  model.root.add(ankle);
  f.update(1050);
  expect(f.actors.container.getObjectByName("travel-tracks")).toBeUndefined();
  point.x += 0.1;
  f.update(1100);
  const batch = f.actors.container.getObjectByName("travel-tracks") as InstancedMesh;
  expect(batch.visible).toBeTrue();
  expect(batch.count).toBe(2); // The imprint and its spray share a draw.
  const x = batch.instanceMatrix.array[12];
  point.x += 0.1;
  f.update(1150);
  expect(batch.count).toBe(2);
  expect(batch.instanceMatrix.array[12]).toBe(x);
  ankle.position.y += 0.25;
  point.x += 0.1;
  f.update(1200);
  ankle.position.y -= 0.25;
  point.x += 0.1;
  f.update(1250);
  expect(batch.count).toBe(4);
  f.update(8400);
  expect(batch.visible).toBeFalse();
  point.x += 0.1;
  f.update(8500);
  expect(batch.visible).toBeTrue();
  f.actors.update(8600, 0.1, true);
  expect(batch.visible).toBeFalse();
  f.actors.dispose();
  expect(batch.parent).toBeNull();
});

it("batches foot shadows for nearby models and clears them when they leave the view", async () => {
  const f = fixture(true);
  f.snapshot.users.push({ ...f.snapshot.users[0]!, userId: "other" });
  f.actors.sync(f.snapshot);
  f.visible("near");
  f.update(1000);
  await settle();
  f.update(1100);
  const contacts = f.actors.container.children.find(
    (child): child is InstancedMesh => child instanceof InstancedMesh,
  )!;
  expect(contacts.count).toBe(2);
  expect(contacts.visible).toBeTrue();
  f.visible("outside");
  f.update(1200);
  expect(contacts.visible).toBeFalse();
  expect(contacts.count).toBe(0);
  f.actors.dispose();
  expect(contacts.parent).toBeNull();
});

it("moves a tile-only bystander aside without moving either reported footing", async () => {
  const viewer = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  let precise = false;
  const f = fixture(true, undefined, (id) =>
    id === "viewer" ? viewer : precise ? { ...viewer, x: 0.25 } : undefined,
  );
  f.snapshot.users.push({ ...f.snapshot.users[0]!, userId: "other" });
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  f.visible("near");
  f.update(1000);
  await settle();
  const own = f.actors.records.get("user:viewer")!,
    other = f.actors.records.get("user:other")!;
  viewer.x = other.root.position.x - 6;
  viewer.z = other.root.position.z + 6;
  for (let i = 1; i <= 30; i++) f.update(1000 + i * 20);
  expect(own.root.position.x).toBeCloseTo(6 + viewer.x);
  expect(own.root.position.distanceTo(other.root.position)).toBeGreaterThan(0.7);
  precise = true;
  for (let i = 31; i <= 60; i++) f.update(1000 + i * 20);
  expect(other.root.position.x).toBeCloseTo(6.25);
  expect(other.root.position.z).toBeCloseTo(-6 + viewer.z);
});

it("keeps a shared harvest clear without moving bystanders with exact positions", async () => {
  const viewer = { sector: 724, col: 2, row: 2, x: -0.5, z: 0 };
  const f = fixture(true, undefined, (id) =>
    id === "viewer" ? viewer : id === "standing" ? { ...viewer, x: 0.4 } : undefined,
  );
  for (const userId of ["other", "second", "standing"])
    f.snapshot.users.push({ ...f.snapshot.users[0]!, userId });
  f.actors.sync({
    ...f.snapshot,
    thirdPerson: true,
    resources: [
      {
        x: 2,
        y: 2,
        sector: 724,
        mapId: "village",
        questId: "herb",
        generation: 0,
        revision: 1,
        seconds: 12,
        appearance: {
          name: "Muskshade",
          kind: "flower",
          color: "#aa667f",
          accent: "#ffeef3",
          habitat: "shade",
        },
        timer: { id: "harvest", start: 0, deadline: 12000 },
      },
    ],
  });
  f.visible("near");
  f.actors.update(1000, 0.02, false, undefined, 1000);
  await settle();
  for (let i = 1; i <= 30; i++)
    f.actors.update(1000 + i * 20, 0.02, false, undefined, 1000 + i * 20);
  const at = (id: string) => f.actors.records.get(`user:${id}`)!.root.position;
  expect(at("viewer").x).toBeCloseTo(6);
  expect(f.sound).toHaveBeenCalledTimes(1);
  expect(at("standing").x).toBeCloseTo(6.4);
  expect(at("other").distanceTo(at("second"))).toBeGreaterThan(0.68);
  for (const id of ["other", "second"]) {
    const x = at(id).x - 6,
      z = at(id).z + 6;
    expect(insideTravelCell({ x, z })).toBeTrue();
    expect(Math.hypot(x, z)).toBeGreaterThan(1.4);
    expect(Math.hypot(x - resourceOffset.x, z - resourceOffset.z)).toBeGreaterThan(1.4);
  }
  f.actors.dispose();
});

it("keeps a tile-only bystander clear of the line from hunter to quarry", async () => {
  const viewer = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const landing = { x: 0, z: 1.5 };
  const f = fixture(
    true,
    undefined,
    (id) =>
      id === "viewer" ? viewer : id === "standing" ? { ...viewer, x: 0.4 } : undefined,
    false,
    undefined,
    () => landing,
  );
  for (const userId of ["other", "standing"])
    f.snapshot.users.push({ ...f.snapshot.users[0]!, userId });
  const scene = { ...f.snapshot, thirdPerson: true };
  f.actors.sync(scene);
  f.visible("near");
  f.update(1000);
  await settle();
  const at = (id: string) => f.actors.records.get(`user:${id}`)!.root.position;
  let now = 1000;
  for (const x of [3, 1]) {
    f.actors.sync({
      ...scene,
      quarry: {
        track: { x: 2, y: 1 },
        approach: { x: 2, y: 2 },
        target: { x, y: 2 },
      },
    });
    for (let i = 0; i < 60; i++) {
      now += 20;
      f.update(now);
    }
    expect(at("viewer").x).toBeCloseTo(6);
    expect(at("standing").x).toBeCloseTo(6.4);
    // A trunk can shift the quarry to one side of its marked cell.
    const delta = at("other").clone().sub(at("viewer"));
    expect(delta.x * (x - 2)).toBeLessThan(0);
    expect(delta.z / delta.x).toBeCloseTo(landing.z / (3 * (x - 2)));
    expect(at("viewer").distanceTo(at("other"))).toBeGreaterThan(1.4);
    expect(insideTravelCell({ x: at("other").x - 6, z: at("other").z + 6 })).toBeTrue();
  }
  f.actors.dispose();
});

it("advances the local stride during both steering and routed travel with idle animations disabled", async () => {
  const viewer = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const f = fixture(true, undefined, () => viewer);
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  f.visible("near");
  f.actors.update(0, 0, true);
  await settle();
  const actor = f.actors.records.get("user:viewer")!;
  const render = vi.spyOn(actor.model!, "render");
  viewer.z = -0.1;
  f.actors.update(25, 0.025, true);
  const phase = actor.gait;
  expect(phase).toBeGreaterThan(0);
  expect(render).toHaveBeenLastCalledWith("walk", phase, true, { gait: "walk" });
  viewer.row = 3;
  viewer.z = 0;
  const step = new Map([
    [
      "viewer",
      {
        from: { x: 2, y: 2, sector: 724 },
        to: { x: 2, y: 3, sector: 724 },
        startedAt: 25,
      },
    ],
  ]);
  f.actors.update(75, 0.05, true, step);
  expect(actor.gait).toBeGreaterThan(phase);
  expect(actor.root.position.z).toBeCloseTo(-7.55);
  expect(render).toHaveBeenLastCalledWith("walk", actor.gait, true, { gait: "walk" });
  f.actors.update(125, 0.05, true, step);
  expect(render).toHaveBeenLastCalledWith("walk", actor.gait, true, { gait: "walk" });
  f.actors.update(142, 0.017, true);
  expect(render).toHaveBeenLastCalledWith("idle", 0);
});

it("uses the local cell and offset together while the presence list changes tiles", async () => {
  const viewer = { sector: 724, col: 2, row: 2, x: 0, z: -1.45 };
  const f = fixture(true, undefined, () => viewer);
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  f.visible("near");
  f.update(0);
  await settle();
  const actor = f.actors.records.get("user:viewer")!;
  expect(actor.root.position.z).toBeCloseTo(-7.45);
  viewer.row = 3;
  viewer.z = 1.49;
  f.update(16);
  expect(actor.root.position.z).toBeCloseTo(-7.51);
  expect(actor.moving).toBe(true);
  f.snapshot.users[0]!.latitude = 3;
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  viewer.z = 1.43;
  f.update(32);
  expect(actor.root.position.z).toBeCloseTo(-7.57);
});

it.each([30, 60, 144])("keeps up with a continuous camera turn at %i Hz", (rate) => {
  const root = new Group();
  const turn = createTravelTurn();
  for (let i = 0; i <= rate; i++)
    turn(root, (2.2 * i) / rate, (1000 * i) / rate, false);
  expect(root.rotation.y).toBeCloseTo(2.2, 3);
});

it("reuses the viewer's rig through alternating profile and presence portraits", async () => {
  const f = fixture(true);
  f.visible("near");
  f.update(1000);
  await settle();
  const original = f.actors.records.get("user:viewer")!.model;
  const viewer = f.snapshot.users[0]!;
  for (let i = 1; i <= 4; i++) {
    viewer.latitude++;
    viewer.avatar = viewer.avatarLight =
      i % 2 ? "https://example.org/avatar.png" : null;
    f.actors.sync(f.snapshot);
    f.update(1000 + i * 100);
    await settle();
    expect(f.actors.records.get("user:viewer")?.model).toBe(original);
  }
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.loaded[0]?.dispose).not.toHaveBeenCalled();
});

it("eases the local shoreline step and settles at the new support height", () => {
  const foot = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const f = fixture(
    true,
    (x) => (x > 6 ? -0.18 : 0),
    () => foot,
  );
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  f.update(1000);
  const position = f.actors.records.get("user:viewer")!.root.position;
  foot.x = 0.08;
  f.update(1017);
  expect(position.x).toBeCloseTo(6.08);
  expect(position.y).toBeLessThan(0);
  expect(position.y).toBeGreaterThan(-0.1);
  for (let i = 2; i <= 20; i++) f.update(1000 + i * 17);
  expect(position.y).toBe(-0.18);
});

it("clears a wall mid-stride and lands on the destination at the published time", async () => {
  const f = fixture(true);
  f.visible("near");
  f.update(900);
  await settle();
  f.update(950);
  const record = f.actors.records.get("user:viewer")!;
  const steps = new Map([
    [
      "viewer",
      {
        from: { x: 1, y: 2, sector: 724 },
        to: { x: 2, y: 2, sector: 724 },
        startedAt: 1000,
        vault: { top: 4.7, duration: 540 },
      },
    ],
  ]);
  f.actors.update(1270, 0.05, false, steps);
  expect(f.sound).toHaveBeenCalledWith(jumpSound(false));
  expect(record.root.position.y).toBeGreaterThan(4.7);
  expect(record.root.position.x).toBeCloseTo(4.5);
  f.actors.update(1540, 0.05, false, steps);
  expect(record.root.position.y).toBeCloseTo(0);
  expect(record.root.position.x).toBeCloseTo(6);
  f.actors.dispose();
});

it.each([true, false])(
  "projects offscreen remote jumps at idle cadence until visible, reduced motion %s",
  (reduced) => {
    const jump = { y: 0, speed: 28, receivedAt: 1000 };
    const f = fixture(false, undefined, () => ({
      sector: 724,
      col: 2,
      row: 2,
      x: 0,
      z: 0,
      jump,
    }));
    const actor = f.actors.records.get("user:other")!;
    const update = (ms: number) => f.actors.update(ms, 0.05, reduced);
    expect(update(1200)).toBeFalse();
    expect(actor.root.visible).toBeFalse();
    expect(actor.root.position.y).toBeGreaterThan(0);
    f.visible("near");
    expect(update(1300)).toBeTrue();
    expect(actor.root.visible).toBeTrue();
    expect(actor.root.position.y).toBeCloseTo(5.34);
    expect(update(1900)).toBeFalse();
    expect(actor.root.position.y).toBe(0);
    f.actors.dispose();
  },
);

it("plays remote jumps on the animation clock through a move and lands without another packet", () => {
  const foot = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const jump = { y: 4, speed: 14, second: true, receivedAt: 1000 };
  const f = fixture(false, undefined, () => ({ ...foot, jump }));
  f.visible("near");
  const actor = f.actors.records.get("user:other")!;
  const steps = new Map([
    [
      "other",
      {
        from: { sector: 724, x: 1, y: 2 },
        to: { sector: 724, x: 2, y: 2 },
        startedAt: 1000,
        vault: { top: 8, duration: 540 },
      },
    ],
  ]);
  f.actors.update(1200, 0.05, false, steps, 1234567);
  expect(actor.root.position.y).toBeCloseTo(5.44);
  expect(actor.lift).toBeCloseTo(5.44);
  f.update(2000);
  expect(actor.root.position.y).toBe(0);
  expect(actor.lift).toBe(0);
  foot.col++;
  f.update(1200);
  expect(actor.root.position.y).toBe(0);
  f.actors.dispose();
});

it("eases the sprint on sustained travel and releases it on braking, stopping or reduced motion", async () => {
  const point = { sector: 724, col: 2, row: 2, x: 0, z: 0 };
  const f = fixture(true, undefined, () => point);
  f.actors.sync({ ...f.snapshot, thirdPerson: true });
  f.visible("near");
  f.update(0);
  await settle();
  const model = f.actors.records.get("user:viewer")!.model!;
  model.groundPose = () => {};
  model.humanBody = "male";
  const render = vi.spyOn(model, "render");
  let time = 0;
  const advance = (speed: number, reduced = false) => {
    point.x += speed * 0.02;
    time += 20;
    f.actors.update(time, 0.02, reduced);
    return render.mock.lastCall?.[3]?.sweep ?? 0;
  };
  expect(advance(3.6)).toBe(0);
  for (let i = 0; i < 10; i++) advance(18);
  const partial = advance(18);
  expect(partial).toBeGreaterThan(0);
  expect(partial).toBeLessThan(1);
  for (let i = 0; i < 15; i++) advance(18);
  expect(advance(18)).toBe(1);
  for (let i = 0; i < 6; i++) advance(3.6);
  const braking = advance(3.6);
  expect(braking).toBeLessThan(1);
  const resumed = advance(18);
  expect(resumed).toBeGreaterThan(braking);
  expect(resumed).toBeLessThan(1);
  expect(advance(0)).toBe(0);
  expect(advance(18, true)).toBe(0);
});

it("frames nearby quarry beside the hunter and yields to manual orbit", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 806 },
  });
  const chase = createChaseCamera(canvas, 0, vi.fn());
  cleanups.push(chase.dispose);
  const hunter = new Vector3();
  const quarry = new Vector3(0, 0.6, 1.73);
  chase.follow(hunter, 100, undefined, true);
  chase.faceQuarry(hunter, quarry);
  for (let t = 120; t < 1100; t += 20) chase.follow(hunter, t, undefined);
  const p = quarry.clone().project(chase.camera);
  expect(Math.abs(p.x)).toBeGreaterThan(0.15);
  expect(Math.abs(p.x)).toBeLessThan(1);
  expect(Math.abs(p.y)).toBeLessThan(1);
  chase.faceQuarry(hunter, new Vector3(1, 0, 0));
  chase.rotate(1, 0.1);
  const aimed = chase.yaw();
  chase.follow(hunter, 1200, undefined, true);
  expect(chase.yaw()).toBeCloseTo(aimed);
});

it("picks the opposite shoulder when another hunter would obscure the quarry", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 590 },
    clientHeight: { value: 640 },
  });
  const chase = createChaseCamera(canvas, 0, vi.fn());
  cleanups.push(chase.dispose);
  const hunter = new Vector3();
  const quarry = new Vector3(0, 0.6, -1.73);
  const neighbor = new Group();
  neighbor.position.x = 0.76;
  chase.follow(hunter, 100, undefined, true);
  chase.faceQuarry(hunter, quarry, [{ root: neighbor }]);
  chase.follow(hunter, 200, undefined, true);
  expect(quarry.clone().project(chase.camera).x).toBeLessThan(0);
  expect(neighbor.position.clone().project(chase.camera).x).toBeGreaterThan(0);
});

it.each([
  [390, 1],
  [590, -1],
] as const)(
  "chooses a clear shoulder once past scenery at a reader on a %i px map",
  (width, side) => {
    const canvas = document.createElement("canvas");
    Object.defineProperties(canvas, {
      clientWidth: { value: width },
      clientHeight: { value: 806 },
    });
    const player = new Vector3(110, 0, 3);
    const reader = new Vector3(110, 0, 1.27);
    const prop = new Mesh(new BoxGeometry(1.2, 4, 1.2), new MeshBasicMaterial());
    const batch = instanceWorldModel(
      prop,
      [new Matrix4().makeTranslation(1.4 * side, 2, 2.4)],
      8,
      undefined,
      true,
    );
    batch.container.position.copy(player);
    batch.container.updateMatrixWorld();
    const sight = vi.fn(modelSightLine([batch]));
    const chase = createChaseCamera(canvas, 0.1 * side, vi.fn());
    cleanups.push(
      chase.dispose,
      batch.dispose,
      () => prop.geometry.dispose(),
      () => prop.material.dispose(),
    );
    chase.follow(player, 100, undefined, true);
    chase.faceQuarry(player, reader, []);
    chase.follow(player, 200, undefined, true);
    const chest = player.clone().setY(1.25);
    expect(sight(chest, chase.camera.position)).toBeLessThan(1);
    const visitor = new Group();
    visitor.position.copy(player).x -= 0.76 * side;
    chase.faceQuarry(player, reader, [{ root: visitor }], sight);
    chase.follow(player, 300, undefined, true);
    expect(sight(chest, chase.camera.position)).toBe(1);
    expect(Math.sign(chase.camera.position.x - player.x)).toBe(-side);
    const count = sight.mock.calls.length;
    for (let t = 320; t < 1100; t += 20) chase.follow(player, t, undefined);
    expect(sight.mock.calls).toHaveLength(count);
    batch.container.position.x += 50;
    batch.container.updateMatrixWorld();
    chase.faceQuarry(player, reader, [], sight);
    chase.follow(player, 1200, undefined, true);
    expect(Math.sign(chase.camera.position.x - player.x)).toBe(-side);
  },
);

it("avoids a canopy between the hunter and quarry on arrival without probing every frame", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 590 },
    clientHeight: { value: 640 },
  });
  const forest = createTreeTrunks(new Vector3());
  // The straight path clears the bark but passes under the crown on the right.
  forest.add([new Matrix4().makeTranslation(2.6, 0, 3.1)], 6);
  const canopy = vi.fn(forest.cameraLimit);
  const chase = createChaseCamera(canvas, 0, vi.fn(), canopy);
  cleanups.push(chase.dispose);
  const hunter = new Vector3();
  const quarry = new Vector3(0, 0.6, -1.73);
  chase.follow(hunter, 100, undefined, true);
  chase.faceQuarry(hunter, quarry, []);
  chase.follow(hunter, 200, undefined, true);
  expect(chase.camera.position.x).toBeLessThan(0);
  const checks = () => canopy.mock.calls.filter((args) => args[2]).length;
  expect(checks()).toBeGreaterThan(0);
  const checked = checks();
  chase.rotate(1, 0.1);
  const aimed = chase.yaw();
  for (let t = 220; t < 1200; t += 20) chase.follow(hunter, t, undefined);
  expect(chase.yaw()).toBeCloseTo(aimed);
  expect(checks()).toBe(checked);
});

it.each([
  [390, 844],
  [590, 640],
])(
  "keeps a shared hunt clear of a crown covering both shoulders at %i by %i",
  (width, height) => {
    const canvas = document.createElement("canvas");
    Object.defineProperties(canvas, {
      clientWidth: { value: width },
      clientHeight: { value: height },
    });
    const forest = createTreeTrunks(new Vector3());
    forest.add([new Matrix4().makeTranslation(0.32, 0, -3.46)], 6.41);
    const chase = createChaseCamera(canvas, 0, vi.fn(), forest.cameraLimit);
    cleanups.push(chase.dispose);
    const hunter = new Vector3();
    const quarry = new Vector3(0, 0, 3.46);
    chase.follow(hunter, 100, undefined, true);
    const neighbor = new Group();
    neighbor.position.x = -0.76;
    chase.faceQuarry(hunter, quarry, [{ root: neighbor }]);
    chase.follow(hunter, 200, undefined, true);
    expect(forest.cameraLimit(chase.target, chase.camera.position, true)).toBe(1);
    expect(forest.cameraLimit(quarry, chase.camera.position, true)).toBe(1);
    const target = quarry.clone().project(chase.camera);
    expect(Math.abs(target.x)).toBeLessThan(0.92);
    if (width > 500)
      expect(
        Math.abs(neighbor.position.clone().project(chase.camera).x - target.x),
      ).toBeGreaterThan(0.18);
  },
);

it.each([
  [390, 844],
  [590, 640],
])(
  "leaves room for the quarry beyond a palm on the hunter's tile at %i by %i",
  (width, height) => {
    const canvas = document.createElement("canvas");
    Object.defineProperties(canvas, {
      clientWidth: { value: width },
      clientHeight: { value: height },
    });
    const trees = createTreeTrunks(new Vector3());
    trees.add([new Matrix4().makeTranslation(-1.03, 0, -0.49)], 9);
    trees.add([new Matrix4().makeTranslation(3.36, 0, -1.73)], 6);
    trees.add([new Matrix4().makeTranslation(-2.6, 0, -5.2)], 7);
    const hunter = new Vector3();
    const centre = new Vector3(-3, 0, -Math.sqrt(3));
    const offset = trees.standingOffset(centre, { x: 0, z: 0 }, hunter);
    const quarry = centre.add(new Vector3(offset.x, 0, offset.z));
    const chase = createChaseCamera(canvas, 0, vi.fn(), trees.cameraLimit);
    cleanups.push(chase.dispose);
    chase.follow(hunter, 100, undefined, true);
    chase.faceQuarry(hunter, quarry, []);
    chase.follow(hunter, 200, undefined, true);
    const screen = (p: Vector3) => p.clone().setY(1.3).project(chase.camera).x;
    expect(Math.abs(screen(quarry))).toBeLessThan(0.75);
    expect(
      Math.abs(screen(quarry) - screen(new Vector3(-1.03, 0, -0.49))),
    ).toBeGreaterThan((0.38 * height) / width);
  },
);

it("frames a guard between two snowy crowns on a narrow phone", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 844 },
  });
  const forest = createTreeTrunks(new Vector3());
  forest.add([new Matrix4().makeTranslation(2.56, 0, -Math.sqrt(3))], 5.94);
  forest.add([new Matrix4().makeTranslation(2.92, 0, Math.sqrt(3))], 5.91);
  const hunter = new Vector3();
  const quarry = new Vector3(-3, 0, Math.sqrt(3));
  const chase = createChaseCamera(canvas, 0, vi.fn(), forest.cameraLimit);
  cleanups.push(chase.dispose);
  chase.follow(hunter, 100, undefined, true);
  chase.faceQuarry(hunter, quarry, []);
  chase.follow(hunter, 200, undefined, true);
  const chest = quarry.clone().setY(0.9);
  expect(forest.cameraLimit(chest, chase.camera.position, true)).toBe(1);
  expect(Math.abs(chest.project(chase.camera).x)).toBeLessThan(0.82);
});

it("looks past the hunter's pine when both close angles hide the quarry", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 844 },
  });
  const forest = createTreeTrunks(new Vector3());
  forest.add([new Matrix4().makeTranslation(-3.08, 0, Math.sqrt(3))], 6.33);
  forest.add([new Matrix4().makeTranslation(0.08, 0, Math.sqrt(12))], 6.78);
  const hunter = new Vector3();
  const quarry = new Vector3(3, 0, -Math.sqrt(3));
  const chase = createChaseCamera(canvas, 0, vi.fn(), forest.cameraLimit);
  cleanups.push(chase.dispose);
  chase.follow(hunter, 100, undefined, true);
  chase.faceQuarry(hunter, quarry, []);
  chase.follow(hunter, 200, undefined, true);
  const chest = quarry.clone().setY(0.9);
  expect(forest.cameraLimit(chest, chase.camera.position, true)).toBe(1);
  expect(Math.abs(chest.project(chase.camera).x)).toBeLessThan(0.67);
  const mask = quarry.clone().setY(2.2);
  expect(Math.abs(mask.project(chase.camera).x)).toBeLessThan(0.7);
  const focus = () => hunter.clone().setY(1.25).project(chase.camera).x;
  expect(Math.abs(focus())).toBeLessThan(0.35);
  chase.rotate(1, 0.1);
  chase.follow(hunter, 300, undefined, true);
  expect(focus()).toBeCloseTo(0);
  chase.faceQuarry(hunter, quarry, []);
  chase.follow(hunter, 400, undefined, true);
  chase.follow(hunter, 500, undefined, true, 1);
  expect(focus()).toBeCloseTo(0);
  chase.faceQuarry(hunter, quarry, []);
  chase.follow(hunter, 600, undefined, true);
  chase.orbit.dispatchEvent({ type: "start" });
  chase.follow(hunter, 700, undefined, true);
  expect(focus()).toBeCloseTo(0);
});

it("keeps a nearby guard inside the phone when only a few branches graze the shot", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 844 },
  });
  const trees = createTreeTrunks(new Vector3());
  for (const [x, z, height] of [
    [-3.4, -5.2, 6],
    [-3, 1.73, 6.5],
    [-0.64, 4.41, 7],
    [1.01, -0.52, 7],
    [3.48, -5.2, 6.5],
    [5.6, 0, 6.25],
    [3.36, 1.73, 6.25],
  ] as const)
    trees.add([new Matrix4().makeTranslation(x, 0, z)], height);
  const hunter = new Vector3();
  const centre = new Vector3(0, 0, Math.sqrt(12));
  const offset = trees.standingOffset(centre, { x: 0, z: 0 }, hunter);
  const quarry = centre.add(new Vector3(offset.x, 0, offset.z));
  const chase = createChaseCamera(canvas, 0, vi.fn(), trees.cameraLimit);
  cleanups.push(chase.dispose);
  chase.follow(hunter, 100, undefined, true);
  chase.faceQuarry(hunter, quarry, []);
  chase.follow(hunter, 200, undefined, true);
  expect(Math.abs(quarry.clone().setY(1.2).project(chase.camera).x)).toBeLessThan(0.7);
});

it("keeps a trunk out of the way when both sightlines pass foliage", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 844 },
  });
  const trees = createTreeTrunks(new Vector3());
  trees.add([new Matrix4().makeTranslation(0.42, 0, 1.06)], 8.3);
  const hunter = new Vector3();
  const quarry = new Vector3(-3, 0, -Math.sqrt(3));
  const chase = createChaseCamera(canvas, 0, vi.fn(), trees.cameraLimit);
  cleanups.push(chase.dispose);
  chase.follow(hunter, 100, undefined, true);
  chase.faceQuarry(hunter, quarry, []);
  chase.follow(hunter, 200, undefined, true);
  expect(trees.cameraLimit(quarry, chase.camera.position)).toBe(1);
});
