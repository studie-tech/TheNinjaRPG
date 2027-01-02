import type { HomeType } from "@/drizzle/constants";
import { HOME_ART_PLANS, type HomePoint } from "@/libs/homeRoomGeometry";
import {
  createHomeWalkGrid,
  findHomePath,
  findHomeWay,
  type HomeWalkGrid,
  type HomeWalkRect,
  homeFigureScale,
  homeWalkDistance,
  isHomeGroundFree,
  nearestHomeGround,
} from "@/libs/homeWalk";
import { getHomePetGap, HOME_PET_MAX_HEIGHT } from "@/libs/pets/homeSize";

/** One pet inside the home painting, moved in place by the frame loop. */
export type HomeAnimal = {
  point: HomePoint;
  path: HomePoint[];
  /** One that leaves gets out of a piece of furniture. */
  state: "stand" | "wander" | "follow" | "called" | "leave" | "sit" | "nap" | "happy";
  /** When the current state may end. */
  until: number;
  /** A way that does not exist costs a search of the whole home, so the next one waits. */
  searchAfter: number;
  speed: number;
  isFacingRight: boolean;
  hop: number;
};

/** Speed of a walk, in percent of the painting's height per second. */
export const HOME_WALK_SPEED = 15;

/** A useful piece of furniture, in percent of the painting. */
export type HomeUsefulPiece = {
  /** What shows of it. */
  art: HomeWalkRect;
  /** The ground it stands on. */
  rect: HomeWalkRect;
};

/**
 * The ground where pets rest: from there no pet's picture hides the middle of a useful piece,
 * where the player presses it. All the walkable ground in a home too full for that.
 */
export const createHomeRestGrid = (
  homeType: HomeType,
  obstacles: HomeWalkRect[],
  pieces: HomeUsefulPiece[],
): HomeWalkGrid => {
  const height = HOME_PET_MAX_HEIGHT * homeFigureScale(homeType);
  const width = height / HOME_ART_PLANS[homeType].aspectRatio;
  const fronts = pieces.map(({ art, rect }) => {
    const middle = { x: art.x + art.width / 2, y: art.y + art.height / 2 };
    // A tenth of a pet's picture is below its feet; behind the piece the pet hides nothing.
    const top = Math.max(rect.y, middle.y - height * 0.1);
    const bottom = Math.max(top, middle.y + height * 0.9);
    return { x: middle.x - width / 2, y: top, width, height: bottom - top };
  });
  const rest = createHomeWalkGrid(homeType, [...obstacles, ...fronts]);
  return rest.free.includes(1) ? rest : createHomeWalkGrid(homeType, obstacles);
};

/**
 * One pet's day: it stands, wanders, sits and naps; the active one keeps to its owner. A still
 * pet starts nothing by itself but comes when called; an instant one is at once where it goes.
 */
