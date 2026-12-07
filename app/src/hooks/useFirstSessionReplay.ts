import { useEffect } from "react";
import { shouldRecordFirstSession } from "@/libs/sessionReplay";
import {
  endFirstSessionReplay,
  markDevicePlayed,
  readFirstSessionReplayClaim,
  startSessionReplay,
  stopSessionReplay,
} from "@/libs/sessionReplayRecorder";
import { isTutorialActive } from "@/libs/tutorialStatus";

/**
 * Records a first-time player's first session (see `@/libs/sessionReplay`) and marks this
 * device as played on for every character that loads. Once the claim no longer applies,
 * because the tutorial is done, the window has passed or another account is signed in, it
 * is dropped and this tab never records again.
 */
export const useFirstSessionReplay = (
  user:
    | { userId: string; tutorialOn?: boolean | null; tutorialStep?: number | null }
    | undefined,
) => {
  const userId = user?.userId;
  const isInTutorial = isTutorialActive(user);
  useEffect(() => {
    if (!userId) {
      void stopSessionReplay();
      return;
    }
    markDevicePlayed();
    const claim = readFirstSessionReplayClaim();
    if (!claim) return;
    const now = Date.now();
    if (!shouldRecordFirstSession({ claim, userId, isInTutorial, now })) {
      endFirstSessionReplay();
      return;
    }
    void startSessionReplay();
    const expiry = setTimeout(endFirstSessionReplay, claim.expiresAt - now);
    return () => clearTimeout(expiry);
  }, [userId, isInTutorial]);
};
