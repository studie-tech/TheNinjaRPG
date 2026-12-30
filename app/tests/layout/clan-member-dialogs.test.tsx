import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import * as ContentBox from "@/layout/ContentBox";
import { ClanMembers } from "@/layout/clan/ClanMembers";
import * as Modal from "@/layout/Modal";
import * as Table from "@/layout/Table";
import { mockUserContextValue } from "../setup/userContext";

const member = (userId: string, username: string) => ({
  userId,
  username,
  rank: "JONIN",
  level: 50,
  avatar: null,
  pvpExperience: 0,
  isOutlaw: false,
  anbuId: null,
  federalStatus: "NONE",
});

beforeEach(() => {
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent }) => (
      <div>
        {topRightContent}
        {children}
      </div>
    ),
  );
  const mutation = { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) };
  const clanData = {
    id: "clan",
    leaderId: "leader",
    coLeader1: "deputy",
    coLeader2: null,
    coLeader3: null,
    assassin1: "assassin",
    assassin2: null,
    assassin3: null,
    members: [
      member("leader", "Leader"),
      member("deputy", "Deputy"),
      member("assassin", "Shade"),
      member("plain", "Plain"),
    ],
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    clan: {
      get: { useQuery: () => ({ data: clanData, dataUpdatedAt: 1 }) },
      kickMember: mutation,
      promoteMember: mutation,
      demoteMember: mutation,
    },
  });
  mockUserContextValue(
    () =>
      ({
        data: { userId: "leader", role: "USER", isOutlaw: false },
        updateUser: vi.fn(),
        prepareUserUpdate: vi.fn(),
      }) as never,
  );
  vi.spyOn(Table, "default").mockImplementation((({
    data,
  }: {
    data: { userId: string; actions: ReactNode }[];
  }) => (
    <div>
      {data.map((row) => (
        <div key={row.userId}>{row.actions}</div>
      ))}
    </div>
  )) as never);
  vi.spyOn(Modal, "default").mockImplementation(({ isOpen, title, setIsOpen }) =>
    isOpen ? (
      <div role="dialog" aria-label={title}>
        <button type="button" onClick={() => setIsOpen(false)}>
          Close
        </button>
      </div>
    ) : null,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  ["Kick Plain", "Kick Plain?"],
  ["Promote Plain", "Promote Plain?"],
  ["Demote Shade", "Demote Shade?"],
])("closing the %s confirmation clears its target", (trigger, title) => {
  const view = render(<ClanMembers userId="leader" clanId="clan" />);
  fireEvent.click(view.getByRole("button", { name: trigger }));
  expect(view.getByRole("dialog", { name: title })).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Close" }));
  expect(view.queryByRole("dialog")).toBeNull();
});

it.each([
  ["visitor", "Kick Plain", false],
  ["visitor", "Promote Plain", false],
  ["visitor", "Demote Shade", false],
  ["leader", "Promote Plain", true],
  ["deputy", "Kick Leader", false],
  ["deputy", "Kick Plain", true],
  ["deputy", "Step down Deputy", true],
] as const)(
  "checks %s's permission for %s on entering player view",
  (userId, trigger, allowed) => {
    const data = { userId, role: "CONTENT", playsAsPlayer: false };
    mockUserContextValue({ data });
    const view = render(<ClanMembers userId={userId} clanId="clan" />);
    fireEvent.click(view.getByRole("button", { name: trigger }));
    expect(view.getByRole("dialog")).toBeTruthy();
    for (const playsAsPlayer of [true, false]) {
      data.playsAsPlayer = playsAsPlayer;
      view.rerender(<ClanMembers userId={userId} clanId="clan" />);
      expect(!!view.queryByRole("dialog")).toBe(allowed);
    }
  },
);

it.each([
  ["Kick plain", true],
  ["Promote deputy", true],
  ["Demote deputy", true],
  ["Promote shade", true],
  ["Demote shade", false],
  ["Promote plain", false],
] as const)("respects World War restrictions on %s confirmations", (name, locked) => {
  let activeWorldWarId: string | undefined;
  mockUserContextValue(() => ({
    data: { userId: "leader", isOutlaw: true, activeWorldWarId },
  }));
  Object.assign(client.api.clan, {
    get: {
      useQuery: () => ({
        data: {
          leaderId: "leader",
          coLeader1: "deputy",
          assassin1: "shade",
          village: { type: "HIDEOUT" },
          members: ["deputy", "shade", "plain"].map((id) => ({
            ...member(id, id),
            isOutlaw: true,
          })),
        },
      }),
    },
  });
  const members = () => <ClanMembers userId="leader" clanId="clan" />;
  const view = render(members());
  const button = () => view.getByRole("button", { name });
  fireEvent.click(button());
  expect(view.getByRole("dialog")).toBeTruthy();
  activeWorldWarId = "world";
  view.rerender(members());
  expect(button().hasAttribute("disabled")).toBe(locked);
  expect(view.queryByRole("dialog") === null).toBe(locked);
  activeWorldWarId = undefined;
  view.rerender(members());
  expect(button().hasAttribute("disabled")).toBe(false);
  expect(view.queryByRole("dialog") === null).toBe(locked);
});
