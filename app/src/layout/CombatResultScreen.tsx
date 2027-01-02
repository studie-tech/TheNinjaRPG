import { useSetAtom } from "jotai";
import { Gift, Loader2 } from "lucide-react";
import type React from "react";
import { useContext, useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { CombatNotices, CombatRewards } from "@/layout/CombatRewards";
import { HuntingBoard } from "@/layout/HuntingBoard";
import Link from "@/layout/Link";
import { useCheckRewards } from "@/layout/Logbook";
import { PreparedCombatHealing } from "@/layout/PreparedCombatHealing";
import { curriculum, lessonRecaps } from "@/libs/combat/curriculum";
import {
  isPvpEnergyRewardBattle,
  sendsToHospital,
  WIN_TRACKER_TASKS,
} from "@/libs/combat/settlement";
import type { BattleState, CombatResult, ReturnedBattle } from "@/libs/combat/types";
import {
  getPreparedHealingStacks,
  isPreparedHealingWin,
  showsPreparedHealingHint,
} from "@/libs/itemHealing";
import { selectMissionAtom } from "@/libs/quest/missionEncounter";
import { getIsolatedPyramid } from "@/libs/questRun";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import {
  getTutorialBattleReturnPage,
  getTutorialFightClaim,
  getTutorialNextLessonPage,
  TUTORIAL_FIGHT_CLAIM_ID,
} from "@/libs/tutorial";
import { TUTORIAL_STEPS, type TutorialStepConfig } from "@/libs/tutorialSteps";
import { ScreenDismissContext } from "@/screens/ScreenNavigationContext";
import { useActiveLayout } from "@/utils/LayoutContext";
import { useRequiredUserDataSelector, userBattleAtom } from "@/utils/UserContext";

interface CombatResultScreenProps {
  result: CombatResult;
  battleRef: React.RefObject<ReturnedBattle | null | undefined>;
  userId: string;
  currentStep: TutorialStepConfig | undefined;
  setBattleState: React.Dispatch<React.SetStateAction<BattleState | undefined>>;
  arenaActions?: React.ReactNode;
  questUpdate?: React.ReactNode;
}

/** The outcome of a finished battle, its rewards and the ways to leave it. */
export const CombatResultScreen: React.FC<CombatResultScreenProps> = (props) => {
  const { result, battleRef, currentStep, setBattleState } = props;
  const router = useRouter();
  const utils = api.useUtils();
  const [returningTo, setReturningTo] = useState<string>();
  const isWorldCentric = useActiveLayout() === "sector";
  const [isClaiming, setIsClaiming] = useState(false);
  const isReturnDisabled = !!returningTo || isClaiming;
  const returnLockRef = useRef(false);
  // Management keeps the profile destination after a claim,
  // even once the tutorial moves on to a lesson with no page of its own.
  const hadFightClaimRef = useRef(false);
  const battle = battleRef.current;
  const battleType = battle?.battleType;
  const setBattleAtom = useSetAtom(userBattleAtom);
  const { data: userData, prepareUserUpdate } = useRequiredUserDataSelector((u) => ({
    isOutlaw: u.isOutlaw,
    status: u.status,
    battleId: u.battleId,
    tutorialOn: u.tutorialOn,
    tutorialStep: u.tutorialStep,
    userQuests: u.userQuests,
    questData: u.questData,
  }));

  // A fight the tutorial teaches ends with one way forward to its next lesson.
  // The battle carries that identity from initiation (isTutorialGuidedBattle), so an
  // ordinary fight during the tutorial keeps its usual follow-ups.
  const isTutorialFight =
    !!currentStep &&
    !!userData?.tutorialOn &&
    !!battleRef.current?.extraState?.tutorialGuided;
  // The reward the win earned, handed out here rather than behind Continue.
  const fightClaim =
    isTutorialFight && result.outcome === "Won"
      ? getTutorialFightClaim(
          TUTORIAL_STEPS.find((step) => step.id === currentStep.id),
          userData,
        )
      : undefined;
  useEffect(() => {
    if (fightClaim) hadFightClaimRef.current = true;
  }, [fightClaim]);
  const showShrineAgain =
    !isTutorialFight && result?.outcome === "Won" && battleType === "SHRINE_WAR";
  const lesson = battleRef.current?.extraState.combatLesson;
  const isLesson = !!lesson;
  const selectMission = useSetAtom(selectMissionAtom);
  const returnToPost = !!battle?.extraState.lessonAtPost;
  // A reload inside combat loses the map selection. Only a posted attempt can resume here.
  const resumeLesson = (runs: NonNullable<typeof userData>["userQuests"]) => {
    if (!returnToPost || !lesson) return;
    const run = runs?.find(({ quest, endAt, completed }) => {
      const first = quest.content.objectives[0];
      return (
        !endAt &&
        !completed &&
        first?.task === "start_battle" &&
        first.combatLesson === lesson
      );
    });
    if (run) selectMission(run.questId, "resume");
  };
  const lessonPassed = lesson && result.outcome === "Won";
  const isPyramid = getIsolatedPyramid(userData);
  const showQuestMap =
    !isLesson && !isTutorialFight && battleType === "QUEST" && !isPyramid;
  const showPvpMap =
    !!battle &&
    !isLesson &&
    !battle.extraState.dungeon &&
    !isPyramid &&
    isPreparedHealingWin(battle, result, props.userId);
  const preparedHealingStacks =
    result.preparedHealingSettlement && battle
      ? getPreparedHealingStacks(battle, props.userId)
      : [];
  const toHospital =
    !!battleRef.current &&
    !!result &&
    sendsToHospital(battleRef.current, result.curHealth);

  // Keep the destination and caption together. Only the generic exit closes the
  // world dialog, leaving the instructor and other battle-specific routes intact.
  const primary = returnToPost
    ? { href: "/travel", label: "Return to instructor" }
    : isLesson
      ? { href: "/academy", label: "Return to Academy" }
      : isPyramid
        ? { href: "/combat", label: "Continue Pyramid" }
        : toHospital
          ? {
              href: "/hospital",
              label: isTutorialFight ? "Continue" : "Return to Hospital",
            }
          : isWorldCentric
            ? { href: "/travel", label: "Close" }
            : {
                href: "/profile",
                label: isTutorialFight ? "Continue" : "Return to Profile",
              };
  const closeToWorld = primary.href === "/travel" && !returnToPost;
  const isReturning = returningTo === primary.href;
  const guidedResult = isWorldCentric && isTutorialFight && closeToWorld;
  const dismissGuard = useContext(ScreenDismissContext);
  const closeLink = useRef<HTMLAnchorElement>(null);
  // Escape and the frame's close button must wait for the same claim and
  // profile settlement as the exit beside the reward.
  useEffect(() => {
    if (!dismissGuard || !closeToWorld) return;
    const dismiss = () => closeLink.current?.click();
    dismissGuard.current = dismiss;
    return () => {
      if (dismissGuard.current === dismiss) dismissGuard.current = null;
    };
  }, [dismissGuard, closeToWorld]);

  const handleBattleReturn = async (
    event: React.MouseEvent<HTMLAnchorElement>,
    destination: string,
  ) => {
    const toMap = destination === "/travel";
    if (
      !toMap &&
      (battleRef.current?.extraState.combatLesson ||
        !currentStep ||
        !userData?.tutorialOn ||
        isPyramid)
    )
      return;
    if (returnLockRef.current || isClaiming) {
      event.preventDefault();
      return;
    }
    const resolveReturnPage = (
      profile:
        | { tutorialOn?: boolean | null; tutorialStep?: number | null; status?: string }
        | null
        | undefined,
    ) => {
      const page =
        isTutorialFight &&
        profile &&
        getTutorialBattleReturnPage(
          profile,
          battleType,
          fightClaim || hadFightClaimRef.current
            ? "/profile"
            : getTutorialNextLessonPage(
                TUTORIAL_STEPS,
                profile.tutorialStep,
                result.outcome,
              ),
        );
      return page || destination;
    };
    // Reuse a settled non-BATTLE profile when combat and any on-screen claim have
    // already updated it, avoiding a redundant read that can race an in-flight
    // tutorial-step write. Fall back to a fresh read when the cache is unsettled, still
    // in battle, or has not reflected a hospitalizing loss.
    if (
      prepareUserUpdate() !== undefined &&
      userData?.status &&
      userData.status !== "BATTLE" &&
      !userData.battleId &&
      (!toHospital || userData.status === "HOSPITALIZED")
    ) {
      if (closeToWorld && userData.status === "HOSPITALIZED") {
        event.preventDefault();
        router.replace("/hospital", { scroll: false });
        return;
      }
      if (toMap) {
        resumeLesson(userData.userQuests);
        return;
      }
      event.preventDefault();
      router.push(resolveReturnPage(userData));
      return;
    }
    event.preventDefault();
    returnLockRef.current = true;
    setReturningTo(destination);
    try {
      // Travel redirects a cached BATTLE profile back to the fight that just ended.
      const { userData: profile } = await utils.profile.getUser.fetch(undefined, {
        staleTime: 0,
      });
      if (
        toMap &&
        (!profile?.status || profile.status === "BATTLE" || profile.battleId)
      ) {
        showMutationToast({
          success: false,
          message: "Your battle is still settling. Please try returning again.",
        });
        return;
      }
      if (toMap && profile) resumeLesson(profile.userQuests);
      if (closeToWorld)
        router.replace(profile?.status === "HOSPITALIZED" ? "/hospital" : destination, {
          scroll: false,
        });
      else router.push(toMap ? destination : resolveReturnPage(profile));
    } catch {
      showMutationToast({
        success: false,
        message: "Could not load your updated character. Please try returning again.",
      });
    } finally {
      returnLockRef.current = false;
      setReturningTo(undefined);
    }
  };

  return (
    // A lesson pointing at Continue leaves the whole result lit, so the win and its
    // rewards stay readable around the way on.
    <div
      data-spotlight-panel=""
      data-guided-result={guidedResult || undefined}
      className={cn("relative z-20 bg-black/90", showPvpMap && "max-md:z-0")}
    >
      <div className="mx-auto max-w-3xl px-3 pb-3 text-center text-white sm:px-5 sm:pb-5">
        <p className="p-5 pb-2 text-3xl">
          {lessonPassed && !curriculum[lesson].knockout
            ? "Drill complete"
            : `You ${result.outcome}`}
        </p>
        <div className="space-y-4 bg-background p-3 text-foreground sm:p-4">
          {result.hunting && (
            <HuntingBoard
              victory={result.hunting}
              onStarted={() => setBattleAtom(undefined)}
            />
          )}
          {lessonPassed && <p>{lessonRecaps[lesson]}</p>}
          <CombatNotices
            notices={result.notifications}
            compactQuest={guidedResult && result.outcome === "Won"}
          />
          {!isLesson && (
            <CombatRewards
              result={result}
              isOutlaw={!!userData?.isOutlaw}
              countsForPvpKillQuests={
                !!battleType && WIN_TRACKER_TASKS[battleType] === "pvp_kills"
              }
              showPvpEnergy={
                !!battleRef.current &&
                isPvpEnergyRewardBattle(battleRef.current, props.userId)
              }
            />
          )}
          {props.questUpdate}
        </div>
        <div
          className={cn(
            "grid gap-2 pt-3",
            showPvpMap && !closeToWorld
              ? "grid-cols-2"
              : "sm:grid-cols-2 [&>:only-child]:sm:col-span-2",
          )}
        >
          {fightClaim && (
            <TutorialFightClaim
              {...fightClaim}
              disabled={isReturning}
              onPendingChange={setIsClaiming}
            />
          )}
          <Button
            asChild
            id="return"
            // Beside a reward to claim, the exit steps back; it is the call to action
            // once the reward is in hand.
            variant={fightClaim ? "outline" : undefined}
            size={isTutorialFight ? "xl" : undefined}
            decoration={isTutorialFight && !fightClaim ? "gold" : undefined}
            className={cn(
              "w-full",
              isTutorialFight && "h-auto min-h-14",
              showPvpMap && "h-auto min-h-[44px] whitespace-normal",
              isReturnDisabled && returningClassName,
            )}
          >
            <Link
              ref={closeLink}
              href={primary.href}
              replace={closeToWorld}
              scroll={closeToWorld ? false : undefined}
              aria-disabled={isReturnDisabled || undefined}
              aria-busy={isReturning || undefined}
              tabIndex={isReturnDisabled ? -1 : undefined}
              onClick={(event) => {
                if (isReturnDisabled) {
                  event.preventDefault();
                  return;
                }
                if (isPyramid) setBattleState(undefined);
                void handleBattleReturn(event, primary.href);
              }}
            >
              {isReturning ? "Returning..." : primary.label}
            </Link>
          </Button>
          {showShrineAgain && (
            <Button asChild id="toShrine" className="w-full">
              <Link href="/shrine">Back to Shrine</Link>
            </Button>
          )}
          {!isTutorialFight && props.arenaActions}
          {battleType === "QUICK_PVP" && (
            <Button asChild className="w-full">
              <Link href="/battlearena#Quick%20PvP">Back to Quick PvP</Link>
            </Button>
          )}
          {battleType === "RANKED_PVP" && (
            <Button asChild id="toPvpRank" className="w-full">
              <Link href="/battlearena#PVP%20Rank">Back to PvP Queue</Link>
            </Button>
          )}
          {battleRef.current?.extraState.dungeon && (
            <Button asChild className="w-full">
              <Link href="/dungeon">Return to party</Link>
            </Button>
          )}
          {!closeToWorld && (showQuestMap || showPvpMap) && (
            <Button
              asChild
              id="toTravel"
              className={cn(
                "w-full",
                showPvpMap && "h-auto min-h-[44px] whitespace-normal",
                isReturnDisabled && returningClassName,
              )}
            >
              <Link
                href="/travel"
                aria-disabled={isReturnDisabled || undefined}
                aria-busy={returningTo === "/travel" || undefined}
                tabIndex={isReturnDisabled ? -1 : undefined}
                onClick={(event) => {
                  if (isReturnDisabled) {
                    event.preventDefault();
                    return;
                  }
                  void handleBattleReturn(event, "/travel");
                }}
              >
                {showPvpMap ? "Return to Map" : "To Map"}
              </Link>
            </Button>
          )}
          {battle &&
            result.preparedHealingSettlement &&
            preparedHealingStacks.length > 0 && (
              <PreparedCombatHealing
                key={battle.id}
                battleId={battle.id}
                userId={props.userId}
                settlement={result.preparedHealingSettlement}
                prepared={preparedHealingStacks}
              />
            )}
          {showsPreparedHealingHint(result, preparedHealingStacks) && (
            <p className="col-span-full text-sm text-balance text-white/70">
              Quick heal: equip a healing potion in your{" "}
              <Link href="/items" className="underline hover:text-white">
                battle pouch
              </Link>{" "}
              before your fight to heal here.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

/** Claims the reward a guided fight's win earned, through the logbook's own claim. */
const TutorialFightClaim: React.FC<{
  questId: string;
  label: string;
  disabled?: boolean;
  onPendingChange: (pending: boolean) => void;
}> = ({ questId, label, disabled, onPendingChange }) => {
  const { checkRewards, isCheckingRewards } = useCheckRewards();
  useEffect(() => {
    onPendingChange(isCheckingRewards);
    return () => onPendingChange(false);
  }, [isCheckingRewards, onPendingChange]);
  return (
    <Button
      type="button"
      id={TUTORIAL_FIGHT_CLAIM_ID}
      size="xl"
      decoration="gold"
      // A claim names every reward, so a long one wraps rather than overflowing.
      className="h-auto min-h-14 w-full py-2 text-balance whitespace-normal"
      disabled={disabled || isCheckingRewards}
      aria-busy={isCheckingRewards || undefined}
      onClick={() => checkRewards({ questId })}
    >
      {isCheckingRewards ? (
        <Loader2 className="mr-2 h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        <Gift className="mr-2 h-5 w-5 shrink-0" aria-hidden="true" />
      )}
      {isCheckingRewards ? "Claiming" : label}
    </Button>
  );
};

/** A return link stays inert while a claim or profile refresh is in flight. */
const returningClassName = "pointer-events-none opacity-50";
