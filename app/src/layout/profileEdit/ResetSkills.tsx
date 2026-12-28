"use client";

import type React from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { COST_SKILL_RESET } from "@/drizzle/constants";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import Confirm from "@/layout/Confirm";
import Countdown from "@/layout/Countdown";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import { cn } from "@/libs/shadui";
import { SKILL_RESET_WARNING } from "@/libs/skillRequirements";
import { freeResetNote } from "@/libs/skillReset";
import { isStaffMember } from "@/utils/permissions";
import { getFirstOfNextMonth } from "@/utils/time";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/**
 * Reset skills component
 */
export const ResetSkills: React.FC = () => {
  const skillReset = useSkillReset();
  const { resetInfo } = skillReset;

  // Skill resets renew monthly
  const skillResetResetTime = getFirstOfNextMonth();

  return (
    <div className="space-y-4 p-4">
      <SkillResetFeedback skillReset={skillReset} />
      {/* Skill Reset Timer */}
      {resetInfo && !resetInfo.isFree && (
        <div className="mb-4 rounded-lg bg-slate-100 p-4 dark:bg-slate-800">
          <div className="space-y-2 text-center">
            <p className="text-muted-foreground text-sm">
              You have used {resetInfo.freeResetsUsed} shared Skills / Bloodright{" "}
              {resetInfo.freeResetsUsed === 1 ? "reset" : "resets"} this month.
              {resetInfo.freeResetsRemaining === 0 &&
                " You must wait for monthly reset or pay reputation points."}
            </p>
            <p className="font-semibold text-lg">
              Next free skill reset available:{" "}
              <Countdown targetDate={skillResetResetTime} />
            </p>
          </div>
        </div>
      )}

      <div className="space-y-2 pb-4">
        <p className="text-muted-foreground text-sm">
          This will reset all your skill tree investments and refund all spent skill
          points. {SKILL_RESET_WARNING}
        </p>
      </div>

      <ResetSkillsButton skillReset={skillReset} className="w-full" />
    </div>
  );
};

/**
 * The player's skill reset: its allowance, request and outcome. A dialog calls this outside
 * its content, so a pending reset outlives the content and can keep the dialog open.
 */
export const useSkillReset = ({ enabled = true }: { enabled?: boolean } = {}) => {
  const actionFeedback = useMutationFeedback();
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    reputationPoints: u.reputationPoints,
    staffAccount: u.staffAccount,
  }));
  const utils = api.useUtils();

  // Read both again on every visit: another device can spend the free reset or reset the
  // skills, and the server charges by its own count whatever is shown here.
  const allowance = api.skillTree.getResetInfo.useQuery(undefined, {
    enabled,
    staleTime: 0,
  });
  // A failed read keeps the last skills on screen, which a completed reset has removed.
  const ownedSkills = api.skillTree.getUserSkills.useQuery(undefined, {
    enabled,
    staleTime: 0,
  });
  const reads = [allowance, ownedSkills];
  // An unconfirmed or refused reset means the player saw outdated skills, price or balance.
  const readAgain = () =>
    Promise.all([
      utils.skillTree.getUserSkills.invalidate(),
      utils.skillTree.getFolderStats.invalidate(),
      utils.skillTree.getResetInfo.invalidate(),
      utils.profile.getUser.invalidate(),
    ]);

  // Mutations
  const { mutate: resetSkills, isPending } = api.skillTree.resetSkillPoints.useMutation(
    {
      // Never queue a destructive reset for reconnect and lock the dialog while offline.
      networkMode: "always",
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _input, revision) => {
        actionFeedback.report(data);
        if (!data.success) {
          await readAgain();
          return;
        }
        await Promise.all([
          updateUser(data, { revision, delta: data.userDelta }),
          utils.skillTree.getUserSkills.invalidate(),
          utils.skillTree.getFolderStats.invalidate(),
          utils.skillTree.getResetInfo.invalidate(),
        ]);
      },
      // A lost response may hide a completed reset, so read its effects before offering
      // another one.
      onSettled: async (_data, error) => {
        if (error) await readAgain();
      },
    },
  );

  return {
    userData,
    resetInfo: allowance.data,
    /** Whether a reset would refund anything; the server refuses it otherwise. */
    hasSkills: !!ownedSkills.data?.activatedSkillCount,
    /**
     * Whether the price and skills shown are current; outdated ones could charge for a free
     * label or for a reset that already happened. A read paused offline is not idle.
     */
    isCurrent: reads.every((read) => read.isSuccess && read.fetchStatus === "idle"),
    isReadPaused: reads.some((read) => read.isPaused),
    isReadError: reads.some((read) => read.isError && read.fetchStatus === "idle"),
    retryReads: () => {
      for (const read of reads) if (read.isError) void read.refetch();
    },
    resetSkills: (input: { expectFree: boolean }) => {
      // An earlier outcome must not describe this attempt.
      actionFeedback.clear();
      resetSkills(input);
    },
    isPending,
    feedback: actionFeedback.feedback,
    clearFeedback: actionFeedback.clear,
  };
};

