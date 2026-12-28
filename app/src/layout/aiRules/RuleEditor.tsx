"use client";

import { Plus, X } from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "@/components/ui/multi-select";
import { NumberInput } from "@/components/ui/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchSelect } from "@/layout/SearchSelect";
import {
  ACTION_LABELS,
  CONDITION_LABELS,
  edgeDistance,
  effectLabel,
  TARGET_LABELS,
} from "@/libs/ai/ruleText";
import { capitalizeFirstLetter } from "@/utils/string";
import {
  AI_BASIC_ACTIONS,
  AiActionTypes,
  AiConditionTypes,
  type AiRuleType,
  AvailableActionTargets,
  AvailableEffectTypes,
  AvailableTargets,
  aiCoordinatesSchema,
  aiRoundNumbersSchema,
  enmityRankSchema,
  getActionSchema,
  getAiBasicAction,
  getConditionSchema,
  isEnmityTarget,
  type ZodAllAiAction,
  type ZodAllAiCondition,
} from "@/validators/ai";
import { NEGATIVE_USER_EFFECT_TYPES } from "@/validators/combat";

/** The "When" conditions and "Then" action of one rule, edited in place. */
export const RuleEditor: React.FC<RuleEditorProps> = (props) => {
  const { rule, canEdit, onChange } = props;
  const conditionsRef = useRef<HTMLElement>(null);
  const conditionCount = useRef(rule.conditions.length);
  // The first edit brings up the floating save bar; the new condition stays clear of it.
  useEffect(() => {
    if (rule.conditions.length > conditionCount.current) {
      conditionsRef.current
        ?.querySelector("[data-add-condition]")
        ?.scrollIntoView({ block: "nearest" });
    }
    conditionCount.current = rule.conditions.length;
  }, [rule.conditions.length]);
  return (
    <div className="flex flex-col gap-5 px-4 pb-5 @xl:pl-[60px]">
      <section
        ref={conditionsRef}
        aria-label="When"
        className="flex min-w-0 flex-col gap-2"
      >
        <h4 className="text-sm font-semibold">When</h4>
        {rule.conditions.length === 0 && (
          <p className="text-muted-foreground text-sm">
            No conditions, so this rule always applies.
          </p>
        )}
        {rule.conditions.map((condition, conditionIndex) => (
          <ConditionCard
            key={conditionIndex}
            condition={condition}
            number={conditionIndex + 1}
            canEdit={canEdit}
            onChange={(update) =>
              onChange((current) => ({
                ...current,
                conditions: current.conditions.map((entry, index) =>
                  index === conditionIndex ? update(entry) : entry,
                ),
              }))
            }
            onRemove={() => {
              onChange((current) => ({
                ...current,
                conditions: current.conditions.filter(
                  (_, index) => index !== conditionIndex,
                ),
              }));
              conditionsRef.current
                ?.querySelector<HTMLElement>("[data-add-condition]")
                ?.focus();
            }}
          />
        ))}
        {canEdit && (
          <AddCondition
            onAdd={(type) =>
              onChange((current) => ({
                ...current,
                conditions: [...current.conditions, getConditionSchema(type).parse({})],
              }))
            }
          />
        )}
      </section>
      <section aria-label="Then" className="flex min-w-0 flex-col gap-3">
        <h4 className="text-sm font-semibold">Then</h4>
        <ActionFields {...props} />
      </section>
      {canEdit && props.groups.length > 0 && (
        <LabelledField label="Group">
          <PlainSelect
            label="Group"
            disabled={!canEdit}
            value={rule.group?.id ?? NO_GROUP}
            options={[
              { value: NO_GROUP, label: "No group" },
              ...props.groups.map((group) => ({
                value: group.id,
                label: group.name.trim() || "Unnamed group",
              })),
            ]}
            onChange={(id) => {
              const group = props.groups.find((entry) => entry.id === id);
              onChange((current) => ({ ...current, group }));
              props.onGroupChange?.(group?.id);
            }}
          />
        </LabelledField>
      )}
    </div>
  );
};

