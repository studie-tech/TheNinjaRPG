"use client";

import { type ComponentProps, useId } from "react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input, type InputProps } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import {
  MAP_SECTOR_ID_MAX,
  MAP_SECTOR_ID_MIN,
  SECTOR_MAP_MAX_DIMENSION,
} from "@/drizzle/constants";
import { StarterClothingFields } from "@/layout/StarterClothingFields";
import { ResidentOutfit } from "@/screens/manual/ResidentOutfit";
import {
  FIELD_JOURNEY_MAX_COMPANIONS,
  type FieldJourney,
  fieldJourney,
} from "@/validators/objectives";
import { defaultStarterClothing } from "@/validators/spriteWardrobe";

/** Edit an objective's local walk while the quest tracker owns its actual target. */
export function FieldJourneyEditor({
  journey,
  issues = [],
  supported,
  needsDestination,
  task,
  disabled,
  change,
}: {
  journey?: FieldJourney;
  issues?: z.core.$ZodIssue[];
  supported: boolean;
  needsDestination: boolean;
  task: string;
  disabled?: boolean;
  change: (journey?: FieldJourney) => void;
}) {
  const id = useId();
  const { companions = [], via, destination } = journey ?? {};
  const update = (patch: Partial<FieldJourney>) =>
    change({ label: "", ...journey, ...patch });
  const errorFor = (path: string, required: string) => {
    const issue = issues.find((issue) => issue.path.slice(1).join(".") === path);
    return issue?.code === "too_small" ? required : issue?.message;
  };
  const problem = issues.find(
    ({ path }) =>
      !["label", "name", "sector", "longitude", "latitude"].includes(
        String(path.at(-1)),
      ),
  );
  return (
    <fieldset
      className="col-span-full min-w-0 space-y-3 rounded border p-3"
      disabled={disabled}
    >
      <label className="flex items-center gap-2 font-semibold">
        <input
          type="checkbox"
          checked={!!journey}
          onChange={(e) =>
            change(
              e.target.checked
                ? {
                    label: "",
                    destination: needsDestination ? emptyStop : undefined,
                  }
                : undefined,
            )
          }
        />
        Guide the player on foot in World Centric
      </label>
      {!supported && (
        <p role="alert" className="text-destructive text-sm">
          Remove this walking route or restore a visible objective marker.
        </p>
      )}
      {journey && supported && (
        <>
          <JourneyInput
            label="Walking directions"
            error={errorFor("label", "Enter walking directions.")}
            maxLength={fieldJourney.shape.label.maxLength ?? undefined}
            value={journey.label}
            onChange={(event) => update({ label: event.target.value })}
            placeholder="Follow the footprints to the mill."
          />
          {needsDestination !== !!destination ? (
            <div className="space-y-2">
              <p role="alert" className="text-destructive text-sm">
                {needsDestination
                  ? "Set a destination for this walking route."
                  : "This route already has a destination on the map."}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  update({ destination: needsDestination ? emptyStop : undefined })
                }
              >
                {needsDestination ? "Add destination" : "Remove separate destination"}
              </Button>
            </div>
          ) : destination ? (
            <WalkStop
              title="Destination"
              issues={issues.filter(({ path }) => path[1] === "destination")}
              stop={destination}
              change={(patch) => update({ destination: { ...destination, ...patch } })}
            />
          ) : (
            <p className="text-muted-foreground text-sm">
              {task === "dialog"
                ? "The map speaker sets the destination."
                : "The walk follows the active objective marker."}
            </p>
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!!via}
              onChange={(event) =>
                update({
                  via: event.target.checked ? { ...emptyStop, label: "" } : undefined,
                })
              }
            />
            Start at a meeting point
          </label>
          {via && (
            <>
              <JourneyInput
                label="Directions to the meeting point"
                error={errorFor("via.label", "Enter directions to the meeting point.")}
                value={via.label}
                maxLength={fieldJourney.shape.label.maxLength ?? undefined}
                onChange={(event) =>
                  update({ via: { ...via, label: event.target.value } })
                }
              />
              <WalkStop
                title="Meeting point"
                issues={issues.filter(({ path }) => path[1] === "via")}
                stop={via}
                change={(patch) => update({ via: { ...via, ...patch } })}
              />
              <label className="block" htmlFor={`${id}-action`}>
                Meeting point action (optional)
                <Input
                  id={`${id}-action`}
                  aria-describedby={`${id}-action-help`}
                  placeholder="Offer your arm"
                  value={via.action ?? ""}
                  maxLength={
                    fieldJourney.shape.via.unwrap().shape.action.unwrap().maxLength ??
                    undefined
                  }
                  onChange={(event) =>
                    update({ via: { ...via, action: event.target.value || undefined } })
                  }
                />
              </label>
              <p id={`${id}-action-help`} className="text-muted-foreground text-sm">
                Enter a button label for the player to choose before the walk continues.
                Leave blank to continue on arrival.
              </p>
            </>
          )}
          {problem && (
            <p className="text-destructive text-sm" role="alert">
              {problem.message}
            </p>
          )}
          <p className="text-muted-foreground text-sm">
            {via?.action
              ? "Companions join after the player chooses the action."
              : via
                ? "Companions join at the meeting point."
                : "Companions join at the start of the walk."}{" "}
            Use the speaker’s exact name to reuse their appearance.
          </p>
          {companions.map((actor, index) => {
            const edit = (patch: Partial<typeof actor>) =>
              update({
                companions: companions.map((other, i) =>
                  i === index
                    ? { ...actor, ...patch }
                    : patch.lead
                      ? { ...other, lead: undefined, cart: undefined }
                      : other,
                ),
              });
            return (
              <fieldset key={index} className="min-w-0 space-y-2 border-t pt-2">
                <legend className="pr-2 font-medium">Companion {index + 1}</legend>
                <div className="grid grid-cols-2 gap-2">
                  <JourneyInput
                    label="Character name"
                    error={errorFor(
                      `companions.${index}.name`,
                      `Name companion ${index + 1}.`,
                    )}
                    value={actor.name}
                    maxLength={100}
                    onChange={(e) => edit({ name: e.target.value })}
                  />
                  <label>
                    Appearance
                    <select
                      className={field}
                      value={actor.gender}
                      onChange={(e) =>
                        edit({ gender: e.target.value === "Male" ? "Male" : "Female" })
                      }
                    >
                      <option>Female</option>
                      <option>Male</option>
                    </select>
                  </label>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!actor.lead}
                    onChange={(e) =>
                      edit(
                        e.target.checked
                          ? { lead: true }
                          : { lead: undefined, cart: undefined },
                      )
                    }
                  />
                  Lead the walk
                </label>
                {actor.lead && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!!actor.cart}
                      onChange={(e) => edit({ cart: e.target.checked || undefined })}
                    />
                    Pull a cart
                  </label>
                )}
                <ResidentOutfit
                  key={actor.npcPortrait}
                  portrait={actor.npcPortrait}
                  field={field}
                  onChange={(npcPortrait) => edit({ npcPortrait })}
                />
                <StarterClothingFields
                  value={actor.clothing}
                  disabled={disabled}
                  onChange={(clothing) => edit({ clothing })}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    update({
                      companions:
                        companions.length === 1
                          ? undefined
                          : companions.filter((_, i) => i !== index),
                    })
                  }
                >
                  Remove companion {index + 1}
                </Button>
              </fieldset>
            );
          })}
          {companions.length < FIELD_JOURNEY_MAX_COMPANIONS && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                update({
                  companions: [
                    ...companions,
                    { name: "", gender: "Female", clothing: defaultStarterClothing },
                  ],
                })
              }
            >
              Add companion
            </Button>
          )}
        </>
      )}
    </fieldset>
  );
}

