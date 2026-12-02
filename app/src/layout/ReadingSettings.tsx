"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useReadingPreferences } from "@/hooks/useReadingPreferences";
import { CombatLogDescription, CombatLogEffect } from "@/layout/combatLogText";
import {
  DEFAULT_READING_PREFERENCES,
  READING_OPTIONS,
  type ReadingPreferences,
} from "@/libs/readingPreferences";

/** Profile display controls with an immediate preview, save feedback, and reset. */
export const ReadingSettings = () => {
  const id = useId();
  const { preferences, updatePreferences, isPersisted } = useReadingPreferences();

  return (
    <section className="space-y-3" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="font-semibold text-sm">
        Visual and reading accessibility
      </h3>
      <p className="text-muted-foreground text-xs">
        Choose what feels comfortable to read. Changes apply immediately on every
        device. Color presets adjust interface colors and battle logs in every layout;
        artwork keeps its original colors. Contrast is independent of reading colors.
        Combat emphasis highlights action names, stats, and effect terms.
      </p>
      <p className="text-muted-foreground text-xs" role="status">
        {isPersisted
          ? "Preferences are saved in this browser."
          : "Your browser could not save these preferences. They apply temporarily and may reset when you reload."}
      </p>
      {!isPersisted && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => updatePreferences(preferences)}
        >
          Try saving again
        </Button>
      )}
      {Object.entries(READING_LABELS).map(([field, label]) => {
        const key = field as keyof ReadingPreferences;
        return (
          <div key={key} className="space-y-1">
            <Label htmlFor={`${id}-${key}`}>{label}</Label>
            <Select
              value={preferences[key]}
              onValueChange={(value) =>
                updatePreferences({ ...preferences, [key]: value })
              }
            >
              <SelectTrigger id={`${id}-${key}`} className="h-auto min-h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {READING_OPTIONS[key].map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      })}
      <div className="rounded-md border bg-card p-3 text-card-foreground">
        <p className="font-semibold">Reading preview</p>
        <p>
          Your next mission awaits. Read the briefing, prepare your jutsu, and travel
          safely through Seichi.
        </p>
      </div>
      <div
        data-combat-log
        data-theme="light"
        className="group/combat-log rounded-md border bg-white p-3 text-black"
      >
        <p className="font-semibold">Battle log preview (light)</p>
        <CombatLogPreview />
      </div>
      <div
        data-combat-log
        data-theme="dark"
        className="group/combat-log rounded-md border border-slate-700 bg-slate-950 p-3 text-slate-100"
      >
        <p className="font-semibold">Battle log preview (dark)</p>
        <CombatLogPreview />
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-auto min-h-8 whitespace-normal"
        onClick={() => updatePreferences(DEFAULT_READING_PREFERENCES)}
      >
        Reset accessibility preferences
      </Button>
    </section>
  );
};

const READING_LABELS = {
  font: "Reading font",
  spacing: "Letter spacing",
  lineHeight: "Line height",
  palette: "Reading colors",
  colorVision: "Color vision preset",
  contrast: "Contrast",
  emphasis: "Combat text emphasis",
} satisfies Record<keyof ReadingPreferences, string>;

/** Uses the same text markers and colors as saved and live battle logs. */
const CombatLogPreview = () => (
  <>
    <p>
      <CombatLogDescription description="Shadow Strike: Your ninja uses a jutsu." />
    </p>
    <p data-log-color="red" className="text-red-700">
      <CombatLogEffect text="The opponent takes Ninjutsu damage and is stunned." />
    </p>
    <p data-log-color="green" className="text-green-700">
      <CombatLogEffect text="Your ninja heals and restores chakra." />
    </p>
  </>
);
