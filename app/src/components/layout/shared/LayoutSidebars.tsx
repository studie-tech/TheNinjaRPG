"use client";

import { UserButton } from "@clerk/nextjs";
import { SiDiscord, SiGithub } from "@icons-pack/react-simple-icons";
import { useAtomValue } from "jotai";
import { Bell, Bug, Eclipse, Link2 } from "lucide-react";
import dynamic from "next/dynamic";
import type React from "react";
import { Suspense, use, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DISCORD_INVITE_URL,
  GITHUB_ISSUES_URL,
  IMG_LAYOUT_USERBANNER_MIDDLE,
  IMG_LAYOUT_USERSBANNER_BOTTOM,
  IMG_LAYOUT_USERSBANNER_TOP,
  STRONGEST_USERS_COUNT,
  type UserStatus,
} from "@/drizzle/constants";
import { storyPointedIdAtom } from "@/hooks/useStoryGuidance";
import AvatarImage from "@/layout/Avatar";
import { ChunkErrorBoundary } from "@/layout/ChunkErrorBoundary";
import {
  GameSettingsPanel,
  GameSettingsPopover,
  type GameSettingsUser,
} from "@/layout/GameSettings";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import type { MenuBoxProfileProps } from "@/layout/MenuBoxProfile";
import { SideBannerTitle } from "@/layout/SideBannerTitle";
import { type GameLayoutId, getGameLayout } from "@/libs/gameLayouts";
import { getMainNavbarLinks, type NavBarDropdownLink } from "@/libs/menus";
import { cn } from "@/libs/shadui";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { UserWithRelations } from "@/routers/profile";
import { createModuleLoader } from "@/utils/async";
import { useUserDataSelector } from "@/utils/UserContext";
import { CollapsibleNotifications, NotificationList } from "./LayoutNotifications";
import { layoutVariantClasses } from "./layoutVariants";

// On desktop the default layout stacks StrongestUsersBanner under the left sidebar. While
// the account loads, its skeletons hold the height the loaded sidebars take at the default
// font scale (in rem, to follow the font scale), so nothing under them moves when it
// arrives. The right one stops above the location card, which a later query fills in.

const SidebarLoadingSkeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn("pt-6", className)}>
    <Skeleton className="h-6 w-full bg-muted/70" />
    <div className="flex flex-row gap-4 pt-4">
      <Skeleton className="h-16 w-full bg-muted/70" />
      <Skeleton className="h-16 w-full bg-muted/70" />
    </div>
  </div>
);

const RightSidebarLoadingSkeleton: React.FC<{ className?: string }> = ({
  className,
}) => (
  <div className={className}>
    <div className="flex flex-col gap-2 pt-5">
      <Skeleton className="h-6 w-3/4 bg-muted/70" />
      <Skeleton className="h-6 w-4/5 bg-muted/70" />
    </div>
    <div className="flex flex-row gap-2 pt-2">
      <Skeleton className="aspect-square w-full bg-muted/70" />
      <Skeleton className="aspect-square w-full bg-muted/70" />
      <Skeleton className="aspect-square w-full bg-muted/70" />
      <Skeleton className="aspect-square w-full bg-muted/70" />
    </div>
    <Skeleton className="mt-3 h-8 w-full bg-muted/70" />
  </div>
);

const AccountLoadError: React.FC = () => {
  const utils = api.useUtils();
  const [isRetrying, setIsRetrying] = useState(false);
  return (
    <div className="p-2 text-sm">
      <p>We couldn&apos;t load your account.</p>
      <Button
        variant="outline"
        disabled={isRetrying}
        onClick={async () => {
          setIsRetrying(true);
          await utils.profile.getUser.invalidate().finally(() => setIsRetrying(false));
        }}
      >
        {isRetrying ? "Trying again…" : "Try again"}
      </Button>
    </div>
  );
};

export type AccountMenuState = "loading" | "create-character" | "error" | null;

const PARTICIPATE_LINKS = [
  { href: GITHUB_ISSUES_URL, label: "GitHub", Icon: SiGithub },
  { href: DISCORD_INVITE_URL, label: "Discord", Icon: SiDiscord },
];

const MenuBoxCombat = dynamic(() => import("@/layout/MenuBoxCombat"), {
  loading: () => <SidebarLoadingSkeleton />,
});

// Only a loaded character has a profile box; visitors never download it.
const loadMenuBoxProfile = createModuleLoader(() => import("@/layout/MenuBoxProfile"));

/**
 * Start the profile box download with the signed-in frame, so it arrives alongside the
 * account rather than after it and renders without a loading state.
 */
