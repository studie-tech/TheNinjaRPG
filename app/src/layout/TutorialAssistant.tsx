"use client";

import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ArrowRight,
  Gift,
  Loader2,
  MapPin,
  RotateCcw,
  Settings2,
  Sparkles,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/app/_trpc/client";
import { SIDEBAR_COLUMNS_SHOWN_QUERY } from "@/components/layout/shared/layoutUtils";
import { BOTTOM_NAV_INSET_VARIABLE } from "@/components/layout/shared/MobileGameNav";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SortableItem } from "@/components/ui/sortable-list";
import { SortableList } from "@/components/ui/sortable-list";
import type { QuestType } from "@/drizzle/constants";
import {
  IMG_URL_ASSISTANT,
  LEMU_SCENE_CHARACTER_IDS,
  MISSION_HALL_SOLO_QUEST_TYPES,
  OrderedQuestTypesInTutorial,
  PET_GENERATION_EXPECTED_MS,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_ITEM_ID,
  TUTORIAL_STARTER_QUEST_ID,
  TUTORIAL_STEPS_COUNT,
  TUTORIAL_STEPS_FINGERPRINT,
} from "@/drizzle/constants";
import type { UserQuest } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { useRetryQuestBattle } from "@/hooks/quest";
import {
  showTutorialSaveRefusal,
  TUTORIAL_REMATCH_TITLE,
  useIsTutorialStepSaving,
  useTutorialCatchUp,
  useTutorialStep,
} from "@/hooks/tutorial";
import { useTutorialFightNudge } from "@/hooks/tutorialFightNudge";
import { characterStorageKey } from "@/hooks/useActivityDock";
import { useQuestWalkPlacements } from "@/hooks/useQuestPlacements";
import { storyPointedIdAtom, useStoryGuidance } from "@/hooks/useStoryGuidance";
import { usePreloadedVillageChoices } from "@/hooks/villageChoice";
import { ActivityDock } from "@/layout/ActivityDock";
import { DialogueVoice } from "@/layout/DialogueVoice";
import { SETTINGS_HREF } from "@/layout/GameSettings";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import {
  EncounterTravelButton,
  OBJECTIVE_GRID,
  QuestObjectives,
  useCheckRewards,
} from "@/layout/Logbook";
import {
  getStoryInstructionHandler,
  StorySpotlight,
  useStoryDockCard,
} from "@/layout/StoryDock";
import {
  ExpressTrialsScreen,
  streakDaysAhead,
  TutorialScreen,
} from "@/layout/TutorialScreens";
import { CoachCard, type WorldLessonCue } from "@/layout/tutorial/CoachCard";
import { DockHighlight } from "@/layout/tutorial/DockHighlight";
import {
  type GuidedLessonMark,
  type GuidedLessonStep,
  guidedLessonAtom,
} from "@/layout/tutorial/guidedLesson";
import {
  clipToHostedPage,
  focusSpotlightControl,
  getDodgedPanelTop,
  getFirstUsableHighlightElement,
  getPanelPlaceOverDialog,
  getSpotlightAlignment,
  getSpotlightPanel,
  getSpotlightPin,
  getSpotlightScene,
  getSpotlightShape,
  getUsableHighlightElement,
  HOSTED_PAGE_SELECTOR,
  isHighlightElementCovered,
  isSameBox,
  isSameOptionalBox,
  isUnderModal,
  Spotlight,
  type SpotlightBox,
  type SpotlightMark,
  SpotlightMarks,
  type SpotlightShape,
  trackLayout,
} from "@/layout/tutorial/Spotlight";
import { ExamVillageButton, ExamVillageChooser } from "@/layout/VillageChooser";
import { collapsedLessonWordsAtom } from "@/libs/activityDock";
import { revealBattleAction } from "@/libs/combat/actionGrid";
import { confirmedTravelHrefAtom } from "@/libs/confirmedTravel";
import { isBrowserAuthPath } from "@/libs/native/deepLink";
import {
  canRetryQuestBattle,
  dialogChoiceContentId,
  getActiveObjective,
  getQuestClaim,
  isQuestComplete,
} from "@/libs/objectives";
import { levelUpBlockMessage } from "@/libs/profile";
import { encounterJourney, getVillageEncounter } from "@/libs/quest/encounter";
import { missionEncounterAtom } from "@/libs/quest/missionEncounter";
import { sceneCharactersAtom } from "@/libs/questScene";
import { getEnergyQueue } from "@/libs/queue";
import { glideScrollBy, type ScrollGlide } from "@/libs/scrollGlide";
import { cn } from "@/libs/shadui";
import { getChapterForQuest, getNavigationLevel } from "@/libs/storyGuidance";
import { getStoryGuides } from "@/libs/storyObjectiveGuide";
import {
  OPENING_KINDS,
  spokenStepAtom,
  storyScenePlayingAtom,
  villageChoiceHiddenAtom,
} from "@/libs/storySceneState";
import { showRetryToast } from "@/libs/toast";
import {
  COLLAPSED_TARGET_ACTIONS,
  canPositionTutorialHighlight,
  GENIN_QUEST_OBJECTIVES,
  getHighlightScrollDirection,
  getTutorialChapterProgress,
  getTutorialStrandedBattleStepId,
  getTutorialTopicsAhead,
  getTutorialTripPhase,
  hasOutgrownTutorial,
  isDialogAheadOfLesson,
  isTutorialJutsuPickStep,
  isTutorialPageMatch,
  isUsableHighlightRect,
  TUTORIAL_FIGHT_CLAIM_ID,
  TUTORIAL_LAYOUT_EVENT,
  TUTORIAL_QUEUE_CHECK_STEP_ID,
  TUTORIAL_VILLAGE_CHOICE_LEAD_STEP_IDS,
  TUTORIAL_VILLAGE_CHOICE_STEP_ID,
  toObjectiveIds,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { TutorialStepConfig } from "@/libs/tutorialSteps";
import {
  BONDKEEPER_SIGNAL,
  lessonReadingSeconds,
  levelGoalProgress,
  TUTORIAL_CHAPTERS,
  TUTORIAL_HOSPITALIZED_STEP,
  TUTORIAL_STEPS,
} from "@/libs/tutorialSteps";
import type { UserWithRelations } from "@/routers/profile";
import { getScrollBehavior } from "@/utils/dom";
import { useActiveLayout } from "@/utils/LayoutContext";
import { dialogueText } from "@/utils/nodeText";
import { parseHtml } from "@/utils/parse";
import { usePublicPathname } from "@/utils/routing";
import { capitalizeFirstLetter, formatConjunctionList } from "@/utils/string";
import { useUserDataSelector } from "@/utils/UserContext";
import type { QuestTrackerType } from "@/validators/objectives";
import { getTravelHref } from "@/validators/travel";

/** Marks the assistant panel so the highlight logic can measure what it covers. */
const TUTORIAL_ASSISTANT_PANEL_ID = "tutorial-assistant-panel";
/** The button that opens the game menu on a phone, where the main and location menus wait. */
const GAME_MENU_BUTTON_ID = "tutorial-gameBtn";
/** What a lesson pointing into the closed game menu asks first. */
const getGameMenuAction = (
  sidebarBreakpoint: number | null,
  step?: TutorialStepConfig,
) => {
  if (sidebarBreakpoint !== null) return "Tap the highlighted menu button.";
  return step?.elementIds?.includes("tutorial-unassigned-stats")
    ? "Open Alerts to assign XP."
    : "Open Alerts for shortcuts.";
};
/** How far the hand reaches above or below the control it points at. */
const POINTER_REACH_PX = 72;

/** Where the Activity dock lands when it dodges a highlight (its `top-20`), in rem. */
const DODGED_PANEL_TOP_REM = 5;

/** The dock's top while it dodges a highlight inside a dialog, read by `ActivityDock`. */
const DODGE_TOP_PROPERTY = "--activity-dock-dodge-top";

/** Width the Activity dock takes in a fight (`--activity-dock-width`), set on the root. */
const ACTIVITY_DOCK_WIDTH_PROPERTY = "--activity-dock-width";
/** The Activity dock's own width. */
const ACTIVITY_DOCK_FULL_WIDTH_PX = 420;
/** A narrow rail still fits the dock tabs and the lesson's action prompt. */
const ACTIVITY_DOCK_RAIL_WIDTH_PX = 256;
/** Widest strip the dock becomes under a fight, and the height its lessons take there. */
const ACTIVITY_DOCK_STRIP_WIDTH_PX = 760;
const ACTIVITY_DOCK_STRIP_HEIGHT_PX = 190;
/** Controls on a finished fight's result screen, where the field is hidden and action tiles are inert. */
const COMBAT_RESULT_IDS = new Set(["return", TUTORIAL_FIGHT_CLAIM_ID]);
/** Space kept between the battlefield's highlight ring and the dock. */
const ACTIVITY_DOCK_FIELD_GAP_PX = 16;

/** Seconds a step without a Next button stays up before a "skip" escape appears. */
const STUCK_STEP_SECONDS = 60;
/** Idle seconds, after the lesson has been read, before a lesson that teaches a game control offers its own button. */
const SHORTCUT_IDLE_SECONDS = 10;
/**
 * Idle seconds, after the lesson has been read, before a round that faded its pointers out
 * takes the player as lost: longer than a shortcut's wait, since they are meant to look.
 */
const LOST_IDLE_SECONDS = 20;

/**
 * How long the lesson keeps saying where it is going after the page, the step or the
 * player's status changes, before a step that is still on another page counts as having
 * no guidance here. Covers a battle starting while its lesson catches up.
 */
const PLACE_SETTLE_MS = 3000;

/** The call to action of a lesson whose trip is under way. */
const TRIP_UNDER_WAY_ACTION = "Follow your character along the route until you arrive.";

/**
 * Grace before a combat lesson without a running fight is moved on, so the
 * navigation to a battle that just started can land on /combat first.
 */
const STRANDED_BATTLE_STEP_MS = 1500;

/** Delay before a tutorial redirect is sent a second time. */
const REDIRECT_RETRY_MS = 1500;

/**
 * Tutorial assistant component
 * @param rightSideBarOpen - Whether the right side bar is open
 * @param setRightSideBarOpen - Function to set the right side bar open
 * @param rightSideBarRef - Reference to the right side bar
 * @returns
 */
const TutorialAssistant: React.FC<TutorialAssistantProps> = (props) => {
  const pathname = usePublicPathname();
  const { data: userData } = useUserDataSelector((user) => ({
    userId: user.userId,
    tutorialStep: user.tutorialStep,
  }));
  const tutorialIdentityRef = React.useRef({
    userId: userData?.userId,
    tutorialStep: userData?.tutorialStep,
  });
  React.useLayoutEffect(() => {
    tutorialIdentityRef.current = {
      userId: userData?.userId,
      tutorialStep: userData?.tutorialStep,
    };
  }, [userData?.userId, userData?.tutorialStep]);
  // A guided lesson on screen (an Academy table) takes the tutorial tab while it is
  // registered, whether or not the main tutorial is on: the player is doing that lesson
  // now. The main tutorial's saved step is untouched and its assistant returns, leading
  // the player back to its page as on any reopening, once the lesson clears.
  const guidedLesson = useAtomValue(guidedLessonAtom);
  // Kept here, outside the dock's content, which unmounts while the dock is collapsed.
  const lessonWatch = React.useState<LessonWatch>();
  // Account-scoped presentation resets when the player changes; progress stays in the profile.
  if (!userData || isBrowserAuthPath(pathname)) return null;
  return (
    <>
      <LessonRouteWatch setWatch={lessonWatch[1]} />
      <ActivityDock
        key={userData.userId}
        hiddenLesson={<TutorialCompletionSync />}
        collapsedLessonPointer={
          <CollapsedLesson
            sidebarBreakpoint={props.sidebarBreakpoint}
            rightSideBarOpen={props.rightSideBarOpen}
            rightSideBarRef={props.rightSideBarRef}
            lessonWatch={lessonWatch}
          />
        }
        guidedLesson={
          guidedLesson
            ? { id: guidedLesson.id, awaitsAnswer: guidedLesson.step.blocking === true }
            : undefined
        }
      >
        {guidedLesson ? (
          <GuidedLessonAssistant step={guidedLesson.step} />
        ) : (
          <PlayerTutorialAssistant
            {...props}
            tutorialIdentityRef={tutorialIdentityRef}
            lessonWatch={lessonWatch}
          />
        )}
      </ActivityDock>
    </>
  );
};

export default TutorialAssistant;

/**
 * A guided lesson for a visitor without a character, who has no tutorial assistant: the
 * same Activity dock, Lemu, coach card and spotlight, holding the lesson alone. Pages
 * that teach guests (the Card Hall's guest Academy) mount it; it stands down whenever a
 * character's assistant is on screen. The dock is portalled to the body, as the page's
 * layout columns open their own stacking contexts and would leave it under the blocking
 * layer of a step that waits for an answer.
 */
export const GuestGuidedLesson: React.FC = () => {
  const { data: userData } = useUserDataSelector(selectUserId);
  const guidedLesson = useAtomValue(guidedLessonAtom);
  if (userData || !guidedLesson) return null;
  return createPortal(
    <ActivityDock
      guidedLesson={{
        id: guidedLesson.id,
        awaitsAnswer: guidedLesson.step.blocking === true,
      }}
    >
      <GuidedLessonAssistant step={guidedLesson.step} />
    </ActivityDock>,
    document.body,
  );
};

/**
 * Catches up a player who plays on with the lesson collapsed, on the Quests tab or
 * behind chat. Their quest moves the tutorial on as it would on screen, and a graduate
 * is moved on to the graduation moments that close the trials, which are dialogs over
 * the dock and so are shown from here as well. The assistant only runs while the lesson
 * is on screen, so without this they stay on a lesson that is done.
 */
const TutorialCompletionSync: React.FC = () => {
  const { data: userData, updateUser } = useUserDataSelector((user) => ({
    tutorialOn: user.tutorialOn,
    tutorialStep: user.tutorialStep,
    rank: user.rank,
    level: user.level,
    experience: user.experience,
    earnedExperience: user.earnedExperience,
    village: user.village,
    userQuests: user.userQuests,
    questData: user.questData,
  }));
  const {
    stepNumber,
    arrivedStep,
    lessonStep,
    currentStep,
    updateTutorialStep,
    advanceAutomatically,
    hasAutomaticStepError,
    handleNextStep,
  } = useTutorialStep();
  // Reaching the page a step led to completes it, also while the lesson is collapsed.
  useEffect(() => {
    if (arrivedStep !== undefined)
      updateTutorialStep({
        step: arrivedStep,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      });
  }, [arrivedStep, updateTutorialStep]);
  const { mutate: saveStep } = api.profile.updateTutorialStep.useMutation({
    // The catch-up is automatic; a transport failure retries on the next mount.
    meta: { handlesTransportError: true },
    onSuccess: async (data) => {
      showTutorialSaveRefusal(data);
      if (data.success && data.userPatch?.tutorialStep !== undefined) {
        await updateUser({ tutorialStep: data.userPatch.tutorialStep });
      }
    },
  });
  const screenStep = TUTORIAL_STEPS.findIndex((step) => !!step.screen);
  // Without graduation screens, outgrowing the trials finishes them.
  const graduationStep = screenStep === -1 ? TUTORIAL_STEPS_COUNT : screenStep;
  const isOutgrown =
    hasOutgrownTutorial(userData) && (userData?.tutorialStep ?? 0) < graduationStep;
  // A graduate goes straight to the graduation moments instead.
  const activeUser = isOutgrown ? undefined : userData;
  useTutorialCatchUp(activeUser, stepNumber, updateTutorialStep);
  useLevelLesson(lessonStep, activeUser, advanceAutomatically, hasAutomaticStepError);
  const requestedRef = React.useRef(false);
  useEffect(() => {
    if (!isOutgrown || requestedRef.current) return;
    requestedRef.current = true;
    saveStep({ step: graduationStep, fingerprint: TUTORIAL_STEPS_FINGERPRINT });
  }, [isOutgrown, graduationStep, saveStep]);
  if (!currentStep?.screen) return null;
  return createPortal(
    <TutorialScreen kind={currentStep.screen} onContinue={() => handleNextStep()} />,
    document.body,
  );
};

/** Hide the assignment prompt once XP is spent. Advance only after automatic grants settle. */
const useLevelLesson = (
  step: TutorialStepConfig | undefined,
  user:
    | Pick<
        NonNullable<UserWithRelations>,
        "tutorialOn" | "rank" | "level" | "experience" | "earnedExperience" | "village"
      >
    | undefined,
  advanceAutomatically: () => void,
  hasAutomaticStepError: boolean,
) => {
  const isSavingStep = useIsTutorialStepSaving();
  const awaitingLevel =
    step?.advanceOn === "levelUp" &&
    user?.tutorialOn === true &&
    (user.earnedExperience === 0 ||
      (step.levelGoal !== undefined && user.level >= step.levelGoal));
  const finishedStep = awaitingLevel && levelUpBlockMessage(user) ? step.id : undefined;
  const advance = React.useEffectEvent(() => advanceAutomatically());
  const requestedStep = React.useRef<string | undefined>(undefined);
  useEffect(() => {
    // Ignore optimistic steps until saved, including a move rolled back after refusal.
    if (isSavingStep) return;
    if (requestedStep.current !== finishedStep) {
      requestedStep.current = finishedStep;
      if (finishedStep) advance();
      return;
    }
    // A refusal offers Reload. A lost response can retry the same completed lesson.
    if (!finishedStep || !hasAutomaticStepError) return;
    return showRetryToast({
      message: "Your next lesson is delayed. We'll retry when you reconnect.",
      altText: "Retry tutorial save",
      onRetry: () => advance(),
    });
  }, [finishedStep, isSavingStep, hasAutomaticStepError]);
  return awaitingLevel;
};

/**
 * The lesson a player collapsed the dock on, kept in sight without reopening it: what it
 * asks labels the collapsed launcher, and its ring and hand stay on the game's own control.
 * The page they chose to see is not dimmed, and nothing is pressed or moved for them; the
 * next lesson opens the dock again. A lesson that waits for Next, or for the player to
 * reach its page, names itself instead and points at nothing.
 */
const CollapsedLesson: React.FC<
  Omit<TutorialAssistantProps, "setRightSideBarOpen"> & {
    lessonWatch: LessonWatchState;
  }
> = ({ lessonWatch, rightSideBarOpen, rightSideBarRef, sidebarBreakpoint }) => {
  const { data: userData } = useUserDataSelector(selectCollapsedLessonUser);
  const pathname = usePublicPathname();
  const { stepNumber, currentStep: savedStep } = useTutorialStep();
  const usesGameMenuDrawer = useUsesGameMenuDrawer(sidebarBreakpoint);
  const { currentStep } = usePlacedLesson(savedStep, userData, lessonWatch, {
    pathname,
    isSidebarShown: !usesGameMenuDrawer,
  });
  const isScenePlaying = useAtomValue(storyScenePlayingAtom);
  const setWords = useSetAtom(collapsedLessonWordsAtom);
  // The hospital's lesson stands in for every other, as in the open dock.
  const lesson =
    userData?.status === "HOSPITALIZED" ? TUTORIAL_HOSPITALIZED_STEP : currentStep;
  // A lesson about a fight the player has stepped away from waits for the fight.
  const isHeldForBattle = isLessonHeldForBattle(userData, lesson, pathname);
  const isOnLessonPage =
    !!lesson &&
    stepNumber < TUTORIAL_STEPS.length &&
    !lesson.screen &&
    !isHeldForBattle &&
    isTutorialPageMatch(lesson.page, pathname);
  const waitsForNext =
    !!lesson?.showNextButton ||
    (lesson?.advanceOn === "petAdopt" && (userData?.petAcquisitions ?? 0) > 0) ||
    (lesson?.advanceOn === "buyRamen" && !!userData?.hasFullPools);
  const pointsAt = isOnLessonPage && !waitsForNext ? lesson : undefined;
  const isInGameMenu =
    !!pointsAt?.requiresGameMenu &&
    usesGameMenuDrawer &&
    pathname !== pointsAt.gameMenuEntryPage &&
    !rightSideBarOpen;
  const requiresGameMenu = !!pointsAt?.requiresGameMenu;
  const targetIds = isInGameMenu
    ? GAME_MENU_BUTTON_ID
    : (pointsAt?.elementIds?.join(" ") ?? "");
  const [target, setTarget] = useState<CollapsedLessonTarget | null>(null);
  useEffect(() => {
    if (!targetIds) {
      setTarget(null);
      return;
    }
    const elementIds = targetIds.split(" ");
    const stop = trackLayout(() => {
      const element =
        findElementToHighlight(
          { elementIds, requiresGameMenu },
          rightSideBarRef,
          rightSideBarOpen,
          undefined,
        )?.element ?? null;
      const box = element ? getVisibleTargetBox(element) : null;
      setTarget((prev) =>
        !element || !box
          ? null
          : prev?.id === element.id && isSameBox(prev.box, box)
            ? prev
            : {
                id: element.id,
                box,
                shape: getSpotlightShape(element),
                pin: getSpotlightPin(element),
              },
      );
      return element;
    });
    return () => {
      stop();
      setTarget(null);
    };
  }, [targetIds, requiresGameMenu, rightSideBarRef, rightSideBarOpen]);
  const action = isInGameMenu
    ? getGameMenuAction(sidebarBreakpoint, pointsAt)
    : ((isScenePlaying ? pointsAt?.sceneLead?.action : undefined) ??
      (target
        ? (pointsAt?.elementActions?.[target.id] ?? COLLAPSED_TARGET_ACTIONS[target.id])
        : undefined) ??
      pointsAt?.action);
  const words = action ?? lesson?.title;
  React.useLayoutEffect(() => {
    setWords(words);
  }, [words, setWords]);
  React.useLayoutEffect(() => () => setWords(undefined), [setWords]);
  const dodgeRef = useRef<HTMLSpanElement>(null);
  const dodges = useCollapsedLauncherDodge(dodgeRef, target, !!action);
  return (
    <>
      <span ref={dodgeRef} hidden data-dodge-highlight={dodges || undefined} />
      {action && target && (
        <Spotlight box={target.box} dim={false} shape={target.shape} pin={target.pin} />
      )}
    </>
  );
};

/**
 * Follows the pages the player opens during a round that faded its pointers out, for
 * `useIsLostInLesson`. It stays mounted beside the dock, whose lesson unmounts while the
 * dock is collapsed or on another tab, so a detour taken meanwhile still counts. A page
 * off the round's way, other than one a fight or a wound takes the player to, shows them
 * lost; the page the round opened on does not count, and once lost they stay so until it
 * moves on. The watch belongs to one account and step.
 */
const LessonRouteWatch: React.FC<{
  setWatch: LessonWatchState[1];
}> = ({ setWatch }) => {
  const { data: userData } = useUserDataSelector(selectUserId);
  const { lessonStep, currentStep } = useTutorialStep();
  const pathname = usePublicPathname();
  const userId = userData?.userId;
  const watchedStep = lessonStep ?? currentStep;
  const stepId = userId && watchedStep?.fadedPointers ? watchedStep.id : undefined;
  const pages = watchedStep?.fadedPointers?.pages;
  useEffect(() => {
    setWatch((current) => {
      if (!userId || !stepId) return undefined;
      if (current?.userId !== userId || current.stepId !== stepId)
        return { userId, stepId, openedOn: pathname, pathname, isLost: false };
      if (current.isLost || current.pathname === pathname) return current;
      const isOffTheWay =
        pathname !== current.openedOn &&
        !pages?.includes(pathname) &&
        !PAGES_HOLDING_THE_PLAYER.includes(pathname);
      return { ...current, pathname, isLost: isOffTheWay };
    });
  }, [setWatch, userId, stepId, pages, pathname]);
  return null;
};

const PlayerTutorialAssistant: React.FC<
  TutorialAssistantProps & {
    tutorialIdentityRef: TutorialIdentityRef;
    lessonWatch: LessonWatchState;
  }
> = ({
  tutorialIdentityRef,
  lessonWatch,
  rightSideBarOpen,
  setRightSideBarOpen,
  rightSideBarRef,
  sidebarBreakpoint,
}) => {
  // State
  const { data: userData, updateUser } = useUserDataSelector((user) => ({
    userId: user.userId,
    tutorialOn: user.tutorialOn,
    tutorialActive: isTutorialActive(user),
    tutorialStep: user.tutorialStep,
    status: user.status,
    battleId: user.battleId,
    level: user.level,
    rank: user.rank,
    experience: user.experience,
    village: user.village,
    villageId: user.villageId,
    sector: user.sector,
    isOutlaw: user.isOutlaw,
    earnedExperience: user.earnedExperience,
    hasEnergyQueue: getEnergyQueue(user).length > 0,
    curStamina: user.curStamina,
    maxStamina: user.maxStamina,
    curChakra: user.curChakra,
    maxChakra: user.maxChakra,
    activePetId: user.activePetId,
    petAcquisitions: user.petAcquisitions,
    holdsTutorialItem: !!user.items?.some((entry) => entry.itemId === TUTORIAL_ITEM_ID),
    playedBefore: user.playedBefore,
    userQuests: user.userQuests,
    questData: user.questData,
  }));
  const pathname = usePublicPathname();
  const router = useRouter();

  const {
    isDisablingTutorial,
    disableTutorialError,
    showCancelConfirmDialog,
    setShowCancelConfirmDialog,
    handleDisableTutorial,
  } = useDisableTutorial(userData, updateUser, tutorialIdentityRef);

  // The menu button's box, "covered" while a modal hides it, or null when it is missing.
  const [gameMenuHighlight, setGameMenuHighlight] = useState<
    SpotlightBox | "covered" | null
  >(null);

  const usesGameMenuDrawer = useUsesGameMenuDrawer(sidebarBreakpoint);

  // The village choice opens in a wide dialog; the player may close it to look around.
  const [isVillageChooserHidden, setIsVillageChooserHidden] = useAtom(
    villageChoiceHiddenAtom,
  );
  useEffect(() => () => setIsVillageChooserHidden(false), [setIsVillageChooserHidden]);
  // The control that opened the chooser is gone once it hides, so focus what reopens it:
  // the lesson's button, or the proctor's on the map.
  const reopenVillageChooserRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isVillageChooserHidden) return;
    const reopen =
      reopenVillageChooserRef.current ??
      document.querySelector<HTMLElement>("#tutorial-story-answers button");
    reopen?.focus({ preventScroll: true });
  }, [isVillageChooserHidden]);
  // Returning players are offered Express Trials until they reach the exam or decline.
  const [hasDeclinedExpress, setHasDeclinedExpress] = useLocalStorage(
    characterStorageKey("expressTrialsDeclined", userData?.userId),
    false,
  );

  // Tutorial management hook
  const {
    stepNumber,
    arrivedStep,
    lessonStep,
    currentStep: savedStep,
    fightGuide,
    updateTutorialStep,
    advanceAutomatically,
    hasAutomaticStepError,
    handleNextStep,
  } = useTutorialStep();

  // Reaching the page a step led to completes it.
  useEffect(() => {
    if (arrivedStep !== undefined)
      updateTutorialStep({
        step: arrivedStep,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      });
  }, [arrivedStep, updateTutorialStep]);

  const { currentStep, tripPhase, canBringBackPointers, bringBackPointers } =
    usePlacedLesson(savedStep, userData, lessonWatch, {
      pathname,
      isSidebarShown: !usesGameMenuDrawer,
    });

  const { checkRewards, isCheckingRewards } = useCheckRewards();

  // Where the lesson shows, worked out during render so a dock reopened on the step's
  // page shows its lesson on the first frame. The hospital step overrides every step.
  const isTutorialOn = !!userData && userData.tutorialOn !== false;
  const isActiveStep = stepNumber < TUTORIAL_STEPS.length;
  const visibilityStep =
    userData?.status === "HOSPITALIZED" ? TUTORIAL_HOSPITALIZED_STEP : currentStep;
  const onVisibilityStepPage = isTutorialPageMatch(visibilityStep?.page, pathname);
  // Abandoned tutorial fights leave the user in BATTLE; they are pulled back before a
  // later step renders on the wrong page. Only for a step that is about the fight:
  // players past the tutorial (or on an unrelated step) stay free to browse while a
  // battle runs, and a stale BATTLE status with no battle row must not pin them there.
  const isHeldForBattle =
    isActiveStep && isLessonHeldForBattle(userData, visibilityStep, pathname);
  // Phones need the game menu for a step that points inside it, unless the player is
  // already on the page its entry opens.
  const needsGameMenu =
    usesGameMenuDrawer &&
    visibilityStep?.requiresGameMenu === true &&
    pathname !== visibilityStep.gameMenuEntryPage;
  // The menu prompt shows while the drawer is closed, the lesson once it is open.
  const showGameMenuTutorial =
    isTutorialOn &&
    !isHeldForBattle &&
    isActiveStep &&
    needsGameMenu &&
    !rightSideBarOpen &&
    onVisibilityStepPage;
  const isAssistantVisible =
    isTutorialOn &&
    !isHeldForBattle &&
    isActiveStep &&
    onVisibilityStepPage &&
    (needsGameMenu ? rightSideBarOpen : true);
  // Two things hold the player and open by themselves, the dock saying so meanwhile: the
  // battle they are in, and the hospital. Every other page they reach on their own.
  const isOpeningStepPage =
    isTutorialOn &&
    isActiveStep &&
    !onVisibilityStepPage &&
    (userData?.status === "HOSPITALIZED"
      ? pathname !== "/combat"
      : userData?.status === "BATTLE" && visibilityStep?.page === "/combat");

  // Open the page that holds the player, and bring the game menu button into view.
  useEffect(() => {
    if (!userData || !isTutorialOn) return;
    if (isHeldForBattle) return navigateWithRetry(() => router.replace("/combat"));
    if (showGameMenuTutorial) {
      window.scrollTo({ top: 0, behavior: getScrollBehavior() });
      return;
    }
    if (
      isActiveStep &&
      !onVisibilityStepPage &&
      visibilityStep &&
      !visibilityStep.requiresGameMenu &&
      // A frame whose menu stays open beside the page on a wide screen keeps it open.
      !(
        sidebarBreakpoint === null &&
        window.matchMedia(SIDEBAR_COLUMNS_SHOWN_QUERY).matches
      )
    ) {
      setRightSideBarOpen(false);
    }
    if (isOpeningStepPage && visibilityStep) {
      return navigateWithRetry(() => router.push(visibilityStep.page));
    }
  }, [
    userData,
    currentStep,
    pathname,
    router,
    rightSideBarOpen,
    usesGameMenuDrawer,
    sidebarBreakpoint,
  ]);

  // Skip steps that have nothing to do: spending experience the player does
  // not have, adopting a companion when they already formed a bond, shopping
  // for shuriken already in a slot, or travelling somewhere the player already is.
  const awaitingLevel = useLevelLesson(
    lessonStep,
    userData,
    advanceAutomatically,
    hasAutomaticStepError,
  );
  useEffect(() => {
    if (userData?.tutorialOn !== true || !lessonStep) return;
    const nothingToAssign =
      lessonStep.needsUnassignedExperience && userData.earnedExperience === 0;
    // On the sanctuary page the new companion is being revealed; Next moves on.
    const alreadyBonded =
      lessonStep.advanceOn === "petAdopt" &&
      (userData.petAcquisitions ?? 0) > 0 &&
      pathname !== "/pets";
    // The shop lessons lead to buying shuriken, which go straight into a free slot.
    const alreadyArmed =
      (lessonStep.advanceOn === "buyItem" || lessonStep.arrivesAt === "/itemshop") &&
      userData.holdsTutorialItem;
    // A trip to the sector the player is already standing in has nowhere to go.
    const alreadyThere =
      lessonStep.advanceOn === "travelArrive" &&
      lessonStep.relatedValue === userData.sector &&
      userData.status === "AWAKE";
    if (nothingToAssign || alreadyBonded || alreadyArmed || alreadyThere) {
      advanceAutomatically();
    }
  }, [lessonStep, userData, pathname]);

  // A combat lesson whose fight ended while the player was away has nothing to
  // show anywhere: pick the tutorial up at the win, or back at the arena.
  const strandedBattleStepId =
    userData?.tutorialOn === true
      ? getTutorialStrandedBattleStepId(TUTORIAL_STEPS, stepNumber, userData, pathname)
      : undefined;
  useEffect(() => {
    if (!strandedBattleStepId) return;
    const timer = setTimeout(
      () => advanceAutomatically(strandedBattleStepId),
      STRANDED_BATTLE_STEP_MS,
    );
    return () => clearTimeout(timer);
  }, [strandedBattleStepId, stepNumber]);

  const isBondLesson = currentStep?.advanceOn === "petAdopt";
  const hasBonded = isBondLesson && (userData?.petAcquisitions ?? 0) > 0;
  // Nothing on the page is pressed for a bond already formed.
  const bondedStep =
    hasBonded && currentStep
      ? {
          ...currentStep,
          elementIds: undefined,
          elementActions: undefined,
          elementDescriptions: undefined,
          marks: undefined,
          revealId: "tutorial-pet-acquisition",
        }
      : undefined;
  // The hospital step overrides every other step's target.
  const placedStep =
    userData?.status === "HOSPITALIZED"
      ? TUTORIAL_HOSPITALIZED_STEP
      : (bondedStep ?? currentStep);
  const isModalDialogOpen = useIsModalDialogOpen();
  const foldScope = `${pathname}:${isModalDialogOpen ? "dialog" : "page"}`;
  // Only an explicit request moves focus. Consume it on the first placement even if
  // the control is missing, so a later layout change cannot take focus back.
  const focusOnRestore = useRef(false);
  const focusRestoredControl = (element: HTMLElement | null | undefined) => {
    if (!focusOnRestore.current) return;
    focusOnRestore.current = false;
    if (!element) return;
    // Automatic placement scrolls the page but leaves an open drawer where it is.
    if (rightSideBarOpen && rightSideBarRef.current?.contains(element))
      revealTutorialTarget(element);
    else focusSpotlightControl(element);
  };
  const { highlight, panelDodgesHighlight, panelCrowdsHighlight } =
    useHighlightPlacement({
      step: placedStep,
      foldScope,
      // A switched-off tutorial, a hidden lesson and a step on another page place nothing.
      enabled:
        userData?.tutorialOn !== false &&
        isAssistantVisible &&
        (!placedStep || isTutorialPageMatch(placedStep.page, pathname)),
      find: (step) => {
        const target = findElementToHighlight(
          step,
          rightSideBarRef,
          rightSideBarOpen,
          // A fight's field and action tiles stay in view also while nothing is pointed at.
          pathname === "/combat" ? "tutorial-combat-field" : step.revealId,
        );
        focusRestoredControl(target?.element);
        return target;
      },
      // In a fight the field and the action bar must stay in view together.
      revealOnly: pathname === "/combat",
      pathname,
    });

  const isLessonMarked = isAssistantVisible && highlight?.stepId === currentStep?.id;
  const marks = useGuidedMarks({
    marks:
      highlight && isLessonMarked
        ? [
            ...(placedStep?.marks ?? []),
            // The words of a confirmation stay readable around the button marked in it.
            { selector: "[data-modal]", label: "", containsId: highlight.elementId },
          ]
        : undefined,
  });

  // Update game menu highlight position when showing game menu tutorial
  useEffect(() => {
    // Early exit if tutorial is disabled
    if (userData?.tutorialOn === false) return;
    if (!showGameMenuTutorial) {
      setGameMenuHighlight(null);
      return;
    }

    return trackLayout(() => {
      const element = getUsableHighlightElement(GAME_MENU_BUTTON_ID);
      focusRestoredControl(element);
      const rect = element?.getBoundingClientRect();
      if (rect) {
        const next = {
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        };
        setGameMenuHighlight((prev) =>
          prev && prev !== "covered" && isSameBox(prev, next) ? prev : next,
        );
      } else {
        // A modal hides the button only while it is open, as the game menu's sheet does
        // while it animates closed after an entry is tapped. The lesson waits rather than
        // offer the fallback, whose own modal would then keep the button hidden; the poll
        // that runs while nothing is returned finds it again.
        setGameMenuHighlight(
          isHighlightElementCovered(GAME_MENU_BUTTON_ID) ? "covered" : null,
        );
      }
      return element;
    });
  }, [
    showGameMenuTutorial,
    pathname,
    rightSideBarRef,
    rightSideBarOpen,
    userData?.tutorialOn,
  ]);

  // A formed bond and a full stomach replace their lesson with one that offers Next:
  // nothing reports an adoption, and greyed-out bowls cannot be bought.
  // A bond formed before the lesson opened has nothing to celebrate on the page.
  const bondKey =
    isBondLesson && userData ? (hasBonded ? "before" : "open") : undefined;
  const [bondStart, setBondStart] = useState(bondKey);
  if (bondKey ? !bondStart : bondStart) setBondStart(bondKey);
  // Ramen only restores stamina and chakra; with both full there is nothing to buy.
  const isWellFed =
    currentStep?.advanceOn === "buyRamen" &&
    !!userData &&
    userData.curStamina >= userData.maxStamina &&
    userData.curChakra >= userData.maxChakra;
  // Energy refills within minutes, so the queue can have trained before it is looked at.
  const isQueueTrained =
    currentStep?.id === TUTORIAL_QUEUE_CHECK_STEP_ID && !userData?.hasEnergyQueue;
  const offersNext = !!currentStep?.showNextButton || hasBonded || isWellFed;
  // A lesson that only shows something waits for Next, and a player still idle once it
  // has been read is shown where Next is. A fight's lessons ride along the battle instead.
  const nudgesNext = offersNext && pathname !== "/combat";
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  // Enter or ArrowRight presses the step's Next button
  useEffect(() => {
    // Early exit if tutorial is disabled
    if (userData?.tutorialOn === false) return;
    // Only add keyboard listener when tutorial is visible (either regular or game menu)
    if (!isAssistantVisible && !showGameMenuTutorial) return;

    const handleKeyPress = (event: KeyboardEvent) => {
      // Let the confirmation dialog own its keyboard interactions. In particular,
      // Enter on its focused action must not also advance the obscured tutorial.
      if (event.defaultPrevented || showCancelConfirmDialog) return;
      const target = event.target;
      // Focused controls own their keys, including Activity tabs and panel actions.
      if (
        target instanceof Element &&
        target.closest(
          'button, a, input, textarea, select, [contenteditable="true"], [role="dialog"]',
        )
      )
        return;
      // Check for Enter key or ArrowRight key
      if (event.key === "Enter" || event.key === "ArrowRight") {
        if (isDisablingTutorial) return;
        if (showGameMenuTutorial) {
          event.preventDefault();
          event.stopPropagation();
          setRightSideBarOpen(true);
        } else if (offersNext) {
          event.preventDefault();
          event.stopPropagation();
          handleNextStep();
        }
      }
    };

    // Use capture phase to ensure we get the event before other handlers
    window.addEventListener("keydown", handleKeyPress, true);

    return () => {
      window.removeEventListener("keydown", handleKeyPress, true);
    };
  }, [
    isAssistantVisible,
    showGameMenuTutorial,
    pathname,
    userData?.status,
    userData?.tutorialOn,
    handleNextStep,
    setRightSideBarOpen,
    router,
    offersNext,
    isDisablingTutorial,
    showCancelConfirmDialog,
  ]);

  // The waits below count only while the step's own lesson is on screen: not while a
  // fight's close stands in for it on /combat, nor on the way to its page. Each
  // stage of a trip is a lesson of its own, so its waits start again.
  const lessonPage = TUTORIAL_STEPS[stepNumber]?.page;
  const isOwnLessonShown =
    isAssistantVisible &&
    !currentStep?.wayHref &&
    (pathname === "/combat"
      ? lessonPage === "/combat"
      : isTutorialPageMatch(lessonPage, pathname));
  const lessonKey = currentStep
    ? `${currentStep.id}:${tripPhase ?? ""}${currentStep.wayHref ? `:${pathname}` : ""}`
    : undefined;
  const isTripUnderWay = tripPhase === "travelling";

  // A step whose only exit is one specific game action can strand a player
  // when that action fails for a reason the lesson does not cover. After a
  // minute on the same step without a tap or key press, offer to move on; a trip
  // under way is not stuck, and neither is a player reading a dialog.
  const [stuckKey, setStuckKey] = useState<string>();
  useEffect(() => {
    if (
      !lessonKey ||
      offersNext ||
      !isOwnLessonShown ||
      isTripUnderWay ||
      stuckKey === lessonKey
    )
      return;
    return waitForIdle(STUCK_STEP_SECONDS * 1000, () => setStuckKey(lessonKey), {
      canEnd: () => !hasOpenModalDialog(),
    });
  }, [lessonKey, offersNext, isOwnLessonShown, isTripUnderWay, stuckKey]);

  // A battle starting, or a page still opening, briefly leaves the step on another page
  // than the player's; meanwhile the lesson says where it is going.
  const placeKey = `${pathname}:${stepNumber}:${userData?.status}`;
  const [settledPlaceKey, setSettledPlaceKey] = useState<string>();
  useEffect(() => {
    const timer = setTimeout(() => setSettledPlaceKey(placeKey), PLACE_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [placeKey]);
  const isPlaceSettling = settledPlaceKey !== placeKey;

  // Once the trials are over the story leads: its chapter and Leads come before other quests.
  const storyState = useStoryGuidance();
  const { story, item, user: storyUser } = storyState;
  const isWorldCentric = useActiveLayout() === "sector";
  const hasErrandOffer = useAtomValue(missionEncounterAtom) === "offer";
  const guides = getStoryGuides(userData, item, pathname, {
    isWorldCentric,
    hasErrandOffer,
  });
  // The assignment occupying the solo slot comes first, so its claim stays available.
  const focus = guides.guidance?.focus;
  const storyQuestIds = [
    ...(focus?.countsFor ? [focus.questId] : []),
    ...(story?.currentQuestId ? [story.currentQuestId] : []),
    ...(story?.activeLeadIds ?? []),
  ];
  const storyPointedId = useAtomValue(storyPointedIdAtom);
  const storyCard = useStoryDockCard(storyState, guides, storyPointedId);
  const [storyFold, setStoryFold] = useState<{ scope: string; key: string }>();

  // Dialog state for quest type ordering
  const [showOrderingDialog, setShowOrderingDialog] = useState(false);

  const {
    postTutorialQuest,
    showPostTutorialQuest,
    questTypePriority,
    setQuestTypePriority,
  } = usePostTutorialQuest(userData, stepNumber, storyQuestIds);

  // Determine which step to show - hospitalized overrides everything
  const isHospitalized = userData?.status === "HOSPITALIZED";

  // The guided quest's current objective, for its text and its characters
  const postTutorialObjective =
    showPostTutorialQuest && postTutorialQuest
      ? getActiveObjective(postTutorialQuest.userQuest.quest, postTutorialQuest.tracker)
      : undefined;

  // Create a dynamic tutorial step for post-tutorial quest guidance
  let dynamicQuestStep: TutorialStepConfig | null = null;
  if (showPostTutorialQuest && postTutorialQuest) {
    const quest = postTutorialQuest.userQuest.quest;

    // Determine the text to show
    let description = quest.description;
    if (quest.consecutiveObjectives && postTutorialObjective?.description) {
      description = postTutorialObjective.description;
    }

    dynamicQuestStep = {
      id: `quest-${quest.id}`,
      chapter: "genin",
      title: quest.name,
      description: description,
      page: pathname,
      relatedValue: quest.id,
      showNextButton: false,
      // Early chapters still offer the one-tap trip; later ones leave the way to the player.
      autoTravelLabel: (() => {
        const chapter = getChapterForQuest(quest.id);
        if (!chapter) return undefined;
        const navigation = getNavigationLevel(chapter, storyUser?.guidanceLevel);
        return navigation === "G3" || navigation === "G2" ? "Take me there" : undefined;
      })(),
    };
  }

  const currentTutorialStep =
    dynamicQuestStep ||
    (isHospitalized
      ? TUTORIAL_HOSPITALIZED_STEP
      : bondedStep
        ? {
            ...bondedStep,
            title: "A bond is formed",
            description:
              bondStart === "before"
                ? `${BONDKEEPER_SIGNAL.description} You and your companion already share a bond. If the portrait isn't finished, retry it on your companion's page. A failed attempt costs nothing.`
                : `The bond is sealed; take good care of each other. Your companion's portrait is usually painted in about ${PET_GENERATION_EXPECTED_MS / 1000} seconds. If it doesn't finish, retry it on your companion's page: a failed attempt costs nothing.`,
            action: "Tap Next.",
            showNextButton: true,
          }
        : isWellFed && currentStep
          ? {
              ...currentStep,
              description:
                "Your stamina and chakra are full right now, so the bowls are greyed out. Remember this place for after a fight: a bowl costs only a few ryo. Health comes back by resting, or at the hospital.",
              action: "Tap Next.",
              showNextButton: true,
            }
          : isQueueTrained && currentStep && !currentStep.wayHref
            ? {
                ...currentStep,
                description:
                  "Your Energy had already refilled, so the <b>Energy queue</b> went straight to work: it trained Defence and is empty again. It does the same while you are away.",
              }
            : currentStep);
  // A press in a guided fight that does not do what the lesson asks is answered at once.
  const fightNudge = useTutorialFightNudge({
    guide: fightGuide,
    step: currentTutorialStep ?? undefined,
  });

  // The quest the current step talks about, with its live tracker
  const relatedQuest = (() => {
    if (userData?.tutorialOn === false || !currentTutorialStep?.relatedValue) return;
    const userQuest = userData?.userQuests?.find(
      (uq) => uq.questId === currentTutorialStep.relatedValue && !uq.endAt,
    );
    const tracker = userQuest
      ? userData?.questData?.find((q) => q.id === userQuest.questId)
      : undefined;
    return userQuest && tracker ? { userQuest, tracker } : undefined;
  })();

  // Dialog options when the related quest is waiting on a dialog answer
  const activeRelatedObjective = relatedQuest
    ? getActiveObjective(relatedQuest.userQuest.quest, relatedQuest.tracker)
    : undefined;
  // A lesson that teaches a control in the game itself offers its own button once the
  // player has had time to read it, quote included, and then done nothing for a few
  // seconds; any tap or key press shows they are acting, and restarts a plain wait. A
  // dialog over the page has the player's attention, so the wait does not end under it.
  // So does one whose answer or reward a scene on this page holds, and a lesson waiting
  // for Next marks that button after the same wait.
  const isInStoryScene =
    !!currentStep?.scenePage && isTutorialPageMatch(currentStep.scenePage, pathname);
  const teachesInGame = !!currentStep?.teachOnPage || isInStoryScene;
  const isOnTheWay = !!currentStep?.wayHref;
  const readingMs = currentStep
    ? lessonReadingSeconds(
        currentStep,
        currentStep.quoteObjective ? activeRelatedObjective?.description : undefined,
      ) * 1000
    : 0;
  const [idleKey, setIdleKey] = useState<string>();
  useEffect(() => {
    const isWaited = isOnTheWay || ((teachesInGame || nudgesNext) && isOwnLessonShown);
    if (!lessonKey || !isWaited || idleKey === lessonKey) return;
    const idleMs = SHORTCUT_IDLE_SECONDS * 1000;
    return waitForIdle(idleMs, () => setIdleKey(lessonKey), {
      firstMs: readingMs + idleMs,
      canEnd: () => !hasOpenModalDialog(),
    });
  }, [
    lessonKey,
    isOnTheWay,
    teachesInGame,
    nudgesNext,
    isOwnLessonShown,
    idleKey,
    readingMs,
  ]);
  // An entry of the game menu is easy to miss. A player still idle once the lesson
  // pointing into it has been read is shown it again, and again after every further wait.
  // A tap on the instruction swells the same ring.
  const pointsIntoMenu = !!currentStep?.requiresGameMenu;
  const { ringNudge, swellRing, showTarget } = useRingNudge(lessonKey ?? storyCard?.id);
  useEffect(() => {
    if (!lessonKey || !pointsIntoMenu || !(isOwnLessonShown || showGameMenuTutorial))
      return;
    const idleMs = SHORTCUT_IDLE_SECONDS * 1000;
    return waitForIdle(idleMs, swellRing, {
      firstMs: ringNudge ? idleMs : readingMs + idleMs,
      canEnd: () => !hasOpenModalDialog(),
    });
  }, [
    lessonKey,
    pointsIntoMenu,
    isOwnLessonShown,
    showGameMenuTutorial,
    ringNudge,
    swellRing,
    readingMs,
  ]);
  const isScenePlaying = useAtomValue(storyScenePlayingAtom);
  const spokenStep = useAtomValue(spokenStepAtom);
  const setConfirmedTravelHref = useSetAtom(confirmedTravelHrefAtom);

  // A lost lesson fight the player can start again from the lesson itself.
  const retryQuestId = (() => {
    const objectiveId = currentTutorialStep?.objectiveId;
    if (!relatedQuest || !objectiveId || !currentTutorialStep?.onCombatLoss) return;
    const ids = toObjectiveIds(objectiveId);
    const goal = relatedQuest.tracker.goals.find((entry) => ids.includes(entry.id));
    return canRetryQuestBattle(goal) ? relatedQuest.tracker.id : undefined;
  })();
  const { retryBattle, isRetrying } = useRetryQuestBattle();
  // Placement-bound choices belong to the NPC's dialog on the map.
  const isExamChoice =
    relatedQuest?.userQuest.questId === TUTORIAL_GENIN_EXAM_QUEST_ID &&
    activeRelatedObjective?.id === GENIN_QUEST_OBJECTIVES.choose;
  const isVillageChoice =
    isExamChoice && currentTutorialStep?.id === TUTORIAL_VILLAGE_CHOICE_STEP_ID;
  usePreloadedVillageChoices(
    !!currentTutorialStep &&
      TUTORIAL_VILLAGE_CHOICE_LEAD_STEP_IDS.has(currentTutorialStep.id),
  );
  const dialogOptions =
    activeRelatedObjective?.task === "dialog" &&
    !activeRelatedObjective.overworldPlacementId &&
    // The profile can reach the next answer before the saved lesson advances.
    (dynamicQuestStep ||
      (currentTutorialStep?.advanceOn === "questDialog" &&
        !isDialogAheadOfLesson({
          tutorialActive: true,
          questId: relatedQuest?.userQuest.questId ?? "",
          objectiveId: activeRelatedObjective.id,
          lessonStep: currentTutorialStep,
        })))
      ? {
          questId: relatedQuest?.userQuest.questId ?? "",
          objectiveId: activeRelatedObjective.id,
          options: activeRelatedObjective.nextObjectiveId,
        }
      : null;

  // Reward waiting to be claimed on a claim step
  const claim =
    currentTutorialStep?.advanceOn === "questReward" &&
    currentTutorialStep.objectiveId &&
    relatedQuest
      ? getQuestClaim(
          relatedQuest.userQuest.quest,
          relatedQuest.tracker,
          toObjectiveIds(currentTutorialStep.objectiveId)[0],
        )
      : undefined;
  const claimable =
    claim && relatedQuest
      ? { ...claim, questId: relatedQuest.userQuest.questId }
      : undefined;

  // Where the related quest wants the player to go next, for a one-tap trip that starts
  // at once; a step's way to a page is an ordinary link.
  const confirmedTravelHref = (() => {
    if (!currentTutorialStep?.autoTravelLabel || currentTutorialStep.wayHref) return;
    // A travel step names its sector; finding the spot there is the next lesson.
    if (
      currentTutorialStep.advanceOn === "travelArrive" &&
      typeof currentTutorialStep.relatedValue === "number"
    ) {
      // Nothing to start while already on the way.
      if (userData?.status !== "AWAKE") return;
      return getTravelHref({ sector: currentTutorialStep.relatedValue });
    }
    if (!activeRelatedObjective || !relatedQuest) return;
    // The tracker holds the location instantiated for this player, which the
    // server checks arrival against; the content is the fallback.
    const objective = activeRelatedObjective;
    const goal = relatedQuest.tracker.goals.find((entry) => entry.id === objective.id);
    const sector =
      goal?.sector ?? ("sector" in objective ? objective.sector : undefined);
    const longitude =
      goal?.longitude ?? ("longitude" in objective ? objective.longitude : undefined);
    const latitude =
      goal?.latitude ?? ("latitude" in objective ? objective.latitude : undefined);
    if (sector === undefined || longitude === undefined || latitude === undefined)
      return;
    // Approaching a local objective is a playable part of the lesson.
    if (isWorldCentric)
      return sector === userData?.sector ? undefined : getTravelHref({ sector });
    return getTravelHref({ sector, longitude, latitude });
  })();
  const autoTravelHref = currentTutorialStep?.autoTravelLabel
    ? currentTutorialStep.wayHref || confirmedTravelHref
    : undefined;

  useTutorialCatchUp(userData, stepNumber, updateTutorialStep);

  // The guided quest's speaker. Lemu teaches the Academy Trials, so their lessons keep her
  // portrait; every other quest shows who its scene names.
  const postTutorialCharacterIds: string[] = [];
  if (showPostTutorialQuest && postTutorialQuest) {
    const quest = postTutorialQuest.userQuest.quest;
    const isTrialsQuest =
      quest.id === TUTORIAL_STARTER_QUEST_ID ||
      quest.id === TUTORIAL_GENIN_EXAM_QUEST_ID;
    // Only consecutive quests have an active objective, which may cast its own scene.
    if (!isTrialsQuest) {
      postTutorialCharacterIds.push(
        ...(postTutorialObjective?.sceneCharacters?.length
          ? postTutorialObjective.sceneCharacters
          : quest.content.sceneCharacters || []),
      );
    }
  }

  // Query to fetch character assets for post-tutorial quest
  const { data: postTutorialCharacterAssets } = api.gameAsset.getSceneAssets.useQuery(
    { assetIds: postTutorialCharacterIds },
    { enabled: postTutorialCharacterIds.length > 0 },
  );

  // Past the trials the close button only switches off story guidance.
  const isPostTutorial = stepNumber >= TUTORIAL_STEPS.length;
  const disableLabel = isPostTutorial ? "Hide story guidance" : "Skip tutorial";
  const openDisableModal = () => {
    if (isPostTutorial) {
      void handleDisableTutorial();
    } else {
      setShowCancelConfirmDialog(true);
    }
  };

  // Chapter label and progress for the header
  const chapterProgress = getTutorialChapterProgress(TUTORIAL_STEPS, stepNumber);
  const chapterIndex = TUTORIAL_CHAPTERS.findIndex(
    (chapter) => chapter.id === chapterProgress?.chapter,
  );
  const chapterEyebrow =
    chapterIndex > -1
      ? `Chapter ${chapterIndex + 1} of ${TUTORIAL_CHAPTERS.length} · ${TUTORIAL_CHAPTERS[chapterIndex]?.title}`
      : undefined;
  // What the skip confirmation says the player would give up.
  const skipLoss = {
    lessonsLeft: TUTORIAL_STEPS.length - stepNumber,
    topics: getTutorialTopicsAhead(TUTORIAL_STEPS, stepNumber),
  };

  // Keep the game-menu highlight on the viewport and its explanation in Activity.
  const renderGameMenuTutorial = () => {
    if (gameMenuHighlight === "covered") return null;
    // Alerts can briefly mount before the map has staged the debrief.
    if (
      isWorldCentric &&
      currentStep?.mapScene?.offers === "continue" &&
      spokenStep?.stepId !== currentStep.id
    )
      return null;
    if (gameMenuHighlight) {
      return (
        <>
          <Spotlight box={gameMenuHighlight} nudge={ringNudge}>
            <button
              type="button"
              className="pointer-events-auto absolute inset-0 z-[2] cursor-pointer disabled:cursor-wait"
              disabled={isDisablingTutorial}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (isDisablingTutorial) return;
                setRightSideBarOpen(true);
              }}
            />
          </Spotlight>
          <AssistantDialog
            title={currentStep?.title ?? "Game menu"}
            eyebrow={chapterEyebrow}
            progress={chapterProgress}
            stepId={`menu-${currentStep?.id}`}
            worldCue={
              isWorldCentric
                ? (worldGuidance(currentStep, GAME_MENU_BUTTON_ID) ?? "hint")
                : undefined
            }
            action={getGameMenuAction(sidebarBreakpoint, currentStep)}
            onAction={() => showTarget(getUsableHighlightElement(GAME_MENU_BUTTON_ID))}
            isBusy={isDisablingTutorial}
            errorMessage={disableTutorialError}
            onOpenDisableModal={openDisableModal}
            disableLabel={disableLabel}
            // A step with its own menu lead says why in it; any other keeps its reason
            // and then names the menu.
            lead={
              <div className="space-y-2 text-base leading-relaxed">
                <DialogueVoice
                  layer="lesson"
                  lessonId={currentStep?.id}
                  line={currentStep?.gameMenuLead ?? currentStep?.description}
                />
                {!currentStep?.gameMenuLead && currentStep?.description && (
                  <StepDescription description={currentStep.description} />
                )}
                <StepDescription
                  description={
                    currentStep?.gameMenuLead ??
                    (sidebarBreakpoint === null
                      ? "During the tutorial, Alerts also shows your game shortcuts."
                      : "The location and main menus live in the game menu.")
                  }
                />
              </div>
            }
          />
        </>
      );
    }

    // A conversation temporarily hides Alerts. Let the existing layout tracker
    // pick it up on dismissal instead of putting a modal over the speaker.
    if (isWorldCentric && currentStep?.mapScene) return null;
    // Fallback dialog only for a page without the menu button
    return (
      <Dialog open={true}>
        <DialogContent className="z-[60] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Continue the tutorial</DialogTitle>
            <DialogDescription>
              Open the game menu with the button in the top right corner to continue.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-between">
            <Button onClick={() => setRightSideBarOpen(true)}>Open menu</Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  };

  // Keep the fight's Return control available even if its XP settles in the meantime.
  if (awaitingLevel && pathname !== "/combat") return null;

  // Early return if tutorial is disabled
  if (userData?.tutorialOn === false) {
    return null;
  }

  // Get character image for post-tutorial quest
  const characterImage =
    showPostTutorialQuest && postTutorialQuest
      ? postTutorialCharacterAssets
          ?.filter((asset) => asset.type === "SCENE_CHARACTER")
          .map((asset) =>
            LEMU_SCENE_CHARACTER_IDS.includes(asset.id)
              ? IMG_URL_ASSISTANT
              : asset.image,
          )?.[0]
      : undefined;

  // A control pressed on the way to the step's target has a call to action of its own,
  // and nothing to go on to until it is pressed.
  const elementAction =
    highlight && highlight.stepId === currentTutorialStep?.id
      ? (currentTutorialStep.elementActions?.[highlight.elementId] ??
        COLLAPSED_TARGET_ACTIONS[highlight.elementId])
      : undefined;
  const elementDescription =
    highlight && highlight.stepId === currentTutorialStep?.id
      ? currentTutorialStep.elementDescriptions?.[highlight.elementId]
      : undefined;
  const stepAction = elementAction ?? currentTutorialStep?.action;
  // What a step only shows is pressed to go on, as its Next button is.
  const isHighlightNext = !!currentTutorialStep?.showNextButton && !elementAction;
  // Point at the highlight only when the step wants it pressed.
  const isArrivalTimer = highlight?.elementId === "tutorial-travel-arrival";
  const showPointer = !isArrivalTimer && (!!stepAction || isHighlightNext);
  // An idle player is pointed at Next itself, and the highlight keeps its ring alone.
  const isNextNudged =
    isHighlightNext && nudgesNext && idleKey === lessonKey && !isModalDialogOpen;

  // If showing the special Game Menu tutorial
  if (showGameMenuTutorial) {
    return (
      <>
        {!showCancelConfirmDialog && renderGameMenuTutorial()}
        <CancelTutorialConfirmDialog
          open={showCancelConfirmDialog}
          onOpenChange={setShowCancelConfirmDialog}
          onConfirm={() => void handleDisableTutorial()}
          isPending={isDisablingTutorial}
          errorMessage={disableTutorialError}
          {...skipLoss}
        />
      </>
    );
  }

  const storySpotlight = (
    <StorySpotlight {...guides} isHidden={isModalDialogOpen} nudge={ringNudge} />
  );
  // After the trials the story card leads whenever it outranks the quest on show, and
  // stands in for an empty dock otherwise.
  if (
    isPostTutorial &&
    storyCard &&
    (STORY_CARD_OVERRIDES.some((prefix) => storyCard.id.startsWith(prefix)) ||
      storyCard.leads ||
      !showPostTutorialQuest)
  ) {
    const scope = `${storyCard.id}:${foldScope}`;
    const foldStory = () => setStoryFold({ scope, key: `${scope}:${ringNudge ?? 0}` });
    return (
      <>
        {storySpotlight}
        <AssistantDialog
          title={storyCard.title}
          eyebrow={storyCard.eyebrow}
          stepId={storyCard.id}
          lead={storyCard.lead}
          action={storyCard.action}
          onAction={getStoryInstructionHandler(guides, storyPointedId, (element) =>
            showTarget(element, foldStory),
          )}
          foldKey={storyFold?.scope === scope ? storyFold.key : undefined}
          startFolded
          footer={storyCard.footer}
          onOpenDisableModal={openDisableModal}
          disableLabel={disableLabel}
        />
      </>
    );
  }

  // While the lesson's page is still opening (a dev route can take seconds to compile),
  // the lesson shows where it is taking the player rather than an empty dock.
  if (
    !isAssistantVisible &&
    !showPostTutorialQuest &&
    userData?.tutorialActive &&
    currentTutorialStep &&
    userData?.status !== "HOSPITALIZED"
  ) {
    if (isTutorialPageMatch(currentTutorialStep.page, pathname)) return null;
    if (isOpeningStepPage || isPlaceSettling) {
      return (
        <AssistantDialog
          title={currentTutorialStep.title}
          eyebrow={chapterEyebrow}
          progress={chapterProgress}
          stepId={currentTutorialStep.id}
          lead={
            <p
              role="status"
              className="flex items-center gap-2 text-base text-muted-foreground"
            >
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Taking you there…
            </p>
          }
          onOpenDisableModal={openDisableModal}
          disableLabel={disableLabel}
        />
      );
    }
  }

  if ((!isAssistantVisible && !showPostTutorialQuest) || !currentTutorialStep) {
    return (
      <div className="text-muted-foreground space-y-2 p-4 text-sm">
        <p>
          {userData?.tutorialActive
            ? "There is no tutorial guidance on this page."
            : "Tutorial complete. Quest guidance will appear here when available."}
        </p>
        <Link
          className="text-primary underline dark:text-amber-300"
          href={`${SETTINGS_HREF}&settings=help&setting=tutorial`}
        >
          Open tutorial settings
        </Link>
      </div>
    );
  }

  // The sector waypoint owns navigation. Keep recovery and in-flight trips accessible.
  if (
    isWorldCentric &&
    currentTutorialStep.trail &&
    pathname === "/travel" &&
    userData?.status === "AWAKE" &&
    !dynamicQuestStep
  )
    return null;
  const isQuestOverlay = !!dynamicQuestStep;
  // Reserve the first line for the actor even while the map and its cast load.
  const sceneOwnsVoice =
    isInStoryScene ||
    (pathname === "/travel" && !!OPENING_KINDS[currentTutorialStep.id]) ||
    (isWorldCentric && !!currentTutorialStep.mapScene) ||
    (currentTutorialStep.worldVisit?.page === pathname &&
      currentTutorialStep.elementIds?.includes("tutorial-dialog-options") &&
      activeRelatedObjective?.task === "dialog");
  const sceneLead = isScenePlaying ? currentTutorialStep.sceneLead : undefined;
  // A character in the scene says the words; the lesson keeps its title and what to do.
  const spokenWords =
    spokenStep?.stepId === currentTutorialStep.id ? spokenStep.words : undefined;
  // A lesson that teaches the page's own control, or the way to its page, offers its
  // shortcut only to a stuck player, and no shortcut shows under a dialog the player has open or before the scene
  // the lesson answers has played.
  // A visible speaker already offers the same answer or claim. Keep the dock as
  // a fallback if the player leaves the map or the speaker is out of view.
  const hasSceneAnswer =
    isInStoryScene &&
    currentTutorialStep.isInScene &&
    highlight?.stepId === currentTutorialStep.id &&
    !getHighlightScrollDirection(highlight, window.innerHeight);
  const isShortcutShown =
    !hasSceneAnswer &&
    !(
      (currentTutorialStep.teachOnPage ||
        isInStoryScene ||
        currentTutorialStep.wayHref) &&
      idleKey !== lessonKey
    ) &&
    !isModalDialogOpen &&
    !isScenePlaying;
  // Fights end on their own; skipping a step mid-battle would lose the lesson.
  // The quest cannot go on without Sonic Slash, so its lesson has no skip either.
  const canOfferSkip =
    !isQuestOverlay &&
    !isHospitalized &&
    isOwnLessonShown &&
    !isTripUnderWay &&
    !offersNext &&
    !isTutorialJutsuPickStep(currentTutorialStep) &&
    !currentTutorialStep.showNextButton &&
    !currentTutorialStep.onCombatWin &&
    pathname !== "/combat" &&
    !dialogOptions &&
    !claimable?.isReady;
  const isStuck = canOfferSkip && stuckKey === lessonKey;
  // Like the shortcut, the skip stays out from under a dialog the player has open.
  const isSkipShown = isStuck && !isModalDialogOpen;
  // In a phone battle a step that only
  // coaches shows its instruction alone, which carries the facts, so the field and the
  // controls stay visible. A step pointing at a control keeps the reason for it, and a
  // rematch's instruction only says to win, so its advice stays too.
  const hidesLeadInFight =
    pathname === "/combat" &&
    !!currentTutorialStep.action &&
    !currentTutorialStep.elementIds?.length &&
    currentTutorialStep.title !== TUTORIAL_REMATCH_TITLE;
  const leadClassName = cn(
    "text-base leading-relaxed",
    hidesLeadInFight && "max-md:hidden",
  );

  // The lesson's own trip, answer and claim, and its skip. Until they are offered they
  // are previewed unseen, so they arrive without moving the dock.
  // A lesson on the Quests tab marks the tab, where its answer or reward waits.
  const hasRetry = !!retryQuestId;
  const reopensVillageChooser =
    !!dialogOptions && isVillageChoice && isVillageChooserHidden;
  // A scene's answer or reward is given in the lesson itself away from the scene.
  const isSceneElsewhere =
    !!currentTutorialStep.scenePage && highlight?.stepId !== currentTutorialStep.id;
  // So is the answer to whoever speaks in the lesson itself.
  const isAnsweredHere =
    isSceneElsewhere ||
    (currentTutorialStep.advanceOn === "questDialog" &&
      !currentTutorialStep.scenePage &&
      !currentTutorialStep.teachOnPage);
  const hasShortcut =
    !currentTutorialStep.questsTab &&
    (hasRetry ||
      reopensVillageChooser ||
      (!!autoTravelHref && !!currentTutorialStep.autoTravelLabel) ||
      (!!dialogOptions && !isVillageChoice) ||
      !!claimable);
  const renderShortcuts = (isPreview: boolean) => (
    <>
      {autoTravelHref && currentTutorialStep.autoTravelLabel && (
        <DockHighlight
          // The trip button is the action of a step that sends the player somewhere, until
          // a page control takes over.
          active={
            !isPreview &&
            (currentTutorialStep.advanceOn === "travelArrive" ||
              !!currentTutorialStep.onArrival) &&
            highlight?.stepId !== currentTutorialStep.id
          }
        >
          <Button
            size="lg"
            className="w-full"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (confirmedTravelHref) setConfirmedTravelHref(confirmedTravelHref);
              router.push(autoTravelHref);
            }}
          >
            <MapPin className="mr-2 h-5 w-5" aria-hidden="true" />
            {currentTutorialStep.autoTravelLabel}
          </Button>
        </DockHighlight>
      )}
      {retryQuestId && (
        <Button
          size="lg"
          decoration="gold"
          className="w-full"
          disabled={isRetrying || userData?.status !== "AWAKE"}
          onClick={() => retryBattle({ questId: retryQuestId })}
        >
          <RotateCcw className="mr-2 h-5 w-5" aria-hidden="true" />
          {isRetrying ? "Retrying..." : "Retry battle"}
        </Button>
      )}
      {reopensVillageChooser && (
        <Button
          ref={isPreview ? undefined : reopenVillageChooserRef}
          size="lg"
          decoration="gold"
          className="w-full"
          onClick={() => setIsVillageChooserHidden(false)}
        >
          Choose your village
        </Button>
      )}
      {dialogOptions && !isVillageChoice && (
        <div>
          <h3 className="mb-2 flex items-center text-base font-semibold">
            Your answer
            {isCheckingRewards && (
              <Loader2
                className="ml-2 inline h-4 w-4 shrink-0 animate-spin"
                aria-label="Loading"
              />
            )}
          </h3>
          <DockHighlight active={!isPreview && isAnsweredHere}>
            <div className="flex flex-wrap gap-2">
              {isExamChoice ? (
                <ExamVillageButton
                  key={relatedQuest?.userQuest.id}
                  options={dialogOptions.options}
                  isPending={isCheckingRewards}
                  checkRewards={checkRewards}
                />
              ) : (
                !isCheckingRewards &&
                dialogOptions.options.map((entry, index) => (
                  <Button
                    key={`${index}-${entry.text}`}
                    variant={isQuestOverlay ? "outline" : "default"}
                    size="lg"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      checkRewards({
                        questId: dialogOptions.questId,
                        nextObjectiveId: dialogChoiceContentId(
                          entry.nextObjectiveId,
                          dialogOptions.objectiveId,
                        ),
                      });
                    }}
                    className="h-auto min-h-10 min-w-[120px] flex-1 px-4 py-2 text-balance whitespace-normal"
                  >
                    {entry.text}
                  </Button>
                ))
              )}
            </div>
          </DockHighlight>
        </div>
      )}
      {claimable && (
        <div className="bg-muted/40 rounded-lg border p-3">
          {claimable.isReady ? (
            <DockHighlight active={!isPreview && isSceneElsewhere}>
              <Button
                size="lg"
                decoration="gold"
                // A claim names every reward, so a long one wraps inside the dock.
                className="h-auto min-h-10 w-full px-4 py-2 text-left text-balance whitespace-normal"
                disabled={isCheckingRewards}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  checkRewards({ questId: claimable.questId });
                }}
              >
                {isCheckingRewards ? (
                  <Loader2
                    className="mr-2 h-5 w-5 shrink-0 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Gift className="mr-2 h-5 w-5 shrink-0" aria-hidden="true" />
                )}
                {isCheckingRewards ? "Claiming" : claimable.label}
              </Button>
            </DockHighlight>
          ) : (
            <p className="text-muted-foreground text-base">
              Objective: {parseHtml(claimable.text || "Complete the task.")}
            </p>
          )}
        </div>
      )}
    </>
  );

  // Next, or the skip a stuck player is offered.
  const renderNextRow = (isSkip: boolean) => (
    <div className="flex items-center justify-end gap-3">
      {isSkip && <span className="text-muted-foreground text-sm">Stuck here?</span>}
      {/* The highlight stays lit on the page, so the nudge leaves it undimmed, and the
      hand keeps to the button's edge, clear of the call to action's words above it. */}
      <DockHighlight
        active={!isSkip && isNextNudged}
        dimsPage={false}
        pointerClassName="right-1"
      >
        <Button
          ref={isSkip ? undefined : nextButtonRef}
          size="lg"
          variant={isSkip ? "outline" : "default"}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleNextStep();
          }}
        >
          {isSkip && !currentTutorialStep.showNextButton
            ? "Skip this step"
            : (currentTutorialStep.nextLabel ??
              (stepNumber === TUTORIAL_STEPS.length - 1 ? "Finish" : "Next"))}
          <ArrowRight className="ml-2 h-5 w-5" />
        </Button>
      </DockHighlight>
    </div>
  );

  // Keep the instruction as plain text unless it can reveal a control or restore pointers.
  const showInstructed = (() => {
    if (sceneLead || isArrivalTimer) return;
    if (isHighlightNext) {
      if (!nudgesNext || !lessonKey) return;
      return () => {
        setIdleKey(lessonKey);
        nextButtonRef.current?.focus({ preventScroll: true });
      };
    }
    // A fallback keeps the scene in view without marking a control.
    if (highlight?.stepId === currentTutorialStep.id && !highlight.isRevealed)
      return () => showTarget(highlight.element);
    if (!canBringBackPointers || isHospitalized) return;
    return () => {
      focusOnRestore.current = true;
      bringBackPointers();
      swellRing();
    };
  })();

  // Grows with every reason to swell the ring: a wrong press in a fight, a wait or a tap.
  const swells = (fightNudge?.key ?? 0) + (ringNudge ?? 0);

  const hasFooter = (isShortcutShown && hasShortcut) || isHighlightNext || isSkipShown;

  // Keep the live spotlight mounted. Never fold away a required choice or recovery action.
  const pointed =
    highlight?.stepId === currentTutorialStep.id &&
    !highlight.isRevealed &&
    !getHighlightScrollDirection(highlight, window.innerHeight);
  // Later XP checks leave the bell unmarked unless help is requested.
  const suggestMenu =
    currentTutorialStep.fadedPointers &&
    !currentTutorialStep.requiresGameMenu &&
    pathname !== currentTutorialStep.fadedPointers.gameMenuEntryPage &&
    !rightSideBarOpen;
  const worldCue =
    isWorldCentric &&
    !isQuestOverlay &&
    !isHospitalized &&
    !hasFooter &&
    !currentTutorialStep.questsTab &&
    !currentTutorialStep.showNextButton &&
    !currentTutorialStep.screen &&
    !reopensVillageChooser
      ? worldLessonCue(
          currentTutorialStep,
          suggestMenu ? GAME_MENU_BUTTON_ID : pointed ? highlight.elementId : undefined,
          isModalDialogOpen,
        )
      : undefined;

  const handIn =
    postTutorialQuest &&
    isQuestComplete(postTutorialQuest.userQuest.quest, postTutorialQuest.tracker)
      ? getVillageEncounter(postTutorialQuest.userQuest.quest, userData)?.handIn
      : undefined;
  // Keep the spotlight first in both fragments so finding the pin switches cards
  // without unmounting the tracker and clearing the target it just found.
  return (
    <>
      {handIn &&
        focus?.countsFor &&
        focus.questId === postTutorialQuest?.userQuest.questId &&
        pathname === "/travel" &&
        storySpotlight}
      {userData?.playedBefore &&
        userData.rank === "STUDENT" &&
        !hasDeclinedExpress &&
        stepNumber < EXPRESS_TRIALS_EXAM_STEP &&
        createPortal(
          <ExpressTrialsScreen
            examStep={EXPRESS_TRIALS_EXAM_STEP}
            landingPage={EXPRESS_TRIALS_LANDING}
            onDecline={() => setHasDeclinedExpress(true)}
          />,
          document.body,
        )}
      {currentStep?.screen &&
        userData?.tutorialActive &&
        createPortal(
          <TutorialScreen
            kind={currentStep.screen}
            onContinue={() => handleNextStep()}
          />,
          document.body,
        )}
      {!showOrderingDialog &&
        !showCancelConfirmDialog &&
        dialogOptions &&
        isVillageChoice &&
        !isVillageChooserHidden &&
        createPortal(
          <ExamVillageChooser
            key={relatedQuest?.userQuest.id}
            options={dialogOptions.options}
            isPending={isCheckingRewards}
            onHide={() => setIsVillageChooserHidden(true)}
            guide={
              typeof currentTutorialStep.description === "string"
                ? parseHtml(currentTutorialStep.description)
                : currentTutorialStep.description
            }
            checkRewards={checkRewards}
          />,
          document.body,
        )}
      {highlight &&
        highlight.stepId === currentTutorialStep.id &&
        !highlight.isRevealed &&
        !showCancelConfirmDialog && (
          // The real control under the hole takes the press.
          <Spotlight
            box={highlight}
            scene={highlight.scene}
            marks={marks}
            ping={showPointer}
            pointer={
              showPointer &&
              !isNextNudged &&
              highlight.elementId !== "tutorial-sanctuary-pup" &&
              highlight.elementId !== "tutorial-stats-distribution"
            }
            shape={highlight.shape}
            pin={highlight.pin}
            holeClassName="pointer-events-none bg-transparent"
            onPress={isHighlightNext ? () => handleNextStep() : undefined}
            nudge={swells > 0 ? swells : undefined}
          />
        )}

      {/* Assistant panel */}
      {!showOrderingDialog && !showCancelConfirmDialog && (
        <AssistantDialog
          title={currentTutorialStep.title}
          eyebrow={isQuestOverlay ? "Active quest" : chapterEyebrow}
          progress={isQuestOverlay ? undefined : chapterProgress}
          stepId={currentTutorialStep.id}
          worldCue={worldCue}
          isCombat={
            pathname === "/combat" &&
            !!currentTutorialStep.elementIds?.some((id) =>
              id.startsWith("tutorial-combat-"),
            )
          }
          // A fight's instructions are short and change with every action, so they stay
          // open; a rematch's advice and the post-battle result step can fold to clear
          // the page. Fold state is scoped by route and dialog layer so folding or
          // opening a multi-page step (such as post-battle Continue to /profile) or a
          // modal dialog does not carry across to another page or layer.
          foldKey={
            pathname === "/combat" &&
            currentTutorialStep.title !== TUTORIAL_REMATCH_TITLE &&
            !currentTutorialStep.elementIds?.some((id) => COMBAT_RESULT_IDS.has(id))
              ? undefined
              : `${currentTutorialStep.id}:${foldScope}`
          }
          action={
            isQuestOverlay || (isWorldCentric && isHighlightNext)
              ? undefined
              : (sceneLead?.action ?? stepAction)
          }
          nudge={isQuestOverlay ? undefined : fightNudge}
          onAction={showInstructed}
          isBusy={isDisablingTutorial}
          errorMessage={disableTutorialError}
          onOpenDisableModal={
            currentTutorialStep.afterAction && currentTutorialStep.showNextButton
              ? undefined
              : openDisableModal
          }
          disableLabel={disableLabel}
          characterImage={currentTutorialStep.speaker?.image ?? characterImage}
          dodgeHighlight={panelDodgesHighlight}
          startFolded={panelCrowdsHighlight}
          onOpenOrderingDialog={() => setShowOrderingDialog(true)}
          showOrderingButton={showPostTutorialQuest}
          footer={
            hasFooter ? (
              <>
                {isShortcutShown && hasShortcut && renderShortcuts(false)}
                {(isHighlightNext || isSkipShown) && renderNextRow(isSkipShown)}
              </>
            ) : undefined
          }
          pendingFooter={
            (!isShortcutShown && hasShortcut) || (canOfferSkip && !isSkipShown) ? (
              <>
                {!isShortcutShown && hasShortcut && renderShortcuts(true)}
                {canOfferSkip && !isSkipShown && renderNextRow(true)}
              </>
            ) : undefined
          }
          lead={
            spokenWords === "lesson" ? undefined : (
              <>
                {currentTutorialStep.speaker && (
                  <p className="text-primary text-sm font-semibold">
                    {currentTutorialStep.speaker.name}
                  </p>
                )}
                {!isQuestOverlay &&
                  !currentTutorialStep.quoteObjective &&
                  !spokenWords &&
                  !sceneOwnsVoice &&
                  !isScenePlaying &&
                  !currentTutorialStep.screen && (
                    <DialogueVoice
                      layer="lesson"
                      lessonId={currentTutorialStep.id}
                      delayMs={isWorldCentric ? 300 : 0}
                      line={elementDescription ?? currentTutorialStep.description}
                    />
                  )}
                <StepDescription
                  description={elementDescription ?? currentTutorialStep.description}
                  className={leadClassName}
                />
                {currentTutorialStep.id === "exam-walk" &&
                  !currentTutorialStep.wayHref &&
                  userData?.activePetId && (
                    <details className={leadClassName}>
                      <summary className="cursor-pointer font-semibold">
                        Bring your companion
                      </summary>
                      Once its portrait is ready, your companion acts on its own. Enable{" "}
                      <b>Join me in battle</b> in <b>Profile → Pet</b> → <b>Battle</b>.
                    </details>
                  )}
              </>
            )
          }
        >
          {currentTutorialStep.quoteObjective &&
            spokenWords !== "objective" &&
            activeRelatedObjective?.description && (
              <blockquote className="border-primary bg-muted/40 border-l-4 py-2 pr-3 pl-3 text-base leading-relaxed italic">
                {!sceneOwnsVoice && (
                  <DialogueVoice
                    layer="lesson"
                    lessonId={currentTutorialStep.id}
                    line={activeRelatedObjective.description}
                  />
                )}
                {parseHtml(activeRelatedObjective.description)}
              </blockquote>
            )}
          {isQuestOverlay &&
            postTutorialQuest?.userQuest.quest.content.objectives &&
            (handIn && userData?.status === "AWAKE" ? (
              <EncounterTravelButton
                questId={postTutorialQuest.userQuest.questId}
                journey={encounterJourney(
                  postTutorialQuest.userQuest.quest,
                  postTutorialQuest.tracker,
                )}
                fallback={handIn.label}
              />
            ) : (
              <PostTutorialQuestObjectives
                postTutorialQuest={postTutorialQuest}
                userData={userData}
                checkRewards={checkRewards}
              />
            ))}
        </AssistantDialog>
      )}

      {/* Quest Type Ordering Dialog */}
      <Dialog open={showOrderingDialog} onOpenChange={setShowOrderingDialog}>
        <DialogContent className="z-[70] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Quest Priority Order</DialogTitle>
            <DialogDescription>
              Drag to reorder which quest types should be shown first in the assistant.
            </DialogDescription>
          </DialogHeader>
          <SortableList
            items={questTypePriority.map((type) => ({
              id: type,
              label: capitalizeFirstLetter(type),
            }))}
            onReorder={(items: SortableItem[]) => {
              setQuestTypePriority(items.map((item) => item.id as QuestType));
            }}
            className="max-h-[60vh] overflow-y-auto"
          />
          <div className="mt-4 flex justify-between">
            <Button
              variant="outline"
              onClick={() => {
                setQuestTypePriority([...OrderedQuestTypesInTutorial]);
              }}
            >
              Reset to Default
            </Button>
            <Button onClick={() => setShowOrderingDialog(false)}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Cancel Tutorial Confirmation Dialog */}
      <CancelTutorialConfirmDialog
        open={showCancelConfirmDialog}
        onOpenChange={setShowCancelConfirmDialog}
        onConfirm={() => void handleDisableTutorial()}
        isPending={isDisablingTutorial}
        errorMessage={disableTutorialError}
        {...skipLoss}
      />
    </>
  );
};

