import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { KAGE_KICK_COOLDOWN_DAYS } from "@/drizzle/constants";
import { useVillageKick } from "@/hooks/useVillageKick";
import * as userContext from "@/utils/UserContext";

beforeEach(() => {
  vi.useFakeTimers();
  setSystemTime(Date.UTC(2026, 10, 30, 12));
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    village: { kickMember: { useMutation: () => ({ isPending: false }) } },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setSystemTime();
});

it.each([-10_000, 10_000])(
  "expires the cooldown once using the server clock offset (%s ms)",
  (timeDiff) => {
    vi.spyOn(userContext, "useUserDataSelector").mockReturnValue({
      data: {
        userId: "kage",
        villageId: "home",
        kageId: "kage",
        isOutlaw: false,
        lastKageKickAt: new Date(
          Date.now() - timeDiff + 5000 - KAGE_KICK_COOLDOWN_DAYS * 86400000,
        ),
      },
      timeDiff,
    } as never);
    let renders = 0;
    const view = renderHook(() => {
      renders++;
      return useVillageKick("home");
    });
    expect(view.result.current.coolingDown).toBe(true);
    const initialRenders = renders;
    act(() => vi.advanceTimersByTime(4000));
    expect(renders).toBe(initialRenders);
    expect(view.result.current.coolingDown).toBe(true);
    act(() => vi.advanceTimersByTime(2000));
    expect(view.result.current.coolingDown).toBe(false);
    const expiredRenders = renders;
    act(() => vi.advanceTimersByTime(60 * 60_000));
    expect(renders).toBe(expiredRenders);
  },
);