export const preloadSignedInSidebar = () => void loadMenuBoxProfile();

const MenuBoxProfile = ({ presentation }: MenuBoxProfileProps) => {
  const { default: LoadedMenuBoxProfile } = use(loadMenuBoxProfile());
  return <LoadedMenuBoxProfile presentation={presentation} />;
};

interface LayoutLeftSidebarProps {
  variant: GameLayoutId;
  isSignedInLayout: boolean;
  accountState: AccountMenuState;
  userData?: Pick<
    NonNullable<UserWithRelations>,
    "userId" | "username" | "status"
  > | null;
}

export const LayoutLeftSidebar: React.FC<LayoutLeftSidebarProps> = ({
  variant,
  isSignedInLayout,
  accountState,
  userData,
}) => {
  const showPublicContent = shouldShowPublicContent({
    variant,
    isSignedInLayout,
    accountState,
    userData,
  });
  return (
    <div>
      {userData && (
        <>
          {variant !== "sector" && (
            <SideBannerTitle>
              <Link
                href={`/userid/${userData.userId}`}
                className="inline-block flex flex-row hover:text-orange-500"
              >
                {userData.username} <Link2 className="inline-block h-5 w-5" />
              </Link>
            </SideBannerTitle>
          )}
          <ChunkErrorBoundary
            fallback={(retry) => (
              <div className="p-2 text-sm">
                <p>We couldn&apos;t load your profile.</p>
                <Button variant="outline" onClick={retry}>
                  Try again
                </Button>
              </div>
            )}
          >
            <Suspense
              fallback={
                <SidebarLoadingSkeleton
                  className={layoutVariantClasses[variant].leftSidebarReservation}
                />
              }
            >
              <MenuBoxProfile
                presentation={variant === "sector" ? "supplemental" : "full"}
              />
            </Suspense>
          </ChunkErrorBoundary>
        </>
      )}
      {showPublicContent && (
        <>
          <SideBannerTitle>Participate</SideBannerTitle>
          <div className="flex flex-row gap-4 pt-3">
            {PARTICIPATE_LINKS.map(({ href, label, Icon }) => (
              <Link
                key={label}
                href={href}
                aria-label={label}
                className="flex flex-col items-center font-bold hover:opacity-50"
              >
                <Icon
                  size={60}
                  className={cn(
                    "p-2",
                    getGameLayout(variant).frame !== "panel" &&
                      "text-black md:text-white dark:text-white",
                  )}
                />
              </Link>
            ))}
          </div>
        </>
      )}
      {accountState === "loading" && (
        <SidebarLoadingSkeleton
          className={layoutVariantClasses[variant].leftSidebarReservation}
        />
      )}
      {accountState === "error" && <AccountLoadError />}
    </div>
  );
};

interface LayoutRightSidebarContentProps {
  variant: GameLayoutId;
  isSignedInLayout: boolean;
  accountState: AccountMenuState;
  userData?: Pick<
    NonNullable<UserWithRelations>,
    "userId" | "username" | "status" | "tutorialOn" | "tutorialStep"
  > | null;
  onNavigate?: () => void;
  systems: NavBarDropdownLink[];
  notifications?: NavBarDropdownLink[];
  location?: NavBarDropdownLink;
  isCombatPage: boolean;
}

export const LayoutRightSidebarContent: React.FC<LayoutRightSidebarContentProps> = ({
  variant,
  isSignedInLayout,
  accountState,
  userData,
  systems,
  onNavigate,
  notifications,
  location,
  isCombatPage,
}) => {
  const showPublicContent = shouldShowPublicContent({
    variant,
    isSignedInLayout,
    accountState,
    userData,
  });
  const variantClasses = layoutVariantClasses[variant];
  return (
    <>
      {userData && (
        <RightSideBar
          variant={variant}
          notifications={notifications}
          systems={systems}
          onNavigate={onNavigate}
          userData={userData}
          location={location}
          isCombatPage={isCombatPage}
        />
      )}
      {showPublicContent && (
        <>
          <SideBannerTitle>Welcome</SideBannerTitle>
          {isSignedInLayout ? (
            <nav
              aria-label="Explore Seichi"
              className="theme-menu-grid mt-2 grid grid-cols-2 gap-3"
            >
              {getMainNavbarLinks().map((link) => (
                <Button
                  key={link.href}
                  asChild
                  decoration={variantClasses.rightMenuDecoration}
                  className={variantClasses.rightMenuButton}
                >
                  <Link href={link.href}>
                    <span className="grow">{link.name}</span>
                    {link.icon}
                  </Link>
                </Button>
              ))}
            </nav>
          ) : (
            <>
              <p className="hidden px-1 text-orange-100 md:block">
                Free to play in your browser. No download required.
              </p>
              <p className="block px-1 text-foreground md:hidden">
                Free to play in your browser. No download required.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <Button
                  asChild
                  variant="default"
                  size="sm"
                  className="w-full"
                  decoration="gold"
                >
                  <Link href="/signup">Create account</Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link href="/login">Sign in</Link>
                </Button>
              </div>
            </>
          )}
        </>
      )}
      {accountState === "loading" && (
        <RightSidebarLoadingSkeleton
          className={layoutVariantClasses[variant].rightSidebarReservation}
        />
      )}
    </>
  );
};

