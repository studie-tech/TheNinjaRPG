import { useStore } from "jotai";
import { useLayoutEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import Link from "@/layout/Link";
import {
  COMBAT_TIMELINE_SELECTOR,
  type GuidedLessonStep,
  guidedLessonAtom,
} from "@/layout/tutorial/guidedLesson";
import { getActionPointCost, getRemainingCooldown } from "@/libs/combat/actions";
import { curriculum } from "@/libs/combat/curriculum";
import { currentLessonProgress, lessonJumpDistance } from "@/libs/combat/lessonActions";
import {
  feastRecoveryAttack,
  lessonConditions,
  lessonRetryReason,
} from "@/libs/combat/lessonGuidance";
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
    const progress = currentLessonProgress(battle, userId);
    const index = progress?.step ?? 0;
    const observing = battle.activeUserId !== userId;
    const guided = plan.chapter === "Genin" || hint === battle.id;
    const distance = oddQHexDistance(
      player.longitude,
      player.latitude,
      foe.longitude,
      foe.latitude,
    );
    const [expected, explanation] = plan.steps[index] ?? ["basicAttack", plan.tip];
    const retryReason = lessonRetryReason(
      lesson,
      index,
      battle.round,
      actions,
      player.actionPoints,
      distance,
    );
    const desired = actions.find((a) => a.id === (retryReason ? "flee" : expected));
    const shortJump =
      desired?.id === "replacementTechnique" &&
      distance > desired.range + lessonJumpDistance(lesson);
    const closing =
      shortJump || (desired?.target === "OTHER_USER" && distance > desired.range);
    const recovery =
      desired?.id === "ember"
        ? feastRecoveryAttack(
            desired,
            actions,
            battle.round,
            player.actionPoints,
            distance,
          )
        : undefined;
    const available = closing
      ? actions.find((a) => a.id === "move")
      : (recovery ?? desired);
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
    const conditions = lessonConditions(battle, userId, foe.userId);
    const statuses = [
      { label: "Tile", effects: conditions.tile },
      { label: "You", effects: conditions.player },
      { label: foe.username, effects: conditions.foe },
    ];
    const describeStep = () => {
      if (observing)
        return "Watch my move. Check your health and the timeline before replying.";
      // Only reveal named moves and corrective feedback when the player asks.
      if (!guided)
        return retryReason
          ? "You can’t finish within the remaining turns. Choose Leave lesson to try again."
          : (plan.challenge ?? plan.goal);
      if (shortJump)
        return "You’re too far away to land the jump. Move one step toward me and check your range.";
      if (retryReason) return retryReason;
      if (recovery)
        return "Ember Fang is cooling down. Use Basic Attack now so Feast gives you health and a shield for my reply.";
      // The next step can be legal later but unavailable on this turn.
      if (prompt?.id === "wait" && available && available.id !== "wait")
        return "Watch my reply. Check your effects before you try the next move.";
      if (progress?.feedback) return progress.feedback;
      if (closing)
        return "Your attack can’t reach from here. Move next to me first, then use the opening.";
      return explanation;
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
      if (!tile) {
        const pool = prompt.chakraCost
          ? ` + ${prompt.chakraCost} chakra`
          : prompt.staminaCost
            ? ` + ${prompt.staminaCost} stamina`
            : "";
        return `Choose ${prompt.name} · ${cost} AP${pool}`;
      }
      if (retryReason) return "Choose your own tile to leave the lesson.";
      if (prompt.id === "field") return "Place Cinder Field under Lemu.";
      if (reason === "end") return `Use ${prompt.name} on yourself.`;
      if (reason === "attack") return `Use ${prompt.name} on Lemu.`;
      return reason === "retreat"
        ? "Move back to the marked tile."
        : "Close the gap on the marked tile.";
    };
    const markField = !tile && conditions.tile.length > 0;
    const markTimeline =
      !markField &&
      (observing ||
        (lesson === "First Spar" && index === 2) ||
        (lesson === "Initiative" && index === 2) ||
        (lesson === "Pierce" && index === 1) ||
        (lesson === "Control" && index === 2));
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
          : markTimeline
            ? COMBAT_TIMELINE_SELECTOR
            : undefined,
      marks: markField
        ? [{ selector: "#tutorial-combat-field", label: "" }]
        : markTimeline && prompt
          ? [{ selector: COMBAT_TIMELINE_SELECTOR, label: "Timeline" }]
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
