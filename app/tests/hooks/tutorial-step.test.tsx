import { afterEach, beforeEach, describe, expect, it, mock, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import { TUTORIAL_ITEM_ID, TUTORIAL_STEPS_FINGERPRINT } from "@/drizzle/constants";
import type * as TutorialHooks from "@/hooks/tutorial";
import { getFightPointer } from "@/hooks/tutorialFightNudge";
import { getTutorialFightNudge, TUTORIAL_WAKE_SECTOR } from "@/libs/tutorial";
import type * as TutorialSteps from "@/libs/tutorialSteps";
import * as LayoutContext from "@/utils/LayoutContext";
import * as routing from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeCompleteBattle,
  makeWeapon,
} from "../setup/combat";
import { deferred } from "../setup/deferred";

// An assistant suite replaces these modules with one synthetic step, and Bun keeps
// module mocks across files. Query-suffixed imports load the real definitions again.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const steps = (await import(realStepsPath)) as typeof TutorialSteps;
mock.module("@/libs/tutorialSteps", () => steps);
const realTutorialPath = "../../src/hooks/tutorial.tsx?real";
const { useTutorialStep } = (await import(realTutorialPath)) as typeof TutorialHooks;
const { TUTORIAL_STEPS } = steps;

const store = getDefaultStore();
let tutorialStep = 0;
let pathname = "/profile";
let status = "AWAKE";
let place: Record<string, unknown> = {};
let updateUser = vi.fn();
let prepareProfile = vi.fn();
let push = vi.fn();
let replace = vi.fn();
let mutationOptions: StepMutationOptions | undefined;
let saveMutation = vi.fn(async (_variables: { step: number }) => ({}));

beforeEach(() => {
  tutorialStep = 0;
  pathname = "/profile";
  status = "AWAKE";
  place = { sector: 301, villageName: "Horizon", villageSector: 301 };
  updateUser = vi.fn();
  prepareProfile = vi.fn();
  push = vi.fn();
  replace = vi.fn();
  mutationOptions = undefined;
  saveMutation = vi.fn(async (_variables: { step: number }) => ({}));
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    () =>
      ({
        data: { userId: "u1", tutorialOn: true, tutorialStep, status, ...place },
        updateUser,
        prepareUserUpdate: prepareProfile,
        timeDiff: 0,
      }) as never,
  );
  vi.spyOn(routing, "usePublicPathname").mockImplementation(() => pathname);
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push, replace } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: {
      updateTutorialStep: {
        useMutation: (options: StepMutationOptions) => {
          mutationOptions = options;
          return { mutate: vi.fn(), mutateAsync: saveMutation, isPending: false };
        },
      },
    },
  });
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  act(() => {
    store.set(UserContext.userBattleAtom, undefined);
    store.set(UserContext.combatActionIdAtom, undefined);
    store.set(UserContext.combatHeldResultAtom, undefined);
  });
  vi.restoreAllMocks();
});

const renderCounted = () => {
  let renders = 0;
  renderHook(() => {
    renders += 1;
    return useTutorialStep();
  });
  return () => renders;
};

