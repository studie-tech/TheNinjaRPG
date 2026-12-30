"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { noCase } from "change-case";
import { Loader2 } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";
import {
  BasicElementName,
  CombatStatNames,
  ELEMENTAL_MASTERY_BOOST,
  ELEMENTAL_MASTERY_CAP,
  IMG_TRAIN_BUKI_OFF,
  IMG_TRAIN_GEN_OFF,
  IMG_TRAIN_INTELLIGENCE,
  IMG_TRAIN_NIN_OFF,
  IMG_TRAIN_SPEED,
  IMG_TRAIN_STRENGTH,
  IMG_TRAIN_TAI_OFF,
  IMG_TRAIN_WILLPOWER,
} from "@/drizzle/constants";
import { useLocalStorage } from "@/hooks/localstorage";
import { useTutorialStep } from "@/hooks/tutorial";
import ContentBox from "@/layout/ContentBox";
import { getElementImg } from "@/layout/ElementImage";
import Image from "@/layout/Image";
import NavTabs from "@/layout/NavTabs";
import SliderField, { formatSliderNumber } from "@/layout/SliderField";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { providedElements } from "@/libs/elementalMastery";
import { withCappedStats } from "@/libs/profile";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { isInArray } from "@/utils/array";
import { round } from "@/utils/math";
import { capitalizeFirstLetter } from "@/utils/string";
import { type AssignableUserStats, createStatSchema } from "@/validators/combat";
import { createAssignedExperienceSchema } from "@/validators/user";

interface StatDistributionProps {
  userData: NonNullable<UserWithRelations>;
  availableStats: number;
  /** Absolute per-stat cap overrides; omitted stats retain their rank-based caps. */
  statCaps?: Parameters<typeof createStatSchema>[3];
  /** Returning false preserves the draft after an expected server rejection. */
  onAccept: (
    data: AssignableUserStats,
  ) => void | Promise<void> | Promise<boolean | undefined>;
  includeMasteries?: boolean;
  /** The mode the form opens in; masteries otherwise open Advanced, where they are placed. */
  initialTab?: "Simple" | "Advanced";
  forceUseAll?: boolean;
  isRedistribution?: boolean;
  showWrapper?: boolean;
  /** Separate the wrapped allocation box from preceding content. */
  initialBreak?: boolean;
  title?: string;
  subtitle?: string;
  defaultBackHref?: string;
  isPending: boolean;
  /** Let callers describe their own mutation while reusing allocation validation and inputs. */
  pendingLabel?: string;
  /** Companion allocation does not advance the player's character-training tutorial. */
  advanceTutorial?: boolean;
  disabled?: boolean;
  /** Shown at the top of the box, above the allocation, such as a level the player has earned. */
  leading?: React.ReactNode;
}

