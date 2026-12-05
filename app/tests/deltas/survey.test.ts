import { expect, it } from "bun:test";
import { getSurveyNotifications } from "@/deltas/survey";
import type { NavBarDropdownLink } from "@/libs/menus";

it("retains the alert while more surveys remain and preserves unrelated notifications", () => {
  const notifications: NavBarDropdownLink[] = [
    { href: "/manual/opinions#surveys", name: "Unanswered Surveys", color: "blue" },
    { href: "/manual/polls", name: "Unvoted Polls", color: "blue" },
  ];
  expect(getSurveyNotifications(notifications, true)).toBe(notifications);
  expect(getSurveyNotifications(notifications, false)).toEqual([notifications[1]!]);
});
