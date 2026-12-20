import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import Bank from "@/app/[shell]/bank/page";
import BlackMarket from "@/app/[shell]/blackmarket/page";
import {
  REP_TRADE_MIN_LEVEL,
  RYO_FOR_REP_RESERVE,
  repTradeLevelMessage,
} from "@/drizzle/constants";
import * as bankInterest from "@/hooks/useBankInterest";
import type { ContentBoxProps } from "@/layout/ContentBox";
import * as ContentBox from "@/layout/ContentBox";
import * as GraphBankLedger from "@/layout/GraphBankLedger";
import * as SystemIntroBanner from "@/layout/SystemIntroBanner";
import * as UserSearchSelect from "@/layout/UserSearchSelect";
import * as pagination from "@/libs/pagination";
import * as toast from "@/libs/toast";
import { BankScreen } from "@/screens/bank/BankScreen";
import { ScreenNavigationProvider } from "@/screens/ScreenNavigationContext";
import * as UserContext from "@/utils/UserContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

type Options = {
  onMutate: unknown;
  onSuccess: (data: unknown, variables: unknown, revision: number) => Promise<void>;
};
let captured: Record<string, Options>;
const prepareUserUpdate = vi.fn(() => 7);
const updateUser = vi.fn(async (..._args: unknown[]) => undefined);
const offers = {
  useInfiniteQuery: vi.fn((_input: unknown) => ({
    data: { pages: [] },
    hasNextPage: false,
  })),
};
const refreshMarket = vi.fn(async () => undefined);
const invalidate = vi.fn(async () => undefined);
const user = { userId: "viewer", money: 500, bank: 900, level: 50, isBanned: false };
const capture = (name: string) => ({
  useMutation: (options: Options) => {
    captured[name] = options;
    return { mutate: vi.fn(), isPending: false };
  },
});

