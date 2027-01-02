import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { useGameLocation, useGameMenu } from "@/hooks/useGameMenu";
import * as sector from "@/hooks/useSectorVillage";
import { chatMentionsAtom, chatTavernActivityAtom } from "@/libs/chatPanel";
import * as routing from "@/utils/routing";
import * as context from "@/utils/UserContext";

const store = getDefaultStore();
let mutedConversationIds: string[] = [];
let unmutedTavernIds: string[] = [];

beforeEach(() => {
  mutedConversationIds = [];
  unmutedTavernIds = ["global", "akikaze"];
  store.set(chatMentionsAtom, {});
  store.set(chatTavernActivityAtom, {});
  vi.spyOn(context, "useUserDataSelector").mockImplementation(((
    select: (user: unknown) => unknown,
  ) => ({
    data: select({
      sector: 1,
      village: { sector: 1 },
      villageId: "v1",
      isOutlaw: false,
      status: "AWAKE",
      longitude: 0,
      latitude: 0,
      chatMuted: false,
      mutedConversationIds,
      unmutedTavernIds,
    }),
  })) as never);
  vi.spyOn(context, "useUserInfo").mockReturnValue({ notifications: [] } as never);
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/profile");
  vi.spyOn(sector, "useSectorVillage").mockReturnValue({
    sectorVillage: undefined,
    isLoading: false,
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  store.set(chatMentionsAtom, {});
  store.set(chatTavernActivityAtom, {});
});

const tavernCount = () => {
  const { result } = renderHook(() => useGameMenu());
  return result.current.systems.find((link) => link.href === "/tavern")
    ?.notificationCount;
};

it("hides an ally's location and buildings while both World War sides are alive", () => {
  const host = { villageId: "host", warHealth: 100, eliminatedAt: null };
  const user = {
    userId: "visitor",
    sector: 2,
    longitude: 1,
    latitude: 2,
    village: { sector: 1 },
    villageId: "guest",
    activeWars: [
      {
        type: "WORLD_WAR",
        status: "ACTIVE",
        participants: [{ ...host, villageId: "guest" }, host],
      },
    ],
  };
  vi.spyOn(context, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select(user as never) }) as never,
  );
  vi.spyOn(sector, "useSectorVillage").mockReturnValue({
    sectorVillage: {
      id: "host",
      relationshipA: [{ villageIdA: "host", villageIdB: "guest", status: "ALLY" }],
      structures: [{ id: "arena", route: "/battlearena", longitude: 1, latitude: 2 }],
    },
  } as never);
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
  const { result, rerender } = renderHook(() => useGameMenu());
  expect(result.current.location).toBeUndefined();
  host.warHealth = 0;
  rerender();
  expect(result.current.location?.href).toBe("/battlearena");
});

it("counts new tavern messages on the menu's Tavern entry", () => {
  store.set(chatTavernActivityAtom, { global: 3, akikaze: 2 });
  store.set(chatMentionsAtom, { global: 1 });
  expect(tavernCount()).toBe(5);
});

it("leaves muted taverns out of the menu count", () => {
  unmutedTavernIds = ["global"];
  store.set(chatTavernActivityAtom, { global: 3, akikaze: 2 });
  expect(tavernCount()).toBe(3);
});

it("counts only pings while every tavern is muted, as it starts", () => {
  unmutedTavernIds = [];
  store.set(chatTavernActivityAtom, { global: 3, akikaze: 2 });
  store.set(chatMentionsAtom, { akikaze: 1 });
  expect(tavernCount()).toBe(1);
});

it("keeps the village shortcut stable while management links the building underfoot", () => {
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
  vi.spyOn(sector, "useSectorVillage").mockReturnValue({
    sectorVillage: {
      name: "Horizon",
      type: "VILLAGE",
      relationshipA: [],
      relationshipB: [],
      structures: [
        { id: "bank", route: "/bank", longitude: 0, latitude: 0, name: "Bank" },
      ],
    },
    isLoading: false,
  } as never);
  const { result } = renderHook(() => [
    useGameLocation("village")?.href,
    useGameMenu().location?.href,
  ]);
  expect(result.current).toEqual(["/village", "/bank"]);
});
