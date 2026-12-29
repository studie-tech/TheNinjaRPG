import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as sector from "@/hooks/useSectorVillage";
import { useTaverns } from "@/hooks/useTaverns";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const render = (role: string | null, playsAsPlayer = false, globalEnabled = true) => {
  const villageQuery = vi.fn((_input: unknown, _options: { enabled: boolean }) => ({
    data: [{ name: "Hyorin", type: "VILLAGE" }],
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    village: { getAll: { useQuery: villageQuery } },
    misc: {
      getGlobalTavernEnabled: {
        useQuery: () => ({ data: globalEnabled, isPending: false }),
      },
    },
  });
  vi.spyOn(sector, "useSectorVillage").mockReturnValue({
    sectorVillage: undefined,
    isLoading: false,
  } as never);
  const user = {
    role,
    playsAsPlayer,
    village: { type: "VILLAGE", name: "Akikaze" },
    villageId: "v1",
  } as never;
  const { result } = renderHook(() => useTaverns(role ? user : null));
  return {
    taverns: result.current.availTaverns,
    isStaff: result.current.isStaff,
    enabled: villageQuery.mock.calls[0]?.[1].enabled,
  };
};

it("excludes disabled Global and cached staff taverns until the user loads", () => {
  expect(render(null, false, false)).toEqual({
    taverns: ["Syndicate"],
    isStaff: false,
    enabled: false,
  });
});

it("loads the village list only for staff, who can open every village tavern", () => {
  expect(render("USER")).toEqual({
    taverns: ["Global", "Akikaze"],
    isStaff: false,
    enabled: false,
  });
  expect(render("MODERATOR")).toEqual({
    taverns: ["Global", "Akikaze", "Hyorin"],
    isStaff: true,
    enabled: true,
  });
});

it("gives staff who play as a regular player the taverns a player has", () => {
  expect(render("MODERATOR", true)).toEqual(render("USER"));
  expect(render("MODERATOR", true, false)).toEqual(render("USER", false, false));
  expect(render("MODERATOR", false, false).taverns).toContain("Global");
});
