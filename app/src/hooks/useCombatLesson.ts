import { useStore } from "jotai";
import { useLayoutEffect, useMemo } from "react";
import {
  type GuidedLessonStep,
  guidedLessonAtom,
} from "@/layout/tutorial/guidedLesson";
import { getDefaultBasicActions } from "@/libs/combat/actions";
import type { ReturnedBattle } from "@/libs/combat/types";
import { oddQHexDistance } from "@/libs/hexgrid";
import { TUTORIAL_COMBAT_TILE_ID } from "@/libs/tutorial";

/** Follow committed actions so reloading the field restores the current instruction. */
export function useCombatLesson(
  battle: ReturnedBattle | null | undefined,
  userId: string,
  selected?: string,
) {
  const store = useStore();
  const guidance = useMemo(
    () =>
      battle?.extraState.combatLesson
        ? getLessonGuidance(battle, userId, selected)
        : undefined,
    [battle, userId, selected],
  );
  useLayoutEffect(() => {
    if (!battle || !guidance) return;
    const id = `academy-${battle.id}`;
    store.set(guidedLessonAtom, { id, step: guidance.step });
    return () => {
      if (store.get(guidedLessonAtom)?.id === id) store.set(guidedLessonAtom, null);
    };
  }, [store, battle, guidance]);
  return guidance?.tile;
}

function getLessonGuidance(
  battle: ReturnedBattle,
  userId: string,
  selected?: string,
):
  | {
      step: GuidedLessonStep;
      tile?: { reason: "attack" | "move" | "end"; actionId: string };
    }
  | undefined {
  const player = battle.usersState.find((u) => u.userId === userId && !u.isAi);
  const foe = battle.usersState.find((u) => u.isAi);
  if (!player || !foe) return;
  const used = (id: string) =>
    player.basicActions?.some((action) => action.id === id && action.lastUsedRound > 0);
  if (battle.extraState.combatLesson === "Tinman") {
    return {
      step: {
        id: `tinman-${battle.round}`,
        eyebrow: "Combat puzzle",
        title: "Breaking Tinman's Defense",
        lead: used("clear")
          ? "Check Tinman's effects. Take advantage of the opening."
          : "Tinman's defense reduces incoming damage. Inspect his effects. Which action removes a benefit from an opponent?",
        action: used("clear")
          ? "Finish the fight with Basic Attack."
          : battle.round > 1
            ? "Hint — Cleanse helps you. Clear targets an opponent."
            : "Remove the defense and defeat Tinman.",
      },
    };
  }
  const coach = (
    position: number,
    title: string,
    lead: string,
    action: string,
    actionId?: string,
    reason?: "attack" | "move" | "end",
  ) => {
    const tile =
      actionId && reason && selected === actionId ? { reason, actionId } : undefined;
    return {
      step: {
        id: `spar-${position}-${tile ? "tile" : "action"}`,
        eyebrow: "Your First Spar",
        progress: { position, total: 6 },
        title,
        lead,
        action,
        target: tile
          ? `#${TUTORIAL_COMBAT_TILE_ID}`
          : actionId
            ? `#tutorial-combat-action-${actionId}`
            : undefined,
      },
      tile,
    };
  };
  if (battle.activeUserId !== userId)
    return coach(
      5,
      "Watch the reply",
      "Your opponent can spend action points too. Watch your health and check the attack in History.",
      "Your action points refresh next round.",
    );
  const attacked = used("basicAttack");
  if (attacked && battle.round > 1)
    return coach(
      6,
      "Finish the spar",
      "Your action points have refreshed. Use what you learned to close the distance and land another strike.",
      "Defeat your sparring partner.",
    );
  if (
    !attacked &&
    oddQHexDistance(player.longitude, player.latitude, foe.longitude, foe.latitude) > 1
  )
    return coach(
      1,
      "Move into range",
      "Your bars show health, chakra and stamina. Actions also spend action points (AP). A basic strike reaches an adjacent tile.",
      "Choose Move, then tap the highlighted tile.",
      "move",
      "move",
    );
  if (!attacked)
    return coach(
      2,
      "Strike your partner",
      "Look at the AP and stamina costs before you attack.",
      "Select Basic Attack, then tap your partner.",
      "basicAttack",
      "attack",
    );
  if (
    !used("defensiveStance") &&
    player.actionPoints >=
      getDefaultBasicActions(player).basicDefensiveStance.actionCostPerc
  )
    return coach(
      3,
      "Prepare for the reply",
      "History shows how much damage you dealt. Defensive Stance targets you and reduces incoming damage.",
      "Choose Defensive Stance, then tap yourself.",
      "defensiveStance",
      "end",
    );
  return coach(
    4,
    "Hand over the turn",
    "Check the effects on your fighter. You can finish your turn even with AP left.",
    "Select End Turn.",
    "wait",
  );
}