/** One condition: its short name and a remove button, then a phrase with its values. */
const ConditionCard: React.FC<{
  condition: ZodAllAiCondition;
  /** Position among the rule's conditions, naming its controls for assistive technology. */
  number: number;
  canEdit: boolean;
  onChange: (update: (condition: ZodAllAiCondition) => ZodAllAiCondition) => void;
  onRemove: () => void;
}> = ({ condition, number, canEdit, onChange, onRemove }) => {
  const name = CONDITION_LABELS[condition.type];
  return (
    <div className="bg-background rounded-md border px-3 py-2">
      <div className="flex min-h-[44px] items-center gap-2">
        <span className="grow text-sm font-medium">
          {/* A connector, not part of the name, so the name keeps its capital. */}
          {number > 1 && (
            <span className="text-muted-foreground mr-1 text-xs font-normal uppercase">
              and{" "}
            </span>
          )}
          {name}
        </span>
        {canEdit && (
          <Button
            variant="ghost"
            size="icon"
            className="size-[44px] shrink-0 focus-visible:ring-2"
            aria-label={`Remove condition ${number}: ${name}`}
            onClick={onRemove}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        )}
      </div>
      <ConditionPhrase
        condition={condition}
        name={(label) => `Condition ${number} ${label}`}
        canEdit={canEdit}
        onChange={onChange}
      />
    </div>
  );
};

/** The natural phrase a condition reads as, with its values as inputs. */
const ConditionPhrase: React.FC<{
  condition: ZodAllAiCondition;
  /** The accessible name of one of this condition's inputs. */
  name: (label: string) => string;
  canEdit: boolean;
  onChange: (update: (condition: ZodAllAiCondition) => ZodAllAiCondition) => void;
}> = ({ condition, name, canEdit, onChange }) => {
  const rangeAlertId = useId();
  const set = (field: string, value: string | number) =>
    onChange((current) => ({ ...current, [field]: value }) as ZodAllAiCondition);
  const number = (
    field: string,
    value: number,
    label: string,
    {
      offset = 0,
      ...input
    }: Pick<
      React.ComponentProps<typeof NumberInput>,
      "min" | "max" | "aria-invalid"
    > & {
      offset?: number;
    },
  ) => (
    <NumberInput
      {...input}
      aria-label={name(label)}
      aria-describedby={input["aria-invalid"] ? rangeAlertId : undefined}
      disabled={!canEdit}
      className="h-[44px] w-[72px] px-2 text-sm focus-visible:ring-2"
      value={value - offset}
      onValueChange={(next) => set(field, next + offset)}
    />
  );
  const target = (current: { target: string; enmityRank?: number }) => (
    <>
      <PlainSelect
        label={name("target")}
        disabled={!canEdit}
        value={current.target}
        options={
          condition.type === "target_has_effect"
            ? targetOptions(EFFECT_TARGETS, current.target, { SELF: "I" })
            : targetOptions(DISTANCE_TARGETS, current.target)
        }
        onChange={(next) => onChange((entry) => withTarget(entry, next))}
      />
      <AggroRank
        entry={current}
        label={name("aggro rank")}
        canEdit={canEdit}
        onChange={(rank) => set("enmityRank", rank)}
      />
    </>
  );
  const effect = (effectType: string, threshold: number) => (
    <>
      <PlainSelect
        label={name("effect")}
        disabled={!canEdit}
        value={effectType}
        options={effectOptions(AvailableEffectTypes)}
        onChange={(next) => set("effectType", next)}
      />
      <span>with at least</span>
      {number("threshold", threshold, "minimum power", { min: 0, max: 100 })}
      <span>power</span>
    </>
  );
  const phrase = (children: React.ReactNode, hint?: string) => (
    <>
      <div className="flex flex-wrap items-center gap-2 pb-1 text-sm">{children}</div>
      {hint && <p className="text-muted-foreground pb-1 text-sm">{hint}</p>}
    </>
  );
  // Path distances count the fighter's own tile; steps leave it out.
  const steps = { min: 0, offset: 1 };
  const effectHint = "At power 0, no effect is required.";
  switch (condition.type) {
    case "health_below":
      return phrase(
        <>
          <span>My health is below</span>
          {number("value", condition.value, "health percentage", { min: 1 })}
          <span>%</span>
        </>,
      );
    case "distance_higher_than":
    case "distance_lower_than": {
      const bound = condition.type === "distance_higher_than" ? "at least" : "at most";
      return phrase(
        <>
          {target(condition)}
          <span>is {bound}</span>
          {number("value", condition.value, "steps", steps)}
          <span>{condition.value - 1 === 1 ? "step away" : "steps away"}</span>
        </>,
        `Steps follow the shortest path around obstacles. If either fighter spans multiple tiles, the limit is ${bound} ${edgeDistance(condition.value)}.`,
      );
    }
    case "specific_round":
      return (
        <RoundsInput
          label={name("rounds")}
          value={condition.value}
          canEdit={canEdit}
          onChange={(value) =>
            onChange((current) =>
              current.type === "specific_round" ? { ...current, value } : current,
            )
          }
        />
      );
    case "round_greater_than":
    case "round_lower_than":
      return phrase(
        <>
          <span>
            It is {condition.type === "round_greater_than" ? "after" : "before"} round
          </span>
          {number("value", condition.value, "round", { min: 1 })}
        </>,
      );
    case "does_not_have_summon":
      return phrase(<span>I have no summon out</span>);
    case "player_within_range":
    case "summon_within_range": {
      const isReversed = condition.minRange > condition.maxRange;
      const range = { min: 0, "aria-invalid": isReversed || undefined };
      const isPlayer = condition.type === "player_within_range";
      return (
        <>
          {phrase(
            <>
              <span>An enemy {isPlayer ? "player" : "summon"} is</span>
              {number("minRange", condition.minRange, "minimum range", range)}
              <span>to</span>
              {number("maxRange", condition.maxRange, "maximum range", range)}
              <span>tiles away</span>
            </>,
            `Straight-line tiles, so next to me is 1.${isPlayer ? " Counts fighters a player controls, not AIs or summons." : ""}`,
          )}
          {isReversed && (
            <Problem id={rangeAlertId}>
              Minimum range must not exceed maximum range.
            </Problem>
          )}
        </>
      );
    }
    case "has_effect":
      return phrase(
        <>
          <span>I have</span>
          {effect(condition.effectType, condition.threshold)}
        </>,
        effectHint,
      );
    case "target_has_effect":
      return phrase(
        <>
          {target(condition)}
          <span>{condition.target === "SELF" ? "have" : "has"}</span>
          {effect(condition.effectType, condition.threshold)}
        </>,
        effectHint,
      );
  }
};

