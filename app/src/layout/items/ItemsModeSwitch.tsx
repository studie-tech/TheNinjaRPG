"use client";

import { House, Sparkles, Swords } from "lucide-react";
import { ModeSwitch } from "@/layout/ModeSwitch";

/**
 * What the Items page shows: the worn gear, the look over it, or, with a home, its storage.
 * It keeps its place at the top left in every mode. Phones pin it once it has scrolled away
 * (`onBack`): there each is an icon over its word, and the active one leads back up.
 */
export function ItemsModeSwitch({
  mode,
  hasHome,
  onChange,
  onBack,
}: {
  mode: ItemsMode;
  hasHome: boolean;
  onChange: (mode: ItemsMode) => void;
  /** Pinned: the active mode was pressed, which leads to the top of the page. */
  onBack?: () => void;
}) {
  return (
    <ModeSwitch
      modes={MODES.filter((entry) => hasHome || entry.value !== "home")}
      mode={mode}
      onChange={onChange}
      onBack={onBack}
      backTo={mode === "gear" ? "full view" : "top"}
    />
  );
}

const MODES = [
  { value: "gear", label: "Gear", icon: Swords },
  { value: "look", label: "Look", icon: Sparkles },
  { value: "home", label: "Home", icon: House },
] as const;

export type ItemsMode = (typeof MODES)[number]["value"];
