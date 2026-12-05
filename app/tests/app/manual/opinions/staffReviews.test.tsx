import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import * as chart from "@/hooks/useLazyChart";
import * as reviewCache from "@/hooks/useStaffReviewCacheUpdate";
import * as Avatar from "@/layout/Avatar";
import * as ContentBox from "@/layout/ContentBox";
import { ManualOpinionsScreen } from "@/screens/manual/opinions/ManualOpinionsScreen";
import { StaffReviewsScreen } from "@/screens/manual/opinions/StaffReviewsScreen";
import { mockUserContextValue } from "../../../setup/userContext";

const originalEvent = globalThis.Event;
const originalCustomEvent = globalThis.CustomEvent;

const member = {
  userId: "staff",
  username: "DemoModerator",
  level: 50,
  role: "MODERATOR",
  avatar: null,
};
const summary = {
  ...member,
  total: 3,
  positive: 2,
  negative: 1,
  written: 1,
  approval: 200 / 3,
  change: 5,
  latest: new Date(),
  trend: [
    { date: "2026-12-05", positive: 2, negative: 1, total: 3, approval: 200 / 3 },
  ],
};
let overview: {
  data?: unknown;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
};
const refetch = vi.fn();
const ownerQuery = vi.fn((_input: unknown, _options: { enabled: boolean }) => ({
  ...overview,
  refetch,
}));
const mutate = vi.fn();
let ownReviews: { data?: unknown; isPending: boolean; isError: boolean };

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.Event = window.Event;
  globalThis.CustomEvent = window.CustomEvent;
  overview = { isPending: false, isError: false, isFetching: false };
  ownReviews = { data: [], isPending: false, isError: false };
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(Avatar, "default").mockImplementation(() => null);
  vi.spyOn(chart, "useLazyChart").mockReturnValue(false);
  vi.spyOn(reviewCache, "useStaffReviewDeskRefresh").mockReturnValue(refetch as never);
  vi.spyOn(reviewCache, "useStaffReviewCacheUpdate").mockReturnValue({
    prepareReviewUpdate: vi.fn(),
    updateReview: vi.fn(),
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, children, topRightContent }) => (
      <section aria-label={title}>
        {topRightContent}
        {children}
      </section>
    ),
  );
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: {
      getPublicUsers: {
        useQuery: () => ({ data: { data: [member] }, isPending: false }),
      },
    },
    reports: {
      getStaffReviewOverview: { useQuery: ownerQuery },
      getStaffReviewFeedback: {
        useInfiniteQuery: () => ({
          data: {
            pages: [
              {
                data: [
                  {
                    id: "review",
                    positive: true,
                    review: "<script>untrusted</script>",
                    createdAt: new Date("2026-12-05"),
                  },
                ],
              },
            ],
          },
          isPending: false,
        }),
      },
      getUserStaffReviews: { useQuery: () => ownReviews },
      upsertStaffReview: { useMutation: () => ({ mutate, isPending: false }) },
    },
  });
});
afterEach(() => {
  cleanup();
  globalThis.Event = originalEvent;
  globalThis.CustomEvent = originalCustomEvent;
  vi.restoreAllMocks();
});
const signIn = (role: string) =>
  mockUserContextValue({ data: { userId: "viewer", role } });

it("hides owner controls from other staff and disables private requests on direct navigation", () => {
  signIn("CODING-ADMIN");
  const opinions = render(<ManualOpinionsScreen />);
  expect(opinions.queryByRole("link", { name: "Staff reviews" })).toBeNull();
  opinions.unmount();
  overview.data = { staff: [summary] };
  const view = render(<StaffReviewsScreen />);
  expect(ownerQuery.mock.calls[0]?.[1].enabled).toBe(false);
  expect(view.getByRole("alert").textContent).toContain("Only the owner");
  expect(view.queryByText("DemoModerator")).toBeNull();
});

it("links the owner to the desk and shows ratings, trends and escaped feedback", () => {
  signIn("OWNER");
  const opinions = render(<ManualOpinionsScreen />);
  expect(
    opinions.getByRole("link", { name: "Staff reviews" }).getAttribute("href"),
  ).toBe("/manual/opinions/reviews");
  opinions.unmount();
  overview.data = { staff: [summary] };
  const view = render(<StaffReviewsScreen />);
  expect(ownerQuery.mock.calls[0]?.[1].enabled).toBe(true);
  expect(
    view.getByRole("button", { name: "View reviews for DemoModerator" }),
  ).toBeDefined();
  expect(view.getByRole("img", { name: /Staff approval percentage/ })).toBeDefined();
  expect(view.getByText("<script>untrusted</script>")).toBeDefined();
  expect(view.container.querySelector("script")).toBeNull();
});

it("offers recovery after an owner query fails", () => {
  signIn("OWNER");
  overview.isError = true;
  const view = render(<StaffReviewsScreen />);
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  expect(refetch).toHaveBeenCalled();
});

it("asks for a rating before feedback and saves a rating without a comment", async () => {
  signIn("USER");
  const view = render(<ManualOpinionsScreen />);
  fireEvent.click(view.getByRole("button", { name: "Review DemoModerator" }));
  expect(view.queryByRole("textbox")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
  expect(view.getByRole("textbox", { name: "Feedback (optional)" })).toBeDefined();
  fireEvent.click(view.getByRole("button", { name: "Save review" }));
  await waitFor(() =>
    expect(mutate).toHaveBeenCalledWith({
      staffUserId: "staff",
      positive: false,
      review: "",
    }),
  );
});

it("preserves existing feedback when changing a rating and lets the player go back", () => {
  signIn("USER");
  ownReviews.data = [
    { targetUserId: "staff", positive: true, review: "Helpful explanations" },
  ];
  const view = render(<ManualOpinionsScreen />);
  fireEvent.click(view.getByRole("button", { name: "Review DemoModerator" }));
  fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
  expect(
    (view.getByRole("textbox", { name: "Feedback (optional)" }) as HTMLTextAreaElement)
      .value,
  ).toBe("Helpful explanations");
  fireEvent.click(view.getByRole("button", { name: "Change" }));
  expect(view.queryByRole("textbox")).toBeNull();
  expect(
    view
      .getByRole("button", { name: "Needs improvement" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
});
