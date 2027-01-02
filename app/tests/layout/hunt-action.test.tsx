import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { Profiler } from "react";
import * as client from "@/app/_trpc/client";
import * as hunting from "@/hooks/useHuntingActions";
import type { LocalHunt } from "@/hooks/useHuntTrails";
import { HuntAction, HuntTracks } from "@/layout/map/HuntAction";
import { huntingAllowanceLabel } from "@/libs/hunting/contracts";
import { createMapAnchors } from "@/libs/mapAnchors";
import * as user from "@/utils/UserContext";
import { actualUserContext } from "../setup/preload";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("describes the selected quarry and the final allowance without a live countdown", () => {
  mockUserContextValue({
    data: { status: "AWAKE", sector: 1, longitude: 3, latitude: 3 },
  });
  vi.spyOn(hunting, "useHuntingActions").mockReturnValue({
    timeDiff: 0,
    pending: false,
  } as ReturnType<typeof hunting.useHuntingActions>);
  const hunt = {
    name: "Ferret",
    rank: "D RANK",
    contractId: "ferret",
    remaining: 3,
    track: { x: 1, y: 2 },
    approach: { x: 3, y: 3 },
    sign: "Small tracks",
    session: null,
  } as LocalHunt;
  const wolf = { ...hunt, contractId: "wolf", name: "Wolf" };
  const field = (trails: LocalHunt[]) => (
    <HuntAction
      sector={1}
      moving={() => false}
      signRef={{ current: undefined }}
      walk={vi.fn()}
      trails={trails}
    />
  );
  const view = render(field([hunt, wolf]));
  expect(
    view.getByRole("button", { name: "Find tracks", description: "Ferret" }),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Next trail" }));
  expect(
    view.getByRole("button", { name: "Find tracks", description: "Wolf" }),
  ).toBeTruthy();
  view.rerender(
    field([{ ...wolf, session: { id: "hunt", version: 1, readyAt: new Date(0) } }]),
  );
  const allowance = huntingAllowanceLabel(wolf.rank, wolf.remaining);
  expect(
    view.getByRole("button", { name: "Hunt", description: `Wolf ${allowance}` }),
  ).toBeTruthy();
  expect(view.getByText(allowance).closest("[aria-live]")).toBeNull();
});

it("updates the prompts and prints only for reached marks and changes of trail", async () => {
  Object.assign(vi.spyOn(client, "api" as never), { profile: testApi.profile });
  vi.spyOn(user, "useUserDataSelector").mockImplementation(
    actualUserContext.useUserDataSelector,
  );
  vi.spyOn(hunting, "useHuntingActions").mockReturnValue({
    timeDiff: 0,
    pending: false,
  } as ReturnType<typeof hunting.useHuntingActions>);
  const cache = new QueryClient();
  const link = fakeTrpcClient(vi.fn());
  const key = getQueryKey(testApi.profile.getUser, undefined, "query");
  const place = (longitude: number) =>
    cache.setQueryData(key, {
      userData: { longitude, latitude: 2, status: "AWAKE", sector: 1 },
    });
  const anchors = createMapAnchors();
  const updates = vi.fn();
  const at = (x: number) => ({ x, y: 2 });
  const hunt = {
    sector: 1,
    name: "Ferret",
    rank: "D RANK",
    contractId: "ferret",
    remaining: 3,
    track: at(3),
    approach: at(5),
    path: [at(4), at(5), at(6)],
    target: at(6),
    sign: "Small tracks",
    session: null,
  } as LocalHunt;
  const signRef = { current: undefined };
  const field = (trail: LocalHunt) => (
    <TrpcTestProviders client={link} queryClient={cache}>
      <Profiler id="trails" onRender={updates}>
        <HuntAction
          sector={1}
          moving={() => false}
          walk={vi.fn()}
          signRef={signRef}
          trails={[trail]}
        />
        <HuntTracks anchors={anchors} trails={[trail]} />
      </Profiler>
    </TrpcTestProviders>
  );
  const move = async (x: number) =>
    act(async () => {
      place(x);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  place(1);
  const view = render(field(hunt));
  try {
    expect(anchors.wanted().size).toBe(1);
    updates.mockClear();
    await move(2);
    expect(updates).not.toHaveBeenCalled();
    await move(3);
    expect(signRef.current).toBeDefined();
    expect(anchors.wanted().size).toBe(0);
    view.rerender(field({ ...hunt, track: at(7) }));
    expect(signRef.current).toBeUndefined();
    expect(anchors.wanted().size).toBe(1);
    const prepared = {
      ...hunt,
      session: { id: "hunt", version: 1, readyAt: new Date(0) },
    };
    view.rerender(field(prepared));
    expect(anchors.wanted().size).toBe(2);
    await move(4);
    expect(anchors.wanted().size).toBe(1);
    view.rerender(field({ ...prepared, path: [at(7), at(5), at(6)] }));
    expect(anchors.wanted().size).toBe(2);
    await move(5);
    expect(anchors.wanted().size).toBe(0);
    expect(view.getByRole("button", { name: "Hunt" })).toBeTruthy();
    view.rerender(field({ ...prepared, approach: at(9), path: [at(8), at(9), at(6)] }));
    expect(anchors.wanted().size).toBe(2);
    expect(view.getByRole("button", { name: "Approach" })).toBeTruthy();
  } finally {
    view.unmount();
    cache.clear();
  }
});
