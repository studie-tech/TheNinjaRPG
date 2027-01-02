"use client";

import { useIsMutating } from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { atom, useAtomValue } from "jotai";
import { useEffect, useMemo, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { ToastAction } from "@/components/ui/toast";
import {
  BASIC_MOVE_AP_COST,
  TUTORIAL_ITEM_ID,
  TUTORIAL_JUTSU_ID,
  TUTORIAL_STEPS_FINGERPRINT,
} from "@/drizzle/constants";
import {
  actionPointsAfterAction,
  availableUserActions,
  calcActiveUser,
  getActionSelectionId,
} from "@/libs/combat/actions";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getDistanceToClosestEnemy } from "@/libs/combat/util";
import { showMutationToast } from "@/libs/toast";
import {
  getTutorialCatchUpStepIndex,
  getTutorialCombatCoaching,
  getTutorialCombatGuidance,
  getTutorialRewindStepIndex,
  getTutorialStartedStepIndex,
  getTutorialStepPath,
  hasStruckThisRound,
  playableLesson,
  TUTORIAL_ANY_PAGE,
  TUTORIAL_COMBAT_TILE_ID,
  TUTORIAL_FIGHT_CLAIM_ID,
  type TutorialCombatCoaching,
  type TutorialCombatGuidance,
  type TutorialCombatOption,
  type TutorialTrigger,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { TUTORIAL_STEPS, type TutorialStepConfig } from "@/libs/tutorialSteps";
import {
  getTutorialWay,
  isAwayFromSanctuary,
  type TutorialWay,
  WORLD_VILLAGE_ACTION,
} from "@/libs/tutorialWay";
import { useActiveLayout } from "@/utils/LayoutContext";
import { usePublicPathname } from "@/utils/routing";
import {
  combatActionIdAtom,
  combatHeldResultAtom,
  userBattleAtom,
  useUserDataSelector,
} from "@/utils/UserContext";

/** Steps the hands-on combat lesson replaces with live guidance once the fight is on. */
const GUIDED_COMBAT_STEP_IDS = ["combat-fight", "arena-fight", "mission-find-pup"];
/**
 * Guided fights that point out only their first strike and coach from there on: the player
 * has been shown a whole turn before.
 */
const COACHED_COMBAT_STEP_IDS = ["mission-find-pup"];
/**
 * Lessons that show the first fight before its guided turn. The battle is already live under
 * them, so a strike tapped there beyond its reach is answered too.
 */
const FIGHT_INTRO_STEP_IDS = ["combat-battlefield", "combat-turns"];
/** Title of a lost lesson's rematch, whose advice stays on screen beside the fight. */
export const TUTORIAL_REMATCH_TITLE = "Rematch";
const noBattleAtom = atom<ReturnedBattle | undefined>(undefined);
const noSelectedActionAtom = atom<string | undefined>(undefined);
const noHeldResultAtom = atom<number | undefined>(undefined);

/**
 * Hook to get the current tutorial step
 * @returns
 */
export const useTutorialStep = () => {
  // State
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
    timeDiff,
  } = useUserDataSelector((user) => ({
    userId: user.userId,
    tutorialOn: user.tutorialOn,
    tutorialStep: user.tutorialStep,
    status: user.status,
    battleId: user.battleId,
    sector: user.sector,
    villageName: user.village?.name,
    villageSector: user.village?.sector,
    hasUnassignedExperience: (user.earnedExperience ?? 0) > 0,
  }));
  const pathname = usePublicPathname();
  const isWorldCentric = useActiveLayout() === "sector";

  // Derived
  const savedStepNumber = userData?.tutorialStep || 0;
  // A step that ends where its control leads is behind the player as soon as they are
  // there, whichever way they came; saving that follows.
  const playable = (index: number) =>
    isWorldCentric && isTutorialActive(userData)
      ? playableLesson(TUTORIAL_STEPS, index)
      : index;
  const active = playable(savedStepNumber);
  const hasArrived =
    isTutorialActive(userData) &&
    !!TUTORIAL_STEPS[active]?.arrivesAt &&
    TUTORIAL_STEPS[active]?.arrivesAt === pathname;
  const stepNumber = hasArrived ? playable(active + 1) : active;
  // A switched-off tutorial has no current step. Callers use `currentStep` to
  // pin UI (hide training sections, pin shop rows, force quest tabs), so a
  // player who stopped the tutorial mid-way must not keep that UI forever.
  const staticStep = isTutorialActive(userData)
    ? TUTORIAL_STEPS[stepNumber]
    : undefined;
  const hasUnassignedExperience = !!userData?.hasUnassignedExperience;
  const userId = userData?.userId;
  const inBattle = userData?.status === "BATTLE";
  const isGuidedCombat =
    pathname === "/combat" &&
    !!staticStep &&
    GUIDED_COMBAT_STEP_IDS.includes(staticStep.id);
  const isFightIntro =
    pathname === "/combat" &&
    !!staticStep &&
    FIGHT_INTRO_STEP_IDS.includes(staticStep.id);
  // A lesson the player fights under by hand, guided or about to be.
  const followsFight = isGuidedCombat || isFightIntro;
  // A step past a fight, shown on /combat while the profile still says BATTLE: the fight
  // that moved the tutorial on has ended, or the player is in another one.
  const isAfterFight =
    pathname === "/combat" &&
    inBattle &&
    !!staticStep &&
    !staticStep.onCombatWin &&
    !staticStep.onCombatLoss;
  // Only a lesson of a fight, or one just past a fight, follows the battle; every other
  // caller reads constant atoms, so battle updates and action selection do not re-render it.
  const battle = useAtomValue(
    followsFight || isAfterFight ? userBattleAtom : noBattleAtom,
  );
  // The battle on the page is over for the player: its result is in, though the profile
  // may still say BATTLE.
  const hasLeftBattle =
    isAfterFight &&
    !!battle &&
    (!userData?.battleId || battle.id === userData.battleId) &&
    !!battle.usersState.find((u) => u.userId === userId)?.leftBattle;
  const selectedActionId = useAtomValue(
    followsFight ? combatActionIdAtom : noSelectedActionAtom,
  );
  // The field still replays the action that ended the battle, and its result, with the
  // way on, is not on screen yet.
  const isResultHeld =
    useAtomValue(
      pathname === "/combat" && staticStep ? combatHeldResultAtom : noHeldResultAtom,
    ) !== undefined;

  // Whose turn it is in the guided battle; a snapshot without an acting combatant
  // (between rounds) has no answer rather than breaking the battle page.
  const isPlayersTurn = (() => {
    if (!battle || !userId || !followsFight) return undefined;
    try {
      return calcActiveUser(battle, userId, timeDiff).actor.userId === userId;
    } catch {
      return undefined;
    }
  })();

  // The player's side of the guided battle while they fight it by hand.
  const self =
    battle && userId && followsFight
      ? battle.usersState.find((u) => u.userId === userId)
      : undefined;
  const isManual = !!self && !self.isAutoCombat;
  const actions =
    battle && userId && isManual ? availableUserActions(battle, userId) : [];
  const options: TutorialCombatOption[] =
    battle && self && isManual
      ? actions.map((action) => {
          const isRecharging =
            !!action.cooldown &&
            !!action.lastUsedRound &&
            battle.round - action.lastUsedRound < action.cooldown;
          return {
            id: action.id,
            name: action.name,
            type: action.type,
            range: action.range,
            isUsable:
              actionPointsAfterAction(self, battle, action).canAct && !isRecharging,
            isRecharging,
          };
        })
      : [];

  const distanceToEnemy =
    battle && userId && isManual && isPlayersTurn !== undefined
      ? getDistanceToClosestEnemy(battle, userId)
      : null;

  // The player's selected action, by its id among the options.
  const selectedId = actions.find(
    (action) => getActionSelectionId(action) === selectedActionId,
  )?.id;

  // Live guidance for the hands-on combat lesson
  const combatGuidance = (() => {
    if (!battle || !userId || !self || !staticStep || !isGuidedCombat) return undefined;
    if (self.isAutoCombat) return { kind: "auto" } as const;
    if (isPlayersTurn === undefined) return undefined;
    // Everyone acts once a round, so from round 2 the player has played a turn under
    // instruction; from then on, and in a fight that points out only its first strike once
    // that has landed, they choose and are only coached.
    if (
      battle.round > 1 ||
      (COACHED_COMBAT_STEP_IDS.includes(staticStep.id) &&
        hasStruckThisRound(actions, battle.round))
    ) {
      const coaching = getTutorialCombatCoaching({
        isPlayersTurn,
        distanceToEnemy,
        actionPoints: Math.floor(self.actionPoints),
        selectedActionId: selectedId,
        options,
      });
      if (coaching.kind === "coach") return coaching;
    }
    return {
      ...getTutorialCombatGuidance({
        isPlayersTurn,
        distanceToEnemy,
        selectedActionId: selectedId,
        options,
      }),
      distanceToEnemy,
      // Nothing done yet: the fight's opening words lead its first instruction.
      isOpening:
        battle.round === 1 &&
        !actions.some((action) => action.lastUsedRound === battle.round),
    };
  })();
  // Primitive fields, so the step below keeps its identity between renders
  // until the instruction itself changes.
  const guidanceKind =
    combatGuidance?.kind === "coach" ? undefined : combatGuidance?.kind;
  const guidanceActionId =
    combatGuidance && "actionId" in combatGuidance
      ? combatGuidance.actionId
      : undefined;
  const guidanceActionName =
    combatGuidance && combatGuidance.kind !== "coach" && "actionName" in combatGuidance
      ? combatGuidance.actionName
      : "";
  const guidanceReason =
    combatGuidance && "reason" in combatGuidance ? combatGuidance.reason : "attack";
  const guidanceDistance =
    combatGuidance && "distanceToEnemy" in combatGuidance
      ? combatGuidance.distanceToEnemy
      : null;
  const isGuidanceOpening =
    !!combatGuidance && "isOpening" in combatGuidance && combatGuidance.isOpening;
  // The coaching as one value, so the step below changes only when its words do.
  const coachingKey =
    combatGuidance?.kind === "coach" ? JSON.stringify(combatGuidance) : undefined;

  // On another page than the step's own, the lesson shows the way there. A fight keeps the
  // player until it ends, and the hospital has a lesson of its own.
  const isOnTheWay =
    !!staticStep &&
    staticStep.page !== TUTORIAL_ANY_PAGE &&
    getTutorialStepPath(staticStep.page) !== "/combat" &&
    pathname !== "/combat" &&
    userData?.status !== "BATTLE" &&
    userData?.status !== "HOSPITALIZED";
  const wayPage = isOnTheWay ? staticStep.page : undefined;
  const arrivesAt = staticStep?.arrivesAt;
  const sector = userData?.sector;
  const villageName = userData?.villageName;
  const villageSector = userData?.villageSector;
  const way = useMemo(
    () =>
      wayPage
        ? getTutorialWay({
            page: wayPage,
            isWorldCentric,
            arrivesAt,
            pathname,
            sector,
            village:
              villageName && villageSector !== undefined
                ? { name: villageName, sector: villageSector }
                : undefined,
            hasUnassignedExperience,
          })
        : undefined,
    [
      wayPage,
      isWorldCentric,
      arrivesAt,
      pathname,
      sector,
      villageName,
      villageSector,
      hasUnassignedExperience,
    ],
  );

  // The step to show, with the combat lesson's live instruction in place of a
  // static one while the player is fighting a guided battle.
  const currentStep = useMemo(() => {
    if (!staticStep) return staticStep;
    if (pathname !== "/combat") {
      const onMap =
        isWorldCentric && pathname === "/travel" && staticStep.afterFight?.returnScene;
      if (onMap)
        return {
          ...staticStep,
          ...(way && getWayStep(staticStep, way)),
          mapScene: onMap,
        };
      // Only a local village route can point to a physical entrance. Keep the
      // directory link usable on maps without a published, accessible door.
      const buildingRoute =
        isWorldCentric && way?.href === "/village"
          ? (staticStep.arrivesAt ?? getTutorialStepPath(staticStep.page))
          : undefined;
      if (buildingRoute && way && pathname === "/travel")
        return { ...getWayStep(staticStep, way), buildingRoute };
      // Every hosted page has a direct route back to the map, even with custom dock pins.
      if (
        isWorldCentric &&
        pathname !== "/travel" &&
        (buildingRoute || way?.href === "/travel" || staticStep.arrivesAt === "/travel")
      )
        return {
          ...(way ? getWayStep(staticStep, way) : staticStep),
          action: "Close this page to return to the map.",
          wayHref: "/travel",
          elementIds: ["tutorial-return-to-sector"],
          requiresGameMenu: false,
        };
      if (isWorldCentric && pathname === "/travel" && staticStep.trail)
        return {
          ...staticStep,
          title: staticStep.trail,
          description: "Follow the marker on foot. Your companions will keep up.",
          action: "Follow the marker on foot.",
          elementIds: [],
          elementActions: undefined,
          autoTravelLabel: undefined,
          revealId: undefined,
        };
      if (way) return getWayStep(staticStep, way);
      if (isWorldCentric && staticStep.worldVisit?.page === pathname)
        return {
          ...staticStep,
          mapScene: {
            // The instructor can debrief a returning player away from Wake.
            // Supporting residents stay at their own building.
            cast: isAwayFromSanctuary(staticStep.worldVisit.page, sector)
              ? staticStep.worldVisit.cast.slice(0, 1)
              : staticStep.worldVisit.cast,
            offers: "answer",
            says: staticStep.worldVisit.says ?? { from: "lesson" },
          },
        } satisfies TutorialStepConfig;
      if (isWorldCentric && staticStep.elementIds?.includes("tutorial-village"))
        return { ...staticStep, action: WORLD_VILLAGE_ACTION, requiresGameMenu: false };
      return staticStep;
    }
    const isBattleStep = !!staticStep.onCombatWin || !!staticStep.onCombatLoss;
    // After a guided fight the step has already moved on; point at the way back, with
    // the step's own words for what waits there. A reward the result screen hands out
    // itself is pointed at first, while it is there to claim.
    const { afterFight } = staticStep;
    const claimAction = afterFight?.claimAction;
    const battleOver: TutorialStepConfig = {
      id: staticStep.id,
      chapter: staticStep.chapter,
      title: afterFight ? staticStep.title : "Battle over",
      description:
        afterFight?.description ??
        "That's the fight done. Let's carry on where we left off.",
      // Until the result is on screen, the lesson tells of the fight and names no button.
      action: isResultHeld
        ? undefined
        : isWorldCentric && afterFight
          ? "Tap Close to return to the world."
          : (afterFight?.action ?? "Tap the highlighted button."),
      elementIds: isResultHeld
        ? []
        : claimAction
          ? [TUTORIAL_FIGHT_CLAIM_ID, "return"]
          : ["return"],
      elementActions:
        !isResultHeld && claimAction
          ? { [TUTORIAL_FIGHT_CLAIM_ID]: claimAction }
          : undefined,
      page: "/combat",
      onCombatWin: staticStep.onCombatWin,
      onCombatLoss: staticStep.onCombatLoss,
    };
    if (!isBattleStep) return inBattle && !hasLeftBattle ? staticStep : battleOver;
    if (!GUIDED_COMBAT_STEP_IDS.includes(staticStep.id)) {
      // A rematch started from another page keeps its lesson's advice on screen.
      if (inBattle && getTutorialStepPath(staticStep.page) !== "/combat") {
        return {
          ...staticStep,
          title: TUTORIAL_REMATCH_TITLE,
          action: "Win the fight.",
          elementIds: [],
          page: "/combat",
          advanceOn: undefined,
          showNextButton: false,
        };
      }
      // A rematch that was lost again stays on its lesson, whose page is elsewhere.
      return getTutorialStepPath(staticStep.page) === "/combat"
        ? staticStep
        : battleOver;
    }
    if (coachingKey) {
      return describeCoachedTurn(staticStep, JSON.parse(coachingKey) as FightCoaching);
    }
    // Until the battle shows whose turn it is (loading, or between rounds), a fight
    // begun from another page keeps its lesson here rather than pointing back there.
    if (!guidanceKind) {
      return staticStep.page === "/combat" || !inBattle
        ? staticStep
        : {
            ...staticStep,
            page: "/combat",
            action: undefined,
            elementIds: [],
            showNextButton: false,
          };
    }
    const guidance: TutorialCombatGuidance | { kind: "auto" } =
      guidanceKind === "auto" || guidanceKind === "wait" || !guidanceActionId
        ? { kind: guidanceKind === "auto" ? "auto" : "wait" }
        : {
            kind: guidanceKind,
            actionId: guidanceActionId,
            actionName: guidanceActionName,
            reason: guidanceReason,
          };
    return getGuidedCombatStep(
      staticStep,
      guidance,
      guidanceDistance,
      isGuidanceOpening,
    );
  }, [
    staticStep,
    isWorldCentric,
    sector,
    way,
    pathname,
    inBattle,
    hasLeftBattle,
    isResultHeld,
    guidanceKind,
    guidanceActionId,
    guidanceActionName,
    guidanceReason,
    guidanceDistance,
    isGuidanceOpening,
    coachingKey,
  ]);

  // Automatic advances and player actions share the same optimistic save and rollback.
  const stepOptions = {
    onMutate: async ({ step }) => {
      const previousStep = savedStepNumber;
      await updateUser({ tutorialStep: step });
      return { previousStep };
    },
    onSuccess: async (data, { step }, context) => {
      showTutorialSaveRefusal(data);
      const savedStep = data.success ? data.userPatch?.tutorialStep : undefined;
      if (savedStep === undefined) return;
      // Reapply a step displaced by a stale read. Rewriting an already confirmed
      // step would invalidate the profile revision of a pending level grant.
      await updateUser(
        (user) =>
          user.userId === userId &&
          user.tutorialStep !== savedStep &&
          (user.tutorialStep === context?.previousStep || user.tutorialStep === step)
            ? data.userPatch
            : undefined,
        // An unsettled profile may still return the previous step after this save.
        { refetch: prepareUserUpdate() === undefined },
      );
    },
    // Settled rather than onError, which would replace the shared transport-failure feedback.
    onSettled: async (data, error, _variables, context) => {
      if (
        context &&
        (error || !data?.success || data.userPatch?.tutorialStep === undefined)
      ) {
        await updateUser({ tutorialStep: context.previousStep });
      }
    },
  } satisfies Parameters<
    typeof api.profile.updateTutorialStep.useMutation<{ previousStep: number }>
  >[0];
  const {
    mutate: updateTutorialStep,
    mutateAsync: saveAutomaticStep,
    isPending: isSavingAutomatically,
    isError: automaticStepFailed,
    context: automaticStepContext,
  } = api.profile.updateTutorialStep.useMutation({
    ...stepOptions,
    meta: {
      handlesTransportError: true,
      // Capture the lesson before the optimistic update replaces it. Only a
      // completed level lesson offers Retry when the response is unreadable.
      handlesUnstructuredError: staticStep?.advanceOn === "levelUp",
    },
  });
  const { mutateAsync: saveTutorialStep, isPending } =
    api.profile.updateTutorialStep.useMutation(stepOptions);

  /**
   * Move to `forceStep`, or to the step after the current one. Saving the same
   * index twice is skipped, so two triggers firing for one action cannot move
   * the player on by two. The step changes on screen at once and is put back
   * if the server does not take it, so a tap on Next never sits unanswered.
   */
  const saveStep = async (nextStep: number, save = saveTutorialStep) => {
    if (isPending || isSavingAutomatically || nextStep === savedStepNumber) return;
    // A failed save is already rolled back by the mutation.
    await save({
      step: isWorldCentric ? playableLesson(TUTORIAL_STEPS, nextStep) : nextStep,
      fingerprint: TUTORIAL_STEPS_FINGERPRINT,
    }).catch(() => undefined);
  };

  const nextStepIndex = (forceStep?: string) => {
    const forcedIndex = TUTORIAL_STEPS.findIndex((step) => step.id === forceStep);
    return forceStep && forcedIndex > -1 ? forcedIndex : stepNumber + 1;
  };

  const advanceAutomatically = (forceStep?: string) => {
    void saveStep(nextStepIndex(forceStep), saveAutomaticStep);
  };

  const handleNextStepAsync = (forceStep?: string) =>
    saveStep(nextStepIndex(forceStep));

  const handleNextStep = (forceStep?: string) => {
    void handleNextStepAsync(forceStep);
  };

  /**
   * Report a game action. Only the step waiting for that action moves on, or the
   * Next-only steps in front of a step it begins, so an action reported twice, or
   * after the player already moved past the step, changes nothing.
   */
  const completeTutorialAction = async (trigger: TutorialTrigger) => {
    if (!staticStep) return;
    // A player who does what the next lesson asks while this one only waits for Next
    // (training a stat while Energy is still being explained) has done both; the next
    // lesson could not be repeated, since the action has already spent what it needs.
    const nextStep = TUTORIAL_STEPS[stepNumber + 1];
    if (
      !staticStep.advanceOn &&
      staticStep.showNextButton &&
      nextStep?.advanceOn === trigger
    ) {
      await saveStep(stepNumber + (nextStep.afterAction ? 1 : 2));
      return;
    }
    // A player who begins a lesson ahead while the ones in front of it only wait for Next
    // (fighting while the fight's introductions are on screen) goes straight to it.
    const startedIndex = getTutorialStartedStepIndex(
      TUTORIAL_STEPS,
      stepNumber,
      trigger,
    );
    if (startedIndex !== undefined) {
      await saveStep(startedIndex);
      return;
    }
    if (staticStep.advanceOn !== trigger) return;
    // A step with closing words shows them once game data proves the action, and moves
    // on from its own button.
    if (staticStep.afterAction) return;
    await saveStep(stepNumber + 1);
  };

  // Return
  return {
    stepNumber,
    /** The step to save on arriving where the last one led, if it is not saved yet. */
    arrivedStep: hasArrived ? stepNumber : undefined,
    /** The step itself, without the words a fight or the way to it puts in its place. */
    lessonStep: staticStep,
    waySector: way?.sector,
    currentStep,
    /** What a guided turn asks the player to tap on the battlefield, once they hold the action. */
    combatTarget:
      guidanceKind === "target" && guidanceActionId
        ? { actionId: guidanceActionId, reason: guidanceReason }
        : undefined,
    /**
     * The battle as a lesson of the fight reads it while the player fights it by hand: its
     * version, whose turn it is, what each of the player's actions can do now and which one
     * they hold. `isIntro` marks a lesson that shows the fight before its guided turn.
     */
    fightGuide:
      battle && isManual && isPlayersTurn !== undefined
        ? {
            version: battle.version,
            isPlayersTurn,
            distanceToEnemy,
            options,
            selectedActionId: selectedId,
            isIntro: isFightIntro,
          }
        : undefined,
    updateTutorialStep,
    advanceAutomatically,
    hasAutomaticStepError:
      automaticStepFailed && automaticStepContext?.previousStep === savedStepNumber,
    handleNextStep,
    handleNextStepAsync,
    completeTutorialAction,
  };
};

