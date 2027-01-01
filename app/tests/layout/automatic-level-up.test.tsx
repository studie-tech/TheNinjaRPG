import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import * as client from "@/app/_trpc/client";
import { toast } from "@/components/ui/use-toast";
import { AutomaticLevelUp } from "@/layout/AutomaticLevelUp";
import { calcLevelRequirements } from "@/libs/profile";
import * as notices from "@/libs/toast";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("settles once per eligible level after combat and ignores unrelated profile changes", async () => {
  installBrowserGlobals();
  const data = {
    userId: "ninja",
    level: 1,
    rank: "STUDENT",
    experience: 0,
    status: "AWAKE",
    longitude: 1,
  };
  const session = { data, userId: "ninja", isSignedIn: true };
  mockUserContextValue(() => session);
  const mutate = vi.fn();
  const invalidate = vi.fn(async () => {});
  const useMutation = vi.fn(
    (_options: {
      onSuccess: (result: {
        success: boolean;
        userPatch: { level: number };
      }) => Promise<void>;
    }) => ({ mutate }),
  );
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ profile: { getDashboard: { invalidate } } }),
    profile: { levelUp: { useMutation } },
  });
  const scene = () => (
    <StrictMode>
      <AutomaticLevelUp />
    </StrictMode>
  );
  const view = render(scene());
  data.experience = calcLevelRequirements(1);
  data.status = "BATTLE";
  view.rerender(scene());
  data.status = "AWAKE";
  session.userId = "different-character";
  view.rerender(scene());
  expect(useMutation).not.toHaveBeenCalled();
  session.userId = data.userId;
  view.rerender(scene());
  await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
  data.longitude++;
  view.rerender(scene());
  await act(() =>
    useMutation.mock.calls
      .at(-1)![0]
      .onSuccess({ success: true, userPatch: { level: 2 } }),
  );
  expect(invalidate).not.toHaveBeenCalled();
  data.level = 2;
  view.rerender(scene());
  data.experience = calcLevelRequirements(2);
  view.rerender(scene());
  await waitFor(() => expect(mutate).toHaveBeenCalledTimes(2));
});

it.each(["Retry", "reconnect"])(
  "resumes a delayed level grant on %s and clears its recovery action",
  async (recovery) => {
    installBrowserGlobals();
    vi.useFakeTimers();
    const data = {
      userId: "ninja",
      level: 1,
      rank: "STUDENT",
      experience: calcLevelRequirements(1),
      status: "AWAKE",
    };
    const refreshUser = vi.fn(async () => true);
    mockUserContextValue(() => ({
      data,
      userId: data.userId,
      isSignedIn: true,
      refreshUser,
    }));
    const notify = vi.spyOn(notices, "showMutationToast").mockImplementation(() => {});
    const dismiss = vi.spyOn(toast, "dismiss").mockImplementation(() => "");
    const mutate = vi.fn();
    const useMutation = vi.fn((_options: { onError: () => Promise<void> }) => ({
      mutate,
    }));
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({}),
      profile: { levelUp: { useMutation } },
    });
    render(<AutomaticLevelUp />);
    for (const delay of [0, 800, 3000]) {
      act(() => vi.advanceTimersByTime(delay));
      await act(() => useMutation.mock.calls.at(-1)![0].onError());
    }
    act(() => vi.advanceTimersByTime(60_000));
    expect(mutate).toHaveBeenCalledTimes(3);
    expect(refreshUser).toHaveBeenCalledTimes(3);
    const notice = notify.mock.calls.at(-1)![0];
    expect(notice.duration).toBe(Infinity);
    if (recovery === "Retry") {
      const button = render(notice.action);
      fireEvent.click(button.getByRole("button", { name: "Retry level update" }));
    } else {
      fireEvent(window, new Event("online"));
    }
    expect(dismiss).toHaveBeenCalledWith(notice.id);
    act(() => vi.advanceTimersByTime(0));
    expect(mutate).toHaveBeenCalledTimes(4);
  },
);

it("retries only the profile read when a confirmed grant leaves the cached level unchanged", async () => {
  installBrowserGlobals();
  vi.useFakeTimers();
  const data = {
    userId: "ninja",
    level: 1,
    rank: "STUDENT",
    occupation: "GATHERING",
    experience: calcLevelRequirements(1),
    status: "AWAKE",
  };
  const refreshUser = vi.fn(async () => false);
  const updateUser = vi.fn(async () => false);
  mockUserContextValue(() => ({
    data,
    userId: data.userId,
    isSignedIn: true,
    refreshUser,
    updateUser,
  }));
  const mutate = vi.fn();
  const useMutation = vi.fn(
    (_options: { onSuccess: (result: { success: boolean }) => Promise<void> }) => ({
      mutate,
    }),
  );
  const invalidate = vi.fn(async () => {});
  const reset = vi.fn(async () => {});
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      profile: { getDashboard: { invalidate } },
      gathering: { sources: { reset } },
    }),
    profile: { levelUp: { useMutation } },
  });
  const view = render(<AutomaticLevelUp />);
  act(() => vi.advanceTimersByTime(0));
  await act(() => useMutation.mock.calls.at(-1)![0].onSuccess({ success: true }));
  expect(updateUser).toHaveBeenCalledWith(undefined, expect.anything());
  expect(invalidate).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTime(800));
  expect(refreshUser).toHaveBeenCalledTimes(1);
  expect(reset).not.toHaveBeenCalled();
  data.level = 2;
  view.rerender(<AutomaticLevelUp />);
  expect(reset).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(60_000));
  expect(refreshUser).toHaveBeenCalledTimes(1);
  expect(mutate).toHaveBeenCalledTimes(1);
});