/**
 * A guided lesson's step in the tutorial assistant: the same lesson panel, spotlight,
 * hand pointer and placement as the main tutorial, with the step supplied by the scene
 * that registered it. Its target is only revealed, never centred, so a game table stays
 * in view around it, and taps fall through the ring to the real control. A blocking
 * step waits for an answer in the footer and dims the page in management mode.
 */
const GuidedLessonAssistant: React.FC<{ step: GuidedLessonStep }> = ({ step }) => {
  const pathname = usePublicPathname();
  // With hints off the puzzle still needs room for its actions, but no spotlight.
  const fieldOnly = pathname === "/combat" && !step.blocking && !step.target;
  const selector = fieldOnly ? "#tutorial-combat-field" : step.target;
  const placedTarget = React.useMemo(
    () => (selector ? { id: step.id, selector } : null),
    [step.id, selector],
  );
  const { highlight, panelDodgesHighlight, panelCrowdsHighlight } =
    useHighlightPlacement({
      step: placedTarget,
      enabled: true,
      find: (target) =>
        findGuidedTarget(target.selector) ??
        findCombatActionsTab(target.selector.slice(1)),
      revealOnly: true,
      // Toggling hints must leave the same space for reviewing earlier turns.
      includeTimeline: true,
      pathname,
    });
  // A blocking step takes the keyboard focus, so its answers are one Tab away.
  React.useEffect(() => {
    if (!step.blocking) return;
    document
      .getElementById(TUTORIAL_ASSISTANT_PANEL_ID)
      ?.querySelector<HTMLElement>("[data-guided-footer] button:not(:disabled)")
      ?.focus({ preventScroll: true });
  }, [step.id, step.blocking]);
  const box = step.target && highlight?.stepId === step.id ? highlight : null;
  const marks = useGuidedMarks(step);
  const { ringNudge, showTarget } = useRingNudge(step.id);
  return (
    <>
      {box && !step.blocking ? (
        <Spotlight
          box={box}
          scene={box.scene}
          marks={marks}
          shape={box.shape}
          pin={box.pin}
          holeClassName="pointer-events-none bg-transparent"
          nudge={ringNudge}
        />
      ) : null}
      {step.blocking
        ? createPortal(
            // Below the open lesson's dock (z-[61]), taking the page's taps; the cards
            // the notice names stay uncovered and marked.
            <div
              data-battle-focus-layer
              data-guided-lesson-block=""
              aria-hidden="true"
              className="fixed inset-0 z-[60]"
            >
              <SpotlightMarks marks={marks} />
            </div>,
            document.body,
          )
        : null}
      <AssistantDialog
        title={step.title}
        eyebrow={step.eyebrow}
        progress={step.progress}
        stepId={step.id}
        // A blocking step waits for an answer to its text, which stays open.
        foldKey={step.blocking ? undefined : step.id}
        action={step.action}
        onAction={box ? () => showTarget(box.element) : undefined}
        lead={step.lead}
        dodgeHighlight={panelDodgesHighlight}
        startFolded={panelCrowdsHighlight}
        footer={
          step.footer ? <div data-guided-footer="">{step.footer}</div> : undefined
        }
      />
    </>
  );
};

