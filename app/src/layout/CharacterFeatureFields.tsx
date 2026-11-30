"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCharacterFeatureOptions } from "@/hooks/characterSprites";
import type { faceShapes, facialHairStyles, hairstyles } from "@/validators/register";

/** Named, independent natural features shared by creation and saved appearance editing. */
export const CharacterFeatureFields = ({
  value,
  onChange,
  disabled,
  errors,
}: {
  value: CharacterFeatures;
  onChange: (patch: Partial<CharacterFeatures>) => void;
  disabled?: boolean;
  errors?: Partial<Record<keyof CharacterFeatures, string>>;
}) => {
  const id = useId();
  const { options: published } = useCharacterFeatureOptions();
  return (
    <fieldset disabled={disabled} className="grid min-w-0 grid-cols-2 gap-3">
      {(
        [
          ["face", "Face shape", published.face],
          ["hairstyle", "Hairstyle", published.hairstyle],
          ["facialHair", "Facial hair", published.facialHair],
        ] as const
      ).map(([name, label, options]) => (
        <div key={name} className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-${name}`}>{label}</Label>
          <Select
            value={value[name]}
            disabled={disabled}
            onValueChange={(selected) => onChange({ [name]: selected })}
          >
            <SelectTrigger id={`${id}-${name}`} aria-invalid={!!errors?.[name]}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!(options as readonly string[]).includes(value[name]) && (
                <SelectItem value={value[name]} disabled>
                  {value[name]} (unavailable)
                </SelectItem>
              )}
              {options.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors?.[name] && (
            <p role="alert" className="text-destructive text-xs">
              {errors[name]}
            </p>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 self-end py-2">
        {(["scar", "tattoo"] as const).map((name) => (
          <label
            key={name}
            className="flex items-center gap-2 text-sm"
            htmlFor={`${id}-${name}`}
          >
            <Checkbox
              id={`${id}-${name}`}
              checked={value[name]}
              disabled={disabled || (!published[name] && !value[name])}
              onCheckedChange={(checked) => onChange({ [name]: checked === true })}
            />
            {name === "scar" ? "Scar" : "Tattoo"}
          </label>
        ))}
      </div>
      {value.hairstyle === "Bald" && (
        <p className="col-span-2 text-muted-foreground text-xs">
          Hair colour still applies to facial hair.
        </p>
      )}
    </fieldset>
  );
};

export type CharacterFeatures = {
  face: (typeof faceShapes)[number];
  hairstyle: (typeof hairstyles)[number];
  facialHair: (typeof facialHairStyles)[number];
  scar: boolean;
  tattoo: boolean;
};
