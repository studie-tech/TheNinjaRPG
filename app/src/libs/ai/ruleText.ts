import { TAG_LABELS } from "@/libs/combat/tagLabels";
import {
  type AiRuleType,
  type AvailableTarget,
  getAiBasicAction,
  isEnmityTarget,
  type ZodAllAiAction,
  type ZodAllAiCondition,
} from "@/validators/ai";

/** Plain names for rule targets, written to follow "on" or "towards". */
export const TARGET_LABELS: Record<AvailableTarget | "COORDINATE", string> = {
  SELF: "myself",
  CLOSEST_OPPONENT: "the closest opponent",
  RANDOM_OPPONENT: "a random opponent",
  LOWEST_HEALTH_OPPONENT: "the opponent with the least health",
  HIGHEST_MAX_HEALTH_OPPONENT: "the opponent with the most max health",
  HIGHEST_ENMITY_OPPONENT: "the opponent with the most aggro",
  LOWEST_ENMITY_OPPONENT: "the opponent with the least aggro",
  // Protect missions mark allies the other side has to defend.
  PROTECTED_ALLY: "the closest opponent under protection",
  // A fighter counts as its own ally, standing closest to itself.
  CLOSEST_ALLY: "the closest ally (myself)",
  RANDOM_ALLY: "a random ally (can be me)",
  HIGHEST_MAX_HEALTH_ALLY: "the ally with the most max health (can be me)",
  LOWEST_MAX_HEALTH_ALLY: "the ally with the least max health (can be me)",
  EMPTY_GROUND_CLOSEST_TO_OPPONENT: "the free tile closest to an opponent",
  EMPTY_GROUND_CLOSEST_TO_SELF: "the free tile closest to me",
  BARRIER_BETWEEN: "the barrier between us",
  BARRIER_BLOCKING_CLOSEST_OPPONENT: "the barrier blocking the closest opponent",
  COORDINATE: "a chosen tile",
};

/** Short names for condition types, as menu choices and card titles. */
export const CONDITION_LABELS: Record<ZodAllAiCondition["type"], string> = {
  health_below: "Low health",
  distance_higher_than: "Far from a target",
  distance_lower_than: "Close to a target",
  specific_round: "On certain rounds",
  round_greater_than: "After a round",
  round_lower_than: "Before a round",
  does_not_have_summon: "No summon out",
  player_within_range: "Enemy player in range",
  summon_within_range: "Enemy summon in range",
  has_effect: "I have an effect",
  target_has_effect: "A target has an effect",
};

/** Short names for action types, as menu choices. */
export const ACTION_LABELS: Record<ZodAllAiAction["type"], string> = {
  move_towards_opponent: "Move towards",
  end_turn: "End my turn",
  use_specific_jutsu: "Use a jutsu",
  use_basic_action: "Use a basic action",
  use_random_jutsu: "Use a random jutsu",
  use_highest_power_jutsu: "Use my strongest jutsu with an effect",
  use_specific_item: "Use an item",
  use_random_item: "Use a random item",
  use_highest_power_item: "Use my strongest item with an effect",
  use_highest_power_action: "Use my strongest action with an effect",
  use_combo_action: "Use a combo",
};

/** A readable name for a combat effect type, in lower case for use inside a sentence. */
export const effectLabel = (type: string) =>
  TAG_LABELS[type as keyof typeof TAG_LABELS] ?? type;

/** One condition as a short clause, values included. */
const describeCondition = (condition: ZodAllAiCondition): string => {
  switch (condition.type) {
    case "health_below":
      return `my health is below ${shown(condition.value)}%`;
    case "distance_higher_than":
      return `${targetText(condition)} is at least ${pathDistance(condition.value)}`;
    case "distance_lower_than":
      return `${targetText(condition)} is at most ${pathDistance(condition.value)}`;
    case "specific_round":
      return `it is round ${roundList(condition.value)}`;
    case "round_greater_than":
      return `it is after round ${shown(condition.value)}`;
    case "round_lower_than":
      return `it is before round ${shown(condition.value)}`;
    case "does_not_have_summon":
      return "I have no summon out";
    case "player_within_range":
      return `an enemy player is ${tileRange(condition)} away`;
    case "summon_within_range":
      return `an enemy summon is ${tileRange(condition)} away`;
    case "has_effect":
      return `I have ${effectPower(condition)}`;
    case "target_has_effect":
      return condition.target === "SELF"
        ? `I have ${effectPower(condition)}`
        : `${targetText(condition)} has ${effectPower(condition)}`;
  }
};

/** A straight-line distance range in tiles, read as one distance when both ends match. */
const tileRange = ({ minRange, maxRange }: { minRange: number; maxRange: number }) =>
  minRange === maxRange && Number.isFinite(minRange)
    ? `exactly ${shown(minRange)} ${minRange === 1 ? "tile" : "tiles"}`
    : `${shown(minRange)} to ${shown(maxRange)} tiles`;