describe("useTutorialStep combat subscriptions", () => {
  it("keeps a fight begun on another page on the battle page while it loads", () => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "mission-find-pup");
    pathname = "/combat";
    status = "BATTLE";
    const { result } = renderHook(() => useTutorialStep());
    expect(TUTORIAL_STEPS[tutorialStep]?.page).toBe("/travel");
    expect(result.current.currentStep?.page).toBe("/combat");
    expect(result.current.currentStep?.elementIds).toEqual([]);
    expect(result.current.currentStep?.action).toBeUndefined();
  });

  it("points out the courier fight's first strike, then coaches the rest of the turn", () => {
    pathname = "/combat";
    status = "BATTLE";
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "mission-find-pup");
    const opening = TUTORIAL_STEPS[tutorialStep]!.fightOpening!;
    const showRound = (
      longitude: number,
      used: { id: string; lastUsedRound: number }[],
      actionPoints = 100,
    ) =>
      act(() =>
        store.set(
          UserContext.userBattleAtom,
          makeCompleteBattle({
            activeUserId: "u1",
            round: 1,
            roundStartAt: new Date(),
            usersState: [
              makeBattleUser("u1", {
                direction: "left",
                longitude,
                actionPoints,
                basicActions: used,
                rank: "STUDENT",
              }),
              makeBattleUser("enemy", { longitude: 2, direction: "right" }),
            ],
          }),
        ),
      );
    // The courier stands out of reach: the opening words lead the pointer at Move.
    showRound(0, []);
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.title).toBe(opening.title);
    expect(result.current.currentStep?.description).toBe(opening.lead);
    expect(result.current.currentStep?.action).toBe("Select Move.");
    expect(result.current.currentStep?.elementIds).toEqual([
      "tutorial-combat-action-move",
    ]);
    // A tap on the field before the action is answered instead of doing nothing.
    expect(
      getTutorialFightNudge({
        press: { kind: "field" },
        pointsAt: getFightPointer(result.current.currentStep?.elementIds),
        isPlayersTurn: true,
        distanceToEnemy: 2,
        options: [],
      }),
    ).toBe("Not the field yet.");
    // A walk is no strike: the lesson points at the attack now in reach.
    showRound(1, [{ id: "move", lastUsedRound: 1 }], 90);
    expect(result.current.currentStep?.title).toBe("In reach: attack!");
    expect(result.current.currentStep?.elementIds).toEqual([
      "tutorial-combat-action-basicAttack",
    ]);
    act(() => store.set(UserContext.combatActionIdAtom, "basicAttack"));
    expect(result.current.currentStep?.title).toBe("Pick your target");
    expect(result.current.combatTarget).toEqual({
      actionId: "basicAttack",
      reason: "attack",
    });
    // Once it lands, the player picks the rest of the turn under coaching.
    act(() => store.set(UserContext.combatActionIdAtom, undefined));
    showRound(
      1,
      [
        { id: "move", lastUsedRound: 1 },
        { id: "basicAttack", lastUsedRound: 1 },
      ],
      70,
    );
    expect(result.current.currentStep?.title).toBe("Your call");
    expect(result.current.currentStep?.action).toBe(
      "1 tile away · Basic Attack is in reach.",
    );
    expect(result.current.currentStep?.elementIds).toEqual([]);
    expect(result.current.combatTarget).toBeUndefined();
  });

  it("instructs the whole first round of the first fights, even after a strike", () => {
    pathname = "/combat";
    status = "BATTLE";
    const battle = makeCompleteBattle({
      activeUserId: "u1",
      round: 1,
      roundStartAt: new Date(),
      usersState: [
        makeBattleUser("u1", {
          direction: "left",
          longitude: 1,
          actionPoints: 80,
          basicActions: [{ id: "basicAttack", lastUsedRound: 1 }],
          rank: "STUDENT",
        }),
        makeBattleUser("enemy", { longitude: 2, direction: "right" }),
      ],
    });
    act(() => store.set(UserContext.userBattleAtom, battle));
    for (const id of ["combat-fight", "arena-fight"]) {
      tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      const { result, unmount } = renderHook(() => useTutorialStep());
      expect(result.current.currentStep?.elementIds).toEqual([
        "tutorial-combat-action-basicAttack",
      ]);
      unmount();
    }
  });

  it("points at the way back after a rematch that was lost again", () => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-rematch");
    pathname = "/combat";
    status = "BATTLE";
    expect(renderHook(() => useTutorialStep()).result.current.currentStep?.title).toBe(
      "Rematch",
    );
    status = "AWAKE";
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.title).toBe("Battle over");
    expect(result.current.currentStep?.elementIds).toEqual(["return"]);
    expect(result.current.currentStep?.isInScene).toBeUndefined();
  });

  it("ignores battle updates and action selection outside a guided combat lesson", () => {
    const renders = renderCounted();
    const before = renders();
    act(() => {
      store.set(UserContext.userBattleAtom, { id: "battle" } as never);
      store.set(UserContext.combatActionIdAtom, "attack");
    });
    expect(renders()).toBe(before);
  });

  it("ignores held-result updates on /combat once the tutorial has no active step", () => {
    tutorialStep = TUTORIAL_STEPS.length;
    pathname = "/combat";
    status = "BATTLE";
    const renders = renderCounted();
    const before = renders();
    act(() => {
      store.set(UserContext.combatHeldResultAtom, 7);
      store.set(UserContext.combatHeldResultAtom, undefined);
    });
    expect(renders()).toBe(before);
  });

  it("follows the battle during a guided combat lesson", () => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-fight");
    pathname = "/combat";
    const renders = renderCounted();
    const before = renders();
    act(() => store.set(UserContext.combatActionIdAtom, "attack"));
    expect(renders()).toBeGreaterThan(before);
  });

  it("guides an owned shuriken selection to its target while retaining catalog highlights", () => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-fight");
    pathname = "/combat";
    const battle = makeCompleteBattle({
      activeUserId: "u1",
      roundStartAt: new Date(),
      usersState: [
        makeBattleUser("u1", {
          direction: "left",
          longitude: 0,
          items: [
            makeBattleUserItem({ id: "owned-shuriken", itemId: TUTORIAL_ITEM_ID }),
          ],
        }),
        makeBattleUser("enemy", { longitude: 2, direction: "right" }),
      ],
      extraState: {
        items: {
          [TUTORIAL_ITEM_ID]: makeWeapon({
            id: TUTORIAL_ITEM_ID,
            name: "Shuriken",
            range: 3,
            battleUsageType: "BOTH",
          }),
        },
      },
    });
    act(() => store.set(UserContext.userBattleAtom, battle));
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.elementIds).toEqual([
      `tutorial-combat-action-${TUTORIAL_ITEM_ID}`,
    ]);
    act(() => store.set(UserContext.combatActionIdAtom, "owned-shuriken"));
    expect(result.current.currentStep?.title).toBe("Pick your target");
    expect(result.current.currentStep?.elementIds).toEqual([
      "tutorial-combat-tile",
      "tutorial-combat-field",
    ]);
  });
});

