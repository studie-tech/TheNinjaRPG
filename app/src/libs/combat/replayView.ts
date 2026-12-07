import { PRE_BATTLE_SOURCE_TYPES } from "@/drizzle/constants";
import type { BattleAction } from "@/drizzle/schema";
import { getDefaultBasicActions } from "@/libs/combat/actions";
import { getEffectMagnitude } from "@/libs/combat/power";
import type { ReturnedBattle, UserEffect } from "@/libs/combat/types";
import {
  getStatTypeLabels,
  hasEffectActivated,
  isEffectActive,
  isEffectEnabled,
} from "@/libs/combat/util";
import { stripHtmlPreview } from "@/utils/string";
import { isNegativeUserEffect, isPositiveUserEffect } from "@/validators/combat";

const BASIC_ACTION_ART = new Map(
  Object.values(getDefaultBasicActions(undefined)).map(({ id, name, image }) => [
    id,
    { name, image },
  ]),
);

const PRESENTATION_ONLY = new Set([
  "visual",
  "move",
  "flee",
  "clone",
  "summon",
  "injectjutsus",
  "activatesagemode",
]);

/** Innate and equipment sources stay passive regardless of their recorded duration. */
const PASSIVE_EFFECT_SOURCES = new Set([...PRE_BATTLE_SOURCE_TYPES, "bloodline"]);

/** Group this frame's effects by source and polarity without simulating future actions. */
export const replayFighterEffects = (battle: ReturnedBattle, userId: string) => {
  const groups = {
    active: {
      buffs: [] as UserEffect[],
      debuffs: [] as UserEffect[],
      other: [] as UserEffect[],
    },
    passive: {
      buffs: [] as UserEffect[],
      debuffs: [] as UserEffect[],
      other: [] as UserEffect[],
    },
    pending: [] as UserEffect[],
  };
  for (const effect of battle.usersEffects) {
    if (
      effect.targetId !== userId ||
      !isEffectActive(effect) ||
      PRESENTATION_ONLY.has(effect.type)
    )
      continue;
    if (!hasEffectActivated(effect) && !(effect.type === "seal" && !effect.isNew)) {
      groups.pending.push(effect);
      continue;
    }
    const group =
      effect.fromType && PASSIVE_EFFECT_SOURCES.has(effect.fromType)
        ? groups.passive
        : groups.active;
    const polarity = isPositiveUserEffect(effect)
      ? "buffs"
      : isNegativeUserEffect(effect)
        ? "debuffs"
        : "other";
    group[polarity].push(effect);
  }
  return groups;
};

/** Percentage-point totals describe active modifiers, never a predicted damage multiplier. */
export const replayDamageModifiers = (battle: ReturnedBattle, userId: string) => {
  const gear = battle.extraState.preBattleGearModifiers?.[userId];
  const result = {
    deals: {
      increase:
        (gear?.incDamageGivenFromGear ?? 0) + (gear?.incDamageGivenFromKeystone ?? 0),
      reduction: (gear?.drGivenFromGear ?? 0) + (gear?.drGivenFromKeystone ?? 0),
    },
    takes: {
      increase:
        (gear?.incDamageTakenFromGear ?? 0) + (gear?.incDamageTakenFromKeystone ?? 0),
      reduction: (gear?.drTakenFromGear ?? 0) + (gear?.drTakenFromKeystone ?? 0),
    },
  };
  for (const effect of battle.usersEffects) {
    if (
      effect.targetId !== userId ||
      effect.calculation !== "percentage" ||
      !hasEffectActivated(effect) ||
      !isEffectEnabled(effect, battle.usersEffects)
    )
      continue;
    const power = getEffectMagnitude(effect);
    if (!Number.isFinite(power)) continue;
    if (effect.type === "increasedamagegiven") result.deals.increase += power;
    if (effect.type === "decreasedamagegiven") result.deals.reduction += power;
    if (effect.type === "increasedamagetaken") result.takes.increase += power;
    if (effect.type === "decreasedamagetaken") result.takes.reduction += power;
  }
  return result;
};

