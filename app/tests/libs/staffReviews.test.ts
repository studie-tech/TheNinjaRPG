import { expect, it } from "bun:test";
import { buildStaffReviewOverview } from "@/libs/staffReviews";

const staff = [
  { userId: "staff", username: "Staff", role: "MODERATOR" as const, avatar: null },
];
const rating = (
  id: string,
  authorUserId: string,
  positive: boolean,
  date: string,
  hasFeedback = false,
) => ({
  id,
  authorUserId,
  targetUserId: "staff",
  positive,
  createdAt: new Date(date),
  hasFeedback,
});

it("reconstructs daily ratings and counts a changed vote only once", () => {
  const result = buildStaffReviewOverview(
    staff,
    [
      rating("a", "one", true, "2026-12-01T10:00:00Z", true),
      rating("b", "two", false, "2026-12-02T10:00:00Z"),
      rating("c", "one", false, "2026-12-03T10:00:00Z"),
      rating("d", "two", true, "2026-12-05T10:00:00Z", true),
    ],
    4,
    new Date("2026-12-05T12:00:00Z"),
  );
  const row = result.staff[0]!;
  expect(row).toMatchObject({
    total: 2,
    positive: 1,
    negative: 1,
    written: 1,
    approval: 50,
    change: -50,
  });
  expect(row.trend.map((day) => day.approval)).toEqual([50, 0, 0, 50]);
  expect(row.trend.map((day) => day.total)).toEqual([2, 2, 2, 2]);
  expect(JSON.stringify(result)).not.toContain('"authorUserId"');
  expect(JSON.stringify(result)).not.toContain('"votes"');
});

it("does not invent ratings before the first known submission or compare against an empty baseline", () => {
  const row = buildStaffReviewOverview(
    staff,
    [rating("a", "one", false, "2026-12-05T09:00:00Z")],
    3,
    new Date("2026-12-05T12:00:00Z"),
  ).staff[0]!;
  expect(row.trend.map((day) => day.approval)).toEqual([null, null, 0]);
  expect(row.change).toBeNull();
});

it("keeps staff totals independent, ignores future submissions, and leaves inputs untouched", () => {
  const rows = [
    rating("a", "one", true, "2026-12-01T10:00:00Z"),
    { ...rating("b", "one", false, "2026-12-02T10:00:00Z"), targetUserId: "other" },
    rating("c", "one", false, "2026-12-06T10:00:00Z"),
  ];
  const now = new Date("2026-12-05T12:00:00Z");
  const result = buildStaffReviewOverview(
    [...staff, { ...staff[0]!, userId: "other" }],
    rows,
    30,
    now,
  );
  expect(result.staff.map((row) => row.approval)).toEqual([100, 0]);
  expect(now.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  expect(rows).toHaveLength(3);
});