function JourneyInput({
  label,
  error,
  numeric,
  ...props
}: { label: string; error?: string } & (
  | ({ numeric?: false } & InputProps)
  | ({ numeric: true } & ComponentProps<typeof NumberInput>)
)) {
  const id = useId();
  const Control = numeric ? NumberInput : Input;
  return (
    <div>
      <label className={numeric ? "capitalize" : undefined} htmlFor={id}>
        {label}
      </label>
      <Control
        {...props}
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <p id={`${id}-error`} className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function WalkStop({
  title,
  issues,
  stop,
  change,
}: {
  title: string;
  issues: z.core.$ZodIssue[];
  stop: NonNullable<FieldJourney["destination"]>;
  change: (patch: Partial<NonNullable<FieldJourney["destination"]>>) => void;
}) {
  const errorFor = (key: keyof typeof stop) =>
    issues.find(({ path }) => path[2] === key)?.message;
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium">{title}</legend>
      <div className="grid grid-cols-3 gap-2">
        <JourneyInput
          numeric
          label="Sector"
          error={errorFor("sector")}
          optional
          value={stop.sector}
          placeholder="Auto"
          min={MAP_SECTOR_ID_MIN}
          max={MAP_SECTOR_ID_MAX}
          onOptionalValueChange={(sector) => change({ sector })}
        />
        {(["longitude", "latitude"] as const).map((key) => (
          <JourneyInput
            numeric
            key={key}
            label={key}
            error={errorFor(key)}
            value={stop[key]}
            min={0}
            max={SECTOR_MAP_MAX_DIMENSION - 1}
            onValueChange={(value) => change({ [key]: value })}
          />
        ))}
      </div>
    </fieldset>
  );
}

const emptyStop = { longitude: 0, latitude: 0 };
const field =
  "h-9 w-full min-w-0 rounded-md border bg-background px-2 py-1 text-foreground";
