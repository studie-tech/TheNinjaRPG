"use client";

import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import { Earth, Eye, EyeOff, LogIn, Menu, MessageCircle, Music } from "lucide-react";
import type React from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  IMG_LAYOUT_MOBILE_TOP,
  IMG_LAYOUT_SCROLLBOTTOM_DECOR,
  IMG_LAYOUT_SIDESCROLL,
  IMG_LAYOUT_SIDETOPBANNER_BOTTOM,
  IMG_LAYOUT_SIDETOPBANNER_CONTENT,
  IMG_LOGO_FULL,
  IMG_LOGO_SHORT,
} from "@/drizzle/constants";
import { useActivityDock } from "@/hooks/useActivityDock";
import { useSelectGameLayout } from "@/hooks/useGameLayout";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import Footer from "@/layout/Footer";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import LowerRightHelpBtn from "@/layout/LowerRightHelpBtn";
import { QueueNotice } from "@/layout/QueueNotice";
import { cn } from "@/libs/shadui";
import { type GameFrameProps, GameLayout } from "./GameLayout";
import { LayoutBackground } from "./shared/LayoutBackground";
import {
  FloatingHelpButton,
  MobileSidebarStack,
  RightSheetBody,
} from "./shared/LayoutChrome";
import { MobileNotificationsPopover } from "./shared/LayoutNotifications";
import { StrongestUsersBanner } from "./shared/LayoutSidebars";
import type { GameLayoutRenderProps } from "./shared/layoutTypes";
import {
  keepGameMenuOpen,
  keepSheetOpenForClerk,
  SIDEBAR_COLUMNS_HIDDEN_QUERY,
  SIDEBAR_COLUMNS_SHOWN_QUERY,
} from "./shared/layoutUtils";
import { MobileGameNav } from "./shared/MobileGameNav";

