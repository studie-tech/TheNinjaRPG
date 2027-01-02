import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import * as dynamic from "next/dynamic";
import { createRef, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as playerStatus from "@/components/layout/SectorPlayerStatus";
import { NotificationList } from "@/components/layout/shared/LayoutNotifications";
import type { GameLayoutRenderProps } from "@/components/layout/shared/layoutTypes";
import { layoutVariantClasses } from "@/components/layout/shared/layoutVariants";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { VillageStructure } from "@/drizzle/schema";
import * as navigation from "@/hooks/navigation";
import { useChakraStormSteering } from "@/hooks/useChakraStormSteering";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import * as gameLayout from "@/hooks/useGameLayout";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { MinimizeKessenContext, useWorldStage } from "@/hooks/useWorldStage";
import { AutoCombatControl } from "@/layout/AutoCombatControl";
import { BattleFocusView } from "@/layout/BattleFocusView";
import { ChakraStormDraft } from "@/layout/ChakraStormHud";
import { ContentBoxHeaderActions } from "@/layout/ContentBoxHeaderActions";
import * as help from "@/layout/LowerRightHelpBtn";
import * as queueNotice from "@/layout/QueueNotice";
import { SmokeButton } from "@/layout/SilentBladeHud";
import { PUBLIC_PAGE_ROUTES } from "@/libs/browserRouteTelemetry";
import { isBattleHotkeyBlocked } from "@/libs/combat/hotkeys";
import { getGameLayout } from "@/libs/gameLayouts";
import { getMainNavbarLinks } from "@/libs/menus";
import { DEFAULT_MOBILE_NAV_CONFIG } from "@/libs/mobileNavConfig";
import {
  missionEncounterAtom,
  openPlacedConversationsAtom,
} from "@/libs/quest/missionEncounter";
import { TUTORIAL_HOME_SECTOR, TUTORIAL_WAKE_SECTOR } from "@/libs/tutorial";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import { useScreenNavigation } from "@/screens/ScreenNavigationContext";
import {
  TravelNavigationContext,
  useBuildingLink,
} from "@/screens/travel/TravelNavigationContext";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import * as routing from "@/utils/routing";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { testRouter } from "../setup/router";
import { mockUserContextValue } from "../setup/userContext";

let starts = 0;
let stops = 0;
function MapSession({ isInteractive }: { isInteractive: boolean }) {
  useEffect(() => {
    starts++;
    return () => {
      stops++;
    };
  }, []);
  return (
    <>
      <p>Map {isInteractive ? "active" : "paused"}</p>
      <div className="sector-nav-map-controls">
        <button type="button">Sector</button>
      </div>
    </>
  );
}
const travelHost = await import("@/components/layout/SectorTravelHost");
// Bun may have loaded the shared host with the real dynamic travel screen. Only this
// suite's copy should bind MapSession, leaving the shared export available for spies.
const testHostPath = "../../src/components/layout/SectorTravelHost.tsx?map-session";
const dynamicSpy = vi.spyOn(dynamic, "default").mockReturnValue(MapSession as never);
const { SectorTravelHost } = (await import(testHostPath)) as typeof travelHost;
dynamicSpy.mockRestore();
const { SectorGameLayout } = await import("@/components/layout/SectorGameLayout");
let pathname = "/travel";
const replace = vi.fn();
const push = vi.fn();

function Building() {
  const { onBack } = useScreenNavigation("/village");
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <button type="button" onClick={onBack}>
        Leave building
      </button>
      <input aria-label="Amount" defaultValue="" />
      <button type="button" onClick={() => setConfirm(true)}>
        Transfer
      </button>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogTitle>Confirm transfer</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
}

beforeEach(() => {
  starts = 0;
  stops = 0;
  pathname = "/travel";
  replace.mockClear();
  push.mockClear();
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(routing, "usePublicPathname").mockImplementation(() => pathname);
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    refresh: vi.fn(),
    replace,
    push,
  } as never);
});
afterEach(async () => {
  await act(async () => {
    cleanup();
    await flushRadixFocus();
  });
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("protects a dirty sector editor when closing the screen from its frame", () => {
  pathname = "/manual/world/sector-maps";
  function Editor() {
    return useUnsavedChangesGuard(true).dialog;
  }
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Editor />
    </SectorTravelHost>,
  );
  fireEvent.click(view.getByRole("button", { name: "Close" }));
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
  expect(replace).toHaveBeenCalledWith("/travel", { scroll: false });
});

it("keeps the sanctuary live for the handoff and opens adoption on the same route", async () => {
  pathname = "/pets";
  const host = (storyPage?: string) => (
    <SectorTravelHost isGuidedTutorial storyPage={storyPage}>
      <p>Adopt a companion</p>
    </SectorTravelHost>
  );
  const view = render(host("/pets"));
  expect(view.getByText("Map active")).toBeTruthy();
  expect(view.queryByText("Adopt a companion")).toBeNull();
  view.rerender(host());
  expect(view.getByText("Map paused")).toBeTruthy();
  expect(await view.findByText("Adopt a companion")).toBeTruthy();
  expect(starts).toBe(1);
});

it("keeps one session across travel, direct building entries, back and forward", async () => {
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <p>Unused route</p>
    </SectorTravelHost>,
  );
  expect(view.queryByText("Unused route")).toBeNull();
  for (const path of [
    "/bank",
    "/auctionhouse",
    "/forum/board/thread",
    "/combat",
    "/profile",
    "/travel",
    "/itemshop",
    "/bank",
    "/travel",
  ]) {
    pathname = path;
    await act(async () => {
      view.rerender(
        <SectorTravelHost isGuidedTutorial={false}>
          <Building />
        </SectorTravelHost>,
      );
      await flushRadixFocus();
    });
    expect(
      view.getByText(path === "/travel" ? "Map active" : "Map paused"),
    ).toBeTruthy();
    expect(view.queryAllByRole("dialog")).toHaveLength(path === "/travel" ? 0 : 1);
    expect(starts).toBe(1);
    expect(stops).toBe(0);
  }
});

