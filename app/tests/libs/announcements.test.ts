import { expect, it } from "bun:test";
import { summarizeAnnouncements } from "@/libs/announcements";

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
  expect(result[0]?.name).toContain("2 rank milestone rewards");
  expect(result[0]?.name).toContain("[View announcement history](/event)");
  expect(result[0]?.name.length).toBeLessThan(250);
});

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
