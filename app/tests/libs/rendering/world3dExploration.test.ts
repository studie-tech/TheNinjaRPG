import { expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Vector3,
} from "three";
import { SECTOR_WALK_STEP_MS } from "@/drizzle/constants";
import { createHexGrid } from "@/libs/hexgrid";
import { getActiveObjectives } from "@/libs/quest";
import {
  type FieldRouteFor,
  fieldPickupResolver,
  fieldRoute,
  resolveFieldWalk,
} from "@/libs/quest/fieldJourney";
import { createBoundaryVeil } from "@/libs/rendering/world3d/boundaryVeil";
import {
  createChaseCamera,
  createSectorWalker,
  createTravelCompass,
  travelPixelsPerMetre,
} from "@/libs/rendering/world3d/exploration";
import { WORLD_WATER_DROP, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createTravelJump } from "@/libs/rendering/world3d/travelJump";
import { wallObstacles } from "@/libs/rendering/world3d/wallLayout";
import {
  adjacentFooting,
  clipFooting,
  insideTravelCell,
} from "@/libs/sector-map/footing";
import { buildWindowNav } from "@/libs/sector-map/navigation";
import { canBatchTravelTile } from "@/libs/travel";
import { trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

const map = sectorMap(8, 8, () => ({}));
const nav = buildWindowNav(
  [
    { sector: 1, dx: 0, dy: 0, map },
    { sector: 2, dx: 1, dy: 0, map },
  ],
  40,
)!;
const snapshot = { sector: 1, col: 4, row: 4, nav, enabled: true, thirdPerson: true };

it.each([3, 4])(
  "preserves ground coordinates through all six edges of column %i",
  (col) => {
    const tile = nav.toUnified(0, 0, col, 4)!;
    const origin = worldGroundPoint(tile, tile.width);
    const cells = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * i) / 3;
      const point = { x: 1.88 * Math.sin(angle), z: 1.88 * Math.cos(angle) };
      expect(insideTravelCell(point)).toBeFalse();
      expect(insideTravelCell(clipFooting(point))).toBeTrue();
      const next = adjacentFooting(nav, { ...snapshot, col }, point)!;
      expect(insideTravelCell(next)).toBeTrue();
      const other = nav.toUnified(0, 0, next.col, next.row)!;
      const centre = worldGroundPoint(other, other.width);
      expect(centre.x + next.x).toBeCloseTo(origin.x + point.x, 5);
      expect(centre.z + next.z).toBeCloseTo(origin.z + point.z, 5);
      cells.add(JSON.stringify([next.col, next.row]));
    }
    expect(cells.size).toBe(6);
  },
);

it("warns before a walk limit, pulses once and clears on retreat or scene change", () => {
  const grid = createHexGrid(40, 8, 8, { x: 0, y: 0 });
  const position = new Vector3(80, 0, -12);
  const changes = vi.fn();
  const veil = createBoundaryVeil((_, col, row) => {
    const tile = grid.getHex({ col, row })!;
    const p = worldGroundPoint(tile, tile.width);
    return { x: p.x + position.x, y: 0, z: p.z + position.z };
  }, changes);
  const area = ({ col }: { col: number }) => col <= 4;
  const move = (x: number, now: number, reduced = false, supportY?: number) =>
    veil.update(
      { sector: 301, col: 4, row: 4, x, z: 0 },
      8,
      now,
      -Infinity,
      reduced,
      area,
      { grid, container: { position } },
      supportY,
    );
  move(0, 100);
  expect(veil.mesh.visible).toBe(true);
  const geometry = veil.mesh.geometry;
  expect(move(1.95, 200)).toBe(true);
  expect(move(1.95, 1050, false, 5)).toBe(false);
  expect(veil.mesh.position.y).toBe(5);
  expect(veil.mesh.geometry).toBe(geometry);
  veil.update(
    { sector: 301, col: 2, row: 4, x: 0, z: 0 },
    8,
    1200,
    -Infinity,
    false,
    area,
    { grid, container: { position } },
  );
  expect(move(1.95, 1300, true)).toBe(false);
  expect(veil.mesh.position.y).toBe(0);
  veil.update({ sector: 16, col: 4, row: 7, x: 0, z: 0 }, 8, 1400, 1400, false);
  expect(changes.mock.calls.flat()).toEqual([
    "near",
    "limit",
    "clear",
    "limit",
    "clear",
  ]);
  expect(veil.mesh.visible).toBe(true);
  expect(veil.mesh.geometry).not.toBe(geometry);
  veil.dispose();
});

it("clips steering at a lesson boundary without predicting or sending the step", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep }, vi.fn());
  const lesson = {
    ...snapshot,
    walkArea: ({ row }: { row: number }) => row <= snapshot.row,
  };
  walker.key("w");
  for (let n = 0; n < 20; n++) walker.update(lesson, n * 100, 0.1, 0);
  expect(walker.point()?.row).toBe(snapshot.row);
  expect(onStep).not.toHaveBeenCalled();
  walker.release({ key: "w" } as KeyboardEvent);
  walker.key("s");
  for (let n = 20; n < 40; n++) walker.update(lesson, n * 100, 0.1, 0);
  expect(onStep).toHaveBeenCalled();
});

it("stops a sprint into a loaded neighbour and releases the edge when the lesson ends", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep, canBatchStep: () => true }, vi.fn());
  const edge = { ...snapshot, col: 7 };
  const lesson = {
    ...edge,
    walkArea: ({ sector }: { sector: number }) => sector === edge.sector,
  };
  walker.key("shift");
  walker.key("d");
  for (let n = 1; n <= 10; n++) walker.update(lesson, n * 100, 0.1, 0);
  expect(walker.point()?.sector).toBe(1);
  expect(onStep).not.toHaveBeenCalled();
  walker.update(edge, 1100, 0.1, 0);
  expect(walker.point()?.sector).toBe(2);
  expect(onStep).toHaveBeenCalled();
});

it("keeps the same silhouette detail across a wide frame at the same eye depth", () => {
  const view = new PerspectiveCamera(49, 2, 0.06, 380);
  view.position.set(6, 8, 24);
  view.lookAt(1, 0, 0);
  view.updateMatrixWorld(true);
  for (const x of [0, -17, 17]) {
    const centre = new Vector3(x, 0, -20).applyMatrix4(view.matrixWorld);
    const top = new Vector3(x, 1.8, -20).applyMatrix4(view.matrixWorld);
    const height = 1.8 * travelPixelsPerMetre(view, 710, centre);
    expect(height).toBeCloseTo((top.project(view).y - centre.project(view).y) * 355);
    expect(height).toBeGreaterThan(69);
  }
  const map = new OrthographicCamera(-20, 20, 10, -10);
  map.zoom = 2;
  map.updateProjectionMatrix();
  expect(travelPixelsPerMetre(map, 710, view.position)).toBeCloseTo(71);
});

it("foreshortens standing travellers while keeping overhead shoulders and off-axis depth", () => {
  const point = new Vector3();
  for (const camera of [
    new PerspectiveCamera(50, 1, 0.1, 100),
    new OrthographicCamera(-10, 10, 10, -10),
  ]) {
    camera.position.set(0, 0, 20);
    camera.lookAt(point);
    camera.updateMatrixWorld(true);
    const scale = travelPixelsPerMetre(camera, 600, point);
    expect(travelPixelsPerMetre(camera, 600, point, true)).toBeCloseTo(scale);
    camera.position.set(0, 20, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(point);
    camera.updateMatrixWorld(true);
    expect(travelPixelsPerMetre(camera, 600, point, true)).toBeCloseTo(scale / 3);
    const edge = new Vector3(6, 0, 0);
    const factor = camera instanceof PerspectiveCamera ? (1 + (2 * 6) / 20) / 3 : 1 / 3;
    expect(travelPixelsPerMetre(camera, 600, edge, true)).toBeCloseTo(scale * factor);
    expect(travelPixelsPerMetre(camera, 600, edge)).toBeCloseTo(scale);
  }
});

it("respects the window boundary and hands off a crossing only once", () => {
  expect(
    adjacentFooting(nav, { ...snapshot, col: 0 }, { x: -2.1, z: 0 }),
  ).toBeUndefined();
  expect(adjacentFooting(nav, { ...snapshot, col: 7 }, { x: 2.1, z: 0 })?.sector).toBe(
    2,
  );
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep }, vi.fn());
  walker.key("w");
  for (let i = 0; i <= 6; i++) walker.update(snapshot, i * 100, 0.1, 0);
  expect(onStep).toHaveBeenCalledTimes(1);
  const next = onStep.mock.calls[0]![0];
  expect(next).toMatchObject({ col: 4, row: 5 });
  expect(walker.arrival(1, 4, 5)).toEqual({ x: next.x, z: next.z, walking: true });
  expect(walker.arrival(1, 4, 6)).toBeUndefined();
  const stopped = walker.point()!;
  expect(stopped.z).toBeCloseTo(next.z - 0.72);
  walker.stop();
  walker.update({ ...snapshot, travelling: true }, 900, 0.1, 0);
  walker.update({ ...snapshot, row: 5 }, 1000, 0.1, 0);
  expect(walker.point()).toEqual(stopped);
  walker.update({ ...snapshot, row: 1 }, 1100, 0.1, 0);
  expect(walker.point()).toMatchObject({ row: 1, x: 0, z: 0 });
});