it("minimizes a table without releasing the map and clears the pin on return", () => {
  function Table() {
    const minimize = useContext(MinimizeKessenContext);
    return (
      <button type="button" onClick={minimize ?? undefined}>
        Minimize
      </button>
    );
  }
  const screen = () => (
    <SectorTravelHost isGuidedTutorial={false}>
      <Table />
    </SectorTravelHost>
  );
  pathname = "/kessen";
  const view = render(screen());
  fireEvent.click(view.getByText("Minimize"));
  expect(replace).toHaveBeenCalledWith("/travel", { scroll: false });
  pathname = "/travel";
  view.rerender(screen());
  expect(view.getByText("Map active")).toBeTruthy();
  fireEvent.click(view.getByLabelText("Resume Kessen"));
  expect(push).toHaveBeenCalledWith("/kessen", { scroll: false });
  pathname = "/kessen";
  view.rerender(screen());
  pathname = "/travel";
  view.rerender(screen());
  expect(view.queryByLabelText("Resume Kessen")).toBeNull();
  expect(starts).toBe(1);
  expect(stops).toBe(0);
});

it("keeps the sector through game setup, releases it during play and restores it on exit", () => {
  function Playfield() {
    useWorldStage();
    return <canvas aria-label="Playing" />;
  }
  const screen = (playing: boolean) => (
    <SectorTravelHost isGuidedTutorial={false}>
      {playing ? <Playfield /> : <p>Lobby</p>}
    </SectorTravelHost>
  );
  pathname = "/minigames";
  const view = render(screen(false));
  pathname = "/towerDefense";
  view.rerender(screen(false));
  expect(view.getByText("Map paused")).toBeTruthy();
  expect(starts).toBe(1);
  view.rerender(screen(true));
  const game = view.getByLabelText("Playing");
  expect(game.closest("[data-world-stage]")).toBeTruthy();
  expect(view.queryByRole("dialog")).toBeNull();
  expect(view.queryByText("Map paused")).toBeNull();
  expect(stops).toBe(1);
  view.rerender(screen(true));
  expect(view.getByLabelText("Playing")).toBe(game);
  view.rerender(screen(false));
  expect(view.getByRole("dialog")).toBeTruthy();
  expect(view.getByText("Map paused")).toBeTruthy();
  expect(starts).toBe(2);
  expect(stops).toBe(1);
});

it("hosts every non-travel route in a dialog without replacing the map session", async () => {
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <p>Route screen</p>
    </SectorTravelHost>,
  );
  for (const path of PUBLIC_PAGE_ROUTES) {
    pathname = path;
    await act(async () => {
      view.rerender(
        <SectorTravelHost isGuidedTutorial={false}>
          <p>Route screen</p>
        </SectorTravelHost>,
      );
    });
    expect(view.queryAllByRole("dialog")).toHaveLength(path === "/travel" ? 0 : 1);
    expect(view.queryByText("Route screen") !== null).toBe(path !== "/travel");
    expect(starts).toBe(1);
    expect(stops).toBe(0);
  }
});

it("resets dialog scroll for a new route while retaining the map", () => {
  pathname = "/auctionhouse";
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <p>Auctions</p>
    </SectorTravelHost>,
  );
  const dialog = view.getByRole("dialog");
  const page = view.getByText("Auctions").closest(".sector-screen-dialog")!;
  expect(page.contains(view.getByRole("button", { name: "Close" }))).toBe(false);
  page.scrollTop = 400;
  pathname = "/forum";
  view.rerender(
    <SectorTravelHost isGuidedTutorial={false}>
      <p>Forum</p>
    </SectorTravelHost>,
  );
  expect(view.getByRole("dialog")).toBe(dialog);
  expect(view.getByText("Forum").closest(".sector-screen-dialog")).toBe(page);
  expect(page.scrollTop).toBe(0);
  expect(starts).toBe(1);
});

it("keeps page and nested dialogs inside the sector while navigation remains reachable", async () => {
  pathname = "/auctionhouse";
  const navigate = vi.fn();
  const view = render(
    <>
      <button type="button" onClick={navigate}>
        Main navigation
      </button>
      <SectorTravelHost isGuidedTutorial={false}>
        <Building />
      </SectorTravelHost>
      <button type="button">Bottom navigation</button>
    </>,
  );
  await act(async () => flushRadixFocus());
  const layer = view.container.querySelector("[data-sector-screen-layer]");
  const page = view.getByRole("dialog", { name: "Game screen" });
  expect(page.closest("[data-sector-screen-layer]")).toBe(layer);
  expect(page.closest(".sector-screen-viewport")).toBeTruthy();
  const mainNavigation = view.getByRole("button", { name: "Main navigation" });
  expect(view.getByRole("button", { name: "Bottom navigation" })).toBeTruthy();
  fireEvent.pointerDown(mainNavigation);
  fireEvent.click(mainNavigation);
  fireEvent.focusIn(mainNavigation);
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Transfer" }));
  await act(async () => flushRadixFocus());
  const confirmation = view.getByRole("dialog", { name: "Confirm transfer" });
  expect(confirmation.closest("[data-sector-screen-layer]")).toBe(layer);
  expect(confirmation.closest(".sector-screen-viewport")).toBeNull();
  // TutorialAssistant watches this portal for modal mounts and dismissals.
  expect(confirmation.parentElement?.hasAttribute("data-sector-screen-viewport")).toBe(
    true,
  );
  expect(confirmation.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await act(async () => flushRadixFocus());
  expect(replace).not.toHaveBeenCalled();
  expect(view.getByRole("dialog", { name: "Game screen" })).toBe(page);
});

it("reserves Escape for a nested dialog before pausing and resuming a world game", async () => {
  pathname = "/silentBlade";
  const toggle = vi.fn();
  function Stage() {
    useWorldStage();
    const [paused, setPaused] = useState(false);
    useChakraStormSteering({
      playing: true,
      steering: !paused,
      paused,
      setMove: vi.fn(),
      setPaused: (next) => {
        toggle(next);
        setPaused(next);
      },
    });
    return <Building />;
  }
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Stage />
    </SectorTravelHost>,
  );
  fireEvent.click(view.getByText("Transfer"));
  await act(flushRadixFocus);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await act(flushRadixFocus);
  expect(view.queryByText("Confirm transfer")).toBeNull();
  expect(toggle).not.toHaveBeenCalled();
  fireEvent.keyDown(view.getByText("Transfer"), { key: "Escape" });
  fireEvent.keyDown(view.getByText("Transfer"), { key: "Escape", repeat: true });
  fireEvent.keyDown(view.getByText("Transfer"), { key: "Escape" });
  expect(toggle.mock.calls).toEqual([[true], [false]]);
  expect(replace).not.toHaveBeenCalled();
});