type SkillReset = ReturnType<typeof useSkillReset>;

/** The outcome of a reset, or a retry when its price or the skills could not be loaded. */
export const SkillResetFeedback: React.FC<{ skillReset: SkillReset }> = ({
  skillReset: { feedback, isReadError, retryReads },
}) => (
  <>
    {feedback && <FeedbackAlert feedback={feedback} />}
    {isReadError && (
      <QueryError
        message="Unable to load your skills and reset price."
        retryVariant="outline"
        onRetry={retryReads}
      />
    )}
  </>
);

interface ResetSkillsButtonProps {
  skillReset: SkillReset;
  className?: string;
  /** Style while the player can reset; an unaffordable reset is always destructive. */
  variant?: "default" | "outline";
}

/** Confirm and send a skill reset, labelled with its cost or remaining free resets. */
export const ResetSkillsButton: React.FC<ResetSkillsButtonProps> = ({
  skillReset,
  className,
  variant = "default",
}) => {
  const { userData, resetInfo, hasSkills, isCurrent, isReadError, isPending } =
    skillReset;

  // Only show if we have userData
  if (!userData) return <Loader explanation="Loading user" />;

  // Guards
  const isFree = resetInfo?.isFree;
  const canAffordPaid = userData.reputationPoints >= COST_SKILL_RESET;
  const canAfford = Boolean(isFree) || canAffordPaid;
  const canReset = isCurrent && hasSkills && canAfford && !isPending;
  const isUnavailable = isReadError || skillReset.isReadPaused;

  return (
    // Dismiss the confirmation when the price changes or cannot be verified.
    <Confirm
      key={isUnavailable ? "unavailable" : isFree ? "free" : "paid"}
      title="Confirm Skill Reset"
      confirmDisabled={!canReset}
      button={
        <Button
          id="reset-skills"
          type="submit"
          className={cn("h-auto min-h-9 text-balance whitespace-normal", className)}
          disabled={!canReset}
          variant={isCurrent && hasSkills && !canAfford ? "destructive" : variant}
        >
          {skillReset.isReadPaused ? (
            "Reconnect to reset skills"
          ) : isReadError ? (
            "Reset Skills"
          ) : isPending || !isCurrent ? (
            <Loader size={5} />
          ) : !hasSkills ? (
            "No Activated Skills to Reset"
          ) : isFree ? (
            `Reset Skills (${freeResetNote(
              isStaffMember(userData),
              resetInfo?.freeResetsRemaining ?? 0,
            )})`
          ) : canAffordPaid ? (
            `Reset Skills for ${COST_SKILL_RESET} Reps`
          ) : (
            `Need ${COST_SKILL_RESET - userData.reputationPoints} More Reps to Reset`
          )}
        </Button>
      }
      onAccept={(e) => {
        e.preventDefault();
        skillReset.resetSkills({ expectFree: Boolean(isFree) });
      }}
    >
      This will reset all your skill tree investments and refund all spent skill points
      {isFree
        ? isStaffMember(userData)
          ? " (Free for staff member)"
          : ". This uses a free monthly reset shared with Bloodright"
        : ` for ${COST_SKILL_RESET} reputation points`}
      . {SKILL_RESET_WARNING} This action cannot be undone. Are you sure you want to
      continue?
    </Confirm>
  );
};