it("retains a same-tile tap when the idle scene wakes before time advances", () => {
  const onFooting = vi.fn();
  const walker = createSectorWalker({ onFooting }, vi.fn());
  const mapView = { ...snapshot, thirdPerson: false };
  const target = { sector: 1, col: 4, row: 4, x: 0.2, z: 0.1 };
  expect(walker.update(mapView, 100, 0, 0)).toBeFalse();
  walker.aim(target);
  expect(walker.update(mapView, 500, 0, 0)).toBeTrue();
  expect(walker.point()).toMatchObject({ x: 0, z: 0 });
  walker.update(mapView, 600, 0.1, 0);
  expect(walker.point()).toEqual(target);
  expect(walker.update(mapView, 700, 0.1, 0)).toBeFalse();
  expect(onFooting).toHaveBeenCalledWith(target);
});

it.each(["key", "stick"])(
  "keeps the first %s stride awake until it meets a wall",
  (input) => {
    const walker = createSectorWalker({}, vi.fn(), (_, to) => to.z < -0.5);
    if (input === "key") walker.key("w");
    else walker.steer({ x: 0, z: -1 });
    expect(walker.update(snapshot, 500, 0, 0)).toBeTrue();
    expect(walker.point()?.z).toBe(0);
    expect(walker.update(snapshot, 600, 0.1, 0)).toBeTrue();
    expect(walker.point()?.z).toBeCloseTo(-0.36);
    expect(walker.update(snapshot, 700, 0.1, 0)).toBeFalse();
    expect(walker.point()?.z).toBeCloseTo(-0.36);
  },
);

it.each(["key", "stick"])(
  "enters only on a deliberate %s stride, then stops",
  (input) => {
    const enter = vi.fn(() => true);
    const walker = createSectorWalker({}, vi.fn(), () => true, undefined, enter);
    walker.update(snapshot, 100, 0, 0);
    walker.aim({ ...walker.point()!, z: -0.3 });
    walker.update(snapshot, 200, 0.1, 0);
    expect(enter).not.toHaveBeenCalled();
    if (input === "key") walker.key("w");
    else walker.steer({ x: 0, z: -1 });
    expect(walker.update(snapshot, 300, 0.1, 0)).toBeFalse();
    walker.update(snapshot, 400, 0.1, 0);
    expect(enter).toHaveBeenCalledTimes(1);
    expect(walker.point()?.z).toBe(0);
  },
);

it("coalesces steering, publishes the final stop and never requests a tile for a local tap", () => {
  const onStep = vi.fn(),
    onFooting = vi.fn();
  const walker = createSectorWalker({ onFooting, onStep }, vi.fn());
  walker.key("w");
  walker.update(snapshot, 0, 0.1, Math.PI / 2);
  expect(walker.point()?.x).toBeCloseTo(-0.36);
  expect(onFooting).not.toHaveBeenCalled();
  walker.stop();
  walker.update(snapshot, 100, 0.1, 0);
  expect(onFooting).toHaveBeenCalledTimes(1);
  const target = { sector: 1, col: 4, row: 4, x: 0.2, z: 0.1 };
  walker.aim(target);
  for (let t = 200; t <= 1300; t += 100)
    walker.update({ ...snapshot, thirdPerson: false }, t, 0.1, 0);
  expect(onStep).not.toHaveBeenCalled();
  expect(onFooting).toHaveBeenCalledTimes(2);
  expect(onFooting).toHaveBeenLastCalledWith(target);
});

it.each([100, 200])(
  "uses walking arrivals between the first sample and the stop at %i ms RTT",
  (rtt) => {
    const onFooting = vi.fn();
    const onStep = vi.fn();
    const walker = createSectorWalker({ onFooting, onStep }, vi.fn());
    let row = snapshot.row;
    let due = 0;
    walker.key("w");
    for (let now = 0; now <= 3000; now += 20) {
      if (due && now >= due) {
        row++;
        due = 0;
      }
      walker.update({ ...snapshot, row, travelling: !!due }, now, 0.02, 0);
      if (!due && onStep.mock.calls.length > row - snapshot.row) {
        expect(walker.arrival(1, 4, row + 1)).toMatchObject({ walking: true });
        due = now + rtt;
      }
    }
    expect(row).toBe(7);
    expect(onStep).toHaveBeenCalledTimes(3);
    expect(onFooting).toHaveBeenCalledTimes(1);
    walker.stop();
    walker.update({ ...snapshot, row }, 3020, 0.02, 0);
    expect(onFooting).toHaveBeenCalledTimes(2);
    expect(onFooting).toHaveBeenLastCalledWith(walker.point());
  },
);

it("resumes sampling when steering slowly within the admitted tile", () => {
  const onFooting = vi.fn();
  const walker = createSectorWalker({ onFooting, onStep: vi.fn() }, vi.fn());
  walker.key("w");
  for (let now = 0; now <= 400; now += 100) walker.update(snapshot, now, 0.1, 0);
  expect(walker.arrival(1, 4, 5)?.walking).toBeTrue();
  walker.stop();
  walker.steer({ x: 0, z: -0.1 });
  for (let now = 500; now <= 2600; now += 100)
    walker.update({ ...snapshot, row: 5 }, now, 0.1, 0);
  expect(onFooting.mock.calls.map(([point]) => point.row)).toEqual([4, 5, 5]);
});

it("rests at a closed edge and shares the stop only on the confirmed tile", () => {
  const onFooting = vi.fn();
  const walker = createSectorWalker({ onFooting }, vi.fn());
  walker.key("w");
  for (let time = 100; time <= 500; time += 100) walker.update(snapshot, time, 0.1, 0);
  expect(walker.update(snapshot, 600, 0.1, 0)).toBeFalse();
  const stopped = walker.point();
  walker.shareFooting(snapshot, 1349);
  walker.shareFooting({ ...snapshot, travelling: true }, 1350);
  walker.shareFooting({ ...snapshot, enabled: false }, 1450);
  walker.shareFooting({ ...snapshot, row: 5 }, 1550);
  expect(onFooting).toHaveBeenCalledTimes(1);
  walker.shareFooting(snapshot, 1650);
  expect(onFooting).toHaveBeenCalledTimes(2);
  expect(onFooting).toHaveBeenLastCalledWith(stopped);
});

it("slides along a wall and releases movement when control is lost", () => {
  const walker = createSectorWalker({}, vi.fn(), (_, to) => to.x > 0);
  walker.steer({ x: 1, z: 1 });
  walker.update(snapshot, 0, 0.1, 0);
  expect(walker.point()?.x).toBe(0);
  expect(walker.point()!.z).toBeGreaterThan(0);
  const before = walker.point();
  walker.update({ ...snapshot, enabled: false }, 100, 0.1, 0);
  walker.update(snapshot, 200, 0.1, 0);
  expect(walker.point()).toEqual(before);
});

it.each([1, 0.02, 0])(
  "keeps both subjects clear of the dialogue with %d camera clearance",
  (clearance) => {
    const canvas = document.createElement("canvas");
    let width = 390;
    Object.defineProperties(canvas, {
      clientWidth: { get: () => width },
      clientHeight: { value: 840 },
    });
    const chase = createChaseCamera(canvas, 0, vi.fn(), () => clearance);
    const player = new Vector3(1, 0, 3.46);
    const well = new Vector3(-1.24, 0, -1.22);
    for (width of [390, 840, 1440]) {
      chase.follow(player, 100, undefined, true, 0, 0, undefined, {
        root: { position: well },
        closeUp: false,
      });
      for (const point of [player, well]) {
        for (const height of [0, 1.8]) {
          const projected = point.clone().setY(height).project(chase.camera);
          expect(Math.abs(projected.x)).toBeLessThan(0.9);
          expect(projected.y).toBeGreaterThan(-0.57);
          expect(projected.y).toBeLessThan(1);
        }
      }
    }
    chase.dispose();
  },
);

it("keeps the courier and the pup in the portrait action area above subtitles", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 844 },
  });
  const chase = createChaseCamera(canvas, 0, vi.fn());
  chase.follow(new Vector3(0, 0, 4), 100, undefined, true, 0, 0, undefined, {
    root: { position: new Vector3() },
    closeUp: false,
    isCrossing: true,
  });
  expect(chase.camera.userData.portrait.y).toBe(0);
  const head = new Vector3(0, 1.9, 0).project(chase.camera);
  const feet = new Vector3().project(chase.camera);
  expect(head.y).toBeLessThan(0.8);
  expect(feet.y).toBeGreaterThan(-0.55);
  expect(head.y - feet.y).toBeGreaterThan(0.45);
  chase.dispose();
});