const renderPage = (page: ReactNode) =>
  render(page, {
    wrapper: ({ children }) => (
      <AppRouterContext.Provider value={{} as never}>
        {children}
      </AppRouterContext.Provider>
    ),
  });

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  vi.clearAllMocks();
  captured = {};
  localStorage.clear();
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(UserSearchSelect, "default").mockImplementation(() => null);
  vi.spyOn(GraphBankLedger, "default").mockImplementation(() => null);
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  const userApi = {
    data: user,
    userData: user,
    access: true,
    timeDiff: 0,
    prepareUserUpdate,
    updateUser,
  };
  mockUserContextValue(userApi as never);
  // The page is under test, not its one-time intro banner and its profile mutation.
  vi.spyOn(SystemIntroBanner, "SystemIntroBanner").mockImplementation(() => null);
  vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue(userApi as never);
  vi.spyOn(bankInterest, "usePendingBankInterest").mockReturnValue({
    data: undefined,
  } as never);
  vi.spyOn(bankInterest, "useClaimBankInterest").mockReturnValue({
    mutate: vi.fn(),
    isPending: false,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      blackmarket: {
        getRyoOffers: { invalidate },
        publicMarket: { invalidate: refreshMarket },
      },
    }),
    bank: {
      toBank: capture("toBank"),
      toPocket: capture("toPocket"),
      transfer: capture("transfer"),
      getTransfers: offers,
    },
    blackmarket: {
      createOffer: capture("createOffer"),
      delistOffer: capture("delistOffer"),
      takeOffer: capture("takeOffer"),
      getRyoOffers: offers,
      publicMarket: { useQuery: () => ({ data: { count: 0, units: 0, rate: null } }) },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("bank transfers", () => {
  it("binds only the bank's first section to its host", () => {
    const sections = new Map<string | undefined, ContentBoxProps>();
    vi.spyOn(ContentBox, "default").mockImplementation((props) => {
      sections.set(props.title, props);
      return <div>{props.children}</div>;
    });
    vi.spyOn(bankInterest, "usePendingBankInterest").mockReturnValue({
      data: { totalPending: 20, records: [{}] },
    } as never);
    const close = vi.fn();
    renderPage(
      <ScreenNavigationProvider onBack={close}>
        <BankScreen />
      </ScreenNavigationProvider>,
    );
    expect([...sections.keys()]).toEqual([
      "Bank",
      "Pending Interest",
      "Transfer",
      "Bank Ledger",
    ]);
    expect(sections.get("Bank")).toMatchObject({
      defaultBackHref: "/village",
      onBack: close,
    });
    expect(
      [...sections.values()]
        .slice(1)
        .every((props) => !props.onBack && !props.defaultBackHref),
    ).toBe(true);
    expect(UserContext.useRequireInVillage).toHaveBeenCalledWith("/bank", {
      onAccessDenied: close,
    });
  });

  it("starts every amount empty so its placeholder shows", () => {
    renderPage(<Bank />);
    for (const placeholder of [
      "Transfer to bank",
      "Transfer to pocket",
      "Amount to transfer",
    ]) {
      expect((screen.getByPlaceholderText(placeholder) as HTMLInputElement).value).toBe(
        "",
      );
    }
  });

  it("applies the returned balance deltas and clears only the form that moved money", async () => {
    renderPage(<Bank />);
    const toBank = screen.getByPlaceholderText("Transfer to bank") as HTMLInputElement;
    const toPocket = screen.getByPlaceholderText(
      "Transfer to pocket",
    ) as HTMLInputElement;
    const toUser = screen.getByPlaceholderText(
      "Amount to transfer",
    ) as HTMLInputElement;
    const typeAll = () => {
      for (const input of [toBank, toPocket, toUser])
        fireEvent.input(input, { target: { value: "25" } });
    };
    for (const name of ["toBank", "toPocket", "transfer"]) {
      expect(captured[name]?.onMutate).toBe(prepareUserUpdate);
    }
    const deposit = { success: true, message: "ok", userDelta: { money: -2, bank: 2 } };
    const withdrawal = {
      success: true,
      message: "ok",
      userDelta: { money: 5, bank: -5 },
    };
    const sent = { success: true, message: "ok", userDelta: { bank: -8 } };

    typeAll();
    await act(() => captured.toBank!.onSuccess(deposit, {}, 3));
    expect([toBank.value, toPocket.value, toUser.value]).toEqual(["", "25", "25"]);
    typeAll();
    await act(() => captured.toPocket!.onSuccess(withdrawal, {}, 6));
    expect([toBank.value, toPocket.value, toUser.value]).toEqual(["25", "", "25"]);
    typeAll();
    await act(() => captured.transfer!.onSuccess(sent, {}, 9));
    expect([toBank.value, toPocket.value, toUser.value]).toEqual(["25", "25", ""]);
    expect(updateUser.mock.calls).toEqual([
      [deposit, { revision: 3 }],
      [withdrawal, { revision: 6 }],
      [sent, { revision: 9 }],
    ]);

    typeAll();
    for (const name of ["toBank", "toPocket", "transfer"]) {
      await act(() =>
        captured[name]!.onSuccess({ success: false, message: "no" }, {}, 1),
      );
    }
    expect(updateUser).toHaveBeenCalledTimes(3);
    expect([toBank.value, toPocket.value, toUser.value]).toEqual(["25", "25", "25"]);
    expect(toast.showMutationToast).toHaveBeenCalledTimes(6);
  });
});

describe("ryo shop offers", () => {
  beforeEach(() => {
    vi.spyOn(ContentBox, "default").mockImplementation(
      ({ topRightContent, children }) => (
        <div>
          {topRightContent}
          {children}
        </div>
      ),
    );
    localStorage.setItem("blackmarketTab", JSON.stringify("Ryo"));
  });

  it.each(["Public", "Directed"])(
    "separates anonymous and named %s sales when the viewer is promoted",
    (audience) => {
      let role = "USER";
      mockUserContextValue(() => ({ data: { ...user, role }, timeDiff: 0 }));
      const view = renderPage(<BlackMarket />);
      fireEvent.click(screen.getByText("Ledger"));
      if (audience === "Directed") fireEvent.click(screen.getByText("Directed"));
      const ledger = { audience, activeToggle: false };
      expect(offers.useInfiniteQuery.mock.lastCall?.[0]).toMatchObject({
        ...ledger,
        anonymous: true,
      });

      role = "MODERATOR";
      view.rerender(<BlackMarket />);
      expect(offers.useInfiniteQuery.mock.lastCall?.[0]).toMatchObject({
        ...ledger,
        anonymous: false,
      });
    },
  );

  it.each([
    [REP_TRADE_MIN_LEVEL - 1, RYO_FOR_REP_RESERVE + 1],
    [REP_TRADE_MIN_LEVEL, RYO_FOR_REP_RESERVE],
    [REP_TRADE_MIN_LEVEL, RYO_FOR_REP_RESERVE + 1],
  ])(
    "lets moderators search the ledger at level %i with %i reps",
    (level, reputationPoints) => {
      mockUserContextValue({
        data: { ...user, role: "MODERATOR", level, reputationPoints },
        timeDiff: 0,
      });
      renderPage(<BlackMarket />);
      expect(screen.queryByText("Creator")).toBeNull();
      fireEvent.click(screen.getByText("Ledger"));
      expect(screen.getByText("Creator")).toBeDefined();
      expect(screen.getByText("Buyer")).toBeDefined();
      expect(screen.queryByText(repTradeLevelMessage)).toBeNull();
      expect(screen.queryByText(/You may list/)).toBeNull();
    },
  );

  it("applies the returned balance delta and refreshes the offers for every offer change", async () => {
    renderPage(<BlackMarket />);
    const names = ["createOffer", "delistOffer", "takeOffer"];
    for (const [index, name] of names.entries()) {
      const options = captured[name]!;
      expect(options.onMutate).toBe(prepareUserUpdate);
      const delta = { money: index };
      await options.onSuccess(
        { success: true, message: "ok", userDelta: delta },
        {},
        index + 10,
      );
      await options.onSuccess(
        { success: false, message: "no", userDelta: delta },
        {},
        1,
      );
    }
    expect(updateUser.mock.calls).toEqual(
      names.map((_, index) => [
        undefined,
        { revision: index + 10, delta: { money: index } },
      ]),
    );
    expect(invalidate).toHaveBeenCalledTimes(3);
    expect(refreshMarket).toHaveBeenCalledTimes(3);
    expect(toast.showMutationToast).toHaveBeenCalledTimes(6);
  });
});
