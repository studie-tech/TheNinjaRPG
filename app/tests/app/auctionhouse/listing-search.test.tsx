import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as client from "@/app/_trpc/client";
import * as pagination from "@/libs/pagination";
import { AuctionListing } from "@/screens/auctionhouse/Listings";
import { mockUserContextValue } from "../../setup/userContext";

const listed = vi.fn();

beforeEach(() => {
  listed.mockClear();
  listed.mockReturnValue({ data: { pages: [] }, isLoading: false, hasNextPage: false });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  mockUserContextValue({
    data: { userId: "viewer", playsAsPlayer: false },
    timeDiff: 0,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    auction: {
      getAuctionListings: { useInfiniteQuery: listed },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("names the item search after the browsed listings", () => {
  const placeholders = (["AUCTION", "DIRECT", "MINE", "MY_BIDS"] as const).map(
    (browseTab) => {
      render(
        <AppRouterContext.Provider value={{} as never}>
          <AuctionListing browseTab={browseTab} selectedStatus="ACTIVE" />
        </AppRouterContext.Provider>,
      );
      const input = screen.getAllByRole("textbox")[0]?.getAttribute("placeholder");
      cleanup();
      return input;
    },
  );
  expect(placeholders).toEqual([
    "Search by item name…",
    "Search by item name…",
    "Search your listings by item…",
    "Search by item name…",
  ]);
});

it("only blames the filters for an empty result when a filter is set", () => {
  const headlines = (["AUCTION", "MINE", "MY_BIDS"] as const).map((browseTab) => {
    render(
      <AppRouterContext.Provider value={{} as never}>
        <AuctionListing browseTab={browseTab} selectedStatus="ACTIVE" />
      </AppRouterContext.Provider>,
    );
    const headline = screen.getAllByText(/^(No lots|You have no)/)[0]?.textContent;
    cleanup();
    return headline;
  });
  expect(headlines).toEqual([
    "No lots yet",
    "You have no listings",
    "You have no bids",
  ]);
});

it("retains lots between searches only for the same player view, tab and status", () => {
  const page = () => (
    <AppRouterContext.Provider value={{} as never}>
      <AuctionListing browseTab="DIRECT" selectedStatus="ACTIVE" />
    </AppRouterContext.Provider>
  );
  const view = render(page());
  const staff = listed.mock.lastCall?.[1];
  const previous = (listingType = "DIRECT", status = "ACTIVE") => ({
    meta: staff.meta,
    queryKey: [[], { input: { listingType, status, itemName: "Ore" } }],
  });
  expect(staff.placeholderData("lot", previous())).toBe("lot");
  expect(staff.placeholderData("lot", previous("AUCTION"))).toBeUndefined();
  expect(staff.placeholderData("lot", previous("DIRECT", "SOLD"))).toBeUndefined();

  mockUserContextValue({ data: { userId: "viewer", playsAsPlayer: true } });
  view.rerender(page());
  expect(listed.mock.lastCall?.[1].placeholderData("lot", previous())).toBeUndefined();
});
