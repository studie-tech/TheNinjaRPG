import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as clerk from "@clerk/nextjs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { SignedInIcons } from "@/components/layout/shared/LayoutSidebars";
import { WorldShortcutsProvider } from "@/components/layout/WorldShortcuts";
import * as nativeEntry from "@/components/native/NativeSettingsEntry";
import * as audioHook from "@/hooks/useAudio";
import * as gameLayoutHook from "@/hooks/useGameLayout";
import * as iframeHook from "@/hooks/useIframeMute";
import * as layoutPicker from "@/layout/GameLayoutPicker";
import { GameSettingsPanel, GameSettingsPopover } from "@/layout/GameSettings";
import { GlobalAudioProvider } from "@/layout/GlobalAudioProvider";
import { hasTutorialReminder, TutorialSettings } from "@/layout/TutorialSettings";
import * as audioPreferences from "@/libs/audioPreferences";
import { DEFAULT_MOBILE_NAV_CONFIG } from "@/libs/mobileNavConfig";
import { publishRenderQualityStatus } from "@/libs/rendering/renderQuality";
import * as toast from "@/libs/toast";
import { readChosenVisualEffects, setWorldDetail } from "@/libs/visualEffects";
import type { UserWithRelations } from "@/routers/profile";
import * as audioUtils from "@/utils/audio";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import * as userContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

const MUSIC = "Music";
const SFX = "Game sounds";
const LIGHTING = "Day/night colors";
const SIDEBARS = "Swap sidebars";

let preferenceCallbacks: Parameters<
  typeof client.api.profile.updatePreferences.useMutation
>[0];

beforeEach(() => {
  window.localStorage.clear();
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(audioPreferences, "isLocalAudioSession").mockReturnValue(false);
  vi.spyOn(audioHook, "useAudio").mockImplementation(() => ({
    isPlaying: false,
    requiresInteraction: false,
    enabled: true,
    setEnabled: vi.fn(async () => undefined),
  }));
  vi.spyOn(audioUtils, "playPreloadedAudio").mockResolvedValue(undefined);
  vi.spyOn(audioUtils, "preloadAudioBuffers").mockResolvedValue(undefined);
  vi.spyOn(iframeHook, "useIframeMute").mockReturnValue({
    isIframesMuted: false,
    setIframesMuted: vi.fn(),
  });
  vi.spyOn(gameLayoutHook, "useSelectGameLayout").mockReturnValue(vi.fn());
  vi.spyOn(layoutPicker, "GameLayoutPicker").mockReturnValue(null as never);
  vi.spyOn(nativeEntry, "NativeSettingsEntry").mockReturnValue(null as never);
  vi.spyOn(clerk, "UserButton").mockReturnValue(null as never);
  vi.spyOn(userContext, "useUserDataSelector").mockReturnValue({
    data: undefined,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: {
      updatePreferences: {
        useMutation: (options: typeof preferenceCallbacks) => {
          preferenceCallbacks = options;
          return { mutate: vi.fn(), isPending: false };
        },
      },
    },
  });
});

afterEach(async () => {
  cleanup();
  await act(flushRadixFocus);
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  restoreBrowserGlobals();
});

const renderInAudio = (node: React.ReactNode) =>
  render(<GlobalAudioProvider>{node}</GlobalAudioProvider>);