it("frames a small quest animal above the choices on phone and desktop", () => {
  const canvas = document.createElement("canvas");
  let width = 390;
  Object.defineProperties(canvas, {
    clientWidth: { get: () => width },
    clientHeight: { value: 840 },
  });
  const chase = createChaseCamera(canvas, 0, vi.fn());
  const player = new Vector3(0, 0, 3.46);
  const animal = { root: { position: new Vector3() }, closeUp: true };
  for (width of [350, 390, 1440]) {
    chase.follow(player, 100, undefined, true, 0, 0, undefined, animal);
    const ear = new Vector3(0.13, 0.7, 0.13).project(chase.camera);
    const paw = new Vector3(-0.15, 0, 0.25).project(chase.camera);
    expect(ear.y).toBeLessThan(0.96);
    expect(paw.y).toBeGreaterThan(-0.55);
    expect(ear.y - paw.y).toBeGreaterThan(0.65);
  }
  chase.dispose();
});

it("keeps a quest crate in sight when a roof blocks one side of the shot", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 1280 },
    clientHeight: { value: 800 },
  });
  const crates = new Vector3();
  const player = new Vector3(0, 0, 3.46);
  const chase = createChaseCamera(canvas, 0, vi.fn(), (subject, eye) =>
    subject.z === 0 && eye.x > 0 ? 0.4 : 1,
  );
  chase.follow(player, 100, undefined, true, 0, 0, undefined, {
    root: { position: crates },
    closeUp: false,
  });
  expect(chase.camera.position.x).toBeLessThan(0);
  for (const point of [player, crates]) {
    expect(Math.abs(point.clone().project(chase.camera).x)).toBeLessThan(0.9);
  }
  chase.dispose();
});

it("cuts across the village for a remote briefing but eases into a nearby conversation", () => {
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const listener = new Vector3();
  const officer = new Vector3(21, 0, -19);
  chase.follow(listener, 100, undefined);
  const orbit = chase.camera.position.clone();
  chase.follow(listener, 116, undefined, false, 0, 0, officer);
  expect(chase.camera.position.distanceTo(officer)).toBeLessThan(3);
  expect(chase.dialogueFocus()).toBe(1);
  chase.follow(listener, 132, undefined);
  expect(chase.dialogueFocus()).toBe(0);
  expect(chase.camera.position.distanceTo(orbit)).toBeLessThan(0.01);

  // A wide shot aims between the player and the prop, closer than the prop itself.
  const site = { root: { position: new Vector3(0, 0, -8) }, closeUp: false };
  chase.follow(listener, 148, undefined, false, 0, 0, undefined, site);
  chase.follow(listener, 164, undefined);
  expect(chase.camera.position.distanceTo(orbit)).toBeLessThan(0.01);

  const neighbor = new Vector3(0, 0, -3.46);
  chase.follow(listener, 180, undefined, false, 0, 0, neighbor);
  expect(chase.camera.position.distanceTo(orbit)).toBeGreaterThan(0.01);
  expect(chase.camera.position.distanceTo(neighbor)).toBeGreaterThan(3);
  expect(chase.dialogueFocus()).toBeGreaterThan(0);
  expect(chase.dialogueFocus()).toBeLessThan(1);
  chase.dispose();
});

it("frames dialogue from the listener's side and clears the sightline only during the conversation", () => {
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const speaker = new Vector3(68, 0, -28);
  const listener = new Vector3();
  for (const offset of [
    new Vector3(0, 0, -3.46),
    new Vector3(3, 0, 1.73),
    new Vector3(-3, 0, 1.73),
  ]) {
    listener.copy(speaker).add(offset);
    chase.follow(listener, 100, undefined, true, 0, 0, speaker);
    const fromSpeaker = chase.camera.position.clone().sub(speaker).setY(0);
    expect(fromSpeaker.clone().normalize().dot(offset.normalize())).toBeGreaterThan(
      0.9,
    );
    expect(chase.camera.userData.speakerDepth).toBeCloseTo(
      chase.camera.position.distanceTo(speaker.clone().setY(1.34)),
    );
    expect(chase.camera.userData.portrait.x).toBeCloseTo(
      chase.camera.userData.speakerDepth,
    );
    expect(chase.camera.userData.portrait.y).toBe(1);
    const blocker = speaker.clone().addScaledVector(fromSpeaker, 0.5);
    expect(chase.obscuresSpeaker(blocker)).toBeTrue();
    expect(chase.obscuresSpeaker(listener)).toBeFalse();
    expect(chase.obscuresSpeaker(speaker.clone().sub(fromSpeaker))).toBeFalse();
    chase.follow(listener, 200, undefined, true);
    expect(chase.obscuresSpeaker(blocker)).toBeFalse();
    expect(chase.camera.userData.speakerDepth).toBe(0);
    expect(chase.camera.userData.portrait.y).toBe(0);
  }
  chase.dispose();
});

it("keeps heads and feet of a speaking pair above the replies without probing every frame", () => {
  let probes = 0;
  const chase = createChaseCamera(
    document.createElement("canvas"),
    0,
    vi.fn(),
    (_, __, framed) => {
      if (framed) probes++;
      return 1;
    },
  );
  const listener = new Vector3(0, 0, 9),
    speaker = new Vector3();
  const frame = (now: number) =>
    chase.follow(
      listener,
      now,
      undefined,
      true,
      0,
      0,
      speaker,
      undefined,
      undefined,
      undefined,
      1,
    );
  for (const aspect of [1.7, 0.5]) {
    chase.camera.aspect = aspect;
    chase.camera.updateProjectionMatrix();
    frame(100);
    const calls = probes;
    expect(calls).toBeGreaterThan(0);
    for (const x of [0, 1]) {
      const head = new Vector3(x, 1.9, 0).project(chase.camera);
      const feet = new Vector3(x, 0, 0).project(chase.camera);
      expect(Math.abs(head.x)).toBeLessThan(0.95);
      expect(head.y).toBeLessThan(1);
      expect(feet.y).toBeGreaterThan(-0.55);
    }
    frame(200);
    expect(probes).toBe(calls);
  }
  chase.dispose();
});

it("reframes a pair when a gatepost loads between them and the lens", () => {
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const prop = new Group();
  const speaker = new Vector3();
  const frame = (now: number) =>
    chase.follow(
      new Vector3(0, 0, 4),
      now,
      undefined,
      true,
      0,
      0,
      speaker,
      undefined,
      undefined,
      undefined,
      1,
      prop,
    );
  frame(100);
  const initial = chase.camera.position.clone();
  const post = new Mesh(new BoxGeometry(0.35, 4, 0.35), new MeshBasicMaterial());
  post.position.set(0.5, 1, 1.5);
  prop.add(post);
  frame(200);
  expect(chase.camera.position.distanceTo(initial)).toBeGreaterThan(0.5);
  post.geometry.dispose();
  post.material.dispose();
  chase.dispose();
});

it("frames the whole party from across a narrow entrance when a post hides a guest", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 844 },
  });
  const chase = createChaseCamera(canvas, 0, vi.fn(), (from, eye, framed) => {
    // The central subject is clear. A guest is hidden on the listener's side.
    return framed && from.x !== 0 && eye.z > 0 ? 0 : 1;
  });
  const speaker = new Vector3();
  chase.follow(
    new Vector3(0, 0, 4),
    100,
    undefined,
    true,
    0,
    0,
    speaker,
    undefined,
    undefined,
    undefined,
    2,
  );
  expect(chase.camera.position.z).toBeLessThan(0);
  const yaw = chase.speakerFacing(0, 0, 0);
  for (const side of [-1, 0, 1]) {
    const foot = new Vector3(side * Math.cos(yaw), 0, -side * Math.sin(yaw));
    expect(Math.abs(foot.clone().project(chase.camera).x)).toBeLessThan(0.95);
    expect(foot.project(chase.camera).y).toBeGreaterThan(-0.55);
  }
  chase.dispose();
});