it("returns a windowed replay to its dialog before Escape closes the sector page", async () => {
  pathname = "/battlelog/recording";
  function Replay() {
    const { setStageElement, isFullscreen, toggle } = useFullscreenStage();
    useWorldStage(isFullscreen);
    return (
      <div ref={setStageElement}>
        <button type="button" onClick={toggle}>
          Toggle replay
        </button>
      </div>
    );
  }
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Replay />
    </SectorTravelHost>,
  );
  await act(async () => flushRadixFocus());
  const toggle = view.getByText("Toggle replay");
  fireEvent.click(toggle);
  expect(toggle.closest("[data-world-stage]")).toBeTruthy();
  fireEvent.keyDown(toggle, { key: "Escape" });
  expect(toggle.closest("[data-world-stage]")).toBeNull();
  expect(view.getByText("Toggle replay")).toBe(toggle);
  expect(replace).not.toHaveBeenCalled();
  fireEvent.keyDown(toggle, { key: "Escape" });
  expect(replace).toHaveBeenCalledTimes(1);
});

it("leaves a nested dialog, fallback fullscreen and the page on separate Escapes", async () => {
  pathname = "/home";
  const setPaused = vi.fn();
  function Stage() {
    useChakraStormSteering({
      playing: true,
      steering: false,
      paused: true,
      setMove: vi.fn(),
      setPaused,
    });
    const { setStageElement, isFullscreen, toggle } = useFullscreenStage();
    return (
      <div ref={setStageElement}>
        <button type="button" onClick={toggle}>
          {isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        </button>
        <Building />
      </div>
    );
  }
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Stage />
    </SectorTravelHost>,
  );
  await act(async () => flushRadixFocus());
  fireEvent.click(view.getByText("Enter fullscreen"));
  expect(
    view.getByText("Exit fullscreen").closest("[data-fullscreen-stage]"),
  ).toBeTruthy();
  fireEvent.click(view.getByText("Transfer"));
  await act(async () => flushRadixFocus());
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await act(async () => flushRadixFocus());
  expect(view.queryByText("Confirm transfer")).toBeNull();
  expect(view.getByText("Exit fullscreen")).toBeTruthy();
  expect(replace).not.toHaveBeenCalled();

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(
    view.getByText("Enter fullscreen").closest("[data-fullscreen-stage]"),
  ).toBeNull();
  expect(replace).not.toHaveBeenCalled();
  expect(setPaused).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement!, { key: "p" });
  expect(setPaused).toHaveBeenCalledWith(false);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(replace).toHaveBeenCalledWith("/travel", { scroll: false });
});

it("dismisses a page from the sector backdrop", async () => {
  pathname = "/auctionhouse";
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Building />
    </SectorTravelHost>,
  );
  await act(async () => flushRadixFocus());
  const backdrop = view.container.querySelector("[data-sector-screen-backdrop]");
  expect(backdrop?.closest("[data-sector-screen-layer]")).toBeTruthy();
  fireEvent.pointerDown(backdrop!, { pointerType: "mouse", button: 0 });
  fireEvent.click(backdrop!);
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith("/travel", { scroll: false }),
  );
});

it("returns direct building visits to travel through their header and Escape", async () => {
  pathname = "/bank";
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Building />
    </SectorTravelHost>,
  );
  expect(view.getByRole("dialog", { name: "Game screen" })).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Leave building" }));
  expect(replace).toHaveBeenCalledWith("/travel", { scroll: false });
  replace.mockClear();
  push.mockClear();
  fireEvent.click(view.getByRole("button", { name: "Close" }));
  expect(replace).toHaveBeenCalledWith("/travel", { scroll: false });
  replace.mockClear();
  push.mockClear();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(replace).toHaveBeenCalledWith("/travel", { scroll: false });
});

it("dismisses nested confirmations without closing the building or clearing its form", async () => {
  pathname = "/bank";
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Building />
    </SectorTravelHost>,
  );
  fireEvent.change(view.getByRole("textbox", { name: "Amount" }), {
    target: { value: "25" },
  });
  fireEvent.click(view.getByRole("button", { name: "Transfer" }));
  await act(async () => {
    await flushRadixFocus();
  });
  expect(view.getByRole("dialog", { name: "Confirm transfer" })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await act(async () => {
    await flushRadixFocus();
  });
  expect(replace).not.toHaveBeenCalled();
  expect(
    (view.getByRole("textbox", { name: "Amount" }) as HTMLInputElement).value,
  ).toBe("25");
});

it("keeps tutorial controls outside a building reachable while the map is inert", () => {
  pathname = "/itemshop";
  const view = render(
    <>
      <button type="button">Tutorial next</button>
      <SectorTravelHost isGuidedTutorial>
        <Building />
      </SectorTravelHost>
    </>,
  );
  expect(view.getByRole("button", { name: "Tutorial next" })).toBeTruthy();
  const map = view.getByText("Map paused").parentElement;
  expect(map?.hasAttribute("inert")).toBe(true);
  expect(map?.classList.contains("isolate")).toBe(true);
});

it("returns a direct desktop building visit to the persistent map navigation", async () => {
  pathname = "/bank";
  const view = render(
    <SectorTravelHost isGuidedTutorial={false}>
      <Building />
    </SectorTravelHost>,
  );
  await act(async () => {
    await flushRadixFocus();
  });
  pathname = "/travel";
  await act(async () => {
    view.rerender(
      <SectorTravelHost isGuidedTutorial={false}>
        <Building />
      </SectorTravelHost>,
    );
    await flushRadixFocus();
  });
  await waitFor(() =>
    expect(
      document.activeElement === view.getByRole("button", { name: "Sector" }),
    ).toBe(true),
  );
});

