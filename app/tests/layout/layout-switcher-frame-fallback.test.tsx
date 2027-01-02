import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import { cleanup, render } from "@testing-library/react";
import * as navigation from "next/navigation";
import { ClassicGameLayout } from "@/components/layout/ClassicGameLayout";
import * as GameLayout from "@/components/layout/GameLayout";
import * as LayoutParticles from "@/components/layout/shared/LayoutParticles";
import { useGlobalAudio } from "@/layout/GlobalAudioProvider";
import LayoutSwitcher from "@/layout/LayoutSwitcher";
import * as routing from "@/utils/routing";
import { testRouter } from "../setup/router";
import { mockUserContextValue } from "../setup/userContext";

beforeEach(() => {
  vi.spyOn(navigation, "useRouter").mockReturnValue(testRouter("frame-fallback"));
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
  vi.spyOn(Sentry, "captureException").mockImplementation(() => "");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(LayoutParticles, "LayoutParticles").mockImplementation(() => null);
  mockUserContextValue({
    data: { userId: "player", status: "BATTLE", musicOn: false, sfxOn: false },
    isClerkLoaded: true,
    isSignedIn: true,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A page reading the audio settings, like the combat settings on /combat. */
const AudioSettingsPage = () => {
  const { audioEnabled } = useGlobalAudio();
  return <p>{audioEnabled ? "music on" : "music off"}</p>;
};

it("keeps a page that reads the audio settings usable when its frame fails", async () => {
  vi.spyOn(GameLayout, "GameLayout").mockImplementation(() => {
    throw new Error("Failed to load chunk");
  });
  const view = render(
    <LayoutSwitcher initialIsSignedIn initialLayout="default">
      <AudioSettingsPage />
    </LayoutSwitcher>,
  );
  expect(await view.findByText("The page layout could not be loaded.")).toBeTruthy();
  expect(view.getByText("music off")).toBeTruthy();
  expect(view.getByRole("button", { name: "Reload" })).toBeTruthy();
});

it("waits in the world frame through authentication and profile loading", async () => {
  const session = {
    isClerkLoaded: false,
    isSignedIn: true,
    userId: "player",
    status: "pending",
    data: undefined as { userId: string } | undefined,
  };
  mockUserContextValue(() => session);
  const game = vi
    .spyOn(GameLayout, "GameLayout")
    .mockImplementation(({ renderer, children }) =>
      renderer === ClassicGameLayout ? <p>Management</p> : <main>{children}</main>,
    );
  const screen = () => (
    <LayoutSwitcher initialIsSignedIn initialLayout="sector">
      <p>Travel</p>
    </LayoutSwitcher>
  );
  const view = render(screen());
  expect(await view.findByText("Loading world…")).toBeTruthy();
  session.isClerkLoaded = true;
  view.rerender(screen());
  expect(view.getByText("Loading world…")).toBeTruthy();
  expect(game).not.toHaveBeenCalled();
  session.status = "success";
  session.data = { userId: "player" };
  view.rerender(screen());
  expect(await view.findByText("Travel")).toBeTruthy();
  expect(view.queryByText("Management")).toBeNull();

  session.isSignedIn = false;
  view.rerender(screen());
  expect(await view.findByText("Management")).toBeTruthy();
});

it.each(["error", "success"])(
  "leaves world loading on %s without a character",
  async (status) => {
    mockUserContextValue({
      isClerkLoaded: true,
      isSignedIn: true,
      userId: "player",
      status,
    });
    vi.spyOn(GameLayout, "GameLayout").mockImplementation(({ renderer }) =>
      renderer === ClassicGameLayout ? <p>Account</p> : <p>World</p>,
    );
    const view = render(
      <LayoutSwitcher initialIsSignedIn initialLayout="sector">
        <p>Travel</p>
      </LayoutSwitcher>,
    );
    expect(await view.findByText("Account")).toBeTruthy();
  },
);