it("keeps a distant speaker visible beyond a wall without retesting a still conversation", () => {
  const obstacle = wallObstacles({
    panel: [{ x: 0, z: 1.5, y: 0, angle: 0, span: 16, scaleY: 2 }],
    pier: [],
    gate: [],
    tower: [],
    footing: [],
  });
  const speaker = new Vector3();
  const listener = new Vector3(0, 0, 40);
  const face = new Vector3(0, 1.37, 0);
  const origin = new Vector3();
  let probes = 0;
  const chase = createChaseCamera(
    document.createElement("canvas"),
    0,
    vi.fn(),
    (from, eye, framed) => {
      if (!framed) return 1;
      probes++;
      return obstacle(from, eye, origin) === undefined ? 1 : 0;
    },
  );
  chase.follow(listener, 100, undefined, true, 0, 0, speaker);
  const eye = chase.camera.position;
  expect(probes).toBeGreaterThan(1);
  expect(obstacle(face, eye, origin)).toBeUndefined();
  expect(eye.z).toBeGreaterThan(0);
  // A listener beyond a wall should still see the speaker's face.
  const facing = chase.speakerFacing(speaker.x, speaker.z, 0);
  expect(Math.cos(facing - Math.atan2(eye.x, eye.z))).toBeGreaterThan(0.95);
  expect(chase.speakerFacing(20, 20, 0)).toBe(0);
  const first = probes;
  chase.follow(listener, 200, undefined, true, 0, 0, speaker);
  expect(probes).toBe(first);
  listener.z = -40;
  chase.follow(listener, 300, undefined, true, 0, 0, speaker);
  expect(eye.z).toBeLessThan(-1.9);
  expect(probes).toBe(first + 1);
  chase.follow(listener, 400, undefined, true);
  expect(chase.dialogueFocus()).toBe(0);
  chase.dispose();
});

it("rises beside a close facade and recovers the orbit when the view clears", () => {
  let gap = 1;
  const chase = createChaseCamera(
    document.createElement("canvas"),
    0,
    vi.fn(),
    (target, eye) => Math.min(1, gap / (eye.z - target.z)),
  );
  const foot = { x: 0, y: 0, z: 0 };
  const follow = (now: number) => chase.follow(foot, now, () => []);
  follow(100);
  expect(chase.camera.position.z).toBeCloseTo(gap);
  expect(chase.camera.position.distanceTo(chase.target)).toBeGreaterThan(2.8);
  expect(chase.camera.position.y).toBeGreaterThan(3);
  gap = 9;
  expect(follow(120)).toBeTrue();
  expect(chase.camera.position.z).toBeGreaterThan(1);
  expect(chase.camera.position.z).toBeLessThan(5);
  follow(800);
  expect(chase.camera.position.z).toBeCloseTo(5);
  expect(chase.camera.position.y - chase.target.y).toBeCloseTo(1.05);
  chase.dispose();
});

it.each([390, 1360])(
  "keeps a normal heading at a tall wall with a clear overhead view at %i px",
  (width) => {
    const canvas = document.createElement("canvas");
    Object.defineProperties(canvas, {
      clientWidth: { value: width },
      clientHeight: { value: 844 },
    });
    const chase = createChaseCamera(canvas, 0, vi.fn());
    const wall = new Mesh(new BoxGeometry(4, 8, 0.1), new MeshBasicMaterial());
    wall.position.set(0, 4, 0.55);
    wall.updateMatrixWorld();
    const roof = new Mesh(new BoxGeometry(4, 0.1, 4), wall.material);
    roof.position.y = 3;
    roof.updateMatrixWorld();
    const foot = { x: 0, y: 0, z: 0 };
    const eye = chase.camera.position;
    try {
      chase.follow(foot, 100, () => []);
      const start = eye.clone();
      const yaw = chase.yaw();
      chase.follow(foot, 600, () => [wall]);
      expect(eye.z).toBeGreaterThan(0);
      expect(eye.z).toBeLessThan(0.5);
      expect(eye.y - chase.target.y).toBeGreaterThan(3);
      expect(chase.yaw()).toBeCloseTo(yaw);
      chase.follow(foot, 1100, () => [wall, roof], true);
      expect(eye.y).toBeLessThan(2.95);
      expect(eye.z).toBeLessThan(0.5);
      chase.follow(foot, 1700, () => []);
      expect(eye.distanceTo(start)).toBeLessThan(0.01);
    } finally {
      chase.dispose();
      wall.geometry.dispose();
      wall.material.dispose();
      roof.geometry.dispose();
    }
  },
);

it("lifts the view over a low terrain step and restores the preferred angle on clear ground", () => {
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const wall = new Mesh(new BoxGeometry(4, 2.4, 0.25), new MeshBasicMaterial());
  wall.position.set(0, 1.2, 1.4);
  wall.updateMatrixWorld();
  const foot = { x: 0, y: 0, z: 0 };
  chase.follow(foot, 0, () => []);
  chase.follow(foot, 500, () => [wall]);
  expect(chase.camera.position.y).toBeGreaterThan(4);
  expect(chase.camera.position.distanceTo(chase.target)).toBeGreaterThan(3);
  chase.follow(foot, 1000, () => []);
  expect(chase.camera.position.z).toBeCloseTo(5);
  chase.dispose();
  wall.geometry.dispose();
  wall.material.dispose();
});

it("keeps left drag rotating with and without the sprint modifier", () => {
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientHeight", { value: 500 });
  canvas.setPointerCapture = vi.fn();
  canvas.releasePointerCapture = vi.fn();
  const chase = createChaseCamera(canvas, 0, vi.fn());
  for (const shiftKey of [true, false]) {
    const start = chase.yaw();
    for (const type of ["pointerdown", "pointermove", "pointerup"]) {
      const target = type === "pointerdown" ? canvas : document;
      target.dispatchEvent(
        Object.assign(
          new MouseEvent(type, {
            button: 0,
            shiftKey,
            clientX: type === "pointerdown" ? 0 : 80,
            clientY: 10,
          }),
          { pointerType: "mouse", pointerId: 1 },
        ),
      );
    }
    expect(Math.abs(chase.yaw() - start)).toBeGreaterThan(0.3);
  }
  chase.dispose();
});

it("frames a visitor against a room wall at each end of the home scale range", () => {
  for (const scale of [0.4, 0.82]) {
    const canvas = document.createElement("canvas");
    const chase = createChaseCamera(canvas, 0, vi.fn(), () => 0.06, {
      scale,
      maxDistance: 24,
    });
    chase.follow({ x: 0, y: 0.11, z: 1 }, 100, undefined, true);
    expect(chase.target.y).toBeCloseTo(0.11 + 1.25 * scale);
    expect(chase.camera.position.distanceTo(chase.target)).toBeGreaterThan(3 * scale);
    chase.dispose();
  }
});

it("keeps map clicks stable across small zoom reversals and camera obstruction", () => {
  const canvas = document.createElement("canvas");
  const chase = createChaseCamera(canvas, 0, vi.fn(), () => 0.1);
  const wheel = (deltaY: number) =>
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
  expect(chase.clickToMove()).toBeFalse();
  wheel(750);
  expect(chase.clickToMove()).toBeTrue();
  chase.follow({ x: 0, y: 0, z: 0 }, 100, () => [], true);
  expect(chase.camera.position.distanceTo(chase.target)).toBeLessThan(9);
  expect(chase.clickToMove()).toBeTrue();
  wheel(-100);
  expect(chase.clickToMove()).toBeTrue();
  wheel(-100);
  expect(chase.clickToMove()).toBeFalse();
  wheel(100);
  expect(chase.clickToMove()).toBeFalse();
  chase.dispose();
});

it("predicts a conservative actor size only while approaching street view", () => {
  const canvas = document.createElement("canvas");
  const chase = createChaseCamera(canvas, 0, vi.fn());
  const foot = { x: 1, y: 0, z: 2 };
  chase.follow(foot, 100, () => []);
  const density = () => chase.approachPixelsPerMetre(chase.target, 720);
  expect(density()).toBe(0);
  const wheel = (deltaY: number) =>
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
  wheel(2000);
  chase.follow(foot, 200, () => [], true);
  expect(density()).toBe(0);
  wheel(-2000);
  const near = density();
  expect(near).toBeGreaterThan(100);
  expect(chase.approachPixelsPerMetre({ ...foot, x: 18 }, 720)).toBeLessThan(50);
  chase.follow(foot, 300, () => [], true);
  expect(density()).toBe(0);
  expect(near).toBeCloseTo(
    720 /
      (2 *
        chase.camera.position.distanceTo(chase.target) *
        Math.tan((chase.camera.fov * Math.PI) / 360)),
  );
  chase.dispose();
});

it("keeps the overview corners on streamed ground through rotation, resize and delayed terrain", () => {
  const canvas = document.createElement("canvas");
  let width = 1440;
  Object.defineProperties(canvas, {
    clientWidth: { get: () => width },
    clientHeight: { value: 810 },
  });
  let available = 76;
  const chase = createChaseCamera(canvas, 0, vi.fn(), undefined, {
    groundRadius: (target) => (target ? available : 76),
  });
  const foot = { x: 43, y: 1, z: -13 };
  chase.follow(foot, 1, undefined);
  const wheel = (deltaY: number) =>
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
  wheel(5000);
  const range = () => chase.camera.position.distanceTo(chase.target);
  const check = () => {
    chase.follow(foot, 300, undefined, true);
    const eye = chase.camera.position;
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        const ray = new Vector3(x, y, 0.5).unproject(chase.camera).sub(eye);
        const point = eye
          .clone()
          .addScaledVector(ray, (-WORLD_WATER_DROP - eye.y) / ray.y);
        expect(Math.hypot(point.x - foot.x, point.z - foot.z)).toBeLessThanOrEqual(
          available,
        );
      }
  };
  check();
  const full = range();
  expect(full).toBeGreaterThan(70);
  chase.rotate(1, 0.42);
  available = 53;
  check();
  expect(range()).toBeLessThan(full);
  available = 76;
  check();
  expect(range()).toBeCloseTo(full);
  width = 2080;
  check();
  const wide = range();
  expect(wide).toBeLessThan(full);
  wheel(-100);
  check();
  expect(range()).toBeLessThan(wide);
  chase.dispose();
});

