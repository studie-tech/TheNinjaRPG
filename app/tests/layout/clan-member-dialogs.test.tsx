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

it("locks faction membership and leadership but keeps assassin assignments available", () => {
  mockUserContextValue({
    data: { userId: "leader", isOutlaw: true, activeWorldWarId: "world" },
  });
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
  const view = render(<ClanMembers userId="leader" clanId="clan" />);
  const disabled = (name: string) =>
    view.getByRole("button", { name }).hasAttribute("disabled");
  expect(disabled("Kick plain")).toBe(true);
  expect(disabled("Promote deputy")).toBe(true);
  expect(disabled("Demote deputy")).toBe(true);
  expect(disabled("Promote shade")).toBe(true);
  expect(disabled("Demote shade")).toBe(false);
  expect(disabled("Promote plain")).toBe(false);
});