interface SignedInIconsProps {
  variant: GameLayoutId;
  isSignedIn: boolean;
  userData?: GameSettingsUser | null;
  updateUser: (data: Partial<UserWithRelations>) => Promise<unknown>;
  onEventClick: () => void;
  onThemeToggle?: () => void;
}

/** Shares header controls, arranging them vertically inside a `data-stacked-icons` container. */
export const SignedInIcons: React.FC<SignedInIconsProps> = ({
  variant,
  isSignedIn,
  userData,
  updateUser,
  onEventClick,
  onThemeToggle,
}) => {
  const isSector = variant === "sector";
  const iconClassName = isSector
    ? "sector-account-icon"
    : cn(
        "h-6 w-6 rounded-full p-1 xl:h-7 xl:w-7",
        variant === "default"
          ? "bg-blue-100 text-slate-700 group-hover/icon:bg-blue-300 group-hover/icon:text-black"
          : "bg-slate-700/80 text-orange-50 group-hover/icon:bg-slate-600 group-hover/icon:text-white",
      );

  return (
    <div
      className={
        isSector
          ? "sector-account-actions"
          : "flex flex-row items-center gap-1 in-data-stacked-icons:flex-col in-data-stacked-icons:gap-1.5"
      }
    >
      {isSignedIn && (
        <span
          data-sidebar-keep-open="true"
          data-clerk-element="true"
          className={cn(
            "inline-flex items-center [color-scheme:light]",
            isSector && "sector-account-user",
          )}
        >
          <UserButton
            appearance={{
              elements: {
                rootBox: isSector
                  ? "sector-clerk-root [color-scheme:light]"
                  : "[color-scheme:light]",
                userButtonTrigger: isSector ? "sector-clerk-trigger" : undefined,
                userButtonAvatarBox: isSector ? "sector-clerk-avatar" : undefined,
                userButtonPopoverCard: "[color-scheme:light] [pointer-events:initial]",
                userButtonPopoverMain: "[color-scheme:light]",
              },
            }}
          />
          {isSector && (
            <span className="sector-account-user-label" aria-hidden>
              Account
            </span>
          )}
        </span>
      )}
      <Link
        href="/event"
        onClick={onEventClick}
        aria-label="Event Notifications"
        className={isSector ? "sector-account-action" : SIGNED_IN_ICON_TARGET}
      >
        <Bell className={iconClassName} />
        {isSector && <span>Events</span>}
      </Link>
      <Link
        onClick={isSector ? onEventClick : undefined}
        href="/help"
        id="tutorial-bugs"
        aria-label="Bugs"
        className={isSector ? "sector-account-action" : SIGNED_IN_ICON_TARGET}
      >
        <Bug className={iconClassName} />
        {isSector && <span>Bugs?</span>}
      </Link>
      {!isSector && (
        <GameSettingsPopover
          userData={userData}
          updateUser={updateUser}
          trigger="settings"
        />
      )}
      {getGameLayout(variant).supportsColorMode && (
        <button
          type="button"
          aria-label="Toggle light and dark theme"
          title="Toggle light and dark theme"
          className={isSector ? "sector-account-action" : SIGNED_IN_ICON_TARGET}
          onClick={onThemeToggle}
        >
          <Eclipse
            aria-hidden
            className={cn(
              iconClassName,
              variant === "default" && "bg-yellow-100 dark:bg-blue-100",
            )}
          />
          {isSector && <span>Theme</span>}
        </button>
      )}
      {isSector && (
        <div className="col-span-full min-w-0">
          <GameSettingsPanel
            userData={userData}
            updateUser={updateUser}
            onNavigate={onEventClick}
          />
        </div>
      )}
    </div>
  );
};

interface LayoutMainMenuProps {
  variant: GameLayoutId;
  navbarMenuItems: NavBarDropdownLink[];
  signedInIcons: React.ReactNode;
  onNavigate: () => void;
}

