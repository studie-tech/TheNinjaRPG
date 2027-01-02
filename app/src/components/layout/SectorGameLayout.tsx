"use client";

import { Bell, MessageCircle, PanelsTopLeft, Settings, X } from "lucide-react";
import { memo, Suspense, useRef } from "react";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useActivityDock } from "@/hooks/useActivityDock";
import { dismissFullscreenStageOnEscape } from "@/hooks/useFullscreenStage";
import { useSelectGameLayout } from "@/hooks/useGameLayout";
import { useGameLocation } from "@/hooks/useGameMenu";
import Link from "@/layout/Link";
import Loader, { WorldLoader } from "@/layout/Loader";
import LowerRightHelpBtn from "@/layout/LowerRightHelpBtn";
import { QueueNotice } from "@/layout/QueueNotice";
import { cn } from "@/libs/shadui";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import { isAwayFromSanctuary } from "@/libs/tutorialWay";
import {
  TravelNavigationContext,
  useTravelNavigation,
} from "@/screens/travel/TravelNavigationContext";
import { useUserDataSelector } from "@/utils/UserContext";
import { type GameFrameProps, GameLayout } from "./GameLayout";
import { SectorDock, SectorMenu } from "./SectorDock";
import { SectorPlayerStatus } from "./SectorPlayerStatus";
import { SectorTravelHost } from "./SectorTravelHost";
import { CHAT_BUTTON_LAYER } from "./shared/LayoutChrome";
import type { GameLayoutRenderProps } from "./shared/layoutTypes";
import { keepSheetOpenForClerk } from "./shared/layoutUtils";
import { WorldShortcutsProvider } from "./WorldShortcuts";

import "../../styles/layout-sector.css";
import "../../styles/world-playfield.css";

