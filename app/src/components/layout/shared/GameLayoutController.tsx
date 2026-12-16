"use client";

import { useSetAtom } from "jotai";
import dynamic from "next/dynamic";
import React, {
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import ReactDOM from "react-dom";
import { useLocalStorage } from "@/hooks/localstorage";
import { useFirstSessionReplay } from "@/hooks/useFirstSessionReplay";
import { FONT_SCALE_STORAGE_KEY } from "@/hooks/useFontScale";
import { useGameMenu } from "@/hooks/useGameMenu";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { usePageActive } from "@/hooks/usePageActive";
import { useRankedQueueCount } from "@/hooks/useRankedQueueCount";
import { useTerritoryWarNotice } from "@/hooks/useTerritoryWarNotice";
import { GlobalAudioProvider } from "@/layout/GlobalAudioProvider";
import { SleepStatus } from "@/layout/SleepStatus";
import { academyQuestIdsAtom } from "@/libs/academyLessons";
import { getGameLayout } from "@/libs/gameLayouts";
import {
  LIGHT_LAYOUT_ATTRIBUTE,
  LIGHT_LAYOUT_STORAGE_KEY,
  persistFontScaleCookie,
  SWAP_SIDEBARS_ATTRIBUTE,
  SWAP_SIDEBARS_STORAGE_KEY,
  toFontScale,
} from "@/libs/layoutPreference";
import { getMainNavbarLinks } from "@/libs/menus";
import {
  DEFAULT_MOBILE_NAV_CONFIG,
  MOBILE_NAV_STORAGE_KEY,
  type MobileNavConfig,
  normalizeMobileNavConfig,
} from "@/libs/mobileNavConfig";
import { usePublicPathname } from "@/utils/routing";
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";
import { getCurrentSeason } from "@/utils/time";
import { useUserDataSelector } from "@/utils/UserContext";
import {
  type AccountMenuState,
  LayoutLeftSidebar,
  LayoutMainMenu,
  LayoutRightSidebarContent,
  preloadSignedInSidebar,
  SignedInIcons,
} from "./LayoutSidebars";
import type { GameLayoutControllerProps, GameLayoutRenderProps } from "./layoutTypes";
import { SIDEBAR_COLUMNS_SHOWN_QUERY, shouldCloseRightSidebar } from "./layoutUtils";
import { getImageSet, layoutVariantClasses } from "./layoutVariants";

// Lessons and quest scenes load once a character exists; visitors only need the welcome page.
const TutorialAssistant = dynamic(() => import("@/layout/TutorialAssistant"));
const ChapterCompleteWatcher = dynamic(() =>
  import("@/layout/ChapterComplete").then((module) => module.ChapterCompleteWatcher),
);
const AcademyLessonsSync = dynamic(() =>
  import("@/layout/AcademyLessonsSync").then((module) => module.AcademyLessonsSync),
);

/** Share navigation, live notifications and sidebar state across layout variants. */
const GameLayoutController: React.FC<GameLayoutControllerProps> = ({
  variant,
  renderer: Renderer,
  initialIsSignedIn = false,
  children,
}) => {
  ReactDOM.prefetchDNS("https://region1.analytics.google.com");
  ReactDOM.prefetchDNS("https://connect.facebook.net");
  ReactDOM.prefetchDNS("https://api.github.com");

  const {
    data: userData,
    notifications,
    isClerkLoaded,
    isSignedIn,
    canReadAccount,
    status: userStatus,
    userId,
    pusher,
    timeDiff,
    updateUser,
  } = useUserDataSelector((user) => ({
    wallpaperOverwrite: user.village?.wallpaperOverwrite,
  }));
  const pathname = usePublicPathname();
  const isPageActive = usePageActive();
  const isDesktop = useMediaQuery(SIDEBAR_COLUMNS_SHOWN_QUERY);
  const keepSidebarsOpen = variant === "sector" && isDesktop;
  const { systems, location } = useGameMenu();
  const [leftSideBarOpen, setLeftSideBarOpen] = useState(false);
  const [rightSideBarOpen, setRightSideBarOpen] = useState(false);
  const rightSideBarRef = React.useRef<HTMLDivElement | null>(null);
  // Opening or closing a sheet mounts or unmounts its whole menu; as a
  // transition, that render does not block the tap's next paint. Links
  // inside a sheet close it directly instead: a close sharing a transition
  // with the navigation it starts would keep the sheet up until the page loads.
  const onLeftSideBarOpenChange = (open: boolean) =>
    startTransition(() => setLeftSideBarOpen(open));
  const onRightSideBarOpenChange = (open: boolean) =>
    startTransition(() => setRightSideBarOpen(open));
  const [lightLayout, setLightLayout] = useLocalStorage<boolean>(
    LIGHT_LAYOUT_STORAGE_KEY,
    false,
  );
  const [isMounted, setIsMounted] = useState(false);

  // The root layout's head script sets this before first paint; keep it in step with a
  // toggle, and restore it before paint after a remount of the shell strips it.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      LIGHT_LAYOUT_ATTRIBUTE,
      lightLayout === true,
    );
  }, [lightLayout]);

  const [swapSidebars] = useLocalStorage<boolean>(SWAP_SIDEBARS_STORAGE_KEY, false);

  // Like the light layout, the head script marks swapped sidebars before first paint and
  // the layout stylesheets place the columns; this applies a change from the settings
  // immediately and restores the attribute after a remount of the shell strips it.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      SWAP_SIDEBARS_ATTRIBUTE,
      swapSidebars === true,
    );
  }, [swapSidebars]);

  const { data: rankedQueueCount = 0 } = useRankedQueueCount(
    !!userId && isPageActive,
    pusher,
  );

  const activeTerritoryWar = useTerritoryWarNotice(
    canReadAccount,
    timeDiff,
    isPageActive,
    pusher,
  );

  useEffect(() => {
    if (keepSidebarsOpen) return;
    // Deep links and notification taps navigate without clicking a sidebar item.
    setLeftSideBarOpen(false);
    setRightSideBarOpen(false);
  }, [pathname, keepSidebarsOpen]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    const keepEditorVisible = () => {
      const field = document.activeElement;
      const isEditing =
        field instanceof HTMLElement &&
        field.matches("input, textarea, [contenteditable='true']");
      // A landscape keyboard can leave less room than the decorative game masthead.
      document.body.classList.toggle(
        "game-keyboard-compact",
        isEditing && viewport.height < 220 && window.innerWidth > window.innerHeight,
      );
      cancelAnimationFrame(frame);
      if (isEditing) {
        frame = requestAnimationFrame(() => field.scrollIntoView({ block: "nearest" }));
      }
    };
    viewport.addEventListener("resize", keepEditorVisible);
    document.addEventListener("focusin", keepEditorVisible);
    document.addEventListener("focusout", keepEditorVisible);
    keepEditorVisible();
    return () => {
      viewport.removeEventListener("resize", keepEditorVisible);
      document.removeEventListener("focusin", keepEditorVisible);
      document.removeEventListener("focusout", keepEditorVisible);
      cancelAnimationFrame(frame);
      document.body.classList.remove("game-keyboard-compact");
    };
  }, []);

  useEffect(() => {
    // The root layout's head script applies the scale from the cookie before first paint,
    // so this is only a recovery path for visitors with a stored preference but no cookie.
    // Restore the cookie for the next request without changing this document after
    // hydration; active changes still apply immediately through useFontScale.
    const savedFontScale = safeLocalStorageGetItem(FONT_SCALE_STORAGE_KEY);
    if (savedFontScale) {
      try {
        const parsed = toFontScale(JSON.parse(savedFontScale) as number);
        if (parsed) {
          persistFontScaleCookie(parsed);
        }
      } catch {
        // Use the default scale if localStorage contains stale data.
      }
    }
    setIsMounted(true);
  }, [variant]);

  const toggleLightLayout = () => {
    setLightLayout(!lightLayout);
  };

  // The head script and applyGameLayout apply the stored theme; a toggle flips both.
  const toggleTheme = () => {
    const dark = !document.documentElement.classList.contains("dark");
    safeLocalStorageSetItem("theme", dark ? "dark" : "light");
    document.documentElement.classList.toggle("dark", dark);
  };

  const navbarMenuItems = useMemo(
    () => getMainNavbarLinks(notifications),
    [notifications],
  );
  // Navigation changes the list only when it enters or leaves a notification's own page.
  const currentNotificationHref = notifications?.some(
    (n) => !n.alwaysShow && n.href === pathname,
  )
    ? pathname
    : undefined;
  const shownNotifications = useMemo(() => {
    const base =
      notifications?.filter(
        (n) =>
          n.color !== "toast" &&
          n.color !== "hidden" &&
          (n.alwaysShow || n.href !== currentNotificationHref),
      ) ?? [];
    if (activeTerritoryWar) {
      base.push({
        href: "/territory-war",
        name: "Territory War",
        detail: `Sector ${activeTerritoryWar.sector}`,
        compactDetail: `S${activeTerritoryWar.sector}`,
        color: "blue",
        alwaysShow: true,
      });
    }
    if (!userId || rankedQueueCount <= 0) return base;
    return [
      ...base,
      {
        href: "/battlearena#PVP%20Rank",
        name:
          rankedQueueCount === 1
            ? "1 player in ranked queue"
            : `${rankedQueueCount} players in ranked queue`,
        color: "blue" as const,
        alwaysShow: true,
      },
    ];
  }, [
    notifications,
    currentNotificationHref,
    rankedQueueCount,
    userId,
    activeTerritoryWar,
  ]);
  // Hidden notices feed link badges; count them once, excluding the player menu.
  // Tavern unread activity is client-owned rather than part of profile notifications.
  const gameMenuNotificationCount =
    shownNotifications.reduce(
      (count, notice) => count + Math.max(1, notice.notificationCount ?? 0),
      0,
    ) +
    (notifications?.reduce(
      (count, notice) =>
        notice.color === "hidden" &&
        !navbarMenuItems.some((link) => link.href === notice.href)
          ? count + (notice.notificationCount ?? 0)
          : count,
      0,
    ) ?? 0) +
    (systems.find((link) => link.href === "/tavern")?.notificationCount ?? 0);
  const isSignedInLayout = isClerkLoaded ? isSignedIn : initialIsSignedIn;
  useEffect(() => {
    if (isSignedInLayout) preloadSignedInSidebar();
  }, [isSignedInLayout]);
  let accountState: AccountMenuState = null;
  if (isSignedInLayout && !userData) {
    if (!isClerkLoaded || userStatus === "pending") accountState = "loading";
    else if (userStatus === "error") accountState = "error";
    else if (userId && userStatus === "success") accountState = "create-character";
  }
  const isCombatPage = pathname === "/combat";
  const season = getCurrentSeason();
  const wallpaperOverwrite = userData?.wallpaperOverwrite;
  const imageset = useMemo(
    () => getImageSet(wallpaperOverwrite, season),
    [wallpaperOverwrite, season],
  );
  const variantClasses = layoutVariantClasses[variant];

  const [rawMobileNavConfig] = useLocalStorage<MobileNavConfig>(
    MOBILE_NAV_STORAGE_KEY,
    DEFAULT_MOBILE_NAV_CONFIG,
  );
  const mobileNavConfig = normalizeMobileNavConfig(rawMobileNavConfig);

  // Only presentation values flow into the shell; position stays in the location menu.
  const { data: layoutUser } = useUserDataSelector((user) => ({
    userId: user.userId,
    username: user.username,
    status: user.status,
    rank: user.rank,
    village: user.village,
    tutorialOn: user.tutorialOn,
    tutorialStep: user.tutorialStep,
    musicOn: user.musicOn,
    buttonSfxOn: user.buttonSfxOn,
    sfxOn: user.sfxOn,
    isOutlaw: user.isOutlaw,
    bloodlineId: user.bloodlineId,
  }));
  useFirstSessionReplay(layoutUser);

  const isGenin = layoutUser?.rank === "GENIN";
  const setAcademyQuestIds = useSetAtom(academyQuestIdsAtom);

  // Hold Academy ready guidance pending before `layoutUser` resolves and while the
  // dynamic sync chunk loads for Genin; reset on unmount so isolated views fail open.
  useLayoutEffect(() => {
    setAcademyQuestIds((current) => (current === undefined ? null : current));
    return () => setAcademyQuestIds(undefined);
  }, [setAcademyQuestIds]);

  // Clear synced IDs back to pending when the player leaves Genin so a rank change
  // neither leaks stale lessons nor churns through fail-open `undefined`.
  useLayoutEffect(() => {
    if (!isGenin) setAcademyQuestIds(null);
  }, [isGenin, setAcademyQuestIds]);

  const closeLeftSidebarOnNavigate = () => {
    if (!keepSidebarsOpen) setLeftSideBarOpen(false);
  };

  const signedInIcons = (
    <SignedInIcons
      variant={variant}
      isSignedIn={isClerkLoaded && isSignedIn}
      userData={layoutUser}
      updateUser={updateUser}
      onEventClick={closeLeftSidebarOnNavigate}
      onThemeToggle={toggleTheme}
    />
  );

  const leftSideBar = (
    <LayoutLeftSidebar
      variant={variant}
      isSignedInLayout={isSignedInLayout}
      accountState={accountState}
      userData={layoutUser}
    />
  );

  const rightSideBar = (
    <LayoutRightSidebarContent
      variant={variant}
      isSignedInLayout={isSignedInLayout}
      accountState={accountState}
      userData={layoutUser}
      systems={systems}
      notifications={shownNotifications}
      location={location}
      isCombatPage={isCombatPage}
    />
  );

  const leftSideBarMainMenu = (
    <LayoutMainMenu
      variant={variant}
      navbarMenuItems={navbarMenuItems}
      signedInIcons={signedInIcons}
      onNavigate={closeLeftSidebarOnNavigate}
    />
  );

  const handleRightSidebarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!keepSidebarsOpen && shouldCloseRightSidebar(e.target as HTMLElement)) {
      setRightSideBarOpen(false);
    }
  };

  const renderProps: GameLayoutRenderProps = {
    children: (
      <>
        {variant !== "sector" &&
          pathname !== "/home" &&
          (layoutUser?.status === "AWAKE" || layoutUser?.status === "ASLEEP") && (
            <div
              className={
                getGameLayout(variant).frame === "panel"
                  ? "px-2 min-[1100px]:hidden"
                  : "px-2 md:hidden"
              }
            >
              <SleepStatus
                status={layoutUser.status}
                linkHome={layoutUser.status === "ASLEEP" || !!location}
              />
            </div>
          )}
        {children}
      </>
    ),
    variant,
    userData: layoutUser,
    isSignedInLayout,
    isCombatPage,
    navbarMenuItems,
    shownNotifications,
    gameMenuNotificationCount,
    location,
    leftSideBarOpen,
    onLeftSideBarOpenChange,
    rightSideBarOpen,
    onRightSideBarOpenChange,
    rightSideBarRef,
    mobileNavConfig,
    signedInIcons,
    leftSideBar,
    rightSideBar,
    leftSideBarMainMenu,
    handleRightSidebarClick,
    lightLayout: isMounted ? lightLayout : false,
    toggleLightLayout,
    imageset,
    variantClasses,
  };

  return (
    <GlobalAudioProvider userData={layoutUser}>
      {isGenin && <AcademyLessonsSync />}
      {layoutUser && <ChapterCompleteWatcher />}
      {layoutUser && (
        <TutorialAssistant
          sidebarBreakpoint={getGameLayout(variant).sidebarBreakpoint}
          rightSideBarOpen={rightSideBarOpen}
          setRightSideBarOpen={setRightSideBarOpen}
          rightSideBarRef={rightSideBarRef}
        />
      )}
      <Renderer {...renderProps} />
    </GlobalAudioProvider>
  );
};

export default GameLayoutController;
