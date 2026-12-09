import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import * as combatEntry from "@/hooks/combatEntry";
import { KageDefense } from "@/layout/KageDefense";
import { pushToCombat } from "@/utils/routing";
import { mockUserContextValue } from "../setup/userContext";

type Options = {
  onSuccess: (result: object, input?: undefined, revision?: number) => Promise<void>;
};

const updateUser = vi.fn(async () => undefined);
const push = vi.fn();
const invalidate = vi.fn(async () => undefined);
const loadBattle = vi.fn();
let options: Options;

beforeEach(() => {
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle,
  });
  updateUser.mockClear();
  push.mockClear();
  invalidate.mockClear();
  loadBattle.mockClear();
  const mutation = {
    useMutation: (mutationOptions: Options) => {
      options = mutationOptions;
      return {};
    },
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      kage: { getDefenses: { invalidate } },
      village: { get: { invalidate } },
    }),
    kage: new Proxy(
      { getDefenses: { useQuery: () => ({ isPending: true }) } },
      { get: (target, key) => (key in target ? target[key as never] : mutation) },
    ),
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push } as never);
  mockUserContextValue({
    updateUser,
    timeDiff: 0,
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const battleStart = { success: true, message: "Started", battleId: "kage-battle" };

it("applies the battle response and navigates through the shared battle entry", async () => {
  render(<KageDefense user={{ userId: "kage", villageId: "village" } as never} />);
  await options.onSuccess(battleStart, undefined, 7);
  expect(loadBattle).toHaveBeenCalledWith("kage-battle");
  expect(updateUser).toHaveBeenCalledWith(battleStart, { revision: 7, refetch: false });
  expect(push).toHaveBeenCalledTimes(1);
  // The hall is left, so its reads are only marked stale and refetch on return.
  expect(invalidate).toHaveBeenCalledTimes(2);
  for (const call of invalidate.mock.calls as unknown[][])
    expect(call).toEqual([undefined, { refetchType: "none" }]);
});

it("refreshes the hall in place after an action that starts no battle", async () => {
  render(<KageDefense user={{ userId: "kage", villageId: "village" } as never} />);
  await options.onSuccess({ success: true, message: "Saved" });
  expect(push).not.toHaveBeenCalled();
  expect(loadBattle).not.toHaveBeenCalled();
  for (const call of invalidate.mock.calls as unknown[][]) expect(call).toEqual([]);
  expect(invalidate).toHaveBeenCalledTimes(2);
});

it("does not navigate twice when the battle event arrived first", async () => {
  render(<KageDefense user={{ userId: "kage", villageId: "village" } as never} />);
  pushToCombat(navigation.useRouter(), "kage-battle-2");
  await options.onSuccess({ ...battleStart, battleId: "kage-battle-2" });
  expect(push).toHaveBeenCalledTimes(1);
});
