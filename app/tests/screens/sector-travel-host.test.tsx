import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import * as dynamic from "next/dynamic";
import { createRef, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as playerStatus from "@/components/layout/SectorPlayerStatus";
import { NotificationList } from "@/components/layout/shared/LayoutNotifications";
import type { GameLayoutRenderProps } from "@/components/layout/shared/layoutTypes";
import { shouldCloseRightSidebar } from "@/components/layout/shared/layoutUtils";
import { layoutVariantClasses } from "@/components/layout/shared/layoutVariants";
import * as compass from "@/components/layout/shared/TravelCompass";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { VillageStructure } from "@/drizzle/schema";
import * as navigation from "@/hooks/navigation";
import { useChakraStormSteering } from "@/hooks/useChakraStormSteering";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import * as gameLayout from "@/hooks/useGameLayout";
import * as media from "@/hooks/useMediaQuery";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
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
import { DEFAULT_MOBILE_NAV_CONFIG } from "@/libs/mobileNavConfig";
import { useScreenNavigation } from "@/screens/ScreenNavigationContext";
import {
  TravelNavigationContext,
  useBuildingLink,
} from "@/screens/travel/TravelNavigationContext";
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
const dynamicSpy = vi.spyOn(dynamic, "default").mockReturnValue(MapSession as never);
const travelHost = await import("@/components/layout/SectorTravelHost");
const { SectorTravelHost } = travelHost;
dynamicSpy.mockRestore();
const { SectorGameLayout } = await import("@/components/layout/SectorGameLayout");
let pathname = "/travel";
const replace = vi.fn();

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
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(routing, "usePublicPathname").mockImplementation(() => pathname);
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ replace } as never);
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
  fireEvent.click(view.getByRole("button", { name: "Close" }));
  expect(replace).toHaveBeenCalledWith("/travel", { scroll: false });
  replace.mockClear();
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
  let isDesktop = false;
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
    vi.spyOn(compass, "TravelCompass").mockReturnValue(
      <button type="button">Destination compass</button>,
    );
    isDesktop = false;
    mockUserContextValue({});
    vi.spyOn(media, "useMediaQuery").mockImplementation(() => isDesktop);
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

  it("closes both drawers for Battle focus and defers keys to the auto combat confirmation", async () => {
    isDesktop = true;
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
    vi.spyOn(travelHost, "SectorTravelHost").mockImplementation(SectorTravelHost);
    const input = { ...props(), isCombatPage: true };
    const view = render(<Layout {...input} />);
    const key = new window.KeyboardEvent("keydown", { key: "w" });
    expect(isBattleHotkeyBlocked(key)).toBe(false);

    for (const menu of ["player", "game"]) {
      fireEvent.click(view.getByRole("button", { name: `Open ${menu} menu` }));
      await act(async () => flushRadixFocus());
    }
    expect(document.querySelectorAll("[data-sector-sidebar]")).toHaveLength(2);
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

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])(
    "exposes each open sidebar to the desktop dialog columns (left=%s, right=%s)",
    (left, right) => {
      isDesktop = true;
      const input = { ...props(), leftSideBarOpen: left, rightSideBarOpen: right };
      const view = render(<SectorGameLayout {...input} />);
      const frame = view.container.querySelector(".sector-game");
      expect(frame?.getAttribute("data-player-menu-open")).toBe(left ? "true" : null);
      expect(frame?.getAttribute("data-game-menu-open")).toBe(right ? "true" : null);
      view.rerender(
        <SectorGameLayout
          {...input}
          leftSideBarOpen={false}
          rightSideBarOpen={false}
        />,
      );
      expect(frame?.hasAttribute("data-player-menu-open")).toBe(false);
      expect(frame?.hasAttribute("data-game-menu-open")).toBe(false);
    },
  );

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
        handleRightSidebarClick={(event) => {
          input.handleRightSidebarClick(event);
          if (!isDesktop && shouldCloseRightSidebar(event.target as HTMLElement))
            setRight(false);
        }}
      />
    );
  }

  it("keeps the mobile game menu open for account popover controls and delegates navigation", async () => {
    const input = props();
    input.userData = { ...input.userData, tutorialOn: false } as never;
    input.leftSideBarMainMenu = (
      <Popover>
        <PopoverTrigger>Settings</PopoverTrigger>
        <PopoverContent>
          <button type="button">Music</button>
        </PopoverContent>
      </Popover>
    );
    const view = render(<Layout {...input} rightSideBarOpen />);
    await act(flushRadixFocus);
    const settings = view.getByRole("button", { name: "Settings" });
    expect(input.rightSideBarRef.current?.contains(settings)).toBe(true);
    fireEvent.click(settings);
    await act(flushRadixFocus);
    const music = view.getByRole("button", { name: "Music" });
    expect(input.rightSideBarRef.current?.contains(music)).toBe(false);
    fireEvent.click(music);
    expect(input.handleRightSidebarClick).not.toHaveBeenCalled();
    fireEvent.click(settings);
    const profile = view.getByRole("link", { name: "Profile" });
    profile.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(profile);
    expect(input.handleRightSidebarClick).toHaveBeenCalledTimes(1);
  });

  it("switches drawers on tablets and allows both on wide desktops", async () => {
    let wide = false;
    vi.spyOn(media, "useMediaQuery").mockImplementation(
      (query) => query === "(min-width: 768px)" || wide,
    );
    const input = props();
    const view = render(<Layout {...input} />);
    for (const menu of ["game", "player", "game"]) {
      fireEvent.click(view.getByRole("button", { name: `Open ${menu} menu` }));
      await act(async () => flushRadixFocus());
      const drawer = view.getByRole("dialog");
      expect(drawer.getAttribute("data-sector-sidebar")).toBe(menu);
      expect(drawer.contains(document.activeElement)).toBe(true);
    }
    wide = true;
    view.rerender(<Layout {...input} />);
    fireEvent.click(view.getByRole("button", { name: "Open player menu" }));
    expect(view.getAllByRole("dialog")).toHaveLength(2);
    wide = false;
    view.rerender(<Layout {...input} />);
    expect(view.getAllByRole("dialog")).toHaveLength(1);
  });

  it.each(["game", "player"])(
    "leaves fullscreen before the %s drawer opened over the page",
    async (menu) => {
      isDesktop = true;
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
      fireEvent.click(view.getByRole("button", { name: `Open ${menu} menu` }));
      await act(async () => flushRadixFocus());
      const toggle = view.getByText("Enter fullscreen");
      act(() => toggle.focus());
      fireEvent.click(toggle);
      expect(view.getByText("Exit fullscreen")).toBeTruthy();
      fireEvent.keyDown(toggle, { key: "Escape" });
      await act(async () => flushRadixFocus());
      expect(view.getByText("Enter fullscreen")).toBe(toggle);
      expect(view.getAllByRole("dialog")).toHaveLength(2);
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

  it("uses top-bar sidebar toggles and bottom Activity navigation on desktop", () => {
    isDesktop = true;
    const input = props();
    const view = render(<SectorGameLayout {...input} />);
    fireEvent.click(view.getByRole("button", { name: "Open player menu" }));
    expect(input.onLeftSideBarOpenChange).toHaveBeenCalledWith(true);
    fireEvent.click(view.getByRole("button", { name: "Open game menu" }));
    expect(input.onRightSideBarOpenChange).toHaveBeenCalledWith(true);
    expect(view.getByRole("button", { name: "Activity" })).toBeTruthy();
    expect(view.queryByText("Player statistics")).toBeNull();
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.queryByRole("complementary", { name: "Game menu" })).toBeNull();
    expect(view.container.querySelector('[data-header-item="activity"]')).toBeNull();
    expect(view.getByRole("button", { name: "Chat" })).toBeTruthy();
    expect(
      view.queryByRole("button", { name: /Open notifications|Settings/ }),
    ).toBeNull();
    expect(getGameLayout("sector").sidebarBreakpoint).toBeNull();
  });
  it.each([false, true])(
    "shows only the closed sidebar's top-bar toggle (desktop=%s)",
    async (desktop) => {
      isDesktop = desktop;
      const input = props();
      const view = render(<SectorGameLayout {...input} />);
      const player = view.getByRole("button", { name: "Open player menu" });
      const game = view.getByRole("button", { name: "Open game menu" });
      expect(player.closest("header")).toBeTruthy();
      expect(game.closest("header")).toBeTruthy();
      expect(player.querySelector(".sector-menu-label")?.textContent).toBe("Account");
      expect(game.querySelector(".sector-menu-label")?.textContent).toBe("Menu");
      view.rerender(<SectorGameLayout {...input} leftSideBarOpen />);
      await act(async () => flushRadixFocus());
      expect(player.hidden).toBe(true);
      expect(player.parentElement?.hidden).toBe(true);
      expect(game.hidden).toBe(false);
      expect(game.parentElement?.hidden).toBe(false);
      view.rerender(<SectorGameLayout {...input} rightSideBarOpen />);
      await act(async () => flushRadixFocus());
      expect(player.hidden).toBe(false);
      expect(player.parentElement?.hidden).toBe(false);
      expect(game.hidden).toBe(true);
      expect(game.parentElement?.hidden).toBe(true);
      view.rerender(<SectorGameLayout {...input} />);
      await act(async () => flushRadixFocus());
      expect(player.hidden).toBe(false);
      expect(game.hidden).toBe(false);
      expect(game.id).toBe("tutorial-gameBtn");
    },
  );

  it.each([0, 1, 120])("shows the game-menu notification count (%s)", (count) => {
    const input = { ...props(), gameMenuNotificationCount: count };
    const view = render(<SectorGameLayout {...input} />);
    const label =
      count > 0
        ? `Open game menu (${count} ${count === 1 ? "notification" : "notifications"})`
        : "Open game menu";
    const button = view.getByRole("button", { name: label });
    expect(button.querySelector('span[aria-hidden="true"]')?.textContent ?? null).toBe(
      count > 0 ? (count > 99 ? "99+" : String(count)) : null,
    );
    expect(button.id).toBe("tutorial-gameBtn");
    view.rerender(<SectorGameLayout {...input} gameMenuNotificationCount={0} />);
    expect(view.getByRole("button", { name: "Open game menu" })).toBe(button);
    expect(button.querySelector('span[aria-hidden="true"]')).toBeNull();
  });

  it("uses mobile top-bar menus and the shared configured bottom navigation", () => {
    const input = props();
    input.mobileNavConfig = { left: ["bank"], right: ["itemshop", "items", "tavern"] };
    const view = render(<SectorGameLayout {...input} />);
    expect(view.getByRole("button", { name: "Open player menu" })).toBeTruthy();
    const game = view.getByRole("button", { name: "Open game menu" });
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
    expect(view.queryByRole("button", { name: "Destination compass" })).toBeNull();
    expect(view.getByRole("button", { name: "Activity" })).toBeTruthy();
    expect(view.queryByRole("complementary", { name: "Game menu" })).toBeNull();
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
    fireEvent.click(view.getByRole("button", { name: "Open game menu" }));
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
    isDesktop = true;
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
    const first = wheel.querySelector<HTMLElement>('[data-key="1"] a')!;
    const navigate = vi.spyOn(first, "click").mockImplementation(() => {});
    fireEvent.keyDown(wheel, { key: "1" });
    expect(navigate).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(wheel, { key: "r" });
    expect(wheel.isConnected).toBe(false);
    expect(action).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "1" });
    expect(action).toHaveBeenCalledWith(0);
  });

  it("shares customized shortcuts with the wheel and leaves typing alone", async () => {
    const input = props();
    input.mobileNavConfig = { left: ["bank"], right: ["itemshop", "items", "tavern"] };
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
    expect(wheel.querySelector('a[aria-label="Bank"]')?.getAttribute("href")).toBe(
      "/bank",
    );
    expect(wheel.querySelectorAll("[data-key]")).toHaveLength(8);
    fireEvent.keyDown(document.activeElement!, { key: "r", repeat: true });
    expect(wheel.isConnected).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Menu" }));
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

  it("shows the compass outside a village while keeping Activity reachable", () => {
    const input = props();
    input.location = undefined;
    const view = render(<SectorGameLayout {...input} />);
    expect(view.getByRole("button", { name: "Destination compass" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Activity" })).toBeTruthy();
    expect(view.queryByRole("link", { name: "Village" })).toBeNull();
  });
  it("keeps an open sidebar and its tutorial target through desktop/mobile resizing", async () => {
    const input = { ...props(), rightSideBarOpen: true };
    const view = render(<SectorGameLayout {...input} />);
    expect(view.getByRole("dialog", { name: "Game menu" })).toBeTruthy();
    expect(
      input.rightSideBarRef.current?.querySelector("#tutorial-profile"),
    ).toBeTruthy();
    isDesktop = true;
    view.rerender(<SectorGameLayout {...input} />);
    await act(async () => {
      await flushRadixFocus();
    });
    expect(view.getByRole("dialog", { name: "Game menu" })).toBeTruthy();
    expect(document.querySelectorAll("#tutorial-profile")).toHaveLength(1);
    expect(
      input.rightSideBarRef.current?.querySelector("#tutorial-profile"),
    ).toBeTruthy();
  });
  it("switches between desktop drawers and map controls without stealing focus", async () => {
    isDesktop = true;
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
    const view = render(<Layout {...input} leftSideBarOpen rightSideBarOpen />);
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
      expect(view.getByRole("dialog", { name: "Game menu" })).toBeTruthy();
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
  it("lets desktop map interactions keep the open nonmodal sidebar", async () => {
    isDesktop = true;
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
    expect(view.getByRole("dialog", { name: "Game menu" })).toBeTruthy();
    const surface = view.getByRole("button", { name: "Map surface" });
    fireEvent.pointerDown(surface);
    fireEvent.click(surface);
    expect(input.onRightSideBarOpenChange).not.toHaveBeenCalled();
    expect(
      input.rightSideBarRef.current?.querySelector("#tutorial-profile"),
    ).toBeTruthy();
  });
});
