import { describe, expect, it } from "bun:test";
import {
  ARRIVAL_PUP_AI_ID,
  BLACKSTEEL_COURIER_AI_ID,
  BLACKSTEEL_DOUBLE_AI_ID,
  BLACKSTEEL_PROCTOR_AI_ID,
} from "@/drizzle/constants";
import { anonymousSpriteAppearance } from "@/libs/characterSprites/appearance";
import { oddQHexDistance } from "@/libs/hexgrid";
import { travelActorKey } from "@/libs/rendering/travelPlacements";
import { reservedContentDeletionError } from "@/libs/reservedContent";
import { getNeighborCoordinates } from "@/libs/sector-map/validation";
import { companionFooting, isStoryPlacementId, npcWalkPose } from "@/libs/storyActors";
import {
  planStoryMeeting,
  planStoryScene,
  type StoryScene,
  type StorySceneKind,
  storyRoleKey,
  storySceneActors,
} from "@/libs/storyScene";

type Tile = { x: number; y: number };

const SIZE = 30;
const player = { x: 14, y: 14 };
const onMap = (tile: Tile) =>
  tile.x >= 0 && tile.y >= 0 && tile.x < SIZE && tile.y < SIZE;
const distance = (a: Tile, b: Tile) => oddQHexDistance(a.x, a.y, b.x, b.y);
const START = 1_000_000;

const plan = (
  kind: Exclude<StorySceneKind, "meeting">,
  overrides: Partial<Parameters<typeof planStoryScene>[0]> = {},
) =>
  planStoryScene({
    kind,
    player,
    isOpen: onMap,
    isCovered: () => false,
    startAt: START,
    ...overrides,
  });

const staged = (...args: Parameters<typeof plan>): StoryScene => {
  const scene = plan(...args);
  if (!scene) throw new Error("expected a scene");
  return scene;
};

const standingOf = (scene: StoryScene, role: string) =>
  scene.cast.find((entry) => entry.role === role)?.walk.tiles.at(-1) as Tile;

const art = Object.fromEntries(
  [ARRIVAL_PUP_AI_ID, BLACKSTEEL_COURIER_AI_ID, BLACKSTEEL_DOUBLE_AI_ID].map((id) => [
    id,
    { avatar: `${id}.webp` },
  ]),
);
const namesAt = (scene: StoryScene, elapsed: number) =>
  storySceneActors(scene, elapsed, art, 301).map((actor) => actor.userId);

