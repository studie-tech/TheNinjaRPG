"use client";

import {
  CircleUserRound,
  LayoutGrid,
  MessageCircle,
  PanelLeftClose,
  PanelRightClose,
  PanelsTopLeft,
} from "lucide-react";
import { memo, Suspense, useEffect, useRef } from "react";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useActivityDock } from "@/hooks/useActivityDock";
import { dismissFullscreenStageOnEscape } from "@/hooks/useFullscreenStage";
import { useSelectGameLayout } from "@/hooks/useGameLayout";
import { useGameLocation } from "@/hooks/useGameMenu";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import Footer from "@/layout/Footer";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import LowerRightHelpBtn from "@/layout/LowerRightHelpBtn";
import { QueueNotice } from "@/layout/QueueNotice";
import { cn } from "@/libs/shadui";
import { isTutorialActive } from "@/libs/tutorialStatus";
import {
  TravelNavigationContext,
  useTravelNavigation,
} from "@/screens/travel/TravelNavigationContext";
import { type GameFrameProps, GameLayout } from "./GameLayout";
import { SectorDock, SectorMenu } from "./SectorDock";
import { SectorPlayerStatus } from "./SectorPlayerStatus";
import { SectorTravelHost } from "./SectorTravelHost";
import { CHAT_BUTTON_LAYER, MobileSidebarStack } from "./shared/LayoutChrome";
import type { GameLayoutRenderProps } from "./shared/layoutTypes";
import {
  keepSheetOpenForClerk,
  SIDEBAR_COLUMNS_SHOWN_QUERY,
} from "./shared/layoutUtils";

import "../../styles/layout-sector.css";