/** A step's description: Lemu's words with their inline markup, or a node as written. */
const StepDescription: React.FC<{
  description: TutorialStepConfig["description"];
  className?: string;
}> = ({ description, className }) =>
  typeof description === "string" ? (
    <p className={className}>{parseHtml(description)}</p>
  ) : (
    <div className={className}>{description}</div>
  );

/**
 * Lemu, or whoever speaks in the lesson, in a column down the card's left side,
 * facing the text on a tint that fades into the card behind a tapered divider. She
 * stands at the column's foot, as tall as it allows from just below its top, placed by
 * her raised hand: it always reaches half a rem past the divider, into the text's left
 * padding without covering the words. A shorter lesson draws her smaller, so she steps
 * less past the card's left edge.
 */
const AssistantPortrait: React.FC<{ image: string }> = ({ image }) => (
  <div
    aria-hidden="true"
    data-tutorial-portrait
    className="from-primary/10 relative w-1/5 max-w-36 min-w-[4.5rem] shrink-0 rounded-bl-xl bg-linear-to-r to-transparent"
  >
    <span className="via-primary/50 absolute inset-y-4 right-0 w-px bg-linear-to-b from-transparent to-transparent" />
    <Image
      src={image}
      width={512}
      height={768}
      alt=""
      // Her whole figure at its own proportions. Mirrored, her hand ends 85% across the
      // picture, so moving it right by the remaining 15% of its width stands the hand at
      // its box's right edge, half a rem past the divider. The width cap keeps a tall
      // lesson's picture from stepping out of the dock's margin to the screen.
      className="pointer-events-none absolute top-2 -right-2 bottom-0 h-[calc(100%-0.5rem)] w-auto max-w-[calc((100%_+_0.5rem)/0.55)] translate-x-[15%] scale-x-[-1] object-contain object-bottom drop-shadow-md select-none"
    />
  </div>
);