describe("useTutorialStep after a fight", () => {
  const examTour = () => TUTORIAL_STEPS.findIndex((step) => step.id === "exam-tour");
  const examBattle = (leftBattle: boolean) =>
    makeCompleteBattle({
      id: "exam",
      usersState: [
        makeBattleUser("u1", { leftBattle }),
        makeBattleUser("clone", { longitude: 2 }),
      ],
    });

  it("shows the fight's close as soon as the battle that moved the step on is over", () => {
    tutorialStep = examTour();
    pathname = "/combat";
    status = "BATTLE";
    act(() => store.set(UserContext.userBattleAtom, examBattle(true)));
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.title).toBe("Battle over");
    expect(result.current.currentStep?.page).toBe("/combat");
  });

  it("names the first win's reward and points at its claim on the result screen", () => {
    tutorialStep = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-claim-reward",
    );
    pathname = "/combat";
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.title).toBe(TUTORIAL_STEPS[tutorialStep]?.title);
    expect(result.current.currentStep?.description).toContain("<b>reward</b>");
    expect(result.current.currentStep?.action).toBe(
      "Continue to your logbook to claim it.",
    );
    // The result screen's own claim comes first; Continue is the way while it is not there.
    expect(result.current.currentStep?.elementIds).toEqual([
      "tutorial-fight-claim",
      "return",
    ]);
    expect(result.current.currentStep?.elementActions).toEqual({
      "tutorial-fight-claim": "Tap Claim to collect your reward.",
    });
    expect(result.current.currentStep?.page).toBe("/combat");
    // On the profile the lesson goes back to its own words and points at the Claim.
    pathname = "/profile";
    const profile = renderHook(() => useTutorialStep()).result.current.currentStep;
    expect(profile?.action).toBe("Tap Claim to collect your reward.");
    expect(profile?.elementIds?.[0]).toBe("tutorial-objective-claim");
  });

  it("keeps the first reward and its follow-up with Lemu on a world return", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    pathname = "/travel";
    for (const [id, offers] of [
      ["combat-claim-reward", "claim"],
      ["combat-assign-notice", "continue"],
    ]) {
      tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      const { result, unmount } = renderHook(() => useTutorialStep());
      const step = result.current.currentStep;
      expect(step?.mapScene).toMatchObject({ cast: ["lemu"], offers });
      expect(step?.advanceOn).toEqual(TUTORIAL_STEPS[tutorialStep]?.advanceOn);
      unmount();
    }
  });

  it("points at Close after claiming a world battle reward", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    tutorialStep = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-assign-notice",
    );
    pathname = "/combat";
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.action).toBe(
      "Tap Close to return to the world.",
    );
    expect(result.current.currentStep?.elementIds).toEqual(["return"]);
  });

  it("guides the player to Continue on the result screen after claiming the first win's reward", () => {
    tutorialStep = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-assign-notice",
    );
    pathname = "/combat";
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.title).toBe("Unassigned experience");
    expect(result.current.currentStep?.description).toBe(
      "Let’s use the experience you earned to improve your stats.",
    );
    expect(result.current.currentStep?.action).toBe("Tap Continue.");
    expect(result.current.currentStep?.elementIds).toEqual(["return"]);
    expect(result.current.currentStep?.elementActions).toBeUndefined();
    expect(result.current.currentStep?.page).toBe("/combat");
    // Off the result screen the step uses its own Assign XP copy.
    pathname = "/profile";
    const profile = renderHook(() => useTutorialStep()).result.current.currentStep;
    expect(profile?.action).toBe("Tap Assign XP.");
    expect(profile?.elementIds).toEqual(["tutorial-unassigned-stats"]);
  });

  it("clears game-menu and sidebar guidance on the result screen", () => {
    pathname = "/combat";
    for (const [id, title] of [
      ["combat-assign-notice", "Unassigned experience"],
      ["tools-assign", "Battle over"],
    ] as const) {
      tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      const { result, unmount } = renderHook(() => useTutorialStep());
      expect(result.current.currentStep?.title).toBe(title);
      expect(result.current.currentStep?.elementIds).toEqual(["return"]);
      expect(result.current.currentStep?.requiresGameMenu).toBeUndefined();
      expect(result.current.currentStep?.gameMenuLead).toBeUndefined();
      expect(result.current.currentStep?.gameMenuEntryPage).toBeUndefined();
      expect(result.current.currentStep?.onEntryPage).toBeUndefined();
      expect(result.current.currentStep?.sidebarDescription).toBeUndefined();
      unmount();
    }
  });

  it("names the first win's result buttons only once the result screen shows them", () => {
    tutorialStep = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-claim-reward",
    );
    pathname = "/combat";
    status = "BATTLE";
    act(() => store.set(UserContext.userBattleAtom, examBattle(true)));
    // The field still replays the winning blow; the result and its buttons wait.
    act(() => store.set(UserContext.combatHeldResultAtom, 7));
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.title).toBe(TUTORIAL_STEPS[tutorialStep]?.title);
    expect(result.current.currentStep?.description).toContain("<b>reward</b>");
    expect(result.current.currentStep?.action).toBeUndefined();
    expect(result.current.currentStep?.elementIds).toEqual([]);
    expect(result.current.currentStep?.elementActions).toBeUndefined();
    act(() => store.set(UserContext.combatHeldResultAtom, undefined));
    expect(result.current.currentStep?.action).toBe(
      "Continue to your logbook to claim it.",
    );
    expect(result.current.currentStep?.elementIds).toEqual([
      "tutorial-fight-claim",
      "return",
    ]);
    expect(result.current.currentStep?.elementActions).toEqual({
      "tutorial-fight-claim": "Tap Claim to collect your reward.",
    });
  });

  it("points at no missing button while any fight's result is held", () => {
    tutorialStep = examTour();
    pathname = "/combat";
    status = "BATTLE";
    act(() => {
      store.set(UserContext.userBattleAtom, examBattle(true));
      store.set(UserContext.combatHeldResultAtom, 3);
    });
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.title).toBe("Battle over");
    expect(result.current.currentStep?.action).toBeUndefined();
    expect(result.current.currentStep?.elementIds).toEqual([]);
    act(() => store.set(UserContext.combatHeldResultAtom, undefined));
    expect(result.current.currentStep?.action).toBe("Tap the highlighted button.");
    expect(result.current.currentStep?.elementIds).toEqual(["return"]);
  });

  it("keeps the step itself while the player is still in a fight", () => {
    tutorialStep = examTour();
    pathname = "/combat";
    status = "BATTLE";
    act(() => store.set(UserContext.userBattleAtom, examBattle(false)));
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep).toEqual(TUTORIAL_STEPS[tutorialStep]);
  });
});

