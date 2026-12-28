import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import * as navigation from "next/navigation";
import {
  cloneElement,
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
} from "react";
import * as client from "@/app/_trpc/client";
import * as dialog from "@/components/ui/dialog";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import * as boardCache from "@/hooks/useBountyBoardCacheUpdate";
import BountyBoard from "@/layout/BountyBoard";
import * as Image from "@/layout/Image";
import * as UserSearchSelect from "@/layout/UserSearchSelect";
import * as pagination from "@/libs/pagination";
import * as toast from "@/libs/toast";
import * as UserContext from "@/utils/UserContext";
import { mockUserContextValue } from "../setup/userContext";

const bounty = (id: string, username: string, villageId = "other") => ({
  id,
  status: "OPEN",
  amountRyo: 1000,
  huntersCount: 0,
  targetUserId: `${id}-target`,
  targetUser: {
    username,
    villageId,
    level: 10,
    rank: "GENIN",
    isOutlaw: false,
    avatar: null,
  },
  creatorUserId: "creator",
  creatorUser: null,
  huntingUsers: null,
  isCreator: false,
  youSignedUp: false,
  collectedAt: null,
});
// Radix's controlled contract: the trigger asks to toggle, Escape asks to close.
const DialogState = createContext<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>({
  open: false,
  onOpenChange: () => undefined,
});
const dialogStubs = {
  Dialog: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: ReactNode;
  }) => (
    <DialogState.Provider value={{ open, onOpenChange }}>
      {children}
    </DialogState.Provider>
  ),
  DialogTrigger: ({
    children,
  }: {
    children: ReactElement<{ onClick: () => void }>;
  }) => {
    const { open, onOpenChange } = useContext(DialogState);
    return cloneElement(children, {
      onClick: () => {
        children.props.onClick();
        onOpenChange(!open);
      },
    });
  },
  DialogContent: ({ children }: { children: ReactNode }) => {
    const { open, onOpenChange } = useContext(DialogState);
    if (!open) return null;
    return (
      <div role="dialog" onKeyDown={(e) => e.key === "Escape" && onOpenChange(false)}>
        {children}
      </div>
    );
  },
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
};
let rows = [bounty("b1", "Alpha"), bounty("b2", "Beta")];
const updateUser = vi.fn(async () => undefined);
const updateBoard = vi.fn(async () => undefined);
const boardSnapshot = { board: { key: ["board"], revision: 1 }, filter: {} };
let addMoney: ReturnType<typeof vi.fn>;
let succeedAddMoney: (amountRyo: number) => Promise<void>;

