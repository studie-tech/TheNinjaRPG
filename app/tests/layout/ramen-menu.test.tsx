import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import type { UserUpdate, UserUpdateOptions } from "@/deltas/profile";
import type { UserStatus } from "@/drizzle/constants";
import { IMG_RAMEN_WELCOME, VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import * as navigation from "@/hooks/navigation";
import * as tutorial from "@/hooks/tutorial";
import * as ContentBox from "@/layout/ContentBox";
import * as Image from "@/layout/Image";
import * as RamenShop from "@/layout/RamenShop";
import * as toast from "@/libs/toast";
import type { UserWithRelations } from "@/server/api/routers/profile";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import * as routing from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import {
  prepareUserUpdate as prepareCacheUpdate,
  updateUserCache,
} from "@/utils/userCache";

type FoodInput = RouterInputs["village"]["buyFood"];
type FoodResult = RouterOutputs["village"]["buyFood"];
type PurchaseOptions = {
  onMutate: () => number | undefined;
  onSuccess: (
    result: FoodResult,
    input: FoodInput,
    revision: number | undefined,
  ) => Promise<void>;
  onError: (error: Error) => void;
};

let purchaseOptions: PurchaseOptions;
let purchaseResult: FoodResult;
let isPending = false;
let sectorVillage: { id: string; name: string; structures: never[] } | null;
const replace = vi.fn();
const prepareUserUpdate = vi.fn(() => 17);
const completeTutorialAction = vi.fn(async () => {});
const updateUser = vi.fn(async (_patch: unknown, _options: unknown) => undefined);
const user = {
  userId: "ramen-user",
  villageId: "home",
  status: "AWAKE",
  autoWakeUp: true,
  money: 1_000,
  level: 10,
  sector: 1,
  isOutlaw: false,
  maxHealth: 100,
  curHealth: 100,
  maxStamina: 100,
  curStamina: 20,
  maxChakra: 100,
  curChakra: 20,
} as NonNullable<UserWithRelations>;
const purchase = vi.fn(async (input: FoodInput) => {
  const revision = purchaseOptions.onMutate();
  await purchaseOptions.onSuccess(purchaseResult, input, revision);
});

beforeEach(() => {
  vi.clearAllMocks();
  isPending = false;
  user.status = "AWAKE";
  user.isOutlaw = false;
  user.curStamina = 20;
  user.curChakra = 20;
  user.autoWakeUp = true;
  user.activeWars = [];
  sectorVillage = { id: "host", name: "Shroud", structures: [] };
  purchaseResult = {
    success: true,
    message: "Food purchased",
    userPatch: { curStamina: 40, curChakra: 40, curHealth: 100 },
    userDelta: { money: -10 },
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    village: {
      buyFood: {
        useMutation: (options: PurchaseOptions) => {
          purchaseOptions = options;
          return { mutate: purchase, isPending };
        },
      },
    },
    travel: { getVillageInSector: { useQuery: () => ({ data: sectorVillage }) } },
  });
  vi.spyOn(UserContext, "useRequiredUserData").mockReturnValue({
    data: user,
    prepareUserUpdate,
    updateUser,
  } as never);
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ replace } as never);
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/ramenshop");
  vi.spyOn(tutorial, "useTutorialStep").mockReturnValue({
    completeTutorialAction,
  } as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(Image, "default").mockImplementation(({ alt, src }) => (
    <img alt={alt} src={typeof src === "string" ? src : undefined} />
  ));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ramen menu", () => {
  it.each([true, false])(
    "hides all purchases only in an active World War rival's village (banner %s)",
    (showImage) => {
      const host = { villageId: "host", warHealth: 100, eliminatedAt: null };
      const war = {
        id: "ww",
        type: "WORLD_WAR",
        status: "ACTIVE",
        attackerVillageId: "",
        defenderVillageId: "",
        sector: 0,
        attackerVillage: null,
        defenderVillage: null,
        participants: [{ ...host, villageId: "home" }, host],
      };
      user.activeWars = [war];
      const shop = () => <RamenShop.default showImage={showImage} />;
      const view = render(shop());
      expect(view.getByRole("status").textContent).toContain("enemy village");
      expect(view.queryByRole("button")).toBeNull();
      expect(purchase).not.toHaveBeenCalled();
      expect(completeTutorialAction).not.toHaveBeenCalled();

      user.isOutlaw = true;
      host.villageId = VILLAGE_SYNDICATE_ID;
      sectorVillage = { id: VILLAGE_SYNDICATE_ID, name: "Syndicate", structures: [] };
      view.rerender(shop());
      const notice = view.getByRole("status");
      expect(notice.id).toBe("tutorial-ramen-menu");
      expect(notice.textContent).toContain("Syndicate is a World War rival");
      expect(notice.textContent).toContain(
        "a ramen shop in your settlement or a safe zone",
      );
      expect(view.queryByRole("button")).toBeNull();

      host.warHealth = 0;
      view.rerender(shop());
      expect(view.getAllByRole("button")).toHaveLength(3);
      host.warHealth = 100;
      war.status = "COMPLETED";
      view.rerender(shop());
      expect(view.getAllByRole("button")).toHaveLength(3);
      war.status = "ACTIVE";
      sectorVillage = null;
      view.rerender(shop());
      expect(view.getAllByRole("button")).toHaveLength(3);
      expect(view.container.querySelector("#tutorial-ramen-menu")).toBeTruthy();
    },
  );

  it.each([
    ["AWAKE", true, null],
    ["ASLEEP", true, null],
    ["HOSPITALIZED", false, null],
    ["ASLEEP", false, "/home"],
    ["BATTLE", true, "/combat"],
    ["TRAVEL", true, "/travel"],
    ["QUEUED", true, null],
  ] satisfies [UserStatus, boolean, string | null][])(
    "routes %s (auto-wake %s) before an explicit purchase",
    (status, autoWakeUp, destination) => {
      user.status = status;
      user.autoWakeUp = autoWakeUp;
      const view = render(<RamenShop.RamenMenu />);
      expect(replace.mock.calls).toEqual(destination ? [[destination]] : []);
      expect(view.getByRole("button", { name: /Small Bowl/ })).toBeTruthy();
      expect(view.container.querySelector("#tutorial-ramen-menu")).toBeTruthy();
      expect(purchase).not.toHaveBeenCalled();
      expect(completeTutorialAction).not.toHaveBeenCalled();
    },
  );

  it("uses village.buyFood and the shared user revision update", async () => {
    const view = render(<RamenShop.RamenMenu />);
    await act(async () =>
      fireEvent.click(view.getByRole("button", { name: /Small Bowl/ })),
    );
    expect(purchase).toHaveBeenCalledWith({ ramen: "small" });
    expect(prepareUserUpdate).toHaveBeenCalledTimes(1);
    expect(updateUser).toHaveBeenCalledWith(purchaseResult, { revision: 17 });
    expect(completeTutorialAction).toHaveBeenCalledWith("buyRamen");
  });

  it("keeps rejected food purchases visible beside a recoverable menu", async () => {
    purchaseResult = { success: false, message: "You must be awake" };
    const view = render(<RamenShop.RamenMenu />);
    await act(async () =>
      fireEvent.click(view.getByRole("button", { name: /Medium Bowl/ })),
    );
    expect(view.getByRole("alert").textContent).toBe("You must be awake");
    expect(view.getByRole("button", { name: /Medium Bowl/ })).toBeTruthy();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("prevents a second food action while the purchase is pending", () => {
    isPending = true;
    const view = render(<RamenShop.RamenMenu />);
    const bowl = view.getByRole("button", { name: /Small Bowl/ }) as HTMLButtonElement;
    expect(bowl.disabled).toBe(true);
    fireEvent.click(bowl);
    expect(purchase).not.toHaveBeenCalled();
  });

  it("shares the full-pools explanation across all disabled bowls", () => {
    user.curStamina = user.maxStamina;
    user.curChakra = user.maxChakra;
    const view = render(<RamenShop.RamenMenu />);
    const status = view.getByRole("status");
    expect(status.textContent).toContain("stamina and chakra are full");
    for (const bowl of view.getAllByRole("button", { name: /Bowl/ })) {
      expect(bowl.hasAttribute("disabled")).toBe(true);
      expect(bowl.getAttribute("aria-describedby")).toBe(status.id);
    }
  });

  it("keeps illustrated bowls and ordering without the World Centric shop banner", async () => {
    const view = render(
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <RamenShop.default showImage />
      </LayoutContextProvider>,
    );
    expect(view.queryByAltText("Ramen shop")).toBeNull();
    const bowl = view.getByRole("button", { name: /Small Bowl/ });
    expect(bowl.querySelector("img")).toBeTruthy();
    expect(bowl.closest("#tutorial-ramen-menu")).toBeTruthy();
    await act(async () => fireEvent.click(bowl));
    expect(purchase).toHaveBeenCalledWith({ ramen: "small" });
  });

  it("retains the public ramen shop's welcome image and shared menu", async () => {
    const view = render(<RamenShop.default showImage />);
    expect(view.getByAltText("Ramen shop").getAttribute("src")).toBe(IMG_RAMEN_WELCOME);
    await act(async () =>
      fireEvent.click(view.getByRole("button", { name: /Large Bowl/ })),
    );
    expect(purchase).toHaveBeenCalledWith({ ramen: "large" });
  });
});

it("applies a confirmed fractional-price debit without discarding the patch", async () => {
  purchaseResult = {
    success: true,
    message: "Food purchased",
    userDelta: { money: -12 },
    userPatch: { curStamina: 50, curChakra: 50, regenAt: new Date() },
  };
  const view = render(<RamenShop.RamenMenu />);
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: /Small Bowl/ })),
  );
  expect(updateUser).toHaveBeenCalledWith(purchaseResult, { revision: 17 });
});