/** The XP form and both dock states can publish an optimistic lesson through separate observers. */
export const useIsTutorialStepSaving = () =>
  useIsMutating({ mutationKey: getMutationKey(api.profile.updateTutorialStep) }) > 0;

/**
 * Moves the tutorial to the first lesson that still has something to do once the
 * player's quest is past the current one (a player who came back after the trials
 * changed, or whose action landed while another tab was on an earlier step), or back
 * when they skipped past what the quest still needs. It runs whether or not the lesson
 * is on screen: a quest objective met with the lesson collapsed, such as reporting for
 * duty at home, moves the tutorial on at once, and the next lesson's scene and claim
 * wait on the map.
 */
export const useTutorialCatchUp = (
  user:
    | (NonNullable<Parameters<typeof getTutorialCatchUpStepIndex>[2]> & {
        tutorialOn?: boolean | null;
        tutorialStep?: number | null;
      })
    | null
    | undefined,
  stepNumber: number,
  updateTutorialStep: (input: { step: number; fingerprint: string }) => void,
) => {
  const catchUpIndex = isTutorialActive(user)
    ? (getTutorialCatchUpStepIndex(TUTORIAL_STEPS, stepNumber, user) ??
      getTutorialRewindStepIndex(TUTORIAL_STEPS, stepNumber, user))
    : undefined;
  const requestedRef = useRef("");
  useEffect(() => {
    if (catchUpIndex === undefined) return;
    const key = `${stepNumber}:${catchUpIndex}`;
    if (requestedRef.current === key) return;
    requestedRef.current = key;
    updateTutorialStep({ step: catchUpIndex, fingerprint: TUTORIAL_STEPS_FINGERPRINT });
  }, [catchUpIndex, stepNumber, updateTutorialStep]);
};

