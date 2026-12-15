import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import {
  COMBAT_LAYOUT_COMPONENTS,
  DEFAULT_LAYOUT_ORDER,
  useAutoCombatSetting,
  useCombatPreferences,
} from "@/hooks/combat";
import * as media from "@/hooks/useMediaQuery";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

beforeEach(() => {
  installBrowserGlobals({ events: ["CustomEvent"] });
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("uses mobile tabs and history only until the player makes a choice", () => {
  const viewport = vi.spyOn(media, "useMediaQuery").mockReturnValue(false);
  const { result, rerender, unmount } = renderHook(useCombatPreferences);
  expect(result.current.useTabs).toBe(false);
  viewport.mockReturnValue(true);
  rerender();
  expect(result.current.useTabs).toBe(true);
  expect(result.current.showBattleLog).toBe(true);
  act(() => result.current.toggleBattleLog());
  act(() => result.current.toggleUseTabs());
  unmount();
  const restored = renderHook(useCombatPreferences);
  expect(restored.result.current.useTabs).toBe(false);
  expect(restored.result.current.showBattleLog).toBe(false);
  act(() => restored.result.current.toggleUseTabs());
  viewport.mockReturnValue(false);
  restored.rerender();
  expect(restored.result.current.useTabs).toBe(true);
  expect(restored.result.current.showBattleLog).toBe(false);
});

it("respects stored off values and custom panel order on phones", () => {
  vi.spyOn(media, "useMediaQuery").mockReturnValue(true);
  window.localStorage.setItem("combatUseTabs", "false");
  window.localStorage.setItem("combatShowBattleLog", "true");
  window.localStorage.setItem("combatShowTimeline", "false");
  const saved = renderHook(useCombatPreferences);
  expect(saved.result.current).toMatchObject({
    useTabs: false,
    showBattleLog: true,
    showTimeline: false,
  });
  saved.unmount();
  window.localStorage.clear();
  const order = [...DEFAULT_LAYOUT_ORDER].reverse();
  window.localStorage.setItem("combatLayoutOrder", JSON.stringify(order));
  const custom = renderHook(useCombatPreferences);
  expect(custom.result.current).toMatchObject({ useTabs: false, layoutOrder: order });
});

it("restores the desktop panel preference independently of battle focus", () => {
  const first = renderHook(useCombatPreferences);
  expect(first.result.current.battleFocus).toBe(false);
  expect(first.result.current.swapFocusPanels).toBe(false);
  act(() => first.result.current.setSwapFocusPanels(true));
  act(() => first.result.current.setBattleFocus(false));
  first.unmount();

  const restored = renderHook(useCombatPreferences);
  expect(restored.result.current.swapFocusPanels).toBe(true);
  expect(restored.result.current.battleFocus).toBe(false);
  act(() => restored.result.current.setBattleFocus(true));
  expect(restored.result.current.swapFocusPanels).toBe(true);
  restored.unmount();
  expect(renderHook(useCombatPreferences).result.current.battleFocus).toBe(true);
});

it.each([
  ["toggleGridNumbers", "showGridNumbers", "showGridNumbers", false],
  ["toggleHexOutlines", "showHexOutlines", "combatShowHexOutlines", false],
  ["toggleSmallActions", "useSmallActions", "combatSmallActions", false],
  ["toggleBattleLog", "showBattleLog", "combatShowBattleLog", false],
  ["toggleTimeline", "showTimeline", "combatShowTimeline", true],
  ["toggleAggro", "showAggro", "combatShowAggro", true],
  ["toggleBasicActions", "showBasicActions", "combatShowBasicActions", true],
  ["toggleUseTabs", "useTabs", "combatUseTabs", false],
] as const)("%s flips %s under its storage key", (toggle, value, key, initial) => {
  const { result } = renderHook(useCombatPreferences);
  expect(result.current[value]).toBe(initial);
  act(() => result.current[toggle]());
  expect(result.current[value]).toBe(!initial);
  expect(JSON.parse(window.localStorage.getItem(key) ?? "null")).toBe(!initial);
  act(() => result.current[toggle]());
  expect(result.current[value]).toBe(initial);
});

it("orders the layout by component and restores a copy after a change", () => {
  expect(DEFAULT_LAYOUT_ORDER).toEqual(
    COMBAT_LAYOUT_COMPONENTS.map((component) => component.id),
  );
  expect(DEFAULT_LAYOUT_ORDER).toEqual([
    "timer",
    "battlefield",
    "actions",
    "timeline",
    "battlelog",
  ]);
  const { result } = renderHook(useCombatPreferences);
  act(() => result.current.setLayoutOrder(["battlelog", "timer"]));
  expect(result.current.layoutOrder).toEqual(["battlelog", "timer"]);
  act(() => result.current.resetLayoutOrder());
  expect(result.current.layoutOrder).toEqual(DEFAULT_LAYOUT_ORDER);
  expect(result.current.layoutOrder).not.toBe(DEFAULT_LAYOUT_ORDER);
});

it("stores the resource bar visibility", () => {
  const { result } = renderHook(useCombatPreferences);
  expect(result.current.resourceBarsVisibility).toBe("mobile-only");
  act(() => result.current.setResourceBarsVisibility("off"));
  expect(result.current.resourceBarsVisibility).toBe("off");
  expect(
    JSON.parse(window.localStorage.getItem("combatResourceBarsVisibility") ?? "null"),
  ).toBe("off");
});

/** Serve a stored profile and capture the cache patch and saved preferences. */
const mockAutoCombatProfile = (stored?: Record<string, boolean>) => {
  const updateUser = vi.fn(async () => true);
  const mutate = vi.fn();
  mockUserContextValue({ data: stored as never, updateUser });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    profile: { updatePreferences: { useMutation: () => ({ mutate }) } },
  });
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { updateUser, mutate, wrapper };
};

it.each([
  ["defaultAutoCombat", true],
  ["defaultPvpAutoCombat", false],
] as const)("falls back to %s=%s before the profile loads", (preference, fallback) => {
  const { wrapper } = mockAutoCombatProfile();
  const { result } = renderHook(() => useAutoCombatSetting(preference), { wrapper });
  expect(result.current[0]).toBe(fallback);
});

it("reads and saves only the PvP opt-in for the PvP preference", () => {
  const { updateUser, mutate, wrapper } = mockAutoCombatProfile({
    defaultAutoCombat: true,
    defaultPvpAutoCombat: false,
  });
  const { result } = renderHook(() => useAutoCombatSetting("defaultPvpAutoCombat"), {
    wrapper,
  });
  expect(result.current[0]).toBe(false);
  act(() => result.current[1](true));
  expect(updateUser).toHaveBeenCalledWith({ defaultPvpAutoCombat: true });
  expect(mutate).toHaveBeenCalledWith({ defaultPvpAutoCombat: true });
});

it("keeps the non-PvP preference as the default", () => {
  const { updateUser, mutate, wrapper } = mockAutoCombatProfile({
    defaultAutoCombat: false,
    defaultPvpAutoCombat: true,
  });
  const { result } = renderHook(() => useAutoCombatSetting(), { wrapper });
  expect(result.current[0]).toBe(false);
  act(() => result.current[1](true));
  expect(updateUser).toHaveBeenCalledWith({ defaultAutoCombat: true });
  expect(mutate).toHaveBeenCalledWith({ defaultAutoCombat: true });
});
