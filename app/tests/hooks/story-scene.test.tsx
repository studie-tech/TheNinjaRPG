import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as client from "@/app/_trpc/client";
import {
  ARRIVAL_PUP_AI_ID,
  BLACKSTEEL_COURIER_AI_ID,
  BLACKSTEEL_DOUBLE_AI_ID,
  BLACKSTEEL_PROCTOR_AI_ID,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
} from "@/drizzle/constants";
import * as questFight from "@/hooks/useQuestFight";
import * as storyOffer from "@/hooks/useStoryOffer";
import { useStoryScene } from "@/hooks/useStoryScene";
import { anonymousSpriteAppearance } from "@/libs/characterSprites/appearance";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import type { SectorUser } from "@/libs/sector-map/world-types";
import {
  type StoryActorArt,
  storyActorKey,
  storyPlacementId,
} from "@/libs/storyActors";
import { spokenStepAtom, storyScenePlayingAtom } from "@/libs/storySceneState";
import {
  GENIN_QUEST_OBJECTIVES,
  TUTORIAL_AMBUSH_STEP_ID,
  TUTORIAL_CAPTURE_STEP_ID,
  TUTORIAL_WAKE_SECTOR,
} from "@/libs/tutorial";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import {
  ScreenDismissContext,
  type ScreenDismissGuard,
} from "@/screens/ScreenNavigationContext";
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
const scenery = {
  clearApproach: () => true,
  sceneryReady: async () => undefined,
  isTileCovered: () => false,
};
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
const stage = async (step = ambush, isWorldCentric = false) => {
  const view = renderHook(() =>
    useStoryScene({
      step,
      isWorldCentric,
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

it("keeps the elder speaking alongside the pup", async () => {
  const handoff = TUTORIAL_STEPS.find((step) => step.id === "bond-return-pup");
  if (!handoff?.worldVisit) throw new Error("Missing handoff");
  vi.spyOn(storyOffer, "useStoryOffer").mockReturnValue({
    questId: "sanctuary",
    isPending: false,
    claim: { claim: vi.fn(), label: "Claim" },
  });
  const view = await stage(
    {
      ...handoff,
      mapScene: {
        cast: handoff.worldVisit.cast,
        offers: "answer",
        says: handoff.worldVisit.says ?? "",
      },
    },
    true,
  );
  expect(view.result.current.closeUp).toMatchObject({
    key: storyActorKey("elder"),
    silent: false,
    company: [storyActorKey("pup"), storyActorKey("lemu")],
  });
  expect(castOf(view).map((actor) => actor.username)).toEqual([
    "Bondkeeper elder",
    "Frightened pup",
    "Lemu",
  ]);
});

it("keeps a building visit open while a story answer is pending", async () => {
  const step = TUTORIAL_STEPS.find((step) => step.id === "bond-return-pup");
  if (!step?.worldVisit) throw new Error("Missing handoff");
  const offer = {
    questId: "sanctuary",
    isPending: false,
    dialog: {
      id: "handoff",
      description: "Ready?",
      answers: [{ text: "Yes", choose: vi.fn() }],
    },
  };
  vi.spyOn(storyOffer, "useStoryOffer").mockReturnValue(offer);
  const guard = { current: null as ScreenDismissGuard | null };
  const scene = renderHook(
    () =>
      useStoryScene({
        ...atWake,
        step: {
          ...step,
          mapScene: { cast: step.worldVisit!.cast, offers: "answer", says: "Ready?" },
        },
        isWorldCentric: true,
      }),
    {
      wrapper: ({ children }) => (
        <ScreenDismissContext value={guard}>{children}</ScreenDismissContext>
      ),
    },
  );
  await act(async () => undefined);
  pass(2500);
  expect(scene.result.current.exchange).toBeTruthy();
  offer.isPending = true;
  scene.rerender();
  const close = vi.fn();
  guard.current!(close);
  expect(close).not.toHaveBeenCalled();
  act(() => scene.result.current.exchange?.onClose());
  expect(scene.result.current.exchange).toBeTruthy();
  offer.isPending = false;
  scene.rerender();
  expect(guard.current).toBeNull();
  act(() => scene.result.current.exchange?.onClose());
  expect(scene.result.current.exchange).toBeUndefined();
});

it("walks with Lemu and the rescued pup only in the world, without rebuilding the party each frame", () => {
  const step = TUTORIAL_STEPS.find((s) => s.id === "bond-travel-wake");
  const users: SectorUser[] = [];
  const view = renderHook(
    (world: boolean) =>
      useStoryScene({
        step,
        isWorldCentric: world,
        sector: map.sector,
        map,
        getPosition: () => ({ x: 12, y: 12 }),
        scenery,
        getNow: () => now,
        onCastChange: vi.fn(),
      }),
    { initialProps: true },
  );
  const party = view.result.current.withCast(users);
  expect(party.map((u) => [u.userId, u.npcWalk?.follow])).toEqual([
    ["story-lemu", 0],
    ["story-pup", 1],
  ]);
  expect(view.result.current.withCast(users)).toBe(party);
  view.rerender(false);
  expect(view.result.current.withCast(users)).toBe(users);
});

it("holds the welcome until the player chooses to walk and releases the camera for the route", async () => {
  const view = await stage(
    TUTORIAL_STEPS.find((step) => step.id === "arrival-welcome"),
    true,
  );
  const opening = view.result.current;
  expect(opening.framingWelcome).toBe(true);
  expect(opening.exchange).toBeUndefined();
  const shot = opening.closeUp;
  if (!shot || !("onFramed" in shot)) throw new Error("Missing opening camera");
  expect(shot.startInCloseUp).toBe(true);
  act(() => shot.onFramed());
  expect(view.result.current.framingWelcome).toBe(false);
  pass(20_000);
  const scene = view.result.current;
  expect(scene.closeUp?.key).toContain("story-lemu");
  expect(scene.lines).toEqual([]);
  expect(scene.follow).toBeUndefined();
  const startTile = castOf(view)[0]?.npcWalk?.tiles[0];
  const menu = render(<>{scene.exchange?.replies}</>);
  fireEvent.click(menu.getByRole("button", { name: "I’ll follow you" }));
  const trail = castOf(view)[0]?.npcWalk?.tiles;
  expect(trail?.[0]).toEqual(startTile);
  expect(trail?.length).toBeGreaterThan(1);
  expect(view.result.current.follow).toEqual(trail?.at(-1));
  const walk = castOf(view)[0]?.npcWalk;
  if (!walk) throw new Error("Missing walk");
  expect(walk.stepMs).toBeGreaterThan(1500);
  expect(view.result.current.guideArrivesAt).toBe(
    now + (walk.tiles.length - 1) * walk.stepMs,
  );
  pass(60_000);
  expect(view.result.current.walking).toBe("Follow Lemu");
  expect(view.result.current.exchange).toBeUndefined();
  expect(view.result.current.closeUp).toBeUndefined();
  expect(start).not.toHaveBeenCalled();
});

it("keeps the welcome playable if the speaker does not load", async () => {
  const step = TUTORIAL_STEPS.find((step) => step.id === "arrival-welcome");
  const view = await stage(step, true);
  pass(2500);
  expect(view.result.current.framingWelcome).toBe(false);
  expect(view.result.current.exchange?.name).toBe("Lemu");
  view.unmount();
  const management = await stage(step);
  expect(management.result.current.framingWelcome).toBe(false);
  expect(management.result.current.exchange?.name).toBe("Lemu");
  act(() => management.result.current.exchange?.onClose());
  expect(management.result.current.exchange).toBeUndefined();
  expect(management.result.current.follow).toBeUndefined();
  expect(management.result.current.lines[0]?.speaker).toBe("Lemu");
});

it("releases the camera for the XP lesson when the student answers Lemu", async () => {
  const step = TUTORIAL_STEPS.find((step) => step.id === "combat-assign-notice");
  if (!step) throw new Error("Missing lesson");
  const view = await stage({ ...step, mapScene: step.afterFight?.returnScene }, true);
  const exchange = view.result.current.exchange;
  if (!exchange) throw new Error("Missing debrief");
  expect(String(exchange.line)).toContain("held your ground");
  const menu = render(exchange.replies);
  fireEvent.click(menu.getByRole("button", { name: "Where do I start?" }));
  expect(view.result.current.exchange).toBeUndefined();
  expect(view.result.current.closeUp).toBeUndefined();
  expect(view.result.current.walking).toBeUndefined();
});

it("shows the double during the warning and waits for the player's challenge", async () => {
  const view = await stage(ambush, true);
  expect(view.result.current.showingChase).toBe(true);
  pass(20_000);
  expect(view.result.current.showingChase).toBe(false);
  expect(view.result.current.closeUp).toMatchObject({
    key: `npc:${doubleId}:0:0`,
    silent: true,
  });
  expect(start).not.toHaveBeenCalled();
  const menu = render(<>{view.result.current.exchange?.replies}</>);
  fireEvent.click(menu.getByRole("button", { name: "Attack smoke double" }));
  expect(start).toHaveBeenCalledTimes(1);
});

it("gives the double its attack control the moment it appears, while the hunter still flees", async () => {
  const view = await stage();
  expect(getDefaultStore().get(storyScenePlayingAtom)).toBe(true);
  expect(view.result.current.target).toBeNull();

  // Staging the model must not give the player an early attack.
  let elapsed = 0;
  while (!castOf(view).some((actor) => actor.userId === doubleId) && elapsed < 20_000) {
    expect(view.result.current.onStoryTap(doubleId)).toBeNull();
    pass(50);
    elapsed += 50;
  }
  const staged = castOf(view).find((actor) => actor.userId === doubleId)!;
  expect(staged.npcInteractionType).toBe("AMBIENT");
  expect(view.result.current.onStoryTap(doubleId)).toBeNull();
  const remaining = staged.npcWalk!.revealAt! - now;
  expect(remaining).toBeGreaterThan(0);
  pass(remaining + 50);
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
      isWorldCentric: true,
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
  expect(view.result.current.closeUp?.key).toContain("story-pup");
  const menu = render(<>{view.result.current.exchange?.replies}</>);
  fireEvent.click(menu.getByRole("button", { name: "I’ll reach the pup" }));
  expect(view.result.current.walking).toBe("Reach the pup");
  expect(view.result.current.waypoint).toMatchObject({
    kind: "actor",
    key: expect.stringContaining("story-pup"),
  });
  expect(view.result.current.cameraFocus).toEqual({
    kind: "tile",
    sector: 227,
    ...ridge,
  });
  x = 11;
  guided = false;
  view.rerender();
  expect(castOf(view)).toEqual(actors);
  expect(view.result.current.closeUp).toBeUndefined();
  expect(getDefaultStore().get(spokenStepAtom)).toBeNull();
  expect(start).not.toHaveBeenCalled();
});

const exam = { questId: TUTORIAL_GENIN_EXAM_QUEST_ID, isPending: false };
const proctor = storyPlacementId("proctor");
const wake = { ...map, sector: TUTORIAL_WAKE_SECTOR };
const atWake = {
  step: undefined,
  sector: wake.sector,
  map: wake,
  scenery,
  getPosition: () => ({ x: 13, y: 7 }),
  getNow: () => now,
  onCastChange: () => undefined,
};

it("clears the proctor's instruction for the walk to the exam marker", async () => {
  const marker = { x: 13, y: 8 };
  castArt = { [BLACKSTEEL_PROCTOR_AI_ID]: { avatar: "exam.webp" } };
  const view = renderHook(() =>
    useStoryScene({
      ...atWake,
      step: TUTORIAL_STEPS.find((step) => step.id === "exam-walk"),
      isWorldCentric: true,
      trials: { key: "wake", id: "exam-walk", examMarker: marker },
    }),
  );
  await act(async () => undefined);
  pass(2_000);
  const menu = render(<>{view.result.current.exchange?.replies}</>);
  fireEvent.click(menu.getByRole("button", { name: "I’m ready" }));
  expect(view.result.current.lines).toEqual([]);
  expect(view.result.current.walking).toBe("Step onto the exam marker");
  expect(view.result.current.waypoint).toEqual({
    kind: "tile",
    sector: wake.sector,
    ...marker,
  });
  expect(start).not.toHaveBeenCalled();
});

it("leaves the map open for preparation before a guided exam rematch", async () => {
  castArt = { [BLACKSTEEL_PROCTOR_AI_ID]: { avatar: "exam.webp" } };
  const id = "exam-proctor-retry";
  const view = renderHook(() =>
    useStoryScene({
      ...atWake,
      step: TUTORIAL_STEPS.find((step) => step.id === id),
      isWorldCentric: true,
      trials: { key: "wake", id },
    }),
  );
  await act(async () => undefined);
  const scene = view.result.current;
  expect(scene.exchange).toBeUndefined();
  expect(scene.cameraFocus).toBeUndefined();
  expect(scene.closeUp).toBeUndefined();
  const clone = storyPlacementId("clone");
  expect(scene.target).toEqual({ kind: "actor", key: `npc:${clone}:0:0` });
  expect(castOf(view).some((actor) => actor.userId === clone)).toBe(true);
  expect(start).not.toHaveBeenCalled();
  expect(scene.onStoryTap(clone)?.attacked?.userId).toBe(clone);
  expect(start).toHaveBeenCalledTimes(1);
});

it("keeps the first test automatic and only lets the clone take a rematch", async () => {
  const marker = { x: 13, y: 8 };
  let retry = false;
  const view = renderHook(() =>
    useStoryScene({
      ...atWake,
      trials: retry
        ? { key: "wake", id: "exam-proctor-retry" }
        : { key: "wake", id: "exam-walk", examMarker: marker },
    }),
  );
  await act(async () => undefined);
  expect(castOf(view)).toEqual([]);
  expect(view.result.current.lines).toEqual([]);
  castArt = { [BLACKSTEEL_PROCTOR_AI_ID]: { avatar: "exam.webp" } };
  view.rerender();
  expect(castOf(view)[0]?.npcWalk?.tiles[0]).not.toEqual(marker);
  expect(view.result.current.onStoryTap(proctor)).toEqual({ walkTo: marker });
  expect(view.result.current.closeUp).toBeUndefined();
  retry = true;
  view.rerender();
  expect(questFight.useQuestFight).toHaveBeenLastCalledWith({
    questId: exam.questId,
    battleId: GENIN_QUEST_OBJECTIVES.proctor,
  });
  const clone = storyPlacementId("clone");
  expect(
    castOf(view)
      .filter((a) => a.npcInteractionType === "HOSTILE")
      .map((a) => a.userId),
  ).toEqual([clone]);
  expect(view.result.current.onStoryTap(proctor)).toBeNull();
  expect(start).not.toHaveBeenCalled();
  expect(view.result.current.onStoryTap(clone)?.attacked?.userId).toBe(clone);
  expect(start).toHaveBeenCalledTimes(1);
});

it("keeps the proctor through a free choice and cancels taps when the conversation changes", async () => {
  castArt = { [BLACKSTEEL_PROCTOR_AI_ID]: { avatar: "exam.webp" } };
  const checkRewards = vi.fn();
  const villageChoice = {
    options: [{ text: "Akikaze", nextObjectiveId: GENIN_QUEST_OBJECTIVES.join[0] }],
    checkRewards,
  };
  const question = vi.spyOn(storyOffer, "useStoryOffer");
  const talk = (id: string) =>
    question.mockReturnValue({
      ...exam,
      dialog: {
        id,
        description: "Welcome.",
        answers: [],
        villageChoice: id === GENIN_QUEST_OBJECTIVES.choose ? villageChoice : undefined,
      },
    });
  let id = "exam-tour";
  talk(GENIN_QUEST_OBJECTIVES.tour);
  const view = renderHook(() =>
    useStoryScene({ ...atWake, trials: { key: "wake", id } }),
  );
  await act(async () => undefined);
  const walk = castOf(view)[0]?.npcWalk;
  expect(view.result.current.dialogId).toBe(GENIN_QUEST_OBJECTIVES.tour);
  id = "exam-choose";
  talk(GENIN_QUEST_OBJECTIVES.choose);
  view.rerender();
  expect(castOf(view)[0]?.npcWalk).toBe(walk);
  expect(view.result.current.villageChooser?.options).toBe(villageChoice.options);
  act(() => view.result.current.villageChooser?.onHide());
  expect(view.result.current.villageChooser).toBeUndefined();
  view.result.current.onStoryTap(proctor);
  pass(110);
  expect(view.result.current.villageChooser?.options).toBe(villageChoice.options);
  expect(view.result.current.exchange).toBeUndefined();
  view.result.current.onStoryTap(proctor);
  id = "exam-joined";
  talk(GENIN_QUEST_OBJECTIVES.join[0]);
  view.rerender();
  pass(110);
  expect(castOf(view)[0]?.npcWalk).toBe(walk);
  expect(view.result.current.villageChooser).toBeUndefined();
  expect(checkRewards).not.toHaveBeenCalled();
  expect(getDefaultStore().get(spokenStepAtom)).toBeNull();
});

it("guides the last walk to the village hall and clears the marker on arrival", () => {
  const marker = { x: 16, y: 12 };
  const id = "exam-report";
  const { result, rerender } = renderHook(
    (atReport: boolean) =>
      useStoryScene({
        ...atWake,
        step: TUTORIAL_STEPS.find((step) => step.id === id),
        trials: {
          key: "home",
          id,
          report: { id: GENIN_QUEST_OBJECTIVES.report[0], marker },
        },
        isWorldCentric: true,
        atReport,
      }),
    { initialProps: false },
  );
  expect(result.current.waypoint).toEqual({
    kind: "tile",
    sector: wake.sector,
    ...marker,
  });
  expect(result.current.walking).toBe("Report to the Mission Hall");
  rerender(true);
  expect(result.current.walking).toBeUndefined();
});

it("projects only the guided officer, then reuses the village resident for the same claim", async () => {
  const report = { id: GENIN_QUEST_OBJECTIVES.report[0], marker: { x: 16, y: 12 } };
  const home = sectorMap(26, 26, undefined, {
    sector: 724,
    anchors: [
      {
        key: "hall.dispatch",
        x: 17,
        y: 13,
        post: {
          side: 1,
          resident: { ...dutyOfficer, name: "Captain Kaede", isDutyOfficer: true },
        },
      },
    ],
  });
  const claim = vi.fn();
  let id = "exam-report";
  let guided = true;
  const visit = renderHook(() =>
    useStoryScene({
      ...atWake,
      map: home,
      sector: home.sector,
      getPosition: () => report.marker,
      trials: id ? { key: "home", id, report } : undefined,
      atReport: id === "exam-claim",
      step: guided ? TUTORIAL_STEPS.find((step) => step.id === id) : undefined,
    }),
  );
  const role = "post:hall.dispatch";
  const placement = storyPlacementId(role);
  expect(castOf(visit).map((actor) => actor.userId)).toEqual([placement]);
  expect(visit.result.current.onStoryTap(placement)).toEqual({ walkTo: report.marker });
  expect(visit.result.current.lines).toEqual([]);
  id = "exam-claim";
  vi.spyOn(storyOffer, "useStoryOffer").mockReturnValue({
    ...exam,
    claim: { claim, label: "Claim Genin rank" },
  });
  visit.rerender();
  await act(async () => undefined);
  expect(visit.result.current.lines).toHaveLength(1);
  expect(visit.result.current.lines[0]).toMatchObject({
    speaker: "Captain Kaede",
    anchor: { kind: "actor", key: storyActorKey(role) },
  });
  expect(visit.result.current.lines[0]?.footer).toBeTruthy();
  expect(castOf(visit).map((actor) => actor.userId)).toEqual([placement]);
  expect(getDefaultStore().get(spokenStepAtom)).toEqual({
    stepId: id,
    words: "lesson",
  });
  guided = false;
  visit.rerender();
  expect(castOf(visit)).toEqual([]);
  expect(getDefaultStore().get(spokenStepAtom)).toBeNull();
  pass(4000);
  expect(visit.result.current.closeUp).toBeUndefined();
  act(() => {
    visit.result.current.onStoryTap(placement);
  });
  expect(visit.result.current.closeUp?.key).toBe(storyActorKey(role));
  expect(claim).not.toHaveBeenCalled();
  id = "";
  visit.rerender();
  expect(visit.result.current.onStoryTap(placement)).toBeNull();
  expect(visit.result.current.lines).toEqual([]);
  expect(visit.result.current.closeUp).toBeUndefined();
});