describe("useTutorialStep combat coaching", () => {
  const coachedTurn = (actionPoints = 5, enemyLongitude = 2) => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-fight");
    pathname = "/combat";
    status = "BATTLE";
    const battle = makeCompleteBattle({
      activeUserId: "u1",
      round: 2,
      roundStartAt: new Date(),
      usersState: [
        // An unlisted loadout keeps the manual turn open, even when its AP is spent.
        {
          ...makeBattleUser("u1", {
            longitude: 0,
            actionPoints,
            direction: "left",
            rank: "STUDENT",
          }),
          items: undefined as never,
        },
        makeBattleUser("enemy", { longitude: enemyLongitude, direction: "right" }),
      ],
    });
    act(() => store.set(UserContext.userBattleAtom, battle));
    return renderHook(() => useTutorialStep()).result;
  };

  it("points to End Turn without assuming its configured hotkey", () => {
    const result = coachedTurn();
    expect(result.current.currentStep?.title).toBe("Turn spent");
    expect(result.current.currentStep?.action).toBe(
      "5 AP left: end your turn with End Turn.",
    );
  });

  it("keeps End Turn guidance on its button even with a retained wait selection", () => {
    const result = coachedTurn();
    act(() => store.set(UserContext.combatActionIdAtom, "wait"));
    expect(result.current.currentStep?.action).toContain("Tap End Turn");
    expect(result.current.currentStep?.action).not.toContain("yourself");
    expect(result.current.currentStep?.action).not.toContain("press W");
    expect(result.current.combatTarget).toBeUndefined();
  });

  it("leaves keyboard shortcuts out on touch screens", () => {
    const matchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: query === "(pointer: coarse)",
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    try {
      const result = coachedTurn();
      expect(result.current.currentStep?.title).toBe("Turn spent");
      expect(result.current.currentStep?.action).not.toContain("press W");
    } finally {
      if (matchMedia) Object.defineProperty(window, "matchMedia", matchMedia);
      else delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  it.each([
    [1, "1 tile away · Basic Attack is in reach."],
    [3, "3 tiles away · Select Move to get closer."],
  ] as const)(
    "gives a next action with the opponent %d tiles away",
    (distance, action) => {
      const result = coachedTurn(100, distance);
      expect(result.current.currentStep?.title).toBe("Your call");
      expect(result.current.currentStep?.action).toBe(action);
    },
  );
});

describe("useTutorialStep step saving", () => {
  const stepIndex = (id: string) => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === id);
    if (index === -1) throw new Error(`No tutorial step ${id}`);
    return index;
  };
  const saveStep = async (step: number) => {
    window.history.replaceState({}, "", pathname);
    renderHook(() => useTutorialStep());
    const options = mutationOptions;
    if (!options) throw new Error("The step mutation was not created");
    const context = await options.onMutate({ step });
    return { options, context };
  };

  it("changes the step at once and leaves the player on their page", async () => {
    tutorialStep = stepIndex("tools-itemshop-building");
    pathname = "/village";
    const next = tutorialStep + 1;
    const { context } = await saveStep(next);
    expect(updateUser).toHaveBeenCalledWith({ tutorialStep: next });
    expect(push).not.toHaveBeenCalled();
    expect(context.previousStep).toBe(tutorialStep);
  });

  const saveLevelLesson = async () => {
    tutorialStep = stepIndex("combat-assign-form");
    const step = stepIndex("combat-level-up");
    const profile = new QueryClient();
    const key = [["profile", "getUser"], { type: "query" }];
    profile.setQueryData(key, { userData: { userId: "u1", tutorialStep, level: 1 } });
    updateUser.mockImplementation(updateUserCache.bind(null, profile, key));
    prepareProfile.mockImplementation(() => prepareUserUpdate(profile, key));
    const { options, context } = await saveStep(step);
    const confirm = () =>
      options.onSuccess(
        { success: true, userPatch: { tutorialStep: step } },
        { step },
        context,
      );
    return { profile, key, step, confirm };
  };

  it("keeps a pending level grant's profile revision when the XP lesson is confirmed", async () => {
    const { profile, key, step, confirm } = await saveLevelLesson();
    const revision = prepareUserUpdate(profile, key);
    await confirm();
    expect(await updateUserCache(profile, key, { level: 2 }, { revision })).toBe(true);
    expect(profile.getQueryData(key)).toMatchObject({
      userData: { tutorialStep: step, level: 2 },
    });
    profile.clear();
  });

  it("keeps a confirmed lesson when an older profile read finishes after the save", async () => {
    const { profile, key, step, confirm } = await saveLevelLesson();
    const pending = deferred();
    const read = profile.prefetchQuery({
      queryKey: key,
      queryFn: async () => {
        await pending.promise;
        return { userData: { userId: "u1", tutorialStep, level: 1 } };
      },
    });
    await confirm();
    pending.resolve();
    await read;
    expect(profile.getQueryData(key)).toMatchObject({
      userData: { tutorialStep: step },
    });
    profile.clear();
  });

  it("restores a step displaced by a stale read but leaves a later lesson alone", async () => {
    for (const offset of [-1, 1]) {
      const { profile, key, step, confirm } = await saveLevelLesson();
      await updateUserCache(profile, key, { tutorialStep: step + offset });
      await confirm();
      expect(profile.getQueryData(key)).toMatchObject({
        userData: { tutorialStep: offset < 0 ? step : step + 1 },
      });
      profile.clear();
    }
  });

  it("puts the step back when the save fails, and keeps a confirmed one", async () => {
    tutorialStep = stepIndex("tools-itemshop-building");
    pathname = "/village";
    const { options, context } = await saveStep(tutorialStep + 1);
    updateUser.mockClear();
    await options.onSettled(
      undefined,
      new Error("offline"),
      { step: tutorialStep + 1 },
      context,
    );
    expect(updateUser).toHaveBeenCalledWith({ tutorialStep });
    updateUser.mockClear();
    await options.onSettled(
      { success: true, userPatch: { tutorialStep: tutorialStep + 1 } },
      null,
      { step: tutorialStep + 1 },
      context,
    );
    expect(updateUser).not.toHaveBeenCalled();
  });
});