beforeEach(() => {
  rows = [bounty("b1", "Alpha"), bounty("b2", "Beta")];
  addMoney = vi.fn();
  const idle = { useMutation: () => ({ mutate: vi.fn(), isPending: false }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    bounty: {
      board: {
        useInfiniteQuery: () => ({
          data: { pages: [{ data: rows }] },
          isLoading: false,
          hasNextPage: false,
          fetchNextPage: vi.fn(),
        }),
      },
      create: idle,
      signup: idle,
      collect: idle,
      retract: idle,
      stopTracking: idle,
      removeAllTrackers: idle,
      addMoney: {
        useMutation: (options: {
          onMutate: () => object;
          onSuccess: (
            data: object,
            variables: { amountRyo: number },
            context: object,
          ) => Promise<void>;
        }) => {
          succeedAddMoney = (amountRyo) =>
            options.onSuccess(
              { success: true, message: "Added", userDelta: { money: -amountRyo } },
              { amountRyo },
              options.onMutate(),
            );
          return { mutate: addMoney, isPending: false };
        },
      },
    },
  });
  updateUser.mockClear();
  updateBoard.mockClear();
  mockUserContextValue({ updateUser, prepareUserUpdate: () => 7 } as never);
  vi.spyOn(boardCache, "useBountyBoardCacheUpdate").mockReturnValue({
    prepareBoardUpdate: () => boardSnapshot,
    updateBoard,
  } as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  for (const [name, stub] of Object.entries(dialogStubs)) {
    vi.spyOn(dialog, name as keyof typeof dialogStubs).mockImplementation(
      stub as never,
    );
  }
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  vi.spyOn(Image, "default").mockImplementation(() => null);
  vi.spyOn(UserSearchSelect, "default").mockImplementation(() => null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const renderBoard = () =>
  render(<BountyBoard userData={{ role: "USER", money: 5000 } as never} />);
const addMoneyButton = (view: ReturnType<typeof renderBoard>, username: string) => {
  const row = view.getByText(username).closest("tr");
  return within(row as HTMLElement).getAllByRole("button")[0]!;
};

it("opens the add-money dialog for one bounty and resets it on cancel", () => {
  const view = renderBoard();
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.click(addMoneyButton(view, "Alpha"));
  expect(view.getAllByRole("dialog")).toHaveLength(1);
  fireEvent.input(view.getByLabelText("Amount (Ryo)"), { target: { value: "250" } });
  expect((view.getByLabelText("Amount (Ryo)") as HTMLInputElement).value).toBe("250");
  fireEvent.click(view.getByRole("button", { name: "Cancel" }));
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.click(addMoneyButton(view, "Beta"));
  expect(view.getAllByRole("dialog")).toHaveLength(1);
  expect((view.getByLabelText("Amount (Ryo)") as HTMLInputElement).value).toBe("0");
});

it("closes the dialog on dismissal and after a successful top-up", async () => {
  const view = renderBoard();
  fireEvent.click(addMoneyButton(view, "Alpha"));
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
  expect(view.queryByRole("dialog")).toBeNull();

  fireEvent.click(addMoneyButton(view, "Alpha"));
  fireEvent.input(view.getByLabelText("Amount (Ryo)"), { target: { value: "300" } });
  fireEvent.click(view.getByRole("button", { name: "Add Money" }));
  expect(addMoney).toHaveBeenCalledWith({ bountyId: "b1", amountRyo: 300 });
  await act(() => succeedAddMoney(300));
  expect(view.queryByRole("dialog")).toBeNull();
  const confirmed = { success: true, message: "Added", userDelta: { money: -300 } };
  expect(updateUser).toHaveBeenCalledWith(confirmed, { revision: 7 });
  expect(updateBoard).toHaveBeenCalledWith(confirmed, boardSnapshot);
});

it("discards a top-up when player view hides its target", () => {
  rows = [bounty("b1", "Neighbor", "home"), bounty("b2", "Beta")];
  const board = (playsAsPlayer: boolean) => (
    <BountyBoard
      userData={
        { role: "MODERATOR", villageId: "home", playsAsPlayer, money: 5000 } as never
      }
    />
  );
  const view = render(board(false));
  fireEvent.click(addMoneyButton(view, "Neighbor"));
  fireEvent.input(view.getByLabelText("Amount (Ryo)"), { target: { value: "250" } });
  for (const playsAsPlayer of [true, false]) {
    view.rerender(board(playsAsPlayer));
    expect(view.queryByRole("dialog")).toBeNull();
  }
  fireEvent.click(addMoneyButton(view, "Beta"));
  expect((view.getByLabelText("Amount (Ryo)") as HTMLInputElement).value).toBe("0");
});

it("hides cached staff details and fellow villagers in player view", () => {
  const person = { username: "Placer", level: 5, rank: "JONIN", isOutlaw: false };
  rows = [
    { ...bounty("b1", "Alpha"), creatorUser: person, huntingUsers: [] } as never,
    bounty("b2", "Neighbor", "home"),
    { ...bounty("b3", "Own target", "home"), isCreator: true },
    bounty("b4", "Outlaw", VILLAGE_SYNDICATE_ID),
  ];
  const board = (playsAsPlayer: boolean, villageId = "home") =>
    render(
      <BountyBoard
        userData={
          {
            userId: "me",
            role: "MODERATOR",
            playsAsPlayer,
            villageId,
            money: 0,
            level: 50,
          } as never
        }
      />,
    );
  const staff = board(false);
  expect(staff.queryAllByText("Placer").length).toBeGreaterThan(0);
  expect(staff.queryAllByText("Hunting").length).toBeGreaterThan(0);
  expect(staff.getByText("Neighbor")).toBeTruthy();
  staff.unmount();
  const view = board(true);
  expect(view.queryByText("Placer")).toBeNull();
  expect(view.queryByText("Hunting")).toBeNull();
  expect(view.queryByText("Neighbor")).toBeNull();
  expect(view.getByText("Alpha")).toBeTruthy();
  expect(view.getByText("Own target")).toBeTruthy();
  view.unmount();
  expect(board(true, VILLAGE_SYNDICATE_ID).getByText("Outlaw")).toBeTruthy();
});