describe("planStoryScene", () => {
  it("greets with Lemu a short walk away and points at the ground beside her", () => {
    const scene = staged("greeting");
    const lemu = standingOf(scene, "lemu");
    expect(distance(lemu, player)).toBe(3);
    expect(distance(scene.marker, player)).toBe(2);
    expect(distance(scene.marker, lemu)).toBe(1);
  });

  it("leads the player toward the published Academy even when the entrance moves", () => {
    for (const y of [2, 26]) {
      const destination = { x: player.x, y };
      const scene = staged("greeting", { destination, clearFooting: () => true });
      expect(scene.lead?.map((tile) => distance(tile, destination))).toEqual([
        11, 10, 9,
      ]);
      expect(scene.lead?.at(-1)).toEqual(standingOf(scene, "lemu"));
    }
  });

  it("stands its figures where no scenery covers them", () => {
    const isCovered = (tile: Tile) => tile.x !== player.x;
    const scene = staged("greeting", { isCovered });
    expect(isCovered(standingOf(scene, "lemu"))).toBe(false);
  });

  it("keeps the marked walk clear even when the nearest row beside Lemu is covered", () => {
    const start = { x: 10, y: 7 };
    const probes: string[] = [];
    const footing: string[] = [];
    const scene = staged("greeting", {
      player: start,
      clearFooting: (tile) => {
        footing.push(`${tile.x},${tile.y}`);
        return true;
      },
      isCovered: (tile) => {
        probes.push(`${tile.x},${tile.y}`);
        return distance(start, tile) === 2 && tile.y >= start.y;
      },
    });
    const lemu = standingOf(scene, "lemu");
    expect(scene.marker.y).toBeLessThan(start.y);
    expect(footing.length).toBeGreaterThan(0);
    expect(new Set(footing).size).toBe(footing.length);
    expect(new Set(probes).size).toBe(probes.length);
    expect(distance(scene.marker, start)).toBe(2);
    expect(distance(lemu, start)).toBe(3);
    expect(distance(lemu, scene.marker)).toBe(1);
  });

  it("leaves the double two tiles away, to the east, with Lemu on the player's other side", () => {
    const scene = staged("ambush");
    const double = standingOf(scene, "double");
    const lemu = standingOf(scene, "lemu");
    expect(distance(double, player)).toBe(2);
    expect(double.x).toBeGreaterThan(player.x);
    expect(distance(lemu, player)).toBe(1);
    expect(distance(lemu, double)).toBeGreaterThanOrEqual(2);
    expect(scene.marker).toEqual(double);
  });

  it("moves the double clear of a roof without probing the same tile twice", () => {
    const start = { x: 12, y: 6 };
    const probes: string[] = [];
    const scene = staged("ambush", {
      player: start,
      isCovered: (tile) => {
        probes.push(`${tile.x},${tile.y}`);
        return tile.x === 14 && tile.y === 6;
      },
    });
    expect(scene.marker).not.toEqual({ x: 14, y: 6 });
    expect(distance(scene.marker, start)).toBe(2);
    expect(new Set(probes).size).toBe(probes.length);
  });

  it("stages a clear continuous run with a head start and holds the pup in shot until it passes the marker", () => {
    const scene = staged("ambush", { clearFooting: (at) => at.x !== player.x + 2 });
    const crossing = scene.crossing!;
    const pup = scene.cast.find((actor) => actor.role === "pup")!;
    const courier = scene.cast.find((actor) => actor.role === "courier")!;
    expect(pup.walk.tiles[0]).not.toEqual(courier.walk.tiles[0]);
    expect(crossing.tiles.at(-1)).toEqual(scene.marker);
    expect(pup.walk.tiles.every((tile) => tile.x !== player.x + 2)).toBe(true);
    expect(distance(pup.walk.tiles[0]!, pup.walk.tiles.at(-1)!)).toBe(
      pup.walk.tiles.length - 1,
    );
    expect(pup.until).toBeGreaterThan(
      crossing.startAt - START + (crossing.tiles.length - 1) * crossing.stepMs,
    );
    expect(courier.until).toBeLessThan(scene.endsAt);
    const warning = scene.lines.find((line) => line.id === "warning")!;
    expect(warning.until - warning.from).toBeGreaterThanOrEqual(1600);
  });

  it("runs out through the gate from inside the village, avoiding the player and instructor", () => {
    const entrance = { x: 13, y: 23 };
    const student = { x: 13, y: 21 };
    const instructor = { x: 13, y: 20 };
    const interior = Array.from({ length: 24 * SIZE }, (_, i) => ({
      x: i % SIZE,
      y: Math.floor(i / SIZE),
    }));
    const scene = staged("ambush", {
      player: student,
      previousLemu: instructor,
      destination: { x: 11, y: 10 },
      gate: { tile: entrance, direction: 0, interior },
      clearFooting: (at) => at.x !== 14 || at.y !== 21,
    });
    const pup = scene.cast.find((entry) => entry.role === "pup")!;
    expect(npcWalkPose(pup.walk, START)?.isMoving).toBe(true);
    const [hunter, flight] = scene.cast.filter((entry) => entry.role === "courier");
    expect(npcWalkPose(hunter!.walk, START)?.isMoving).toBe(true);
    for (const route of [
      pup.walk.tiles,
      [...hunter!.walk.tiles, ...flight!.walk.tiles.slice(1)],
    ]) {
      expect(route[0]!.y).toBeLessThan(student.y);
      expect(route.slice(-3)).toEqual([entrance, { x: 13, y: 24 }, { x: 13, y: 25 }]);
      expect(route).not.toContainEqual(student);
      expect(route).not.toContainEqual(instructor);
      expect(route).not.toContainEqual({ x: 14, y: 21 });
      expect(route.slice(1).every((at, i) => distance(route[i]!, at) === 1)).toBe(true);
    }
  });

  it("runs the chase step by step past the player, never through them or Lemu", () => {
    const scene = staged("ambush");
    const lemu = standingOf(scene, "lemu");
    for (const { role, walk } of scene.cast) {
      if (role === "lemu") continue;
      walk.tiles.slice(1).forEach((tile, index) => {
        expect(getNeighborCoordinates(walk.tiles[index] as Tile)).toContainEqual(tile);
      });
      for (const tile of walk.tiles) {
        expect(tile).not.toEqual(player);
        expect(tile).not.toEqual(lemu);
      }
    }
    const pup = scene.cast.find((entry) => entry.role === "pup")?.walk.tiles ?? [];
    expect(pup[0]?.x).toBeGreaterThan(player.x + 5);
    expect(pup.at(-1)?.x).toBeLessThan(player.x - 5);
  });

  it("walks Lemu over from where she greeted the player", () => {
    const scene = staged("ambush", { previousLemu: { x: 10, y: 14 } });
    const walk = scene.cast.find((entry) => entry.role === "lemu")?.walk.tiles ?? [];
    expect(walk[0]).toEqual({ x: 10, y: 14 });
    expect(distance(walk.at(-1) as Tile, player)).toBe(1);
  });

  it("waits for a rematch with Lemu and the double alone", () => {
    expect(staged("standoff").cast.map((entry) => entry.role)).toEqual([
      "lemu",
      "double",
    ]);
  });

  it("stages nothing without the room for it", () => {
    for (const kind of ["greeting", "ambush", "standoff"] as const)
      expect(plan(kind, { isOpen: (tile) => distance(tile, player) === 0 })).toBe(
        undefined,
      );
  });
});