/**
 * Explain a step save the server refused. It only refuses a tab built with another lesson
 * order, which a reload onto the current build fixes.
 */
export const showTutorialSaveRefusal = (result: {
  success: boolean;
  message: string;
}) => {
  if (result.success) return;
  showMutationToast({
    ...result,
    action: (
      <ToastAction altText="Reload the page" onClick={() => window.location.reload()}>
        Reload
      </ToastAction>
    ),
  });
};

/** A step as it shows on the way to its page: where to go next, and nothing to do yet. */
const getWayStep = (
  step: TutorialStepConfig,
  way: TutorialWay,
): TutorialStepConfig => ({
  id: step.id,
  chapter: step.chapter,
  title: step.title,
  companions: step.companions,
  description: step.wayLead ?? way.lead,
  explainInWorld: step.explainInWorld && way.isInGameMenu && !!step.wayLead,
  action: way.action,
  elementIds: way.elementIds,
  page: TUTORIAL_ANY_PAGE,
  wayHref: way.href,
  autoTravelLabel: "Take me there",
  requiresGameMenu: way.isInGameMenu,
  gameMenuLead: typeof step.wayLead === "string" ? step.wayLead : way.lead,
});

/**
 * The combat lesson's live instruction, worded for what the player should do now. A fight
 * with opening words says them in place of its first instruction's explanation, until the
 * player does something: the action line names the control, and a phone keeps the
 * battlefield in view below a short lesson.
 */
