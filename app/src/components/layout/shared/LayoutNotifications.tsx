"use client";

import {
  Bell,
  ChevronDown,
  Info,
  type LucideIcon,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useId, useState } from "react";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useLocalStorage } from "@/hooks/localstorage";
import Link from "@/layout/Link";
import type { GameLayoutId } from "@/libs/gameLayouts";
import type { NavBarDropdownLink } from "@/libs/menus";
import { cn } from "@/libs/shadui";
import { groupBy } from "@/utils/grouping";
import {
  layoutVariantClasses,
  PIXEL_MOBILE_HEADER_BUTTON_STYLE,
  PIXEL_MOBILE_HEADER_ICON_STYLE,
} from "./layoutVariants";

const notificationColorMap = {
  default: "bg-slate-600",
  red: "bg-red-600",
  green: "bg-green-600",
  blue: "bg-blue-600",
  toast: "bg-orange-600",
  hidden: "bg-gray-600",
} as const;

const NOTIFICATION_ICONS: Partial<
  Record<keyof typeof notificationColorMap, LucideIcon>
> = { red: ShieldAlert, blue: Info, green: ShieldCheck };

interface NotificationListProps {
  notifications?: NavBarDropdownLink[];
  layout: "desktop" | "mobile";
  /** Called when a row is opened, so an enclosing popover can close over the new page. */
  onNavigate?: () => void;
}

const NotificationList: React.FC<NotificationListProps> = ({
  notifications,
  layout,
  onNavigate,
}) => {
  if (!notifications || notifications.length === 0) return null;

  const grouped = notifications.filter((n) => n.group);
  const ungrouped = notifications.filter((n) => !n.group);
  const groupedByCategory = groupBy(grouped, "group");

  const renderNotification = (
    notification: NavBarDropdownLink,
    key: string,
    isInPopover = false,
  ) => (
    <Link
      key={key}
      href={notification.href}
      id={notification.id}
      aria-label={
        notification.detail
          ? `${notification.name} · ${notification.detail}`
          : undefined
      }
      title={
        notification.detail
          ? `${notification.name} · ${notification.detail}`
          : undefined
      }
      className={layout === "mobile" ? "block w-full" : undefined}
      // The group popover keeps the game menu open; picking a notice still closes it.
      data-sidebar-keep-open={isInPopover ? "false" : undefined}
      onClick={onNavigate}
    >
      <div
        className={cn(
          "flex flex-row items-center rounded-lg border-2 border-slate-800 hover:opacity-70",
          layout === "mobile"
            ? "w-full shrink-0 whitespace-normal px-3 py-2 text-xs"
            : "py-[1px] pl-3 text-xs lg:text-base",
          notificationBg(notification.color),
          notification.detail && "@container/notification min-w-0 pr-2",
          isInPopover && "border border-slate-600 px-3 py-2",
        )}
      >
        <NotificationIcon
          color={notification.color}
          className={cn(
            "mr-1 text-white",
            isInPopover ? "mr-2 h-4 w-4" : "h-5 w-5",
            notification.detail && "shrink-0",
          )}
        />
        <span className={cn("text-white", notification.detail && "min-w-0 truncate")}>
          {notification.name}
        </span>
        {notification.detail && (
          <span className="shrink-0 pl-1 whitespace-nowrap text-white tabular-nums">
            <span aria-hidden="true">{"· "}</span>
            {notification.compactDetail ? (
              // The row width in em keeps the full label proportional to the player's font size.
              <>
                <span className="hidden @min-[15em]/notification:inline">
                  {notification.detail}
                </span>
                <span className="@min-[15em]/notification:hidden">
                  {notification.compactDetail}
                </span>
              </>
            ) : (
              notification.detail
            )}
          </span>
        )}
      </div>
    </Link>
  );

  const ungroupedElements = ungrouped.map((notification, i) =>
    renderNotification(notification, `ungrouped-${i}`),
  );

  const groupedElements = Array.from(groupedByCategory.entries())
    .map(([group, groupNotifications]) => {
      const firstNotification = groupNotifications[0];
      const count = groupNotifications.length;

      if (!firstNotification) return null;

      return (
        <Popover key={`group-${group}`}>
          <PopoverTrigger asChild>
            <button
              type="button"
              // Closing the phone game menu would unmount the popover this opens.
              data-sidebar-keep-open="true"
              className={cn(
                "flex cursor-pointer flex-row items-center rounded-lg border-2 border-slate-800 text-left text-xs text-white hover:opacity-70 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:text-base",
                layout === "mobile"
                  ? "w-full shrink-0 whitespace-normal px-3 py-2"
                  : "py-[1px] pl-3",
                notificationBg(firstNotification.color),
              )}
            >
              <NotificationIcon
                color={firstNotification.color}
                className="mr-1 h-5 w-5"
              />
              {group} ({count})
            </button>
          </PopoverTrigger>
          <PopoverContent
            data-sidebar-keep-open="true"
            collisionPadding={8}
            className="w-96 max-w-[calc(100vw-1rem)] p-0"
          >
            <div className="p-4">
              <h4 className="mb-3 font-semibold text-sm">{group}</h4>
              <div className="flex flex-col gap-1">
                {groupNotifications.map((notification, i) => (
                  <PopoverClose key={`${group}-${i}`} asChild>
                    {renderNotification(notification, `${group}-${i}`, true)}
                  </PopoverClose>
                ))}
              </div>
            </div>
          </PopoverContent>
        </Popover>
      );
    })
    .filter(Boolean);

  const allElements = [...ungroupedElements, ...groupedElements];

  if (layout === "mobile") {
    return <>{allElements}</>;
  }

  return <div className="grid grid-cols-1 gap-[1px]">{allElements}</div>;
};