/** Renders the Classic frame with account and settings controls available when its banner is hidden. */
export const ClassicGameLayout: React.FC<GameLayoutRenderProps> = ({
  children,
  userData,
  isSignedInLayout,
  isCombatPage,
  navbarMenuItems,
  shownNotifications,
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
  lightLayout,
  toggleLightLayout,
  imageset,
  variantClasses,
}) => {
  const { swapSides } = useActivityDock();
  const areSidebarColumnsHidden = useMediaQuery(SIDEBAR_COLUMNS_HIDDEN_QUERY);
  const areSidebarColumnsShown = useMediaQuery(SIDEBAR_COLUMNS_SHOWN_QUERY);
  const navbarMenuItemsLeft = navbarMenuItems.slice(0, 3);
  const navbarMenuItemsRight = navbarMenuItems.slice(3);
  // Signed-in players go straight to their profile; "/" would only forward them there.
  const logoHref = isSignedInLayout ? "/profile" : "/";
  return (
    <div className="absolute top-0 bottom-0 w-full md:relative">
      <FloatingHelpButton
        hasCharacter={!!userData}
        swapSides={swapSides}
        iconClassName={variantClasses.yellowButton}
      />
      <LayoutBackground variant="default" userData={userData} />
      <div className="relative top-0 bottom-0 mr-auto ml-auto w-full max-w-[1280px] md:relative">
        <div
          className="relative top-3 z-2 z-50 flex w-full select-none justify-center"
          data-compact-hide
        >
          {!lightLayout && (
            <Link href={logoHref} data-light-layout-hide>
              <Image
                className="hidden md:block"
                id="tutorial-logo"
                src={IMG_LOGO_FULL}
                width={384}
                height={138}
                alt="logo"
                loading="lazy"
              />
            </Link>
          )}
          <Link
            href={logoHref}
            className="absolute top-0 left-1/2 block min-w-0 -translate-x-1/2 md:hidden"
            aria-label={
              isSignedInLayout ? "The Ninja RPG profile" : "The Ninja RPG home"
            }
          >
            <Image
              className={cn(
                "h-auto w-48 max-w-[48vw] sm:w-66 min-[420px]:w-60",
                // Leaves room for the labelled sign-in pill beside it
                !isSignedInLayout && "max-w-[24vw]",
              )}
              id="tutorial-logo-mobile"
              src={IMG_LOGO_SHORT}
              width={250}
              height={63}
              alt="logo"
              loading="lazy"
            />
          </Link>
          <div className="absolute top-0 right-2 hidden flex-col items-center gap-1 md:flex">
            <button
              type="button"
              aria-label={lightLayout ? "Show Layout" : "Hide Layout"}
              onClick={toggleLightLayout}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-700/70 text-white hover:bg-slate-600"
            >
              {lightLayout ? (
                <Eye className="h-6 w-6" />
              ) : (
                <EyeOff className="h-6 w-6" />
              )}
            </button>
            {/* The banner that holds account, alerts and settings is hidden, so they
                stack down the page edge instead of covering the sidebar heading. */}
            {lightLayout && <div data-stacked-icons>{signedInIcons}</div>}
          </div>
        </div>
        {!lightLayout && (
          <div
            className="relative top-[-10px] left-[50%] z-1 hidden translate-x-[-50%] font-bold text-lg text-orange-100 md:block lg:text-2xl"
            data-compact-hide
            data-light-layout-hide
          >
            <Image
              className="select-none"
              src={imageset.navbar}
              width={1280}
              height={133}
              alt="navbar"
              loading="lazy"
            />
            <div className="absolute top-6 grid w-1/2 grid-cols-3 px-24 lg:px-36">
              {navbarMenuItemsLeft.map((link) => {
                const count = link.notificationCount ?? 0;
                return (
                  <Link
                    key={link.name}
                    className="relative z-10 flex flex-row items-center justify-center gap-1 hover:cursor-pointer hover:text-orange-500"
                    href={link.href}
                  >
                    {link.icon}
                    {link.name}
                    {count > 0 && (
                      <div className="absolute top-0 right-2 z-50 flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-orange-100 text-sm">
                        {count}
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
            <div className="absolute top-6 right-0 grid w-1/2 grid-cols-3 px-24 lg:px-36">
              {navbarMenuItemsRight.map((link) => (
                <Link
                  key={link.name}
                  className="z-10 flex flex-row items-center justify-center gap-1 hover:text-orange-500"
                  href={link.href}
                >
                  {link.icon}
                  {link.name}
                </Link>
              ))}
              {signedInIcons}
            </div>
          </div>
        )}
        <div
          className={cn(
            "absolute top-[47px] left-1/2 z-20 w-[52px] -translate-x-1/2 select-none md:relative md:top-[-120px] md:w-[127px]",
            lightLayout && "md:invisible",
          )}
          data-compact-hide
        >
          {isSignedInLayout && userData ? (
            <WorldLayoutButton src={imageset.handsign} />
          ) : (
            <Image
              className="hidden md:block"
              src={imageset.handsign}
              width={127}
              height={112}
              alt=""
            />
          )}
        </div>
        <div
          className="mt-[70px] h-[15px] w-full shrink-0 bg-fill bg-repeat-x md:hidden"
          data-compact-hide
          style={{ backgroundImage: `url(${IMG_LAYOUT_MOBILE_TOP})` }}
        ></div>
        <div
          className="relative z-10 flex h-full flex-row md:top-[-122px]"
          data-compact-content
          data-sidebar-row
        >
          <div className="relative hidden w-[200px] shrink-0 md:block lg:w-[250px]">
            <div className="relative">
              <Image
                className="absolute left-0 -z-10 select-none"
                data-sidebar-art
                src={IMG_LAYOUT_SIDETOPBANNER_CONTENT}
                width={250}
                height={235}
                style={{ width: "100%", height: "100%" }}
                alt="leftbanner"
                loading="lazy"
              ></Image>
              <div
                className="z-10 pt-4 pr-4 pl-20 text-white"
                data-sidebar-content="start"
              >
                {!areSidebarColumnsHidden && leftSideBar}
              </div>
            </div>
            <Image
              className="relative left-0 select-none"
              data-sidebar-art
              src={IMG_LAYOUT_SIDETOPBANNER_BOTTOM}
              width={250}
              height={68}
              alt="leftbanner"
              loading="lazy"
            ></Image>
            {areSidebarColumnsShown && <StrongestUsersBanner />}
          </div>
          <div className="flex w-full min-w-0 flex-1 flex-col">
            <div className="flex min-h-screen w-full flex-row md:min-h-0">
              <div
                className="hidden w-12 shrink-0 bg-fill bg-repeat-y lg:block"
                style={{ backgroundImage: `url(${IMG_LAYOUT_SIDESCROLL})` }}
              ></div>
              <div
                data-reading-surface
                className="flex min-h-[200px] w-full grow flex-col overflow-x-auto bg-background"
              >
                {/* From md the footer bar below is in flow rather than fixed; one viewport
                    of minimum height keeps it below the fold (see PixelGameLayout.tsx).
                    Phones leave room to scroll content clear of the fixed bottom bar and an
                    open lesson. */}
                <div className="p-3 pb-[calc(7rem+env(safe-area-inset-bottom)+var(--activity-dock-space,0px))] md:min-h-svh md:pb-[calc(0.75rem+var(--activity-dock-space,0px))]">
                  <QueueNotice className="mb-3" />
                  {children}
                </div>
              </div>
              <div
                className="hidden w-12 shrink-0 bg-fill bg-repeat-y lg:block"
                style={{ backgroundImage: `url(${IMG_LAYOUT_SIDESCROLL})` }}
              ></div>
            </div>
            <div
              className="fixed bottom-0 flex h-[calc(5rem+env(safe-area-inset-bottom))] w-full flex-col md:relative md:h-20 md:max-h-28"
              data-compact-hide
            >
              <div className="absolute top-0 right-0 left-[-20px] -z-30 md:right-[-20px]">
                <div className="h-5 bg-linear-to-b from-rose-950 to-rose-800"></div>
                <div className="h-8 bg-rose-800"></div>
                <div className="h-7 bg-linear-to-b from-rose-800 to-rose-950"></div>
                {/* Below the bar, the home-indicator zone keeps the bar's colour. */}
                <div className="h-[env(safe-area-inset-bottom)] bg-rose-950 md:hidden"></div>
              </div>
              <Image
                className="absolute top-[-195px] left-[-120px] -z-20 hidden select-none md:block"
                src={IMG_LAYOUT_SCROLLBOTTOM_DECOR}
                width={143}
                height={272}
                alt="leftbottomdecor"
                loading="lazy"
              ></Image>
              <Image
                className="absolute top-[-195px] right-[-120px] -z-20 hidden scale-x-[-1] select-none md:block"
                src={IMG_LAYOUT_SCROLLBOTTOM_DECOR}
                width={143}
                height={272}
                alt="rightbottomdecor"
                loading="lazy"
              ></Image>
              <div className="absolute top-2 right-0 left-0 hidden text-white md:block">
                <Footer />
              </div>
              {userData ? (
                <MobileGameNav
                  status={userData.status}
                  mobileNavConfig={mobileNavConfig}
                  location={location}
                  yellowButtonClassName={variantClasses.yellowButton}
                  mobileNavbarButtonClassName={variantClasses.mobileNavbarButton}
                  className="absolute top-0 right-0 left-0 h-20 md:hidden"
                />
              ) : (
                <div className="absolute top-4 right-0 left-0 block text-white md:hidden">
                  <Footer />
                </div>
              )}
            </div>
          </div>
          <div className="relative hidden w-[200px] shrink-0 md:block lg:w-[250px]">
            <div className="relative">
              <Image
                className="absolute right-0 -z-10 scale-x-[-1] select-none"
                data-sidebar-art
                src={IMG_LAYOUT_SIDETOPBANNER_CONTENT}
                width={250}
                height={235}
                style={{ width: "100%", height: "100%" }}
                alt="rightbanner"
                loading="lazy"
              ></Image>
              <div className="p-2 pr-20 pl-4 text-white" data-sidebar-content="end">
                {!areSidebarColumnsHidden && rightSideBar}
              </div>
            </div>
            <Image
              className="relative left-0 scale-x-[-1] select-none"
              data-sidebar-art
              src={IMG_LAYOUT_SIDETOPBANNER_BOTTOM}
              width={250}
              height={68}
              alt="leftbanner"
              loading="lazy"
            ></Image>
          </div>
        </div>
        <div
          className="absolute top-4 left-[max(1rem,env(safe-area-inset-left))] z-50 flex items-center gap-2 md:hidden [&_button]:flex [&_button]:min-h-[48px] [&_button]:min-w-[48px] [&_button]:items-center [&_button]:justify-center"
          data-compact-hide
        >
          <Sheet open={leftSideBarOpen} onOpenChange={onLeftSideBarOpenChange}>
            <SheetTrigger className="block" aria-label="Open main menu">
              <Menu className={cn(variantClasses.yellowButton)} />
            </SheetTrigger>
            <SheetContent side="left" onInteractOutside={keepSheetOpenForClerk}>
              <SheetHeader className="text-left">
                <VisuallyHidden.Root>
                  <SheetTitle>Main Menu</SheetTitle>
                </VisuallyHidden.Root>
                <MobileSidebarStack
                  isCombat={isCombatPage}
                  leftSideBar={leftSideBar}
                  mainMenu={leftSideBarMainMenu}
                />
              </SheetHeader>
            </SheetContent>
          </Sheet>
          {isSignedInLayout && !isCombatPage && (
            <MobileNotificationsPopover
              notifications={shownNotifications}
              variant="default"
            />
          )}
        </div>

        <div
          className="absolute top-4 right-[max(1rem,env(safe-area-inset-right))] z-50 flex items-center gap-2 md:hidden [&_button]:flex [&_button]:min-h-[48px] [&_button]:min-w-[48px] [&_button]:items-center [&_button]:justify-center"
          data-compact-hide
        >
          <div className="flex justify-center">
            <LowerRightHelpBtn className="block md:hidden">
              {/* Keyed on the server-known session so a signed-in hard load never
                  flashes the signed-out icons while the character loads. */}
              {isSignedInLayout ? (
                <MessageCircle className={cn(variantClasses.yellowButton)} />
              ) : (
                <Music className={cn(variantClasses.yellowButton)} />
              )}
            </LowerRightHelpBtn>
          </div>
          <Sheet open={rightSideBarOpen} onOpenChange={onRightSideBarOpenChange}>
            {isSignedInLayout ? (
              <SheetTrigger aria-label="Open game menu" id="tutorial-gameBtn">
                <Earth className={cn(variantClasses.yellowButton)} />
              </SheetTrigger>
            ) : (
              <SheetTrigger
                id="tutorial-gameBtn"
                className="gap-1 rounded-full border-2 bg-yellow-500 px-3 font-bold text-base text-orange-950 shadow-black shadow-md transition-colors hover:bg-yellow-300"
              >
                <LogIn aria-hidden="true" className="h-4 w-4" />
                Sign in
              </SheetTrigger>
            )}
            <SheetContent onInteractOutside={keepGameMenuOpen}>
              <VisuallyHidden.Root>
                <SheetTitle>Game Menu</SheetTitle>
              </VisuallyHidden.Root>
              <RightSheetBody
                sidebarRef={rightSideBarRef}
                onClick={handleRightSidebarClick}
              >
                {rightSideBar}
              </RightSheetBody>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </div>
  );
};

/** The hand seal opens the same saved layout as the settings picker. */
const WorldLayoutButton = ({ src }: { src: string }) => {
  const selectLayout = useSelectGameLayout();
  return (
    <button
      type="button"
      data-layout-switch
      aria-label="Switch to World Centric"
      className="group relative block w-full cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 motion-safe:transition-transform motion-safe:hover:scale-105 motion-safe:focus-visible:scale-105 motion-safe:active:scale-95"
      onClick={() => selectLayout("sector")}
    >
      <Image
        className="world-hand-seal w-full group-hover:brightness-125 group-focus-visible:brightness-125"
        src={src}
        width={127}
        height={112}
        alt=""
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-full left-1/2 -translate-x-1/2 rounded-md border border-amber-400/80 bg-amber-950 px-3 py-1 text-sm font-bold whitespace-nowrap text-amber-100 opacity-0 shadow-md group-hover:opacity-100 group-focus-visible:opacity-100 motion-safe:transition-opacity"
      >
        Switch to World Centric
      </span>
    </button>
  );
};

/** The Classic frame around the game, as LayoutSwitcher loads it. */
export const ClassicGame = (props: GameFrameProps) => (
  <GameLayout renderer={ClassicGameLayout} {...props} />
);