it("zooms into the sector overview and back to the moving player", () => {
  const canvas = document.createElement("canvas");
  const chase = createChaseCamera(canvas, 0, vi.fn());
  const foot = { x: 1, y: 0, z: 2 };
  const range = () => chase.camera.position.distanceTo(chase.target);
  chase.follow(foot, 0, () => []);
  const initial = range();
  expect(chase.zoomingOut()).toBeFalse();
  expect(chase.camera.position.z).toBeCloseTo(foot.z + 5);
  for (let i = 0; i < 5; i++)
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 850, cancelable: true }));
  expect(chase.follow(foot, 50, () => [])).toBeTrue();
  expect(range()).toBeGreaterThan(initial);
  expect(chase.zoomingOut()).toBeTrue();
  const halfway = range();
  foot.x += 8;
  chase.follow(foot, 500, () => [], true);
  expect(range()).toBeGreaterThan(halfway);
  expect(chase.zoomingOut()).toBeFalse();
  expect(range()).toBeGreaterThan(100);
  expect(chase.camera.fov).toBe(32);
  expect(chase.camera.position.y).toBeGreaterThan(chase.camera.position.z - foot.z);
  expect(chase.target.clone().project(chase.camera).y).toBeCloseTo(0);
  for (let i = 0; i < 5; i++)
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -850, cancelable: true }));
  chase.follow(foot, 700, () => [], true);
  expect(chase.target.x).toBeCloseTo(foot.x);
  expect(chase.target.z).toBeCloseTo(foot.z);
  expect(range()).toBeLessThanOrEqual(initial);
  expect(chase.camera.fov).toBe(49);
  chase.dispose();
});

it("keeps the overhead heading marker at a fixed screen size and hides it on the street", () => {
  const compass = createTravelCompass();
  const foot = { x: 4, y: 0, z: 3 };
  compass.update(foot, 0, 110);
  expect(compass.group.visible).toBeFalse();
  for (const density of [6, 12]) {
    compass.update(foot, Math.PI / 2, density);
    expect(compass.group.visible).toBeTrue();
    expect(compass.group.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(compass.group.scale.x * density).toBeCloseTo(1);
    expect(compass.group.position.x).toBe(4);
  }
  compass.dispose();
});

it.each([30, 60, 120])(
  "matches click cadence after sprint acceleration at %i Hz and brakes on release",
  (hz) => {
    const marker = { ...snapshot, row: 0 };
    const walker = createSectorWalker(
      {
        onStep: (cell) => {
          marker.row = cell.row;
        },
      },
      vi.fn(),
    );
    const pitch = Math.sqrt(12);
    const position = () => marker.row * pitch - walker.point()!.z;
    let time = 0;
    const advance = (n: number) => {
      for (let i = 0; i < n; i++) {
        time += 1000 / hz;
        walker.update(marker, time, 1 / hz, 0);
      }
    };
    walker.key("w");
    walker.key("shift");
    advance(1);
    expect(position()).toBeLessThan((pitch * 1000) / (hz * SECTOR_WALK_STEP_MS));
    advance(hz / 2 - 1);
    const from = position();
    advance((hz * SECTOR_WALK_STEP_MS) / 1000);
    expect(position() - from).toBeCloseTo(pitch, 2);
    walker.release(new KeyboardEvent("keyup", { key: "w" }));
    advance(hz);
    const stop = position();
    expect(stop - from).toBeGreaterThan(pitch);
    expect(stop - from).toBeLessThan(1.5 * pitch);
    advance(2);
    expect(position()).toEqual(stop);
  },
);

it("keeps click speed inside the destination hex without overshooting", () => {
  const walker = createSectorWalker({}, vi.fn());
  const goal = { sector: 1, col: 4, row: 4, x: 0, z: -1.32 };
  walker.aim(goal);
  walker.update(snapshot, 20, 0.02, 0);
  expect(walker.point()!.z).toBeCloseTo((-Math.sqrt(12) * 20) / SECTOR_WALK_STEP_MS);
  walker.update(snapshot, 40, 0.02, 0);
  expect(walker.point()).toEqual(goal);
  expect(walker.update(snapshot, 60, 0.02, 0)).toBeFalse();
});

it("coalesces predicted sprint steps while waiting for one in-flight request", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep }, vi.fn());
  const start = { ...snapshot, row: 0 };
  walker.key("w");
  walker.key("shift");
  walker.update(start, 100, 0.1, 0);
  const pending = {
    ...start,
    row: 1,
    travelling: true,
    routeTarget: { sector: 1, x: 4, y: 1 },
  };
  for (let i = 2; i <= 5; i++) walker.update(pending, i * 100, 0.1, 0);
  expect(onStep).toHaveBeenCalledTimes(1);
  expect(walker.point()?.row).toBe(4);
  walker.stop();
  walker.update({ ...pending, travelling: false }, 600, 0.1, 0);
  expect(onStep).toHaveBeenCalledTimes(2);
  expect(onStep.mock.calls[1]![0]).toMatchObject({ col: 4, row: 4 });
  expect(walker.arrival(1, 4, 4)).toBeDefined();
});

it.each([0, 1])(
  "keeps sprint cadence during a slow write with the local marker at row %i",
  (markerRow) => {
    const onStep = vi.fn();
    const walker = createSectorWalker({ onStep, canBatchStep: () => true }, vi.fn());
    const start = { ...snapshot, row: 0 };
    walker.key("w");
    walker.key("shift");
    walker.update(start, 100, 0.1, 0);
    const marker = { ...start, row: 1, routeTarget: { sector: 1, x: 4, y: 1 } };
    for (let row = 2; row <= 7; row++) {
      walker.update({ ...marker, row: markerRow, travelling: true }, row * 100, 0.1, 0);
      expect(walker.point()?.row).toBe(row);
    }
    expect(onStep).toHaveBeenCalledTimes(1);
    walker.stop();
    walker.update(marker, 750, 0, 0);
    expect(onStep.mock.calls.map(([p]) => p.row)).toEqual([1, 7]);
  },
);

it("keeps running to the edge of loaded ground and allows an immediate reversal", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep, canBatchStep: () => true }, vi.fn());
  const start = {
    ...snapshot,
    row: 0,
    nav: buildWindowNav([{ sector: 1, dx: 0, dy: 0, map: sectorMap(26, 26) }], 40)!,
  };
  walker.key("w");
  walker.key("shift");
  walker.update(start, 100, 0.1, 0);
  const pending = {
    ...start,
    row: 1,
    travelling: true,
    routeTarget: { sector: 1, x: 4, y: 1 },
  };
  for (let frame = 2; frame <= 26; frame++) walker.update(pending, frame * 100, 0.1, 0);
  const edge = walker.point()!.row;
  expect(edge).toBe(25);
  walker.update(pending, 2700, 0.1, Math.PI);
  expect(walker.point()!.row).toBe(edge - 1);
  expect(onStep).toHaveBeenCalledTimes(1);
});

