/**
 * Session Replay records one thing: a brand-new player's first visit, while they play the
 * Academy Trials. Replays are billed per replay, so nobody else ever starts one; the
 * Sentry sample rates stay at zero and recording starts only through `replay.start()`.
 *
 * Registration decides once whether the player is new, from the server's account history
 * (`createCharacter`'s `isFirstAccount`) and this device's own signals, and stores a claim
 * in sessionStorage. The claim belongs to the tab that registered: closing it ends the
 * first session, and since a character is created only once, no later visit can claim
 * again. It also ends when the tutorial does, or `FIRST_SESSION_REPLAY_WINDOW_MS` after
 * registration, whichever comes first.
 */

/** sessionStorage key of the registering tab's replay claim. */
export const FIRST_SESSION_REPLAY_STORAGE_KEY = "tnr-first-session-replay";

/** localStorage key set whenever a character plays on this device. */
export const DEVICE_PLAYED_STORAGE_KEY = "tnr-device-played";

/** How long after registration the first session may record; one Sentry replay is capped at 60 minutes too. */
export const FIRST_SESSION_REPLAY_WINDOW_MS = 60 * 60 * 1000;

/**
 * A Clerk identity older than this when its character is created belongs to someone who
 * signed up before, such as a player recreating a deleted character.
 */
export const NEW_IDENTITY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** The registering tab's permission to record, until `expiresAt` (epoch ms). */
export type FirstSessionReplayClaim = { userId: string; expiresAt: number };

/**
 * Whether a registration is a first-time player's: every signal has to agree, and a
 * missing signal counts against it.
 * - `isFirstAccount`: the server found no other account on the signup IP, and no payment
 *   or sanction history for the identity.
 * - `hasPlayedOnDevice`: some character already played in this browser.
 * - `otherDeviceAccounts`: Clerk sessions in this browser for any other account.
 * - `identityCreatedAt`: when the Clerk identity signed up.
 */
export const isFirstTimePlayerSignup = (signals: {
  isFirstAccount: boolean | undefined;
  hasPlayedOnDevice: boolean;
  otherDeviceAccounts: number | undefined;
  identityCreatedAt: Date | null | undefined;
  now: number;
}) =>
  signals.isFirstAccount === true &&
  !signals.hasPlayedOnDevice &&
  signals.otherDeviceAccounts === 0 &&
  !!signals.identityCreatedAt &&
  signals.now - signals.identityCreatedAt.getTime() <= NEW_IDENTITY_MAX_AGE_MS;

/** The claim a first-time player's registration stores in its tab. */
export const createFirstSessionReplayClaim = (
  userId: string,
  now: number,
): FirstSessionReplayClaim => ({
  userId,
  expiresAt: now + FIRST_SESSION_REPLAY_WINDOW_MS,
});

/** Read a stored claim; anything malformed is no claim. */
export const parseFirstSessionReplayClaim = (
  raw: string | null,
): FirstSessionReplayClaim | undefined => {
  if (!raw) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === "object" &&
      value !== null &&
      "userId" in value &&
      "expiresAt" in value &&
      typeof value.userId === "string" &&
      typeof value.expiresAt === "number"
    ) {
      return { userId: value.userId, expiresAt: value.expiresAt };
    }
  } catch {
    // Not JSON: treated as no claim.
  }
  return undefined;
};

/**
 * Whether this tab records now: it holds an unexpired claim for the signed-in character,
 * and that character is still in the tutorial (`isTutorialActive`).
 */
export const shouldRecordFirstSession = (props: {
  claim: FirstSessionReplayClaim | undefined;
  userId: string;
  isInTutorial: boolean;
  now: number;
}) =>
  !!props.claim &&
  props.claim.userId === props.userId &&
  props.now < props.claim.expiresAt &&
  props.isInTutorial;
