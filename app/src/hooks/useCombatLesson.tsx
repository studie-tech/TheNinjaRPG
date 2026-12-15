import { useStore } from "jotai";
import { useLayoutEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import Link from "@/layout/Link";
import {
  type GuidedLessonStep,
  guidedLessonAtom,
} from "@/layout/tutorial/guidedLesson";
import { getActionPointCost, getRemainingCooldown } from "@/libs/combat/actions";
import { curriculum } from "@/libs/combat/curriculum";
import { lessonConditions } from "@/libs/combat/lessonGuidance";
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
    const cost = getActionPointCost(userId, battle, available);
    const cooldown = available ? getRemainingCooldown(available, battle.round) : 0;
    const action =
      available && cost <= player.actionPoints && !cooldown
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
    const conditions = lessonConditions(battle, userId, foe.userId);
    const statuses = [
      { label: "Tile", effects: conditions.tile },
      { label: "You", effects: conditions.player },
      { label: foe.username, effects: conditions.foe },
    ];
    const describeStep = () => {
      if (observing)
        return "Watch Lemu act. Check your health and the timeline before replying.";
      if (progress?.feedback) return progress.feedback;
      if (!guided) return plan.goal;
      if (lesson === "First Spar") return spar[index] ?? plan.tip;
      if (lesson === "Ground")
        return conditions.tile.length
          ? "The glowing hex damages Lemu. If she moves, the fire stays behind."
          : "Cast on Lemu’s hex. Watch the ground under her feet, then strike.";
      if (lesson === "Control" && index === 2)
        return "Bind took away Lemu’s action points. Check the timeline. You can attack again before she can respond.";
      return plan.tip;
    };
    const instruction = () => {
      if (observing) return "Watch the timeline.";
      if (!prompt) return;
      if (prompt.id === "wait") {
        if (available && cooldown)
          return `${available.name} is cooling down. End turn.`;
        if (cost > player.actionPoints) return `Need ${cost} AP. End turn to refresh.`;
        return "Choose End Turn.";
      }
      if (!tile) return `Choose ${prompt.name} · ${cost} AP`;
      if (prompt.id === "field") return "Place Cinder Field under Lemu.";
      if (reason === "end") return `Use ${prompt.name} on yourself.`;
      if (reason === "attack") return `Use ${prompt.name} on Lemu.`;
      return reason === "retreat"
        ? "Move back to the marked tile."
        : "Close the gap on the marked tile.";
    };
    const step: GuidedLessonStep = {
      id: `${battle.id}-${battle.round}-${index}-${prompt?.id}-${!!tile}`,
      eyebrow: `${plan.chapter} · Round ${battle.round} of ${plan.rounds}`,
      title: plan.title,
      progress: {
        position: Math.min(index + 1, plan.steps.length),
        total: plan.steps.length,
      },
      lead: (
        <>
          {describeStep()}
          {statuses.map(
            ({ label, effects }) =>
              effects.length > 0 && (
                <span key={label} className="mt-1 block text-sm">
                  <strong className="mr-1 rounded bg-amber-900 px-1.5 py-0.5 text-white">
                    {label}
                  </strong>
                  {effects.join(" • ")}
                </span>
              ),
          )}
        </>
      ),
      action: instruction(),
      target: tile
        ? `#${TUTORIAL_COMBAT_TILE_ID}`
        : prompt
          ? `#tutorial-combat-action-${prompt.id}`
          : undefined,
      marks:
        !tile && conditions.tile.length
          ? [{ selector: "#tutorial-combat-field", label: "" }]
          : observing ||
              (lesson === "First Spar" && index === 2) ||
              (lesson === "Pierce" && index === 1) ||
              (lesson === "Control" && index === 2)
            ? [{ selector: "[data-combat-timeline]", label: "Timeline" }]
            : prompt &&
                !tile &&
                ["First Spar", "Supplies", "Sequence", "Instant"].includes(lesson)
              ? [{ selector: "#tutorial-combat-action-timer", label: "Turn and AP" }]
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
