import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as hunting from "@/hooks/useHuntingActions";
import type { LocalHunt } from "@/hooks/useHuntTrails";
import { HuntAction } from "@/layout/map/HuntAction";
import { huntingAllowanceLabel } from "@/libs/hunting/contracts";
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
