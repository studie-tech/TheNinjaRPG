import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { type ReactNode, useEffect } from "react";
import * as clientModule from "@/app/_trpc/client";
import { MINIGAME_RENEW_INTERVAL_MS } from "@/drizzle/constants";
import { useMinigameProtection } from "@/hooks/useMinigameProtection";
import {
  getPlayfieldProtection,
  MinigameProtection,
} from "@/layout/MinigameProtection";
import * as userContext from "@/utils/UserContext";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

type Answer = {
  success: boolean;
  message: string;
  protected: boolean;
  expiresAt: Date | null;
  userPatch?: { minigameRunId: string | null };
};
const calls: {
  input: { session: string; renew?: boolean; leave?: boolean };
  result: ReturnType<typeof deferred<Answer>>;
}[] = [];
let rank = "CHUNIN";
let now = 0;
let visibility: DocumentVisibilityState = "visible";
const originalVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
let eventHandler: ((event: unknown) => void) | undefined;
let queryClient: QueryClient;
let wrapper: ({ children }: { children: ReactNode }) => ReactNode;
const confirmed = (id = "one"): Answer => ({
  success: true,
  protected: true,
  message: "Protected",
  expiresAt: new Date(Date.now() + 300_000),
  userPatch: { minigameRunId: `towerDefense:${id}` },
});
const answer = async (index: number, value: Answer) =>
  act(async () => {
    calls[index]!.result.resolve(value);
  });
const stopped: Answer = {
  success: true,
  protected: false,
  expiresAt: null,
  message: "Paused",
};

beforeEach(() => {
  calls.length = 0;
  rank = "CHUNIN";
  vi.useFakeTimers();
  now = Date.parse("2026-12-10T08:00:00Z");
  vi.spyOn(Date, "now").mockImplementation(() => now);
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  Object.assign(vi.spyOn(clientModule, "api" as never), { minigame: testApi.minigame });
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(
    () => ({ data: { rank, userId: "player" } }) as never,
  );
  vi.spyOn(userContext, "useUserInfo").mockReturnValue({
    prepareUserUpdate: () => undefined,
    updateUser: async () => undefined,
    pusher: {
      subscribe: () => ({
        bind: (_name: string, handler: (event: unknown) => void) => {
          eventHandler = handler;
        },
        unbind: () => {},
      }),
    },
  } as never);
  const trpc = fakeTrpcClient((_path, input) => {
    const result = deferred<Answer>();
    calls.push({ input: input as (typeof calls)[number]["input"], result });
    return result.promise;
  });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  wrapper = ({ children }) => (
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      {children}
    </TrpcTestProviders>
  );
});
afterEach(() => {
  cleanup();
  queryClient?.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (originalVisibility)
    Object.defineProperty(document, "visibilityState", originalVisibility);
  else Reflect.deleteProperty(document, "visibilityState");
});

it("tracks an existing run, renews it while visible, and stops when the game ends", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  expect(calls[0]?.input).toMatchObject({ session: "one", renew: false });
  await answer(0, confirmed());
  expect(result.current.protected).toBe(true);
  await act(async () => {
    now += MINIGAME_RENEW_INTERVAL_MS;
    vi.advanceTimersByTime(MINIGAME_RENEW_INTERVAL_MS);
  });
  expect(calls[1]?.input).toMatchObject({ session: "one", renew: true });
  await answer(1, confirmed());
  await act(async () => {
    result.current.track(null);
  });
  expect(result.current.visible).toBe(false);
  expect(calls[2]?.input).toMatchObject({ session: "one", leave: true });
});

it("waits for a pending enter before leaving and ignores its late protected answer", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  let leaving: Promise<void> | undefined;
  await act(async () => {
    leaving = result.current.leave();
  });
  expect(calls).toHaveLength(1);
  expect(result.current.pending).toBe(true);
  await answer(0, confirmed());
  expect(calls[1]?.input.leave).toBe(true);
  await act(async () => {
    calls[1]!.result.resolve(stopped);
    await leaving;
  });
  expect(result.current.protected).toBe(false);
  expect(result.current.pending).toBe(false);
});

