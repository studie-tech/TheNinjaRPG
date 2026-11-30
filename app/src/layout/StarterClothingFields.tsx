"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { characterColors } from "@/validators/characterSprites";
import { clothingSwatches, type StarterClothing } from "@/validators/spriteWardrobe";

/** Independent dyes affect only clothing not covered by equipped gear. */
export const StarterClothingFields = ({
  value,
  onChange,
  disabled,
}: {
  value: StarterClothing;
  onChange: (clothing: StarterClothing) => void;
  disabled?: boolean;
}) => {
  const id = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <legend className="mb-1 font-medium text-sm">Starter clothing</legend>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["top", "Top"],
            ["trousers", "Trousers"],
            ["footwear", "Footwear"],
          ] as const
        ).map(([zone, label]) => (
          <div className="min-w-0 space-y-1" key={zone}>
            <Label htmlFor={`${id}-${zone}`}>{label}</Label>
            <Select
              disabled={disabled}
              value={value[zone]}
              onValueChange={(color) => onChange({ ...value, [zone]: color })}
            >
              <SelectTrigger id={`${id}-${zone}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {characterColors.map((color) => (
                  <SelectItem key={color} value={color}>
                    <span
                      className="mr-2 inline-block h-2.5 w-2.5 rounded-sm border border-black/20"
                      style={{ backgroundColor: clothingSwatches[color] }}
                      aria-hidden="true"
                    />
                    {color}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        Equipped clothing covers these colours.
      </p>
    </fieldset>
  );
};
