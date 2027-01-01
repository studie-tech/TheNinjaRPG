"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  supported,
  needsDestination,
  task,
  disabled,
  change,
}: {
  journey?: FieldJourney;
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
  const errors = journey && fieldJourney.safeParse(journey).error?.issues;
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
          <label className="block" htmlFor={`${id}-label`}>
            Walking directions
            <Input
              id={`${id}-label`}
              maxLength={fieldJourney.shape.label.maxLength ?? undefined}
              value={journey.label}
              onChange={(event) => update({ label: event.target.value })}
              placeholder="Follow the footprints to the mill."
            />
          </label>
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
              <label className="block" htmlFor={`${id}-via`}>
                Directions to the meeting point
                <Input
                  id={`${id}-via`}
                  value={via.label}
                  maxLength={fieldJourney.shape.label.maxLength ?? undefined}
                  onChange={(event) =>
                    update({ via: { ...via, label: event.target.value } })
                  }
                />
              </label>
              <WalkStop
                title="Meeting point"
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
                  <label htmlFor={`${id}-actor-${index}`}>
                    Character name
                    <Input
                      id={`${id}-actor-${index}`}
                      value={actor.name}
                      maxLength={100}
                      onChange={(e) => edit({ name: e.target.value })}
                    />
                  </label>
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
          {errors?.length && (
            <p className="text-destructive text-sm" role="alert">
              {errors[0]?.message}
            </p>
          )}
        </>
      )}
    </fieldset>
  );
}

function WalkStop({
  title,
  stop,
  change,
}: {
  title: string;
  stop: NonNullable<FieldJourney["destination"]>;
  change: (patch: Partial<NonNullable<FieldJourney["destination"]>>) => void;
}) {
  const id = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium">{title}</legend>
      <div className="grid grid-cols-3 gap-2">
        <label htmlFor={`${id}-sector`}>
          Sector
          <NumberInput
            id={`${id}-sector`}
            optional
            value={stop.sector}
            placeholder="Auto"
            min={MAP_SECTOR_ID_MIN}
            max={MAP_SECTOR_ID_MAX}
            onOptionalValueChange={(sector) => change({ sector })}
          />
        </label>
        {(["longitude", "latitude"] as const).map((key) => (
          <label className="capitalize" key={key} htmlFor={`${id}-${key}`}>
            {key}
            <NumberInput
              id={`${id}-${key}`}
              value={stop[key]}
              min={0}
              max={SECTOR_MAP_MAX_DIMENSION - 1}
              onValueChange={(value) => change({ [key]: value })}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const emptyStop = { longitude: 0, latitude: 0 };
const field =
  "h-9 w-full min-w-0 rounded-md border bg-background px-2 py-1 text-foreground";
