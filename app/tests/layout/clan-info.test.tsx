import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import * as SelectModule from "@/components/ui/select";
import * as localstorage from "@/hooks/localstorage";
import * as navigation from "@/hooks/navigation";
import * as clanCache from "@/hooks/useClanCacheUpdate";
import * as AvatarImage from "@/layout/Avatar";
import { ClanProfile } from "@/layout/Clan";
import * as ContentBox from "@/layout/ContentBox";
import { ClanInfo } from "@/layout/clan/ClanInfo";
import * as relocation from "@/layout/clan/StrongholdRelocation";
import * as Modal from "@/layout/Modal";
import * as intro from "@/layout/SystemIntroBanner";
import { ClansScreen } from "@/screens/clanhall/ClansScreen";
import * as userContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { testRouter } from "../setup/router";
import { mockUserContextValue } from "../setup/userContext";

type ClanData = ComponentProps<typeof ClanInfo>["clanData"];

const nominateElder = vi.fn();
const member = (
  userId: string,
  username: string,
  rank: string,
  anbuId: string | null = null,
) => ({
  userId,
  username,
  rank,
  level: 40,
  avatar: null,
  anbuId,
  isOutlaw: false,
});
const clan = (overrides: Partial<Record<string, unknown>> = {}) =>
  ({
    id: "clan",
    name: "Leaf Clan",
    image: "/clan.webp",
    leaderId: "leader",
    coLeader1: null,
    coLeader2: null,
    coLeader3: null,
    points: 10,
    bank: 0,
    repTreasury: 0,
    pvpActivity: 0,
    elderCutoffMonth: 11,
    elderCutoffYear: 2026,
    elderCutoffRank: 2,
    elderNominee: null,
    founder: null,
    leader: null,
    village: {
      id: "v",
      name: "Konoha",
      type: "VILLAGE",
      sector: 1,
      wasDowngraded: false,
      belowMemberMinimumSince: null,
    },
    members: [
      member("leader", "Leader", "JONIN"),
      member("jonin", "Jonin", "JONIN"),
      member("anbu", "Anbu", "JONIN", "squad"),
      member("genin", "Genin", "GENIN"),
    ],
    ...overrides,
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
  nominateElder.mockClear();
  const mutation = (mutate = vi.fn()) => ({
    useMutation: () => ({ mutate, mutateAsync: vi.fn(), isPending: false }),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    clan: new Proxy(
      { nominateElder: mutation(nominateElder) } as Record<string, unknown>,
      {
        get: (target, key: string) => target[key] ?? mutation(),
      },
    ),
  });
  vi.spyOn(clanCache, "useClanCacheUpdate").mockReturnValue({
    prepareClanUpdate: vi.fn(),
    updateClan: vi.fn(),
  } as never);
  vi.spyOn(navigation, "useNavigationRouter").mockImplementation(
    () => ({ push: vi.fn() }) as never,
  );
  vi.spyOn(AvatarImage, "default").mockImplementation((() => null) as never);
  vi.spyOn(SelectModule, "Select").mockImplementation((({
    value,
    onValueChange,
    disabled,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    disabled?: boolean;
  }) => (
    <input
      aria-label="Nominee"
      value={value}
      disabled={disabled}
      onChange={(event) => onValueChange(event.target.value)}
    />
  )) as never);
  mockUserContextValue(
    () =>
      ({
        data: {
          userId: "leader",
          clanId: "clan",
          role: "USER",
          isOutlaw: false,
          money: 0,
          reputationPoints: 0,
          village: null,
        },
        updateUser: vi.fn(),
        prepareUserUpdate: vi.fn(),
      }) as never,
  );
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  setSystemTime();
  vi.restoreAllMocks();
});

it("discards the leadership confirmation when staff access goes away", () => {
  installBrowserGlobals();
  const data = {
    userId: "visitor",
    clanId: null,
    money: 0,
    reputationPoints: 0,
    role: "OWNER",
    playsAsPlayer: false,
  };
  mockUserContextValue({ data });
  const clanData = clan();
  const view = render(<ClanInfo clanData={clanData} />);
  const trigger = { name: "Take leadership of Leaf Clan" };
  fireEvent.click(view.getByRole("button", trigger));
  expect(view.getByRole("dialog")).toBeTruthy();
  for (const playsAsPlayer of [true, false]) {
    data.playsAsPlayer = playsAsPlayer;
    view.rerender(<ClanInfo clanData={clanData} />);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(!!view.queryByRole("button", trigger)).toBe(!playsAsPlayer);
  }
});

const section = (view: ReturnType<typeof render>) =>
  view.getByText("Village Elder Nomination").closest("div.rounded-lg") as HTMLElement;

