import { getClient } from "@sentry/nextjs";
import type { replayIntegration } from "@sentry/replay";
import {
  createFirstSessionReplayClaim,
  DEVICE_PLAYED_STORAGE_KEY,
  FIRST_SESSION_REPLAY_STORAGE_KEY,
  type FirstSessionReplayClaim,
  isFirstTimePlayerSignup,
  parseFirstSessionReplayClaim,
} from "@/libs/sessionReplay";
import {
  safeLocalStorageGetItem,
  safeLocalStorageSetItem,
  safeSessionStorageGetItem,
  safeSessionStorageRemoveItem,
  safeSessionStorageSetItem,
} from "@/utils/storage";

type Replay = ReturnType<typeof replayIntegration>;

/**
 * Store the registering tab's replay claim when the new character is a first-time
 * player's (see `isFirstTimePlayerSignup`). Called once, when `createCharacter` succeeds
 * and before the character first loads, so this device's played marker is still unset
 * for a brand-new player.
 */
export const claimFirstSessionReplay = (signals: {
  userId: string | undefined;
  isFirstAccount: boolean | undefined;
  otherDeviceAccounts: number | undefined;
  identityCreatedAt: Date | null | undefined;
}) => {
  const now = Date.now();
  const hasPlayedOnDevice = safeLocalStorageGetItem(DEVICE_PLAYED_STORAGE_KEY) !== null;
  if (!signals.userId) return;
  if (!isFirstTimePlayerSignup({ ...signals, hasPlayedOnDevice, now })) return;
  const claim = createFirstSessionReplayClaim(signals.userId, now);
  safeSessionStorageSetItem(FIRST_SESSION_REPLAY_STORAGE_KEY, JSON.stringify(claim));
};

/** Remember that a character played in this browser, so later signups here are not first-time players. */
export const markDevicePlayed = () => {
  if (safeLocalStorageGetItem(DEVICE_PLAYED_STORAGE_KEY) !== null) return;
  safeLocalStorageSetItem(DEVICE_PLAYED_STORAGE_KEY, "1");
};

/** This tab's replay claim, if it registered a first-time player. */
export const readFirstSessionReplayClaim = (): FirstSessionReplayClaim | undefined =>
  parseFirstSessionReplayClaim(
    safeSessionStorageGetItem(FIRST_SESSION_REPLAY_STORAGE_KEY),
  );

/** End the first session for good: the claim is gone, so nothing in this tab records again. */
export const endFirstSessionReplay = () => {
  safeSessionStorageRemoveItem(FIRST_SESSION_REPLAY_STORAGE_KEY);
  void stopSessionReplay();
};

let replayLoad: Promise<Replay | undefined> | undefined;
let isReplayWanted = false;

/**
 * The recorder (rrweb) is a separate chunk fetched the first time a replay starts, so no
 * other player downloads it. Sentry's `replaysSessionSampleRate` and
 * `replaysOnErrorSampleRate` are zero, so adding the integration records nothing until
 * `start()`, and a session that expires (15 idle minutes, or 60 in all) is not renewed.
 */
const loadReplay = () => {
  replayLoad ??= import("@sentry/replay")
    .then(({ replayIntegration }) => {
      const client = getClient();
      if (!client) return undefined;
      const replay = replayIntegration();
      client.addIntegration(replay);
      return replay;
    })
    .catch(() => {
      // The chunk failed to load (offline, deployment change): this page records nothing,
      // and a later page may try again.
      replayLoad = undefined;
      return undefined;
    });
  return replayLoad;
};

/** Start (or resume, after a reload in the same tab) this tab's replay. */
export const startSessionReplay = async () => {
  isReplayWanted = true;
  const replay = await loadReplay();
  if (isReplayWanted) replay?.start();
};

/** Stop recording, if this page ever started. */
export const stopSessionReplay = async () => {
  isReplayWanted = false;
  if (!replayLoad) return;
  const replay = await replayLoad;
  await replay?.stop();
};
