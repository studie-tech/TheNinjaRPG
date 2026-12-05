import { expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { summarizeAnnouncements } from "@/libs/announcements";
import { parseHtml } from "@/utils/parse";

const now = new Date("2026-12-04T12:00:00Z");
const entry = (content: string, expiresAt: Date | null = null) => ({
  content,
  expiresAt,
});

it("keeps a single live announcement readable", () => {
  expect(summarizeAnnouncements([entry("Join the battle")], 0, now)).toEqual([
    { href: "/event", name: "Join the battle", color: "toast" },
  ]);
});

it("summarizes a large backlog and recruit milestones in one bounded message", () => {
  const result = summarizeAnnouncements(
    Array.from({ length: 1000 }, () => entry("War result")),
    2,
    now,
  );
  expect(result).toHaveLength(1);
  expect(result[0]?.name).toContain("1000 new announcements");
  expect(result[0]?.name).toContain("2 recruit milestone rewards");
  expect(result[0]?.name.length).toBeLessThan(500);
});

it.each([
  { count: 2, recruits: 0 },
  { count: 1, recruits: 1 },
  { count: 2, recruits: 2 },
])(
  "renders navigation for $count announcements and $recruits recruit rewards",
  ({ count, recruits }) => {
    const [summary] = summarizeAnnouncements(
      Array.from({ length: count }, () => entry("War result")),
      recruits,
      now,
    );
    const markup = renderToStaticMarkup(parseHtml(summary!.name));
    const document = new DOMParser().parseFromString(markup, "text/html");
    expect(
      Array.from(document.querySelectorAll("a"), (link) => ({
        href: link.getAttribute("href"),
        text: link.textContent,
        className: link.className,
      })),
    ).toEqual([
      {
        href: "/event",
        text: "View history",
        className: "link-inline whitespace-nowrap",
      },
      ...(recruits
        ? [
            {
              href: "/profile/recruit",
              text: "View recruits",
              className: "link-inline whitespace-nowrap",
            },
          ]
        : []),
    ]);
    expect(document.querySelectorAll("strong")).toHaveLength(recruits ? 2 : 1);
  },
);

it("does not count expired invitations, including ones expiring at delivery", () => {
  expect(
    summarizeAnnouncements(
      [
        entry("Old invitation", new Date(now.getTime() - 1)),
        entry("Deadline", now),
        entry("Live invitation", new Date(now.getTime() + 1)),
      ],
      0,
      now,
    )[0]?.name,
  ).toBe("Live invitation");
  expect(summarizeAnnouncements([entry("Expired", now)], 0, now)).toEqual([]);
});

it("preserves recruit-only feedback and its destination", () => {
  expect(summarizeAnnouncements([], 1, now)).toEqual([
    {
      href: "/profile/recruit",
      name: "Your recruits earned you 1 rank milestone reward",
      color: "toast",
    },
  ]);
  expect(summarizeAnnouncements([], 0, now)).toEqual([]);
});
