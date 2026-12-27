"use client";

import { Atom, LockKeyhole } from "lucide-react";
import { createContext, useContext } from "react";
import { useLocalStorage } from "@/hooks/localstorage";
import {
  getExtraShortcut,
  MOBILE_NAV_OPTIONS,
  type MobileNavConfig,
} from "@/libs/mobileNavConfig";

export const worldShortcutOptions = [
  ...MOBILE_NAV_OPTIONS,
  { id: "jutsus", name: "Jutsus", href: "/jutsus", icon: Atom },
];

export const WorldShortcutsContext = createContext<{
  slots: string[];
  setShortcut: (id: string, next: string) => void;
  reset: () => void;
} | null>(null);

/** Keep the dock, wheel and settings on the same per-character shortcut list. */
export function WorldShortcutsProvider({
  userId,
  config,
  children,
}: {
  userId: string;
  config: MobileNavConfig;
  children: React.ReactNode;
}) {
  const [saved, save] = useLocalStorage<string[]>(`world-dock-${userId}`, []);
  const defaults = [
    ...config.left,
    "jutsus",
    getExtraShortcut(config),
    ...config.right,
  ];
  const free = ["travel", "profile", "inbox", "items", "settings", "tavern"].find(
    (id) => !defaults.includes(id),
  );
  defaults.splice(5, 0, free ?? "bank");
  const pins =
    Array.isArray(saved) &&
    saved.length === 7 &&
    new Set(saved).size === 7 &&
    saved.every((id) => worldShortcutOptions.some((o) => o.id === id))
      ? saved
      : defaults;
  const slots = [...pins.slice(0, 3), "activity", ...pins.slice(3)];

  // Picking an occupied shortcut exchanges the two positions.
  const setShortcut = (id: string, next: string) =>
    save(pins.map((pin) => (pin === id ? next : pin === next ? id : pin)));
  return (
    <WorldShortcutsContext value={{ slots, setShortcut, reset: () => save([]) }}>
      {children}
    </WorldShortcutsContext>
  );
}

/** Edit numbered pins in place, keeping Activity in its dedicated fourth slot. */
export function WorldShortcutEditor() {
  const shortcuts = useContext(WorldShortcutsContext);
  if (!shortcuts) return null;
  return (
    <fieldset className="world-shortcuts">
      <legend className="sr-only">Numbered shortcut assignments</legend>
      <div className="flex items-center justify-between gap-2">
        <strong>Dock shortcuts</strong>
        <button
          type="button"
          className="min-h-9 underline underline-offset-2"
          onClick={shortcuts.reset}
        >
          Restore defaults
        </button>
      </div>
      <div className="world-grid">
        {shortcuts.slots.map((id, i) => (
          <div key={i + 1}>
            <span aria-hidden>{i + 1}</span>
            {id === "activity" ? (
              <span className="flex items-center gap-2" title="Shortcut 4 is fixed">
                Activity <LockKeyhole size={13} aria-label="Fixed shortcut" />
              </span>
            ) : (
              <select
                value={id}
                aria-label={`Shortcut ${i + 1}`}
                onChange={(event) => shortcuts.setShortcut(id, event.target.value)}
              >
                {worldShortcutOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs opacity-80">
        Choose Pins on the shortcut wheel.
        <span className="hidden pointer-fine:inline">
          {" "}
          Press R to open it or use 1–8 directly.
        </span>
      </p>
    </fieldset>
  );
}