/** A caption follows the visible control so a detour or confirmation cannot repeat stale advice. */
const worldGuidance = (step: TutorialStepConfig | undefined, target: string) => {
  if (!step) return;
  const line =
    step.worldGuidance?.[target] ??
    step.elementDescriptions?.[target] ??
    (step.explainInWorld ? step.description : undefined);
  return line
    ? {
        lessonId: step.id,
        speaker: step.speaker?.name ?? "Lemu",
        line: dialogueText(line),
      }
    : undefined;
};

/** A single marked control speaks for itself. Keep quantities, choices and
 * unaided combat advice readable without opening the whole lesson. */
const worldLessonCue = (
  step: TutorialStepConfig,
  target: string | undefined,
  inDialog: boolean,
) => {
  if (!target) {
    if (inDialog) return "marker";
    if (step.page === "/combat") return step.action ? "hint" : "marker";
    if ((step.fadedPointers || step.autoTravelLabel) && step.action) return "hint";
    return;
  }
  if (target === "tutorial-itemshop-confirmPurchase-proceed") return "hint";
  const guidance = worldGuidance(step, target);
  if (guidance) return guidance;
  if (target === "tutorial-travel-sector") return;
  if (
    target === "tutorial-return-to-sector" ||
    target === "tutorial-specialization-options" ||
    target === "tutorial-stats-distribution" ||
    target === "battle-ai-control"
  )
    return "hint";
  if (step.wayHref || step.page === "/combat") return "marker";
  if (
    step.advanceOn === "petAdopt" ||
    target === "tutorial-globe-target" ||
    target === "tutorial-Global"
  )
    return "hint";
  return "marker";
};

