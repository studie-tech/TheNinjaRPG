import type { UserRole } from "@/drizzle/constants";
import { getContentRole } from "@/utils/permissions";
import { usePublicPathname } from "@/utils/routing";
import { useUserDataSelector } from "@/utils/UserContext";

/** Pages where staff do their work; every other page belongs to the game players see. */
const STAFF_PAGES = ["/manual", "/reports", "/support"];

/** Whether shared controls on this route use the account's own staff permissions. */
export const useIsStaffPage = () => {
  const pathname = usePublicPathname();
  return STAFF_PAGES.some(
    (page) => pathname === page || pathname?.startsWith(`${page}/`),
  );
};

/**
 * The role that staff controls in a component shared by staff pages and player pages answer
 * to. Staff who play as a regular player keep their own role on staff pages only. A component
 * that appears on player pages alone reads `getContentRole` instead.
 */
export const useStaffRole = (): UserRole | undefined => {
  const isOnStaffPage = useIsStaffPage();
  const { data: role } = useUserDataSelector((user) =>
    isOnStaffPage ? user.role : getContentRole(user),
  );
  return role;
};