/** The "when" half of a rule: its conditions joined with "and", or "Always". */
export const describeConditions = (rule: Pick<AiRuleType, "conditions">) =>
  rule.conditions.length === 0
    ? "Always"
    : `When ${rule.conditions.map(describeCondition).join(" and ")}`;

/**
 * What an action still needs chosen before it can be saved: battles skip an action without its
 * jutsu, item or combo steps.
 */
export const unpickedChoice = (action: ZodAllAiAction) => {
  if ("jutsuId" in action && !action.jutsuId) return "a jutsu";
  if ("itemId" in action && !action.itemId) return "an item";
  if ("comboIds" in action && action.comboIds.length === 0) return "the combo steps";
  return undefined;
};

/** One action as a sentence, with the saved jutsu and item names filled in. */
export const describeAction = (
  action: ZodAllAiAction,
  nameOf: (id: string) => string | undefined,
): string => {
  const target = "target" in action ? targetText(action) : "";
  const on = target ? ` on ${target}` : "";
  switch (action.type) {
    case "move_towards_opponent":
      return `Move towards ${target}`;
    case "end_turn":
      return "End my turn";
    case "use_specific_jutsu":
      return `Use ${
        action.jutsuId
          ? (nameOf(action.jutsuId) ?? "an unavailable jutsu")
          : "a jutsu (choose one)"
      }${on}`;
    case "use_specific_item":
      return `Use ${
        action.itemId
          ? (nameOf(action.itemId) ?? "an unavailable item")
          : "an item (choose one)"
      }${on}`;
    case "use_basic_action": {
      const basic = getAiBasicAction(action.actionId);
      // Self-targeted basic actions act on the fighter whatever the rule's target.
      return `Use ${basic?.name ?? action.actionId}${basic?.selfTarget ? "" : on}`;
    }
    case "use_random_jutsu":
      return `Use a random jutsu${on}`;
    case "use_random_item":
      return `Use a random item${on}`;
    case "use_highest_power_jutsu":
      return `Use my strongest jutsu with ${effectLabel(action.effect)}${on}`;
    case "use_highest_power_item":
      return `Use my strongest item with ${effectLabel(action.effect)}${on}`;
    case "use_highest_power_action":
      return `Use my strongest action with ${effectLabel(action.effect)}${on}`;
    case "use_combo_action":
      return action.comboIds.length
        ? `Use the combo ${action.comboIds
            .map((id) => nameOf(id) ?? "an unavailable step")
            .join(" → ")}${on}`
        : `Use a combo (choose its steps)${on}`;
  }
};

/** A condition's or action's target, with its place in the aggro order or its tile. */
const targetText = (entry: {
  target: keyof typeof TARGET_LABELS;
  enmityRank?: number;
  coordinates?: { longitude: number; latitude: number };
}) => {
  const label = TARGET_LABELS[entry.target];
  if (isEnmityTarget(entry.target) && (entry.enmityRank ?? 1) !== 1) {
    return label.replace("with the ", `with the ${ordinal(entry.enmityRank ?? 1)} `);
  }
  const { longitude, latitude } = entry.coordinates ?? {};
  return entry.target === "COORDINATE" &&
    Number.isInteger(longitude) &&
    Number.isInteger(latitude)
    ? `tile (${longitude}, ${latitude})`
    : label;
};

/** "2nd", "3rd"; a placeholder while the number is blank. */
const ordinal = (value: number) => {
  if (!Number.isInteger(value)) return "…";
  const teens = value % 100 >= 11 && value % 100 <= 13;
  return `${value}${(!teens && ["th", "st", "nd", "rd"][value % 10]) || "th"}`;
};

/** "3", "3 or 5", "1, 3 or 5". */
const roundList = (rounds: number[]) => {
  const names = rounds.map(shown);
  const last = names.pop();
  return names.length ? `${names.join(", ")} or ${last}` : `${last ?? "…"}`;
};

/** At zero power no effect is required, but a ranked or protected target may be missing. */
const effectPower = ({
  effectType,
  threshold,
}: {
  effectType: string;
  threshold: number;
}) =>
  !(threshold <= 0)
    ? `${effectLabel(effectType)} with at least ${shown(threshold)} power`
    : `${effectLabel(effectType)} (effect optional at power 0)`;

/** Multi-tile fighters use direct distance between their nearest occupied tiles. */
export const edgeDistance = (distance: number) =>
  `${shown(distance)} ${distance === 1 ? "tile" : "tiles"} edge to edge`;

/** Only single-tile paths include the starting tile in the stored threshold. */
const pathDistance = (distance: number) => {
  const steps = distance - 1;
  return `${shown(steps)} ${steps === 1 ? "step" : "steps"} away (${edgeDistance(distance)} if either fighter spans multiple tiles)`;
};

/** A number as typed, or a placeholder while its field is blank or invalid. */
const shown = (value: number) => (Number.isFinite(value) ? String(value) : "…");