describe("responsive sector menus", () => {
  const props = (): GameLayoutRenderProps => ({
    children: <p>Route content</p>,
    variant: "sector",
    userData: {
      userId: "actor",
      status: "AWAKE",
      autoWakeUp: true,
      tutorialOn: true,
      tutorialStep: 0,
    } as never,
    isSignedInLayout: true,
    isCombatPage: false,
    navbarMenuItems: [],
    shownNotifications: [],
    gameMenuNotificationCount: 0,
    location: { id: "tutorial-village", name: "Horizon", href: "/village" },
    leftSideBarOpen: false,
    onLeftSideBarOpenChange: vi.fn(),
    rightSideBarOpen: false,
    onRightSideBarOpenChange: vi.fn(),
    rightSideBarRef: createRef<HTMLDivElement>(),
    mobileNavConfig: DEFAULT_MOBILE_NAV_CONFIG,
    signedInIcons: <button type="button">Account</button>,
    leftSideBar: <p>Player statistics</p>,
    rightSideBar: (
      <a id="tutorial-profile" href="/profile">
        Profile
      </a>
    ),
    leftSideBarMainMenu: <button type="button">Account controls</button>,
    handleRightSidebarClick: vi.fn(),
    lightLayout: false,
    toggleLightLayout: vi.fn(),
    imageset: {} as never,
    variantClasses: layoutVariantClasses.sector,
  });
  beforeEach(() => {
    vi.spyOn(playerStatus, "SectorPlayerStatus").mockReturnValue(
      <div aria-label="Character status" />,
    );
    mockUserContextValue({});
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
    vi.spyOn(queueNotice, "QueueNotice").mockReturnValue(null);
    vi.spyOn(help, "default").mockImplementation(({ children }) => (
      <button type="button" aria-label="Chat">
        {children}
      </button>
    ));
    vi.spyOn(travelHost, "SectorTravelHost").mockReturnValue(
      <div aria-label="Map host" />,
    );
  });

  it.each(["/auctionhouse", "/combat", "/forum/board/thread", "/manual/item"])(
    "retains the map frame for %s",
    (path) => {
      vi.spyOn(routing, "usePublicPathname").mockReturnValue(path);
      const view = render(<SectorGameLayout {...props()} />);
      expect(view.getByLabelText("Map host")).toBeTruthy();
      expect(view.container.querySelector("main.sector-map-main")).toBeTruthy();
      expect(view.queryByRole("link", { name: "Show global map" })).toBeNull();
    },
  );

  it("replaces the pets screen for the handoff only on Wake and the debrief anywhere", () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/pets");
    vi.spyOn(travelHost, "SectorTravelHost").mockImplementation(SectorTravelHost);
    const display = (id: string, sector: number) => {
      const input = props();
      const user = {
        ...input.userData!,
        tutorialStep: TUTORIAL_STEPS.findIndex((step) => step.id === id),
        sector,
      };
      mockUserContextValue({ data: user });
      return <SectorGameLayout {...input} userData={user} />;
    };
    const view = render(display("bond-return-pup", TUTORIAL_HOME_SECTOR));
    expect(view.getByText("Route content")).toBeTruthy();
    view.rerender(display("bond-return-pup", TUTORIAL_WAKE_SECTOR));
    expect(view.queryByText("Route content")).toBeNull();
    view.rerender(display("genin-debrief", TUTORIAL_HOME_SECTOR));
    expect(view.queryByText("Route content")).toBeNull();
  });

  it("closes the world popup for Battle focus and defers keys to the auto combat confirmation", async () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
    vi.spyOn(travelHost, "SectorTravelHost").mockImplementation(SectorTravelHost);
    const input = { ...props(), isCombatPage: true };
    const view = render(<Layout {...input} />);
    const key = new window.KeyboardEvent("keydown", { key: "w" });
    expect(isBattleHotkeyBlocked(key)).toBe(false);

    fireEvent.click(view.getByRole("button", { name: "Notifications" }));
    await act(flushRadixFocus);
    expect(document.querySelectorAll("[data-sector-sidebar]")).toHaveLength(1);
    expect(isBattleHotkeyBlocked(key)).toBe(true);

    view.rerender(
      <Layout {...input}>
        <BattleFocusView
          battle={undefined}
          renderTimer={(exit) => exit}
          field={null}
          dock={null}
          log={null}
          timeline={null}
          onShowLayout={vi.fn()}
          autoControl={
            <AutoCombatControl
              isActive={false}
              isPending={false}
              requiresConfirmation
              onChange={vi.fn()}
            />
          }
        />
      </Layout>,
    );
    await act(async () => flushRadixFocus());
    expect(isBattleHotkeyBlocked(key)).toBe(false);
    expect(document.querySelectorAll("[data-sector-sidebar]")).toHaveLength(0);
    const battle = view.getByRole("dialog", { name: "Battle focus" });
    expect(
      battle.previousElementSibling?.hasAttribute("data-battle-focus-backdrop"),
    ).toBe(true);
    const chat = view.getByRole("button", { name: "Chat" });
    expect(!!chat.closest("[inert]")).toBe(false);
    expect(
      view.getByRole("dialog", { name: "Game screen" }).closest("[inert]"),
    ).toBeTruthy();
    fireEvent.click(view.getByRole("switch", { name: "Auto combat" }));
    await act(async () => flushRadixFocus());
    const confirm = view.getByRole("button", { name: "Enable auto combat" });
    expect(!!confirm.closest("[inert]")).toBe(false);
    expect(isBattleHotkeyBlocked(key)).toBe(true);
  });

  function Layout(input: GameLayoutRenderProps) {
    const [left, setLeft] = useState(input.leftSideBarOpen);
    const [right, setRight] = useState(input.rightSideBarOpen);
    return (
      <SectorGameLayout
        {...input}
        leftSideBarOpen={left}
        rightSideBarOpen={right}
        onLeftSideBarOpenChange={setLeft}
        onRightSideBarOpenChange={setRight}
      />
    );
  }

  it("keeps the player and settings in the guided header only while the lesson is active", () => {
    const input = props();
    const view = render(<Layout {...input} />);
    const header = view.container.querySelector("header[data-guided-tutorial]")!;
    expect(header.contains(view.getByLabelText("Character status"))).toBe(true);
    expect(header.querySelector(".sector-settings")).toBe(
      view.getByRole("button", { name: "Settings and account" }),
    );
    input.userData = { ...input.userData, tutorialOn: false } as never;
    view.rerender(<Layout {...input} />);
    expect(view.container.querySelector("header[data-guided-tutorial]")).toBeNull();
  });

  it("switches between notifications and account settings without moving the map", async () => {
    const input = props();
    input.navbarMenuItems = getMainNavbarLinks();
    const view = render(<Layout {...input} />);
    const header = view.container.querySelector("header")!;
    expect(header.querySelector('a[href="/forum"]')).toBeTruthy();
    expect(header.querySelector('a[href="/manual"]')).toBeTruthy();
    const settings = view.getByRole("button", { name: "Settings and account" });
    fireEvent.click(settings);
    await act(flushRadixFocus);
    const panel = view.getByRole("dialog", { name: "Settings and account" });
    expect(panel.contains(view.getByText("Account"))).toBe(true);
    expect(panel.contains(view.getByText("Player statistics"))).toBe(true);
    expect(panel.querySelector('a[href="/forum"]')).toBeTruthy();
    const bell = view.getByRole("button", { name: "Notifications" });
    fireEvent.pointerDown(bell);
    act(() => bell.focus());
    fireEvent.click(bell);
    await act(flushRadixFocus);
    expect(panel.isConnected).toBe(false);
    expect(view.getByRole("dialog").getAttribute("data-sector-sidebar")).toBe("game");
    fireEvent.click(view.getByRole("button", { name: "Close notifications" }));
    expect(view.queryByRole("dialog")).toBeNull();
  });

  it.each(["Notifications", "Settings and account"])(
    "returns to the hosted page after dismissing %s and leaving fullscreen",
    async (menu) => {
      vi.spyOn(routing, "usePublicPathname").mockReturnValue("/home");
      vi.spyOn(travelHost, "SectorTravelHost").mockImplementation(SectorTravelHost);
      function Stage() {
        const { setStageElement, isFullscreen, toggle } = useFullscreenStage();
        return (
          <div ref={setStageElement}>
            <button type="button" onClick={toggle}>
              {isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            </button>
          </div>
        );
      }
      const view = render(
        <Layout {...props()}>
          <Stage />
        </Layout>,
      );
      await act(async () => flushRadixFocus());
      fireEvent.click(view.getByRole("button", { name: menu }));
      await act(async () => flushRadixFocus());
      const toggle = view.getByText("Enter fullscreen");
      act(() => toggle.focus());
      fireEvent.click(toggle);
      expect(view.getByText("Exit fullscreen")).toBeTruthy();
      fireEvent.keyDown(toggle, { key: "Escape" });
      await act(async () => flushRadixFocus());
      expect(view.getByText("Enter fullscreen")).toBe(toggle);
      expect(view.getAllByRole("dialog")).toHaveLength(1);
      expect(document.activeElement).toBe(toggle);
      expect(replace).not.toHaveBeenCalled();
    },
  );

  it("switches to Management Centric directly from the world header", () => {
    const selectLayout = vi.fn();
    vi.spyOn(gameLayout, "useSelectGameLayout").mockReturnValue(selectLayout);
    const view = render(<SectorGameLayout {...props()} />);
    fireEvent.click(view.getByRole("button", { name: "Switch to Management Centric" }));
    expect(selectLayout).toHaveBeenCalledWith("default");
  });

  it("keeps a dirty draft until the player confirms switching layouts", async () => {
    const selectLayout = vi.fn();
    function Editor() {
      return useUnsavedChangesGuard(true).dialog;
    }
    const view = render(
      <LayoutContextProvider
        value="sector"
        onLayoutChange={selectLayout}
        isPixelLanding={false}
      >
        <SectorGameLayout {...props()} />
        <Editor />
      </LayoutContextProvider>,
    );
    const shortcut = view.getByText("Manage");
    fireEvent.click(shortcut);
    expect(selectLayout).not.toHaveBeenCalled();
    fireEvent.keyDown(view.getByText("Discard unsaved changes?"), { key: "Escape" });
    await act(flushRadixFocus);
    expect(selectLayout).not.toHaveBeenCalled();
    expect(view.queryByText("Discard unsaved changes?")).toBeNull();
    fireEvent.click(shortcut);
    fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
    expect(selectLayout).toHaveBeenCalledTimes(1);
    expect(selectLayout).toHaveBeenCalledWith("default");
  });

  it.each([0, 1, 120])("shows the notification count on the bell (%s)", (count) => {
    const input = { ...props(), gameMenuNotificationCount: count };
    const view = render(<SectorGameLayout {...input} />);
    const label = count ? `Notifications (${count})` : "Notifications";
    const button = view.getByRole("button", { name: label });
    expect(button.querySelector(".world-count")?.textContent ?? null).toBe(
      count > 0 ? (count > 99 ? "99+" : String(count)) : null,
    );
    expect(button.id).toBe("tutorial-gameBtn");
    view.rerender(<SectorGameLayout {...input} gameMenuNotificationCount={0} />);
    expect(view.getByRole("button", { name: "Notifications" })).toBe(button);
    expect(button.querySelector(".world-count")).toBeNull();
    expect(getGameLayout("sector").sidebarBreakpoint).toBeNull();
  });

  it("uses mobile top-bar menus and the shared configured bottom navigation", () => {
    const input = props();
    input.mobileNavConfig = { left: ["bank"], right: ["itemshop", "items", "tavern"] };
    const view = render(<SectorGameLayout {...input} />);
    expect(view.getByRole("button", { name: "Settings and account" })).toBeTruthy();
    const game = view.getByRole("button", { name: "Notifications" });
    expect(game.id).toBe("tutorial-gameBtn");
    fireEvent.click(game);
    expect(input.onRightSideBarOpenChange).toHaveBeenCalledWith(true);
    expect(view.getByRole("link", { name: "Bank" }).getAttribute("href")).toBe("/bank");
    expect(view.getByRole("link", { name: "Item Shop" }).getAttribute("href")).toBe(
      "/itemshop",
    );
    const village = view.getByRole("link", { name: "Village" });
    expect(village.getAttribute("href")).toBe("/village");
    expect(village.id).toBe("tutorial-village");
    expect(view.queryByRole("link", { name: "Global map" })).toBeNull();
    expect(view.getByRole("button", { name: "Activity" })).toBeTruthy();
    expect(view.queryByRole("complementary", { name: "Notifications" })).toBeNull();
    expect(view.queryByText("Player statistics")).toBeNull();
  });

  it.each([
    { name: "Travel", id: "tutorial-travel", href: "/travel" },
    { name: "Assign XP", id: "tutorial-unassigned-stats", href: "/profile/experience" },
  ])(
    "keeps one $name tutorial target when filtering the game menu",
    ({ name, id, href }) => {
      const input = props();
      const target = { name, id, href };
      if (name === "Travel") input.systems = [target];
      else input.shownNotifications = [target];
      input.rightSideBar = (
        <a href={href} id={id}>
          {name}
        </a>
      );
      const router = testRouter("sector-tutorial");
      const view = render(
        <RouterContext.Provider value={router as never}>
          <Layout {...input} rightSideBarOpen />
        </RouterContext.Provider>,
      );
      const menu = input.rightSideBarRef.current!;
      const search = view.getByRole("searchbox", { name: "Search menu" });
      for (const value of [name.toLowerCase(), "", name]) {
        fireEvent.change(search, { target: { value } });
        expect(document.querySelectorAll(`#${id}`)).toHaveLength(1);
        expect(document.querySelectorAll("#tutorial-village")).toHaveLength(1);
        expect(menu.querySelector(`#${id}`)?.getAttribute("href")).toBe(href);
      }
      const result = menu.querySelector(`#${id}`)!;
      expect(result.closest("[data-spotlight-panel]")).toBeTruthy();
      fireEvent.click(result);
      expect(router.push).toHaveBeenCalledTimes(1);
      expect(router.push.mock.calls[0]?.[0]).toBe(href);
      expect(view.queryByRole("searchbox")).toBeNull();
    },
  );

  it("opens a matching boost directly from mobile combat menu search", async () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
    const input = props();
    input.isCombatPage = true;
    input.userData = {
      ...input.userData,
      status: "BATTLE",
      tutorialOn: false,
    } as never;
    const name = "War: +10% regen | 2 days";
    input.shownNotifications = [
      { name, href: "/profile", color: "green", group: "Active boosts" },
    ];
    input.rightSideBar = (
      <NotificationList notifications={input.shownNotifications} layout="desktop" />
    );
    const router = testRouter("sector-combat");
    const view = render(
      <RouterContext.Provider value={router as never}>
        <Layout {...input} />
      </RouterContext.Provider>,
    );
    fireEvent.click(view.getByRole("button", { name: "Notifications" }));
    await act(flushRadixFocus);
    expect(view.getByRole("button", { name: "Active boosts (1)" })).toBeTruthy();
    const search = view.getByRole("searchbox", { name: "Search menu" });
    fireEvent.click(search);
    expect(search.isConnected).toBe(true);
    fireEvent.change(search, { target: { value: "regen" } });
    fireEvent.click(view.getByRole("link", { name }));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push.mock.calls[0]?.[0]).toBe("/profile");
    expect(view.queryByRole("searchbox")).toBeNull();
  });

  it("keeps menu searches and wheel shortcuts out of running games", async () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/minigames");
    const action = vi.fn();
    const view = render(
      <>
        <Layout {...props()} rightSideBarOpen />
        <SmokeButton count={1} onSmoke={action} />
        <ChakraStormDraft
          hud={{ hero: { level: 1, rerolls: 1 }, draft: [{ type: "heal" }] } as never}
          onPick={action}
          onReroll={action}
          onSkip={action}
        />
      </>,
    );
    const search = view.getByRole("searchbox", { name: "Search menu" });
    for (const key of "Item Shop Travel 1x")
      expect(fireEvent.keyDown(search, { key })).toBe(true);
    fireEvent.keyDown(search, { key: "Escape" });
    await act(async () => flushRadixFocus());
    expect(view.queryByRole("searchbox")).toBeNull();

    fireEvent.click(view.getByRole("button", { name: "Shortcut wheel" }));
    const wheel = view.getByRole("dialog", { name: "Shortcut wheel" });
    const first = view.container.querySelector<HTMLElement>('[data-key="1"] a')!;
    const navigate = vi.spyOn(first, "click").mockImplementation(() => {});
    fireEvent.keyDown(wheel, { key: "1" });
    expect(navigate).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(wheel, { key: "r" });
    expect(wheel.isConnected).toBe(false);
    expect(action).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "1" });
    expect(action).toHaveBeenCalledWith(0);
  });

  it("closes the wheel and walks to a selected building after discarding a draft", () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/manual/hunting");
    function Editor() {
      const travel = useContext(TravelNavigationContext);
      const setBuildings = travel?.setBuildings;
      useEffect(() => {
        setBuildings?.([
          {
            id: "bank",
            route: "/bank",
            longitude: 3,
            latitude: 20,
          } as VillageStructure,
        ]);
      }, [setBuildings]);
      const guard = useUnsavedChangesGuard(true);
      return (
        <>
          {guard.dialog}
          <output>{travel?.destination}</output>
        </>
      );
    }
    vi.spyOn(travelHost, "SectorTravelHost").mockImplementation(Editor);
    const router = testRouter("sector-wheel");
    const view = render(
      <RouterContext.Provider value={router as never}>
        <SectorGameLayout
          {...props()}
          systems={[{ id: "bank", name: "Bank", href: "/bank" }]}
        />
      </RouterContext.Provider>,
    );
    fireEvent.click(view.getByRole("button", { name: "Shortcut wheel" }));
    const wheel = view.getByRole("dialog", { name: "Shortcut wheel" });
    fireEvent.click(wheel.querySelector("a")!);
    expect(wheel.isConnected).toBe(true);
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
    expect(wheel.isConnected).toBe(false);
    expect(push).toHaveBeenCalledWith("/travel");
    expect(view.getByRole("status").textContent).toBe("bank");
  });

  it.each(["village", "placed NPC"])(
    "keeps menu shortcuts out of %s conversations and restores them on exit",
    (kind) => {
      const input = props();
      const store = getDefaultStore();
      if (kind === "village") store.set(missionEncounterAtom, "interact");
      else store.set(openPlacedConversationsAtom, 1);
      try {
        const view = render(<SectorGameLayout {...input} />);
        for (const key of "mrv/12345678") {
          expect(fireEvent.keyDown(document.body, { key })).toBe(true);
        }
        expect(input.onRightSideBarOpenChange).not.toHaveBeenCalled();
        expect(view.queryByRole("dialog")).toBeNull();
      } finally {
        act(() => {
          store.set(missionEncounterAtom, null);
          store.set(openPlacedConversationsAtom, 0);
        });
      }
      fireEvent.keyDown(document.body, { key: "m" });
      expect(input.onRightSideBarOpenChange).toHaveBeenCalledWith(true);
    },
  );

  it.each(["data-mission-scene", "data-guided-walk"])(
    "pauses dock shortcuts while %s hides the dock on this map",
    (attribute) => {
      const input = props();
      const view = render(
        <>
          <div data-mission-scene="" data-guided-walk="" />
          <SectorGameLayout {...input} />
        </>,
      );
      const map = view.getByLabelText("Map host");
      const first = view.container.querySelector<HTMLElement>('[data-key="1"] a')!;
      const navigate = vi.spyOn(first, "click").mockImplementation(() => {});
      map.setAttribute(attribute, "");
      for (const key of "mrv/12345678") {
        expect(fireEvent.keyDown(document.body, { key })).toBe(true);
      }
      expect(navigate).not.toHaveBeenCalled();
      expect(input.onRightSideBarOpenChange).not.toHaveBeenCalled();
      expect(view.queryByRole("dialog")).toBeNull();

      map.removeAttribute(attribute);
      fireEvent.keyDown(document.body, { key: "1" });
      expect(navigate).toHaveBeenCalledTimes(1);
    },
  );

  it("opens the twelve game links before personalized pins and leaves typing alone", async () => {
    const input = props();
    input.mobileNavConfig = { left: ["bank"], right: ["itemshop", "items", "tavern"] };
    input.systems = [
      "Profile",
      "Tavern",
      "Users",
      "Inbox",
      "Jutsus",
      "Reports",
      "Travel",
      "Market",
      "Items",
      "Jobs",
      "Help",
      "Rules",
    ].map((name) => ({
      name,
      id: name,
      href: name === "Travel" ? "/hospital" : `/${name.toLowerCase()}`,
    }));
    const view = render(
      <>
        <input aria-label="Message" />
        <SectorGameLayout {...input} />
      </>,
    );
    fireEvent.keyDown(view.getByRole("textbox"), { key: "r" });
    expect(view.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document.body, { key: "r" });
    const wheel = await view.findByRole("dialog", { name: "Shortcut wheel" });
    expect(wheel.querySelectorAll("a")).toHaveLength(12);
    expect(wheel.querySelector('a[aria-label="Travel"]')?.getAttribute("href")).toBe(
      "/hospital",
    );
    fireEvent.click(view.getByRole("button", { name: "Pins" }));
    expect(wheel.querySelector('a[aria-label="Bank"]')?.getAttribute("href")).toBe(
      "/bank",
    );
    expect(wheel.querySelectorAll("[data-key]")).toHaveLength(8);
    fireEvent.keyDown(document.activeElement!, { key: "r", repeat: true });
    expect(wheel.isConnected).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Menu" }));
    expect(wheel.querySelectorAll("a")).toHaveLength(12);
    fireEvent.click(view.getByRole("button", { name: "Search" }));
    expect(input.onRightSideBarOpenChange).toHaveBeenCalledWith(true);
  });

  it("keeps recovery links direct as readiness changes with a loaded village", () => {
    let buildingLink!: ReturnType<typeof useBuildingLink>;
    function Services() {
      const setBuildings = useContext(TravelNavigationContext)?.setBuildings;
      useEffect(() => {
        setBuildings?.(
          ["/home", "/hospital", "/combat"].map(
            (route) =>
              ({ id: route, route, longitude: 3, latitude: 2 }) as VillageStructure,
          ),
        );
      }, [setBuildings]);
      buildingLink = useBuildingLink();
      return <div aria-label="Map host" />;
    }
    vi.spyOn(travelHost, "SectorTravelHost").mockImplementation(Services);
    const input = props();
    const user = input.userData!;
    const layout = (status: typeof user.status, autoWakeUp = true) => (
      <SectorGameLayout {...input} userData={{ ...user, status, autoWakeUp }} />
    );
    const view = render(layout("AWAKE"));
    expect(buildingLink("/home").onNavigate).toBeDefined();
    view.rerender(layout("ASLEEP", false));
    expect(buildingLink("/home")).toEqual({ href: "/home" });
    view.rerender(layout("ASLEEP"));
    expect(buildingLink("/home").onNavigate).toBeDefined();
    view.rerender(layout("HOSPITALIZED"));
    expect(buildingLink("/hospital")).toEqual({ href: "/hospital" });
    expect(buildingLink("/home").onNavigate).toBeDefined();
    view.rerender(layout("BATTLE"));
    expect(buildingLink("/combat")).toEqual({ href: "/combat" });
  });

  it("only lists and walks to available village services and keeps off-map links direct", () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/village");
    const local = {
      id: "bank",
      name: "Local bank",
      allyAccess: 1,
      route: "/bank",
      longitude: 3,
      latitude: 20,
    } as VillageStructure;
    const store = {
      id: "store",
      name: "Warehouse",
      route: "/warehouse",
      longitude: -1,
      latitude: -1,
    } as VillageStructure;
    function Services() {
      const travel = useContext(TravelNavigationContext);
      const setBuildings = travel?.setBuildings;
      useEffect(() => {
        setBuildings?.([
          local,
          { ...local, id: "east-bank", name: "East bank", longitude: 8 },
          store,
        ]);
      }, [setBuildings]);
      const buildingLink = useBuildingLink();
      const bank = buildingLink("/bank", local);
      const remote = buildingLink("/bank", { ...local, id: "opposing-bank" });
      const warehouse = buildingLink("/warehouse", store);
      return (
        <>
          <button type="button" onClick={bank.onNavigate}>
            Bank visit
          </button>
          <output>{travel?.destination}</output>
          <span>{warehouse.onNavigate ? "walk" : warehouse.href}</span>
          <span>{bank.onNavigate ? "walk" : bank.href}</span>
          <span>Remote {remote.onNavigate ? "walk" : remote.href}</span>
        </>
      );
    }
    vi.spyOn(travelHost, "SectorTravelHost").mockImplementation(Services);
    const input = props();
    const router = testRouter("sector-menu");
    const view = render(<SectorGameLayout {...input} location={undefined} />, {
      wrapper: ({ children }) => (
        <RouterContext.Provider value={router as never}>
          {children}
        </RouterContext.Provider>
      ),
    });
    expect(view.getByText("/bank")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Bank visit" }));
    expect(push).not.toHaveBeenCalled();
    view.rerender(
      <SectorGameLayout {...input} rightSideBarOpen location={undefined} />,
    );
    fireEvent.change(view.getByRole("searchbox", { name: "Search menu" }), {
      target: { value: "bank" },
    });
    expect(view.getByText("No results")).toBeTruthy();
    view.rerender(<SectorGameLayout {...input} rightSideBarOpen />);
    expect(view.getByRole("link", { name: "Local bank" })).toBeTruthy();
    fireEvent.click(view.getByRole("link", { name: "East bank" }));
    view.rerender(<SectorGameLayout {...input} />);
    expect(view.getByRole("status").textContent).toBe("east-bank");
    push.mockClear();
    expect(view.getByText("/warehouse")).toBeTruthy();
    expect(view.getByText("Remote /bank")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Bank visit" }));
    expect(push).toHaveBeenCalledWith("/travel");
    expect(view.getByRole("status").textContent).toBe("bank");
    view.rerender(<SectorGameLayout {...input} location={undefined} />);
    expect(view.getByText("/bank")).toBeTruthy();
    view.rerender(<Services />);
    expect(view.getByText("/bank")).toBeTruthy();
  });

  it("links to the global map outside a village while keeping Activity reachable", () => {
    const input = props();
    input.location = undefined;
    const view = render(<SectorGameLayout {...input} />);
    const globe = view.getByRole("link", { name: "Global map" });
    expect(globe.closest("[data-nav-center]")).toBeTruthy();
    expect(globe.getAttribute("href")).toBe("/travel?view=global");
    expect(view.getByRole("button", { name: "Activity" })).toBeTruthy();
    expect(view.queryByRole("link", { name: "Village" })).toBeNull();
  });
  it("keeps a single tutorial target across popup rerenders", async () => {
    const input = { ...props(), rightSideBarOpen: true };
    const view = render(<SectorGameLayout {...input} />);
    expect(view.getByRole("dialog", { name: "Notifications" })).toBeTruthy();
    expect(
      input.rightSideBarRef.current?.querySelector("#tutorial-profile"),
    ).toBeTruthy();
    view.rerender(<SectorGameLayout {...input} />);
    await act(async () => {
      await flushRadixFocus();
    });
    expect(view.getByRole("dialog", { name: "Notifications" })).toBeTruthy();
    expect(document.querySelectorAll("#tutorial-profile")).toHaveLength(1);
    expect(
      input.rightSideBarRef.current?.querySelector("#tutorial-profile"),
    ).toBeTruthy();
  });
  it("switches between search and map controls without stealing focus", async () => {
    const input = props();
    input.userData = { ...input.userData, tutorialOn: false } as never;
    const headerRef = createRef<HTMLDivElement>();
    const titleRef = createRef<HTMLDivElement>();
    function MapControls() {
      const controls = useContext(TravelNavigationContext)?.controls;
      return controls
        ? createPortal(
            <ContentBoxHeaderActions
              headerRef={headerRef}
              titleRef={titleRef}
              label="Travel"
              collapsedLabel="Map controls"
            >
              <button type="button">Quick travel</button>
            </ContentBoxHeaderActions>,
            controls,
          )
        : null;
    }
    vi.spyOn(travelHost, "SectorTravelHost").mockReturnValue(<MapControls />);
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new window.DOMRect(0, 0, 200, 200),
    ] as unknown as DOMRectList);
    const view = render(<Layout {...input} rightSideBarOpen />);
    await act(async () => flushRadixFocus());
    const trigger = view.getByRole("button", { name: "Map controls" });
    fireEvent.pointerDown(trigger);
    act(() => trigger.focus());
    fireEvent.click(trigger);
    await act(async () => flushRadixFocus());
    expect(view.queryAllByRole("dialog")).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    for (const key of ["m", "/"]) {
      fireEvent.keyDown(trigger, { key });
      expect(view.getByRole("dialog", { name: "Notifications" })).toBeTruthy();
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      act(() => trigger.focus());
      await act(async () => flushRadixFocus());
      expect(view.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(trigger);
      fireEvent.click(trigger);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
    }
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });
  it("dismisses the open popup when interacting with the map", async () => {
    const input = props();
    input.rightSideBarOpen = true;
    input.userData = { ...input.userData, tutorialOn: false } as never;
    const view = render(
      <>
        <button type="button">Map surface</button>
        <SectorGameLayout {...input} />
      </>,
    );
    await act(async () => flushRadixFocus());
    expect(view.getByRole("dialog", { name: "Notifications" })).toBeTruthy();
    const surface = view.getByRole("button", { name: "Map surface" });
    fireEvent.pointerDown(surface);
    fireEvent.click(surface);
    expect(input.onRightSideBarOpenChange).toHaveBeenCalledWith(false);
    expect(
      input.rightSideBarRef.current?.querySelector("#tutorial-profile"),
    ).toBeTruthy();
  });
});
