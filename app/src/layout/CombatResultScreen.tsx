import { useSetAtom } from "jotai";
import type React from "react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { CombatNotices, CombatRewards } from "@/layout/CombatRewards";
import { HuntingBoard } from "@/layout/HuntingBoard";
import Link from "@/layout/Link";
import { curriculum, lessonRecaps } from "@/libs/combat/curriculum";
import {
  isPvpEnergyRewardBattle,
  sendsToHospital,
  WIN_TRACKER_TASKS,
} from "@/libs/combat/settlement";
import type { BattleState, CombatResult, ReturnedBattle } from "@/libs/combat/types";
import { getIsolatedPyramid } from "@/libs/questRun";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import {
  getTutorialBattleReturnPage,
  getTutorialNextLessonPage,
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
  const tutorialReturnLockRef = useRef(false);
  const battleType = battleRef.current?.battleType;
  const setBattleAtom = useSetAtom(userBattleAtom);
  const { data: userData } = useRequiredUserDataSelector((u) => ({
    isOutlaw: u.isOutlaw,
    tutorialOn: u.tutorialOn,
    userQuests: u.userQuests,
  }));

  // A fight the tutorial teaches ends with one way forward to its next lesson.
  // The battle carries that identity from initiation (isTutorialGuidedBattle), so an
  // ordinary fight during the tutorial keeps its usual follow-ups.
  const isTutorialFight =
    !!currentStep &&
    !!userData?.tutorialOn &&
    !!battleRef.current?.extraState?.tutorialGuided;
  const showShrineAgain =
    !isTutorialFight && result?.outcome === "Won" && battleType === "SHRINE_WAR";
  const lesson = battleRef.current?.extraState.combatLesson;
  const isLesson = !!lesson;
  const lessonPassed = lesson && result.outcome === "Won";
  const showTravelBtn =
    !isLesson &&
    !isTutorialFight &&
    battleType === "QUEST" &&
    !getIsolatedPyramid(userData);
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
      getIsolatedPyramid(userData)
    )
      return;
    event.preventDefault();
    if (tutorialReturnLockRef.current) return;
    tutorialReturnLockRef.current = true;
    setIsReturningFromTutorial(true);
    try {
      // Navigation must wait for the confirmed profile: a cached BATTLE status
      // otherwise makes the tutorial redirect back to the fight that just ended.
      const profile = await utils.profile.getUser.fetch(undefined, { staleTime: 0 });
      const page =
        isTutorialFight &&
        profile.userData &&
        getTutorialBattleReturnPage(
          profile.userData,
          battleType,
          getTutorialNextLessonPage(
            TUTORIAL_STEPS,
            profile.userData.tutorialStep,
            result.outcome,
          ),
        );
      router.push(page || destination);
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
          <Button
            asChild
            id="return"
            size={isTutorialFight ? "xl" : undefined}
            decoration={isTutorialFight ? "gold" : undefined}
            className={cn("w-full", isReturningFromTutorial && returningClassName)}
          >
            <Link
              href={
                isLesson
                  ? "/academy"
                  : getIsolatedPyramid(userData)
                    ? "/combat"
                    : toHospital
                      ? "/hospital"
                      : "/profile"
              }
              aria-disabled={isReturningFromTutorial || undefined}
              aria-busy={isReturningFromTutorial || undefined}
              onClick={(event) => {
                if (getIsolatedPyramid(userData)) setBattleState(undefined);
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
                  : getIsolatedPyramid(userData)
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
          {showTravelBtn && (
            <Button asChild id="toTravel" className="w-full">
              <Link href="/travel">To Map</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

/** A return link stays inert while the tutorial confirms the profile it navigates with. */
const returningClassName = "pointer-events-none opacity-50";
