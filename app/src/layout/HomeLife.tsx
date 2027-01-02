"use client";

import { Heart, PawPrint, UserRound } from "lucide-react";
import {
  type RefObject,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AvatarFacing,
  type HomeType,
  PET_MAX_COLLECTION_SLOTS,
} from "@/drizzle/constants";
import { useCharacterCatalogLoader } from "@/hooks/characterSprites";
import { useGameScene } from "@/hooks/game-scene";
import type { HomeWalkKey } from "@/hooks/home/useHomeWalkKeys";
import { HomeSleepLetters } from "@/layout/HomeSleepLetters";
import Image from "@/layout/Image";
import {
  resolveSpriteAppearance,
  type SpriteUser,
} from "@/libs/characterSprites/appearance";
import { characterFacing } from "@/libs/characterSprites/catalog";
import {
  advanceOnHomePath,
  createHomeRestGrid,
  HOME_WALK_SPEED,
  type HomeAnimal,
  type HomeUsefulPiece,
  liveHomePet,
} from "@/libs/homePetLife";
import { HOME_ART_PLANS, type HomePoint } from "@/libs/homeRoomGeometry";
import {
  createHomeWalkGrid,
  findHomeWay,
  getHomeWalkStart,
  type HomeWalkRect,
  homeFigureScale,
  homeGroundBeside,
  homeRectCenter,
  homeWalkDistance,
  isHomeGroundFree,
  isHomeLineFree,
  nearestHomeGround,
} from "@/libs/homeWalk";
import { getHomePetGap, getHomePetHeight, getHomePetReach } from "@/libs/pets/homeSize";
import type { createHomeFigureScene } from "@/libs/rendering/scenes/homeFigure";
import { cn } from "@/libs/shadui";
import { isMotionReduced } from "@/utils/dom";
import { bunnyImageUrl } from "@/utils/image";
import type { CharacterDirection } from "@/validators/characterSprites";

/**
 * The player's figure and pets inside the home painting. One frame loop moves them by
 * writing styles directly, so walking never re-renders the scene; React hears only about
 * what the figure can use from where it stands.
 */
