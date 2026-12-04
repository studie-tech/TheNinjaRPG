import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { getCurrentScope } from "@sentry/nextjs";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { TUTORIAL_STEPS_COUNT } from "@/drizzle/constants";
import { useFirstSessionReplay } from "@/hooks/useFirstSessionReplay";
import {
  createFirstSessionReplayClaim,
  DEVICE_PLAYED_STORAGE_KEY,
  FIRST_SESSION_REPLAY_STORAGE_KEY,
} from "@/libs/sessionReplay";
import { claimFirstSessionReplay } from "@/libs/sessionReplayRecorder";

const USER_ID = "user_first_timer";
const firstTimer = {
  userId: USER_ID,
  isFirstAccount: true,
  otherDeviceAccounts: 0,
  identityCreatedAt: new Date(),
};

// The recorder adds Sentry's Replay integration to the current client; a stub client
// stands in for Sentry.init and swaps the integration's start/stop for spies.
const start = mock(() => undefined);
const stop = mock(() => Promise.resolve());
const addIntegration = mock((integration: { start: unknown; stop: unknown }) => {
  integration.start = start;
  integration.stop = stop;
});

beforeEach(() => {
  getCurrentScope().setClient({ addIntegration } as never);
});

afterEach(() => {
  cleanup();
  getCurrentScope().setClient(undefined);
  window.localStorage.clear();
  window.sessionStorage.clear();
  start.mockClear();
  stop.mockClear();
  addIntegration.mockClear();
});

const storedClaim = () =>
  window.sessionStorage.getItem(FIRST_SESSION_REPLAY_STORAGE_KEY);

describe("claimFirstSessionReplay", () => {
  it("claims the registering tab for a first-time player", () => {
    claimFirstSessionReplay(firstTimer);
    expect(JSON.parse(storedClaim() ?? "null")).toMatchObject({ userId: USER_ID });
  });

  it("claims nothing when a character already played in this browser", () => {
    window.localStorage.setItem(DEVICE_PLAYED_STORAGE_KEY, "1");
    claimFirstSessionReplay(firstTimer);
    expect(storedClaim()).toBeNull();
  });

  it("claims nothing for an alt or a returning identity", () => {
    claimFirstSessionReplay({ ...firstTimer, isFirstAccount: false });
    claimFirstSessionReplay({ ...firstTimer, otherDeviceAccounts: 1 });
    claimFirstSessionReplay({ ...firstTimer, identityCreatedAt: new Date(0) });
    claimFirstSessionReplay({ ...firstTimer, userId: undefined });
    expect(storedClaim()).toBeNull();
  });
});

describe("useFirstSessionReplay", () => {
  const user = (tutorialStep: number, userId = USER_ID) => ({
    userId,
    tutorialOn: true,
    tutorialStep,
  });
  const claim = () =>
    window.sessionStorage.setItem(
      FIRST_SESSION_REPLAY_STORAGE_KEY,
      JSON.stringify(createFirstSessionReplayClaim(USER_ID, Date.now())),
    );

  it("marks the device as played on without recording when the tab holds no claim", async () => {
    renderHook(() => useFirstSessionReplay(user(3)));
    expect(window.localStorage.getItem(DEVICE_PLAYED_STORAGE_KEY)).toBe("1");
    await Promise.resolve();
    expect(addIntegration).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it("records the claimed player's tutorial and ends for good when it finishes", async () => {
    claim();
    const { rerender } = renderHook(({ step }) => useFirstSessionReplay(user(step)), {
      initialProps: { step: 0 },
    });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    rerender({ step: TUTORIAL_STEPS_COUNT });
    await waitFor(() => expect(stop).toHaveBeenCalled());
    expect(storedClaim()).toBeNull();
  });

  it("drops the claim instead of recording another account in the tab", async () => {
    claim();
    renderHook(() => useFirstSessionReplay(user(0, "user_alt")));
    expect(storedClaim()).toBeNull();
    await Promise.resolve();
    expect(start).not.toHaveBeenCalled();
  });

  it("drops an expired claim", async () => {
    window.sessionStorage.setItem(
      FIRST_SESSION_REPLAY_STORAGE_KEY,
      JSON.stringify({ userId: USER_ID, expiresAt: Date.now() - 1 }),
    );
    renderHook(() => useFirstSessionReplay(user(0)));
    expect(storedClaim()).toBeNull();
    await Promise.resolve();
    expect(start).not.toHaveBeenCalled();
  });
});
