import { describe, expect, it } from "bun:test";
import { HomeTypes } from "@/drizzle/constants";
import { getHomePieceBounds, recoverHomeLayout } from "@/libs/home";
import { createHomeRestGrid, type HomeAnimal, liveHomePet } from "@/libs/homePetLife";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import {
  createHomeWalkGrid,
  findHomePath,
  getHomeWalkStart,
  homeFigureScale,
  homeWalkDistance,
  isHomeGroundFree,
  nearestHomeGround,
} from "@/libs/homeWalk";
import { HOME_PET_MAX_HEIGHT } from "@/libs/pets/homeSize";
import { closedPalace, essentialLayout } from "../setup/homeScene";

const homeType = "MANSION";
const start = getHomeWalkStart(homeType);
const grid = createHomeWalkGrid(homeType, []);
const animalAt = (changes: Partial<HomeAnimal> = {}): HomeAnimal => ({
  point: { x: start.x - 14, y: start.y },
  path: [],
  state: "stand",
  until: 0,
  searchAfter: 0,
  speed: 10,
  isFacingRight: true,
  hop: 0,
  ...changes,
});
const day = {
  now: 1000,
  delta: 0.016,
  me: start,
  height: 6.2,
  isActive: false,
  isAsleep: false,
  isStill: false,
  isInstant: false,
  grid,
  open: grid,
  rest: grid,
  isTaken: () => false,
  homeType,
} as const;

describe("a pet at home", () => {
  it("stops where it is and starts nothing new while pets stay put", () => {
    const pet = animalAt({ path: [start], state: "wander" });
    const { point } = pet;
    for (let now = 1000; now < 200_000; now += 500)
      liveHomePet(pet, { ...day, now, isActive: true, isStill: true });
    expect(pet).toMatchObject({ point, path: [], state: "stand" });
  });

  it("still walks over when called, is happy for a moment and then stands", () => {
    const pet = animalAt({ state: "called" });
    pet.path = findHomePath(grid, pet.point, start)!;
    let now = 1000;
    for (; pet.state === "called"; now += 16)
      liveHomePet(pet, { ...day, now, isStill: true });
    expect(pet).toMatchObject({ point: start, state: "happy" });
    liveHomePet(pet, { ...day, now: pet.until - 1, isStill: true });
    expect(pet.state).toBe("happy");
    liveHomePet(pet, { ...day, now: pet.until, isStill: true });
    expect(pet.state).toBe("stand");
  });

  it("is at the end of its way at once with reduced motion", () => {
    const pet = animalAt({ state: "called", path: [{ x: 45, y: start.y }, start] });
    liveHomePet(pet, { ...day, isStill: true, isInstant: true });
    expect(pet).toMatchObject({ point: start, path: [], state: "happy" });
  });

  it("follows its owner, and waits two to five seconds after finding no way", () => {
    const free = animalAt({ until: 100_000 });
    liveHomePet(free, { ...day, isActive: true });
    expect(free.state).toBe("follow");

    const { x, y } = start;
    const closed = createHomeWalkGrid(homeType, [
      { x: x - 5, y: y - 5, width: 10, height: 1 },
      { x: x - 5, y: y + 4, width: 10, height: 1 },
      { x: x - 5, y: y - 5, width: 1, height: 10 },
      { x: x + 4, y: y - 5, width: 1, height: 10 },
    ]);
    const shutOut = animalAt({ until: 100_000 });
    liveHomePet(shutOut, { ...day, isActive: true, grid: closed });
    const { searchAfter } = shutOut;
    expect(shutOut.path).toEqual([]);
    expect(searchAfter).toBeGreaterThanOrEqual(3000);
    expect(searchAfter).toBeLessThanOrEqual(6000);
    // The way opens, but it is not looked for before the pause is over.
    liveHomePet(shutOut, { ...day, now: searchAfter - 1, isActive: true });
    expect(shutOut.state).toBe("stand");
    liveHomePet(shutOut, { ...day, now: searchAfter, isActive: true });
    expect(shutOut.state).toBe("follow");
  });

  /** Ground in front of the start that no pet rests on. */
  const front = { x: start.x - 20, y: start.y - 4, width: 12, height: 8 };
  const rest = createHomeWalkGrid(homeType, [front]);
  const isInFront = ({ x, y }: HomeAnimal["point"]) =>
    x > front.x &&
    x < front.x + front.width &&
    y > front.y &&
    y < front.y + front.height;

  it("walks on from where it may not rest, and then rests where it got to", () => {
    const pet = animalAt();
    expect(isInFront(pet.point)).toBe(true);
    let now = 1000;
    liveHomePet(pet, { ...day, rest, now });
    expect(pet.state).toBe("wander");
    for (; pet.path.length; now += 16) liveHomePet(pet, { ...day, rest, now });
    expect(isInFront(pet.point)).toBe(false);
    expect(isHomeGroundFree(rest, pet.point)).toBe(true);
  });

  it("naps where it is while its owner sleeps, also where it was called to", () => {
    const pet = animalAt();
    liveHomePet(pet, { ...day, rest, isAsleep: true });
    expect(pet).toMatchObject({ state: "nap", path: [], point: animalAt().point });
  });

  it("wanders only to ground to rest on that no other pet has", () => {
    const other = { x: start.x + 6, y: start.y };
    const isTaken = (point: HomeAnimal["point"]) =>
      homeWalkDistance(homeType, point, other) < 4;
    const ends: HomeAnimal["point"][] = [];
    for (let round = 0; round < 400; round++) {
      const pet = animalAt({ point: { x: start.x - 2, y: start.y } });
      liveHomePet(pet, { ...day, rest, isTaken });
      const end = pet.path.at(-1);
      if (end) ends.push(end);
    }
    expect(ends.length).toBeGreaterThan(50);
    for (const end of ends) {
      expect(isHomeGroundFree(rest, end)).toBe(true);
      expect(isTaken(end)).toBe(false);
    }
  });

  it("does not look for a place in every frame when all are taken", () => {
    const pet = animalAt();
    let looks = 0;
    const isTaken = () => {
      looks++;
      return true;
    };
    let searches = 0;
    for (let now = 1000; now < 61_000; now += 16) {
      const before = looks;
      liveHomePet(pet, { ...day, now, isTaken });
      if (looks - before > 2) searches++;
    }
    expect(pet.point).toEqual(animalAt().point);
    expect(searches).toBeGreaterThan(0);
    expect(searches).toBeLessThan(31);
  });

  it("does not leave its owner for a place to rest, only to come back", () => {
    const far = createHomeWalkGrid(homeType, [
      { x: start.x - 25, y: start.y - 30, width: 50, height: 60 },
    ]);
    const pet = animalAt({ point: { x: start.x + 2, y: start.y } });
    liveHomePet(pet, { ...day, rest: far, isActive: true });
    expect(pet.path).toEqual([]);
  });

  describe("inside a piece of furniture", () => {
    const shelf = { x: start.x - 20, y: start.y - 4, width: 12, height: 8 };
    const closed = createHomeWalkGrid(homeType, [shelf]);
    const inside = { ...day, grid: closed, open: grid, rest: closed };

    it.each([
      { who: "a still pet", isStill: true, isInstant: false, frames: 300 },
      { who: "a pet that moves about", isStill: false, isInstant: false, frames: 300 },
      { who: "a pet without motion", isStill: true, isInstant: true, frames: 2 },
    ])("lets $who out by itself", ({ isStill, isInstant, frames }) => {
      const pet = animalAt();
      const { point } = pet;
      for (let frame = 0; frame < frames; frame++) {
        liveHomePet(pet, { ...inside, now: 1000 + frame * 16, isStill, isInstant });
        if (pet.state === "stand") break;
      }
      expect(isHomeGroundFree(closed, pet.point)).toBe(true);
      expect(pet.state).toBe("stand");
      const nearest = nearestHomeGround(closed, point)!;
      expect(homeWalkDistance(homeType, pet.point, nearest)).toBeLessThan(0.01);
    });

    it("waits for who comes to stroke it", () => {
      const pet = animalAt({ until: 3500 });
      liveHomePet(pet, { ...inside, now: 3499 });
      expect(pet.path).toEqual([]);
      liveHomePet(pet, { ...inside, now: 3500 });
      expect(pet.state).toBe("leave");
    });
  });
});