/** Keep the sector behind route-backed screens, with shared player and game controls. */
export function SectorGameLayout(props: GameLayoutRenderProps) {
  const {
    children,
    gameMenuNotificationCount,
    handleRightSidebarClick,
    isCombatPage,
    leftSideBar,
    leftSideBarMainMenu,
    leftSideBarOpen,
    onLeftSideBarOpenChange,
    onRightSideBarOpenChange,
    rightSideBar,
    rightSideBarOpen,
    rightSideBarRef,

    location,

    userData,
  } = props;

  const isDesktop = useMediaQuery(SIDEBAR_COLUMNS_SHOWN_QUERY);
  const canFitBothDrawers = useMediaQuery("(min-width: 1200px)");
  const mainRef = useRef<HTMLElement>(null);
  const { swapSides } = useActivityDock();
  const selectLayout = useSelectGameLayout();
  const isGuidedTutorial = isTutorialActive(userData);
  const travelNavigation = useTravelNavigation(!!location, userData);

  // Keep the game menu (including guided targets) if a resize or lesson opens
  // both drawers without room for a phone-width page between them.
  useEffect(() => {
    if (!canFitBothDrawers && leftSideBarOpen && rightSideBarOpen)
      onLeftSideBarOpenChange(false);
  }, [canFitBothDrawers, leftSideBarOpen, rightSideBarOpen, onLeftSideBarOpenChange]);

  // A drawer opened after the page can own Radix's first Escape behind fullscreen.
  const handleDrawerEscape = (event: KeyboardEvent) =>
    dismissFullscreenStageOnEscape(event, mainRef.current);

  // Switching drawers or opening character shortcuts transfers focus to the new control.
  const handleDrawerCloseFocus = (event: Event) => {
    if (document.activeElement?.closest(".player-status-expand, [data-sector-sidebar]"))
      event.preventDefault();
  };

  // Let Radix dismiss desktop drawers when map controls or Battle focus take over.
  const handleDrawerOutside = (event: Pick<Event, "target" | "preventDefault">) => {
    if (!isDesktop) return keepSheetOpenForClerk(event);
    const isMapControl =
      event.target instanceof Node && travelNavigation.controls?.contains(event.target);
    const isBattleFocus =
      event.target instanceof Element &&
      event.target.closest("[data-battle-focus-dialog]");
    if (!isMapControl && !isBattleFocus) event.preventDefault();
  };

  const warning = props.shownNotifications.find((n) => n.color === "red");
  const playerMenu = (
    <Sheet
      open={leftSideBarOpen}
      onOpenChange={(open) => {
        if (open && !canFitBothDrawers && rightSideBarOpen)
          onRightSideBarOpenChange(false);
        onLeftSideBarOpenChange(open);
      }}
      modal={!isDesktop}
    >
      <SheetTrigger
        className="sector-tool sector-sidebar-toggle"
        hidden={leftSideBarOpen}
        aria-label="Open player menu"
        title="Player menu"
        data-sector-travel-link
      >
        <CircleUserRound aria-hidden="true" />
        <span className="sector-menu-label">Account</span>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="sector-drawer world-glass"
        showCloseButton={false}
        data-sector-sidebar="player"
        data-reading-surface
        onEscapeKeyDown={handleDrawerEscape}
        onCloseAutoFocus={handleDrawerCloseFocus}
        onInteractOutside={handleDrawerOutside}
      >
        <SheetHeader className="sector-drawer-header flex-row items-center space-y-0 text-left">
          <SheetClose className="sector-drawer-close" aria-label="Close player menu">
            <PanelLeftClose aria-hidden="true" />
          </SheetClose>
          <SheetTitle>Player menu</SheetTitle>
        </SheetHeader>
        <MobileSidebarStack
          isCombat={isCombatPage}
          leftSideBar={leftSideBar}
          mainMenu={leftSideBarMainMenu}
        />
        <Footer compact />
      </SheetContent>
    </Sheet>
  );
  const gameMenu = (
    <Sheet
      open={rightSideBarOpen}
      onOpenChange={onRightSideBarOpenChange}
      modal={!isDesktop && !isGuidedTutorial}
    >
      <SheetTrigger
        className="sector-tool sector-sidebar-toggle relative"
        hidden={rightSideBarOpen}
        aria-label={
          gameMenuNotificationCount > 0
            ? `Open game menu (${gameMenuNotificationCount} ${gameMenuNotificationCount === 1 ? "notification" : "notifications"})`
            : "Open game menu"
        }
        title="Game menu"
        id="tutorial-gameBtn"
      >
        <LayoutGrid aria-hidden="true" />
        <span className="sector-menu-label">Menu</span>
        {gameMenuNotificationCount > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] leading-none font-bold text-white shadow-md shadow-black/40"
          >
            {gameMenuNotificationCount > 99 ? "99+" : gameMenuNotificationCount}
          </span>
        )}
      </SheetTrigger>
      <SheetContent
        className="sector-drawer world-glass"
        showCloseButton={false}
        data-sector-sidebar="game"
        onEscapeKeyDown={handleDrawerEscape}
        onCloseAutoFocus={handleDrawerCloseFocus}
        onOpenAutoFocus={(event) => {
          if (!isDesktop || isGuidedTutorial) return;
          const search =
            rightSideBarRef.current?.querySelector<HTMLInputElement>(
              'input[type="search"]',
            );
          if (search) {
            event.preventDefault();
            search.focus();
          }
        }}
        data-reading-surface
        onInteractOutside={(event) => {
          if (!isDesktop && isGuidedTutorial) event.preventDefault();
          else handleDrawerOutside(event);
        }}
      >
        <SheetHeader className="sector-drawer-header flex-row-reverse items-center space-y-0 text-right">
          <SheetClose className="sector-drawer-close" aria-label="Close game menu">
            <PanelRightClose aria-hidden="true" />
          </SheetClose>
          <SheetTitle>Game menu</SheetTitle>
        </SheetHeader>
        <Suspense fallback={<Loader explanation="Loading game menu" />}>
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: Sheet owns keyboard interaction. */}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: delegated navigation dismissal. */}
          <div
            ref={rightSideBarRef}
            onClick={(event) => {
              // Outside combat only links navigate. Account popovers also bubble clicks here.
              if (
                isCombatPage ||
                (event.target instanceof Element && event.target.closest("a[href]"))
              )
                handleRightSidebarClick(event);
            }}
          >
            <SectorMenu
              links={[...(props.systems ?? []), ...props.navbarMenuItems]}
              notifications={props.shownNotifications}
              onSelect={() => onRightSideBarOpenChange(false)}
            >
              {rightSideBar}
              {!isCombatPage && !leftSideBarOpen && leftSideBarMainMenu}
            </SectorMenu>
          </div>
        </Suspense>
      </SheetContent>
    </Sheet>
  );

  return (
    <TravelNavigationContext value={travelNavigation}>
      <div
        className="sector-game sector-game-map"
        data-player-menu-open={leftSideBarOpen || undefined}
        data-game-menu-open={rightSideBarOpen || undefined}
      >
        <a href="#game-content" className="theme-skip-link">
          Skip to game content
        </a>
        <header className="sector-header">
          {userData && (
            <SectorPlayerStatus
              hasLocation={!!location}
              isPlayerMenuOpen={leftSideBarOpen}
              onClosePlayerMenu={() => onLeftSideBarOpenChange(false)}
            />
          )}
          {warning && !isGuidedTutorial && (
            <Link className="world-warning" href={warning.href}>
              {warning.name} ›
            </Link>
          )}
          <div className="world-actions world-glass" data-map-hud data-spotlight-panel>
            {props.navbarMenuItems
              .filter((link) => ["/news", "/guide", "/minigames"].includes(link.href))
              .map((link) => (
                <Link key={link.href} aria-label={link.name} href={link.href}>
                  {link.icon}
                  <span>{link.name}</span>
                  {!!link.notificationCount && (
                    <b className="world-count">{link.notificationCount}</b>
                  )}
                </Link>
              ))}
            {userData && (
              <button
                type="button"
                className="sector-tool"
                aria-label="Switch to Management Centric"
                title="Switch to Management Centric"
                onClick={() => selectLayout("default")}
              >
                <PanelsTopLeft aria-hidden="true" />
                <span>Manage</span>
              </button>
            )}
            <div hidden={leftSideBarOpen}>{playerMenu}</div>
            <div hidden={rightSideBarOpen}>{gameMenu}</div>
          </div>
        </header>
        <QueueNotice className="sector-queue flex-none rounded-none border-x-0" />

        <main ref={mainRef} id="game-content" tabIndex={-1} className="sector-map-main">
          <SectorTravelHost isGuidedTutorial={isGuidedTutorial}>
            {children}
          </SectorTravelHost>
        </main>
        <div
          data-battle-focus-layer
          className={cn(
            "sector-chat-launcher",
            CHAT_BUTTON_LAYER,
            swapSides ? "left-4 md:left-5" : "right-4 md:right-5",
          )}
        >
          <LowerRightHelpBtn className="sector-tool bg-background rounded-full border shadow-md">
            <MessageCircle aria-hidden="true" />
            <span className="sr-only">Chat</span>
          </LowerRightHelpBtn>
        </div>
        {userData && <SectorDock {...props} />}
      </div>
    </TravelNavigationContext>
  );
}

// Keep the shell out of sector query notifications until its village button changes.
const WorldFrame = memo(SectorGameLayout);
function SectorLocation(props: GameLayoutRenderProps) {
  const location = useGameLocation("village");
  return <WorldFrame {...props} location={location} />;
}

/** Load the world frame once the signed-in character is available. */
export const SectorGame = (props: GameFrameProps) => (
  <GameLayout renderer={SectorLocation} {...props} />
);