/** Keep the sector behind route-backed screens, with shared player and game controls. */
export function SectorGameLayout(props: GameLayoutRenderProps) {
  const {
    children,
    gameMenuNotificationCount,
    leftSideBar,
    signedInIcons,
    leftSideBarOpen,
    onLeftSideBarOpenChange,
    onRightSideBarOpenChange,
    rightSideBar,
    rightSideBarOpen,
    rightSideBarRef,
    location,
    userData,
  } = props;

  const mainRef = useRef<HTMLElement>(null);
  const { swapSides } = useActivityDock();
  const selectLayout = useSelectGameLayout();
  const isGuidedTutorial = isTutorialActive(userData);
  const lesson =
    isGuidedTutorial && userData?.status === "AWAKE"
      ? TUTORIAL_STEPS[userData.tutorialStep]
      : undefined;
  const { data: storyPage } = useUserDataSelector((user) =>
    lesson?.worldVisit && !isAwayFromSanctuary(lesson.page, user.sector)
      ? lesson.worldVisit.page
      : undefined,
  );
  const travelNavigation = useTravelNavigation(!!location, userData);

  const closeAlerts = () => onRightSideBarOpenChange(false);
  const closeSettings = () => onLeftSideBarOpenChange(false);
  const handleEscape = (event: KeyboardEvent) =>
    dismissFullscreenStageOnEscape(event, mainRef.current);
  const community = props.navbarMenuItems.map((link) => (
    <Link
      key={link.href}
      aria-label={link.name}
      href={link.href}
      onClick={closeSettings}
    >
      {link.icon}
      <span>{link.name}</span>
      {!!link.notificationCount && (
        <b className="world-count">{link.notificationCount}</b>
      )}
    </Link>
  ));
  const alertsLabel = gameMenuNotificationCount
    ? `Notifications (${gameMenuNotificationCount})`
    : "Notifications";

  const frame = (
    <TravelNavigationContext value={travelNavigation}>
      <div className="sector-game sector-game-map">
        <a href="#game-content" className="theme-skip-link">
          Skip to game content
        </a>
        <header
          className="sector-header"
          data-guided-tutorial={isGuidedTutorial || undefined}
        >
          {userData && (
            <SectorPlayerStatus
              hasLocation={!!location}
              isPlayerMenuOpen={leftSideBarOpen}
              onClosePlayerMenu={() => onLeftSideBarOpenChange(false)}
            />
          )}
          <div className="world-actions world-glass" data-map-hud data-spotlight-panel>
            {community}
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
            <Popover
              open={rightSideBarOpen}
              onOpenChange={(open) => {
                if (open && leftSideBarOpen) closeSettings();
                onRightSideBarOpenChange(open);
              }}
            >
              <PopoverTrigger
                className="sector-tool"
                aria-label={alertsLabel}
                title="Notifications and search (M)"
                id="tutorial-gameBtn"
              >
                <Bell aria-hidden />
                <span>Alerts</span>
                {gameMenuNotificationCount > 0 && (
                  <b aria-hidden className="world-count">
                    {gameMenuNotificationCount > 99 ? "99+" : gameMenuNotificationCount}
                  </b>
                )}
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={10}
                collisionPadding={8}
                className="sector-drawer world-glass"
                aria-label="Notifications"
                onOpenAutoFocus={(event) => {
                  // Keyboard search opens directly into the field without raising a phone keyboard on a bell tap.
                  if (
                    !isGuidedTutorial &&
                    window.matchMedia?.("(pointer: fine)").matches
                  ) {
                    event.preventDefault();
                    rightSideBarRef.current?.querySelector("input")?.focus();
                  }
                }}
                data-sector-sidebar="game"
                data-reading-surface
                onEscapeKeyDown={handleEscape}
              >
                <PopupHeading title="Notifications" />
                <Suspense fallback={<Loader explanation="Loading notifications" />}>
                  <div ref={rightSideBarRef}>
                    <SectorMenu
                      links={[...(props.systems ?? []), ...props.navbarMenuItems]}
                      notifications={props.shownNotifications}
                      onSelect={closeAlerts}
                    >
                      {rightSideBar}
                    </SectorMenu>
                  </div>
                </Suspense>
              </PopoverContent>
            </Popover>
            <Popover
              open={leftSideBarOpen}
              onOpenChange={(open) => {
                if (open && rightSideBarOpen) closeAlerts();
                onLeftSideBarOpenChange(open);
              }}
            >
              <PopoverTrigger
                className="sector-tool sector-settings"
                aria-label="Settings and account"
                title="Settings and account"
                data-sector-travel-link
              >
                <Settings aria-hidden />
                <span>Settings</span>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={10}
                collisionPadding={8}
                className="sector-drawer world-glass"
                aria-label="Settings and account"
                data-sector-sidebar="player"
                data-reading-surface
                onEscapeKeyDown={handleEscape}
                onInteractOutside={keepSheetOpenForClerk}
              >
                <PopupHeading title="Settings" />
                <div className="world-community">{community}</div>
                {signedInIcons}
                {leftSideBar}
              </PopoverContent>
            </Popover>
          </div>
        </header>
        <QueueNotice className="sector-queue flex-none rounded-none border-x-0" />

        <main ref={mainRef} id="game-content" tabIndex={-1} className="sector-map-main">
          <SectorTravelHost isGuidedTutorial={isGuidedTutorial} storyPage={storyPage}>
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
  return userData ? (
    <WorldShortcutsProvider
      key={userData.userId}
      userId={userData.userId}
      config={props.mobileNavConfig}
    >
      {frame}
    </WorldShortcutsProvider>
  ) : (
    frame
  );
}

function PopupHeading({ title }: { title: string }) {
  return (
    <div className="sector-drawer-header">
      <h2>{title}</h2>
      <PopoverClose
        className="sector-drawer-close"
        aria-label={`Close ${title.toLowerCase()}`}
      >
        <X aria-hidden />
      </PopoverClose>
    </div>
  );
}

// Keep the shell out of sector query notifications until its village button changes.
const WorldFrame = memo(SectorGameLayout);
function SectorLocation(props: GameLayoutRenderProps) {
  const location = useGameLocation("village");
  return <WorldFrame {...props} location={location} />;
}

/** Only mount the travel host and route after the signed-in character is available. */
export const SectorGame = ({
  isLoadingWorld,
  ...props
}: GameFrameProps & { isLoadingWorld?: boolean }) =>
  isLoadingWorld ? (
    <main className="sector-game grid place-items-center">
      <WorldLoader />
    </main>
  ) : (
    <GameLayout renderer={SectorLocation} {...props} />
  );
