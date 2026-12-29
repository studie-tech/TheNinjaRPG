import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as ContentBox from "@/layout/ContentBox";
import * as Table from "@/layout/Table";
import * as UserSearchSelect from "@/layout/UserSearchSelect";
import * as toasts from "@/libs/toast";
import { ANBUScreen } from "@/screens/anbu/ANBUScreen";
import * as search from "@/utils/search";
import * as UserContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const setup = () => {
  installBrowserGlobals({ resizeObserver: true });
  const hall = {
    name: "ANBU",
    level: 2,
    maxLevel: 5,
    lastUpgradedAt: new Date(1),
    curSp: 100,
    maxSp: 100,
    temporaryLevelBonus: 6,
    temporaryLevelBonusExpiresAt: new Date(Date.now() + 60000),
  };
  const squads: { members: never[] }[] = [];
  const village = { id: "village", kageId: "kage", structures: [hall] };
  const context = {
    userData: { userId: "kage", villageId: village.id, village, isElder: false },
    sectorVillage: village,
    access: true,
    timeDiff: 0,
  };
  vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue(context as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent }) => (
      <div>
        {topRightContent}
        {children}
      </div>
    ),
  );
  vi.spyOn(UserSearchSelect, "default").mockImplementation(() => null);
  const picker = { methods: {}, user: undefined as { userId: string } | undefined };
  vi.spyOn(search, "useUserPicker").mockReturnValue(picker as never);
  const mutate = vi.fn();
  const getVillage = vi.fn((): { data?: typeof hall } => ({}));
  vi.spyOn(toasts, "showMutationToast").mockImplementation(() => undefined);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ anbu: { getAll: { invalidate: async () => {} } } }),
    village: { get: { useQuery: getVillage } },
    anbu: {
      getAll: { useQuery: () => ({ data: squads }) },
      createSquad: { useMutation: () => ({ mutate, isPending: false }) },
    },
  });
  vi.spyOn(Table, "default").mockImplementation(() => <></>);
  return { context, getVillage, hall, mutate, picker, squads };
};

it("retains the squad draft and missing-leader feedback until a valid request is submitted", async () => {
  const { mutate, picker } = setup();
  const view = render(<ANBUScreen />);
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: /New Squad/ })),
  );
  await act(async () =>
    fireEvent.change(screen.getByPlaceholderText("Name of the new squad"), {
      target: { value: "MySquad" },
    }),
  );
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Submit" })),
  );
  expect(screen.getByRole("dialog", { name: "Create a new squad" })).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Select a leader");
  expect(mutate).not.toHaveBeenCalled();
  expect(toasts.showMutationToast).not.toHaveBeenCalled();
  expect(
    (screen.getByPlaceholderText("Name of the new squad") as HTMLInputElement).value,
  ).toBe("MySquad");
  picker.user = { userId: "leader" };
  view.rerender(<ANBUScreen />);
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Submit" })),
  );
  expect(mutate).toHaveBeenCalledWith({
    name: "MySquad",
    leaderId: "leader",
    villageId: "village",
  });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("unlocks the upgraded home hall slot before the profile refresh and respects later penalties", () => {
  const { getVillage, hall, squads } = setup();
  squads.push({ members: [] }, { members: [] });
  const view = render(<ANBUScreen />);
  expect(screen.queryByRole("button", { name: /New Squad/ })).toBeNull();
  const upgrade = { ...hall, level: 3, lastUpgradedAt: new Date(2) };
  getVillage.mockReturnValue({ data: upgrade });
  view.rerender(<ANBUScreen />);
  expect(screen.getByRole("button", { name: /New Squad/ })).toBeTruthy();
  Object.assign(hall, upgrade, { temporaryLevelBonus: 0, temporaryLevelCap: 2 });
  view.rerender(<ANBUScreen />);
  expect(screen.queryByRole("button", { name: /New Squad/ })).toBeNull();
});

it("restores a squad slot when the home hall penalty expires on server time", () => {
  vi.useFakeTimers();
  try {
    const { context, hall, squads } = setup();
    context.timeDiff = -120_000;
    hall.temporaryLevelBonus = -1;
    hall.temporaryLevelBonusExpiresAt = new Date(
      Date.now() - context.timeDiff + 60_000,
    );
    squads.push({ members: [] });
    render(<ANBUScreen />);
    expect(screen.queryByRole("button", { name: /New Squad/ })).toBeNull();
    act(() => vi.advanceTimersByTime(61_000));
    expect(screen.getByRole("button", { name: /New Squad/ })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("uses home leadership and capacity during an authorized allied visit", () => {
  const { context, getVillage, hall, squads } = setup();
  context.sectorVillage = {
    id: "ally",
    kageId: "other",
    structures: [{ ...hall, level: 1 }],
  };
  squads.push({ members: [] });
  const view = render(<ANBUScreen />);
  expect(getVillage).toHaveBeenCalledWith(
    { id: "village" },
    expect.objectContaining({ enabled: false }),
  );
  expect(screen.getByRole("button", { name: /New Squad/ })).toBeTruthy();
  context.userData.userId = "member";
  view.rerender(<ANBUScreen />);
  expect(screen.queryByRole("button", { name: /New Squad/ })).toBeNull();
  context.userData.isElder = true;
  view.rerender(<ANBUScreen />);
  expect(screen.getByRole("button", { name: /New Squad/ })).toBeTruthy();
});