describe("game settings sections", () => {
  it("shows only sound controls for the sound section", () => {
    renderInAudio(
      <section>
        <h2>Sound &amp; music</h2>
        <p>Adjust music and effects separately.</p>
        <GameSettingsPanel section="audio" />
      </section>,
    );
    expect(screen.getAllByText("Sound & music")).toHaveLength(1);
    expect(screen.queryByText("Audio")).toBeNull();
    expect(screen.getByLabelText(MUSIC)).toBeTruthy();
    expect(screen.getByLabelText(SFX)).toBeTruthy();
    expect(screen.queryByLabelText(LIGHTING)).toBeNull();
    expect(screen.queryByLabelText(SIDEBARS)).toBeNull();
  });

  it("saves music independently of effects and restores it on the next visit", () => {
    const view = renderInAudio(<GameSettingsPanel section="audio" />);
    const slider = screen.getByRole("slider", { name: /^Music volume\s*50%$/ });
    fireEvent.change(slider, { target: { value: "32" } });
    expect(audioHook.useAudio).toHaveBeenLastCalledWith(
      expect.objectContaining({ volume: 0.32 }),
    );
    expect(window.localStorage.getItem("musicVolume")).toBe("0.32");
    expect(screen.getByRole("slider", { name: /^Effects volume\s*80%$/ })).toBeTruthy();
    view.unmount();
    renderInAudio(<GameSettingsPanel section="audio" />);
    expect(screen.getByRole("slider", { name: /^Music volume\s*32%$/ })).toBeTruthy();
  });

  it("labels both effects volume sliders when the sound panel and quick controls are open", async () => {
    renderInAudio(
      <>
        <GameSettingsPanel section="audio" />
        <GameSettingsPopover section="audio" />
      </>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Audio settings" }));
    });
    expect(screen.getAllByText("Audio")).toHaveLength(1);
    const sliders = screen.getAllByRole("slider", {
      name: /^Effects volume\s*80%$/,
    });
    expect(sliders).toHaveLength(2);

    fireEvent.change(sliders[1]!, { target: { value: "45" } });
    expect(
      screen.getAllByRole("slider", { name: /^Effects volume\s*45%$/ }),
    ).toHaveLength(2);
    expect(sliders.map((slider) => (slider as HTMLInputElement).value)).toEqual([
      "45",
      "45",
    ]);
  });

  it("shows only layout and display controls for the display section", () => {
    renderInAudio(
      <section>
        <h2>Game layout</h2>
        <p>Layout, lighter layout, and sidebars</p>
        <GameSettingsPanel section="display" />
      </section>,
    );
    expect(screen.getAllByText("Game layout")).toHaveLength(1);
    expect(layoutPicker.GameLayoutPicker).toHaveBeenCalled();
    expect(screen.getByLabelText("Lighter layout")).toBeTruthy();
    expect(screen.getByLabelText(SIDEBARS)).toBeTruthy();
    expect(screen.queryByLabelText(LIGHTING)).toBeNull();
    expect(screen.queryByLabelText(MUSIC)).toBeNull();
    expect(screen.queryByLabelText(SFX)).toBeNull();
  });

  it("edits World Centric pins in place instead of offering sidebar controls", () => {
    renderInAudio(
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <WorldShortcutsProvider userId="actor" config={DEFAULT_MOBILE_NAV_CONFIG}>
          <GameSettingsPanel section="display" />
        </WorldShortcutsProvider>
      </LayoutContextProvider>,
    );
    expect(screen.queryByLabelText(SIDEBARS)).toBeNull();
    expect(screen.queryByLabelText("Swap Chat and Activity sides")).toBeNull();
    expect(screen.queryByLabelText("Shortcut 4")).toBeNull();
    expect(screen.getByText("Activity")).toBeTruthy();
    const first = screen.getByLabelText<HTMLSelectElement>("Shortcut 1");
    const second = screen.getByLabelText<HTMLSelectElement>("Shortcut 2");
    fireEvent.change(first, { target: { value: "jutsus" } });
    expect(first.value).toBe("jutsus");
    expect(second.value).toBe("profile");
    expect(
      JSON.parse(window.localStorage.getItem("world-dock-actor") ?? "[]").slice(0, 2),
    ).toEqual(["jutsus", "profile"]);
    fireEvent.click(screen.getByRole("button", { name: "Restore defaults" }));
    expect(first.value).toBe("profile");
    expect(second.value).toBe("jutsus");
  });

  it("exposes each graphics preference in the visual effects section", () => {
    renderInAudio(
      <section>
        <h2>Visual effects</h2>
        <p>Lighting, shadows, and animations</p>
        <GameSettingsPanel section="effects" />
      </section>,
    );
    expect(screen.getAllByText("Visual effects")).toHaveLength(1);
    expect(screen.getByRole("combobox", { name: "Graphics quality" })).toBeTruthy();
    expect(screen.queryByText("Adjust graphics for your device.")).toBeNull();
    expect(
      screen.getByText("Graphics settings are saved on this device."),
    ).toBeTruthy();
    for (const label of [
      "Sunlight",
      LIGHTING,
      "Local lights",
      "Shadows",
      "Weather",
      "Wind",
      "Animations",
    ]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    fireEvent.click(screen.getByLabelText(LIGHTING));
    expect((screen.getByLabelText("Shadows") as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByLabelText(MUSIC)).toBeNull();
    expect(screen.queryByLabelText(SIDEBARS)).toBeNull();
  });

  it("reports automatic detail reductions while respecting a pinned model", () => {
    const scene = {};
    setWorldDetail("models", "full");
    publishRenderQualityStatus(scene, {
      isDetailReduced: true,
      isModelReduced: true,
      isResolutionReduced: false,
      disabled: [],
    });
    try {
      renderInAudio(<GameSettingsPanel section="effects" />);
      expect(
        screen.getByText("Lowered now: scenery, materials, contact shading, sky."),
      ).toBeTruthy();
      fireEvent.click(screen.getByText("Advanced graphics"));
      expect(
        screen.getByRole("combobox", { name: "Character detail" }).textContent,
      ).toContain("Full");
      expect(
        screen.getByRole("combobox", { name: "Scenery density" }).textContent,
      ).toContain("Sparse");
      const target = screen.getByRole("combobox", { name: "Frame rate target" });
      expect(target.textContent).toContain("60 fps");
      act(() => setWorldDetail("frameRate", "120"));
      expect(target.textContent).toBe("120 fps");
      const resolution = screen.getByRole("combobox", { name: "Resolution limit" });
      act(() => setWorldDetail("resolution", "threeQuarter"));
      expect(resolution.textContent).toBe("0.75×");
      act(() => setWorldDetail("resolution", "half"));
      expect(resolution.textContent).toBe("0.5×");
      fireEvent.click(screen.getByRole("button", { name: "Reset detail to Auto" }));
      expect(resolution.textContent).toContain("Preset");
      expect(target.textContent).toContain("60 fps");
      expect(
        screen.getByText(/Lowered now: character detail, scenery, materials/),
      ).toBeTruthy();
    } finally {
      act(() => {
        publishRenderQualityStatus(scene, null);
        setWorldDetail("models", "preset");
      });
    }
  });

  it("shows an effect Auto quality lowered as off and turns it back on in one click", () => {
    const scene = {};
    publishRenderQualityStatus(scene, {
      isDetailReduced: false,
      isModelReduced: false,
      isResolutionReduced: true,
      disabled: ["shadows"],
    });
    try {
      renderInAudio(<GameSettingsPanel section="effects" />);
      const shadows = screen.getByLabelText("Shadows");
      expect(shadows.getAttribute("aria-checked")).toBe("false");
      expect(screen.getByText(/Off for now: Auto quality lowered it/)).toBeTruthy();
      expect(screen.getByText(/Lowered now: resolution, shadows/)).toBeTruthy();
      expect(screen.getByRole("combobox", { name: "Graphics quality" })).toBeTruthy();
      fireEvent.click(shadows);
      expect(window.localStorage.getItem("showWorldShadows")).toBe("true");
      expect(readChosenVisualEffects().has("shadows")).toBe(true);
    } finally {
      act(() => publishRenderQualityStatus(scene, null));
    }
  });

  it("keeps all three categories in the full panel for signed-out visitors", () => {
    renderInAudio(<GameSettingsPanel />);
    expect(screen.getByLabelText(MUSIC)).toBeTruthy();
    expect(screen.getByLabelText(SFX)).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Game layout" }), {
      button: 0,
    });
    expect(screen.getAllByText("Game layout")).toHaveLength(1);
    expect(screen.getByLabelText(SIDEBARS)).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Visual effects" }), {
      button: 0,
    });
    expect(screen.getAllByText("Visual effects")).toHaveLength(1);
    for (const label of [
      "Sunlight",
      LIGHTING,
      "Local lights",
      "Shadows",
      "Weather",
      "Wind",
      "Animations",
    ]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it("gives character owners all three top-bar settings categories", async () => {
    renderInAudio(
      <SignedInIcons
        variant="default"
        isSignedIn
        userData={{
          musicOn: true,
          buttonSfxOn: true,
          sfxOn: true,
          village: null,
          isOutlaw: false,
          bloodlineId: null,
          status: "AWAKE",
        }}
        updateUser={async () => undefined}
        onEventClick={() => {}}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Game settings" }));
    });
    expect(screen.getByLabelText(MUSIC)).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Audio" })).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Game layout" }), {
      button: 0,
    });
    expect(screen.getByLabelText(SIDEBARS)).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Visual effects" }), {
      button: 0,
    });
    expect(screen.getByLabelText(LIGHTING)).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Graphics quality" })).toBeTruthy();
  });

  it("keeps labeled sector account actions connected to their existing handlers", async () => {
    const account = vi.fn();
    const events = vi.fn();
    const theme = vi.fn();
    vi.spyOn(clerk, "UserButton").mockImplementation(
      Object.assign(
        () => <button type="button" aria-label="Open user menu" onClick={account} />,
        clerk.UserButton,
        { displayName: "UserButton" },
      ),
    );
    renderInAudio(
      <SignedInIcons
        variant="sector"
        isSignedIn
        updateUser={async () => undefined}
        onEventClick={events}
        onThemeToggle={theme}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open user menu" }));
    expect(account).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Account")).toBeTruthy();
    const eventLink = screen.getByRole("link", { name: "Event Notifications" });
    expect(eventLink.getAttribute("href")).toBe("/event");
    fireEvent.click(eventLink);
    expect(events).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Bugs" }).id).toBe("tutorial-bugs");
    fireEvent.click(
      screen.getByRole("button", { name: "Toggle light and dark theme" }),
    );
    expect(theme).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Game settings" })).toBeNull();
    expect(screen.getByLabelText(MUSIC)).toBeTruthy();
  });

  it.each([true, false])(
    "shows the matching audio icon on the top-bar settings gear (music on: %p)",
    (musicOn) => {
      const playing = audioHook.useAudio({ src: "" });
      vi.spyOn(audioHook, "useAudio").mockImplementation(() => ({
        ...playing,
        enabled: musicOn,
      }));
      renderInAudio(
        <SignedInIcons
          variant="default"
          isSignedIn
          updateUser={async () => undefined}
          onEventClick={() => {}}
        />,
      );
      const button = screen.getByRole("button", { name: "Game settings" });
      const audioMark = button.querySelector("[data-audio-mark]");
      const mutedMark = button.querySelector("[data-muted-mark]");
      expect(audioMark).not.toBeNull();
      expect(mutedMark).not.toBeNull();
      expect(audioMark?.classList.contains("hidden")).toBe(!musicOn);
      expect(mutedMark?.classList.contains("hidden")).toBe(musicOn);
    },
  );

  it.each([false, true])(
    "keeps full top-bar settings without a character when isSignedIn=%s",
    async (isSignedIn) => {
      renderInAudio(
        <SignedInIcons
          variant="default"
          isSignedIn={isSignedIn}
          updateUser={async () => undefined}
          onEventClick={() => {}}
        />,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Game settings" }));
      });
      expect(screen.getByLabelText(MUSIC)).toBeTruthy();
      expect(screen.queryByRole("link", { name: "All settings" })).toBeNull();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Game layout" }), {
        button: 0,
      });
      expect(screen.getByLabelText(SIDEBARS)).toBeTruthy();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Visual effects" }), {
        button: 0,
      });
      expect(screen.getByLabelText(LIGHTING)).toBeTruthy();
    },
  );

  it("keeps the full popover without a settings link elsewhere", async () => {
    renderInAudio(<GameSettingsPopover trigger="settings" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Game settings" }));
    });
    expect(screen.getByRole("tab", { name: "Game layout" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Visual effects" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "All settings" })).toBeNull();
  });
});