export const LayoutMainMenu: React.FC<LayoutMainMenuProps> = ({
  variant,
  navbarMenuItems,
  signedInIcons,
  onNavigate,
}) => {
  const variantClasses = layoutVariantClasses[variant];

  return (
    <>
      <SideBannerTitle>Main Menu</SideBannerTitle>
      <div className="theme-menu-grid mt-1 grid grid-cols-2 gap-3">
        {navbarMenuItems.map((system) => {
          return (
            <Button
              key={system.href}
              asChild
              decoration={variantClasses.mainMenuDecoration}
              className={variantClasses.mainMenuButton}
            >
              <Link href={system.href} onClick={onNavigate}>
                <span className="grow">{system.name}</span>
                <span>{system.icon}</span>
              </Link>
            </Button>
          );
        })}
        <div className="col-span-2 flex flex-row flex-wrap items-center justify-center">
          {signedInIcons}
        </div>
      </div>
    </>
  );
};

interface RightSideBarProps {
  variant: GameLayoutId;
  systems: NavBarDropdownLink[];
  userData: Pick<
    NonNullable<UserWithRelations>,
    "status" | "tutorialOn" | "tutorialStep"
  >;
  onNavigate?: () => void;
  notifications?: NavBarDropdownLink[];
  location?: NavBarDropdownLink;
  isCombatPage: boolean;
}

const RightSideBar: React.FC<RightSideBarProps> = ({
  variant,
  onNavigate,
  notifications,
  systems,
  userData,
  location,
  isCombatPage,
}) => {
  const inBattle = userData.status === "BATTLE";
  const isWorld = variant === "sector";
  const storyTarget = useAtomValue(storyPointedIdAtom);
  // A guided menu step needs its target in the same popup as the bell the lesson points at.
  const showSystems =
    !isWorld ||
    isTutorialActive(userData) ||
    storyTarget === "tutorial-gameBtn" ||
    systems.some((link) => link.id && link.id === storyTarget);
  const variantClasses = layoutVariantClasses[variant];

  const renderDefaultSidebar = () => (
    <>
      {isWorld ? (
        <div className="grid gap-1" data-spotlight-panel>
          {notifications?.length ? (
            <NotificationList
              layout="mobile"
              notifications={notifications}
              onNavigate={onNavigate}
            />
          ) : (
            <p className="py-4 text-center text-sm">No notifications</p>
          )}
        </div>
      ) : (
        <CollapsibleNotifications notifications={notifications} />
      )}
      {showSystems && (
        <div data-spotlight-panel="">
          {variant !== "sector" && (
            <SideBannerTitle break={notifications && notifications.length > 0}>
              Main Menu
            </SideBannerTitle>
          )}
          <div className="theme-menu-grid mt-1 grid grid-cols-2 gap-3">
            {systems.map((system) => {
              const disabled = system.requireAwake && userData.status !== "AWAKE";
              const reason = disabled
                ? UNAVAILABLE_STATUS_LABELS[userData.status]
                : undefined;
              return (
                <Button
                  key={system.href}
                  asChild
                  decoration={variantClasses.rightMenuDecoration}
                  className={cn(
                    variantClasses.rightMenuButton,
                    disabled
                      ? variantClasses.rightMenuDisabled
                      : variantClasses.rightMenuEnabled,
                  )}
                  count={system.notificationCount}
                >
                  <Link
                    href={system.href}
                    id={system.id}
                    title={reason}
                    onClick={isWorld ? onNavigate : undefined}
                  >
                    <span className="grow">
                      {system.name}
                      {reason && (
                        <span className="block font-normal text-[0.75rem] leading-tight">
                          {reason}
                        </span>
                      )}
                    </span>
                    <span>{system.icon}</span>
                  </Link>
                </Button>
              );
            })}
          </div>
        </div>
      )}
      {variant !== "sector" && location && (
        <div data-spotlight-panel="">
          <SideBannerTitle break>Location Menu</SideBannerTitle>
          <div className={inBattle && location.requireAwake ? "opacity-30" : ""}>
            <Link
              href={inBattle && location.requireAwake ? "/combat" : location.href}
              className="flex flex-row justify-center text-center"
              id={location.id}
            >
              {location.icon}
            </Link>
          </div>
        </div>
      )}
    </>
  );

  if (inBattle && isCombatPage) {
    return (
      <Tabs defaultValue={isWorld ? "menu" : "battle"} className="w-full">
        <TabsContent value="menu">{renderDefaultSidebar()}</TabsContent>
        <TabsContent value="battle">
          <MenuBoxCombat />
        </TabsContent>
        <TabsList className={cn("w-full border-2", isWorld && "order-first")}>
          <TabsTrigger value="menu">{isWorld ? "Alerts" : "Menu"}</TabsTrigger>
          <TabsTrigger value="battle">Battle</TabsTrigger>
        </TabsList>
      </Tabs>
    );
  }

  return renderDefaultSidebar();
};

