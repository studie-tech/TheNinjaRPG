"use client";

import { type GameLayoutId, getGameLayout } from "@/libs/gameLayouts";
import { safeLocalStorageGetItem } from "@/utils/storage";

export type ColorTheme = "light" | "dark";

/** Resolve the layout tone before hydration, or read the current document when mounted. */
export const getEffectiveColorTheme = (activeLayout?: GameLayoutId): ColorTheme => {
  if (activeLayout) {
    const layout = getGameLayout(activeLayout);
    if (!layout.supportsColorMode) return layout.tone;
    const theme = safeLocalStorageGetItem("theme");
    return theme === "light" || theme === "dark" ? theme : layout.tone;
  }
  return typeof document !== "undefined" &&
    document.documentElement.classList.contains("dark")
    ? "dark"
    : "light";
};

/** Choose a contrasting text color for the effective layout theme. */
export const getEffectiveThemeTextColor = (
  activeLayout?: GameLayoutId,
): "#FFFFFF" | "#000000" => {
  return getEffectiveColorTheme(activeLayout) === "dark" ? "#FFFFFF" : "#000000";
};
