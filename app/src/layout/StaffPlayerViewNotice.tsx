"use client";

import type React from "react";
import Link from "@/layout/Link";
import { isStaffRole } from "@/utils/permissions";
import { usePublicPathname } from "@/utils/routing";
import { useUserDataSelector } from "@/utils/UserContext";

/**
 * Tells staff who play as a regular player what a staff page hides from them, such as the
 * manual's unreleased content, and where to switch back.
 */
export const StaffPlayerViewNotice: React.FC<{ hidden?: string }> = ({
  hidden = "unreleased content is",
}) => {
  const pathname = usePublicPathname();
  const { data: userData } = useUserDataSelector((user) => ({
    role: user.role,
    playsAsPlayer: user.playsAsPlayer,
  }));
  if (
    !userData?.playsAsPlayer ||
    !isStaffRole(userData.role) ||
    pathname === "/manual"
  ) {
    return null;
  }
  return (
    <p role="status" className="bg-muted mb-2 rounded-md border px-3 py-2 text-sm">
      You are playing as a regular player, so {hidden} hidden here. Switch it off under{" "}
      <Link href="/manual#staff-tools" className="font-semibold underline">
        Staff tools
      </Link>{" "}
      to see or edit it.
    </p>
  );
};
