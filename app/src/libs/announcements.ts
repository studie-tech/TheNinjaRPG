import type { NavBarDropdownLink } from "@/libs/menus";

/** Collapse pending feed messages and recruit milestones into one bounded notification. */
export const summarizeAnnouncements = (
  entries: { content: string; expiresAt: Date | null }[],
  unreadRecruitRewards: number,
  now = new Date(),
): NavBarDropdownLink[] => {
  const live = entries.filter((entry) => !entry.expiresAt || entry.expiresAt > now);
  const recruitMessage = unreadRecruitRewards
    ? `Your recruits earned you ${unreadRecruitRewards} rank milestone ${unreadRecruitRewards === 1 ? "reward" : "rewards"}`
    : undefined;
  const single = live[0];
  if (single && live.length === 1 && !recruitMessage)
    return [{ href: "/event", name: single.content, color: "toast" }];
  if (!live.length)
    return recruitMessage
      ? [{ href: "/profile/recruit", name: recruitMessage, color: "toast" }]
      : [];
  return [
    {
      href: "/event",
      name: [
        '<div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-2">',
        `<strong>${live.length} new ${live.length === 1 ? "announcement" : "announcements"}</strong> <a href="/event" class="link-inline whitespace-nowrap">View history</a>`,
        ...(recruitMessage
          ? [
              `<strong>${unreadRecruitRewards} recruit milestone ${unreadRecruitRewards === 1 ? "reward" : "rewards"}</strong> <a href="/profile/recruit" class="link-inline whitespace-nowrap">View recruits</a>`,
            ]
          : []),
        "</div>",
      ].join(" "),
      color: "toast",
    },
  ];
};
