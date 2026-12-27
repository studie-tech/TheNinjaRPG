"use client";
import { createContext, type RefObject, useContext, useLayoutEffect } from "react";

/** A running game owns the sector viewport until its playfield unmounts. */
export const WorldStageContext = createContext<((active: boolean) => void) | null>(
  null,
);

/** The topmost world frame can hand Escape to its game before cancelling dismissal. */
export type WorldStageEscape = (event: KeyboardEvent) => void;
export const WorldStageEscapeContext =
  createContext<RefObject<WorldStageEscape | null> | null>(null);

/** Register before paint without reparenting the renderer or resetting the run. */
export function useWorldStage(active = true) {
  const setStage = useContext(WorldStageContext);
  useLayoutEffect(() => {
    if (!active || !setStage) return;
    setStage(true);
    return () => setStage(false);
  }, [active, setStage]);
  return active && !!setStage;
}

/** The sector owns the return shortcut. Active tables resume from the Kessen hub. */
export const MinimizeKessenContext = createContext<(() => void) | null>(null);