export const HomeLife = ({
  ref,
  homeType,
  obstacles,
  user,
  pets,
  spots,
  beds,
  usedBedRef,
  isAsleep,
  isAway,
  isCovered,
  isPetsStill,
  near,
  pointed,
  onNear,
  onUse,
  onPressPet,
  onWalk,
  onLie,
  watchedPetId,
  onWatch,
}: {
  ref: RefObject<HomeLifeControls | null>;
  homeType: HomeType;
  obstacles: HomeObstacle[];
  user: SpriteUser;
  pets: HomePet[];
  spots: HomeSpot[];
  beds: HomeBed[];
  /** The bed the player chose; otherwise the nearest one is slept in. */
  usedBedRef: RefObject<string | null>;
  isAsleep: boolean;
  /** Nobody is home while the player decorates; everyone returns to where they were. */
  isAway: boolean;
  /** A window lies over the home, so everything in it waits. */
  isCovered: boolean;
  isPetsStill: boolean;
  near: HomeNear | null;
  /** What the mouse rests on, named without the key. */
  pointed: HomeNear | null;
  onNear: (near: HomeNear | null) => void;
  /** Use a piece of furniture the figure stands at. */
  onUse: (id: string) => void;
  /** A pet was pressed in the picture. */
  onPressPet: (id: string, event: React.MouseEvent) => void;
  /** Every frame the figure moves, for a camera that follows it. */
  onWalk: (point: HomePoint) => void;
  /** The bed the player lies in, or null without one. */
  onLie: (bedId: string | null) => void;
  /** The pet whose card is open, reported every frame for the camera. */
  watchedPetId: string | null;
  onWatch: (point: HomePoint) => void;
}) => {
  const plan = HOME_ART_PLANS[homeType];
  const unit = plan.size / 100;
  /** Steps and sizes below are the mansion's; this carries them to the home at hand. */
  const scale = homeFigureScale(homeType);
  const start = getHomeWalkStart(homeType);
  const covered = JSON.stringify(obstacles);
  const grid = useMemo(
    () => createHomeWalkGrid(homeType, JSON.parse(covered) as HomeWalkRect[]),
    [homeType, covered],
  );
  /** The home without furniture, for the ways that lead through it. */
  const open = useMemo(() => createHomeWalkGrid(homeType, []), [homeType]);
  const useful = JSON.stringify(spots.map(({ art, rect }) => ({ art, rect })));
  const rest = useMemo(
    () =>
      createHomeRestGrid(
        homeType,
        JSON.parse(covered) as HomeWalkRect[],
        JSON.parse(useful) as HomeUsefulPiece[],
      ),
    [homeType, covered, useful],
  );
  const figureRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const petRefs = useRef(new Map<string, HTMLElement>());
  /** What of each pet hops, turns and breathes. */
  const bodyRefs = useRef(new Map<string, HTMLElement>());
  const loadCatalog = useCharacterCatalogLoader({ preload: true });
  const signature = JSON.stringify(resolveSpriteAppearance(user));
  const figure = useGameScene(
    "home-preview",
    mountRef,
    (mount, signal, onError) =>
      createFigure({
        mount,
        signal,
        onError,
        appearance: JSON.parse(signature),
        catalog: loadCatalog(),
      }),
    signature,
  );
  const walker = useRef<Walker>({
    point: start,
    path: [],
    speed: HOME_WALK_SPEED,
    direction: 2,
    onArrive: null,
    onDropped: null,
  });
  const isStopped = isAway || isCovered;
  const { isReady, error: hasFigureError } = figure;
  const figureScene = figure.scene;
  useEffect(() => {
    if (isReady) figureScene.current?.setPaused(isStopped);
  }, [figureScene, isReady, isStopped]);
  const animals = useRef(new Map<string, HomeAnimal>());
  const heightOf = (id: string) =>
    getHomePetHeight(pets.find((pet) => pet.id === id)?.species);
  const pointOfPet = (id: string) => animals.current.get(id)?.point;
  /** The directions held, each under the button that holds it: W and the up arrow are two. */
  const keys = useRef(new Map<string, HomeWalkKey>());
  const [stroked, setStroked] = useState<{ id: string; count: number } | null>(null);

  const [saying, setSaying] = useState<{ id: string; text: string; at: number } | null>(
    null,
  );
  const say = (id: string, text: string) => setSaying({ id, text, at: Date.now() });
  useEffect(() => {
    if (!saying) return;
    const timer = setTimeout(() => setSaying(null), 1400);
    return () => clearTimeout(timer);
  }, [saying]);
  const stroke = (id: string) => {
    const animal = animals.current.get(id);
    if (!animal) return;
    Object.assign(animal, {
      state: "happy",
      path: [],
      until: performance.now() + 1500,
    });
    animal.isFacingRight = walker.current.point.x > animal.point.x;
    setStroked((old) => ({ id, count: (old?.count ?? 0) + 1 }));
  };
  const walkTo: HomeLifeControls["walkTo"] = (
    target,
    { within, beside, onArrive, onDropped } = {},
  ) => {
    const { current } = walker;
    dropRun(current);
    const end = beside && homeGroundBeside(grid, open, beside, target);
    const path = findHomeWay(grid, open, current.point, end ?? target);
    if (!path || isMotionReduced()) {
      if (path) current.point = path.at(-1) ?? current.point;
      onWalk(current.point);
      onArrive?.();
      return;
    }
    const length = path.reduce(
      (sum, point, index) =>
        sum + homeWalkDistance(homeType, path[index - 1] ?? current.point, point),
      0,
    );
    Object.assign(current, {
      path,
      onArrive: onArrive ?? null,
      onDropped: onDropped ?? null,
      speed: Math.max(HOME_WALK_SPEED, length / (within ?? 3)),
    });
  };
  const visitPet = (id: string) => {
    const animal = animals.current.get(id);
    if (!animal || isAsleep) return;
    animal.path = [];
    animal.until = performance.now() + 2500;
    animal.state = "stand";
    const gap = getHomePetGap(heightOf(id));
    const placeAt = (side: number) => ({
      x: animal.point.x + (side * gap * scale) / plan.aspectRatio,
      y: animal.point.y + 0.3 * scale,
    });
    /** At a wall or a piece the nearest ground can be the pet's own. */
    const isApart = (side: number) => {
      const ground = homeGroundBeside(grid, open, animal.point, placeAt(side));
      return !!ground && homeWalkDistance(homeType, ground, animal.point) >= gap / 2;
    };
    const mySide = walker.current.point.x < animal.point.x ? -1 : 1;
    const side = !isApart(mySide) && isApart(-mySide) ? -mySide : mySide;
    walkTo(placeAt(side), {
      within: 1.2,
      beside: animal.point,
      onArrive: () => stroke(id),
    });
  };
  /**
   * Where a called pet comes to: the first of these places that no other pet has, with free
   * ground in sight of the player. They lie in pairs to both sides, one pair below the other,
   * as many as a full collection needs: a single pet too goes to the left of somebody with a
   * wall to the right.
   */
  const placeBesideMe = (pet: HomePet) => {
    const me = walker.current.point;
    const gap =
      (getHomePetGap(getHomePetHeight(pet.species)) * scale) / plan.aspectRatio;
    const count = Math.max(PET_MAX_COLLECTION_SLOTS, pets.length);
    const places = Array.from({ length: count }, (_, index) => ({
      x: me.x + (index % 2 ? -gap : gap),
      y: me.y + (0.6 + Math.floor(index / 2) * CALLED_ROW) * scale,
    }));
    // In bed or inside a piece the player is seen from the ground beside it.
    const seen = homeGroundBeside(grid, open, me) ?? me;
    const isInSight = (point: HomePoint) => isHomeLineFree(grid, seen, point);
    const isFree = (point: HomePoint) =>
      isInSight(point) && !isPetPlaceTaken(pets, animals.current, pet, point, homeType);
    // The search goes over a square of cells, whose corners are farther than the shift.
    const cells = Math.round((CALLED_SHIFT * scale * grid.rows) / 100);
    for (const place of places) {
      const ground = nearestHomeGround(
        grid,
        place,
        cells,
        (point) =>
          homeWalkDistance(homeType, place, point) <= CALLED_SHIFT && isFree(point),
      );
      if (ground) return ground;
    }
    const [first = me] = places;
    return (
      nearestHomeGround(grid, first, undefined, isFree) ??
      nearestHomeGround(grid, first, undefined, isInSight) ??
      first
    );
  };
  /** Use what the figure stands at: furniture first, then a pet. */
  const use = () => {
    if (!near) return;
    if (near.kind === "pet") stroke(near.id);
    else onUse(near.id);
  };
  useImperativeHandle(ref, () => ({
    walkTo,
    stop: () => dropRun(walker.current),
    use,
    visitPet,
    callPet: (id) => {
      const animal = animals.current.get(id);
      const pet = pets.find((pet) => pet.id === id);
      if (!animal || !pet) return;
      say(id, "!");
      // Already beside its owner, it answers on the spot.
      const isBesideMe =
        homeWalkDistance(homeType, animal.point, walker.current.point) <=
          getHomePetReach(heightOf(id)) &&
        !isPetPlaceTaken(pets, animals.current, pet, animal.point, homeType);
      const path = isBesideMe
        ? null
        : findHomeWay(grid, open, animal.point, placeBesideMe(pet));
      if (!path?.length) {
        stroke(id);
        return;
      }
      Object.assign(animal, {
        path,
        state: "called",
        until: performance.now() + 4000,
      });
    },
    greet: (id, isFed) => {
      const animal = animals.current.get(id);
      if (!animal) return;
      if (isFed) {
        say(id, "Yum!");
        stroke(id);
        return;
      }
      say(id, animal.state === "nap" ? "…?" : "!");
      Object.assign(animal, {
        state: "happy",
        path: [],
        until: performance.now() + 900,
      });
    },
    hold: (key, isDown, button) => {
      if (!isDown) {
        keys.current.delete(button);
        return;
      }
      keys.current.set(button, key);
      dropRun(walker.current);
    },
    release: () => keys.current.clear(),
    point: () => walker.current.point,
    depth: () => Number(figureRef.current?.style.zIndex),
  }));

  // The loop reads the latest scene without restarting for it.
  const latest = useRef({
    obstacles,
    spots,
    near,
    onNear,
    onWalk,
    pets,
    isAsleep,
    isPetsStill,
    watchedPetId,
    onWatch,
  });
  useEffect(() => {
    latest.current = {
      obstacles,
      spots,
      near,
      onNear,
      onWalk,
      pets,
      isAsleep,
      isPetsStill,
      watchedPetId,
      onWatch,
    };
  });

  // Changed furniture can stand where somebody stood.
  useEffect(() => {
    dropRun(walker.current);
    for (const figure of [walker.current, ...animals.current.values()])
      Object.assign(figure, {
        point:
          homeGroundBeside(grid, open, figure.point) ??
          nearestHomeGround(grid, figure.point) ??
          start,
        path: [],
      });
  }, [grid, open, start]);
  // Falling asleep puts the figure in bed, waking up beside it, and the view goes along.
  const wasAsleep = useRef(false);
  const lyingIn = useRef<string | null>(null);
  const glideUntil = useRef(0);
  const bedPlaces = JSON.stringify(beds);
  useEffect(() => {
    const me = walker.current;
    const beds: HomeBed[] = JSON.parse(bedPlaces);
    if (isAsleep) {
      const distance = (bed: HomeBed) =>
        distanceToRect(me.point, bed.rect, plan.aspectRatio);
      const wanted = lyingIn.current ?? usedBedRef.current;
      const bed =
        beds.find(({ id }) => id === wanted) ??
        beds.sort((a, b) => distance(a) - distance(b))[0];
      dropRun(me);
      // Without a bed the floor has to do.
      if (bed) me.point = footOf(bed);
      lyingIn.current = bed?.id ?? null;
      onLie(lyingIn.current);
    } else if (wasAsleep.current) {
      const bed = beds.find(({ id }) => id === lyingIn.current);
      const foot = bed ? footOf(bed) : me.point;
      const wanted = bed ? { x: foot.x, y: foot.y + 2 * scale } : foot;
      // The foot can be at the wall, the middle is always in the bed's own room.
      const beside = bed ? homeRectCenter(bed.rect) : foot;
      me.point =
        homeGroundBeside(grid, open, beside, wanted) ??
        nearestHomeGround(grid, wanted) ??
        start;
      lyingIn.current = null;
    }
    if (isAsleep !== wasAsleep.current) glideUntil.current = performance.now() + 900;
    wasAsleep.current = isAsleep;
  }, [isAsleep, bedPlaces, grid, open, start, scale, plan, usedBedRef, onLie]);

  useEffect(() => {
    if (isStopped) return;
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let previous = performance.now();
    const layerAt = (point: HomePoint) => Math.round(point.y * unit * 10) + 3;
    const place = (element: HTMLElement, point: HomePoint, lift = 0) =>
      draw(element, {
        left: `${point.x * unit}%`,
        top: `${point.y * unit}%`,
        zIndex: String(layerAt(point) + lift),
      });
    const walls = plan.foreground.map(({ polygon, depth }) => {
      const left = Math.min(...polygon.map(([x]) => x));
      const right = Math.max(...polygon.map(([x]) => x));
      return { x: left, width: right - left, layer: Math.round(depth * unit * 10) };
    });
    /** How far the watched pet rises over the pets before it, still behind what hides both. */
    const liftOver = (watched: HomePet, { point }: HomeAnimal) => {
      const { obstacles, pets } = latest.current;
      const own = layerAt(point);
      const height = getHomePetHeight(watched.species) * scale;
      const reach = height / plan.aspectRatio / 2;
      const over = pets.flatMap((pet) => {
        const other = pet === watched ? null : animals.current.get(pet.id)?.point;
        const size = getHomePetHeight(pet.species) * scale;
        return other &&
          Math.abs(other.x - point.x) < reach + size / plan.aspectRatio / 2 &&
          other.y - point.y < size
          ? [layerAt(other) + 1]
          : [];
      });
      const before = [...obstacles, ...walls]
        .filter(({ x, width }) => x < point.x + reach && x + width > point.x - reach)
        .map(({ layer }) => layer - 1)
        .filter((layer) => layer >= own);
      return Math.min(Math.max(own, ...over), ...before) - own;
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const elapsed = (now - previous) / 1000;
      const delta = Math.min(0.05, elapsed);
      previous = now;
      const {
        spots,
        near,
        onNear,
        onWalk,
        pets,
        isAsleep,
        isPetsStill,
        watchedPetId,
        onWatch,
      } = latest.current;
      const me = walker.current;
      const before = me.point;
      if (!isAsleep) {
        const held = new Set(keys.current.values());
        const x = Number(held.has("right")) - Number(held.has("left"));
        const y = Number(held.has("down")) - Number(held.has("up"));
        if (x || y) {
          dropRun(me);
          const reach = (KEY_SPEED * scale * delta) / Math.hypot(x, y);
          const step = { x: (x * reach) / plan.aspectRatio, y: y * reach * 0.85 };
          // Keys lead into no piece, but out of the one a run was stopped in.
          const ground = isHomeGroundFree(grid, me.point) ? grid : open;
          // Slide along a wall instead of stopping at it.
          for (const next of [
            { x: me.point.x + step.x, y: me.point.y + step.y },
            { x: me.point.x + step.x, y: me.point.y },
            { x: me.point.x, y: me.point.y + step.y },
          ])
            if (
              (next.x !== me.point.x || next.y !== me.point.y) &&
              isHomeGroundFree(ground, next) &&
              // A slow frame makes a step long enough to cross a thin piece.
              isHomeLineFree(ground, me.point, next)
            ) {
              me.point = next;
              break;
            }
          me.direction = characterFacing(x * 1.2, -y, me.direction);
        } else if (me.path.length) {
          const from = me.point;
          // A run takes its promised time on a slow device too; a path cannot leave the floor.
          advanceOnHomePath(me, me.speed * Math.min(0.5, elapsed), homeType);
          me.direction = characterFacing(
            (me.point.x - from.x) * plan.aspectRatio,
            from.y - me.point.y,
            me.direction,
          );
          if (!me.path.length) {
            const { onArrive } = me;
            me.onArrive = null;
            me.onDropped = null;
            onArrive?.();
          }
        }
      }
      const isMoving = me.point !== before;
      if (isMoving || now < glideUntil.current) onWalk(me.point);
      if (figureRef.current) {
        place(figureRef.current, me.point, isAsleep ? 2 : 0);
        mark(figureRef.current, "asleep", String(isAsleep));
      }
      figureScene.current?.pose(
        isMoving && !motion?.matches,
        isAsleep ? 2 : me.direction,
      );

      for (const [index, pet] of pets.entries()) {
        const element = petRefs.current.get(pet.id);
        const body = bodyRefs.current.get(pet.id);
        if (!element || !body) continue;
        const isTaken = (point: HomePoint) =>
          isPetPlaceTaken(pets, animals.current, pet, point, homeType);
        let animal = animals.current.get(pet.id);
        if (!animal) {
          const offset = PET_STARTS[index % PET_STARTS.length]!;
          const wanted = {
            x: start.x + offset.x * scale,
            y: start.y + offset.y * scale,
          };
          animal = {
            point:
              nearestHomeGround(rest, wanted, undefined, (point) => !isTaken(point)) ??
              nearestHomeGround(rest, wanted) ??
              nearestHomeGround(grid, wanted) ??
              start,
            path: [],
            state: "stand",
            until: now + 800 + Math.random() * 3000,
            searchAfter: 0,
            speed: HOME_WALK_SPEED * (0.55 + Math.random() * 0.45),
            isFacingRight: Math.random() > 0.5,
            hop: 0,
          };
          animals.current.set(pet.id, animal);
        }
        const wasCalled = animal.state === "called";
        liveHomePet(animal, {
          now,
          delta,
          me: me.point,
          height: getHomePetHeight(pet.species),
          isActive: pet.isActive,
          isAsleep,
          isStill: isPetsStill || motion?.matches === true,
          isInstant: motion?.matches === true,
          grid,
          open,
          rest,
          isTaken,
          homeType,
        });
        if (wasCalled && animal.state === "happy")
          setStroked((old) => ({ id: pet.id, count: (old?.count ?? 0) + 1 }));
        if (pet.id === watchedPetId) onWatch(animal.point);
        place(
          element,
          animal.point,
          pet.id === watchedPetId ? liftOver(pet, animal) : 0,
        );
        const isHopping = !motion?.matches && animal.path.length > 0;
        animal.hop = isHopping ? animal.hop + delta * (6 + animal.speed / 3) : 0;
        const jump =
          !motion?.matches && animal.state === "happy"
            ? Math.abs(Math.sin(now / 130)) * 0.22
            : 0;
        const lift = isHopping ? Math.abs(Math.sin(animal.hop)) * 0.1 : jump;
        const isResting = animal.state === "sit" || animal.state === "nap";
        const breath = motion?.matches
          ? 0
          : Math.sin(now / (isResting ? 900 : 480) + index) * 0.012;
        const tilt = isHopping ? Math.sin(animal.hop) * 4 : 0;
        const turn = (pet.facing === "right") === animal.isFacingRight ? 1 : -1;
        const stretch = (animal.state === "nap" ? 0.72 : isResting ? 0.86 : 1) + breath;
        mark(element, "state", animal.state);
        // Everything in the pet inherits this one, so it is written only when it changes.
        draw(element, { "--pet-head": animal.isFacingRight ? "72%" : "28%" });
        draw(body, {
          transform: `translateY(${-lift * 100}%) rotate(${tilt}deg) scale(${turn}, ${stretch})`,
        });
      }

      // Keep the current prompt a little longer than it takes to earn it, so it never flickers.
      const reach = (spot: HomeSpot) =>
        distanceToRect(me.point, spot.rect, plan.aspectRatio) / scale -
        (near?.kind === "furniture" && near.id === spot.id ? 1.2 : 0);
      const spot = spots
        .map((spot) => ({ spot, reach: reach(spot) }))
        .filter(({ reach }) => reach < USE_REACH)
        .sort((a, b) => a.reach - b.reach)[0]?.spot;
      const petReach = (pet: HomePet) => {
        const animal = animals.current.get(pet.id);
        if (!animal) return Infinity;
        return (
          homeWalkDistance(homeType, animal.point, me.point) -
          getHomePetReach(getHomePetHeight(pet.species)) -
          (near?.id === pet.id ? 1.5 : 0)
        );
      };
      const pet =
        spot || isAsleep
          ? undefined
          : pets
              .map((pet) => ({ pet, reach: petReach(pet) }))
              .filter(({ reach }) => reach <= 0)
              .sort((a, b) => a.reach - b.reach)[0]?.pet;
      const next: HomeNear | null = spot
        ? { kind: "furniture", id: spot.id, label: spot.label }
        : pet
          ? { kind: "pet", id: pet.id, label: `Pet ${pet.name}` }
          : null;
      if (!isSameNear(next, near)) onNear(next);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [grid, open, rest, homeType, isStopped, plan, scale, figureScene, start, unit]);

  const size = (height: number, ratio: number) => ({
    height: `${height * scale * unit}%`,
    width: `${((height * scale * ratio) / plan.aspectRatio) * unit}%`,
  });
  return (
    <>
      <div
        ref={figureRef}
        role="img"
        aria-label={isAsleep ? "You, asleep" : "You"}
        className={cn("group pointer-events-none absolute", isAway && "invisible")}
        style={{ ...size(FIGURE_HEIGHT, 0.8), transform: "translate(-50%, -93%)" }}
      >
        <Shadow
          className={cn(
            "group-data-[asleep=true]:hidden",
            !isReady && !hasFigureError && "hidden",
          )}
        />
        <div
          ref={mountRef}
          className={cn(
            "absolute inset-0 transition-opacity duration-300",
            "group-data-[asleep=true]:translate-y-[18%] group-data-[asleep=true]:rotate-90",
            isReady ? "opacity-100" : "opacity-0",
          )}
        />
        {hasFigureError && (
          // Without its drawing the figure is a plain sign that moves like it.
          <UserRound
            aria-hidden
            className="absolute inset-x-[10%] bottom-[8%] h-auto w-[80%] rounded-full border-2 border-amber-200 bg-stone-900 [stroke-width:2.5] p-[8%] text-amber-50"
          />
        )}
      </div>
      {pets.map((pet) => (
        <button
          key={pet.id}
          ref={(element) => {
            if (element) petRefs.current.set(pet.id, element);
            else petRefs.current.delete(pet.id);
          }}
          type="button"
          tabIndex={-1}
          data-home-pet={pet.id}
          aria-label={`Pet ${pet.name}`}
          className={cn(
            "group absolute cursor-pointer transition-[filter] outline-none hover:brightness-115 hover:drop-shadow-[0_0_4px_#fde68a]",
            isAway && "invisible",
          )}
          style={{
            ...size(getHomePetHeight(pet.species), 1),
            transform: "translate(-50%, -90%)",
          }}
          onClick={(event) => onPressPet(pet.id, event)}
        >
          {/* The smallest pets stay as easy to hit with a finger as any button. */}
          <span
            aria-hidden
            className="absolute top-1/2 left-1/2 hidden h-[max(100%,calc(44px/var(--home-zoom)))] w-[max(100%,calc(44px/var(--home-zoom)))] -translate-x-1/2 -translate-y-1/2 pointer-coarse:block"
          />
          <Shadow />
          <span
            ref={(element) => {
              if (element) bodyRefs.current.set(pet.id, element);
              else bodyRefs.current.delete(pet.id);
            }}
            className="absolute inset-0 block origin-bottom"
          >
            {pet.image ? (
              <Image
                src={bunnyImageUrl(pet.image, 256)}
                alt=""
                fill
                unoptimized
                className="object-contain select-none"
                draggable={false}
              />
            ) : (
              <PawPrint className="h-full w-full p-[20%] text-white" aria-hidden />
            )}
          </span>
          {/* Over the head, at the size of a label however far the camera is. */}
          <span
            aria-hidden
            className="text-scaled-17/26 absolute bottom-[58%] left-[var(--pet-head,50%)] hidden items-end font-bold text-amber-50 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] group-data-[state=nap]:flex"
            style={{
              transform: `translateX(-50%) ${COUNTER_SCALE}`,
              transformOrigin: "50% 100%",
            }}
          >
            <HomeSleepLetters />
          </span>
          {saying?.id === pet.id && (
            <span
              key={saying.at}
              aria-hidden
              className="animate-in zoom-in-50 text-scaled-14/21 absolute bottom-[96%] left-1/2 z-10 block w-max rounded-[10px] bg-white px-[9px] py-[2px] font-bold text-stone-900 shadow-md duration-150 motion-reduce:animate-none"
              style={{
                transform: `translateX(-50%) ${COUNTER_SCALE}`,
                transformOrigin: "50% 100%",
              }}
            >
              {saying.text}
            </span>
          )}
          {stroked?.id === pet.id && (
            <span
              key={stroked.count}
              aria-hidden
              className="animate-out fade-out slide-out-to-top-8 fill-mode-forwards absolute bottom-[80%] left-1/2 duration-1000 motion-reduce:hidden"
            >
              <Heart
                className="h-5 w-5 fill-rose-500 text-rose-100 drop-shadow"
                style={{ transform: COUNTER_SCALE, transformOrigin: "bottom" }}
              />
            </span>
          )}
        </button>
      ))}
      {near && !isStopped && (!pointed || pointed.id === near.id) && (
        <NearTag
          near={near}
          hasKey
          follow={() => {
            // Above the head of whoever it is about, so it never hides a face.
            const animal = near.kind === "pet" ? pointOfPet(near.id) : undefined;
            const point = animal ?? walker.current.point;
            const lift = animal
              ? heightOf(near.id) * 0.95
              : isAsleep
                ? 5
                : FIGURE_HEIGHT * 0.92;
            return {
              left: `${point.x * unit}%`,
              top: `${(point.y - lift * scale) * unit}%`,
            };
          }}
        />
      )}
      {pointed && !isStopped && pointed.id !== near?.id && (
        <NearTag
          key={pointed.id}
          near={pointed}
          isRaised={spots.find(({ id }) => id === pointed.id)?.hasBubble}
          follow={() => {
            const spot = spots.find(({ id }) => id === pointed.id);
            const pet = pointOfPet(pointed.id) ?? start;
            const x = spot ? spot.rect.x + spot.rect.width / 2 : pet.x;
            const y = spot ? spot.art.y : pet.y - heightOf(pointed.id) * 0.95 * scale;
            return { left: `${x * unit}%`, top: `${y * unit}%` };
          }}
        />
      )}
    </>
  );
};

/** What the page can ask of the figures. */
export type HomeLifeControls = {
  /**
   * Walk to the free ground nearest to a point, through furniture only where no way leads
   * around it; `within` seconds however far it is.
   */
  walkTo: (
    target: HomePoint,
    options?: {
      within?: number;
      /** What the player goes to, and ends on the same side of every wall with. */
      beside?: HomePoint;
      onArrive?: () => void;
      /** Something else came first, so the player will not arrive. */
      onDropped?: () => void;
    },
  ) => void;
  /** Forget where the player was going. */
  stop: () => void;
  use: () => void;
  visitPet: (id: string) => void;
  callPet: (id: string) => void;
  /** Answer being picked: look up, or show that a meal was good. */
  greet: (id: string, isFed?: boolean) => void;
  hold: (key: HomeWalkKey, isDown: boolean, button: string) => void;
  release: () => void;
  point: () => HomePoint;
  /** The figure's place among what stands in the painting, as a z-index. */
  depth: () => number;
};
export type HomePet = {
  id: string;
  name: string;
  image: string | null;
  facing: AvatarFacing;
  /** Name of its species, which decides its size. */
  species?: string;
  isActive: boolean;
};
/** Ground that furniture covers, and its place among what stands in the painting, as a z-index. */
type HomeObstacle = HomeWalkRect & { layer: number };
/** A useful piece of furniture and what it is called. */
export type HomeSpot = HomeUsefulPiece & {
  id: string;
  label: string;
  name: string;
  /** A bubble above it says what waits there. */
  hasBubble?: boolean;
};
/** A piece to sleep in, by the ground it covers. */
type HomeBed = Pick<HomeSpot, "id" | "rect">;
export type HomeNear = { kind: "furniture" | "pet"; id: string; label: string };

type Walker = {
  point: HomePoint;
  path: HomePoint[];
  speed: number;
  direction: CharacterDirection;
  onArrive: (() => void) | null;
  onDropped: (() => void) | null;
};
/** Forget where somebody was going, and tell whoever sent them. */
const dropRun = (walker: Walker) => {
  const { onDropped } = walker;
  Object.assign(walker, { path: [], onArrive: null, onDropped: null });
  onDropped?.();
};

/** The key and name of what is in reach, kept at one size while the home is zoomed. */
const NearTag = ({
  near,
  hasKey = false,
  isRaised = false,
  follow,
}: {
  near: HomeNear;
  hasKey?: boolean;
  /** Leaves room for a bubble at the same place. */
  isRaised?: boolean;
  follow: () => { left: string; top: string };
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const followRef = useRef(follow);
  useEffect(() => {
    followRef.current = follow;
  });
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      if (ref.current) draw(ref.current, followRef.current());
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute z-[9000]">
      <div
        className={cn(
          "text-scaled-12/18 absolute bottom-0 left-0 flex w-max max-w-[60cqw] items-center gap-[6px] rounded-full bg-slate-950/85 py-[3px] pr-[10px] font-semibold text-white shadow-md",
          hasKey ? "pl-[4px] pointer-coarse:pl-[10px]" : "pl-[10px]",
        )}
        style={{
          transform: `translate(-50%, ${isRaised ? RAISED : "-4px"}) ${COUNTER_SCALE}`,
          transformOrigin: "50% 100%",
        }}
      >
        {hasKey && (
          <kbd className="text-scaled-12/18 flex min-h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-amber-200 font-sans font-bold text-slate-950 pointer-coarse:hidden">
            E
          </kbd>
        )}
        <span className="truncate">{near.label}</span>
      </div>
    </div>
  );
};

const Shadow = ({ className }: { className?: string }) => (
  <span
    aria-hidden
    className={cn(
      "absolute bottom-[4%] left-1/2 block h-[12%] w-[56%] -translate-x-1/2 rounded-[50%] bg-black/35 blur-[1px]",
      className,
    )}
  />
);

/**
 * Whether another pet is at a place, or on its way there: nearer than half the picture of the
 * larger one.
 */
const isPetPlaceTaken = (
  pets: HomePet[],
  animals: Map<string, HomeAnimal>,
  pet: HomePet,
  point: HomePoint,
  homeType: HomeType,
) =>
  pets.some((other) => {
    const animal = other.id === pet.id ? undefined : animals.get(other.id);
    const room =
      Math.max(getHomePetHeight(pet.species), getHomePetHeight(other.species)) / 2;
    return (
      !!animal &&
      homeWalkDistance(homeType, animal.path.at(-1) ?? animal.point, point) < room
    );
  });

/** What the frame loop last wrote to an element; styles read back come out rounded. */
const drawn = new WeakMap<HTMLElement, Map<string, string>>();
/** Write styles that changed since the last frame: each costs the browser work, the same or not. */
const draw = (element: HTMLElement, styles: Record<string, string>) => {
  const last = drawn.get(element) ?? new Map<string, string>();
  drawn.set(element, last);
  for (const [name, value] of Object.entries(styles)) {
    if (last.get(name) === value) continue;
    last.set(name, value);
    if (name.startsWith("--")) element.style.setProperty(name, value);
    else Object.assign(element.style, { [name]: value });
  }
};
const mark = (element: HTMLElement, name: string, value: string) => {
  if (element.dataset[name] !== value) element.dataset[name] = value;
};

const isSameNear = (a: HomeNear | null, b: HomeNear | null) =>
  a?.id === b?.id && a?.label === b?.label;

/** The renderer is loaded with the first figure. */
const createFigure = async (options: Parameters<typeof createHomeFigureScene>[0]) => {
  const { createHomeFigureScene } = await import("@/libs/rendering/scenes/homeFigure");
  return createHomeFigureScene(options);
};

/** Where somebody lies in a bed. */
const footOf = ({ rect }: HomeBed): HomePoint => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height,
});

