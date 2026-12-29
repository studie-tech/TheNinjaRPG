import type { RouterOutputs } from "@/app/_trpc/client";
import type { UserData } from "@/drizzle/schema";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Replace only the displayed war's attempt after a confirmed start or cancellation. */
export const getWarMissionPanelUpdate = (
  current: RouterOutputs["war"]["getObjectiveWarInfo"],
  { warId, attemptId }: { warId: string; attemptId?: string },
  attempt: UserData["warMission"],
) => {
  if (current?.war.id !== warId || current.attempt?.id !== attemptId) return;
  if (
    attempt
      ? current.attempt || attempt.warId !== warId
      : current.attempt?.warId !== warId
  )
    return;
  return { ...current, attempt };
};

/** Publish the exact guarded war-mission attempt so its countdown starts immediately. */
export const getStartWarMissionUserUpdate = (attempt: UserData["warMission"]) => ({
  userPatch: { warMission: attempt },
});

/** Confirm that a mercenary invitation leaves the caller's profile unchanged. */
export const getInviteMercenaryUserUpdate = () => ({
  userPatch: {},
});

/** Clear the caller's completed war mission. */
export const getCompleteWarMissionUserUpdate = () => ({
  userPatch: { warMission: null },
});

/** Clear the cancelled war mission only after the guarded cancellation affected a row. */
export const getCancelWarMissionUserUpdate = ({
  cancelledRowsAffected,
}: {
  cancelledRowsAffected: number;
}) => ({
  userPatch: cancelledRowsAffected ? { warMission: null } : undefined,
});

/** Publish the caller's QUEUED status immediately after claiming a Cypher Hunt lobby seat. */
export const getJoinCypherQueueUserUpdate = () => ({
  userPatch: { status: "QUEUED" as const },
});

/** Restore AWAKE status only when the guarded wake update transitioned the user out of QUEUED. */
export const getLeaveCypherQueueUserUpdate = ({
  wokeRowsAffected,
}: {
  wokeRowsAffected: number;
}) => ({
  userPatch: wokeRowsAffected ? { status: "AWAKE" as const } : undefined,
});

/** Forward the battle-initiation userPatch when launching a Cypher Boss fight. */
export const getStartCypherBattleUserUpdate = (result: {
  userPatch?: UserDeltaResponse["userPatch"];
}) => (result.userPatch ? { userPatch: result.userPatch } : {});