it("an old game's late answer and cleanup do not replace the new page state", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  await act(async () => {
    result.current.track("two");
  });
  await answer(1, confirmed("two"));
  await answer(0, confirmed());
  expect(result.current.protected).toBe(true);
  expect(calls[2]?.input).toMatchObject({ session: "one", leave: true });
});

it("hidden pages stop renewing and the indicator expires without confirmation", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  await answer(0, confirmed());
  visibility = "hidden";
  await act(async () => {
    now += 300_001;
    vi.advanceTimersByTime(300_001);
  });
  expect(calls).toHaveLength(1);
  expect(result.current.protected).toBe(false);
  expect(result.current.message).toContain("expired");
});

it("another tab's committed main-game action pauses this run immediately", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  await answer(0, confirmed());
  await act(async () => {
    eventHandler?.({
      type: "minigameProtection",
      runId: "towerDefense:one",
      ended: true,
    });
  });
  expect(result.current.protected).toBe(false);
  expect(calls[1]?.input).toMatchObject({ session: "one", renew: true });
  await answer(1, stopped);
  await act(async () => {
    now += MINIGAME_RENEW_INTERVAL_MS;
    vi.advanceTimersByTime(MINIGAME_RENEW_INTERVAL_MS);
  });
  expect(calls).toHaveLength(2);
});

it("never requests protection for PvP-immune beginners", async () => {
  rank = "STUDENT";
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  expect(calls).toHaveLength(0);
  expect(result.current.visible).toBe(false);
});

it("confirms ownership when an action ends protection before acquisition responds", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  await act(async () => {
    eventHandler?.({
      type: "minigameProtection",
      runId: "towerDefense:one",
      ended: true,
    });
  });
  await answer(0, confirmed());
  expect(result.current.protected).toBe(false);
  expect(calls[1]?.input).toMatchObject({ session: "one", renew: true });
  await answer(1, stopped);
  expect(result.current.protected).toBe(false);
  expect(result.current.pending).toBe(false);
});

it("confirms a conflicting delayed acquisition without stopping the newer run", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  await answer(0, confirmed());
  await act(async () => {
    result.current.track("two");
  });
  await answer(1, confirmed("two"));
  await act(async () => {
    eventHandler?.({
      type: "minigameProtection",
      runId: "towerDefense:one",
      ended: false,
    });
  });
  expect(result.current.protected).toBe(true);
  const confirmation = calls.findIndex(
    (call) => call.input.session === "two" && call.input.renew,
  );
  expect(confirmation).toBeGreaterThan(1);
  await answer(confirmation, confirmed("two"));
  expect(result.current.protected).toBe(true);
  await act(async () => {
    now += MINIGAME_RENEW_INTERVAL_MS;
    vi.advanceTimersByTime(MINIGAME_RENEW_INTERVAL_MS);
  });
  expect(calls.at(-1)?.input).toMatchObject({ session: "two", renew: true });
});

it("stops renewing when a conflicting acquisition owns protection on the server", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  await answer(0, confirmed());
  await act(async () => {
    eventHandler?.({
      type: "minigameProtection",
      runId: "silentBlade:other",
      ended: false,
    });
  });
  expect(calls[1]?.input).toMatchObject({ session: "one", renew: true });
  await answer(1, stopped);
  expect(result.current.protected).toBe(false);
  await act(async () => {
    now += MINIGAME_RENEW_INTERVAL_MS;
    vi.advanceTimersByTime(MINIGAME_RENEW_INTERVAL_MS);
  });
  expect(calls).toHaveLength(2);
});

