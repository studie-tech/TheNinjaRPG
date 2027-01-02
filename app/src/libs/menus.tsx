import {
  BookOpenText,
  Bug,
  Database,
  Gamepad2,
  MessagesSquare,
  Newspaper,
} from "lucide-react";
import type { ReactNode } from "react";

export interface NavBarDropdownLink {
  id?: string;
  /** Delivery identity for a consumed announcement, preserved through cache updates. */
  toastId?: string;
  href: string;
  name: string;
  /** Trailing context kept visible when the notification name needs truncation. */
  detail?: string;
  /** Short form of the detail for narrow notification rows. */
  compactDetail?: string;
  requireAwake?: boolean;
  color?: "default" | "red" | "green" | "blue" | "toast" | "hidden";
  icon?: ReactNode;
  group?: string;
  notificationCount?: number;
  /** The plots a farm notice is about, for screens that show them without its words. */
  farmPlots?: { state: "ripe" | "thirsty"; count: number };
  /** If true, notification will be shown even when user is on the same page as href */
  alwaysShow?: boolean;
}

/**
 * Get main navbar links
 */
export const getMainNavbarLinks = (notifications?: NavBarDropdownLink[]) => {
  // Get unread news
  const unreadNews =
    notifications?.find((n) => n.href === "/news")?.notificationCount || 0;

  const links: NavBarDropdownLink[] = [
    {
      id: "tutorial-news",
      href: "/news",
      name: "News",
      icon: <Newspaper className="h-6 w-6" />,
      notificationCount: unreadNews,
    },
    {
      id: "tutorial-manual",
      href: "/guide",
      name: "Guide",
      icon: <BookOpenText className="h-6 w-6" />,
    },
    {
      id: "tutorial-forum",
      href: "/forum",
      name: "Forum",
      icon: <MessagesSquare className="h-6 w-6" />,
    },
    {
      id: "tutorial-data",
      href: "/manual",
      name: "Data",
      icon: <Database className="h-6 w-6" />,
    },
    {
      id: "tutorial-minigames",
      href: "/minigames",
      name: "Arcade",
      icon: <Gamepad2 className="h-6 w-6" />,
    },
  ];
  return links;
};

/** Icon-only bugs entry for the header circles and compact menus. */
export const BUGS_NAV_LINK: NavBarDropdownLink = {
  id: "tutorial-bugs",
  href: "/help",
  name: "Bugs",
  icon: <Bug className="h-6 w-6" />,
};