/**
 * The tutorial lesson inside the Activity dock: a header naming the chapter and
 * a progress bar, so a player always knows where they are in the trials, then
 * scrolling text above the call to action and the controls that answer it.
 */
const AssistantDialog: React.FC<{
  worldCue?: WorldLessonCue;
  title: string;
  eyebrow?: string;
  progress?: { position: number; total: number };
  stepId?: string;
  isCombat?: boolean;
  action?: string;
  /** Shows the control the call to action names; see `CoachCard`. */
  onAction?: () => void;
  /** Why the player's last press did nothing; see `CoachCard`. */
  nudge?: { key: number; text: string };
  /** What Lemu says, shown above the call to action. */
  lead?: React.ReactNode;
  children?: React.ReactNode;
  /** Controls that answer the step, kept in view under the scrolling text. */
  footer?: React.ReactNode;
  /**
   * Controls the footer will offer later. Until then they are measured unseen, so the page
   * and what it points at already leave them room, and their arrival covers nothing.
   */
  pendingFooter?: React.ReactNode;
  onOpenDisableModal?: () => void;
  /** Accessible name of the close button that calls `onOpenDisableModal`. */
  disableLabel?: string;
  characterImage?: string;
  onOpenOrderingDialog?: () => void;
  showOrderingButton?: boolean;
  /** Anchor to the top instead, to uncover a highlight it would otherwise sit on. */
  dodgeHighlight?: PanelDodge;
  /** Open with the text folded, where the whole lesson would cover its highlight. */
  startFolded?: boolean;
  isBusy?: boolean;
  errorMessage?: string;
  /** Folds the lead on a narrow dock once the player turns to the page; see `CoachCard`. */
  foldKey?: string;
}> = ({
  title,
  eyebrow,
  progress,
  stepId,
  worldCue,
  isCombat,
  action,
  onAction,
  nudge,
  lead,
  children,
  footer,
  pendingFooter,
  onOpenDisableModal,
  disableLabel = "Skip tutorial",
  characterImage,
  onOpenOrderingDialog,
  showOrderingButton,
  dodgeHighlight,
  startFolded,
  isBusy = false,
  errorMessage,
  foldKey,
}) => {
  const sectionRef = React.useRef<HTMLElement>(null);
  const world = useActiveLayout() === "sector";
  const lemuImage = characterImage || IMG_URL_ASSISTANT;
  // A speaker already standing in the page's quest scene is not shown twice.
  const isSpeakerInScene = useAtomValue(sceneCharactersAtom).some((scene) =>
    scene.includes(lemuImage),
  );
  const hasPendingFooter = !!pendingFooter;
  // The dock is fixed over the foot of the page; while a lesson is open the game
  // layouts pad their content by the height it may grow to, so whatever it covers can be
  // scrolled clear of it.
  React.useLayoutEffect(() => {
    const dock = sectionRef.current?.closest<HTMLElement>("[data-activity-dock]");
    if (!dock) return;
    const root = document.documentElement;
    const reserve = () =>
      root.style.setProperty(
        "--activity-dock-space",
        `${dock.offsetHeight + getPendingFooterHeight(dock)}px`,
      );
    reserve();
    const observer = new ResizeObserver(reserve);
    observer.observe(dock);
    const pending = dock.querySelector("[data-tutorial-pending-footer]");
    if (pending) observer.observe(pending);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--activity-dock-space");
    };
  }, [hasPendingFooter]);
  return (
    <section
      ref={sectionRef}
      id={TUTORIAL_ASSISTANT_PANEL_ID}
      data-tutorial-step={stepId}
      data-dodge-highlight={!!dodgeHighlight || undefined}
      data-dodge-side={typeof dodgeHighlight === "string" ? dodgeHighlight : undefined}
      aria-label={`Tutorial: ${title}`}
      aria-live="polite"
      className="pointer-events-auto"
    >
      <CoachCard
        key={stepId}
        worldCue={worldCue}
        compact={world ? (isCombat ? "combat" : "world") : undefined}
        title={title}
        eyebrow={eyebrow}
        progress={progress}
        action={action}
        onAction={onAction}
        nudge={nudge}
        lead={lead}
        footer={
          pendingFooter ? (
            <>
              {footer}
              {/* Its negative margin cancels the gap the footer leaves above its last row,
              so the preview takes no room; the gap it brings is measured with it. */}
              <div aria-hidden className="relative -mt-3 @max-[34rem]/dock:-mt-2">
                <div
                  inert
                  data-tutorial-pending-footer=""
                  className="invisible absolute inset-x-0 top-0 space-y-3 pt-3 @max-[34rem]/dock:space-y-2 @max-[34rem]/dock:pt-2"
                >
                  {pendingFooter}
                </div>
              </div>
            </>
          ) : (
            footer
          )
        }
        onDismiss={onOpenDisableModal}
        dismissLabel={disableLabel}
        portrait={
          world || isSpeakerInScene ? undefined : (
            <AssistantPortrait image={lemuImage} />
          )
        }
        isBusy={isBusy}
        errorMessage={errorMessage}
        foldKey={foldKey}
        startFolded={startFolded}
      >
        {children}
        {showOrderingButton && onOpenOrderingDialog && (
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenOrderingDialog();
              }}
              className="opacity-60 hover:opacity-100"
              title="Sort quest priorities"
            >
              <Settings2 className="mr-1 h-4 w-4" />
              <span className="text-sm">Priority</span>
            </Button>
          </div>
        )}
      </CoachCard>
    </section>
  );
};

/**
 * Confirmation before the tutorial is skipped: it names what the player gives up and
 * leaves keeping the lessons as the default. "Keep training" is the filled button where a
 * confirmation's answer usually sits, and holds the focus, so a reflexive tap or Enter keeps
 * the lessons; skipping takes the quiet button opposite.
 */
const CancelTutorialConfirmDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  isPending: boolean;
  errorMessage?: string;
  /** Lessons from the current one to the end. */
  lessonsLeft: number;
  /** What those lessons teach; see `getTutorialTopicsAhead`. */
  topics: readonly string[];
}> = ({
  open,
  onOpenChange,
  onConfirm,
  isPending,
  errorMessage,
  lessonsLeft,
  topics,
}) => {
  const keepTrainingRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isPending) onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        className="z-[70] sm:max-w-md"
        closeDisabled={isPending}
        aria-busy={isPending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keepTrainingRef.current?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (isPending) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (isPending) event.preventDefault();
        }}
      >
        <div className="flex gap-4">
          <div className="min-w-0 flex-1 space-y-4">
            <DialogHeader>
              <DialogTitle>Skip the Academy Trials?</DialogTitle>
              <DialogDescription className="pt-2">
                {lessonsLeft === 1
                  ? "1 lesson is still ahead."
                  : `${lessonsLeft} lessons are still ahead.`}{" "}
                Skipping them turns off:
              </DialogDescription>
            </DialogHeader>
            <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
              {topics.length > 0 && <li>Lessons on {formatConjunctionList(topics)}</li>}
              <li>The pointer that shows what to tap next</li>
            </ul>
            <p className="text-muted-foreground text-sm">
              The trials also bring the experience you need for the Genin exam, so we{" "}
              <strong>highly recommend</strong> finishing them. If you change your mind,
              you can turn the tutorial back on from the support button.
            </p>
            {errorMessage && !isPending && (
              <p role="alert" className="text-destructive text-sm">
                {errorMessage}
              </p>
            )}
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                disabled={isPending}
                onClick={onConfirm}
                className="text-muted-foreground hover:text-foreground -ml-3 font-normal"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span role="status" aria-live="polite">
                      Disabling
                    </span>
                  </>
                ) : (
                  "Skip tutorial"
                )}
              </Button>
              <Button
                ref={keepTrainingRef}
                disabled={isPending}
                onClick={() => onOpenChange(false)}
              >
                Keep training
              </Button>
            </div>
          </div>
          <Image
            src={IMG_URL_ASSISTANT}
            width={256}
            height={384}
            alt=""
            aria-hidden="true"
            className="pointer-events-none h-40 w-auto shrink-0 self-end object-contain drop-shadow-lg select-none max-sm:hidden"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** The guided quest's objectives, with its reward once every objective is done. */
const PostTutorialQuestObjectives: React.FC<{
  postTutorialQuest: PostTutorialQuest;
  userData:
    | { status: string; userId: string; sector: number; tutorialActive: boolean }
    | undefined;
  checkRewards: ReturnType<typeof useCheckRewards>["checkRewards"];
}> = ({ postTutorialQuest, userData, checkRewards }) => {
  const { userQuest, tracker } = postTutorialQuest;
  const { quest } = userQuest;
  const placements = useQuestWalkPlacements(quest, userData);
  return (
    <>
      <div className={OBJECTIVE_GRID}>
        <QuestObjectives
          quest={quest}
          placements={placements}
          tracker={tracker}
          checkRewards={() => checkRewards({ questId: quest.id })}
        />
      </div>
      {isQuestComplete(quest, tracker) &&
        !userQuest.completed &&
        userData?.status === "AWAKE" && (
          <Button
            onClick={() => {
              checkRewards({
                questId: quest.id,
              });
            }}
            className="w-full"
          >
            <Sparkles className="mr-2 h-5 w-5" />
            Collect Reward
          </Button>
        )}
    </>
  );
};

/**
 * Turns the tutorial off for the player who asked, and keeps the confirmation open with an
 * error when it fails. Answers that arrive after an account or step change are ignored.
 */