it("keeps resumed protection after a delayed end event is disproved by renewal", async () => {
  const { result } = renderHook(() => useMinigameProtection("towerDefense"), {
    wrapper,
  });
  await act(async () => {
    result.current.track("one");
  });
  await answer(0, confirmed());
  await act(async () => {
    result.current.resume();
  });
  await answer(1, confirmed());
  await act(async () => {
    eventHandler?.({
      type: "minigameProtection",
      runId: "towerDefense:one",
      ended: true,
    });
  });
  expect(result.current.protected).toBe(false);
  expect(calls[2]?.input).toMatchObject({ session: "one", renew: true });
  await answer(2, confirmed());
  expect(result.current.protected).toBe(true);
});

it.each(["towerDefense", "chakraStorm", "silentBlade"] as const)(
  "brings a single recovery control onto the %s field when protection fails",
  async (game) => {
    const Harness = () => {
      const protection = useMinigameProtection(game);
      useEffect(() => protection.track("one"), [protection.track]);
      const { header, panel } = getPlayfieldProtection(protection, true);
      return (
        <>
          <div data-testid="field">{header}</div>
          {panel}
        </>
      );
    };
    const ui = render(<Harness />, { wrapper });
    const field = ui.getByTestId("field");
    await act(async () => {});
    expect(field.textContent).toBe("");
    await answer(0, stopped);
    const resume = ui.getByRole("button", { name: "Resume protection" });
    expect(field.contains(resume)).toBe(true);
    await act(async () => {
      fireEvent.click(resume);
    });
    expect(field.textContent).toBe("");
    await answer(1, confirmed());
    expect(field.textContent).toBe("");
    await act(async () => {
      now += MINIGAME_RENEW_INTERVAL_MS;
      vi.advanceTimersByTime(MINIGAME_RENEW_INTERVAL_MS);
    });
    await act(async () => {
      calls[2]!.result.reject(new Error("Offline"));
    });
    expect(field.textContent).toContain("Could not confirm attack protection");
    expect(field.contains(ui.getByRole("button", { name: "Resume protection" }))).toBe(
      true,
    );
    await act(async () => {
      fireEvent.click(ui.getByRole("button", { name: "Resume protection" }));
    });
    await answer(3, confirmed());
    await act(async () => {
      fireEvent.click(ui.getByRole("button", { name: "Leave protection" }));
    });
    await act(async () => {
      calls[4]!.result.reject(new Error("Offline"));
    });
    expect(field.contains(ui.getByRole("button", { name: "Retry leaving" }))).toBe(
      true,
    );
  },
);

it("offers a working leave retry after an unconfirmed manual leave without renewing", async () => {
  const Harness = () => {
    const protection = useMinigameProtection("towerDefense");
    useEffect(() => protection.track("one"), [protection.track]);
    return <MinigameProtection protection={protection} />;
  };
  const ui = render(<Harness />, { wrapper });
  await act(async () => {});
  await answer(0, confirmed());
  await act(async () => {
    fireEvent.click(ui.getByRole("button", { name: "Leave protection" }));
  });
  expect(calls[1]?.input).toMatchObject({ session: "one", leave: true });
  await act(async () => {
    calls[1]!.result.reject(new Error("Connection lost"));
  });
  expect(ui.getByRole("status").textContent).toContain("Could not confirm leaving");
  const retry = ui.getByRole("button", { name: "Retry leaving" }) as HTMLButtonElement;
  expect(retry.disabled).toBe(false);
  expect(ui.queryByRole("button", { name: "Resume protection" })).toBeNull();
  await act(async () => {
    now += MINIGAME_RENEW_INTERVAL_MS;
    vi.advanceTimersByTime(MINIGAME_RENEW_INTERVAL_MS);
    document.dispatchEvent(new window.Event("visibilitychange"));
    eventHandler?.({
      type: "minigameProtection",
      runId: "towerDefense:one",
      ended: true,
    });
  });
  expect(calls).toHaveLength(2);
  await act(async () => {
    fireEvent.click(retry);
  });
  expect(calls[2]?.input).toMatchObject({ session: "one", leave: true });
  expect(retry.disabled).toBe(true);
  await answer(2, stopped);
  expect(ui.getByRole("status").textContent).toContain("paused");
  expect(
    (ui.getByRole("button", { name: "Resume protection" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});