const getGuidedCombatStep = (
  step: TutorialStepConfig,
  guidance: TutorialCombatGuidance | { kind: "auto" },
  distanceToEnemy: number | null,
  isOpening: boolean,
): TutorialStepConfig => {
  const guided = describeGuidedTurn(step, guidance, distanceToEnemy);
  if (!isOpening || !step.fightOpening || guidance.kind !== "select") return guided;
  return {
    ...guided,
    title: step.fightOpening.title,
    description: step.fightOpening.lead,
  };
};

/** The instruction for one moment of a guided turn. */
const describeGuidedTurn = (
  step: TutorialStepConfig,
  guidance: TutorialCombatGuidance | { kind: "auto" },
  distanceToEnemy: number | null,
): TutorialStepConfig => {
  // A move ends next to the opponent once only one tile separates them.
  const isOneTileAway = distanceToEnemy === 2;
  const base = {
    ...step,
    page: "/combat",
    showNextButton: false,
  };
  if (guidance.kind === "auto") {
    return {
      ...base,
      title: "Auto combat",
      description:
        "Your AI profile is fighting this battle for you. Tap Auto combat on the battlefield to take over and learn the controls.",
      elementIds: ["battle-ai-control", "tutorial-combat-field"],
    };
  }
  if (guidance.kind === "wait") {
    return {
      ...base,
      title: "Opponent's turn",
      description:
        "Your opponent is acting now. Watch the battlefield: your turn comes right after.",
      action: undefined,
      elementIds: ["tutorial-combat-action-timer"],
    };
  }
  const name = guidance.actionName;
  if (guidance.reason === "end") {
    return {
      ...base,
      title: "End your turn",
      description:
        "Nothing useful is left to do with the Action Points you have. Ending your turn refills them for the next round.",
      action: `Tap ${name} to end your turn.`,
      elementIds: [`tutorial-combat-action-${guidance.actionId}`],
    };
  }
  if (guidance.kind === "select") {
    if (guidance.reason === "move") {
      return {
        ...base,
        title: isOneTileAway ? "One more tile" : "Close the distance",
        description: isOneTileAway
          ? `One step puts you in reach. It costs ${BASIC_MOVE_AP_COST} Action Points (AP).`
          : `Your opponent is out of reach. Moving one tile costs ${BASIC_MOVE_AP_COST} AP.`,
        action:
          step.id === "combat-fight"
            ? `Select ${name} · ${BASIC_MOVE_AP_COST}\u00a0Action\u00a0Points\u00a0(AP)`
            : `Select ${name}.`,
        elementIds: [`tutorial-combat-action-${guidance.actionId}`],
      };
    }
    return {
      ...base,
      title: "In reach: attack!",
      description:
        guidance.actionId === "basicAttack"
          ? "Your opponent is within reach of a basic attack: 20 AP and a little stamina."
          : guidance.actionId === TUTORIAL_JUTSU_ID
            ? "Your opponent is in range of Sonic Slash. Jutsu hit harder than basic attacks but need a few rounds to recharge."
            : guidance.actionId === TUTORIAL_ITEM_ID
              ? "Your opponent is in throwing range. Each shuriken is used up when thrown."
              : `Your opponent is in range of ${name}.`,
      action: `Select ${name}.`,
      elementIds: [`tutorial-combat-action-${guidance.actionId}`],
    };
  }
  return {
    ...base,
    title:
      guidance.reason === "move"
        ? isOneTileAway
          ? "One more tile"
          : "Pick a tile"
        : "Pick your target",
    description:
      guidance.reason === "move"
        ? "A basic attack reaches an adjacent tile."
        : `${name} is ready. The gold outline marks your target.`,
    action:
      guidance.reason === "move"
        ? "Tap a highlighted tile next to your opponent."
        : guidance.actionId === TUTORIAL_JUTSU_ID
          ? "Sonic Slash reaches from here. Tap your opponent."
          : "Tap your opponent.",
    elementIds: [TUTORIAL_COMBAT_TILE_ID, "tutorial-combat-field"],
  };
};