/** A menu of condition types that adds the chosen one with its default values. */
const AddCondition: React.FC<{
  onAdd: (type: ZodAllAiCondition["type"]) => void;
}> = ({ onAdd }) => (
  <Select value="" onValueChange={(type) => onAdd(type as ZodAllAiCondition["type"])}>
    <SelectTrigger
      aria-label="Add condition"
      data-add-condition
      className="min-h-[44px] w-fit gap-2 border-dashed text-sm"
    >
      <Plus className="h-4 w-4" aria-hidden />
      <span>Add condition</span>
    </SelectTrigger>
    <SelectContent>
      {(AiConditionTypes as ZodAllAiCondition["type"][]).map((type) => (
        <SelectItem key={type} value={type} className="min-h-[44px]">
          {CONDITION_LABELS[type]}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

/** Comma-separated rounds, keeping unfinished text until it is corrected. */
const RoundsInput: React.FC<{
  label: string;
  value: number[];
  canEdit: boolean;
  onChange: (value: number[]) => void;
}> = ({ label, value, canEdit, onChange }) => {
  const alertId = useId();
  // Incomplete entries stay blank when a closed rule is opened again.
  const savedText = value
    .map((round) => (Number.isFinite(round) ? round : ""))
    .join(", ");
  const [draft, setDraft] = useState({ source: value, text: savedText });
  const isValid = aiRoundNumbersSchema.safeParse(value).success;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 pb-1 text-sm">
        <span>It is round</span>
        <Input
          aria-label={label}
          aria-invalid={!isValid || undefined}
          aria-describedby={isValid ? undefined : alertId}
          className="h-[44px] w-[140px] px-2 text-sm focus-visible:ring-2"
          disabled={!canEdit}
          placeholder="1, 3, 5"
          value={draft.source === value ? draft.text : savedText}
          onChange={(event) => {
            const text = event.target.value;
            const rounds = text
              .split(",")
              .map((part) => (part.trim() === "" ? Number.NaN : Number(part.trim())));
            setDraft({ source: rounds, text });
            onChange(rounds);
          }}
        />
      </div>
      {isValid ? (
        <p className="text-muted-foreground pb-1 text-sm">
          Separate several rounds with commas, such as 1, 3, 5.
        </p>
      ) : (
        <Problem id={alertId}>
          Enter at least one positive whole round number, separated by commas.
        </Problem>
      )}
    </>
  );
};

/** Which opponent in the aggro order an aggro target picks; nothing for other targets. */
const AggroRank: React.FC<{
  entry: { target: string; enmityRank?: number };
  label: string;
  canEdit: boolean;
  onChange: (rank: number) => void;
}> = ({ entry, label, canEdit, onChange }) => {
  if (!isEnmityTarget(entry.target)) return null;
  const rank = entry.enmityRank ?? 1;
  return (
    <div className="flex w-full flex-col gap-1 text-sm">
      <div className="flex items-center gap-2">
        <span>Aggro rank</span>
        <NumberInput
          aria-label={label}
          className="h-[44px] w-[72px] px-2 text-sm focus-visible:ring-2"
          disabled={!canEdit}
          min={1}
          value={rank}
          onValueChange={onChange}
        />
      </div>
      {enmityRankSchema.safeParse(rank).success ? (
        <p className="text-muted-foreground">
          2 picks the second in that order, and so on. The rule is skipped when there
          are fewer opponents.
        </p>
      ) : (
        <Problem>Aggro rank must be a positive whole number.</Problem>
      )}
    </div>
  );
};

/** What the rule does: the action, what it uses and what it aims at. */
const ActionFields: React.FC<RuleEditorProps> = ({
  rule,
  canEdit,
  editsOwnRules,
  onChange,
  jutsus,
  items,
  comboActionNames,
  availableActionTypes,
  availableActionEffects,
}) => {
  const { action } = rule;
  const misaimedId = useId();
  const targetNoteId = useId();
  const effectNoteId = useId();
  // Player searches exclude summons and movement except for the basic Move action.
  const blockedEffect = (effect: string) =>
    editsOwnRules &&
    (effect === "summon" ||
      (effect === "move" && action.type !== "use_highest_power_action"));
  const hasBlockedEffect = "effect" in action && blockedEffect(action.effect);
  const basic = "actionId" in action ? getAiBasicAction(action.actionId) : undefined;
  const update = (patch: (current: ZodAllAiAction) => ZodAllAiAction) =>
    onChange((current) => ({ ...current, action: patch(current.action) }));
  const savedName = (id: string) => comboActionNames?.[id];
  const usable = (id: string) =>
    jutsus.find((entry) => entry.jutsuId === id)?.jutsu ??
    items.find((entry) => entry.itemId === id)?.item;
  /** What the action uses; unknown for a jutsu or item that is not equipped. */
  const usedBy = (current: ZodAllAiAction): (Usable | undefined)[] => {
    if ("comboIds" in current) return current.comboIds.map(usable);
    if ("jutsuId" in current) return [usable(current.jutsuId)];
    if ("itemId" in current) return [usable(current.itemId)];
    if ("actionId" in current) return [basicUse(current.actionId)];
    if ("effect" in current)
      return [effectUse(current.effect, !!availableActionEffects)];
    return [];
  };
  /** Change what the action uses, and its target where that no longer suits. */
  const updateUsed = (patch: (current: ZodAllAiAction) => ZodAllAiAction) =>
    update((current) => {
      const next = patch(current);
      return aimedFor(next, usedBy(next));
    });
  const offeredTargets =
    action.type === "move_towards_opponent"
      ? MOVE_TARGETS
      : basic?.id === "replacementTechnique"
        ? TILE_TARGETS
        : ACTION_TARGETS;
  const target = "target" in action && !basic?.selfTarget ? action.target : undefined;
  const effect =
    target && "effect" in action
      ? effectUse(action.effect, !!availableActionEffects)
      : undefined;
  // Only the battle knows which action with an effect is used, so no target is called wrong.
  const choices = usedBy(action);
  const misaimed =
    target && !effect
      ? choices.flatMap((used) => (used && !suits(target, used) ? [used.name] : []))
      : [];
  if (target && misaimed.length === 0 && !offeredTargets.some((o) => o === target))
    misaimed.push("this action");
  const targetRef = useRef<HTMLDivElement>(null);
  const actionType = useRef(action.type);
  // The floating save bar must not hide the target that comes with another action.
  useEffect(() => {
    if (action.type !== actionType.current)
      targetRef.current
        ?.querySelector("[role=combobox]")
        ?.scrollIntoView({ block: "nearest" });
    actionType.current = action.type;
  }, [action.type]);
  const targetNote =
    effect && !hasBlockedEffect
      ? `${effectUsers(effect)} Battles may skip this rule if the target does not fit the action used.`
      : target && !SELF_TARGETS.includes(target) && choices.some(isZeroRangePattern)
        ? "If a pattern starts at the target, zero range only reaches your own tile. Choose Myself to aim there."
        : undefined;
  const noteIds = [
    ...(misaimed.length > 0 ? [misaimedId] : []),
    ...(targetNote ? [targetNoteId] : []),
  ];
  return (
    <>
      <LabelledField label="Action">
        <PlainSelect
          label="Action"
          disabled={!canEdit}
          value={action.type}
          options={(AiActionTypes as ZodAllAiAction["type"][])
            .filter(
              (type) => !availableActionTypes || availableActionTypes.includes(type),
            )
            .map((type) => ({ value: type, label: ACTION_LABELS[type] }))}
          onChange={(type) =>
            update(() => getActionSchema(type as ZodAllAiAction["type"]).parse({}))
          }
        />
      </LabelledField>
      {"jutsuId" in action && (
        <LabelledField label="Jutsu">
          <SearchSelect
            label="Jutsu"
            searchLabel="Search jutsu"
            emptyText="No jutsu found."
            // A saved ID stays selected until the player picks a replacement.
            placeholder={
              action.jutsuId
                ? unequippedLabel(
                    savedName(action.jutsuId),
                    "Selected jutsu unavailable",
                  )
                : "Choose a jutsu"
            }
            disabled={!canEdit}
            value={action.jutsuId}
            options={jutsus.map((entry) => ({
              value: entry.jutsuId,
              label: entry.jutsu.name,
            }))}
            onChange={(jutsuId) => updateUsed((current) => ({ ...current, jutsuId }))}
          />
        </LabelledField>
      )}
      {"itemId" in action && (
        <LabelledField label="Item">
          <Select
            disabled={!canEdit || items.length === 0}
            value={action.itemId}
            onValueChange={(itemId) =>
              updateUsed((current) => ({ ...current, itemId }))
            }
          >
            <SelectTrigger aria-label="Item" className="min-h-[44px]">
              <SelectValue
                placeholder={items.length ? "Choose an item" : "No equipped items"}
              >
                {items.find((entry) => entry.itemId === action.itemId)?.item.name ??
                  unequippedLabel(
                    savedName(action.itemId),
                    "Selected item unavailable",
                  )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {items.map((entry) => (
                <SelectItem
                  key={entry.itemId}
                  value={entry.itemId}
                  className="min-h-[44px]"
                >
                  {entry.item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </LabelledField>
      )}
      {"actionId" in action && (
        <LabelledField label="Basic action">
          <PlainSelect
            label="Basic action"
            disabled={!canEdit}
            value={action.actionId}
            options={AI_BASIC_ACTIONS.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            onChange={(id) =>
              update((current) => {
                const next = getAiBasicAction(id);
                return next && "actionId" in current
                  ? { ...withTarget(current, next.defaultTarget), actionId: next.id }
                  : current;
              })
            }
          />
        </LabelledField>
      )}
      {"effect" in action && action.effect && (
        <LabelledField label="Effect">
          {hasBlockedEffect && (
            <p id={effectNoteId} className="text-sm">
              Battles skip this rule. Choose another effect or action.
            </p>
          )}
          <PlainSelect
            label="Effect"
            disabled={!canEdit}
            value={action.effect}
            describedBy={hasBlockedEffect ? effectNoteId : undefined}
            selectedLabel={
              hasBlockedEffect
                ? capitalizeFirstLetter(effectLabel(action.effect))
                : undefined
            }
            options={effectOptions(
              AvailableEffectTypes.filter(
                (effect) =>
                  !blockedEffect(effect) &&
                  (!availableActionEffects || availableActionEffects.includes(effect)),
              ),
            )}
            onChange={(effect) => updateUsed((current) => ({ ...current, effect }))}
          />
        </LabelledField>
      )}
      {"comboIds" in action && (
        <LabelledField label="Combo steps">
          <MultiSelect
            aria-label="Combo steps"
            isOrdered
            disabled={!canEdit}
            selected={action.comboIds}
            placeholder="Choose the steps in order"
            getSelectedLabel={(id) =>
              unequippedLabel(savedName(id), "Unavailable action")
            }
            options={[
              ...items.map((entry) => ({
                value: entry.itemId,
                label: entry.item.name,
              })),
              ...jutsus.map((entry) => ({
                value: entry.jutsuId,
                label: entry.jutsu.name,
              })),
            ]}
            onChange={(next) =>
              updateUsed((current) => {
                if (!("comboIds" in current)) return current;
                const comboIds =
                  typeof next === "function" ? next(current.comboIds) : next;
                return { ...current, comboIds };
              })
            }
          />
        </LabelledField>
      )}
      {/* Self-targeted basic actions always act on the fighter, so no target is asked. */}
      {"target" in action && !basic?.selfTarget && (
        <div ref={targetRef}>
          <LabelledField label="Target">
            {/* Above the choice, as the floating save bar can cover what is below it. */}
            {misaimed.length > 0 && (
              <p id={misaimedId} className="text-sm">
                This target does not suit{" "}
                {new Intl.ListFormat("en-GB").format(new Set(misaimed))}.{" "}
                {"comboIds" in action
                  ? "A combo may never get past such a step, so choose another target or use separate rules."
                  : "Battles may skip this rule, so choose another target."}
              </p>
            )}
            {targetNote && (
              <p id={targetNoteId} className="text-sm">
                {targetNote}
              </p>
            )}
            <PlainSelect
              label="Target"
              describedBy={noteIds.join(" ") || undefined}
              disabled={!canEdit}
              value={action.target}
              options={targetOptions(offeredTargets, action.target)}
              onChange={(target) => update((current) => withTarget(current, target))}
            />
            <AggroRank
              entry={action}
              label="Aggro rank"
              canEdit={canEdit}
              onChange={(enmityRank) =>
                update((current) => ({ ...current, enmityRank }))
              }
            />
          </LabelledField>
        </div>
      )}
      {"target" in action && action.target === "COORDINATE" && (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">
            Zero-based battle tiles: X is the column, Y is the row. The top-left tile is
            (0, 0). Unavailable tiles skip this rule.
          </p>
          <div className="flex flex-wrap gap-3">
            {(["longitude", "latitude"] as const).map((axis) => {
              const label = axis === "longitude" ? "X (column)" : "Y (row)";
              return (
                <Label key={axis} className="flex items-center gap-2">
                  {label}
                  <NumberInput
                    disabled={!canEdit}
                    aria-label={label}
                    className="h-[44px] w-[80px] px-2 focus-visible:ring-2"
                    min={0}
                    step={1}
                    value={action.coordinates?.[axis]}
                    onValueChange={(value) =>
                      update((current) =>
                        "target" in current
                          ? {
                              ...current,
                              coordinates: {
                                ...(current.coordinates ?? {
                                  longitude: Number.NaN,
                                  latitude: Number.NaN,
                                }),
                                [axis]: value,
                              },
                            }
                          : current,
                      )
                    }
                  />
                </Label>
              );
            })}
          </div>
          {!aiCoordinatesSchema.safeParse(action.coordinates).success && (
            <Problem>Enter a non-negative whole number for both X and Y.</Problem>
          )}
        </div>
      )}
    </>
  );
};

/** What is wrong with the field above it. */
const Problem: React.FC<{ id?: string; children: React.ReactNode }> = (props) => (
  <p id={props.id} role="alert" className="pb-1 text-sm text-red-700 dark:text-red-300">
    {props.children}
  </p>
);

/** A field with a small label above it; every picker in it is a 44px target. */
const LabelledField: React.FC<{ label: string; children: React.ReactNode }> = (
  props,
) => (
  <div className="flex min-w-0 flex-col gap-1 [&_[role=combobox]]:min-h-[44px]">
    <span aria-hidden className="text-muted-foreground text-sm">
      {props.label}
    </span>
    {props.children}
  </div>
);

/** A select over plain-language options, named for assistive technology. */
const PlainSelect: React.FC<{
  label: string;
  value: string;
  /** Show a saved value even if it is no longer offered in the menu. */
  selectedLabel?: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string;
}> = ({ label, value, selectedLabel, options, onChange, disabled, describedBy }) => (
  <Select value={value} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger
      aria-label={label}
      aria-describedby={describedBy}
      className="min-h-[44px] w-auto max-w-full min-w-0 gap-2 text-left text-sm"
    >
      <SelectValue>{selectedLabel}</SelectValue>
    </SelectTrigger>
    <SelectContent>
      {options.map((option) => (
        <SelectItem key={option.value} value={option.value} className="min-h-[44px]">
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

/** Targets in reading order: myself, opponents, allies, then tiles and barriers. */
const TARGET_ORDER: readonly string[] = Object.keys(TARGET_LABELS);

/**
 * Target choices in plain language and reading order, keeping a saved target that is no
 * longer offered; `names` renames targets for where they stand in a phrase.
 */
const targetOptions = (
  targets: readonly string[],
  current: string,
  names: Record<string, string> = {},
) =>
  [...targets, ...(targets.includes(current) ? [] : [current])]
    .sort((a, b) => TARGET_ORDER.indexOf(a) - TARGET_ORDER.indexOf(b))
    .map((target) => ({
      value: target,
      label: capitalizeFirstLetter(
        names[target] ?? TARGET_LABELS[target as keyof typeof TARGET_LABELS] ?? target,
      ),
    }));

/** Effect choices by name, alphabetically, so a long list can be scanned. */
const effectOptions = (effects: readonly string[]) =>
  effects
    .map((effect) => ({
      value: effect,
      label: capitalizeFirstLetter(effectLabel(effect)),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

/** An entry aimed at another target, with the settings only that target uses. */
const withTarget = <T extends ZodAllAiCondition | ZodAllAiAction>(
  entry: T,
  target: string,
): T =>
  "target" in entry
    ? {
        ...entry,
        target,
        enmityRank: isEnmityTarget(target) ? (entry.enmityRank ?? 1) : undefined,
        coordinates:
          target === "COORDINATE" ? { longitude: 0, latitude: 0 } : undefined,
      }
    : entry;

/** Where battles let a jutsu or item land; unknown for one that is not equipped. */
export interface Usable {
  name: string;
  target: string;
  range: number;
  method: string;
}

/** Where a basic action lands; the self-targeted ones ignore the rule's target. */
const basicUse = (id: string): Usable | undefined => {
  const basic = getAiBasicAction(id);
  if (!basic || basic.selfTarget) return undefined;
  const isForTiles = FREE_TILES.includes(basic.defaultTarget);
  return {
    name: basic.name,
    target: isForTiles ? "EMPTY_GROUND" : "OTHER_USER",
    range: 1,
    method: "SINGLE",
  };
};

/**
 * Where most jutsu, items and basic actions with an effect are aimed, which need not
 * be where the effect ends up: an attack that heals its user is aimed at an opponent.
 */
const SELF_EFFECTS: readonly string[] = [
  "activatesagemode",
  "cleanse",
  "decreasepoolcost",
  "diffuse",
  "flee",
  "heal",
  "increaseheal",
  "injectjutsus",
  "shield",
];
const TILE_EFFECTS: readonly string[] = ["barrier", "clone", "move", "summon"];
/** Besides the negative effects, which are aimed at others as well. */
const ATTACK_EFFECTS: readonly string[] = [
  "absorb",
  "cleanseprevent",
  "consume",
  "copy",
  "immunity",
  "increasestat",
  "lifesteal",
  "mirror",
  "siphon",
  "stunprevent",
  "swap",
  "vamp",
];
/** Every companion has stances with these, for itself. */
const STANCE_EFFECTS: readonly string[] = [
  "increasedamagegiven",
  "decreasedamagetaken",
];

/** Who the actions with an effect are for. */
const effectUsers = ({ name, target }: Usable) => {
  if (target === "CHARACTER")
    return `Actions with ${name} can be for the fighter using them or for another fighter.`;
  const user =
    target === "SELF"
      ? "the fighter using them"
      : target === "EMPTY_GROUND"
        ? "a free tile"
        : "another fighter";
  return `Most actions with ${name} are for ${user}.`;
};

/** Where the strongest action with an effect usually lands. */
const effectUse = (effect: string, isCompanion: boolean): Usable => {
  const isForSelf =
    SELF_EFFECTS.includes(effect) || (isCompanion && STANCE_EFFECTS.includes(effect));
  const isAttack =
    ATTACK_EFFECTS.includes(effect) || NEGATIVE_USER_EFFECT_TYPES.has(effect);
  return {
    name: capitalizeFirstLetter(effectLabel(effect)),
    // The other effects are for either side, or too rare to tell.
    target: isForSelf
      ? "SELF"
      : TILE_EFFECTS.includes(effect)
        ? "EMPTY_GROUND"
        : isAttack
          ? "OTHER_USER"
          : "CHARACTER",
    range: 1,
    method: "SINGLE",
  };
};

/** Without reach, only the fighter's own tile can be picked. */
const isSelfOnly = ({ target, range, method }: Usable) =>
  target === "SELF" || (range === 0 && !canIgnoreRange(method));

/** A pattern anchored to the target, including an effect's pattern, still checks range. */
const canIgnoreRange = (method: string) => method === "ALL" || method === "COORDINATES";

const isZeroRangePattern = (used: Usable | undefined) =>
  used?.range === 0 && canIgnoreRange(used.method);

/** Whether a jutsu or item can land when a rule aims it at this AI target. */
const suits = (target: string, used: Usable | undefined) => {
  if (!used) return true;
  if (UNREACHABLE.includes(target)) return false;
  if (isSelfOnly(used)) return SELF_TARGETS.includes(target);
  const isFreeTile = FREE_TILES.includes(target);
  // Free tiles are looked for within reach.
  if (canIgnoreRange(used.method)) return !isFreeTile || used.range !== 0;
  if (target === "COORDINATE") return true;
  switch (used.target) {
    case "EMPTY_GROUND":
      // Most of these jump there, which even an area jump cannot do onto a fighter.
      return isFreeTile;
    case "ALLY":
      return target === "SELF" || ALLY_TARGETS.includes(target);
    case "CHARACTER":
      // On a free tile even a burst can hit nobody, and is spent all the same.
      return !isFreeTile;
    case "OPPONENT":
    case "OTHER_USER":
      // Nearly all of these are attacks, and every ally target can be the fighter itself.
      return !isFreeTile && target !== "SELF" && !ALLY_TARGETS.includes(target);
    default:
      return true;
  }
};

/** The target to start from for a jutsu or item. */
const usualTarget = (used: Usable) => {
  if (isSelfOnly(used)) return "SELF";
  if (used.target === "EMPTY_GROUND") return "EMPTY_GROUND_CLOSEST_TO_OPPONENT";
  return used.target === "ALLY" ? "CLOSEST_ALLY" : "CLOSEST_OPPONENT";
};

/**
 * The action with a target that what it uses can land on. Combo steps that belong on
 * different targets, or are not equipped, leave the choice to the player.
 */
const aimedFor = (action: ZodAllAiAction, used: readonly (Usable | undefined)[]) => {
  if (!("target" in action)) return action;
  // The picker lacks pattern origins. A ground pattern can start on the caster either way.
  const [choice] = used;
  if (
    action.target === "RANDOM_OPPONENT" &&
    used.length === 1 &&
    choice?.target === "GROUND" &&
    isZeroRangePattern(choice)
  )
    return withTarget(action, "SELF");
  if (used.every((entry) => suits(action.target, entry))) return action;
  const usual = new Set(used.map((entry) => entry && usualTarget(entry)));
  const [target] = usual;
  return target && usual.size === 1 ? withTarget(action, target) : action;
};

/** A saved jutsu or item the fighter owns but has not equipped, or the fallback when unknown. */
const unequippedLabel = (name: string | undefined, fallback: string) =>
  // The status leads, so a long name cut short by the picker still shows it.
  name ? `Not equipped: ${name}` : fallback;

/**
 * Battles find no barrier between fighters, and they look for a free tile only within the reach
 * of an action being used, so rules are offered the targets they can reach.
 */
const UNREACHABLE: readonly string[] = ["BARRIER_BETWEEN"];
const FREE_TILES: readonly string[] = [
  "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
  "EMPTY_GROUND_CLOSEST_TO_SELF",
];
const CONDITION_TARGETS = AvailableTargets.filter(
  (target) => !UNREACHABLE.includes(target) && !FREE_TILES.includes(target),
);
/** A fighter is its own closest ally, and its distance to itself is always zero. */
const SELF_TARGETS: readonly string[] = ["SELF", "CLOSEST_ALLY"];
/** Targets on the fighter's side; "PROTECTED_ALLY" is an opponent under protection. */
const ALLY_TARGETS: readonly string[] = [
  "CLOSEST_ALLY",
  "RANDOM_ALLY",
  "HIGHEST_MAX_HEALTH_ALLY",
  "LOWEST_MAX_HEALTH_ALLY",
];
const DISTANCE_TARGETS = CONDITION_TARGETS.filter(
  (target) => !SELF_TARGETS.includes(target),
);
/** An effect check looks for a fighter on the target's tile, which a barrier never holds. */
const EFFECT_TARGETS = CONDITION_TARGETS.filter(
  (target) => target !== "BARRIER_BLOCKING_CLOSEST_OPPONENT",
);
const ACTION_TARGETS = AvailableActionTargets.filter(
  (target) => !UNREACHABLE.includes(target),
);
/** Moving needs a place to go: not the fighter's own tile, and no action to reach with. */
const MOVE_TARGETS = ACTION_TARGETS.filter(
  (target) => !SELF_TARGETS.includes(target) && !FREE_TILES.includes(target),
);

/** Where an action for empty ground can land. */
const TILE_TARGETS = ACTION_TARGETS.filter(
  (target) => FREE_TILES.includes(target) || target === "COORDINATE",
);

const NO_GROUP = "none";

interface RuleEditorProps {
  rule: AiRuleType;
  canEdit: boolean;
  /** Only a player's own loadout uses the player restrictions on effect searches. */
  editsOwnRules: boolean;
  /** Apply an edit to this rule. */
  onChange: (update: (rule: AiRuleType) => AiRuleType) => void;
  /** The rule moved into another group, or out of its group. */
  onGroupChange?: (groupId: string | undefined) => void;
  /** Selectable jutsu and items; saved references outside them keep their IDs. */
  jutsus: { jutsuId: string; jutsu: Usable }[];
  items: { itemId: string; item: Usable }[];
  groups: NonNullable<AiRuleType["group"]>[];
  /** Owned names for saved jutsu, item and combo references outside the selectable ones. */
  comboActionNames?: Record<string, string>;
  availableActionTypes?: readonly ZodAllAiAction["type"][];
  availableActionEffects?: readonly string[];
}