describe("storySceneActors", () => {
  const scene = staged("ambush");

  it("brings the double out of the smoke and lets the hunter go", () => {
    expect(namesAt(scene, 0)).toEqual(["story-lemu", "story-pup", "story-courier"]);
    expect(namesAt(scene, scene.smokeAt + 400)).toContain("story-double");
    expect(namesAt(scene, scene.smokeAt + 400)).toContain("story-courier");
    expect(namesAt(scene, 60_000)).toEqual(["story-lemu", "story-double"]);
  });

  it("lets the player answer the moment the double stands there", () => {
    const double = scene.cast.find((actor) => actor.role === "double")!;
    expect(double.from).toBeLessThan(scene.smokeAt);
    expect(double.walk.revealAt).toBe(START + scene.endsAt);
    expect(namesAt(scene, scene.endsAt)).toContain("story-double");
    expect(scene.endsAt).toBeGreaterThan(scene.smokeAt);
  });

  it("raises the double in the smoke while the hunter still stands by it", () => {
    expect(namesAt(scene, scene.smokeAt)).toContain("story-courier");
    expect(namesAt(scene, scene.endsAt)).toContain("story-courier");
  });

  it("keeps the pup ahead of its hunter all the way to the double", () => {
    const walkOf = (role: string) => {
      const walk = scene.cast.find((entry) => entry.role === role)?.walk;
      if (!walk) throw new Error(`expected the ${role} on the map`);
      return walk;
    };
    const pup = walkOf("pup");
    const courier = walkOf("courier");
    expect(courier.tiles.at(-2)).toEqual(scene.marker);
    courier.tiles.forEach((tile, index) => {
      const pupAt = pup.startAt + pup.tiles.indexOf(tile) * pup.stepMs;
      expect(pupAt).toBeLessThan(courier.startAt + index * courier.stepMs);
    });
  });

  it("plants before throwing back at the double's tile and resumes from the same footfall", () => {
    for (const plan of [scene, staged("ambush", { clearFooting: () => true })]) {
      const [arrival, flight] = plan.cast.filter(({ role }) => role === "courier");
      const walk = arrival!.walk;
      const cast = walk.smokeCast!;
      expect(cast.target).toEqual(plan.marker);
      expect(distance(walk.tiles.at(-1)!, cast.target)).toBe(1);
      expect(cast.startAt).toBeGreaterThanOrEqual(
        walk.startAt + (walk.tiles.length - 1) * walk.stepMs,
      );
      expect(cast.releaseAt).toBeGreaterThan(cast.startAt);
      expect(cast.impactAt).toBeGreaterThan(cast.releaseAt);
      expect(cast.impactAt).toBe(START + plan.smokeAt);
      expect(flight!.walk.tiles[0]).toEqual(walk.tiles.at(-1));
      expect(flight!.walk.startAt).toBeGreaterThan(cast.impactAt);
      expect(flight!.walk.startAt).toBeLessThan(START + plan.endsAt);
    }
  });

  it("brings the double out a few seconds into the chase", () => {
    // From the east edge of a ridge eleven tiles away to two tiles from the player.
    expect(scene.endsAt).toBeLessThan(5500);
  });

  it("anchors every figure where the scene happens, as scenery without controls", () => {
    for (const actor of storySceneActors(scene, 0, art, 301)) {
      expect({ x: actor.longitude, y: actor.latitude }).toEqual(scene.marker);
      expect(actor.isStoryActor).toBe(true);
      expect(actor.npcInteractionType).toBe("AMBIENT");
      expect(actor.sector).toBe(301);
    }
  });

  it("gives a figure the map's own control when the scene says so", () => {
    const actors = storySceneActors(scene, 60_000, art, 301, { double: "HOSTILE" });
    expect(
      actors.map((actor) => [actor.npcPlacementId, actor.npcInteractionType]),
    ).toEqual([
      ["story-lemu", "AMBIENT"],
      ["story-double", "HOSTILE"],
    ]);
    expect(actors.every((actor) => isStoryPlacementId(actor.npcPlacementId))).toBe(
      true,
    );
    expect(isStoryPlacementId("placement-1")).toBe(false);
  });

  it("protects the designs worn by Lemu during the Academy opening", () => {
    const lemu = storySceneActors(scene, 60_000, {}, 301).find(
      (actor) => actor.userId === "story-lemu",
    );
    const layers = lemu?.spriteAppearance?.layers ?? [];
    expect(layers.length).toBeGreaterThan(0);
    for (const layer of layers) {
      expect(reservedContentDeletionError("asset", layer.profile)).toBeString();
    }
  });

  it("leaves out a figure whose artwork did not load", () => {
    const actors = storySceneActors(scene, 60_000, {}, 301);
    expect(actors.map((actor) => actor.userId)).toEqual(["story-lemu"]);
  });
});