it.each(["accept", "refuse exit", "refuse entry"])(
  "runs ahead while preserving the ordered exit and admission behind a slow write: %s",
  (result) => {
    const onStep = vi.fn();
    const walker = createSectorWalker(
      {
        onStep,
        canBatchStep: (cell, origin) => cell.row === origin.row || cell.row !== 7,
      },
      vi.fn(),
    );
    const start = {
      ...snapshot,
      row: 4,
      nav: buildWindowNav(
        [
          { sector: 1, dx: 0, dy: 0, map },
          { sector: 2, dx: 0, dy: 1, map },
          { sector: 3, dx: 0, dy: 2, map },
        ],
        40,
      )!,
    };
    const sent = () => onStep.mock.calls.map(([p]) => [p.sector, p.row]);
    walker.key("w");
    walker.key("shift");
    walker.update(start, 100, 0.1, 0);
    const pending = {
      ...start,
      row: 5,
      travelling: true,
      routeTarget: { sector: 1, x: 4, y: 5 },
    };
    for (let i = 2; i <= 5; i++) walker.update(pending, i * 100, 0.1, 0);
    expect(walker.point()).toMatchObject({ sector: 2, row: 1 });
    expect(sent()).toEqual([[1, 5]]);
    walker.update({ ...pending, travelling: false }, 600, 0.1, 0);
    expect(sent()).toEqual([
      [1, 5],
      [1, 7],
    ]);
    const edge = { ...pending, row: 7, routeTarget: { sector: 1, x: 4, y: 7 } };
    walker.update(edge, 700, 0.1, 0);
    expect(walker.point()).toMatchObject({ sector: 2, row: 3 });
    if (result === "refuse exit") {
      walker.stop();
      walker.update({ ...pending, travelling: false, routeTarget: null }, 800, 0, 0);
      expect(walker.point()).toMatchObject({ sector: 1, row: 5 });
      expect(sent()).toEqual([
        [1, 5],
        [1, 7],
      ]);
      return;
    }
    walker.update({ ...edge, travelling: false }, 800, 0.1, 0);
    const entering = { ...edge, routeTarget: { sector: 2, x: 4, y: 0 } };
    for (let i = 9; i <= 13; i++) walker.update(entering, i * 100, 0.1, 0);
    expect(walker.point()).toMatchObject({ sector: 2, row: 7 });
    expect(sent()).toEqual([
      [1, 5],
      [1, 7],
      [2, 0],
    ]);
    walker.stop();
    if (result === "refuse entry") {
      walker.update({ ...edge, travelling: false, routeTarget: null }, 1400, 0, 0);
      expect(walker.point()).toMatchObject({ sector: 1, row: 7 });
      expect(sent()).toHaveLength(3);
      return;
    }
    walker.update({ ...entering, sector: 2, row: 0, travelling: false }, 1400, 0, 0);
    expect(sent()).toEqual([
      [1, 5],
      [1, 7],
      [2, 0],
      [2, 7],
    ]);
  },
);

it.each(["accept", "reject", "unloaded"])(
  "keeps the rollback sector while sprinting over a second border (%s)",
  (result) => {
    const onStep = vi.fn();
    const walker = createSectorWalker(
      {
        onStep,
        canBatchStep: (cell) => cell.row !== 7,
        hasSector: (id) => id === 3 && result !== "unloaded",
      },
      vi.fn(),
    );
    const edge = {
      ...snapshot,
      row: 7,
      nav: buildWindowNav(
        [
          { sector: 1, dx: 0, dy: -1, map },
          { sector: 2, dx: 0, dy: 0, map },
          { sector: 3, dx: 0, dy: 1, map },
        ],
        40,
      )!,
    };
    walker.key("w");
    walker.key("shift");
    walker.update(edge, 100, 0.1, 0);
    const routeTarget = { sector: 2, x: 4, y: 0 };
    for (let frame = 2; frame <= 11; frame++)
      walker.update({ ...edge, travelling: true, routeTarget }, frame * 100, 0.1, 0);
    expect(walker.previewSector(1)).toBe(2);
    expect(onStep).toHaveBeenCalledTimes(1);
    if (result === "unloaded") {
      expect(walker.point()).toMatchObject({ sector: 2, row: 7 });
      return;
    }
    expect(walker.point()).toMatchObject({ sector: 3, row: 2 });
    walker.stop();
    if (result === "reject") {
      walker.update(edge, 1200, 0, 0);
      expect(walker.point()).toMatchObject({ sector: 1, row: 7 });
      expect(walker.previewSector(1)).toBeUndefined();
      expect(onStep).toHaveBeenCalledTimes(1);
      return;
    }
    walker.update({ ...edge, sector: 2, row: 0, routeTarget }, 1200, 0, 0);
    expect(walker.previewSector(2)).toBe(3);
    walker.update(
      { ...edge, sector: 2, routeTarget: { sector: 2, x: 4, y: 7 } },
      1300,
      0,
      0,
    );
    walker.update(
      { ...edge, sector: 3, row: 0, routeTarget: { sector: 3, x: 4, y: 0 } },
      1400,
      0,
      0,
    );
    expect(onStep.mock.calls.map(([p]) => [p.sector, p.row])).toEqual([
      [2, 0],
      [2, 7],
      [3, 0],
      [3, 2],
    ]);
  },
);

it("holds an off-centre stride on its line when a hex cannot be entered", () => {
  const start = { x: 0.6, z: -0.5 };
  const end = { x: 2, z: -0.5 };
  const edge = clipFooting(end, start);
  expect(edge.z).toBe(start.z);
  expect(edge.x).toBeGreaterThan(start.x);
  expect(insideTravelCell(edge)).toBeTrue();
  expect(clipFooting(end, edge).x).toBeCloseTo(edge.x, 8);
});

it("keeps the diagonal stride through the intermediate sector of a corner", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep }, vi.fn());
  const start = {
    ...snapshot,
    col: 7,
    row: 7,
    nav: buildWindowNav(
      [
        { sector: 1, dx: 0, dy: 0, map },
        { sector: 2, dx: 1, dy: 0, map },
        { sector: 3, dx: 1, dy: 1, map },
      ],
      40,
    )!,
  };
  walker.key("w");
  walker.key("shift");
  walker.update(start, 100, 0.1, -Math.PI / 3);
  const entry = { sector: 3, col: 0, row: 0 };
  expect(walker.isLanding(entry)).toBeTrue();
  const intermediate = {
    ...start,
    sector: 2,
    col: 0,
    travelling: true,
    routeTarget: { sector: 3, x: 0, y: 0 },
  };
  walker.update(intermediate, 116, 0.016, -Math.PI / 3);
  expect(walker.point()).toMatchObject(entry);
  expect(walker.point()!.x).toBeCloseTo(0.48);
  walker.update(
    { ...intermediate, ...entry, travelling: false },
    132,
    0.016,
    -Math.PI / 3,
  );
  expect(walker.point()!.x).toBeCloseTo(0.96);
  expect(onStep).toHaveBeenCalledTimes(1);
});

it("carries a queued sprint along an edge into its crossing without a batching pause", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep, canBatchStep: () => true }, vi.fn());
  walker.key("w");
  walker.key("shift");
  walker.update({ ...snapshot, col: 7 }, 100, 0.1, 0);
  const edge = { ...snapshot, col: 7, row: 5, routeTarget: { sector: 1, x: 7, y: 5 } };
  walker.update(edge, 200, 0.1, 0);
  expect(onStep).toHaveBeenCalledTimes(1);
  walker.update(edge, 300, 0.1, -Math.PI / 3);
  expect(onStep.mock.calls.map(([p]) => [p.sector, p.col, p.row])).toEqual([
    [1, 7, 5],
    [2, 0, 7],
  ]);
});

it("includes the stride on the frame when the previous reply frees the queue", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep, canBatchStep: () => true }, vi.fn());
  walker.key("w");
  walker.key("shift");
  walker.update({ ...snapshot, row: 0 }, 100, 0.1, 0);
  const marker = { ...snapshot, row: 1, routeTarget: { sector: 1, x: 4, y: 1 } };
  walker.update({ ...marker, travelling: true }, 200, 0.1, 0);
  expect(onStep).toHaveBeenCalledTimes(1);
  walker.update(marker, 300, 0.1, 0);
  expect(walker.point()!.row).toBe(3);
  expect(walker.point()!.z).toBeCloseTo(0);
  expect(onStep.mock.calls.map(([p]) => p.row)).toEqual([1, 3]);
});

it.each([
  { sector: 1, expected: [1, 2] },
  { sector: 2, expected: [1, 3] },
])(
  "keeps a pending sprint pickup only in its sector while the previous step is in flight %j",
  ({ sector, expected }) => {
    const road = sectorMap(8, 8, () => ({ zone: "road" }));
    const pickup = { sector, col: 4, row: 2 };
    const onStep = vi.fn();
    const walker = createSectorWalker(
      {
        onStep,
        canBatchStep: (cell, origin, next) =>
          canBatchTravelTile(road, cell, origin, 1, next, pickup),
      },
      vi.fn(),
    );
    walker.key("w");
    walker.key("shift");
    const pending = {
      ...snapshot,
      row: 1,
      routeTarget: { sector: 1, x: 4, y: 1 },
    };
    for (let frame = 1; frame <= 24; frame++) {
      const marker = onStep.mock.calls.length
        ? { ...pending, travelling: true }
        : { ...snapshot, row: 0 };
      walker.update(marker, frame * 16, 0.016, 0);
    }
    expect(onStep).toHaveBeenCalledTimes(1);
    walker.update(pending, 400, 0.016, 0);
    expect(onStep.mock.calls.map(([p]) => p.row)).toEqual([...expected]);
  },
);

