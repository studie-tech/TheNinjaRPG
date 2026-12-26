import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import * as navigation from "@/hooks/navigation";
import * as clanCache from "@/hooks/useClanCacheUpdate";
import * as AvatarImage from "@/layout/Avatar";
import * as ContentBox from "@/layout/ContentBox";
import { ClanInfo } from "@/layout/clan/ClanInfo";
import { mockUserContextValue } from "../setup/userContext";

type ClanData = ComponentProps<typeof ClanInfo>["clanData"];

const hideoutFaction = (repTreasury: number) =>
  ({
    id: "faction",
    name: "Shadow Syndicate",
    image: "/faction.webp",
    leaderId: "leader",
    coLeader1: null,
    coLeader2: null,
    coLeader3: null,
    points: 10,
    bank: 0,
    repTreasury,
    pvpActivity: 0,
    elderCutoffMonth: null,
    elderCutoffYear: null,
    elderCutoffRank: null,
    elderNominee: null,
    founder: null,
    leader: null,
    village: {
      id: "hideout-v",
      name: "Shadow Hideout",
      type: "HIDEOUT",
      sector: 200,
      wasDowngraded: false,
      strongholdRelocatedAt: null,
      belowMemberMinimumSince: null,
    },
    members: [
      {
        userId: "leader",
        username: "Leader",
        rank: "JONIN",
        level: 40,
        avatar: null,
        anbuId: null,
        isOutlaw: true,
      },
    ],
  }) as unknown as ClanData;

beforeEach(() => {
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent }) => (
      <div>
        {topRightContent}
        {children}
      </div>
    ),
  );
  const mutation = () => ({
    useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    clan: new Proxy({} as Record<string, unknown>, {
      get: () => mutation(),
    }),
  });
  vi.spyOn(clanCache, "useClanCacheUpdate").mockReturnValue({
    prepareClanUpdate: vi.fn(),
    updateClan: vi.fn(),
  } as never);
  vi.spyOn(navigation, "useNavigationRouter").mockImplementation(
    () => ({ push: vi.fn() }) as never,
  );
  vi.spyOn(AvatarImage, "default").mockImplementation((() => null) as never);
  mockUserContextValue(
    () =>
      ({
        data: {
          userId: "leader",
          clanId: "faction",
          role: "USER",
          isOutlaw: true,
          money: 0,
          reputationPoints: 500,
          village: { hexColor: "#000000" },
        },
        updateUser: vi.fn(),
        prepareUserUpdate: vi.fn(),
      }) as never,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("hides reputation treasury deposits for hideouts with zero deposited reputation", () => {
  const view = render(<ClanInfo clanData={hideoutFaction(0)} />);
  expect(view.queryByText(/Faction treasury:/)).toBeNull();
  expect(view.queryByRole("button", { name: "Donate reputation points" })).toBeNull();
});

it("shows reputation treasury deposits for hideouts that already deposited reputation", () => {
  const view = render(<ClanInfo clanData={hideoutFaction(250)} />);
  expect(view.getByText("Faction treasury: 250 reps")).toBeTruthy();
  const button = view.getByRole("button", {
    name: "Donate reputation points",
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(false);
});
