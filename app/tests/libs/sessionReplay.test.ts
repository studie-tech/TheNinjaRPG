import { describe, expect, it } from "bun:test";
import { SDK_VERSION } from "@sentry/nextjs";
import replayPackage from "@sentry/replay/package.json";
import {
  createFirstSessionReplayClaim,
  FIRST_SESSION_REPLAY_WINDOW_MS,
  isFirstTimePlayerSignup,
  NEW_IDENTITY_MAX_AGE_MS,
  parseFirstSessionReplayClaim,
  shouldRecordFirstSession,
} from "@/libs/sessionReplay";

const NOW = Date.UTC(2026, 11, 4, 12);

const firstTimer = {
  isFirstAccount: true,
  hasPlayedOnDevice: false,
  otherDeviceAccounts: 0,
  identityCreatedAt: new Date(NOW - 5 * 60 * 1000),
  now: NOW,
};

describe("isFirstTimePlayerSignup", () => {
  it("accepts a signup when every signal agrees", () => {
    expect(isFirstTimePlayerSignup(firstTimer)).toBe(true);
  });

  it("rejects a signup the server ties to another account or history", () => {
    expect(isFirstTimePlayerSignup({ ...firstTimer, isFirstAccount: false })).toBe(
      false,
    );
    expect(isFirstTimePlayerSignup({ ...firstTimer, isFirstAccount: undefined })).toBe(
      false,
    );
  });

  it("rejects an alt made in a browser where a character already played", () => {
    expect(isFirstTimePlayerSignup({ ...firstTimer, hasPlayedOnDevice: true })).toBe(
      false,
    );
  });

  it("rejects an alt made while another account is signed in on the device", () => {
    expect(isFirstTimePlayerSignup({ ...firstTimer, otherDeviceAccounts: 1 })).toBe(
      false,
    );
    expect(
      isFirstTimePlayerSignup({ ...firstTimer, otherDeviceAccounts: undefined }),
    ).toBe(false);
  });

  it("rejects an identity that signed up before, such as a recreated character", () => {
    const oldIdentity = new Date(NOW - NEW_IDENTITY_MAX_AGE_MS - 1);
    expect(
      isFirstTimePlayerSignup({ ...firstTimer, identityCreatedAt: oldIdentity }),
    ).toBe(false);
    expect(isFirstTimePlayerSignup({ ...firstTimer, identityCreatedAt: null })).toBe(
      false,
    );
  });
});

describe("first-session replay claim", () => {
  it("lasts the replay window from registration", () => {
    expect(createFirstSessionReplayClaim("user-1", NOW)).toEqual({
      userId: "user-1",
      expiresAt: NOW + FIRST_SESSION_REPLAY_WINDOW_MS,
    });
  });

  it("round-trips through storage and treats anything malformed as no claim", () => {
    const claim = createFirstSessionReplayClaim("user-1", NOW);
    expect(parseFirstSessionReplayClaim(JSON.stringify(claim))).toEqual(claim);
    for (const raw of [null, "", "nope", "{}", '{"userId":1,"expiresAt":2}', "null"]) {
      expect(parseFirstSessionReplayClaim(raw)).toBeUndefined();
    }
  });
});

describe("shouldRecordFirstSession", () => {
  const claim = createFirstSessionReplayClaim("user-1", NOW);
  const recording = { claim, userId: "user-1", isInTutorial: true, now: NOW + 1000 };

  it("records the claimed character while it plays the tutorial", () => {
    expect(shouldRecordFirstSession(recording)).toBe(true);
  });

  it("never records without a claim", () => {
    expect(shouldRecordFirstSession({ ...recording, claim: undefined })).toBe(false);
  });

  it("stops once the tutorial is finished or switched off", () => {
    expect(shouldRecordFirstSession({ ...recording, isInTutorial: false })).toBe(false);
  });

  it("stops at the end of the window", () => {
    expect(shouldRecordFirstSession({ ...recording, now: claim.expiresAt })).toBe(
      false,
    );
  });

  it("does not record another account signed in to the same tab", () => {
    expect(shouldRecordFirstSession({ ...recording, userId: "user-2" })).toBe(false);
  });
});

describe("replay package", () => {
  // Sentry keeps each release's client under its own version key, so a recorder from
  // another release would never find the client and would send nothing.
  it("is the same Sentry release as the SDK", () => {
    expect(replayPackage.version).toBe(SDK_VERSION);
  });
});