it.each([
  { home: 1, expected: [1, 7] },
  { home: 2, expected: [1, 2, 3, 4, 5, 6, 7] },
])(
  "keeps running through village roads during a slow write and settles every required arrival %j",
  ({ home, expected }) => {
    const village = sectorMap(8, 8, (_x, y) => ({
      zone: y === 2 || y === 6 ? "road" : "village",
    }));
    const onStep = vi.fn();
    const walker = createSectorWalker(
      {
        onStep,
        canBatchStep: (cell, origin, next) =>
          canBatchTravelTile(village, cell, origin, home, next),
      },
      vi.fn(),
    );
    const marker = (row: number) => ({
      ...snapshot,
      row,
      routeTarget: { sector: 1, x: 4, y: row },
    });
    walker.key("w");
    walker.key("shift");
    walker.update(marker(0), 100, 0.1, 0);
    for (let row = 2; row <= 7; row++) {
      walker.update({ ...marker(1), travelling: true }, row * 100, 0.1, 0);
      expect(walker.point()?.row).toBe(row);
      expect(onStep).toHaveBeenCalledTimes(1);
    }
    walker.stop();
    for (const [index, row] of expected.entries()) {
      expect(onStep.mock.calls[index]?.[0].row).toBe(row);
      walker.update(marker(row), 800 + index * 100, 0, 0);
      expect(walker.point()?.row).toBe(7);
    }
    expect(onStep).toHaveBeenCalledTimes(expected.length);
    expect(walker.isMoving()).toBeFalse();
  },
);

it("discards queued village checks after a rejected arrival", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep, canBatchStep: () => false }, vi.fn());
  walker.key("w");
  walker.key("shift");
  walker.update(snapshot, 100, 0.1, 0);
  for (let frame = 2; frame <= 3; frame++)
    walker.update(
      { ...snapshot, row: 5, travelling: true, routeTarget: { sector: 1, x: 4, y: 5 } },
      frame * 100,
      0.1,
      0,
    );
  expect(walker.point()?.row).toBe(7);
  walker.stop();
  walker.update(snapshot, 400, 0, 0);
  expect(walker.point()?.row).toBe(4);
  expect(onStep).toHaveBeenCalledTimes(1);
  expect(walker.isMoving()).toBeFalse();
});

it("combines ordinary sprint steps and sends a stop or required arrival immediately", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker(
    { onStep, canBatchStep: (cell) => cell.row !== 4 },
    vi.fn(),
  );
  const frame = (row: number, now: number, delta = 0.1) =>
    walker.update(
      { ...snapshot, row, routeTarget: { sector: 1, x: 4, y: row } },
      now,
      delta,
      0,
    );
  walker.key("w");
  walker.key("shift");
  frame(0, 100);
  frame(1, 200);
  expect(walker.point()?.row).toBe(2);
  expect(onStep).toHaveBeenCalledTimes(1);
  frame(1, 300);
  frame(3, 400);
  frame(4, 500);
  expect(onStep.mock.calls.map(([p]) => p.row)).toEqual([1, 3, 4]);
  walker.stop();
  frame(4, 510, 0);
  expect(onStep.mock.calls.map(([p]) => p.row)).toEqual([1, 3, 4, 5]);
});

it.each([
  { accepted: true, joined: true, bound: false },
  { accepted: true, joined: false, bound: false },
  { accepted: true, joined: false, bound: true },
  { accepted: true, joined: true, bound: true },
  { accepted: false, joined: false, bound: true },
])(
  "preserves a pending pickup through a delayed sprint border check %j",
  ({ accepted, joined, bound }) => {
    const road = sectorMap(8, 8, () => ({ zone: "road" }));
    const preview = { ...road, sector: 2 };
    const goal = {
      id: "scouts",
      task: bound ? "dialog" : "move_to_location",
      overworldPlacementId: bound ? "scout" : undefined,
      sector: 2,
      longitude: 4,
      latitude: 6,
      journey: {
        label: "Reach the gate",
        via: { longitude: 4, latitude: 1, label: "Meet the scouts" },
      },
    };
    const user = trackerUser(
      [trackerQuest("bridge", [goal])],
      [{ id: "bridge", goals: [{ id: goal.id, done: false }] }],
    );
    const goals = getActiveObjectives(user, "map");
    const resolve: FieldRouteFor = (map, pending) =>
      fieldRoute(
        map,
        goals,
        user.userQuests,
        user.questData ?? [],
        [],
        undefined,
        pending,
      );
    if (bound) expect(resolve(preview)).toBeUndefined();
    const routeFor = vi.fn(resolve);
    const active = resolveFieldWalk(road, resolve, true, () => joined);
    const pickupFor = fieldPickupResolver(active, routeFor, () => joined);
    const onStep = vi.fn();
    const walker = createSectorWalker(
      {
        onStep,
        canBatchStep: (cell, origin, next) => {
          const map = cell.sector === 1 ? road : preview;
          return canBatchTravelTile(map, cell, origin, 1, next, pickupFor(map, cell));
        },
      },
      vi.fn(),
    );
    const start = {
      ...snapshot,
      row: 7,
      nav: buildWindowNav(
        [
          { sector: 1, dx: 0, dy: 0, map: road },
          { sector: 2, dx: 0, dy: 1, map: preview },
        ],
        40,
      )!,
    };
    walker.key("w");
    walker.key("shift");
    walker.update({ ...start, row: 6 }, 0, 0.1, 0);
    const edge = { ...start, routeTarget: { sector: 1, x: 4, y: 7 } };
    walker.update({ ...edge, travelling: true }, 100, 0.1, 0);
    expect(walker.point()).toMatchObject({ sector: 2, row: 0 });
    expect(onStep).toHaveBeenCalledTimes(1);
    onStep.mockClear();
    walker.update(edge, 150, 0, 0);
    const routeTarget = { sector: 2, x: 4, y: 0 };
    for (let frame = 2; frame <= 5; frame++)
      walker.update({ ...start, travelling: true, routeTarget }, frame * 100, 0.1, 0);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onStep.mock.calls[0]![0]).toMatchObject({ sector: 2, row: 0 });
    expect(walker.point()).toMatchObject({ sector: 2, row: 4 });
    expect(routeFor).toHaveBeenCalledTimes(1);
    expect(routeFor.mock.calls[0]?.[0]).toBe(preview);
    walker.stop();
    walker.update(
      accepted ? { ...start, sector: 2, row: 0, routeTarget } : start,
      600,
      0,
      0,
    );
    if (accepted) {
      expect(onStep).toHaveBeenCalledTimes(2);
      expect(onStep.mock.calls[1]![0]).toMatchObject({
        sector: 2,
        row: joined ? 4 : 1,
      });
    } else {
      expect(onStep).toHaveBeenCalledTimes(1);
      expect(walker.point()).toMatchObject({ sector: 1, row: 7 });
    }
  },
);

it("widens the close camera during sprinting and clears the effect at rest, overhead or with reduced motion", () => {
  const canvas = document.createElement("canvas");
  const chase = createChaseCamera(canvas, 0, vi.fn());
  const foot = { x: 1, y: 0, z: 2 };
  let now = 0;
  const follow = (speed: number, reduced = false) => {
    now += 100;
    return chase.follow(foot, now, () => [], reduced, speed);
  };
  follow(3.6);
  const resting = chase.camera.fov;
  expect(chase.sprintIntensity()).toBe(0);
  follow(34);
  expect(chase.sprintIntensity()).toBeGreaterThan(0.5);
  expect(chase.camera.fov).toBeGreaterThan(resting);
  for (let i = 0; i < 10; i++) follow(0);
  expect(chase.camera.fov).toBe(resting);
  follow(34);
  follow(34, true);
  expect(chase.sprintIntensity()).toBe(0);
  canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 4000, cancelable: true }));
  follow(34);
  expect(chase.sprintIntensity()).toBe(0);
  chase.dispose();
});

it("orbits with the turn keys and clears held input on focus loss", () => {
  const chase = createChaseCamera(document.createElement("canvas"), 0, vi.fn());
  const walker = createSectorWalker({}, vi.fn());
  walker.key("e");
  chase.rotate(walker.turn(), 0.05);
  expect(chase.yaw()).toBeCloseTo(-0.11);
  walker.key("q");
  expect(walker.turn()).toBe(0);
  walker.release(new KeyboardEvent("keyup", { key: "E" }));
  expect(walker.turn()).toBe(-1);
  walker.stop();
  expect(walker.turn()).toBe(0);
  chase.dispose();
});