describe("useTutorialStep on the way to a step's page", () => {
  const at = (id: string, path: string) => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === id);
    pathname = path;
    const { result, unmount } = renderHook(() => useTutorialStep());
    const { currentStep, stepNumber, arrivedStep, waySector } = result.current;
    unmount();
    return { currentStep, stepNumber, arrivedStep, waySector };
  };

  it.each(["academy-accept-trials", "mission-brief"])(
    "stages %s with Lemu only in the live Academy visit",
    (id) => {
      const page = at(id, "/academy").currentStep;
      expect(page?.mapScene).toBeUndefined();
      expect(page?.elementIds).toContain("tutorial-dialog-options");
      vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
      expect(at(id, "/village").currentStep?.mapScene).toBeUndefined();
      expect(at(id, "/academy").currentStep).toMatchObject({
        objectiveId: page?.objectiveId,
        advanceOn: "questDialog",
        mapScene: {
          cast: ["lemu"],
          offers: "answer",
          says: id === "mission-brief" ? { from: "lesson" } : expect.any(String),
        },
      });
    },
  );

  it("keeps all four XP checkpoints independent of the current layout and page", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    for (const id of [
      "combat-level-up",
      "tools-level-up",
      "mission-level-up",
      "genin-level-up",
    ]) {
      for (const page of ["/profile/experience", "/travel"]) {
        const lesson = at(id, page).currentStep;
        expect(lesson?.advanceOn).toBe("levelUp");
        expect(lesson?.page).toBe("*");
        expect(lesson?.elementIds ?? []).not.toContain("tutorial-level-up-experience");
      }
    }
    expect(push).not.toHaveBeenCalled();
  });

  it("teaches closing the hosted page to reach the sector", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    for (const id of ["mission-open-travel", "exam-walk"]) {
      expect(at(id, "/academy").currentStep).toMatchObject({
        elementIds: ["tutorial-return-to-sector"],
        requiresGameMenu: false,
      });
    }
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps the rescue on foot only in the world layout", () => {
    const ids = ["mission-travel-to-pup", "bond-travel-wake"];
    for (const id of ids)
      expect(at(id, "/travel").currentStep?.elementIds).toContain("tutorial-Global");
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    for (const id of ids) {
      const step = at(id, "/travel").currentStep;
      expect(step?.advanceOn).toBe("travelArrive");
      expect(step?.autoTravelLabel).toBeUndefined();
      expect(step?.companions).toContain("lemu");
      expect(step?.elementIds).toEqual([]);
    }
  });

  it("stages the sanctuary conversations around the companion picker only in World Centric", () => {
    place.sector = TUTORIAL_WAKE_SECTOR;
    expect(at("bond-return-pup", "/pets").currentStep?.mapScene).toBeUndefined();
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    expect(at("bond-return-pup", "/pets").currentStep?.mapScene?.cast).toEqual([
      "elder",
      "pup",
      "lemu",
    ]);
    expect(at("bond-adopt", "/pets").currentStep?.mapScene).toBeUndefined();
    expect(at("genin-debrief", "/pets").currentStep?.mapScene?.cast).toEqual([
      "lemu",
      "elder",
    ]);
    expect(at("genin-debrief", "/travel").currentStep?.mapScene).toBeUndefined();
  });

  it("guides a World Centric player on /pets back to Wake for the handoff while preserving debrief", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    const handoff = at("bond-return-pup", "/pets").currentStep;
    expect(handoff?.mapScene).toBeUndefined();
    expect(handoff?.advanceOn).toBeUndefined();
    expect(handoff?.elementIds).toEqual(["tutorial-return-to-sector"]);
    const trip = at("bond-return-pup", "/travel");
    expect(trip.waySector).toBe(TUTORIAL_WAKE_SECTOR);
    expect(trip.currentStep?.wayHref).toBe(`/travel?sector=${TUTORIAL_WAKE_SECTOR}`);
    expect(at("genin-debrief", "/pets").currentStep?.mapScene?.cast).toEqual(["lemu"]);
  });

  it("marks local doors in the world and keeps a directory fallback without opening them", () => {
    expect(
      at("academy-building", "/travel").currentStep?.buildingRoute,
    ).toBeUndefined();
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    for (const [id, route] of [
      ["academy-building", "/academy"],
      ["tools-training-building", "/traininggrounds"],
      ["tools-itemshop-building", "/itemshop"],
      ["arena-building", "/battlearena"],
      ["tools-ramen", "/ramenshop"],
      ["mission-brief", "/academy"],
    ] as const) {
      expect(at(id, "/profile").currentStep?.elementIds).toEqual([
        "tutorial-return-to-sector",
      ]);
      const approach = at(id, "/travel");
      expect(approach.currentStep?.walkLead).toBe(
        TUTORIAL_STEPS[approach.stepNumber]?.wayLead,
      );
      expect(approach.currentStep).toMatchObject({
        buildingRoute: route,
        requiresGameMenu: false,
        elementIds: ["tutorial-village"],
        wayHref: "/village",
      });
      expect(at(id, "/village").currentStep?.elementIds).toContain(
        `tutorial-${route.slice(1)}`,
      );
    }
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps indoor instructions out of the walk back to a resumed lesson", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    for (const id of [
      "tools-train-stat",
      "tools-queue-energy",
      "tools-train-jutsu",
      "tools-buy-shuriken",
      "arena-enter",
    ] as const) {
      const door = at(id, "/travel").currentStep;
      expect(door?.buildingRoute).toBeTruthy();
      expect(door?.walkLead).toBeUndefined();
    }
  });

  it("keeps the rescue party from shore to the sanctuary, even on a saved village step", () => {
    place.sector = TUTORIAL_WAKE_SECTOR;
    expect(at("bond-open-village", "/travel").currentStep?.arrivesAt).toBe("/village");
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    const shore = at("bond-open-village", "/travel");
    expect(shore.currentStep).toMatchObject({
      companions: ["lemu", "pup"],
      buildingRoute: "/pets",
    });
    const visit = at("bond-open-village", "/pets");
    expect(visit.arrivedStep).toBe(shore.stepNumber + 1);
    expect(visit.currentStep?.mapScene?.cast[0]).toBe("elder");
  });

  it("points at the next control and keeps the lesson's own words for its page", () => {
    const lesson = TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward")!;
    const way = at("combat-claim-reward", "/travel").currentStep;
    expect(way?.action).toBe("Tap Profile in the main menu.");
    expect(way?.elementIds).toEqual(["tutorial-profile"]);
    expect(way?.description).toBe(lesson.wayLead!);
    expect(way?.page).toBe("*");
    expect(way?.advanceOn).toBeUndefined();
    expect(at("combat-claim-reward", "/profile").currentStep).toEqual(lesson);
    expect(push).not.toHaveBeenCalled();
  });

  it("shows no way to a player held by a fight or the hospital", () => {
    const lesson = TUTORIAL_STEPS.find((step) => step.id === "academy-building")!;
    status = "BATTLE";
    expect(at("academy-building", "/travel").currentStep).toEqual(lesson);
    status = "HOSPITALIZED";
    expect(at("academy-building", "/hospital").currentStep).toEqual(lesson);
  });

  it("completes a step on reaching the page its control leads to, by any way", () => {
    const academy = TUTORIAL_STEPS.findIndex((step) => step.id === "academy-building");
    expect(at("academy-building", "/village").arrivedStep).toBeUndefined();
    const arrived = at("academy-building", "/academy");
    expect(arrived.arrivedStep).toBe(academy + 1);
    expect(arrived.stepNumber).toBe(academy + 1);
    expect(arrived.currentStep).toEqual(TUTORIAL_STEPS[academy + 1]!);
  });
});

