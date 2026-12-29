import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as client from "@/app/_trpc/client";
import {
  ARRIVAL_PUP_AI_ID,
  BLACKSTEEL_COURIER_AI_ID,
  BLACKSTEEL_DOUBLE_AI_ID,
} from "@/drizzle/constants";
import * as questFight from "@/hooks/useQuestFight";
import * as storyOffer from "@/hooks/useStoryOffer";
import {
  spokenStepAtom,
  storyScenePlayingAtom,
  useStoryScene,
} from "@/hooks/useStoryScene";
import { anonymousSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { type StoryActorArt, storyPlacementId } from "@/libs/storyActors";
import { TUTORIAL_AMBUSH_STEP_ID, TUTORIAL_CAPTURE_STEP_ID } from "@/libs/tutorial";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import { sectorMap } from "../setup/sectorMap";

const ambush = TUTORIAL_STEPS.find((step) => step.id === TUTORIAL_AMBUSH_STEP_ID);
const map = sectorMap(30, 30);
const art = Object.fromEntries(
  [ARRIVAL_PUP_AI_ID, BLACKSTEEL_COURIER_AI_ID, BLACKSTEEL_DOUBLE_AI_ID].map((id) => [
    id,
    { avatar: `${id}.webp` },
  ]),
);
let castArt: Record<string, StoryActorArt>;
const scenery = { sceneryReady: async () => undefined, isTileCovered: () => false };
const start = vi.fn();
let now = 1_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  start.mockClear();
  castArt = art;
  Object.assign(vi.spyOn(client, "api" as never), {
    travel: {
      getStoryCast: { useQuery: () => ({ data: castArt, isPending: false }) },
    },
  });
  vi.spyOn(questFight, "useQuestFight").mockReturnValue({ isPending: false, start });
  vi.spyOn(storyOffer, "useStoryOffer").mockReturnValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The ambush staged around a player in the middle of an open map. */
const stage = async () => {
  const view = renderHook(() =>
    useStoryScene({
      step: ambush,
      sector: 301,
      map,
      getPosition: () => ({ x: 14, y: 14 }),
      scenery,
      getNow: () => now,
      onCastChange: () => undefined,
    }),
  );
  // The scenery reports ready on a later microtask.
  await act(async () => undefined);
  return view;
};

/** Moves the scene's clock and its timers on together. */
const pass = (ms: number) =>
  act(() => {
    now += ms;
    vi.advanceTimersByTime(ms);
  });

const doubleId = storyPlacementId("double");
const castOf = (view: Awaited<ReturnType<typeof stage>>) =>
  view.result.current.withCast([]);

it("gives the double its attack control the moment it appears, while the hunter still flees", async () => {
  const view = await stage();
  expect(getDefaultStore().get(storyScenePlayingAtom)).toBe(true);
  expect(view.result.current.target).toBeNull();

  // Find when the double steps out of the smoke.
  let elapsed = 0;
  while (!castOf(view).some((actor) => actor.userId === doubleId) && elapsed < 20_000) {
    expect(view.result.current.onStoryTap(doubleId)).toBeNull();
    pass(50);
    elapsed += 50;
  }
  pass(50);
  const cast = castOf(view);
  expect(cast.find((actor) => actor.userId === doubleId)?.npcInteractionType).toBe(
    "HOSTILE",
  );
  // The hunter is still on its way out, and the scene no longer holds the lesson back.
  expect(cast.map((actor) => actor.userId)).toContain(storyPlacementId("courier"));
  expect(getDefaultStore().get(storyScenePlayingAtom)).toBe(false);
  expect(view.result.current.target).toEqual({
    kind: "actor",
    key: `npc:${doubleId}:0:0`,
  });

  expect(view.result.current.cameraFocus).toEqual(
    view.result.current.target ?? undefined,
  );
  expect(view.result.current.onStoryTap(doubleId)?.attacked?.userId).toBe(doubleId);
  expect(start).toHaveBeenCalledTimes(1);
});

it("refreshes the on-map outfit without restarting a scene or replacing its players", async () => {
  const view = await stage();
  const players: SectorUser[] = [];
  const first = view.result.current.withCast(players);
  expect(view.result.current.withCast(players)).toBe(first);
  const spriteAppearance = anonymousSpriteAppearance();
  castArt = {
    ...art,
    [BLACKSTEEL_COURIER_AI_ID]: {
      avatar: `${BLACKSTEEL_COURIER_AI_ID}.webp`,
      spriteAppearance,
    },
  };
  view.rerender();
  const refreshed = view.result.current.withCast(players);
  const courier = refreshed.find(
    (actor) => actor.userId === storyPlacementId("courier"),
  );
  expect(courier?.spriteAppearance).toBe(spriteAppearance);
  expect(courier?.npcWalk).toBe(
    first.find((actor) => actor.userId === courier?.userId)?.npcWalk,
  );
  expect(view.result.current.withCast(players)).toBe(refreshed);
});

it("leaves every figure without a control until the double appears", async () => {
  const view = await stage();
  pass(1000);
  for (const actor of castOf(view)) expect(actor.npcInteractionType).toBe("AMBIENT");
  expect(view.result.current.onStoryTap(storyPlacementId("courier"))).toBeNull();
  expect(start).not.toHaveBeenCalled();
});

it("keeps the attack but releases the lesson when guidance stops during the chase", async () => {
  let guided = true;
  let active = true;
  const view = renderHook(() =>
    useStoryScene({
      step: guided ? ambush : undefined,
      trials: active ? { key: "attempt", id: TUTORIAL_AMBUSH_STEP_ID } : undefined,
      sector: 301,
      map,
      scenery,
      getPosition: () => ({ x: 14, y: 14 }),
      getNow: () => now,
      onCastChange: () => undefined,
    }),
  );
  await act(async () => undefined);
  pass(1100);
  guided = false;
  view.rerender();
  pass(6000);
  expect(start).not.toHaveBeenCalled();
  expect(view.result.current.target).toBeNull();
  expect(getDefaultStore().get(spokenStepAtom)).toBeNull();
  expect(view.result.current.closeUp?.key).toBe("npc:story-lemu:0:0");
  expect(view.result.current.cameraFocus).toBeUndefined();
  pass(3600);
  expect(view.result.current.closeUp).toBeUndefined();
  expect(view.result.current.lines.length).toBeGreaterThan(0);
  expect(view.result.current.cameraFocus).toBeUndefined();
  expect(castOf(view).some((actor) => actor.npcInteractionType === "HOSTILE")).toBe(
    true,
  );
  active = false;
  view.rerender();
  expect(view.result.current.onStoryTap(doubleId)).toBeNull();
  expect(view.result.current.lines).toEqual([]);
  expect(castOf(view)).toEqual([]);
  active = true;
  view.rerender();
  expect(castOf(view).map((actor) => actor.userId)).toEqual(["story-lemu", doubleId]);
  expect(view.result.current.onStoryTap(doubleId)?.attacked?.userId).toBe(doubleId);
  expect(start).toHaveBeenCalledTimes(1);
});

it("marks the live pup and directs both ridge taps to the walk", async () => {
  const ridge = { x: 9, y: 6 };
  let x = 14;
  let guided = true;
  const view = renderHook(() =>
    useStoryScene({
      step: guided
        ? TUTORIAL_STEPS.find((step) => step.id === TUTORIAL_CAPTURE_STEP_ID)
        : undefined,
      trials: { key: "attempt", id: TUTORIAL_CAPTURE_STEP_ID, ridge },
      sector: 227,
      map,
      scenery,
      getPosition: () => ({ x, y: 6 }),
      getNow: () => now,
      onCastChange: () => undefined,
    }),
  );
  await act(async () => undefined);
  const actors = castOf(view);
  expect(actors.map((actor) => actor.userId)).toEqual(["story-courier", "story-pup"]);
  expect(view.result.current.ridge).toEqual({ kind: "tile", sector: 227, ...ridge });
  expect(actors[1]?.npcWalk?.tiles[0]).toEqual(ridge);
  expect(actors[0]?.npcWalk?.tiles[0]?.x).not.toBe(ridge.x);
  for (const actor of actors) {
    expect(actor.npcInteractionType).toBe("AMBIENT");
    expect(view.result.current.onStoryTap(actor.userId)).toEqual({ walkTo: ridge });
  }
  x = 11;
  guided = false;
  view.rerender();
  expect(castOf(view)).toEqual(actors);
  expect(view.result.current.closeUp).toBeUndefined();
  expect(getDefaultStore().get(spokenStepAtom)).toBeNull();
  expect(start).not.toHaveBeenCalled();
});
