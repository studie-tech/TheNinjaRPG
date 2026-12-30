import {
  IMG_BASIC_ATTACK,
  IMG_BASIC_CLEANSE,
  IMG_BASIC_CLEAR,
  IMG_BASIC_DEFENSIVE_STANCE,
  IMG_BASIC_FLEE,
  IMG_BASIC_HEAL,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_OFFENSIVE_STANCE,
  IMG_BASIC_REPLACEMENT_TECHNIQUE,
  IMG_BASIC_WAIT,
} from "@/drizzle/constants";

/**
 * Battle hotkeys bind a key to an action id, never to a slot: the action list
 * changes mid-fight (stealth, disarm, summon prevention), so a slot-based key
 * would silently fire a different action. Jutsu loadouts hold the keys for their
 * jutsu and the basic actions; item loadouts hold the keys for their items.
 */
export type HotkeyMap = Record<string, string>;

export type HotkeyKind = "jutsu" | "item";

/** Keys that can be bound: letters, digits and a few punctuation keys. */
export const HOTKEY_KEYS = [
  ..."abcdefghijklmnopqrstuvwxyz",
  ..."0123456789",
  "-",
  "=",
  "[",
  "]",
  ";",
  "'",
  ",",
  ".",
  "/",
] as const;

/** Basic actions that can carry a key, in the order players see them. */
export const BASIC_HOTKEY_ACTIONS = [
  { id: "basicAttack", name: "Basic Attack", image: IMG_BASIC_ATTACK },
  { id: "move", name: "Move", image: IMG_BASIC_MOVE },
  { id: "basicHeal", name: "Basic Heal", image: IMG_BASIC_HEAL },
  { id: "meditate", name: "Meditate", image: IMG_BASIC_MEDITATE },
  { id: "clear", name: "Clear", image: IMG_BASIC_CLEAR },
  { id: "cleanse", name: "Cleanse", image: IMG_BASIC_CLEANSE },
  {
    id: "offensiveStance",
    name: "Offensive Stance",
    image: IMG_BASIC_OFFENSIVE_STANCE,
  },
  {
    id: "defensiveStance",
    name: "Defensive Stance",
    image: IMG_BASIC_DEFENSIVE_STANCE,
  },
  {
    id: "replacementTechnique",
    name: "Replacement Technique",
    image: IMG_BASIC_REPLACEMENT_TECHNIQUE,
  },
  { id: "flee", name: "Flee", image: IMG_BASIC_FLEE },
  { id: "wait", name: "End Turn", image: IMG_BASIC_WAIT },
] as const;

/** Keys the basics start with; a loadout's own entries override them. */
export const DEFAULT_BASIC_HOTKEYS: HotkeyMap = {
  wait: "w",
  move: "m",
  basicAttack: "a",
  basicHeal: "h",
};

export const MAX_LOADOUT_HOTKEYS = 60;

/** Normalize a keyboard event key, or undefined when it cannot be bound. */
export const toHotkey = (key: string): string | undefined => {
  const lower = key.length === 1 ? key.toLowerCase() : key;
  return (HOTKEY_KEYS as readonly string[]).includes(lower) ? lower : undefined;
};

/** Match the setup controls and key badges' `not-any-pointer-fine:hidden` rule. */
export const hasFinePointer = () => window.matchMedia("(any-pointer: fine)").matches;

/** Ignore touch-generated context menus even when a mouse or trackpad is available. */
export const canSetHotkeys = (event: { nativeEvent: Event }) =>
  hasFinePointer() && (event.nativeEvent as PointerEvent).pointerType !== "touch";

/** Leave typing, Radix controls and open overlays to their own keyboard handling. */
export const isBattleHotkeyBlocked = (event: KeyboardEvent): boolean => {
  if (event.defaultPrevented) return true;
  const target = event.target;
  if (
    target instanceof Element &&
    target.closest(
      "input, textarea, select, [contenteditable='true'], [role='combobox'], [role='listbox'], [role='option'], [role='menu'], [role='menuitem']",
    )
  )
    return true;
  // Radix popovers use role=dialog; select options are portalled outside them.
  // The battle dialog hosts shortcuts; every other dialog still suspends them.
  return !!document.querySelector(
    "[role='dialog']:not([data-battle-focus-dialog]):not([data-state='closed']), [role='alertdialog']:not([data-state='closed']), [role='listbox']:not([data-state='closed']), [role='menu']:not([data-state='closed'])",
  );
};

/**
 * Bind `key` to `actionId` within one loadout's map; "" removes the binding.
 * Any other action in the same map that held the key loses it.
 */
export const assignHotkey = (
  map: HotkeyMap,
  actionId: string,
  key: string,
  defaults: HotkeyMap = {},
) => {
  const effective = { ...defaults, ...map };
  const displaced = key
    ? Object.keys(effective).filter((id) => id !== actionId && effective[id] === key)
    : [];
  const next: HotkeyMap = { ...map, [actionId]: key };
  for (const id of displaced) next[id] = "";
  // Drop entries that just restate a default or clear a non-default.
  for (const [id, value] of Object.entries(next)) {
    if ((defaults[id] ?? "") === value) delete next[id];
  }
  return { map: next, displaced };
};

/** Find a key used by the other kind in any saved loadout, including basic defaults. */
export const findLoadoutHotkeyConflict = (
  kind: HotkeyKind,
  map: HotkeyMap,
  otherLoadouts: { name: string; hotkeys: HotkeyMap | null }[],
) => {
  const keys = new Set(
    Object.values(kind === "jutsu" ? { ...DEFAULT_BASIC_HOTKEYS, ...map } : map).filter(
      Boolean,
    ),
  );
  // Basic actions remain available even before a jutsu loadout has been created.
  const loadouts =
    kind === "item" && otherLoadouts.length === 0
      ? [{ name: "", hotkeys: {} }]
      : otherLoadouts;
  for (const [index, loadout] of loadouts.entries()) {
    const otherMap =
      kind === "item"
        ? { ...DEFAULT_BASIC_HOTKEYS, ...loadout.hotkeys }
        : (loadout.hotkeys ?? {});
    for (const [actionId, key] of Object.entries(otherMap)) {
      if (key && keys.has(key)) {
        const label = kind === "item" ? "jutsu" : "item";
        return {
          actionId,
          key,
          loadoutName: `${label} loadout "${loadout.name || `Loadout ${index + 1}`}"`,
        };
      }
    }
  }
  return undefined;
};

/**
 * Effective bindings for a battle: basic defaults, then the active jutsu
 * loadout, then the active item loadout. Returns both lookup directions; a key
 * claimed twice across the two loadouts goes to the jutsu loadout.
 */
export const resolveHotkeys = (
  jutsuMap: HotkeyMap | null | undefined,
  itemMap: HotkeyMap | null | undefined,
) => {
  const byAction: HotkeyMap = {};
  const byKey: HotkeyMap = {};
  const add = (map: HotkeyMap) => {
    for (const [actionId, key] of Object.entries(map)) {
      if (!key || byKey[key] || byAction[actionId]) continue;
      byAction[actionId] = key;
      byKey[key] = actionId;
    }
  };
  add({ ...DEFAULT_BASIC_HOTKEYS, ...(jutsuMap ?? {}) });
  add(itemMap ?? {});
  return { byAction, byKey };
};