describe("useTutorialStep actions done ahead of their lesson", () => {
  it("counts a stat trained while Energy is still explained as both lessons done", async () => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-energy");
    pathname = "/traininggrounds";
    window.history.replaceState({}, "", pathname);
    const { result } = renderHook(() => useTutorialStep());
    await act(() => result.current.completeTutorialAction("trainStats"));
    expect(saveMutation).toHaveBeenCalledWith({
      step: tutorialStep + 2,
      fingerprint: TUTORIAL_STEPS_FINGERPRINT,
    });
  });

  it("carries a player who acts in the first fight past its introductions to its guidance", async () => {
    const fight = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-fight");
    pathname = "/combat";
    status = "BATTLE";
    for (const id of ["combat-battlefield", "combat-turns"]) {
      saveMutation.mockClear();
      tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      const { result, unmount } = renderHook(() => useTutorialStep());
      await act(() => result.current.completeTutorialAction("combatAction"));
      expect(saveMutation).toHaveBeenCalledWith({
        step: fight,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      });
      unmount();
    }
    // Once the fight's lesson is on screen, acting in it is what it asks for.
    saveMutation.mockClear();
    tutorialStep = fight;
    const { result } = renderHook(() => useTutorialStep());
    await act(() => result.current.completeTutorialAction("combatAction"));
    expect(saveMutation).not.toHaveBeenCalled();
  });

  it("ignores an action no nearby lesson asks for", async () => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-energy");
    pathname = "/traininggrounds";
    window.history.replaceState({}, "", pathname);
    const { result } = renderHook(() => useTutorialStep());
    await act(() => result.current.completeTutorialAction("queueEnergy"));
    expect(saveMutation).not.toHaveBeenCalled();
  });
});

