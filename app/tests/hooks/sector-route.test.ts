import { afterEach, expect, it } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { useSectorRoute } from "@/hooks/useSectorRoute";
import { TerrainHex } from "@/libs/hexgrid";

afterEach(cleanup);

it.each([true, false])(
  "drops a walk on unrelated sector changes (globe travel: %s)",
  (isTraveling) => {
    const { result, rerender } = renderHook(
      (sector) => useSectorRoute(sector, null, isTraveling),
      {
        initialProps: 1,
      },
    );
    const route = result.current;
    route.originRef.current = new TerrainHex({ col: 4, row: 5 });
    route.animatedPositionRef.current = { x: 4, y: 5 };
    route.routeTargetRef.current = { sector: 1, x: 4, y: 5 };
    route.crossingSectorRef.current = isTraveling ? 2 : 3;
    route.pendingCrossRef.current = "east";
    route.pendingWorldTargetRef.current = { sector: 2, x: 0, y: 5 };

    rerender(2);
    expect(route.sectorRef.current).toBe(2);
    expect(route.originRef.current).toBeUndefined();
    expect(route.animatedPositionRef.current).toBeNull();
    expect(route.routeTargetRef.current).toBeNull();
    expect(route.crossingSectorRef.current).toBeNull();
    expect(route.pendingCrossRef.current).toBeNull();
    expect(route.pendingWorldTargetRef.current).toBeNull();
  },
);

it("keeps a border landing and the next leg while the profile catches up", () => {
  const { result, rerender } = renderHook((sector) => useSectorRoute(sector, null), {
    initialProps: 1,
  });
  const route = result.current;
  const landing = new TerrainHex({ col: 0, row: 5 });
  const destination = { sector: 3, x: 8, y: 2 };
  route.sectorRef.current = 2;
  route.originRef.current = landing;
  route.animatedPositionRef.current = { x: 0, y: 5 };
  route.routeTargetRef.current = { sector: 2, x: 0, y: 0 };
  route.pendingCrossRef.current = "north";
  route.pendingWorldTargetRef.current = destination;

  rerender(1);
  expect(route.sectorRef.current).toBe(2);
  rerender(2);
  expect(route.originRef.current).toBe(landing);
  expect(route.animatedPositionRef.current).toEqual({ x: 0, y: 5 });
  expect(route.routeTargetRef.current).toEqual({ sector: 2, x: 0, y: 0 });
  expect(route.pendingCrossRef.current).toBe("north");
  expect(route.pendingWorldTargetRef.current).toBe(destination);
});
