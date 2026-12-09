import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { MINIGAME_STAMP_INTERVAL_MS } from "@/drizzle/constants";
import { useMinigameSession } from "@/hooks/useMinigameSession";
import { deferred } from "../setup/deferred";
import { mockUserContextValue } from "../setup/userContext";

type Answer = {
  success: boolean;
  message: string;
  protected: boolean;
  ended?: boolean;
  reason?: string;
  userPatch?: { status: string };
};

const realProfile = client.api.profile;
const profileKey = getQueryKey(realProfile.getUser, undefined, "query");

const protectedAnswer: Answer = {
  success: true,
  message: "",
  protected: true,
  userPatch: { status: "MINIGAME" },
};
const awakeAnswer = (reason?: string): Answer => ({
  success: false,
  message: "",
  protected: false,
  ...(reason ? { reason } : {}),
  userPatch: { status: "AWAKE" },
});

/** Each request waits until the test answers it, in any order. */
const calls: {
  kind: string;
  input: unknown;
  answer: ReturnType<typeof deferred<Answer>>;
}[] = [];
const mutationMeta: { kind: string; quiet: boolean }[] = [];
const request = (kind: string) => (input: unknown) => {
  const answer = deferred<Answer>();
  calls.push({ kind, input, answer });
  return answer.promise;
};
const kinds = () => calls.map((call) => call.kind);
const last = (kind: string) => calls.filter((call) => call.kind === kind).at(-1);

let status = "AWAKE";
let rank = "CHUNIN";
const updateUser = vi.fn(async () => true);
let queryClient: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

const render = () => renderHook(() => useMinigameSession("towerDefense"), { wrapper });

/** The page becomes visible again, which reports in at once. */
const becomeVisible = () =>
  document.dispatchEvent(
    new (document.defaultView as Window & typeof globalThis).Event("visibilitychange"),
  );

/** Let pending promise callbacks and state updates settle. */
const flush = () =>
  act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));

const answer = async (kind: string, value: Answer | Error) => {
  const call = last(kind);
  if (!call) throw new Error(`No ${kind} request`);
  if (value instanceof Error) call.answer.reject(value);
  else call.answer.resolve(value);
  await flush();
};

beforeEach(() => {
  calls.length = 0;
  mutationMeta.length = 0;
  status = "AWAKE";
  rank = "CHUNIN";
  updateUser.mockClear();
  queryClient = new QueryClient();
  mockUserContextValue(() => ({
    data: { status, rank } as never,
    prepareUserUpdate: () => 7,
    updateUser,
    pusher: { connection: { socket_id: "socket-1" } } as never,
  }));
  const mutation = (kind: string) => ({
    useMutation: (options?: { meta?: { handlesTransportError?: boolean } }) => {
      mutationMeta.push({ kind, quiet: !!options?.meta?.handlesTransportError });
      return {
        mutateAsync: request(
          kind === "enter" && !options?.meta?.handlesTransportError ? "resume" : kind,
        ),
      };
    },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: realProfile,
    minigame: {
      enter: mutation("enter"),
      seen: mutation("seen"),
      leave: mutation("leave"),
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("states", () => {
  it("enters after a start and maps the answer, patching through updateUser", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "enter"));
    expect(kinds()).toEqual(["enter"]);
    expect(last("enter")?.input).toEqual({
      game: "towerDefense",
      session: "token-1",
      originSocketId: "socket-1",
    });
    await answer("enter", protectedAnswer);
    expect(result.current.state).toBe("protected");
    expect(updateUser).toHaveBeenCalledWith(protectedAnswer, { revision: 7 });
  });

  it("stamps a reloaded session without entering", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    expect(kinds()).toEqual(["seen"]);
    await answer("seen", protectedAnswer);
    expect(result.current.state).toBe("protected");
  });

  it("never stamps a page without a session", () => {
    const { result } = render();
    act(() => result.current.track(null, "stamp"));
    expect(kinds()).toEqual([]);
    expect(result.current.state).toBe("hidden");
  });

  it("calls nothing for restricted ranks", () => {
    rank = "GENIN";
    const { result } = render();
    act(() => result.current.track("token-1", "enter"));
    expect(kinds()).toEqual([]);
    expect(result.current.state).toBe("hidden");
    expect(result.current.isAvailable).toBe(false);
  });

  it("stops reporting in while not protected and keeps the unprotected reason", async () => {
    const { result, rerender } = render();
    act(() => result.current.track("token-1", "enter"));
    await answer("enter", awakeAnswer("sleepLocation"));
    expect(result.current.state).toBe("unprotected");
    expect(result.current.reason).toBe("sleepLocation");
    act(() => becomeVisible());
    expect(kinds()).toEqual(["enter"]);
    // Another tab entered: the profile shows MINIGAME, and reporting resumes, never entering.
    status = "MINIGAME";
    rerender();
    act(() => becomeVisible());
    expect(kinds()).toEqual(["enter", "seen"]);
    await answer("seen", awakeAnswer());
    expect(result.current.state).toBe("unprotected");
    expect(result.current.reason).toBe("sleepLocation");
  });

  it("ends for good on an inactive session", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", {
      success: false,
      message: "",
      protected: false,
      ended: true,
    });
    expect(result.current.state).toBe("hidden");
    act(() => becomeVisible());
    expect(kinds()).toEqual(["seen"]);
  });

  it("shows reconnecting once the last confirmed stamp was sent 8 minutes ago", async () => {
    const start = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(start);
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    now.mockReturnValue(start + 8 * 60_000 + 1000);
    await answer("seen", protectedAnswer);
    await flush();
    expect(result.current.state).toBe("paused");
    expect(result.current.isReconnecting).toBe(true);
  });

  it("enables Resume only for an awake player with nothing pending", async () => {
    const { result, rerender } = render();
    act(() => result.current.track("token-1", "enter"));
    expect(result.current.canResume).toBe(false);
    expect(result.current.canLeave).toBe(false);
    await answer("enter", awakeAnswer("noWarCamp"));
    expect(result.current.canResume).toBe(true);
    status = "ASLEEP";
    rerender();
    expect(result.current.canResume).toBe(false);
    status = "AWAKE";
    rerender();
    act(() => void result.current.resume());
    // Resume is the player's action: it uses the mutation without quiet error handling.
    expect(kinds()).toEqual(["enter", "resume"]);
    expect(mutationMeta).toContainEqual({ kind: "enter", quiet: true });
    expect(mutationMeta).toContainEqual({ kind: "enter", quiet: false });
    expect(mutationMeta).toContainEqual({ kind: "seen", quiet: true });
    await answer("resume", protectedAnswer);
    expect(result.current.state).toBe("protected");
  });

  it("stays quiet on a transport error and stamps once after a failed enter", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "enter"));
    await answer("enter", new Error("Failed to fetch"));
    expect(result.current.state).toBe("paused");
    expect(kinds()).toEqual(["enter", "seen"]);
  });
});

