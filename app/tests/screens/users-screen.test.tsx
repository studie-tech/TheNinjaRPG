import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as select from "@/components/ui/select";
import * as ContentBox from "@/layout/ContentBox";
import * as Table from "@/layout/Table";
import * as UserFiltering from "@/layout/UserFiltering";
import * as pagination from "@/libs/pagination";
import { UsersScreen } from "@/screens/users/UsersScreen";
import { mockUserContextValue } from "../setup/userContext";

const listed = vi.fn().mockReturnValue({ data: undefined, hasNextPage: false });
let choose: (tab: string) => void;
let viewer: { role: string; playsAsPlayer: boolean };

beforeEach(() => {
  listed.mockClear();
  viewer = { role: "OWNER", playsAsPlayer: false };
  mockUserContextValue(() => ({ data: { ...viewer }, isClerkLoaded: true }) as never);
  const idle = { useQuery: () => ({}) };
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: { getPublicUsers: { useInfiniteQuery: listed }, countOnlineUsers: idle },
    pvpRank: { getCurrentTopPlayers: idle },
  });
  vi.spyOn(select, "Select").mockImplementation((({
    value,
    onValueChange,
  }: {
    value: string;
    onValueChange: (tab: string) => void;
  }) => {
    choose = onValueChange;
    return <output>{value}</output>;
  }) as never);
  vi.spyOn(UserFiltering, "useFiltering").mockReturnValue({} as never);
  vi.spyOn(UserFiltering, "getFilter").mockReturnValue({ ip: "1.2.3.4" } as never);
  vi.spyOn(UserFiltering, "default").mockReturnValue(null);
  vi.spyOn(Table, "default").mockReturnValue(null as never);
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => {});
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ subtitle, topRightContent }) => (
      <div>
        <h1>{subtitle}</h1>
        {topRightContent}
      </div>
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("drops the staff tab and address filter once staff play as a regular player", () => {
  const view = render(<UsersScreen />);
  act(() => choose("Dailies"));
  expect(view.getByRole("heading").textContent).toBe("Top Dailies");
  expect(listed.mock.lastCall?.[0]).toMatchObject({
    ip: "1.2.3.4",
    orderBy: "Dailies",
  });
  const staffPage = listed.mock.lastCall?.[1];
  viewer = { ...viewer, playsAsPlayer: true };
  view.rerender(<UsersScreen />);
  expect(view.getByRole("heading").textContent).toBe("Top Online");
  expect(view.getByRole("status").textContent).toBe("Online");
  expect(listed.mock.lastCall?.[0]).toMatchObject({ ip: undefined, orderBy: "Online" });
  const online = listed.mock.lastCall?.[1];
  expect(online.placeholderData("address matches", staffPage)).toBeUndefined();
  expect(online.placeholderData("other players", online)).toBe("other players");
});
