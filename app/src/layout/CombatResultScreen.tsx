import { useSetAtom } from "jotai";
import { Gift, Loader2 } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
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
import { getPreparedHealingStacks, isPreparedHealingWin } from "@/libs/itemHealing";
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
import { useRequiredUserDataSelector, userBattleAtom } from "@/utils/UserContext";

interface CombatResultScreenProps {
  result: CombatResult;
  battleRef: React.RefObject<ReturnedBattle | null | undefined>;
  userId: string;
  currentStep: TutorialStepConfig | undefined;
  setBattleState: React.Dispatch<React.SetStateAction<BattleState | undefined>>;
  arenaActions?: React.ReactNode;
}

/** The outcome of a finished battle, its rewards and the ways to leave it. */
export const CombatResultScreen: React.FC<CombatResultScreenProps> = (props) => {
  const { result, battleRef, currentStep, setBattleState } = props;
  const router = useRouter();
  const utils = api.useUtils();
  const [isReturningFromTutorial, setIsReturningFromTutorial] = useState(false);
  const [isClaiming, setIsClaiming] = useState(false);
  const isReturnDisabled = isReturningFromTutorial || isClaiming;
  const tutorialReturnLockRef = useRef(false);
  // A result screen that offered a claim still returns to the profile after it is claimed,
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
  // Travel redirects a cached BATTLE profile to Combat until settlement reconciles it.
  const isMapReturnPending = showPvpMap && (!userData || userData.status === "BATTLE");
  const preparedHealingStacks =
    result.preparedHealingSettlement && battle
      ? getPreparedHealingStacks(battle, props.userId)
      : [];
  const toHospital =
    !!battleRef.current &&
    !!result &&
    sendsToHospital(battleRef.current, result.curHealth);

  const handleTutorialBattleReturn = async (
    event: React.MouseEvent<HTMLAnchorElement>,
    destination: string,
  ) => {
    if (
      battleRef.current?.extraState.combatLesson ||
      !currentStep ||
      !userData?.tutorialOn ||
      isPyramid
    )
      return;
    event.preventDefault();
    if (tutorialReturnLockRef.current || isClaiming) return;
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
      userData.status &&
      userData.status !== "BATTLE" &&
      !userData.battleId &&
      (!toHospital || userData.status === "HOSPITALIZED")
    ) {
      router.push(resolveReturnPage(userData));
      return;
    }
    tutorialReturnLockRef.current = true;
    setIsReturningFromTutorial(true);
    try {
      // Navigation must wait for the confirmed profile: a cached BATTLE status
      // otherwise makes the tutorial redirect back to the fight that just ended.
      const profile = await utils.profile.getUser.fetch(undefined, { staleTime: 0 });
      router.push(resolveReturnPage(profile.userData));
    } catch {
      showMutationToast({
        success: false,
        message: "Could not load your updated character. Please try returning again.",
      });
    } finally {
      tutorialReturnLockRef.current = false;
      setIsReturningFromTutorial(false);
    }
  };

  return (
    // A lesson pointing at Continue leaves the whole result lit, so the win and its
    // rewards stay readable around the way on.
    <div data-spotlight-panel="" className="relative z-20 bg-black/90">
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
          <CombatNotices notices={result.notifications} />
          {!isLesson && (
            <CombatRewards
              result={result}
              isOutlaw={!!userData?.isOutlaw}
              isQuest={battleType === "QUEST"}
              countsForPvpKillQuests={
                !!battleType && WIN_TRACKER_TASKS[battleType] === "pvp_kills"
              }
              showPvpEnergy={
                !!battleRef.current &&
                isPvpEnergyRewardBattle(battleRef.current, props.userId)
              }
            />
          )}
        </div>
        <div className="grid gap-2 pt-3 sm:grid-cols-2 [&>:only-child]:sm:col-span-2">
          {fightClaim && (
            <TutorialFightClaim
              {...fightClaim}
              disabled={isReturningFromTutorial}
              onPendingChange={setIsClaiming}
            />
          )}
          <Button
            asChild
            id="return"
            // Beside a reward to claim, Continue steps back; it is the call to action
            // once the reward is in hand.
            variant={fightClaim ? "outline" : undefined}
            size={isTutorialFight ? "xl" : undefined}
            decoration={isTutorialFight && !fightClaim ? "gold" : undefined}
            className={cn(
              "w-full",
              isTutorialFight && "h-auto min-h-14",
              showPvpMap && "min-h-[44px]",
              isReturnDisabled && returningClassName,
            )}
          >
            <Link
              href={
                isLesson
                  ? "/academy"
                  : isPyramid
                    ? "/combat"
                    : toHospital
                      ? "/hospital"
                      : "/profile"
              }
              aria-disabled={isReturnDisabled || undefined}
              aria-busy={isReturningFromTutorial || undefined}
              tabIndex={isReturnDisabled ? -1 : undefined}
              onClick={(event) => {
                if (isReturnDisabled) {
                  event.preventDefault();
                  return;
                }
                if (isPyramid) setBattleState(undefined);
                void handleTutorialBattleReturn(
                  event,
                  toHospital ? "/hospital" : "/profile",
                );
              }}
            >
              {isReturningFromTutorial
                ? "Returning..."
                : isLesson
                  ? "Return to Academy"
                  : isPyramid
                    ? "Continue Pyramid"
                    : isTutorialFight
                      ? "Continue"
                      : `Return to ${toHospital ? "Hospital" : "Profile"}`}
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
          {(showQuestMap || showPvpMap) && (
            <Button
              asChild
              id="toTravel"
              className={cn(
                "w-full",
                showPvpMap && "min-h-[44px]",
                isMapReturnPending && "opacity-50",
              )}
            >
              <Link
                href="/travel"
                aria-disabled={isMapReturnPending || undefined}
                onClick={(event) => {
                  if (isMapReturnPending) event.preventDefault();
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

/** A return link stays inert while a claim or tutorial profile refresh is in flight. */
const returningClassName = "pointer-events-none opacity-50";
