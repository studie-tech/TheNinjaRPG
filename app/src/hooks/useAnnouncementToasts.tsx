import { useEffect, useRef } from "react";
import { LazyParsedHtml } from "@/layout/LazyParsedHtml";
import type { NavBarDropdownLink } from "@/libs/menus";
import { showMutationToast } from "@/libs/toast";

/** Display consumed announcements once even when profile cache updates copy their entries. */
export const useAnnouncementToasts = (notifications?: NavBarDropdownLink[]) => {
  const shown = useRef(new Set<string>());
  useEffect(() => {
    notifications
      ?.filter((entry) => entry.color === "toast")
      .forEach((entry) => {
        if (entry.toastId) {
          if (shown.current.has(entry.toastId)) return;
          shown.current.add(entry.toastId);
        }
        showMutationToast({
          success: true,
          message: (
            <div>
              <LazyParsedHtml html={entry.name} />
            </div>
          ),
          title: "Notification!",
          id: entry.toastId,
        });
      });
  }, [notifications]);
};