describe("useTutorialStep closing words", () => {
  it("keeps the dashboard step after the claim and saves it only on Finish", async () => {
    tutorialStep = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-dashboard");
    const { result } = renderHook(() => useTutorialStep());
    expect(result.current.currentStep?.advanceOn).toBe("claimStreak");
    await act(() => result.current.completeTutorialAction("claimStreak"));
    expect(saveMutation).not.toHaveBeenCalled();
    expect(result.current.currentStep?.id).toBe("exam-dashboard");
    await act(() => result.current.handleNextStepAsync());
    expect(saveMutation).toHaveBeenCalledWith({
      step: tutorialStep + 1,
      fingerprint: TUTORIAL_STEPS_FINGERPRINT,
    });
  });
});

type StepMutationContext = {
  previousStep: number;
  rollbackNavigation?: () => void;
};

type StepMutationOptions = {
  onMutate: (variables: { step: number }) => Promise<StepMutationContext>;
  onSuccess: (
    data: { success: boolean; userPatch: { tutorialStep: number } },
    variables: { step: number },
    context: StepMutationContext,
  ) => Promise<void>;
  onSettled: (
    data: { success: boolean; userPatch?: { tutorialStep: number } } | undefined,
    error: Error | null,
    variables: { step: number },
    context: StepMutationContext | undefined,
  ) => Promise<void>;
};