interface CollapsibleNotificationsProps {
  notifications?: NavBarDropdownLink[];
}

export const CollapsibleNotifications: React.FC<CollapsibleNotificationsProps> = ({
  notifications,
}) => {
  const [isCollapsed, setIsCollapsed] = useLocalStorage(
    "notificationsCollapsed",
    false,
  );
  const listId = useId();

  const hasCritical = notifications?.some((n) => n.color === "red") ?? false;
  const count = notifications?.length ?? 0;

  if (!notifications || notifications.length === 0) return null;

  const badgeClass = hasCritical ? "bg-red-500 text-white" : "bg-slate-500 text-white";

  return (
    <div data-spotlight-panel="">
      <button
        type="button"
        data-sidebar-keep-open="true"
        data-reading-heading
        id={isCollapsed ? "tutorial-open-notifications" : undefined}
        onClick={() => setIsCollapsed(!isCollapsed)}
        className="flex w-full cursor-pointer items-center justify-between px-1 pt-2 text-xl font-bold text-inherit transition-opacity duration-200 hover:opacity-80"
        aria-label={isCollapsed ? `Show ${count} notifications` : "Hide notifications"}
        aria-expanded={!isCollapsed}
        aria-controls={listId}
      >
        <span className="flex items-center gap-2">
          Notifications
          <span
            aria-hidden="true"
            className={cn(
              "flex h-[24px] min-w-[24px] items-center justify-center rounded-full px-2 font-bold text-sm transition-all duration-300",
              badgeClass,
              isCollapsed ? "scale-100 opacity-100" : "scale-75 opacity-0",
            )}
          >
            {count}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "h-5 w-5 transition-transform duration-300",
            isCollapsed ? "rotate-0" : "rotate-180",
          )}
        />
      </button>
      <div
        id={listId}
        className="grid transition-all duration-300 ease-in-out"
        style={{
          gridTemplateRows: isCollapsed ? "0fr" : "1fr",
        }}
      >
        <div className="overflow-hidden" inert={isCollapsed}>
          <NotificationList notifications={notifications} layout="desktop" />
        </div>
      </div>
    </div>
  );
};

interface MobileNotificationsPopoverProps {
  notifications?: NavBarDropdownLink[];
  variant: GameLayoutId;
}

export const MobileNotificationsPopover: React.FC<MobileNotificationsPopoverProps> = ({
  notifications,
  variant,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const count = notifications?.length ?? 0;
  const isPixel = variant === "pixel";
  const hasNotifications = count > 0;

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-sidebar-keep-open="true"
          className={cn("relative", isPixel && PIXEL_MOBILE_HEADER_BUTTON_STYLE)}
          aria-label={`Open notifications (${count})`}
        >
          <Bell
            className={
              isPixel
                ? PIXEL_MOBILE_HEADER_ICON_STYLE
                : cn(layoutVariantClasses[variant].yellowButton)
            }
          />
          {hasNotifications && (
            <span className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-500 px-1 font-bold text-[10px] text-white leading-none shadow-black/40 shadow-md">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={10}
        className={cn(
          "ml-2 w-[min(calc(100vw-1rem),22rem)] p-3 shadow-2xl",
          isPixel
            ? "border-2 border-sky-200/20 bg-slate-950/95 text-slate-50 shadow-black/50 backdrop-blur-md"
            : "border-2 border-border bg-background text-foreground shadow-black/30",
        )}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <p
            className={cn(
              "font-bold text-sm",
              isPixel ? "text-amber-100" : "text-foreground",
            )}
          >
            Notifications
          </p>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 font-bold text-[11px]",
              isPixel
                ? "bg-slate-800 text-slate-200"
                : "bg-primary text-primary-foreground",
            )}
          >
            {count}
          </span>
        </div>
        {hasNotifications ? (
          <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto pr-1">
            <NotificationList
              notifications={notifications}
              layout="mobile"
              onNavigate={() => setIsOpen(false)}
            />
          </div>
        ) : (
          <p className={cn("py-2 text-sm", isPixel && "text-slate-300")}>
            No active notifications.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};

/** Render a status icon only for notification colors that have one. */
const NotificationIcon: React.FC<{
  color: NavBarDropdownLink["color"];
  className: string;
}> = ({ color, className }) => {
  const Icon = color && NOTIFICATION_ICONS[color];
  return Icon ? <Icon className={className} /> : null;
};

/** Resolve the notification badge color, with a neutral background when unspecified. */
const notificationBg = (color: NavBarDropdownLink["color"]) =>
  color ? notificationColorMap[color] : "bg-slate-500";