describe("interleavings", () => {
  it("sends no stamp while an enter or leave is pending", async () => {
    status = "MINIGAME";
    const { result } = render();
    act(() => result.current.track("token-1", "enter"));
    act(() => becomeVisible());
    expect(kinds()).toEqual(["enter"]);
    await answer("enter", protectedAnswer);
    act(() => void result.current.leave());
    act(() => becomeVisible());
    expect(kinds()).toEqual(["enter", "leave"]);
    await answer("leave", awakeAnswer());
    expect(result.current.state).toBe("paused");
  });

  it("drops a stamp in flight when a claim starts, after a pending enter answers", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    let ended = false;
    act(() => {
      void result.current.end().then(() => {
        ended = true;
      });
    });
    await flush();
    expect(ended).toBe(true);
    expect(result.current.state).toBe("hidden");
    await answer("seen", protectedAnswer);
    expect(updateUser).not.toHaveBeenCalled();
    expect(result.current.state).toBe("hidden");

    const second = render();
    act(() => second.result.current.track("token-2", "enter"));
    let claimed = false;
    act(() => {
      void second.result.current.end().then(() => {
        claimed = true;
      });
    });
    await flush();
    // The claim waits for the pending enter.
    expect(claimed).toBe(false);
    await answer("enter", protectedAnswer);
    expect(claimed).toBe(true);
  });

  it("drops a stamp in flight when a Kessen turn starts and keeps reporting in", async () => {
    status = "MINIGAME";
    const { result } = render();
    act(() => result.current.track("match-1", "stamp"));
    await answer("seen", protectedAnswer);
    act(() => becomeVisible());
    act(() => result.current.beginTurn());
    await answer("seen", awakeAnswer("noWarCamp"));
    expect(result.current.state).toBe("protected");
    act(() => result.current.finishTurn({ active: true }));
    expect(result.current.state).toBe("protected");
    act(() => becomeVisible());
    expect(kinds()).toEqual(["seen", "seen", "seen"]);
  });

  it("pauses on an AWAKE turn while the match goes on, and hides when it ends", async () => {
    const { result } = render();
    act(() => result.current.track("match-1", "stamp"));
    await answer("seen", protectedAnswer);
    act(() => result.current.finishTurn({ active: true, status: "AWAKE" }));
    expect(result.current.state).toBe("paused");
    act(() => result.current.finishTurn({ active: false }));
    expect(result.current.state).toBe("hidden");
  });

  it("never lets a late protected answer overwrite a confirmed leave", async () => {
    status = "MINIGAME";
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", protectedAnswer);
    act(() => becomeVisible());
    const inFlight = last("seen");
    // The Leave button is the player's action and goes out while the stamp is in flight.
    act(() => void result.current.leave());
    await answer("leave", awakeAnswer());
    inFlight?.answer.resolve(protectedAnswer);
    await flush();
    expect(result.current.state).toBe("paused");
    expect(updateUser).toHaveBeenCalledTimes(2);
  });

  it("ends a session after its pending enter answers, but ignores Leave meanwhile", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "enter"));
    act(() => void result.current.leave());
    expect(kinds()).toEqual(["enter"]);
    act(() => void result.current.leave("hidden"));
    await flush();
    expect(kinds()).toEqual(["enter"]);
    await answer("enter", protectedAnswer);
    expect(kinds()).toEqual(["enter", "leave"]);
    await answer("leave", awakeAnswer());
    expect(result.current.state).toBe("hidden");
  });

  it("applies a leave's status after a claim ended the session", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", protectedAnswer);
    await act(async () => await result.current.end());
    updateUser.mockClear();
    act(() => void result.current.leave("hidden"));
    await answer("leave", awakeAnswer());
    expect(updateUser).toHaveBeenCalledWith(awakeAnswer(), { revision: 7 });
    expect(result.current.state).toBe("hidden");
  });

  it("keeps a session tracked while a leave was in flight", async () => {
    status = "MINIGAME";
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", protectedAnswer);
    act(() => void result.current.leave("hidden"));
    // The new session's first stamp waits for the leave; it then reports in as usual.
    act(() => result.current.track("token-2", "stamp"));
    await answer("leave", awakeAnswer());
    act(() => becomeVisible());
    expect(last("seen")?.input).toMatchObject({ session: "token-2" });
    await answer("seen", protectedAnswer);
    expect(result.current.state).toBe("protected");
  });

  it("runs no interval while the profile is not MINIGAME", async () => {
    const intervals: number[] = [];
    const original = globalThis.setInterval;
    vi.spyOn(globalThis, "setInterval").mockImplementation(((
      handler: () => void,
      timeout?: number,
    ) => {
      intervals.push(timeout ?? 0);
      return original(handler, timeout);
    }) as typeof setInterval);
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", awakeAnswer());
    expect(intervals).not.toContain(MINIGAME_STAMP_INTERVAL_MS);
  });

  it("calls leave for a discarded run and stays hidden", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", protectedAnswer);
    act(() => void result.current.leave("hidden"));
    expect(result.current.state).toBe("hidden");
    await answer("leave", awakeAnswer());
    expect(result.current.state).toBe("hidden");
    expect(updateUser).toHaveBeenLastCalledWith(awakeAnswer(), { revision: 7 });
  });

  it("pauses on a profile patch to another status", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", protectedAnswer);
    act(() => {
      queryClient.setQueryData(profileKey, { userData: { status: "AWAKE" } });
    });
    expect(result.current.state).toBe("paused");
  });

  it("stamps at once when a fresh refetch shows MINIGAME while paused", async () => {
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", awakeAnswer());
    expect(result.current.state).toBe("paused");
    await act(async () => {
      await queryClient.fetchQuery({
        queryKey: profileKey,
        queryFn: async () => ({ userData: { status: "MINIGAME" } }),
      });
    });
    expect(kinds()).toEqual(["seen", "seen"]);
  });

  it("ignores a refetch that started before the latest request", async () => {
    status = "MINIGAME";
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", protectedAnswer);
    const read = deferred<{ userData: { status: string } }>();
    let fetching: Promise<unknown> = Promise.resolve();
    act(() => {
      fetching = queryClient.fetchQuery({
        queryKey: profileKey,
        queryFn: () => read.promise,
      });
    });
    // A newer stamp goes out after the refetch began.
    await new Promise((resolve) => setTimeout(resolve, 2));
    act(() => becomeVisible());
    await act(async () => {
      read.resolve({ userData: { status: "AWAKE" } });
      await fetching;
    });
    expect(result.current.state).toBe("protected");
  });

  it("keeps reporting in on the interval while visible", async () => {
    status = "MINIGAME";
    const intervals: number[] = [];
    const original = globalThis.setInterval;
    vi.spyOn(globalThis, "setInterval").mockImplementation(((
      handler: () => void,
      timeout?: number,
    ) => {
      intervals.push(timeout ?? 0);
      return original(handler, timeout);
    }) as typeof setInterval);
    const { result } = render();
    act(() => result.current.track("token-1", "stamp"));
    await answer("seen", protectedAnswer);
    expect(intervals).toContain(MINIGAME_STAMP_INTERVAL_MS);
  });
});