/** Shared capped stat allocation, including caller-owned pending/rejection state and optional masteries. */
const DistributeStatsForm: React.FC<StatDistributionProps> = (props) => {
  // Destructure
  const {
    includeMasteries = false,
    initialTab,
    forceUseAll,
    isRedistribution,
    userData,
    availableStats,
    statCaps,
    onAccept,
    showWrapper = true,
    initialBreak,
    title = "Distribute Stats",
    subtitle,
    defaultBackHref,
    isPending,
    pendingLabel = "Assigning",
    advanceTutorial = true,
    disabled = false,
  } = props;

  // Tab state - force Advanced mode for redistribution
  const [tab, setTab] = useState<"Simple" | "Advanced">(
    isRedistribution
      ? "Advanced"
      : (initialTab ?? (includeMasteries ? "Advanced" : "Simple")),
  );

  const [distributionError, setDistributionError] = useState<string>();

  const { currentStep, completeTutorialAction } = useTutorialStep();

  // Only spending the player's unused XP belongs to the assignment lessons.
  const isPlayerXp = advanceTutorial && !isRedistribution;

  const handleAcceptWithTutorial = async (data: AssignableUserStats) => {
    setDistributionError(undefined);
    const shouldAdvance = isPlayerXp && currentStep?.advanceOn === "assignStats";
    if (shouldAdvance) {
      const formSum = sumStatValues(data);

      if (round(formSum - availableStats) !== 0) {
        setDistributionError("You must assign all points to your stats to continue.");
        return false;
      }
    }
    // The next step reads the newly assigned XP to decide whether a level is
    // available. Advance only after the caller has accepted and applied it.
    const accepted = await onAccept(data);
    if (shouldAdvance && accepted === true) await completeTutorialAction("assignStats");
    return typeof accepted === "boolean" ? accepted : undefined;
  };

  // The Simple/Advanced choice opens the form beside a line on what each mode does. In the
  // box header a long title would fold it into an unlabelled overflow menu on phones.
  // Redistribution always uses the advanced form, so it has no choice to show.
  const modeTabs = !isRedistribution ? (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-3 border-b">
      <p className="text-muted-foreground min-w-0 flex-1 basis-48 pb-2 text-sm">
        {tab === "Simple"
          ? includeMasteries
            ? "Tap a specialization to see its split, then Assign. Or open Advanced to split your points across stats, masteries and elements."
            : "Tap a specialization to see its split, then Assign. Or open Advanced to place each point yourself."
          : "Choose how many points go into each stat."}
      </p>
      <div
        aria-disabled={isPending || disabled}
        inert={disabled || undefined}
        className={isPending || disabled ? "pointer-events-none opacity-50" : undefined}
      >
        <NavTabs
          id="stats-distribution-tab"
          itemId={(option) => (isPlayerXp ? `tutorial-${option}` : undefined)}
          current={tab}
          options={["Simple", "Advanced"] as const}
          onChange={(value) => {
            if (!isPending) setTab(value as "Simple" | "Advanced");
          }}
        />
      </div>
    </div>
  ) : null;

  // Content to render
  const content = (
    <fieldset
      disabled={disabled}
      inert={disabled || undefined}
      className={disabled ? "opacity-60" : undefined}
    >
      {modeTabs}
      {distributionError && (
        <p role="alert" className="text-destructive text-sm">
          {distributionError}
        </p>
      )}
      {includeMasteries && (
        <p className="text-muted-foreground mb-3 text-sm">
          Masteries and elements use unused XP without granting level XP. Elements have
          their own {ELEMENTAL_MASTERY_CAP.toLocaleString()} cap and unlock a{" "}
          {ELEMENTAL_MASTERY_BOOST}% damage boost at full mastery. Select one mastered
          element in Combat Preferences.
        </p>
      )}
      {/* What the open tab offers, which a lesson keeps clear of its panel on either tab. */}
      <div id={isPlayerXp ? "tutorial-stats-distribution" : undefined}>
        {tab === "Simple" && !isRedistribution ? (
          <SimpleDistribution
            isPlayerXp={isPlayerXp}
            includeMasteries={includeMasteries}
            userData={userData}
            statCaps={statCaps}
            availableStats={availableStats}
            onAccept={handleAcceptWithTutorial}
            isPending={isPending}
            pendingLabel={pendingLabel}
          />
        ) : (
          <AdvancedDistribution
            userData={userData}
            statCaps={statCaps}
            availableStats={availableStats}
            onAccept={handleAcceptWithTutorial}
            includeMasteries={includeMasteries}
            forceUseAll={forceUseAll}
            isRedistribution={isRedistribution}
            isPending={isPending}
            pendingLabel={pendingLabel}
          />
        )}
      </div>
    </fieldset>
  );

  // Show component with or without wrapper
  if (showWrapper) {
    return (
      <ContentBox
        initialBreak={initialBreak}
        title={title}
        subtitle={subtitle}
        defaultBackHref={defaultBackHref}
      >
        {props.leading}
        {content}
      </ContentBox>
    );
  }

  return content;
};

/**
 * Simple Distribution Component - Image-based stat selection
 */
interface SimpleDistributionProps {
  isPlayerXp: boolean;
  includeMasteries?: boolean;
  userData: NonNullable<UserWithRelations>;
  availableStats: number;
  /** Absolute per-stat cap overrides; omitted stats retain their rank-based caps. */
  statCaps?: Parameters<typeof createStatSchema>[3];
  onAccept: StatDistributionProps["onAccept"];
  isPending: boolean;
  pendingLabel?: string;
}