export const StrongestUsersBanner: React.FC = () => {
  const { data: userData } = useUserDataSelector((user) => ({ status: user.status }));
  const { data: users, isPending } = api.profile.getStrongestUsers.useQuery(undefined, {
    staleTime: 1000 * 60 * 5,
  });

  return (
    <div className="relative top-[-30px]">
      <Image
        className="relative left-0 -z-10 w-[200px] max-w-[200px] select-none lg:w-[260px] lg:max-w-[260px]"
        src={IMG_LAYOUT_USERSBANNER_TOP}
        width={260}
        height={138}
        alt="usersbanner_top"
        loading="lazy"
      ></Image>
      <div
        className="relative left-0 w-[200px] max-w-[200px] bg-contain bg-repeat-y text-orange-100 lg:w-[260px] lg:max-w-[260px]"
        style={{ backgroundImage: `url(${IMG_LAYOUT_USERBANNER_MIDDLE})` }}
      >
        <div className="relative top-[-40px]">
          <div className="relative left-10 w-[140px] max-w-[140px] lg:left-14 lg:w-[178px] lg:max-w-[178px]">
            <Button asChild decoration="gold" className="w-full" animation="pulse">
              <Link href={userData ? "/battlearena#PVP%20Rank" : "/login"}>
                Join Ranked PvP
              </Link>
            </Button>
          </div>
          {users?.map((user, i) => (
            <Link
              href={`/username/${user.username}`}
              key={user.userId}
              className="hover:opacity-50"
            >
              <div
                className={`relative top-2 left-8 flex w-[154px] max-w-[154px] items-center gap-1 py-1 lg:left-10 lg:w-[200px] lg:max-w-[200px] ${i % 2 === 0 ? "bg-pink-900" : ""} bg-opacity-50 text-xs lg:text-base`}
              >
                {/* A fixed rank cell keeps two-digit ranks clear of the avatar. */}
                <p className="w-6 shrink-0 text-right tabular-nums">{i + 1}</p>
                <div className="w-[26px] shrink-0 lg:w-[33px]">
                  <AvatarImage
                    href={user.avatarLight || user.avatar}
                    alt={user.username}
                    size={100}
                  />
                </div>
                <p className="min-w-0 flex-1 truncate">{user.username}</p>
                <p className="shrink-0 pr-1 tabular-nums">{user.rankedLp}</p>
              </div>
            </Link>
          ))}
          {isPending && (
            <div className="flex flex-col items-center gap-1 pb-4">
              {Array.from(
                { length: STRONGEST_USERS_COUNT },
                (_, idx) => `menu-skeleton-${idx}`,
              ).map((key) => (
                <Skeleton
                  key={key}
                  className="h-9 w-[154px] w-full max-w-[154px] bg-muted/70 lg:h-10 lg:w-[200px] lg:max-w-[200px]"
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <Image
        className="relative top-[-10px] left-0 -z-10 w-[200px] max-w-[200px] select-none lg:w-[260px] lg:max-w-[260px]"
        src={IMG_LAYOUT_USERSBANNER_BOTTOM}
        width={260}
        height={138}
        alt="usersbanner_bottom"
        loading="lazy"
      ></Image>
    </div>
  );
};

/** Visitors without a character get the public sidebars on the frames that have them. */
const shouldShowPublicContent = ({
  variant,
  isSignedInLayout,
  accountState,
  userData,
}: Pick<
  LayoutLeftSidebarProps,
  "variant" | "isSignedInLayout" | "accountState" | "userData"
>) =>
  !userData &&
  (accountState === "create-character" ||
    (getGameLayout(variant).publicFrame === "game" && !isSignedInLayout));

/** Why an awake-only menu entry is unavailable, shown on the entry itself. */
const UNAVAILABLE_STATUS_LABELS: Partial<Record<UserStatus, string>> = {
  HOSPITALIZED: "In hospital",
  BATTLE: "In battle",
  ASLEEP: "Asleep",
  TRAVEL: "Travelling",
  QUEUED: "Queued",
};

/** Phone-sized hit area around each header icon; the frames' desktop bars keep it compact. */
const SIGNED_IN_ICON_TARGET =
  "group/icon inline-flex items-center justify-center max-md:min-h-[44px] max-md:min-w-[44px]";