/** Ground distance from a point to a footprint. */
const distanceToRect = (point: HomePoint, rect: HomeWalkRect, aspectRatio: number) =>
  Math.hypot(
    Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width) * aspectRatio,
    Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height),
  );

/** Undo the camera's zoom for labels inside the painting. */
export const COUNTER_SCALE = "scale(calc(1 / var(--home-zoom, 1)))";
/** Just above a `HomeFarmBubble`, which grows with the text. */
const RAISED = "calc(-1 * (8px + 32px * var(--font-scale, 1)) / var(--home-zoom, 1))";
/** Speeds and distances count in percent of the painting's height. */
const KEY_SPEED = 19;
const USE_REACH = 3.2;
const FIGURE_HEIGHT = 11;
/** From one pair of called pets to the next, so that each shows over the one before it. */
const CALLED_ROW = 5;
/**
 * How many steps from its place a called pet may stand: enough for the edge of a piece beside
 * the player not to send it rows away, and less than the smallest pet keeps from another, so
 * that nobody squeezes in beside a pet that stands at the place.
 */
const CALLED_SHIFT = 1.5;
const PET_STARTS = [
  { x: 4, y: 2 },
  { x: -5, y: -4 },
  { x: 7, y: -6 },
  { x: -9, y: 1 },
  { x: 2, y: -11 },
  { x: -3, y: -14 },
];