/** Presets only assign unused experience; redistribution always uses the advanced form. */
const SimpleDistribution: React.FC<SimpleDistributionProps> = (props) => {
  const {
    isPlayerXp,
    includeMasteries = false,
    userData,
    availableStats,
    statCaps,
    onAccept,
    isPending,
    pendingLabel = "Assigning",
  } = props;
  const [pendingSpecialization, setPendingSpecialization] = useState<string | null>(
    null,
  );
  // The preset the player has tapped, whose split and Assign button are shown.
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Caps as the room left above each stat, which the preset split fills
  const { schema: statSchema, maxValues } = createAssignedExperienceSchema(
    userData,
    statCaps,
  );
  const defaultValues = statSchema.parse({});

  // Combat presets split points across four stats; mastery presets target one discipline.
  const specializationOptions = [
    {
      id: "mind",
      name: "Mind",
      image: IMG_TRAIN_INTELLIGENCE,
      description: "Willpower and intelligence",
      stats: ["willpower", "intelligence", "offence", "defence"] as const,
    },
    {
      id: "body",
      name: "Body",
      image: IMG_TRAIN_STRENGTH,
      description: "Strength and speed",
      stats: ["strength", "speed", "offence", "defence"] as const,
    },
    {
      id: "resolve",
      name: "Resolve",
      image: IMG_TRAIN_WILLPOWER,
      description: "Willpower and speed",
      stats: ["willpower", "speed", "offence", "defence"] as const,
    },
    {
      id: "tactics",
      name: "Tactics",
      image: IMG_TRAIN_SPEED,
      description: "Intelligence and speed",
      stats: ["intelligence", "speed", "offence", "defence"] as const,
    },
    ...(includeMasteries
      ? [
          {
            id: "ninjutsuMastery",
            name: "Ninjutsu Mastery",
            image: IMG_TRAIN_NIN_OFF,
            description: "Unlock Ninjutsu content",
            stats: ["ninjutsuMastery"] as const,
          },
          {
            id: "genjutsuMastery",
            name: "Genjutsu Mastery",
            image: IMG_TRAIN_GEN_OFF,
            description: "Unlock Genjutsu content",
            stats: ["genjutsuMastery"] as const,
          },
          {
            id: "taijutsuMastery",
            name: "Taijutsu Mastery",
            image: IMG_TRAIN_TAI_OFF,
            description: "Unlock Taijutsu content",
            stats: ["taijutsuMastery"] as const,
          },
          {
            id: "bukijutsuMastery",
            name: "Bukijutsu Mastery",
            image: IMG_TRAIN_BUKI_OFF,
            description: "Unlock Bukijutsu content",
            stats: ["bukijutsuMastery"] as const,
          },
          ...BasicElementName.map((element) => ({
            id: element,
            name: `${element} Mastery`,
            image: getElementImg(element),
            description: providedElements(userData).includes(element)
              ? "Provided by innate elements or bloodline"
              : `Unlock ${element}`,
            stats: [element],
          })),
        ]
      : []),
  ];

  // Every default is 0 and every stat has a numeric cap, so a stat is capped when no room is left.
  const isCapped = (stat: (typeof specializationOptions)[number]["stats"][number]) =>
    maxValues[stat] <= 0;

  /**
   * Points this preset adds per stat: an even split, with whatever a capped stat cannot take
   * spilled onto the stats that still have room. The chosen card renders this same result,
   * so the preview always matches what gets applied.
   */
  const getSpecializationSplit = (
    option: (typeof specializationOptions)[number],
  ): Record<string, number> => {
    const pointsPerStat = Math.floor(availableStats / option.stats.length);
    const leftoverPoints = availableStats - pointsPerStat * option.stats.length;
    const added: Record<string, number> = {};
    let unusedPoints = 0;
    option.stats.forEach((stat, index) => {
      const room = Math.floor(maxValues[stat] ?? 0);
      const wanted = pointsPerStat + (index < leftoverPoints ? 1 : 0);
      const add = Math.min(room, wanted);
      unusedPoints += wanted - add;
      added[stat] = add;
    });
    for (const stat of option.stats) {
      if (unusedPoints <= 0) break;
      const room = Math.floor(maxValues[stat] ?? 0) - (added[stat] ?? 0);
      const add = Math.min(room, unusedPoints);
      added[stat] = (added[stat] ?? 0) + add;
      unusedPoints -= add;
    }
    return added;
  };

  /**
   * Assign the chosen preset once the caller has settled it; a refused assignment, including
   * one refused before any request, keeps it chosen for another try.
   */
  const handleAssign = async (option: (typeof specializationOptions)[number]) => {
    setPendingSpecialization(option.id);
    const accepted = await onAccept({
      ...defaultValues,
      ...getSpecializationSplit(option),
    });
    setPendingSpecialization(null);
    if (accepted !== false) setSelectedId(null);
  };

  // Tapping a preset only chooses it. Its split and the Assign button open inside the
  // card, so presets are compared by tapping them in turn and the confirmation stays
  // where the player is looking. `items-start` keeps the neighbours at their own height.
  // From @xl (432px at the default scale: the classic centre column, not a phone's page)
  // four cards stand side by side with their art on top. In rows of two, show the art
  // beside the name only from 22rem so "Intelligence" fits even with larger text.
  return (
    <div className="@container">
      <div
        id={isPlayerXp ? "tutorial-specialization-options" : undefined}
        className="grid grid-cols-2 items-start gap-2 @xl:grid-cols-4"
        aria-busy={isPending}
      >
        {specializationOptions.map((option) => {
          const cappedStats = option.stats.filter(isCapped);
          // Disabled only when every stat is capped: all combat presets share offence/defence.
          const isDisabled =
            (isInArray(option.id, BasicElementName) &&
              !canAttemptAwakeAction(userData)) ||
            cappedStats.length === option.stats.length;
          const isLocked = isDisabled || isPending || pendingSpecialization !== null;
          const isSelected = selectedId === option.id && !isDisabled;
          const isAssigning = pendingSpecialization === option.id;
          const split = getSpecializationSplit(option);
          const placed = round(Object.values(split).reduce((a, b) => a + b, 0));
          const isCapLimited = placed < round(availableStats);

          return (
            <div
              key={option.id}
              className={cn(
                "flex min-w-0 flex-col items-center rounded-lg border p-1 shadow-xs transition-colors",
                isSelected
                  ? "border-primary bg-primary/5 ring-primary ring-1"
                  : cn(
                      "border-border",
                      !isLocked && "hover:border-primary hover:bg-accent",
                    ),
              )}
            >
              <button
                type="button"
                aria-pressed={isSelected}
                aria-disabled={isLocked}
                className={cn(
                  "focus-visible:ring-ring flex w-full items-center justify-center gap-2 rounded-md text-center focus-visible:ring-2 focus-visible:outline-hidden @[22rem]:justify-start @[22rem]:text-left @xl:flex-col @xl:gap-0 @xl:text-center",
                  isDisabled
                    ? "cursor-not-allowed"
                    : isLocked
                      ? "cursor-default"
                      : "cursor-pointer",
                )}
                onClick={() => {
                  if (!isLocked) setSelectedId(option.id);
                }}
              >
                <Image
                  src={option.image}
                  alt=""
                  width={128}
                  height={128}
                  className={cn(
                    "hidden w-16 shrink-0 rounded-lg @[22rem]:block @xl:w-full",
                    isDisabled && "opacity-50",
                  )}
                  priority={true}
                />
                <div className="min-w-0">
                  {/* The reason below stays outside the fade, so it can be read. */}
                  <div className={isDisabled ? "opacity-50" : undefined}>
                    <p className="text-sm font-bold @xl:mt-2">{option.name}</p>
                    {!isSelected && (
                      <p className="text-muted-foreground mt-1 text-sm @xl:text-xs">
                        {option.description}
                      </p>
                    )}
                  </div>
                  {isDisabled && (
                    <p className="mt-1 text-sm font-semibold text-red-500 @xl:text-xs">
                      {isInArray(option.id, BasicElementName)
                        ? !canAttemptAwakeAction(userData)
                          ? "Must be awake"
                          : providedElements(userData).includes(option.id)
                            ? "Already provided"
                            : "Fully mastered"
                        : "Stats maxed"}
                    </p>
                  )}
                </div>
              </button>
              {isSelected && (
                <div className="mt-1 w-full px-1 pb-1 text-center text-xs">
                  <ul aria-label={`${option.name} split`}>
                    {option.stats.map((stat) => {
                      const isStatCapped = cappedStats.includes(stat);
                      return (
                        <li
                          key={stat}
                          className={isStatCapped ? "font-semibold text-red-500" : ""}
                        >
                          {capitalizeFirstLetter(noCase(stat))} +
                          {(split[stat] ?? 0).toLocaleString()}
                          {isStatCapped && " (maxed)"}
                        </li>
                      );
                    })}
                  </ul>
                  {isCapLimited && (
                    <p className="text-muted-foreground mt-1">
                      Caps leave {round(availableStats - placed).toLocaleString()}{" "}
                      points unassigned.
                    </p>
                  )}
                  <Button
                    id={
                      isPlayerXp
                        ? `tutorial-specialization-assign-${option.id}`
                        : undefined
                    }
                    className="mt-4 w-full"
                    disabled={isPending || pendingSpecialization !== null}
                    onClick={() => void handleAssign(option)}
                  >
                    {isAssigning ? (
                      <span
                        role="status"
                        aria-live="polite"
                        className="inline-flex items-center"
                      >
                        <Loader2
                          className="mr-1 h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        {pendingLabel}
                      </span>
                    ) : (
                      "Assign"
                    )}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface AdvancedDistributionProps {
  userData: NonNullable<UserWithRelations>;
  availableStats: number;
  /** Absolute per-stat cap overrides; omitted stats retain their rank-based caps. */
  statCaps?: Parameters<typeof createStatSchema>[3];
  onAccept: StatDistributionProps["onAccept"];
  includeMasteries?: boolean;
  forceUseAll?: boolean;
  isRedistribution?: boolean;
  isPending?: boolean;
  pendingLabel?: string;
}

/** Per-stat slider allocation; the only form for redistribution. */
const AdvancedDistribution: React.FC<AdvancedDistributionProps> = (props) => {
  const {
    includeMasteries = false,
    forceUseAll,
    isRedistribution,
    userData,
    availableStats,
    statCaps,
    onAccept,
    isPending = false,
    pendingLabel = "Assigning",
  } = props;

  // State - synchronize with localStorage using useLocalStorage hook
  const [useInputBoxes, setUseInputBoxes] = useLocalStorage<boolean>(
    "statsDistributionUseInputBoxes",
    false,
  );

  // Stats Schema: redistribution works in absolute rank caps, assignment in remaining room.
  // Only a copy is capped, so the cached user keeps its stored values.
  const cappedUser = statCaps ? userData : withCappedStats(userData);
  const { schema: statSchema, maxValues: caps } = includeMasteries
    ? createAssignedExperienceSchema(userData, statCaps)
    : createStatSchema(
        isRedistribution ? 10 : 0,
        isRedistribution ? 10 : 0,
        isRedistribution ? { rank: userData.rank } : cappedUser,
        statCaps,
      );
  const defaultValues: Partial<
    z.output<ReturnType<typeof createAssignedExperienceSchema>["schema"]>
  > = statSchema.parse(isRedistribution ? cappedUser : {});
  const maxValues: Partial<Record<keyof typeof defaultValues, number>> = caps;
  const statNames = Object.keys(defaultValues) as (keyof typeof defaultValues)[];

  // Form setup
  const form = useForm<
    z.input<ReturnType<typeof createAssignedExperienceSchema>["schema"]>,
    unknown,
    AssignableUserStats
  >({
    defaultValues,
    mode: "all",
    resolver: zodResolver(statSchema),
  });
  const formValues = useWatch({ control: form.control });
  const formSum = sumStatValues(formValues);

  // Is the form the same as the default values
  const isDefault = Object.keys(formValues).every((key) => {
    return (
      formValues[key as keyof typeof formValues] ===
      defaultValues[key as keyof typeof defaultValues]
    );
  });

  // Derived data
  const misalignment = round(formSum - availableStats);

  // Figure out what to show on button, and whether it is disabled or not
  let buttonText = `Assign points`;
  if (misalignment > 0) {
    buttonText = `Remove ${misalignment.toLocaleString()} points`;
  } else if (forceUseAll && misalignment < 0) {
    buttonText = `Place ${(-misalignment).toLocaleString()} more points`;
  } else if (isDefault) {
    buttonText = "Nothing changed";
  } else if (
    !canAttemptAwakeAction(userData) &&
    BasicElementName.some((element) => Number(formValues[element]) >= 1)
  ) {
    buttonText = "Must be awake to assign elemental XP";
  }
  const isDisabled =
    buttonText !== "Assign points" ||
    Object.values(formValues).some((value) => !Number.isFinite(Number(value)));

  // Submit handler
  const onSubmit = form.handleSubmit(async (data) => {
    if (isDisabled || isPending) return;
    if ((await onAccept(data)) === true) form.reset(defaultValues);
  });

  // Show component
  return (
    <Form {...form}>
      <div className="mb-4 flex items-center justify-end gap-2">
        <Label htmlFor="input-toggle" className="text-sm">
          Use input boxes
        </Label>
        <Switch
          id="input-toggle"
          checked={useInputBoxes}
          onCheckedChange={setUseInputBoxes}
          disabled={isPending}
        />
      </div>
      <form
        className="grid grid-cols-2 gap-2"
        onSubmit={onSubmit}
        aria-busy={isPending}
      >
        {statNames.map((stat, i) => {
          const maxValue = maxValues[stat];
          const minValue = 0;
          // Unused XP is spent in whole points (an integer column the server floors each
          // input to); only redistribution moves fractional stats, never elements.
          const step =
            isRedistribution && !isInArray(stat, BasicElementName) ? 0.01 : 1;
          const hasFiniteValue = Number.isFinite(Number(formValues[stat]));
          const currentValue = hasFiniteValue ? Number(formValues[stat]) : 0;
          const useInput = useInputBoxes || !hasFiniteValue;

          // Calculate remaining points and dynamic max for this slider
          // remainingPoints already includes currentValue freed up from the total
          // Rounded so float leftovers (1000 - 504.22 - 256.26 = 239.519999...) cannot
          // pull a native range's max below the step it should reach.
          const remainingPoints = round(availableStats - formSum + currentValue);
          const dynamicMax = floorToStep(
            Math.min(maxValue ?? Infinity, remainingPoints),
            step,
          );

          // Keep stale or invalid drafts editable after a cap or eligibility refresh.
          if ((maxValue ?? 0) > 0 || Number(formValues[stat]) !== 0) {
            return (
              <FormField
                key={`${stat}-${i}`}
                control={form.control}
                name={stat}
                render={({ field, fieldState }) => (
                  <FormItem className="pt-1">
                    {useInput && (
                      <FormLabel>
                        {capitalizeFirstLetter(noCase(stat))}
                        {currentValue
                          ? ` - Selected: ${Number(currentValue.toFixed(2)).toLocaleString()} / ${Number(availableStats.toFixed(2)).toLocaleString()}`
                          : ""}
                      </FormLabel>
                    )}
                    {useInput ? (
                      <FormControl>
                        <NumberInput
                          min={minValue}
                          max={dynamicMax}
                          step={step}
                          value={(field.value as number) ?? 0}
                          // Retain numeric range failures for schema and budget feedback.
                          onChange={(event) =>
                            field.onChange(
                              event.currentTarget.validity.stepMismatch
                                ? Number.NaN
                                : event.currentTarget.valueAsNumber,
                            )
                          }
                          onBlur={field.onBlur}
                          name={field.name}
                          className="w-full"
                          disabled={isPending}
                        />
                      </FormControl>
                    ) : (
                      <SliderField
                        id={stat}
                        label={capitalizeFirstLetter(noCase(stat))}
                        default={defaultValues[stat] ?? 0}
                        min={minValue}
                        // Native ranges must represent a retained draft so it can be lowered.
                        max={Math.max(dynamicMax, currentValue)}
                        step={step}
                        watchedValue={currentValue}
                        formatWatchedValue={(value) =>
                          `Selected: ${formatSliderNumber(value)} of ${formatSliderNumber(Math.max(dynamicMax, value, 0))} possible`
                        }
                        setValue={form.setValue}
                        register={form.register}
                        error={fieldState.error?.message}
                        preventDebounce={true}
                        disabled={isPending}
                      />
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            );
          } else {
            return (
              <FormItem className="pt-1" key={`${stat}-${i}`}>
                <FormLabel>{capitalizeFirstLetter(stat)}</FormLabel>
                <FormControl>
                  <div className="text-muted-foreground text-sm">
                    {isInArray(stat, BasicElementName)
                      ? providedElements(userData).includes(stat)
                        ? "Provided by innate elements or bloodline"
                        : "Fully mastered"
                      : isInArray(stat, CombatStatNames) &&
                          statCaps?.[stat] !== undefined
                        ? "- Max reached"
                        : `- Max for ${capitalizeFirstLetter(userData.rank)}`}
                  </div>
                </FormControl>
                <FormMessage />
              </FormItem>
            );
          }
        })}
        <Button
          id="create"
          className="col-span-2 my-1 w-full"
          type="submit"
          disabled={isDisabled || isPending}
          aria-busy={isPending}
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              <span role="status" aria-live="polite">
                {pendingLabel}
              </span>
            </>
          ) : (
            buttonText
          )}
        </Button>
      </form>
    </Form>
  );
};

export default DistributeStatsForm;

/** Total of the numeric entries in a stat allocation; blank or invalid inputs count as 0. */
const sumStatValues = (values: Record<string, unknown>) =>
  Object.values(values)
    .map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0))
    .reduce((a, b) => a + b, 0);

/** Largest multiple of `step` not above `value`, so a native range or number input can reach it exactly. */
const floorToStep = (value: number, step: number) =>
  Number.isFinite(value) ? round(Math.floor(round(value / step, 6)) * step) : value;