const useDisableTutorial = (
  userData: { userId: string; tutorialOn: boolean; tutorialStep: number } | undefined,
  updateUser: ReturnType<typeof useUserDataSelector>["updateUser"],
  tutorialIdentityRef: TutorialIdentityRef,
) => {
  // Mutation to disable tutorial
  const { mutateAsync: disableTutorial } = api.profile.updatePreferences.useMutation();
  const disableTutorialLockRef = React.useRef(false);
  const [isDisablingTutorial, setIsDisablingTutorial] = useState(false);
  const [disableTutorialError, setDisableTutorialError] = useState<string>();
  const [showCancelConfirmDialog, setShowCancelConfirmDialog] = useState(false);

  const handleDisableTutorial = async () => {
    if (disableTutorialLockRef.current) return;
    if (!userData?.userId || userData.tutorialOn !== true) return;

    const request = { userId: userData.userId, tutorialStep: userData.tutorialStep };
    disableTutorialLockRef.current = true;
    setDisableTutorialError(undefined);
    setIsDisablingTutorial(true);

    await disableTutorial({ tutorialOn: false })
      .then(async (result) => {
        const identity = tutorialIdentityRef.current;
        const isCurrentTutorial =
          identity.userId === request.userId &&
          identity.tutorialStep === request.tutorialStep;
        if (!isCurrentTutorial) return;
        if (!result.success) {
          setDisableTutorialError(result.message);
          return;
        }

        await updateUser((current) =>
          current.userId === request.userId ? { tutorialOn: false } : undefined,
        );
        if (tutorialIdentityRef.current.userId !== request.userId) {
          return;
        }
        setShowCancelConfirmDialog(false);
      })
      .catch(() => {
        const identity = tutorialIdentityRef.current;
        if (
          identity.userId === request.userId &&
          identity.tutorialStep === request.tutorialStep
        ) {
          setDisableTutorialError(
            "We couldn't turn off the tutorial. Your progress is unchanged; please try again.",
          );
        }
      })
      .finally(() => {
        disableTutorialLockRef.current = false;
        setIsDisablingTutorial(false);
      });
  };
  return {
    isDisablingTutorial,
    disableTutorialError,
    showCancelConfirmDialog,
    setShowCancelConfirmDialog,
    handleDisableTutorial,
  };
};

/**
 * Whether the collapsed lesson launcher should step up to the top of the viewport to clear
 * `target` and its pointing hand, judged from where the launcher rests and provided the
 * target stays clear of where the launcher lands. Caches the resting launcher geometry
 * (`rect`, `dodgeTop`, `insetKey`) so target movements do not re-measure it; invalidates on
 * viewport resize, launcher size changes, dock side switches, and mobile bottom-bar or
 * font-scale changes.
 */
const useCollapsedLauncherDodge = (
  dodgeRef: React.RefObject<HTMLSpanElement | null>,
  target: CollapsedLessonTarget | null,
  hasAction: boolean,
) => {
  // Caches `{ rect, dodgeTop, insetKey }` while the launcher is at rest so moving targets
  // do not re-read its layout box.
  const restRef = useRef<{ rect: DOMRect; dodgeTop: number; insetKey: string } | null>(
    null,
  );
  const hasTargetRef = useRef(false);
  // Bumping `generation` forces `useLayoutEffect` to re-measure even when `active` was
  // already `false`.
  const [dodge, setDodge] = useState({ active: false, generation: 0 });
  const isOffscreen =
    !!target && !!getHighlightScrollDirection(target.box, window.innerHeight);
  const dodges = dodge.active && !isOffscreen;

  useEffect(() => {
    const dock = dodgeRef.current?.closest("[data-activity-dock]");
    const readSize = () => {
      const rect = (
        dock?.querySelector("[data-lesson-launcher]") ?? dock
      )?.getBoundingClientRect();
      return rect ? { width: rect.width, height: rect.height } : null;
    };
    const remeasure = () => {
      restRef.current = null;
      setDodge((prev) =>
        hasTargetRef.current || prev.active
          ? { active: false, generation: prev.generation + 1 }
          : prev,
      );
    };
    window.addEventListener("resize", remeasure, { passive: true });
    let lastSize = readSize();
    const observer =
      dock && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const size = readSize();
            if (
              !size ||
              (lastSize &&
                lastSize.width === size.width &&
                lastSize.height === size.height)
            )
              return;
            lastSize = size;
            remeasure();
          })
        : null;
    // Observe only `data-dock-side` and `data-mobile-activity-nav` (avoiding
    // `documentElement` `style` churn); `insetKey` catches `--game-bottom-nav-h` and
    // `--font-scale` changes on the next layout pass.
    const attrObserver =
      typeof MutationObserver !== "undefined" ? new MutationObserver(remeasure) : null;
    if (dock) {
      observer?.observe(dock);
      attrObserver?.observe(dock, {
        attributes: true,
        attributeFilter: ["data-dock-side"],
      });
    }
    attrObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-mobile-activity-nav"],
    });
    return () => {
      window.removeEventListener("resize", remeasure);
      observer?.disconnect();
      attrObserver?.disconnect();
    };
  }, [dodgeRef]);

  React.useLayoutEffect(() => {
    hasTargetRef.current = hasAction && !!target;
    if (!hasAction || !target || isOffscreen) {
      if (dodge.active) setDodge((prev) => ({ ...prev, active: false }));
      return;
    }
    const root = document.documentElement;
    const insetKey = `${root.dataset.mobileActivityNav ?? ""}|${root.style.getPropertyValue(BOTTOM_NAV_INSET_VARIABLE)}|${root.style.getPropertyValue("--font-scale")}`;
    let cached = restRef.current;
    if (cached && cached.insetKey !== insetKey) {
      restRef.current = null;
      cached = null;
      if (dodges) {
        setDodge((prev) => ({ active: false, generation: prev.generation + 1 }));
        return;
      }
    }
    if (!dodges && !cached) {
      const launcher = dodgeRef.current
        ?.closest("[data-activity-dock]")
        ?.querySelector("[data-lesson-launcher]");
      if (launcher) {
        const rect = launcher.getBoundingClientRect();
        // Zero-sized rects (hidden or unmeasured) are skipped without caching or dodging.
        if (rect.width > 0 && rect.height > 0) {
          cached = { rect, dodgeTop: getDodgedPanelMinTop(), insetKey };
          restRef.current = cached;
        }
      }
    }
    const rest = cached?.rect;
    const dodgeTop = cached?.dodgeTop ?? 0;
    const next =
      !!rest &&
      target.box.top > dodgeTop + rest.height &&
      rest.left < target.box.left + target.box.width &&
      rest.right > target.box.left &&
      rest.top < target.box.top + target.box.height + POINTER_REACH_PX &&
      rest.bottom > target.box.top - POINTER_REACH_PX;
    if (next !== dodge.active) setDodge((prev) => ({ ...prev, active: next }));
  }, [dodgeRef, hasAction, target, dodge, dodges, isOffscreen]);

  return dodges;
};

/**
 * Measures the current step's highlight and keeps it placed: scrolled into view clear of
 * the lesson, or with the lesson moved aside when scrolling cannot uncover it. The main
 * tutorial and guided lessons share it; `find` locates a step's target on the page.
 */
const useHighlightPlacement = <Step extends { id: string }>({
  step,
  enabled,
  find,
  revealOnly,
  includeTimeline = false,
  pathname,
  foldScope = pathname,
}: {
  foldScope?: string;
  step: Step | null | undefined;
  /** Off while the lesson is hidden or on another page: the last placement is kept. */
  enabled: boolean;
  find: (step: Step) => HighlightTarget | null;
  /**
   * Scroll a target only as far as needed to uncover it, rather than to the middle of
   * the screen, for scenes (a fight, a card table) that must stay in view around it.
   */
  revealOnly: boolean;
  includeTimeline?: boolean;
  pathname: string;
}) => {
  const [highlight, setHighlight] = useState<{
    stepId: string;
    /** Guided controls can lack an id, and the drawer can share one with the sidebar. */
    element: HTMLElement;
    elementId: string;
    isRevealed: boolean;
    top: number;
    left: number;
    width: number;
    height: number;
    /** The scene or panel the element is part of, which stays lit around it. */
    scene: SpotlightBox | null;
    shape: SpotlightShape;
    pin: string | undefined;
  } | null>(null);
  // Placement of the current highlight, keyed by step, element and width. One owner
  // decides where a highlight belongs, so scrolling never fights itself.
  const placementRef = React.useRef<{
    key: string;
    /** The lesson, page, dialog layer and width shared by consecutive targets. */
    stepKey: string;
    viewportHeight: number;
    attempts: number;
    settled: boolean;
    /** Page scroll when the placement latched, to tell layout shifts from the player. */
    settledScrollY: number;
    /** The dock stepped aside for this target. */
    gaveWay: boolean;
    /** Where the target's dialog stood when the dock stepped aside, to place it again if it moves. */
    dialogTop: number | null;
    /** The page gliding to the target. */
    glide: ScrollGlide | null;
  }>({
    key: "",
    stepKey: "",
    viewportHeight: 0,
    attempts: 0,
    settled: false,
    settledScrollY: 0,
    gaveWay: false,
    dialogTop: null,
    glide: null,
  });
  // Set while the panel would otherwise be sitting on top of the highlight, so
  // it can step aside. Latched per target: recomputing it from the moved panel
  // would say "no longer covered" and send it straight back.
  const [panelDodgesHighlight, setPanelDodgesHighlight] = useState<PanelDodge>(false);
  // Set while the open lesson leaves no room for the highlight above it, so its text folds.
  // Keep the fold between controls only on the same page and dialog layer.
  const [panelCrowdsHighlight, setPanelCrowdsHighlight] = useState(false);

  /** Moves the dock off a target it covers, which scrolling could not uncover. */
  const giveWay = (element: HTMLElement) => {
    const after = element.getBoundingClientRect();
    const panel = getAssistantPanelRect();
    if (!panel || !rectsOverlap(after, panel)) return;
    const minTop = getDodgedPanelMinTop();
    const root = document.documentElement;
    const dialogTop = getDodgedPanelTop(element, panel, minTop);
    if (dialogTop !== null) {
      root.style.setProperty(DODGE_TOP_PROPERTY, `${dialogTop}px`);
      setPanelDodgesHighlight(true);
    } else if (after.top > minTop + panel.height) {
      root.style.removeProperty(DODGE_TOP_PROPERTY);
      setPanelDodgesHighlight(true);
    } else {
      const place = getPanelPlaceOverDialog(element, panel, minTop);
      if (!place) return;
      root.style.setProperty(DODGE_TOP_PROPERTY, `${place.top}px`);
      setPanelDodgesHighlight(place.side);
    }
    placementRef.current.gaveWay = true;
    placementRef.current.dialogTop =
      element.closest<HTMLElement>(OPEN_DIALOG_SELECTOR)?.getBoundingClientRect().top ??
      null;
  };

  /** Moves the dock off a dialog's words and controls, to where it covers fewest of them. */
  const giveWayToDialog = (element: HTMLElement, dialog: HTMLElement) => {
    const panel = getAssistantPanelRect();
    if (!panel || !rectsOverlap(dialog.getBoundingClientRect(), panel)) return;
    const minTop = getDodgedPanelMinTop();
    const place = getPanelPlaceOverDialog(element, panel, minTop);
    if (!place) return;
    document.documentElement.style.setProperty(DODGE_TOP_PROPERTY, `${place.top}px`);
    setPanelDodgesHighlight(place.side);
    placementRef.current.gaveWay = true;
    placementRef.current.dialogTop = dialog.getBoundingClientRect().top;
  };

  // Helper function to update the highlight position
  const updateHighlightPosition = (currentStepConfig: Step) => {
    const highlightInfo = find(currentStepConfig);

    if (highlightInfo) {
      // Put the highlight where the player can actually see and press it. Three
      // things can be wrong with where it is: off screen, underneath the fixed
      // assistant panel, or just awkwardly far from where the eye expects it.
      // All three are the same correction, so one pass owns the scrolling.
      //
      // It keeps correcting until the placement is good rather than firing once:
      // a page still fetching its data lays out short, and content landing
      // underneath the target afterwards would otherwise strand it. Once the
      // placement is good it latches, so a player who then scrolls the highlight
      // away is never fought. The attempt cap stops a target that can never be
      // placed well from scrolling on every tick.
      // Width changes place the layout afresh. Height also follows a phone's toolbar
      // as the player scrolls, so it only reopens placement for an obstructed target.
      const stepKey = `${currentStepConfig.id}:${foldScope}:${window.innerWidth}`;
      const targetKey = `${stepKey}:${highlightInfo.element.id}`;
      const isNewTarget = placementRef.current.key !== targetKey;
      const isDockReturning =
        isNewTarget && !!document.querySelector('[data-dodge-highlight="true"]');
      if (isNewTarget) {
        placementRef.current.glide?.stop();
        if (placementRef.current.stepKey !== stepKey) setPanelCrowdsHighlight(false);
        // Reveal once so the lesson never fights a player's swipe.
        if (pathname === "/combat") revealBattleAction(highlightInfo.element);
        placementRef.current = {
          key: targetKey,
          stepKey,
          viewportHeight: window.innerHeight,
          attempts: 0,
          settled: false,
          settledScrollY: 0,
          gaveWay: false,
          dialogTop: null,
          glide: null,
        };
        document.documentElement.style.removeProperty(DODGE_TOP_PROPERTY);
        setPanelDodgesHighlight(false);
      }
      const placement = placementRef.current;
      const hasHeightChanged = placement.viewportHeight !== window.innerHeight;
      placement.viewportHeight = window.innerHeight;
      const isCombatResult =
        pathname === "/combat" && COMBAT_RESULT_IDS.has(highlightInfo.element.id);
      const isCombat = pathname === "/combat" && !isCombatResult;
      const isRevealOnly = (!isCombatResult && revealOnly) || !!highlightInfo.isInScene;
      if (
        isCombatResult &&
        document.documentElement.style.getPropertyValue(ACTIVITY_DOCK_WIDTH_PROPERTY)
      ) {
        document.documentElement.style.removeProperty(ACTIVITY_DOCK_WIDTH_PROPERTY);
      }
      // A fight is placed once its field has laid out, since the dock's width and the
      // scroll both follow it.
      const isFieldPending = isCombat && !fitActivityDockBesideField(includeTimeline);
      const before = highlightInfo.element.getBoundingClientRect();
      const map = getSpotlightScene(highlightInfo.element);
      const view = getPageView(highlightInfo.element);
      const scrollTop = getPageScrollTop(view);
      // Nothing is placed while the page glides; where it ends up is judged then.
      const isGliding = !!placement.glide?.isActive;
      // In a fight the action tiles under the field have to stay in view and clear of
      // the panel together with the target.
      const clear = isCombat ? withCombatActions(before, includeTimeline) : before;
      const panel = getAssistantPanelRect();
      // In a fight the AP bar must stay in view with the target.
      const timerTop = isCombat
        ? document
            .getElementById("tutorial-combat-action-timer")
            ?.getBoundingClientRect().top
        : undefined;
      const isTimerAbove = timerTop !== undefined && timerTop < view.top;
      // A hosted page shows nothing past its edges; elsewhere a bar may cover them.
      const isPastView = view.isHosted
        ? before.height <= view.bottom - view.top &&
          (before.top < view.top || before.bottom > view.bottom)
        : before.bottom < 80 || before.top > view.bottom - 80;
      const isOffscreen =
        isPastView || before.right < 0 || before.left > window.innerWidth;
      // Content that renders after the latch (a fight's jutsu row, say) can push a
      // placed target off the screen or under the panel, its action tiles below the
      // screen, or the AP bar off the top, without the player scrolling; place it again. A page that shrank
      // below the latched position pulls the scroll up to its new bottom, which is not
      // the player scrolling either.
      const isScrollClamped =
        scrollTop < placement.settledScrollY &&
        scrollTop + (view.bottom - view.top) >= (view.scroller?.scrollHeight ?? 0) - 1;
      const isOutsideResizedView =
        hasHeightChanged && (before.top < view.top || before.bottom > view.bottom);
      if (
        placement.settled &&
        (scrollTop === placement.settledScrollY ||
          isScrollClamped ||
          hasHeightChanged) &&
        ((panel && rectsOverlap(clear, panel)) ||
          (isOffscreen && placement.attempts < 5) ||
          isOutsideResizedView ||
          isTimerAbove ||
          (isCombat && clear.bottom > view.bottom))
      ) {
        placement.settled = false;
        if (hasHeightChanged) placement.attempts = 0;
      }
      // A target with no room above the lesson at the foot of the screen starts at the top,
      // and the lesson folds.
      // A dialog stays where it is however the page behind it scrolls.
      const openDialog =
        highlightInfo.element.closest<HTMLElement>(OPEN_DIALOG_SELECTOR);
      // The sector page scrolls inside its dialog frame. Only a separate modal
      // (such as a purchase confirmation inside that page) should hold the scroll.
      const dialog =
        view.scroller && openDialog?.contains(view.scroller) ? null : openDialog;
      // A dialog the window's height re-centred no longer sits where the dock stepped aside
      // from it, so the dock is placed again rather than left over its controls.
      if (
        dialog &&
        placement.gaveWay &&
        placement.dialogTop !== null &&
        Math.abs(dialog.getBoundingClientRect().top - placement.dialogTop) > 1
      )
        placement.gaveWay = false;
      if (dialog && panel && !placement.gaveWay) {
        // Beside a wide screen's dialog there is room to leave its words readable too.
        const isBeside =
          dialog.matches("[data-modal]") && window.innerWidth > panel.width * 1.5;
        if (isBeside) giveWayToDialog(highlightInfo.element, dialog);
        else if (rectsOverlap(before, panel)) giveWay(highlightInfo.element);
      }
      const isCrowded =
        !isCombat &&
        !dialog &&
        !!panel &&
        panel.bottom > window.innerHeight / 2 &&
        // A lesson beside the target, over its edge at most, leaves it readable.
        Math.min(panel.right, before.right) - Math.max(panel.left, before.left) >
          before.width / 4 &&
        before.height + 32 > panel.top - view.top;
      if (isCrowded && rectsOverlap(before, panel)) setPanelCrowdsHighlight(true);
      if (isCrowded && !placement.settled && !isGliding && placement.attempts < 5) {
        // Recheck after the lesson folds or gains its recovery controls. Keep the whole
        // target above the dock where possible, using the top edge on a short screen.
        const top = Math.max(
          view.top,
          Math.min(view.top + 16, panel.top - before.height),
        );
        if (Math.abs(before.top - top) > 1) {
          placement.attempts += 1;
          placement.glide = glidePage(view, before.top - top);
        } else {
          placement.settled = true;
          placement.settledScrollY = scrollTop;
        }
      }
      if (
        !placement.settled &&
        !isGliding &&
        placement.attempts < 5 &&
        !dialog &&
        !isCrowded &&
        !isFieldPending &&
        // A fight's offset is capped by its AP bar, so even a field taller than the
        // screen is placed there.
        (isCombat ||
          canPositionTutorialHighlight(before.height, window.innerHeight, panel?.top))
      ) {
        // The panel a control is used in comes into view with it, where there is room.
        // A scrolling Travel page can show the speaker and marker together.
        // Leave the full-window map in place when the target clears the dock.
        const travelMap =
          pathname === "/travel" && map && map.height + 32 <= view.bottom - view.top;
        const lit = travelMap
          ? map
          : highlightInfo.isInPanel
            ? getSpotlightPanel(highlightInfo.element)
            : null;
        const litFloor =
          lit && panel && lit.left < panel.right && lit.left + lit.width > panel.left
            ? Math.min(panel.top, view.bottom)
            : view.bottom;
        const isLitInView = !!lit && lit.height + 32 <= litFloor - view.top;
        // A panel taller than the room above the lesson shows from its top down, as far
        // as the target allows, so the scene leading to the control stays readable.
        const isLitTall =
          !!lit &&
          !isLitInView &&
          before.height + POINTER_REACH_PX + 32 <= litFloor - view.top;
        const aim = isLitInView ? lit : before;
        const preferredCentre = isLitInView
          ? (view.top + litFloor) / 2
          : getPreferredHighlightCentre(before.height, view.top);
        let aimOffset = aim.top + aim.height / 2 - preferredCentre;
        let isAimMisplaced = Math.abs(aimOffset) > 100;
        if (isLitInView && !isOffscreen) {
          // A panel partly in view moves no further than it needs, with room below it for
          // the pointer where there is any.
          const room = Math.min(
            POINTER_REACH_PX,
            litFloor - view.top - lit.height - 16,
          );
          const below = lit.top + lit.height - (litFloor - room);
          aimOffset = below > 0 ? below : Math.min(0, lit.top - view.top - 16);
          isAimMisplaced = Math.abs(aimOffset) > 1;
        } else if (isLitTall && lit) {
          aimOffset = Math.min(
            Math.max(
              lit.top - view.top - 16,
              before.top + before.height + POINTER_REACH_PX - litFloor,
            ),
            before.top - view.top - 16,
          );
          isAimMisplaced = Math.abs(aimOffset) > 1;
        }
        const isCovered = !!panel && rectsOverlap(clear, panel);
        // A scene revealed only (a fight, a card table) must stay in view around the
        // target, so there a visible, uncovered target is left where it is, unless in a
        // fight the action bar runs off the bottom or the AP bar has gone above the screen.
        const isCutOff = isCombat && clear.bottom > view.bottom;
        const revealTargetOnly =
          isRevealOnly && !(travelMap && (isLitInView || isLitTall));
        const isMisplaced =
          isOffscreen ||
          isCovered ||
          isCutOff ||
          isTimerAbove ||
          (!revealTargetOnly && isAimMisplaced);
        if (!isMisplaced) {
          // A dock still aside for the last target is about to return to the foot of the
          // screen, so this placement only counts once it is measured there.
          placement.settled = !isDockReturning;
          placement.settledScrollY = scrollTop;
        } else {
          // There a target only moves far enough to come into view clear of the
          // panel, so as much of the scene as possible stays visible with it, and in a
          // fight never so far that the AP bar leaves the top of the screen.
          const floor =
            panel && clear.left < panel.right && clear.right > panel.left
              ? Math.min(panel.top, view.bottom)
              : view.bottom;
          const revealOffset =
            !isOffscreen && !isCovered && !isCutOff
              ? 0
              : clear.bottom + 16 > floor
                ? clear.bottom + 16 - floor
                : clear.top - view.top - 80;
          const aimedOffset = !revealTargetOnly
            ? aimOffset
            : Math.min(
                revealOffset,
                timerTop === undefined ? revealOffset : timerTop - view.top - 16,
                // Where not everything fits, the target itself stays on screen.
                Math.max(0, before.top - view.top - 16),
              );
          // A scene the page cannot scroll clear of the dock keeps its place, moving back
          // down only as far as the target needs to clear the dock's other place.
          const dodgedPanelBottom = getDodgedPanelMinTop() + (panel?.height ?? 0);
          const backOffset = Math.min(0, before.top - dodgedPanelBottom - 16);
          const dodgesInPlace =
            revealTargetOnly &&
            !isCombat &&
            isCovered &&
            !isDockReturning &&
            aimedOffset > getScrollRoom(view, scrollTop, aimedOffset) &&
            before.bottom - backOffset < view.bottom - 80;
          const offset = dodgesInPlace ? backOffset : aimedOffset;
          const canScroll = getScrollRoom(view, scrollTop, offset) >= 1;
          // A page still laying out may have nowhere to scroll yet; that is no attempt.
          if (canScroll) {
            placement.attempts += 1;
            placement.glide = glidePage(view, offset);
          }
          // Scrolling cannot always win: on a short page the document may already
          // be as far down as it goes, leaving the target stuck under the panel
          // with nothing left to scroll. Rather than stretch the page to make
          // room, the panel gives way -- a step whose only advance action is
          // pressing the highlight has to be pressable. It only moves when the
          // target is clear of where it lands, or it would cover it from above.
          // Inside a dialog it takes the band that hides the least of the dialog's
          // header and controls instead of the top of the screen.
          if (
            isCovered &&
            !placement.gaveWay &&
            !isDockReturning &&
            (!canScroll || placement.attempts >= GLIDES_BEFORE_GIVING_WAY)
          )
            giveWay(highlightInfo.element);
        }
      }
      const rect = getVisibleTargetBox(highlightInfo.element);
      const scene =
        map ??
        (highlightInfo.isInPanel ? getSpotlightPanel(highlightInfo.element) : null);
      const next = {
        stepId: currentStepConfig.id,
        element: highlightInfo.element,
        elementId: highlightInfo.element.id,
        isRevealed: !!highlightInfo.isRevealed,
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        scene: scene && clipToHostedPage(highlightInfo.element, scene),
        shape: getSpotlightShape(highlightInfo.element),
        pin: getSpotlightPin(highlightInfo.element),
      };
      setHighlight((prev) =>
        prev &&
        prev.stepId === next.stepId &&
        prev.element === next.element &&
        prev.elementId === next.elementId &&
        prev.isRevealed === next.isRevealed &&
        prev.shape === next.shape &&
        prev.pin === next.pin &&
        isSameBox(prev, next) &&
        isSameOptionalBox(prev.scene, next.scene)
          ? prev
          : next,
      );
      return highlightInfo.element;
    }
    setHighlight(null);
    document.documentElement.style.removeProperty(DODGE_TOP_PROPERTY);
    setPanelDodgesHighlight(false);
    setPanelCrowdsHighlight(false);
    return null;
  };

  // Update highlight position based on current step and element
  useEffect(() => {
    if (!enabled) return;
    // Guard against undefined step
    if (!step) {
      setHighlight(null);
      return;
    }
    const stopTracking = trackLayout(() => updateHighlightPosition(step));
    // A player who scrolls during the glide has taken the page over.
    const yieldToPlayer = () => {
      const placement = placementRef.current;
      if (!placement.glide?.isActive) return;
      placement.settled = true;
      placement.settledScrollY = -1;
      placement.glide.stop();
    };
    window.addEventListener("wheel", yieldToPlayer, { passive: true });
    window.addEventListener("touchmove", yieldToPlayer, { passive: true });
    return () => {
      stopTracking();
      placementRef.current.glide?.stop();
      window.removeEventListener("wheel", yieldToPlayer);
      window.removeEventListener("touchmove", yieldToPlayer);
      document.documentElement.style.removeProperty(ACTIVITY_DOCK_WIDTH_PROPERTY);
      document.documentElement.style.removeProperty(DODGE_TOP_PROPERTY);
    };
  }, [step, enabled, pathname, revealOnly, foldScope, includeTimeline]);

  return { highlight, panelDodgesHighlight, panelCrowdsHighlight };
};

