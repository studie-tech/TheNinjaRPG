"use client";

import { Compass, House } from "lucide-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef } from "react";
import { ActivityDockButton } from "@/layout/ActivityDockButton";
import Link from "@/layout/Link";
import { SleepToggle } from "@/layout/SleepStatus";
import type { NavBarDropdownLink } from "@/libs/menus";
import type { MobileNavConfig } from "@/libs/mobileNavConfig";
import { getExtraShortcut, getNavOptionById } from "@/libs/mobileNavConfig";
import { cn } from "@/libs/shadui";
import type { LayoutUserData } from "./layoutTypes";

interface MobileGameNavProps {
  status?: LayoutUserData["status"];
  mobileNavConfig: MobileNavConfig;
  location?: NavBarDropdownLink;
  yellowButtonClassName: string;
  mobileNavbarButtonClassName: string;
  className?: string;
  /** Sector frames use a destination compass in place of the location link. */
  centerControl?: ReactNode;
  /** Travel hosts reserve the first and fourth left slots for their session controls. */
  travelControls?: { menu: ReactNode; view: ReactNode };
}

/** Render a configured navigation shortcut, omitting unavailable travel destinations and unknown IDs. */
const MobileGameNavButton: React.FC<{
  optionId: string;
  mobileNavbarButtonClassName: string;
  hasTravelCenter: boolean;
}> = ({ optionId, mobileNavbarButtonClassName, hasTravelCenter }) => {
  if (optionId === "travel" && hasTravelCenter) return null;

  const option = getNavOptionById(optionId);
  if (!option) return null;

  const { icon: Icon } = option;
  return (
    <Link
      href={option.href}
      aria-label={option.name}
      className="relative -top-2 flex min-h-[44px] min-w-0 justify-center"
    >
      <Icon className={cn(mobileNavbarButtonClassName, "max-w-full")} />
    </Link>
  );
};

/** Shared mobile shortcuts, Activity and the raised location action. */
export const MobileGameNav: React.FC<MobileGameNavProps> = ({
  status,
  mobileNavConfig,
  location,
  yellowButtonClassName,
  mobileNavbarButtonClassName,
  className,
  centerControl,
  travelControls,
}) => {
  const navRef = useRef<HTMLDivElement>(null);
  useBottomNavInset(navRef);
  const canToggleSleep = status === "AWAKE" || status === "ASLEEP";
  const extra = (
    <div className="min-w-0">
      <MobileGameNavButton
        optionId={getExtraShortcut(mobileNavConfig)}
        hasTravelCenter={!location && !centerControl}
        mobileNavbarButtonClassName={mobileNavbarButtonClassName}
      />
    </div>
  );
  return (
    <div
      ref={navRef}
      data-travel-controls={!!travelControls}
      className={cn(
        // Move the outer shortcut to the right on sector maps to keep the compass centered.
        "grid items-center justify-center pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]",
        // Divide the same left-hand space among four controls so the raised link stays centered.
        travelControls
          ? "grid-cols-9"
          : canToggleSleep
            ? "grid-cols-[repeat(4,minmax(0,3fr))_repeat(4,minmax(0,4fr))]"
            : "grid-cols-7",
        className,
      )}
    >
      {canToggleSleep && (
        <SleepToggle status={status} iconClassName={mobileNavbarButtonClassName} />
      )}
      {travelControls ? travelControls.menu : extra}
      {mobileNavConfig.left.map((optionId) => (
        <div key={optionId} className="min-w-0">
          <MobileGameNavButton
            optionId={optionId}
            hasTravelCenter={!location && !centerControl}
            mobileNavbarButtonClassName={mobileNavbarButtonClassName}
          />
        </div>
      ))}
      <ActivityDockButton
        className="relative -top-2 flex min-h-[44px] min-w-0 justify-center"
        iconClassName={cn(mobileNavbarButtonClassName, "max-w-full")}
      />
      {travelControls?.view}
      <div className="min-w-0" data-nav-center>
        {centerControl ??
          (location ? (
            // The raised button draws the eye, so it gives way to a lesson's lit control.
            <Link
              href="/village"
              aria-label="Village"
              data-spotlight-yields=""
              className="relative -top-8 flex justify-center"
            >
              <div className="rounded-full bg-linear-to-b from-black/5 to-black/50 p-4">
                <House className={cn(yellowButtonClassName)} />
              </div>
            </Link>
          ) : (
            <Link
              href="/travel"
              aria-label="Travel"
              data-spotlight-yields=""
              className="relative -top-8 flex justify-center"
            >
              <div className="rounded-full bg-linear-to-b from-black/5 to-black/50 p-4">
                <Compass className={mobileNavbarButtonClassName} />
              </div>
            </Link>
          ))}
      </div>
      {mobileNavConfig.right.map((optionId) => (
        <div key={optionId} className="min-w-0">
          <MobileGameNavButton
            optionId={optionId}
            hasTravelCenter={!location && !centerControl}
            mobileNavbarButtonClassName={mobileNavbarButtonClassName}
          />
        </div>
      ))}
      {travelControls && extra}
    </div>
  );
};

/** CSS variable holding how far the bottom nav reaches up from the viewport's bottom edge. */
export const BOTTOM_NAV_INSET_VARIABLE = "--game-bottom-nav-h";

/**
 * Publish the nav's footprint, including the safe-area padding and the raised centre button,
 * so fixed overlays (install prompt, tournament notice) can sit just above it. The value is
 * 0 while the layout hides the nav at its own breakpoint or in compact mode.
 */
const useBottomNavInset = (navRef: React.RefObject<HTMLDivElement | null>) => {
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const root = document.documentElement;
    /** Include raised links in the overlay inset, and clear it when the nav is hidden. */
    const measure = () => {
      const rect = nav.getBoundingClientRect();
      if (!rect.height) {
        root.style.setProperty(BOTTOM_NAV_INSET_VARIABLE, "0px");
        root.removeAttribute("data-mobile-activity-nav");
        return;
      }
      const top = Math.min(
        rect.top,
        ...Array.from(
          nav.querySelectorAll("[data-nav-center] a, [data-nav-center] button"),
          (link) => link.getBoundingClientRect().top,
        ),
      );
      const inset = Math.max(0, Math.round(window.innerHeight - top));
      root.style.setProperty(BOTTOM_NAV_INSET_VARIABLE, `${inset}px`);
      root.setAttribute("data-mobile-activity-nav", "true");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      root.style.removeProperty(BOTTOM_NAV_INSET_VARIABLE);
      root.removeAttribute("data-mobile-activity-nav");
    };
  }, [navRef]);
};