describe.each(HomeTypes)("where pets rest in %s", (homeType) => {
  const { aspectRatio, size } = HOME_ART_PLANS[homeType];
  const furniture = closedPalace.furniture.slice(0, 3);
  const pieces = recoverHomeLayout(essentialLayout, furniture, homeType).map(
    (placement) => {
      const piece = furniture.find(({ id }) => id === placement.id)!;
      const { art, ground } = getHomePieceBounds(piece, placement, homeType)!;
      const unit = size / 100;
      return {
        rect: ground,
        art: {
          x: art.x / unit,
          y: art.y / unit,
          width: art.width / unit,
          height: art.height / unit,
        },
      };
    },
  );
  const grounds = pieces.map(({ rect }) => rect);
  const walk = createHomeWalkGrid(homeType, grounds);
  const rest = createHomeRestGrid(homeType, grounds, pieces);
  const count = ({ free }: typeof rest) => free.reduce((sum, cell) => sum + cell, 0);

  it("keeps the largest pet off the middle of every useful piece", () => {
    const height = HOME_PET_MAX_HEIGHT * homeFigureScale(homeType);
    const hidden = Array.from(rest.free, (cell, index) => ({
      cell,
      x: (((index % rest.columns) + 0.5) * 100) / rest.columns,
      y: ((Math.floor(index / rest.columns) + 0.5) * 100) / rest.rows,
    })).filter(
      ({ cell, x, y }) =>
        cell &&
        pieces.some(({ art, rect }) => {
          const middle = { x: art.x + art.width / 2, y: art.y + art.height / 2 };
          return (
            y > rect.y + rect.height &&
            Math.abs(x - middle.x) < height / aspectRatio / 2 &&
            middle.y > y - height * 0.9 &&
            middle.y < y + height * 0.1
          );
        }),
    );
    expect(hidden).toEqual([]);
  });

  it("leaves most of the home, and all of it where nothing else is left", () => {
    expect(count(rest) / count(walk)).toBeGreaterThan(0.85);
    // Furniture everywhere but right before the bed.
    const { art, rect } = pieces[0]!;
    const pad = { x: art.x + art.width / 2 - 2, y: rect.y + rect.height };
    const full = [
      { x: 0, y: 0, width: 100, height: pad.y },
      { x: 0, y: pad.y, width: pad.x, height: 100 },
      { x: pad.x + 4, y: pad.y, width: 100, height: 100 },
      { x: 0, y: pad.y + 2, width: 100, height: 100 },
    ];
    const left = createHomeWalkGrid(homeType, full);
    expect(count(left)).toBeGreaterThan(0);
    expect(createHomeRestGrid(homeType, full, pieces)).toEqual(left);
  });
});