it.each([true, false])(
  "applies World War membership controls to factions only (outlaw %s)",
  (isOutlaw) => {
    const village = { ...clan().village, type: isOutlaw ? "STRONGHOLD" : "VILLAGE" };
    const group = clan({ village });
    const user = {
      userId: "applicant",
      clanId: null as string | null,
      rank: "JONIN",
      role: "USER",
      money: 0,
      villagePrestige: 0,
      isOutlaw,
      village,
      activeWorldWarId: "world",
    };
    mockUserContextValue({ data: user });
    vi.spyOn(userContext, "useRequireInVillage").mockReturnValue({
      userData: user,
      access: true,
    } as never);
    vi.spyOn(intro, "SystemIntroBanner").mockReturnValue(null);
    vi.spyOn(localstorage, "useLocalStorage").mockReturnValue([
      "requests",
      vi.fn(),
    ] as never);
    const request = {
      senderId: "applicant",
      receiverId: "leader",
      sender: { username: "Applicant", level: 50, rank: "JONIN" },
      receiver: { username: "Leader", level: 50, rank: "JONIN" },
      type: "CLAN",
      status: "PENDING",
      createdAt: new Date(),
    };
    const requests: (typeof request)[] = [];
    Object.assign(client.api.clan, {
      getAll: { useQuery: () => ({ data: [] }) },
      get: { useQuery: () => ({ data: group }) },
      getRequests: { useQuery: () => ({ data: requests }) },
    });
    const view = render(<ClansScreen />);
    const disabled = (name: string) =>
      view.getByRole("button", { name }).hasAttribute("disabled");
    expect(view.queryByRole("button", { name: "Create" }) === null).toBe(isOutlaw);
    const profile = () => (
      <AppRouterContext.Provider value={testRouter("clan")}>
        <ClanProfile clanId="clan" />
      </AppRouterContext.Provider>
    );
    view.rerender(profile());
    expect(disabled("Send Request")).toBe(isOutlaw);
    requests.push(request);
    view.rerender(profile());
    expect(disabled("Cancel")).toBe(false);
    user.clanId = group.id;
    user.userId = group.leaderId;
    view.rerender(profile());
    expect(disabled("Accept")).toBe(isOutlaw);
    expect(disabled("Reject")).toBe(false);
    expect(
      view.queryByRole("button", { name: /^Leave (clan|faction)$/ }) === null,
    ).toBe(isOutlaw);
    expect(view.queryByRole("button", { name: "Resign as leader" }) === null).toBe(
      isOutlaw,
    );
    expect(
      view.queryByRole("button", { name: "Clear all delegated leadership roles" }) ===
        null,
    ).toBe(isOutlaw);
    expect(view.queryByRole("button", { name: "Relocate Stronghold" })).toBeNull();
  },
);

it.each(["Leave faction", "Resign as leader", "Relocate Stronghold"])(
  "keeps %s closed after a World War ends",
  (name) => {
    const village = { ...clan().village, type: "STRONGHOLD" };
    const group = clan({ village });
    const user = {
      userId: group.leaderId,
      clanId: group.id,
      money: 0,
      isOutlaw: true,
      village,
      activeWorldWarId: undefined as string | undefined,
    };
    mockUserContextValue({ data: user });
    vi.spyOn(Modal, "default").mockImplementation(({ isOpen }) =>
      isOpen ? <div role="dialog" /> : null,
    );
    vi.spyOn(relocation, "StrongholdRelocation").mockReturnValue(<div role="dialog" />);
    const info = () => <ClanInfo clanData={group} />;
    const view = render(info());
    fireEvent.click(view.getByRole("button", { name }));
    expect(view.getByRole("dialog")).toBeTruthy();
    user.activeWorldWarId = "world";
    view.rerender(info());
    expect(view.queryByRole("dialog")).toBeNull();
    user.activeWorldWarId = undefined;
    view.rerender(info());
    expect(view.getByRole("button", { name })).toBeTruthy();
    expect(view.queryByRole("dialog")).toBeNull();
  },
);

it("lets an eligible leader nominate inside the window", () => {
  setSystemTime(new Date("2026-11-26T12:00:00Z"));
  const view = render(
    <ClanInfo
      clanData={clan({ elderNominee: { userId: "jonin", username: "Jonin" } })}
    />,
  );
  const box = within(section(view));
  expect(box.getByText(/ranked #2 in activity points/)).toBeTruthy();
  expect(box.queryByText(/Nomination window is closed/)).toBeNull();
  expect(box.getByText("Jonin").tagName).toBe("SPAN");
  const select = box.getByRole("textbox", { name: "Nominee" }) as HTMLInputElement;
  expect(select.value).toBe("jonin");
  expect(select.disabled).toBe(false);
  fireEvent.change(select, { target: { value: "leader" } });
  fireEvent.click(box.getByRole("button", { name: "Nominate" }));
  expect(nominateElder).toHaveBeenCalledWith({ clanId: "clan", nomineeId: "leader" });
});

it("explains a closed window and an ineligible clan", () => {
  setSystemTime(new Date("2026-11-10T12:00:00Z"));
  const closed = render(<ClanInfo clanData={clan()} />);
  expect(within(section(closed)).getByText(/Nomination window is closed/)).toBeTruthy();
  expect(
    (
      within(section(closed)).getByRole("textbox", {
        name: "Nominee",
      }) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      within(section(closed)).getByRole("button", {
        name: "Nominate",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  cleanup();
  setSystemTime(new Date("2026-11-26T12:00:00Z"));
  const ineligible = render(<ClanInfo clanData={clan({ elderCutoffMonth: 10 })} />);
  expect(
    within(section(ineligible)).getByText(
      /not eligible for elder nomination this month/,
    ),
  ).toBeTruthy();
});

it.each([0, 250])(
  "shows only the Ryo bank for a hideout with %i reputation in its treasury",
  (repTreasury) => {
    setSystemTime(new Date("2026-11-26T12:00:00Z"));
    mockUserContextValue(
      () =>
        ({
          data: {
            userId: "leader",
            clanId: "clan",
            role: "USER",
            isOutlaw: true,
            money: 100,
            reputationPoints: 500,
            village: { hexColor: "#000000" },
          },
          updateUser: vi.fn(),
          prepareUserUpdate: vi.fn(),
        }) as never,
    );
    const hideout = clan({
      repTreasury,
      village: { ...clan().village, type: "HIDEOUT" },
    });
    const view = render(<ClanInfo clanData={hideout} />);
    expect(view.getByRole("button", { name: /Donate to faction bank/ })).toBeTruthy();
    expect(view.queryByText("Village Elder Nomination")).toBeNull();
    expect(view.queryByText(/Faction treasury:/)).toBeNull();
    expect(view.queryByRole("button", { name: "Donate reputation points" })).toBeNull();
  },
);