describe("tutorial reminder", () => {
  const userWith = (tutorialOn: boolean, questType: string, completed: number) =>
    ({
      tutorialOn,
      userQuests: [{ completed, quest: { questType } }],
    }) as unknown as NonNullable<UserWithRelations>;

  it("reminds only when the tutorial is off and starter or tier quests are open", () => {
    expect(hasTutorialReminder(userWith(false, "starter", 0))).toBe(true);
    expect(hasTutorialReminder(userWith(false, "tier", 0))).toBe(true);
    expect(hasTutorialReminder(userWith(true, "starter", 0))).toBe(false);
    expect(hasTutorialReminder(userWith(false, "starter", 1))).toBe(false);
    expect(hasTutorialReminder(userWith(false, "daily", 0))).toBe(false);
    expect(hasTutorialReminder(null)).toBe(false);
  });
});

describe("tutorial settings mutation", () => {
  const mockUser = (hasActiveQuest = false) => {
    const prepareUserUpdate = vi.fn(() => 7);
    const updateUser = vi.fn(async () => true);
    vi.spyOn(userContext, "useRequiredUserDataSelector").mockReturnValue({
      data: {
        tutorialOn: false,
        userQuests: hasActiveQuest
          ? [{ completed: 0, quest: { questType: "starter" } }]
          : [],
      },
      prepareUserUpdate,
      updateUser,
    } as never);
    return { prepareUserUpdate, updateUser };
  };

  it("keeps active quest guidance and help actions beneath the settings description", () => {
    mockUser(true);
    render(
      <section>
        <h2>Help &amp; tutorial</h2>
        <p>Tutorial mode, player guide, and support tickets</p>
        <TutorialSettings />
      </section>,
    );
    expect(screen.queryByText(/The tutorial helps new players/)).toBeNull();
    expect(screen.getByText("You have active quests!")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enable Tutorial" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Player guide" }).getAttribute("href"),
    ).toBe("/guide");
    expect(
      screen.getByRole("link", { name: "Support tickets" }).getAttribute("href"),
    ).toBe("/support");
  });

  it("applies the successful server patch at the captured cache revision", async () => {
    const { prepareUserUpdate, updateUser } = mockUser();
    render(<TutorialSettings />);
    expect(preferenceCallbacks?.onMutate).toBe(prepareUserUpdate);
    const result = {
      success: true,
      message: "Updated preferences",
      userPatch: { tutorialOn: true },
    };
    await preferenceCallbacks?.onSuccess?.(
      result,
      { tutorialOn: true },
      7,
      {} as never,
    );
    expect(updateUser).toHaveBeenCalledWith(result, { revision: 7 });
  });

  it("shows rejected updates without accepting a profile patch", async () => {
    const { updateUser } = mockUser();
    const showToast = vi
      .spyOn(toast, "showMutationToast")
      .mockImplementation(() => undefined);
    render(<TutorialSettings />);
    const result = { success: false, message: "Failed to update preferences" };
    await preferenceCallbacks?.onSuccess?.(
      result,
      { tutorialOn: true },
      7,
      {} as never,
    );
    expect(showToast).toHaveBeenCalledWith(result);
    expect(updateUser).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Enable Tutorial" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});