it.each(["ASLEEP", "HOSPITALIZED"] as const)(
  "applies confirmed %s recovery before the food projection without a profile read",
  async (status) => {
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = [["profile", "getUser"], { type: "query" }];
    const initial = {
      userData: { ...user, userId: "ramen-user", status, experience: 50 },
      notifications: [],
    };
    cache.setQueryData(key, initial);
    let reads = 0;
    const observer = new QueryObserver(cache, {
      queryKey: key,
      staleTime: Infinity,
      queryFn: async () => {
        reads++;
        return initial;
      },
    });
    const unsubscribe = observer.subscribe(() => {});
    purchaseResult = {
      success: true,
      message: "Food purchased",
      actionNotice: "Recovered",
      userRecovery: {
        userId: "ramen-user",
        userPatch: {
          status: "AWAKE",
          curHealth: 100,
          curChakra: 100,
          curStamina: 100,
          experience: 75,
        },
      },
      userPatch: { curHealth: 100, curChakra: 100, curStamina: 100 },
      userDelta: { money: -10 },
    };
    vi.spyOn(UserContext, "useRequiredUserData").mockReturnValue({
      data: initial.userData,
      prepareUserUpdate: () => prepareCacheUpdate(cache, key),
      updateUser: (patch: UserUpdate | undefined, options?: UserUpdateOptions) =>
        updateUserCache(cache, key, patch, options),
    } as never);
    try {
      const view = render(<RamenShop.RamenMenu />);
      await act(async () =>
        fireEvent.click(view.getByRole("button", { name: /Small Bowl/ })),
      );
      expect(reads).toBe(0);
      expect(cache.getQueryData(key)).toMatchObject({
        userData: {
          status: "AWAKE",
          money: 990,
          experience: 75,
          curHealth: 100,
          curChakra: 100,
          curStamina: 100,
        },
      });
      expect(completeTutorialAction).toHaveBeenCalledWith("buyRamen");
    } finally {
      unsubscribe();
      cache.clear();
    }
  },
);