describe("what the figures say", () => {
  const linesAt = (scene: StoryScene, elapsed: number) =>
    scene.lines
      .filter((line) => elapsed >= line.from && elapsed < line.until)
      .map((line) => line.id);

  it("has Lemu greet, then warn, then call for the answer once it can be given", () => {
    expect(linesAt(staged("greeting"), 0)).toEqual(["greeting"]);
    const scene = staged("ambush");
    expect(linesAt(scene, 1000)).toContain("warning");
    expect(linesAt(scene, scene.endsAt)).toEqual(["challenge"]);
    expect(linesAt(staged("standoff"), 0)).toEqual(["challenge"]);
  });

  it("has the hunter order the double while they stand together", () => {
    const scene = staged("ambush");
    expect(linesAt(scene, scene.smokeAt)).toEqual(["order"]);
  });

  it("hands the hunter's order over to Lemu's call as the double appears", () => {
    const scene = staged("ambush");
    const line = (id: string) => scene.lines.find((entry) => entry.id === id);
    const doubleAt = scene.endsAt;
    expect(line("challenge")?.from).toBe(doubleAt);
    expect(line("order")?.until).toBe(doubleAt);
    expect(line("warning")?.until).toBe(line("order")?.from as number);
    expect(linesAt(scene, doubleAt - 1)).not.toContain("challenge");
  });

  it("leaves each line up long enough to read", () => {
    for (const line of staged("ambush").lines)
      expect(line.until - line.from).toBeGreaterThanOrEqual(1000);
  });

  it("holds each line to a figure that is on the map while it is said", () => {
    const scene = staged("ambush");
    for (const line of scene.lines) {
      const at = Number.isFinite(line.until) ? (line.from + line.until) / 2 : line.from;
      const keys = storySceneActors(scene, at, art, 301).map(travelActorKey);
      expect(keys).toContain(storyRoleKey(line.role));
    }
  });
});

