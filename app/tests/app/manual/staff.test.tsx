import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import Staff from "@/app/[shell]/manual/staff/page";
import { UserRoles } from "@/drizzle/constants";
import * as Avatar from "@/layout/Avatar";
import * as Confirm from "@/layout/Confirm";
import * as ContentBox from "@/layout/ContentBox";
import { StaffPermissions } from "@/screens/manual/staff/StaffPermissions";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

const listQuery = vi.fn((_input: unknown, _options?: { enabled?: boolean }) => ({
  data: undefined,
}));

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  vi.clearAllMocks();
  vi.spyOn(ContentBox, "default").mockImplementation(({ children, id }) => (
    <div id={id}>{children}</div>
  ));
  vi.spyOn(Avatar, "default").mockImplementation(() => null);
  vi.spyOn(Confirm, "default").mockImplementation(() => null);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ applications: { list: { invalidate: vi.fn() } } }),
    profile: {
      getPublicUsers: { useQuery: () => ({ data: { data: [] } }) },
    },
    applications: {
      list: { useQuery: listQuery },
      create: { useMutation: () => ({ isPending: false, mutateAsync: vi.fn() }) },
    },
  });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("does not list applications for a session without a character", () => {
  mockUserContextValue({ data: undefined });
  render(<Staff />);
  expect(listQuery).toHaveBeenCalled();
  expect(listQuery.mock.calls.every(([, options]) => options?.enabled === false)).toBe(
    true,
  );
});

it("lists the player's own applications once the character is loaded", () => {
  mockUserContextValue({
    data: { userId: "player", role: "USER", isBanned: false, isSilenced: false },
  } as never);
  render(<Staff />);
  expect(listQuery).toHaveBeenCalledWith(
    { onlyMine: true },
    expect.objectContaining({ enabled: true }),
  );
});

it("gives visitors a path from staff information to permissions, logs and complaints", () => {
  mockUserContextValue({ data: undefined });
  const view = render(<Staff />);
  expect(view.getByRole("navigation", { name: "Staff information" })).toBeTruthy();
  expect(
    view.getByRole("link", { name: "Role permissions" }).getAttribute("href"),
  ).toBe("#staff-permissions");
  const concerns = within(
    view.container.querySelector<HTMLElement>("#staff-concerns")!,
  );
  expect(concerns.getByRole("link", { name: "Content Log" }).getAttribute("href")).toBe(
    "/manual/logs",
  );
  expect(
    concerns.getByRole("link", { name: "public codebase" }).getAttribute("href"),
  ).toBe("https://github.com/studie-tech/TheNinjaRPG");
  expect(
    view.getByRole("link", { name: "create a support ticket" }).getAttribute("href"),
  ).toBe("/support/create");
  expect(view.getByText(/do not automatically assign every appeal/)).toBeTruthy();
  expect(view.getByText(/does not hide it from the staff member/)).toBeTruthy();
});

it("distinguishes content self-editing from leadership access to player accounts", async () => {
  const view = render(<StaffPermissions />);
  await selectRole(view, "Content");
  expect(accessFor(view, "Add or remove owned items")).toBe("Own account only");
  expect(accessFor(view, "Create, edit and delete game content")).toBe("Yes");
  expect(accessFor(view, "Award experience to one or all players")).toBe("No");
  expect(accessFor(view, "View and adjust Seichi Silver")).toBe("No");
  await selectRole(view, "Head Content");
  expect(accessFor(view, "Add or remove owned items")).toBe("Other accounts too");
});

it("shows junior moderation limits and the narrower IP permission", async () => {
  const view = render(<StaffPermissions />);
  await selectRole(view, "Junior Moderator");
  expect(accessFor(view, "Issue warnings")).toBe("Yes");
  expect(accessFor(view, "Issue silences")).toBe("Yes");
  expect(accessFor(view, "Issue account or trade bans")).toBe("No");
  expect(accessFor(view, "See current and historical IP addresses")).toBe("No");
  await selectRole(view, "Head Moderator");
  expect(accessFor(view, "Review active and escalated account bans")).toBe("Yes");
  expect(accessFor(view, "See current and historical IP addresses")).toBe("Yes");
});

it("does not imply that every admin can ban players or award experience", async () => {
  const view = render(<StaffPermissions />);
  await selectRole(view, "Content Admin");
  expect(accessFor(view, "Issue account or trade bans")).toBe("No");
  expect(accessFor(view, "View and adjust Seichi Silver")).toBe("Yes");
  expect(accessFor(view, "Award experience to one or all players")).toBe("No");
  await selectRole(view, "Code Admin");
  expect(accessFor(view, "Award experience to one or all players")).toBe("Yes");
  expect(view.getByText(/Can appoint a regular player directly/)).toBeTruthy();
});

it("lists every staff role for public inspection", async () => {
  const view = render(<StaffPermissions />);
  fireEvent.click(view.getByRole("combobox", { name: "Staff role" }));
  const roles = view.getAllByRole("option");
  expect(roles).toHaveLength(UserRoles.length - 1);
  expect(roles.some((role) => role.textContent === "Head Balance")).toBe(true);
  expect(roles.some((role) => role.textContent === "Junior Moderator")).toBe(true);
});

const selectRole = async (view: ReturnType<typeof render>, name: string) => {
  fireEvent.click(view.getByRole("combobox", { name: "Staff role" }));
  fireEvent.click(await view.findByRole("option", { name }));
  await flushRadixFocus();
};

const accessFor = (view: ReturnType<typeof render>, name: string) =>
  view.getByText(name, { exact: true }).closest("tr")?.querySelector("td")?.textContent;
