"use client";

import { useEffect, useRef, useState } from "react";
import { isBattleHotkeyBlocked, toHotkey } from "@/libs/combat/hotkeys";
import {
  getTutorialFightNudge,
  TUTORIAL_COMBAT_TILE_ID,
  type TutorialCombatOption,
  type TutorialFightPointer,
  type TutorialFightPress,
} from "@/libs/tutorial";

/**
 * Lemu's answer to a press in a guided fight that does not do what the lesson asks: a
 * dimmed or unavailable action, the Action Point bar, the field before the highlighted
 * action, or a strike out of reach. The lessons that show the fight before its guided turn
 * answer only that last one. A tap, a keyboard press on an action and its battle hotkey
 * count alike, and the press itself still reaches the fight. The answer stays beside the
 * lesson the press leaves on screen (a dimmed action it selects keeps the lesson's call to
 * action) until the lesson or the battle moves on. `key` grows with every answer, so the
 * same words replay their animation.
 */
export const useTutorialFightNudge = ({
  guide,
  step,
}: {
  /** The guided battle the player fights by hand; undefined outside one. */
  guide?: {
    version: number;
    isPlayersTurn: boolean;
    distanceToEnemy: number | null;
    options: readonly TutorialCombatOption[];
    selectedActionId?: string;
    isIntro?: boolean;
  };
  /** The lesson on screen, whose highlighted control the answer points to. */
  step?: { id: string; title: string; action?: string; elementIds?: string[] };
}) => {
  const [nudge, setNudge] = useState<FightNudge & { moment?: string }>();
  // What an answer is about: the lesson's words and the battle they describe.
  const moment = step
    ? `${step.id}:${step.title}:${step.action ?? ""}:${guide?.version ?? ""}`
    : "";
  const pointsAt = getFightPointer(step?.elementIds);
  const latest = useRef({ guide, pointsAt, moment });
  useEffect(() => {
    latest.current = { guide, pointsAt, moment };
  });
  const isActive = !!guide;
  useEffect(() => {
    if (!isActive) {
      // A cancelled frame must not leave an answer that matches any future lesson.
      setNudge((shown) => (shown?.moment === undefined ? undefined : shown));
      return;
    }
    let frame = 0;
    const answer = (press: TutorialFightPress | undefined) => {
      const { guide: current, pointsAt: pointer } = latest.current;
      if (!press || !current) return;
      const text = getTutorialFightNudge({ press, pointsAt: pointer, ...current });
      if (!text) return;
      setNudge((previous) => ({ key: (previous?.key ?? 0) + 1, text }));
      // The answer belongs to the moment its press leads to, such as the lesson after a
      // dimmed action it selected, which is on screen by the next frame.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setNudge((shown) => shown && { ...shown, moment: latest.current.moment }),
      );
    };
    // Capture, so the press is read as the lesson stood before it acts.
    const onClick = (event: MouseEvent) =>
      answer(event.target instanceof Element ? getFightPress(event.target) : undefined);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (isBattleHotkeyBlocked(event)) return;
      const key = toHotkey(event.key);
      const tile = key ? getHotkeyTile(key) : undefined;
      answer(tile ? getFightPress(tile) : undefined);
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isActive]);
  return isActive && nudge && (nudge.moment ?? moment) === moment
    ? { key: nudge.key, text: nudge.text }
    : undefined;
};

/** What a guided fight's lesson highlights, read from the elements it points at. */
export const getFightPointer = (
  elementIds: readonly string[] | undefined,
): TutorialFightPointer | undefined => {
  if (elementIds?.includes(TUTORIAL_COMBAT_TILE_ID)) return { kind: "tile" };
  const tile = elementIds?.find(
    (id) => id.startsWith(ACTION_TILE_PREFIX) && id !== ACTION_POINTS_ID,
  );
  return tile
    ? { kind: "action", actionId: tile.slice(ACTION_TILE_PREFIX.length) }
    : undefined;
};

/**
 * Which control of the fight a press landed on. The selected action is the player's to put
 * down, and the buttons inside the controls (an action's details, the bar's settings and
 * battle focus) answer for themselves; they count as none.
 */
export const getFightPress = (target: Element): TutorialFightPress | undefined => {
  const tile = target.closest(`[id^="${ACTION_TILE_PREFIX}"]`);
  const control = target.closest("button, a[href], [role='button']");
  if (tile?.id === ACTION_POINTS_ID)
    return control ? undefined : { kind: "actionPoints" };
  if (tile) {
    // The action's own button is the one that says whether it is selected.
    const action = tile.querySelector("button[aria-pressed]");
    if (control && control !== action) return undefined;
    if (action?.getAttribute("aria-pressed") === "true") return undefined;
    return { kind: "action", actionId: tile.id.slice(ACTION_TILE_PREFIX.length) };
  }
  if (control || !target.closest(`#${FIELD_ID}`)) return undefined;
  return { kind: "field" };
};

/** The tile of the action that shows this battle hotkey on its badge. */
const getHotkeyTile = (key: string) =>
  Array.from(document.querySelectorAll(`[id^="${ACTION_TILE_PREFIX}"]`)).find(
    (tile) => tile.querySelector("kbd")?.textContent?.trim().toLowerCase() === key,
  );

/** Lemu's answer, and its count so far. */
type FightNudge = { key: number; text: string };

const ACTION_TILE_PREFIX = "tutorial-combat-action-";
const ACTION_POINTS_ID = "tutorial-combat-action-timer";
const FIELD_ID = "tutorial-combat-field";