describe("planStoryMeeting", () => {
  const meet = (isCovered: (tile: Tile) => boolean = () => false, isOpen = onMap) =>
    planStoryMeeting({
      cast: ["proctor", "clone"],
      player,
      isOpen,
      isCovered,
      startAt: START,
    });

  it("stands the speaker two tiles away and the rest beside them, off the player's tile", () => {
    const scene = meet();
    if (!scene) throw new Error("expected a scene");
    const proctor = standingOf(scene, "proctor");
    const clone = standingOf(scene, "clone");
    expect(distance(proctor, player)).toBe(2);
    expect(distance(clone, proctor)).toBe(1);
    expect(clone).not.toEqual(player);
    expect(clone.x).not.toBe(proctor.x);
    expect(scene.lines.map((line) => line.role)).toEqual(["proctor"]);
  });

  it("checks each tile once for the whole cast and keeps both figures clear", () => {
    const isCovered = (tile: Tile) => distance(tile, player) === 2;
    const probes: string[] = [];
    const scene = meet((tile) => {
      probes.push(`${tile.x},${tile.y}`);
      return isCovered(tile);
    });
    expect(new Set(probes).size).toBe(probes.length);
    if (!scene) throw new Error("expected a scene");
    expect(isCovered(standingOf(scene, "proctor"))).toBe(false);
    expect(isCovered(standingOf(scene, "clone"))).toBe(false);
  });

  it("has no scene without open ground", () => {
    expect(meet(undefined, () => false)).toBeUndefined();
  });

  it("gives the figure to talk to its control and leaves the rest as scenery", () => {
    const scene = meet();
    if (!scene) throw new Error("expected a scene");
    const spriteAppearance = anonymousSpriteAppearance();
    const actors = storySceneActors(
      scene,
      0,
      { [BLACKSTEEL_PROCTOR_AI_ID]: { avatar: "proctor.webp", spriteAppearance } },
      222,
      { proctor: "FRIENDLY" },
    );
    expect(
      actors.map(({ username, npcInteractionType }) => [username, npcInteractionType]),
    ).toEqual([
      ["Proctor", "FRIENDLY"],
      ["Proctor's clone", "AMBIENT"],
    ]);
    expect(actors.map((actor) => actor.spriteAppearance)).toEqual([
      spriteAppearance,
      spriteAppearance,
    ]);
  });
});

describe("npcWalkPose", () => {
  const walk = {
    tiles: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
    startAt: 100,
    stepMs: 50,
  };

  it("stands on the first tile until the walk starts and on the last one after", () => {
    expect(npcWalkPose(walk, 0)).toMatchObject({ from: { x: 0 }, progress: 0 });
    expect(npcWalkPose(walk, 0)?.isMoving).toBe(false);
    expect(npcWalkPose(walk, 10_000)).toMatchObject({ to: { x: 2 }, progress: 1 });
    expect(npcWalkPose(walk, 10_000)?.isMoving).toBe(false);
  });

  it("moves between the tiles of the step under way", () => {
    expect(npcWalkPose(walk, 175)).toEqual({
      from: { x: 1, y: 0 },
      to: { x: 2, y: 0 },
      progress: 0.5,
      isMoving: true,
    });
  });

  it("stands a figure with a single tile on it", () => {
    expect(
      npcWalkPose({ tiles: [{ x: 4, y: 5 }], startAt: 0, stepMs: 1 }, 99),
    ).toMatchObject({ from: { x: 4, y: 5 }, progress: 0, isMoving: false });
  });
});

it("companions trail the walked corner, hold still, and rejoin after a discontinuity", () => {
  const trail: { x: number; z: number }[] = [];
  for (let x = 0; x <= 4; x++) companionFooting(trail, { x, z: 0 }, 0);
  const player = { x: 4, z: 1 };
  const followed = companionFooting(trail, player, 0);
  expect(followed.x).toBeCloseTo(3.35);
  expect(followed.z).toBe(0);
  expect(companionFooting(trail, player, 0)).toEqual(followed);
  expect(companionFooting(trail, { x: 40, z: 30 }, 0).x).toBeGreaterThan(38);
  expect(trail).toHaveLength(1);
});