/**
 * The active quest to guide once the tutorial is over, by the player's quest type priority.
 * It is shown only while that quest's logbook entry is not already on the page.
 */
const usePostTutorialQuest = (
  userData: PostTutorialUser | undefined,
  stepNumber: number,
  preferredQuestIds: readonly string[] = [],
) => {
  // Quest type priority ordering (persisted in localStorage)
  const [questTypePriority, setQuestTypePriority] = useLocalStorage<QuestType[]>(
    "tutorial-quest-type-priority",
    [...OrderedQuestTypesInTutorial],
  );
  // Derived from the profile, so a freshly opened dock shows the quest on its first frame.
  const postTutorialQuest = getPostTutorialQuest(
    userData,
    stepNumber,
    questTypePriority,
    preferredQuestIds,
  );
  const questId = postTutorialQuest?.userQuest.questId;
  // The quest whose logbook entry is on the page: checked before paint, as the logbook
  // renders after the dock, then every second for an entry that mounts later.
  const [listedQuestId, setListedQuestId] = useState<string>();
  React.useLayoutEffect(() => {
    if (!questId) return;
    const check = () =>
      setListedQuestId(
        document.getElementById(`logbook-entry-${questId}`) ? questId : undefined,
      );
    check();
    const interval = setInterval(check, 1000);
    return () => clearInterval(interval);
  }, [questId]);
  const showPostTutorialQuest = !!postTutorialQuest && listedQuestId !== questId;

  return {
    postTutorialQuest,
    showPostTutorialQuest,
    questTypePriority,
    setQuestTypePriority,
  };
};

/**
 * The quest to guide after the trials: story chapters and Leads first, in story order,
 * then by quest type priority.
 */
const getPostTutorialQuest = (
  userData: PostTutorialUser | undefined,
  stepNumber: number,
  questTypePriority: readonly QuestType[],
  preferredQuestIds: readonly string[],
): PostTutorialQuest | null => {
  if (userData?.tutorialOn === false || stepNumber < TUTORIAL_STEPS.length) return null;
  const activeUserQuests = userData?.userQuests?.filter(
    (uq) =>
      !uq.endAt &&
      !uq.completed &&
      (OrderedQuestTypesInTutorial.includes(uq.quest.questType) ||
        (preferredQuestIds.includes(uq.questId) &&
          MISSION_HALL_SOLO_QUEST_TYPES.includes(uq.quest.questType))),
  );
  if (!activeUserQuests?.length) return null;
  // Sort by priority order (lower index = higher priority)
  const sortedQuests = [...activeUserQuests].sort((a, b) => {
    const aStory = preferredQuestIds.indexOf(a.questId);
    const bStory = preferredQuestIds.indexOf(b.questId);
    if (aStory !== bStory) {
      if (aStory === -1) return 1;
      if (bStory === -1) return -1;
      return aStory - bStory;
    }
    const aPriority = questTypePriority.indexOf(a.quest.questType);
    const bPriority = questTypePriority.indexOf(b.quest.questType);
    // If not found in priority list, put at end
    const aIdx = aPriority === -1 ? questTypePriority.length : aPriority;
    const bIdx = bPriority === -1 ? questTypePriority.length : bPriority;
    return aIdx - bIdx;
  });
  const quest = sortedQuests[0];
  const tracker = quest
    ? userData?.questData?.find((q) => q.id === quest.questId)
    : undefined;
  return quest && tracker ? { userQuest: quest, tracker } : null;
};

/**
 * Whether the game menu opens as a drawer rather than standing beside the page; a frame
 * without a breakpoint always uses the drawer.
 */
const useUsesGameMenuDrawer = (sidebarBreakpoint: number | null) => {
  const [usesDrawer, setUsesDrawer] = useState<boolean>(
    sidebarBreakpoint === null ||
      (typeof window !== "undefined" && window.innerWidth < sidebarBreakpoint),
  );
  useEffect(() => {
    const handleResize = () => {
      setUsesDrawer(
        sidebarBreakpoint === null || window.innerWidth < sidebarBreakpoint,
      );
    };
    window.addEventListener("resize", handleResize);
    handleResize();
    return () => window.removeEventListener("resize", handleResize);
  }, [sidebarBreakpoint]);
  return usesDrawer;
};

/**
 * The saved lesson as the player meets it here (see `placeLesson`), shared by the open
 * dock and the collapsed one so both point at the same control. The Dashboard lesson
 * closes once the streak shows no day left to claim today: the claim was made, possibly
 * before a reload, or there was nothing to claim.
 */
const usePlacedLesson = (
  savedStep: TutorialStepConfig | undefined,
  user: PlacedLessonUser | undefined,
  lessonWatch: LessonWatchState,
  { pathname, isSidebarShown }: { pathname: string; isSidebarShown: boolean },
) => {
  const awaitsStreakClaim = savedStep?.advanceOn === "claimStreak";
  const { data: streaks } = api.activityStreak.getUserStreaks.useQuery(undefined, {
    enabled: awaitsStreakClaim,
    staleTime: 60_000,
  });
  const isStreakClaimDone =
    awaitsStreakClaim && !!streaks && !streakDaysAhead(streaks).today;
  // Where the player is on the trip the lesson sends them on, which changes its words.
  const tripPhase = getTutorialTripPhase(savedStep, user);
  const { isLost: isLostInLesson, markLost } = useIsLostInLesson(
    lessonWatch,
    user?.userId,
    savedStep,
    {
      isWatching:
        user?.tutorialOn !== false &&
        user?.status === "AWAKE" &&
        pathname !== "/combat",
    },
  );
  const needsPointers = hasSkippedTrials(user) || isLostInLesson;
  const hasUnassignedExperience = (user?.earnedExperience ?? 0) > 0;
  const level = user?.level ?? 1;
  // Kept while its words stay the same: a new step starts the highlight's placement over,
  // so a profile update would stop the page on its way to the target.
  const currentStep = React.useMemo(
    () =>
      placeLesson(
        isStreakClaimDone && savedStep?.afterAction
          ? {
              ...savedStep,
              ...savedStep.afterAction,
              action: undefined,
              elementIds: [],
              advanceOn: undefined,
              showNextButton: true,
            }
          : savedStep,
        {
          tripPhase,
          pathname,
          isSidebarShown,
          needsPointers,
          hasUnassignedExperience,
          level,
        },
      ),
    [
      savedStep,
      isStreakClaimDone,
      tripPhase,
      pathname,
      isSidebarShown,
      needsPointers,
      hasUnassignedExperience,
      level,
    ],
  );
  // A visible dock shortcut is already the destination. Fall back to the menu
  // when the player customizes their pins or the phone hides the slot.
  const world = useActiveLayout() === "sector";
  const pin =
    world &&
    pathname === "/travel" &&
    currentStep?.requiresGameMenu &&
    currentStep.wayHref
      ? `tutorial-pin-${currentStep.wayHref}`
      : undefined;
  const [visiblePin, setVisiblePin] = useState<string>();
  useEffect(() => {
    if (!pin) return;
    return trackLayout(() => {
      const control = getUsableHighlightElement(pin);
      setVisiblePin(control ? pin : undefined);
      return control;
    });
  }, [pin]);
  const placed = React.useMemo(
    () =>
      currentStep && pin && visiblePin === pin
        ? {
            ...currentStep,
            requiresGameMenu: false,
            elementIds: [pin],
            action: "Tap the highlighted shortcut.",
          }
        : currentStep,
    [currentStep, pin, visiblePin],
  );
  return {
    currentStep: placed,
    tripPhase,
    canBringBackPointers:
      !!savedStep?.fadedPointers && !needsPointers && pathname !== "/combat",
    bringBackPointers: markLost,
  };
};

/**
 * A lesson in the words for where the player is: following their character while a trip
 * is under way, only the walk left once they stand in the step's sector, and no call to
 * open the page its game-menu entry leads to while they are on it. Outside combat, a
 * round that faded its pointers out brings them back for a player who needs them, and
 * leads to the experience first while some is left to assign. Once none is, it asks for
 * the level alone, and leads a player who needs pointers along the way back to its pages
 * from anywhere else. A step with a `levelGoal` opens with the player's level of it and
 * the levels still to take, as
 * does the phone's call to open the game menu, which has words of its own.
 */
const placeLesson = (
  lesson: TutorialStepConfig | undefined,
  options: Parameters<typeof placeLessonWords>[1] & { level: number },
): TutorialStepConfig | undefined => {
  const step = placeLessonWords(lesson, options);
  const goal = step?.levelGoal;
  if (!step || !goal || options.level >= goal) return step;
  const progress = levelGoalProgress(options.level, goal);
  return {
    ...step,
    description:
      typeof step.description === "string"
        ? `${progress} ${step.description}`
        : step.description,
    gameMenuLead: step.gameMenuLead && `${progress} ${step.gameMenuLead}`,
  };
};

/** The words of `placeLesson`, before a level goal's progress opens them. */
const placeLessonWords = (
  lesson: TutorialStepConfig | undefined,
  {
    tripPhase,
    pathname,
    isSidebarShown,
    needsPointers,
    hasUnassignedExperience,
  }: {
    tripPhase: ReturnType<typeof getTutorialTripPhase>;
    pathname: string;
    /** The game menu is the sidebar beside the page rather than a drawer. */
    isSidebarShown: boolean;
    /**
     * The player took Express Trials past the rounds that show the way, or shows they
     * are lost on this one.
     */
    needsPointers: boolean;
    hasUnassignedExperience: boolean;
  },
): TutorialStepConfig | undefined => {
  if (!lesson) return lesson;
  const pointers =
    needsPointers && hasUnassignedExperience && pathname !== "/combat"
      ? lesson.fadedPointers
      : undefined;
  const saved = pointers ? { ...lesson, ...pointers } : lesson;
  const description = isSidebarShown ? saved.sidebarDescription : undefined;
  const step = description ? { ...saved, description } : saved;
  if (tripPhase === "travelling") {
    return { ...step, action: TRIP_UNDER_WAY_ACTION, autoTravelLabel: undefined };
  }
  if (tripPhase === "arrived" && step.onArrival) {
    return {
      ...step,
      description: step.onArrival.description ?? step.description,
      action: step.onArrival.action,
      autoTravelLabel: step.onArrival.autoTravelLabel ?? step.autoTravelLabel,
    };
  }
  // On the page the entry opens, the target is on the page, not in a menu left open.
  if (pathname === step.gameMenuEntryPage) {
    return { ...step, ...step.onEntryPage, requiresGameMenu: false };
  }
  return step;
};

/**
 * Navigates now and once more after a delay. A page rewriting its own URL while
 * it mounts (the profile's tab query) can cancel a navigation already under way;
 * the returned cleanup drops the retry once the effect re-runs on the new page.
 */
const navigateWithRetry = (navigate: () => void) => {
  navigate();
  const retry = setTimeout(navigate, REDIRECT_RETRY_MS);
  return () => clearTimeout(retry);
};

/**
 * Whether the player shows they are lost on a round that faded its pointers out: off its
 * way, as `LessonRouteWatch` records, idle on the lesson past its reading time and a
 * further wait, or asking the way with a tap on the instruction, which calls the returned
 * `markLost`. The watch lives in `TutorialAssistant`, so it outlasts the dock being
 * collapsed. Idling is not watched while `isWatching` says no.
 */
const useIsLostInLesson = (
  [watch, setWatch]: LessonWatchState,
  userId: string | undefined,
  step: TutorialStepConfig | undefined,
  { isWatching }: { isWatching: boolean },
) => {
  const stepId = userId && step?.fadedPointers ? step.id : undefined;
  const isLost =
    !!stepId && watch?.stepId === stepId && watch.userId === userId && watch.isLost;
  const readingMs = step ? lessonReadingSeconds(step) * 1000 : 0;
  const markLost = useCallback(
    () =>
      setWatch((current) =>
        current && current.stepId === stepId && current.userId === userId
          ? { ...current, isLost: true }
          : current,
      ),
    [setWatch, stepId, userId],
  );
  useEffect(() => {
    if (!stepId || isLost || !isWatching) return;
    const idleMs = LOST_IDLE_SECONDS * 1000;
    return waitForIdle(idleMs, markLost, {
      firstMs: readingMs + idleMs,
      canEnd: () => !hasOpenModalDialog(),
    });
  }, [markLost, stepId, isLost, isWatching, readingMs]);
  return { isLost, markLost };
};

/** Each nudge replays the spotlight animation for the current lesson. */
const useRingNudge = (key: string | undefined) => {
  const [nudge, setNudge] = useState<{ key: string; count: number }>();
  const swellRing = useCallback(() => {
    if (key)
      setNudge((last) => ({ key, count: last?.key === key ? last.count + 1 : 1 }));
  }, [key]);
  const showTarget = (element: HTMLElement | null, foldStory?: () => void) => {
    revealTutorialTarget(element, foldStory);
    swellRing();
  };
  return {
    ringNudge: nudge?.key === key ? nudge?.count : undefined,
    swellRing,
    showTarget,
  };
};

/** Pages a fight or a wound takes the player to, which do not show them lost. */
const PAGES_HOLDING_THE_PLAYER = ["/combat", "/hospital"];

/**
 * The round watched for a lost player: whose it is, the page it opened on and the one they
 * were last on, and whether they are lost.
 */
type LessonWatch = {
  userId: string;
  stepId: string;
  openedOn: string;
  pathname: string;
  isLost: boolean;
};

type LessonWatchState = [
  LessonWatch | undefined,
  React.Dispatch<React.SetStateAction<LessonWatch | undefined>>,
];

/** Events that show the player is acting on the page. */
const PLAYER_ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

/**
 * Calls `onIdle` once the player has gone `idleMs` without a tap, key press or wheel
 * turn, the first wait lasting `firstMs`. It listens in the capture phase, so input a
 * canvas or a dialog keeps to itself counts too, and a modal dialog closing counts as
 * input, however it closed. A wait that runs out while `canEnd` says no starts again.
 * Returns the cleanup.
 */
