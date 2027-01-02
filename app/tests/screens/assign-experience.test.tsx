import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as distribution from "@/layout/StatsDistributionForm";
import { AssignExperienceScreen } from "@/screens/profile/experience/AssignExperienceScreen";
import { ScreenNavigationProvider } from "@/screens/ScreenNavigationContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("closes only a successful, fully spent world allocation and keeps management in place", () => {
  installBrowserGlobals();
  const close = vi.fn();
  const user = {
    rank: "STUDENT",
    level: 1,
    experience: 500,
    earnedExperience: 0,
    userQuests: [],
  };
  mockUserContextValue(() => ({ data: user }));
  let result: { success: boolean } | undefined;
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    profile: { useUnusedExperiencePoints: { useMutation: () => ({ data: result }) } },
  });
  vi.spyOn(distribution, "default").mockImplementation(() => null);
  const hosted = () => (
    <ScreenNavigationProvider onBack={close}>
      <AssignExperienceScreen />
    </ScreenNavigationProvider>
  );
  const view = render(hosted());
  expect(view.queryByText("Level up")).toBeNull();
  result = { success: false };
  view.rerender(hosted());
  user.earnedExperience = 25;
  result = { success: true };
  view.rerender(hosted());
  expect(close).not.toHaveBeenCalled();
  user.earnedExperience = 0;
  view.rerender(hosted());
  expect(close).toHaveBeenCalledTimes(1);
  view.rerender(<AssignExperienceScreen />);
  expect(view.queryByText("Level up")).toBeNull();
  expect(close).toHaveBeenCalledTimes(1);
});