it("preserves each stride through a second edge while the first move is pending", () => {
  const onStep = vi.fn(),
    onFooting = vi.fn();
  const walker = createSectorWalker({ onStep, onFooting }, vi.fn());
  walker.key("w");
  const pending = {
    ...snapshot,
    row: 5,
    routeTarget: { sector: 1, x: 4, y: 5 },
    travelling: true,
  };
  for (let frame = 1; frame <= 17; frame++) {
    walker.update(frame <= 5 ? snapshot : pending, frame * 100, 0.1, 0);
    if (frame === 5) onFooting.mockClear();
    const foot = walker.point()!;
    expect(foot.z - (foot.row - 4) * Math.sqrt(12)).toBeCloseTo(-frame * 0.36, 5);
  }
  expect(onStep).toHaveBeenCalledTimes(1);
  expect(onFooting).not.toHaveBeenCalled();
  walker.stop();
  const stopped = walker.point()!;
  walker.update({ ...pending, travelling: false }, 1800, 0.1, 0);
  expect(onStep).toHaveBeenCalledTimes(2);
  expect(onStep.mock.calls[1]![0]).toMatchObject({ col: 4, row: 6 });
  expect(walker.arrival(1, 4, 6)?.z).toBeGreaterThan(stopped.z);
  walker.update({ ...snapshot, row: 6, travelling: true }, 1900, 0.1, 0);
  expect(onFooting).not.toHaveBeenCalled();
  walker.update({ ...snapshot, row: 6 }, 2000, 0.1, 0);
  expect(onFooting).toHaveBeenCalledWith(stopped);
  expect(walker.point()).toEqual(stopped);
});

it("discards a predicted second tile on correction without requesting it", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep }, vi.fn());
  walker.key("w");
  for (let i = 0; i < 16; i++)
    walker.update(
      i < 5
        ? snapshot
        : {
            ...snapshot,
            row: 5,
            travelling: true,
            routeTarget: { sector: 1, x: 4, y: 5 },
          },
      i * 100,
      0.1,
      0,
    );
  expect(walker.point()?.row).toBe(6);
  walker.stop();
  walker.update(snapshot, 1600, 0.1, 0);
  expect(walker.point()).toEqual({ sector: 1, col: 4, row: 4, x: 0, z: 0 });
  expect(onStep).toHaveBeenCalledTimes(1);
  expect(walker.arrival(1, 4, 6)).toBeUndefined();
});

it("does not predict a tile during an unrelated journey to the same marker", () => {
  const onStep = vi.fn();
  const walker = createSectorWalker({ onStep }, vi.fn());
  walker.key("w");
  for (let i = 0; i < 8; i++)
    walker.update(
      { ...snapshot, travelling: true, routeTarget: { sector: 1, x: 4, y: 4 } },
      i * 100,
      0.1,
      0,
    );
  expect(walker.point()?.row).toBe(4);
  expect(onStep).not.toHaveBeenCalled();
});

it("starts a reversal during braking and clears the target once the new stride takes over", () => {
  const walker = createSectorWalker({}, vi.fn());
  walker.key("w");
  for (let i = 0; i < 12; i++) walker.update(snapshot, i * 16, 0.016, 0);
  const from = walker.point()?.z ?? 0;
  walker.release(new KeyboardEvent("keyup", { key: "w" }));
  walker.key("s");
  walker.update(snapshot, 192, 0.016, 0);
  expect(walker.point()?.z).toBeLessThan(from);
  expect(walker.turnTarget()).toBeCloseTo(0);
  for (let i = 13; i < 25; i++) walker.update(snapshot, i * 16, 0.016, 0);
  expect(walker.point()?.z).toBeGreaterThan(from);
  expect(walker.turnTarget()).toBeUndefined();
});

it("shares stationary jump impulses and landing without streaming every frame", () => {
  const leap = createTravelJump();
  const onFooting = vi.fn();
  const walker = createSectorWalker(
    { onFooting },
    vi.fn(),
    undefined,
    undefined,
    undefined,
    leap,
  );
  for (let frame = 0; frame < 110; frame++) {
    if ([1, 21, 24].includes(frame)) leap.request();
    leap.advance(1 / 60, 0);
    walker.update(snapshot, (frame * 1000) / 60, 1 / 60, 0);
  }
  expect(onFooting).toHaveBeenCalledTimes(3);
  const packets = onFooting.mock.calls.map(([packet]) => packet);
  expect(packets[0].jump.speed).toBeGreaterThan(0);
  expect(packets[0].jump.second).toBeFalse();
  expect(packets[1].jump.second).toBeTrue();
  expect(packets[1].jump.y).toBeGreaterThan(5);
  expect(packets[2]).toEqual({ sector: 1, col: 4, row: 4, x: 0, z: 0 });
});

it("carries airborne motion on the crossing and defers the second impulse until the tile is confirmed", () => {
  const leap = createTravelJump();
  const onFooting = vi.fn();
  const walker = createSectorWalker(
    { onFooting, onStep: vi.fn() },
    vi.fn(),
    undefined,
    undefined,
    undefined,
    leap,
  );
  walker.key("w");
  leap.request();
  for (let i = 0; i <= 5; i++) {
    leap.advance(0.1, 0);
    walker.update(snapshot, i * 100, 0.1, 0);
  }
  expect(walker.arrival(1, 4, 5)?.jump?.speed).toBeLessThan(0);
  leap.request();
  leap.advance(0.01, 0);
  walker.shareFooting({ ...snapshot, travelling: true }, 510);
  expect(onFooting).toHaveBeenCalledTimes(1);
  walker.update({ ...snapshot, row: 5 }, 520, 0.01, 0);
  expect(onFooting).toHaveBeenCalledTimes(2);
  expect(onFooting.mock.calls[1]?.[0]).toMatchObject({
    row: 5,
    jump: { second: true },
  });
});

it("shares sprint jumps with the next step and reports when the walker settles", () => {
  const leap = createTravelJump();
  const onFooting = vi.fn();
  const walker = createSectorWalker(
    { onStep: vi.fn(), onFooting },
    vi.fn(),
    undefined,
    undefined,
    undefined,
    leap,
  );
  walker.key("w");
  walker.key("shift");
  leap.request();
  for (let i = 0; i < 10 && walker.point()?.row !== 5; i++) {
    leap.advance(1 / 60, 0);
    walker.update(snapshot, (i * 1000) / 60, 1 / 60, 0);
  }
  expect(walker.isMoving()).toBeTrue();
  expect(onFooting).not.toHaveBeenCalled();
  expect(walker.arrival(1, 4, 5)?.jump?.speed).toBeGreaterThan(0);
  walker.stop();
  walker.update({ ...snapshot, row: 5 }, 200, 0, 0);
  expect(walker.isMoving()).toBeFalse();
});

it("keeps repeated stationary double jumps within the footing budget", () => {
  const leap = createTravelJump();
  const onFooting = vi.fn();
  const walker = createSectorWalker(
    { onFooting },
    vi.fn(),
    undefined,
    undefined,
    undefined,
    leap,
  );
  for (let step = 0; step < 1200; step++) {
    if (step % 4 === 0) leap.request();
    leap.advance(0.05, 0);
    walker.update(snapshot, step * 50, 0.05, 0);
  }
  expect(onFooting.mock.calls.length).toBeLessThanOrEqual(60);
  expect(onFooting.mock.calls.some(([packet]) => packet.jump?.second)).toBeTrue();
});

it.each([
  { sector: 16, row: 7, pole: 1, col: 5 },
  { sector: 1930, row: 0, pole: -1, col: 4 },
])(
  "turns back once at the polar limit of sector $sector while sprint is held",
  ({ sector, row, pole, col }) => {
    const edge = {
      ...snapshot,
      sector,
      row,
      col,
      nav: buildWindowNav([{ sector, dx: 0, dy: 0, map }], 40)!,
    };
    const onStep = vi.fn(),
      onFooting = vi.fn();
    const walker = createSectorWalker({ onStep, onFooting }, vi.fn());
    walker.key("shift");
    walker.steer({ x: 0.04, z: -pole });
    walker.update(edge, 100, 0.1, 0);
    expect(walker.boundaryAt()).toBe(100);
    expect(walker.point()!.z * pole).toBeLessThan(0);
    for (let t = 120; t <= 3000; t += 20) walker.update(edge, t, 0.02, 0);
    expect(walker.point()!.z * pole).toBeGreaterThan(0);
    expect(walker.boundaryAt()).toBe(100);
    expect(walker.isMoving()).toBeFalse();
    expect(onStep).not.toHaveBeenCalled();
    expect(onFooting).toHaveBeenLastCalledWith(walker.point());
    walker.steer({ x: 0, z: pole });
    walker.update(edge, 3100, 0.1, 0);
    expect(onStep).toHaveBeenCalledWith(
      expect.objectContaining({ sector, row: row - pole }),
    );
  },
);

it("does not turn the player back while an ordinary neighbour loads", () => {
  const sector = 100;
  const edge = {
    ...snapshot,
    sector,
    row: 7,
    nav: buildWindowNav([{ sector, dx: 0, dy: 0, map }], 40)!,
  };
  const walker = createSectorWalker({ onStep: vi.fn() }, vi.fn());
  walker.key("w");
  walker.key("shift");
  for (let t = 100; t < 1100; t += 100) walker.update(edge, t, 0.1, 0);
  expect(walker.boundaryAt()).toBe(-Infinity);
  expect(walker.point()!.z).toBeLessThan(-1.7);
});