const waitForIdle = (
  idleMs: number,
  onIdle: () => void,
  {
    firstMs = idleMs,
    canEnd = () => true,
  }: { firstMs?: number; canEnd?: () => boolean } = {},
) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => (canEnd() ? onIdle() : start(idleMs)), ms);
  };
  const restart = () => start(idleMs);
  start(firstMs);
  for (const type of PLAYER_ACTIVITY_EVENTS)
    window.addEventListener(type, restart, { capture: true, passive: true });
  let isModalOpen = hasOpenModalDialog();
  const stopWatchingDialogs = subscribeToDialogs(() => {
    const wasModalOpen = isModalOpen;
    isModalOpen = hasOpenModalDialog();
    if (wasModalOpen && !isModalOpen) restart();
  });
  return () => {
    stopWatchingDialogs();
    clearTimeout(timer);
    for (const type of PLAYER_ACTIVITY_EVENTS)
      window.removeEventListener(type, restart, { capture: true });
  };
};

/** An open modal: a Radix dialog or alert dialog. */
const OPEN_DIALOG_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';

/**
 * Whether one of them holds the player. A popover does not, nor a frame's own panels beside
 * the page: a menu left open, or the page itself, hosted over the sector map.
 */
const hasOpenModalDialog = () =>
  [...document.querySelectorAll(OPEN_DIALOG_SELECTOR)].some(
    (dialog) => !dialog.closest(NON_MODAL_DIALOG_SELECTOR),
  );

const NON_MODAL_DIALOG_SELECTOR =
  "[data-radix-popper-content-wrapper], [data-sector-sidebar], .sector-screen-frame";

/** Follows dialogs mounting and unmounting, as portals under the body or the sector's page. */
const subscribeToDialogs = (onChange: () => void) => {
  const observer = new MutationObserver((mutations) => {
    const isPortal = mutations.some(
      ({ target }) =>
        target === document.body ||
        (target instanceof Element && target.matches("[data-sector-screen-viewport]")),
    );
    if (isPortal) onChange();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
};

/** Whether a modal dialog is open over the page. */
const useIsModalDialogOpen = () =>
  React.useSyncExternalStore(subscribeToDialogs, hasOpenModalDialog, () => false);

/** Show and focus the named control without moving it while the player can see it. */
const revealTutorialTarget = (element: HTMLElement | null, foldStory?: () => void) => {
  if (!element?.isConnected) return;
  const rect = element.getBoundingClientRect();
  const { page, minTop, isTopAligned } = getSpotlightAlignment(element, rect);
  const { left, top, width, height } = rect;
  // Look beneath the spotlight's menu button, but keep any other cover in the way.
  const shown = document
    .elementsFromPoint(left + width / 2, isTopAligned ? top : top + height / 2)
    .find((hit) => !hit.closest("[data-spotlight-keep]"));
  // Map markers let taps through to their scene's canvas.
  const isMarkerVisible =
    shown?.matches("canvas") &&
    element.closest("[data-spotlight-scene]")?.contains(shown) &&
    getComputedStyle(element).pointerEvents === "none";
  if (!isMarkerVisible && !element.contains(shown ?? null)) {
    const behavior = getScrollBehavior();
    // A tall story dock can cover the centre of the page, even at its scroll limit.
    // Leave dialogs to their own scrollers and fold the story only if space is tight.
    const dock = foldStory && getAssistantPanelRect();
    const dialog = element.closest('[role="dialog"],[role="alertdialog"]');
    const needsRoom =
      dock &&
      (!dialog || dialog === page) &&
      rect.left < dock.right &&
      rect.right > dock.left &&
      dock.top < (window.innerHeight + height) / 2;
    if (
      needsRoom &&
      (minTop + height > dock.top || shown?.closest("[data-activity-dock]"))
    )
      foldStory?.();
    if (isTopAligned || needsRoom)
      (page ?? window).scrollBy({ top: top - minTop, behavior });
    else element.scrollIntoView({ block: "center", inline: "nearest", behavior });
  }
  focusSpotlightControl(element);
};

/**
 * Whether a combat lesson must wait for the player's active battle: players who step away
 * from a tutorial fight are held until they return to `/combat`, while a stale `BATTLE`
 * status without a battle row or an unrelated lesson does not hold them.
 */
const isLessonHeldForBattle = (
  user: { status?: string | null; battleId?: string | null } | undefined,
  step: Pick<TutorialStepConfig, "page" | "onCombatWin" | "onCombatLoss"> | undefined,
  pathname: string,
) =>
  user?.status === "BATTLE" &&
  !!user.battleId &&
  pathname !== "/combat" &&
  (step?.page === "/combat" || !!step?.onCombatWin || !!step?.onCombatLoss);

/**
 * Viewport box of a highlighted element, clipped to its hosted sector page while any part
 * of it is visible there; a target scrolled out of its page keeps its full box so the
 * edge pointer can still lead back to it.
 */
const getVisibleTargetBox = (element: Element): SpotlightBox => {
  const whole = element.getBoundingClientRect();
  const shown = clipToHostedPage(element, whole);
  const rect = shown.height > 0 ? shown : whole;
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
};

/** Minimum viewport top (in pixels) where the Activity dock lands when dodging a highlight. */
const getDodgedPanelMinTop = () =>
  DODGED_PANEL_TOP_REM *
  (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** Height of the controls the lesson will offer later (see `pendingFooter`). */
const getPendingFooterHeight = (dock: Element) =>
  dock.querySelector<HTMLElement>("[data-tutorial-pending-footer]")?.offsetHeight ?? 0;

/**
 * What highlighted controls are kept clear of: the dock with its Activity header, and at the
 * foot of the screen the room it grows up into.
 */
const getAssistantPanelRect = (): DOMRect | null => {
  const panel = document.getElementById(TUTORIAL_ASSISTANT_PANEL_ID);
  const dock = panel?.closest("[data-activity-dock]") ?? panel;
  if (!dock) return null;
  const rect = dock.getBoundingClientRect();
  const isAtFoot = !dock.querySelector("[data-dodge-highlight]");
  const growth = isAtFoot ? getPendingFooterHeight(dock) : 0;
  return growth === 0
    ? rect
    : new DOMRect(rect.left, rect.top - growth, rect.width, rect.height + growth);
};

/**
 * Sizes the dock for a fight so it covers neither the field nor the action tiles under it.
 * Where the full dock would cover the last action, use a side rail. Otherwise it can become a
 * strip along the foot, which the placement scrolls the fight clear of. A screen too short
 * for the strip keeps its own width, on the side the action tiles leave free.
 * Measured from the dock's fixed edge, so resizing it never changes the answer.
 * Returns false while the field has not laid out yet.
 */
const fitActivityDockBesideField = (includeTimeline: boolean) => {
  const field = document
    .getElementById("tutorial-combat-field")
    ?.getBoundingClientRect();
  const dock = document
    .getElementById(TUTORIAL_ASSISTANT_PANEL_ID)
    ?.closest("[data-activity-dock]")
    ?.getBoundingClientRect();
  if (!field || !dock || !isUsableHighlightRect(field) || !isUsableHighlightRect(dock))
    return false;
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const isOnLeft = dock.left < viewportWidth - dock.right;
  const fight = withCombatActions(field, includeTimeline);
  const room =
    (isOnLeft ? fight.left - dock.left : dock.right - fight.right) -
    ACTIVITY_DOCK_FIELD_GAP_PX;
  const timer = document
    .getElementById("tutorial-combat-action-timer")
    ?.getBoundingClientRect();
  const fightHeight = fight.bottom - Math.min(fight.top, timer?.top ?? fight.top);
  const fitsStrip =
    fightHeight + ACTIVITY_DOCK_STRIP_HEIGHT_PX + 2 * ACTIVITY_DOCK_FIELD_GAP_PX <=
    window.innerHeight;
  const isBeside = room >= ACTIVITY_DOCK_RAIL_WIDTH_PX;
  const width = isBeside
    ? Math.min(room, ACTIVITY_DOCK_FULL_WIDTH_PX)
    : Math.min(
        (isOnLeft ? viewportWidth - dock.left : dock.right) -
          ACTIVITY_DOCK_FIELD_GAP_PX,
        fitsStrip ? ACTIVITY_DOCK_STRIP_WIDTH_PX : ACTIVITY_DOCK_FULL_WIDTH_PX,
      );
  document.documentElement.style.setProperty(
    ACTIVITY_DOCK_WIDTH_PROPERTY,
    `${Math.floor(width)}px`,
  );
  return true;
};

/** Keep the action tiles and any inline lesson timeline clear of the lesson dock. */
const withCombatActions = (target: DOMRect, includeTimeline = false): ScreenEdges =>
  [
    ...document.querySelectorAll(
      includeTimeline
        ? '[id^="tutorial-combat-action-"], [data-spotlight-panel] [data-combat-timeline]'
        : '[id^="tutorial-combat-action-"]',
    ),
  ]
    .filter((tile) => tile.id !== "tutorial-combat-action-timer")
    .map((tile) => tile.getBoundingClientRect())
    .filter(isUsableHighlightRect)
    .reduce<ScreenEdges>(
      (union, tile) => ({
        top: Math.min(union.top, tile.top),
        left: Math.min(union.left, tile.left),
        right: Math.max(union.right, tile.right),
        bottom: Math.max(union.bottom, tile.bottom),
      }),
      target,
    );

const rectsOverlap = (a: ScreenEdges, b: ScreenEdges) =>
  !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);

/**
 * Where a highlight of this height should end up vertically. The window's own
 * middle is not safe: the assistant panel is fixed over the foot of the screen,
 * so on a short viewport the middle is underneath it.
 */
const getPreferredHighlightCentre = (targetHeight: number, viewTop: number) => {
  const panel = getAssistantPanelRect();
  // Where the usual margin leaves no room above the panel, a narrow one may.
  const top = [80, 16]
    .map((margin) => viewTop + margin)
    .find((margin) => panel && panel.top > margin + targetHeight);
  return panel && top !== undefined
    ? (top + panel.top) / 2
    : (80 + window.innerHeight) / 2;
};

/** What scrolls the page a target is on, and the part of the screen that shows it. */
type PageView = {
  scroller: Element | null;
  isHosted: boolean;
  top: number;
  bottom: number;
};

/** The document, or the page World Centric hosts over its map. */
const getPageView = (element: Element): PageView => {
  const hosted = element.closest(HOSTED_PAGE_SELECTOR);
  const rect = hosted?.getBoundingClientRect();
  return {
    scroller: hosted ?? element.ownerDocument.scrollingElement,
    isHosted: !!hosted,
    top: Math.max(0, rect?.top ?? 0),
    bottom: Math.min(window.innerHeight, rect?.bottom ?? window.innerHeight),
  };
};

const getPageScrollTop = (view: PageView) =>
  view.isHosted ? (view.scroller?.scrollTop ?? 0) : window.scrollY;

/** How far the page can scroll of an offset wanted. */
const getScrollRoom = (view: PageView, scrollTop: number, offset: number) => {
  const { scrollHeight = Number.NaN, clientHeight = 0 } = view.scroller ?? {};
  const end = scrollHeight - clientHeight;
  if (Number.isNaN(end)) return Math.abs(offset);
  return Math.min(Math.abs(offset), offset > 0 ? end - scrollTop : scrollTop);
};

/** Glides the page, measuring the highlight again where it stops. */
const glidePage = (view: PageView, offset: number) =>
  view.scroller &&
  glideScrollBy(view.scroller, offset, () =>
    window.dispatchEvent(new Event(TUTORIAL_LAYOUT_EVENT)),
  );

/** Glides that left a target covered before the lesson moves instead. */
const GLIDES_BEFORE_GIVING_WAY = 3;

/**
 * The boxes of the elements a step refers to (`step.marks`): every visible match
 * outside inert or modal-hidden content except the ringed target, kept placed as the
 * page moves.
 */
const useGuidedMarks = (
  step: Pick<GuidedLessonStep, "marks" | "target">,
): SpotlightMark[] => {
  const [marks, setMarks] = useState<SpotlightMark[]>([]);
  // Scenes re-register their step on every render; the marks' content keys the tracking.
  const wantedKey = JSON.stringify(step.marks ?? []);
  const { target } = step;
  useEffect(() => {
    const wanted = JSON.parse(wantedKey) as GuidedLessonMark[];
    if (wanted.length === 0) {
      setMarks((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    return trackLayout(() => {
      const ringed = target ? (findGuidedTarget(target)?.element ?? null) : null;
      const next: SpotlightMark[] = [];
      let first: HTMLElement | null = null;
      for (const mark of wanted) {
        for (const element of document.querySelectorAll<HTMLElement>(mark.selector)) {
          // Content a modal dialog hides (aria-hidden) stays unmarked under it.
          if (element === ringed || element.closest('[inert], [aria-hidden="true"]'))
            continue;
          if (
            mark.containsId &&
            !element.querySelector(`[id="${CSS.escape(mark.containsId)}"]`)
          )
            continue;
          const rect = element.getBoundingClientRect();
          if (!isUsableHighlightRect(rect)) continue;
          if (window.getComputedStyle(element).visibility === "hidden") continue;
          if (!first) first = element;
          next.push({
            key: `${mark.selector}#${next.length}`,
            label: mark.label,
            // On a phone the lesson sits immediately above the History button.
            beside:
              element.id === "combat-history" &&
              window.innerWidth <= 870 &&
              rect.left < window.innerWidth / 2,
            box: {
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
            },
          });
        }
      }
      setMarks((prev) =>
        prev.length === next.length &&
        prev.every((mark, index) => {
          const other = next[index];
          return (
            other?.key === mark.key &&
            mark.beside === other.beside &&
            isSameBox(mark.box, other.box)
          );
        })
          ? prev
          : next,
      );
      return first;
    });
  }, [wantedKey, target]);
  return marks;
};

/** Inactive tabs unmount their actions. Guide the player back before pointing at a move. */
const findCombatActionsTab = (id: string) =>
  id.startsWith("tutorial-combat-action-") && id !== "tutorial-combat-action-timer"
    ? findGuidedTarget('[data-combat-actions-tab][aria-selected="false"]')
    : null;

/** A guided step's target: the first visible match outside inert content. */
const findGuidedTarget = (selector: string): HighlightTarget | null => {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (element.closest("[inert]") || isUnderModal(element)) continue;
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    if (isUsableHighlightRect(element.getBoundingClientRect())) {
      return { element };
    }
  }
  return null;
};

/**
 * Prefer the open game menu for a step that needs it, then the first usable target
 * on the page. With none on screen, `revealId` is brought into view.
 */
const findElementToHighlight = (
  step: Pick<TutorialStepConfig, "elementIds" | "requiresGameMenu" | "isInScene">,
  rightSideBarRef: React.RefObject<HTMLDivElement | null>,
  rightSideBarOpen: boolean,
  revealId: string | undefined,
): HighlightTarget | null => {
  const ids = step.elementIds ?? [];

  let element: HTMLElement | null = null;
  const sidebarElement = rightSideBarRef.current;
  if (sidebarElement && rightSideBarOpen && step.requiresGameMenu && ids.length) {
    // Try exact match first, then partial match if needed
    const foundElement =
      getFirstUsableHighlightElement(ids, sidebarElement) ??
      Array.from(sidebarElement.querySelectorAll<HTMLElement>("[id]")).find(
        (el) =>
          ids.some((id) => id && el.id.includes(id.replace("tutorial-", ""))) &&
          !el.closest("[inert]") &&
          isUsableHighlightRect(el.getBoundingClientRect()),
      );

    if (foundElement && !isUnderModal(foundElement)) {
      element = foundElement;
    }
  }

  element ??= getFirstUsableHighlightElement(ids);
  if (!element) {
    for (const id of ids) {
      const actions = findCombatActionsTab(id);
      if (actions) return actions;
    }
    const revealed = getUsableHighlightElement(revealId);
    return revealed && { element: revealed, isRevealed: true };
  }

  return {
    element,
    isInScene: step.isInScene || !!getSpotlightScene(element),
    isInPanel: true,
  };
};

/** Subscribe to account identity without observing unrelated profile fields. */
const selectUserId = (user: { userId: string }) => ({ userId: user.userId });

/** What the collapsed lesson reads to place itself, without the rest of the profile. */
const selectCollapsedLessonUser = (user: NonNullable<UserWithRelations>) => ({
  userId: user.userId,
  tutorialOn: user.tutorialOn,
  status: user.status,
  battleId: user.battleId,
  level: user.level,
  sector: user.sector,
  earnedExperience: user.earnedExperience,
  petAcquisitions: user.petAcquisitions,
  hasFullPools: user.curStamina >= user.maxStamina && user.curChakra >= user.maxChakra,
  playedBefore: user.playedBefore,
  userQuests: user.userQuests,
  questData: user.questData,
});

/**
 * Tutorial assistant component props
 * @param rightSideBarOpen - Whether the right side bar is open
 * @param setRightSideBarOpen - Function to set the right side bar open
 * @param rightSideBarRef - Reference to the right side bar
 * @returns
 */
interface TutorialAssistantProps {
  /** Width below which the menu uses a drawer; null keeps it in a drawer at every width. */
  sidebarBreakpoint: number | null;
  rightSideBarOpen: boolean;
  setRightSideBarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  rightSideBarRef: React.RefObject<HTMLDivElement | null>;
}

/** The account and step the assistant is showing, read when a disable request settles. */
type TutorialIdentityRef = React.RefObject<{
  userId: string | undefined;
  tutorialStep: number | undefined;
}>;

/** The element a step points at; a fallback target is not the step's primary one. */
/** Whether the dock gives way to its highlight, and at which side of the screen if it moves. */
type PanelDodge = boolean | "left" | "right";

type HighlightTarget = {
  element: HTMLElement;
  /** Only brought into view: the step's scene plays there with nothing to mark yet. */
  isRevealed?: boolean;
  /** Part of a scene that must stay in view around it, so it is only uncovered. */
  isInScene?: boolean;
  /** The panel around it is lit and comes into view with it. */
  isInPanel?: boolean;
};

/** The profile fields `usePlacedLesson` reads. */
type PlacedLessonUser = NonNullable<Parameters<typeof getTutorialTripPhase>[1]> &
  NonNullable<Parameters<typeof hasSkippedTrials>[0]> & {
    userId: string;
    tutorialOn?: boolean | null;
    earnedExperience?: number | null;
    level?: number | null;
  };

/** The control a collapsed lesson points at, and how its ring is drawn. */
type CollapsedLessonTarget = {
  id: string;
  box: SpotlightBox;
  shape: SpotlightShape;
  pin?: string;
};

/** A quest the assistant guides after the tutorial, with its live tracker. */
type PostTutorialQuest = { userQuest: UserQuest; tracker: QuestTrackerType };

/** The profile fields the post-trials quest guidance reads. */
type PostTutorialUser = Pick<
  NonNullable<UserWithRelations>,
  "tutorialOn" | "userQuests" | "questData"
>;

/** The edges of a box on screen, in viewport pixels. */
type ScreenEdges = Pick<DOMRect, "top" | "left" | "right" | "bottom">;

/** Story cards that take the dock even while a quest is on show there. */
const STORY_CARD_OVERRIDES = [
  "story-assign-xp",
  "story-ready-",
  "story-exam",
  "story-recap",
];

/**
 * Whether a returning player came past the Academy Trials with Express Trials, which skip
 * the Bondkeeper's companion that the trials' own lessons hand out before graduation.
 */
const hasSkippedTrials = (
  user: { playedBefore?: boolean | null; petAcquisitions?: number | null } | undefined,
) => !!user?.playedBefore && !user.petAcquisitions;

/** Where Express Trials pick the tutorial up: reaching the level the Genin exam asks for. */
const EXPRESS_TRIALS_EXAM_STEP = TUTORIAL_STEPS.findIndex(
  (step) => step.id === "genin-level-up",
);

/** Where Express Trials land the player: the page holding that lesson's first control. */
const EXPRESS_TRIALS_LANDING =
  TUTORIAL_STEPS[EXPRESS_TRIALS_EXAM_STEP]?.fadedPointers?.gameMenuEntryPage;