/**
 * The combat lesson once the player has played a turn, or a fight's first strike, under
 * instruction: Lemu describes the situation and explains a choice that cannot work, and the
 * player picks every action. Phones show only the title and action during a fight, so each
 * action line carries the facts the player needs on its own.
 */
const describeCoachedTurn = (
  step: TutorialStepConfig,
  coaching: FightCoaching,
): TutorialStepConfig & { description: string } => {
  const { distanceToEnemy: distance, actionPoints, inReach } = coaching;
  const name = coaching.actionName ?? "";
  const base = {
    ...step,
    page: "/combat",
    showNextButton: false,
    // Nothing is spotlit: the whole battlefield and action bar are the player's to read.
    elementIds: [],
  };
  const away = `${distance} ${distance === 1 ? "tile" : "tiles"}`;
  switch (coaching.situation) {
    case "outOfReach":
      return {
        ...base,
        title: "Out of reach",
        description: `${name} reaches ${coaching.actionRange} ${coaching.actionRange === 1 ? "tile" : "tiles"}, but your opponent is ${away} away. Move closer first, or pick something with more range.`,
        action: `${name} reaches ${coaching.actionRange}; your opponent is ${away} away.`,
      };
    case "unavailable":
      return {
        ...base,
        title: "Not available",
        description: `${name} needs more Action Points than you have left (${actionPoints} AP), or it is still recharging from its last use. Its button tells you which.`,
        action: "Too few AP, or still recharging: pick another action.",
      };
    case "move":
      return {
        ...base,
        title: "Pick a tile",
        description: `Highlighted tiles are within reach, and each tile costs ${BASIC_MOVE_AP_COST} AP. You have ${actionPoints} AP left.`,
        action: `Tap a highlighted tile: ${BASIC_MOVE_AP_COST} AP each, ${actionPoints} AP left.`,
      };
    case "end":
      return {
        ...base,
        title: "End your turn",
        description:
          "Ending your turn hands it to your opponent and refills your Action Points for the next round.",
        action: "Tap End Turn to end the turn.",
      };
    case "endEarly":
      return {
        ...base,
        title: "Your call",
        description:
          inReach.length > 0
            ? `End Turn is selected, but you still have ${actionPoints} AP, and your opponent is ${away} away. In reach right now: ${inReach.join(", ")}.`
            : `End Turn is selected, but you still have ${actionPoints} AP. Your opponent is ${away} away, so you could still close the distance.`,
        action: `${actionPoints} AP left: choose an action, or tap End Turn to end early.`,
      };
    case "target":
      return {
        ...base,
        title: "Pick your target",
        description: `${name} reaches your opponent from here.`,
        action: "Tap your opponent.",
      };
    case "spent":
      return {
        ...base,
        title: "Turn spent",
        description: `With ${actionPoints} AP left there is nothing more you can do this turn.`,
        action: `${actionPoints} AP left: end your turn with End Turn.`,
      };
    default:
      return {
        ...base,
        title: "Your call",
        description:
          inReach.length > 0
            ? `You have ${actionPoints} AP, and your opponent is ${away} away. In reach right now: ${inReach.join(", ")}. Watch your chakra and stamina too: jutsu spend chakra, basic attacks stamina.`
            : `You have ${actionPoints} AP, and your opponent is ${away} away, out of reach of everything you have. Close the distance first.`,
        action:
          inReach.length === 1
            ? `${away} away · ${inReach[0]} is in reach.`
            : inReach.length > 1
              ? `${away} away · Choose an attack in range.`
              : `${away} away · Select Move to get closer.`,
      };
  }
};

/** The coaching for the player's turn. */
type FightCoaching = Extract<TutorialCombatCoaching, { kind: "coach" }>;