/** Keep settled originals on the replay field while respecting fleeing, hidden actors and replaced boss forms. */
export const replayFieldBattle = (battle: ReturnedBattle): ReturnedBattle => {
  const usersState = battle.usersState.map((user) =>
    user.leftBattle &&
    user.isOriginal &&
    !user.isSummon &&
    !user.hidden &&
    !user.fledBattle &&
    !user.risesAgain
      ? { ...user, leftBattle: false }
      : user,
  );
  return usersState.some((user, index) => user !== battle.usersState[index])
    ? { ...battle, usersState }
    : battle;
};

/** A terminal reward-only tail stays in the full log without becoming another replay action. */
export const replayTimelineEntries = <
  Entry extends Pick<BattleAction, "actionId" | "appliedEffects" | "replay">,
>(
  entries: Entry[],
): Entry[] => {
  const final = entries.at(-1)?.replay;
  if (final?.kind !== "step" || !final.complete) return entries;
  let end = entries.length;
  while (end > 1) {
    const entry = entries[end - 1];
    if (!entry) break;
    const record = entry.replay;
    if (
      entry.actionId !== "unknown" ||
      entry.appliedEffects.length ||
      record?.kind !== "step" ||
      record.action ||
      record.fields ||
      record.effects ||
      record.ground ||
      record.gear ||
      record.villages ||
      record.clans
    )
      break;
    const onlySettlement = Object.values(record.users ?? {}).every(
      (change) =>
        change &&
        !change.unset?.length &&
        Object.entries(change.set ?? {}).every(
          ([key, value]) => key === "leftBattle" && value === true,
        ),
    );
    if (!onlySettlement) break;
    end--;
  }
  return end === entries.length ? entries : entries.slice(0, end);
};

/** Use immutable cast metadata when present; historical descriptions remain public fallbacks. */
export const replayActionDetails = (
  entry: Pick<BattleAction, "replay" | "actionId" | "description"> & {
    actionImage?: string | null;
  },
  actorName?: string,
) => {
  if (entry.replay?.kind === "step" && entry.replay.action) return entry.replay.action;
  const basic = BASIC_ACTION_ART.get(entry.actionId);
  const description = stripHtmlPreview(entry.description)
    .split(". It is now ")[0]
    ?.trim();
  const actorPrefix = actorName ? `: ${actorName}` : undefined;
  const name =
    actorPrefix && description?.includes(actorPrefix)
      ? description.split(actorPrefix)[0]
      : description?.split(": ")[0];
  return {
    name: basic?.name ?? (name || "Action"),
    image: basic?.image ?? entry.actionImage ?? undefined,
    apCost: undefined,
  };
};

/** A cast can remove its own actor; its preceding public frame still identifies the action owner. */
export const replayActionActor = (
  battle: ReturnedBattle | undefined,
  previous: ReturnedBattle | undefined,
  userId: string | undefined,
) => {
  const current = battle?.usersState.find((user) => user.userId === userId);
  if (current) return current.hidden ? undefined : current;
  return previous?.usersState.find((user) => user.userId === userId && !user.hidden);
};

/** Preserve the selectors that make a modifier conditional instead of implying it affects every hit. */
export const replayEffectScope = (effect: UserEffect) =>
  [
    ...("generalTypes" in effect ? (effect.generalTypes ?? []) : []),
    ...("masteryTypes" in effect ? (effect.masteryTypes ?? []) : []),
    ...("elements" in effect ? (effect.elements ?? []) : []),
    ...("poolsAffected" in effect ? (effect.poolsAffected ?? []) : []),
    ...getStatTypeLabels(effect),
  ].join(", ");

/** Concise names match the combat effect vocabulary while separating concatenated tag names. */
export const replayEffectLabel = (effect: UserEffect) => {
  const words: Record<string, string> = {
    damagegiven: "damage given",
    damagetaken: "damage taken",
    maxpools: "maximum pools",
    poolcost: "pool cost",
    stat: "stat",
    mastery: "mastery",
    cooldown: "cooldown",
    potency: "potency",
    heal: "healing",
    range: "range",
    aggro: "enmity",
  };
  const match = /^(increase|decrease)(.+)$/.exec(effect.type);
  if (match)
    return `${match[1] === "increase" ? "Increase" : "Decrease"} ${words[match[2] ?? ""] ?? match[2]}`;
  return (
    effect.type.charAt(0).toUpperCase() +
    effect.type.slice(1).replace(/prevent$/, " prevention")
  );
};
