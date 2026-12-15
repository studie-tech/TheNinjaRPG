import { useStore } from "jotai";
import { useLayoutEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import Link from "@/layout/Link";
import {
  type GuidedLessonStep,
  guidedLessonAtom,
} from "@/layout/tutorial/guidedLesson";
import { curriculum } from "@/libs/combat/curriculum";
import type { CombatAction, ReturnedBattle } from "@/libs/combat/types";
import { oddQHexDistance } from "@/libs/hexgrid";
import { TUTORIAL_COMBAT_TILE_ID } from "@/libs/tutorial";

/** Follow committed actions so reloading the field restores the current instruction. */
export function useCombatLesson(
  battle: ReturnedBattle | null | undefined,
  userId: string,
  actions: CombatAction[],
  selected?: string,
) {
  const store = useStore();
  const [hint, setHint] = useState<string>();
  const guidance = useMemo(() => {
    const lesson = battle?.extraState.combatLesson;
    if (!battle || !lesson) return;
    const player = battle.usersState.find((u) => u.userId === userId);
    const foe = battle.usersState.find((u) => u.isAi);
    if (!player || !foe) return;
    const plan = curriculum[lesson];
    const progress = battle.extraState.lessonProgress;
    const index = progress?.step ?? 0;
    const observing = battle.activeUserId !== userId;
    const guided = plan.chapter === "Genin" || hint === battle.id;
    const distance = oddQHexDistance(
      player.longitude,
      player.latitude,
      foe.longitude,
      foe.latitude,
    );
    const expected = plan.steps[index] ?? "basicAttack";
    const desired = actions.find((a) => a.id === expected);
    const closing = desired?.target === "OTHER_USER" && distance > desired.range;
    const available = closing ? actions.find((a) => a.id === "move") : desired;
    const action =
      available &&
      available.actionCostPerc <= player.actionPoints &&
      battle.round - (available.lastUsedRound ?? -10) >= available.cooldown
        ? available
        : actions.find((a) => a.id === "wait");
    const prompt = guided && !observing ? action : undefined;
    const reason =
      prompt?.target === "SELF"
        ? "end"
        : prompt?.target === "EMPTY_GROUND"
          ? lesson === "Recovery"
            ? "retreat"
            : "move"
          : "attack";
    const tile =
      prompt && prompt.id !== "wait" && selected === prompt.id
        ? ({ reason, actionId: prompt.id } as const)
        : undefined;
    const spar = [
      "Your bars show health, chakra and stamina. Actions spend action points (AP). Move next to your partner to attack.",
      "Check the AP and stamina costs. A basic attack reaches an adjacent tile.",
      "The timeline shows your strike. History shows damage dealt. Defensive Stance targets you and takes effect next turn.",
      "You can end a turn with AP left. Watch the rival act and your AP refresh.",
      "Your AP has refreshed. Finish the fight with another strike.",
    ];
    const step: GuidedLessonStep = {
      id: `${battle.id}-${battle.round}-${index}-${prompt?.id}-${!!tile}`,
      eyebrow: `${plan.chapter} · Round ${battle.round} of ${plan.rounds}`,
      title: plan.title,
      progress: {
        position: Math.min(index + 1, plan.steps.length),
        total: plan.steps.length,
      },
      lead: observing
        ? "Watch your opponent act. Check your health and the battle history before replying."
        : (progress?.feedback ??
          (lesson === "First Spar" ? spar[index] : guided ? plan.tip : plan.goal)),
      action: observing
        ? "Watch the timeline."
        : tile
          ? reason === "end"
            ? "Tap your fighter."
            : reason === "attack"
              ? "Tap your rival’s tile."
              : "Tap the highlighted tile."
          : prompt
            ? `Choose ${prompt.name}.`
            : undefined,
      target: tile
        ? `#${TUTORIAL_COMBAT_TILE_ID}`
        : prompt
          ? `#tutorial-combat-action-${prompt.id}`
          : undefined,
      marks:
        lesson === "First Spar"
          ? [
              {
                selector:
                  index === 2
                    ? "[data-combat-timeline]"
                    : "#tutorial-combat-action-timer",
                label: index === 2 ? "Timeline" : "Turn and AP",
              },
            ]
          : undefined,
      footer:
        plan.chapter !== "Genin" ? (
          <Button size="sm" onClick={() => setHint(guided ? undefined : battle.id)}>
            {guided ? "Hide hints" : "Show hints"}
          </Button>
        ) : lesson === "Removal" || lesson === "Prevention" ? (
          <div className="flex gap-3 underline">
            {["clearable", "cleansable", "prevent"].map((key) => (
              <Link key={key} href={`/guide/${key}-tags`} target="_blank">
                {key}
              </Link>
            ))}
          </div>
        ) : undefined,
    };
    return { step, tile };
  }, [battle, userId, actions, selected, hint]);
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
