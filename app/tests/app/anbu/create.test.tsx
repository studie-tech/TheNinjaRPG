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

it("retains the squad draft and missing-leader feedback until a valid request is submitted", async () => {
  installBrowserGlobals({ resizeObserver: true });
  const hall = {
    name: "ANBU",
    level: 2,
    maxLevel: 5,
    curSp: 100,
    maxSp: 100,
    temporaryLevelBonus: 6,
    temporaryLevelBonusExpiresAt: new Date(Date.now() + 60000),
  };
  const squads: { members: never[] }[] = [];
  vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue({
    userData: { userId: "kage", villageId: "village" },
    sectorVillage: {
      kageId: "kage",
      structures: [hall],
    },
    access: true,
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent }) => (
      <div>
        {topRightContent}
        {children}
      </div>
    ),
  );
  vi.spyOn(UserSearchSelect, "default").mockImplementation(() => null);
  let leader: { userId: string } | undefined;
  vi.spyOn(search, "useUserPicker").mockImplementation(
    () => ({ methods: {}, user: leader }) as never,
  );
  const mutate = vi.fn();
  vi.spyOn(toasts, "showMutationToast").mockImplementation(() => undefined);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ anbu: { getAll: { invalidate: async () => {} } } }),
    anbu: {
      getAll: { useQuery: () => ({ data: squads }) },
      createSquad: { useMutation: () => ({ mutate, isPending: false }) },
    },
  });
  vi.spyOn(Table, "default").mockImplementation(() => <></>);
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
  leader = { userId: "leader" };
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
  squads.push({ members: [] }, { members: [] });
  view.rerender(<ANBUScreen />);
  expect(screen.queryByRole("button", { name: /New Squad/ })).toBeNull();
  hall.level = 3;
  view.rerender(<ANBUScreen />);
  expect(screen.getByRole("button", { name: /New Squad/ })).toBeTruthy();
});