export const liveHomePet = (
  animal: HomeAnimal,
  {
    now,
    delta,
    me,
    height,
    isActive,
    isAsleep,
    isStill,
    isInstant,
    grid,
    open,
    rest,
    isTaken,
    homeType,
  }: {
    now: number;
    delta: number;
    /** Where the owner is. */
    me: HomePoint;
    /** The pet's own, which decides how close it comes. */
    height: number;
    isActive: boolean;
    isAsleep: boolean;
    isStill: boolean;
    isInstant: boolean;
    grid: HomeWalkGrid;
    /** The home without furniture, for the way out of a piece. */
    open: HomeWalkGrid;
    /** Where pets rest. */
    rest: HomeWalkGrid;
    /** Whether another pet is at a place, or on its way there. */
    isTaken: (point: HomePoint) => boolean;
    homeType: HomeType;
  },
) => {
  const scale = homeFigureScale(homeType);
  const gap = homeWalkDistance(homeType, animal.point, me);
  if (
    isStill &&
    animal.path.length &&
    animal.state !== "called" &&
    animal.state !== "leave"
  )
    Object.assign(animal, { path: [], state: "stand" });
  if (animal.path.length) {
    const from = animal.point.x;
    const pace =
      animal.state === "called" || animal.state === "follow"
        ? Math.max(HOME_WALK_SPEED * 1.05, gap * 1.4)
        : animal.speed * 0.6;
    advanceOnHomePath(animal, isInstant ? Infinity : pace * delta, homeType);
    if (Math.abs(animal.point.x - from) > 0.002)
      animal.isFacingRight = animal.point.x > from;
    if (animal.state === "follow" && gap < 5) animal.path = [];
    if (!animal.path.length) {
      animal.state = animal.state === "called" ? "happy" : "stand";
      animal.until = now + (animal.state === "happy" ? 1300 : between(1500, 5000));
    }
    if (animal.state !== "follow" || now < animal.until) return;
  }
  if (animal.state === "happy") {
    if (now < animal.until) return;
    animal.state = "stand";
  }
  // A call leads through furniture, and can be broken off there.
  if (!animal.path.length && !isHomeGroundFree(grid, animal.point)) {
    if (now < Math.max(animal.until, animal.searchAfter)) return;
    const path = findHomeWay(grid, open, animal.point, animal.point);
    if (path) Object.assign(animal, { path, state: "leave" });
    else animal.searchAfter = now + between(2000, 5000);
    return;
  }
  if (isStill) return;
  // The active pet comes along once its owner has gone some way, also to the bedside.
  if (isActive && gap > (isAsleep ? 6 : 10) && now >= animal.searchAfter) {
    const path = findHomePath(grid, animal.point, {
      x:
        me.x +
        ((animal.point.x < me.x ? -1 : 1) * getHomePetGap(height) * scale) /
          HOME_ART_PLANS[homeType].aspectRatio,
      y: me.y + scale,
    });
    const end = path?.at(-1);
    // Furniture can shut the owner off; a pet already as close as it gets stays there.
    if (path && end && homeWalkDistance(homeType, end, animal.point) > 1) {
      Object.assign(animal, { path, state: "follow", until: now + 600 });
      return;
    }
    animal.searchAfter = now + between(2000, 5000);
  }
  if (animal.path.length || now < animal.until) return;
  // It was led before a piece or to another pet, and walks on before it rests.
  if (
    !isAsleep &&
    now >= animal.searchAfter &&
    (!isHomeGroundFree(rest, animal.point) || isTaken(animal.point))
  ) {
    const place = nearestHomeGround(
      rest,
      animal.point,
      undefined,
      (point) =>
        !isTaken(point) &&
        // Any farther from its owner the active pet would only come back.
        (!isActive || homeWalkDistance(homeType, point, me) <= 10),
    );
    const path = place && findHomePath(grid, animal.point, place);
    if (path) {
      Object.assign(animal, { path, state: "wander" });
      return;
    }
    animal.searchAfter = now + between(2000, 5000);
  }
  const dice = Math.random();
  if (isAsleep || dice < 0.12) {
    animal.state = "nap";
    animal.until = now + between(20_000, 60_000);
  } else if (dice < 0.37) {
    animal.state = "sit";
    animal.until = now + between(6000, 15_000);
  } else if (dice < 0.5) {
    animal.state = "stand";
    animal.isFacingRight = me.x > animal.point.x;
    animal.until = now + between(2000, 5000);
  } else {
    const angle = Math.random() * Math.PI * 2;
    const reach = between(4, 13) * scale;
    const target = {
      x:
        animal.point.x +
        (Math.cos(angle) * reach) / HOME_ART_PLANS[homeType].aspectRatio,
      y: animal.point.y + Math.sin(angle) * reach * 0.8,
    };
    const isFree = isHomeGroundFree(rest, target) && !isTaken(target);
    const path = isFree ? findHomePath(grid, animal.point, target) : null;
    animal.state = path ? "wander" : "stand";
    animal.path = path ?? [];
    animal.until = now + (path ? 0 : isFree ? between(2000, 5000) : between(300, 1500));
  }
};

/** Move along the path by a distance, taking corners within one frame. */
export const advanceOnHomePath = (
  figure: { point: HomePoint; path: HomePoint[] },
  distance: number,
  homeType: HomeType,
) => {
  let left = distance;
  while (left > 0 && figure.path.length) {
    const next = figure.path[0]!;
    const gap = homeWalkDistance(homeType, figure.point, next);
    if (gap <= left) {
      figure.point = next;
      figure.path = figure.path.slice(1);
      left -= gap;
    } else {
      figure.point = {
        x: figure.point.x + ((next.x - figure.point.x) * left) / gap,
        y: figure.point.y + ((next.y - figure.point.y) * left) / gap,
      };
      left = 0;
    }
  }
};

const between = (low: number, high: number) => low + Math.random() * (high - low);
