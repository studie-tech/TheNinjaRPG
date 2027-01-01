import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import * as client from "@/app/_trpc/client";
import { AutomaticLevelUp } from "@/layout/AutomaticLevelUp";
import { calcLevelRequirements } from "@/libs/profile";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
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
  const useMutation = vi.fn(() => ({ mutate }));
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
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
  data.level = 2;
  view.rerender(scene());
  data.experience = calcLevelRequirements(2);
  view.rerender(scene());
  await waitFor(() => expect(mutate).toHaveBeenCalledTimes(2));
});
