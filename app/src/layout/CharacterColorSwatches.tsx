"use client";

import { Check } from "lucide-react";
import { Color } from "three/src/math/Color.js";
import { Label } from "@/components/ui/label";
import { cn } from "@/libs/shadui";
import { clothingSwatches } from "@/validators/spriteWardrobe";

/** Named palette choices shared by staff appearance editors, with an explicit inherited colour. */
export function CharacterColorSwatches({
  label,
  value,
  values,
  skin,
  palette,
  onChange,
  automaticLabel = "Match main color",
}: {
  label: string;
  value: string;
  values: string[];
  skin?: boolean;
  palette?: Record<string, [number, number, number]>;
  onChange: (value: string) => void;
  automaticLabel?: string;
}) {
  if (!values.length) return null;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm">
        <Label>{label}</Label>
        <span className="ml-2 text-muted-foreground text-xs">
          {value === "AUTO" ? automaticLabel : titleCase(value)}
        </span>
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {values.map((color) => (
          <button
            key={color}
            type="button"
            title={color === "AUTO" ? automaticLabel : titleCase(color)}
            aria-label={`${label}: ${color === "AUTO" ? automaticLabel : titleCase(color)}`}
            aria-pressed={value === color}
            className={cn(
              "flex size-8 items-center justify-center rounded-full border-2 border-background ring-1 ring-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              value === color && "ring-2 ring-primary",
            )}
            style={{
              backgroundColor:
                skin && color === "black" ? "#69452e" : swatchColor(color, palette),
              backgroundImage:
                color === "original"
                  ? "conic-gradient(#963c4b 0deg 90deg, #c7a55c 90deg 180deg, #365b82 180deg 270deg, #3e6961 270deg)"
                  : undefined,
            }}
            onClick={() => onChange(color)}
          >
            {color === "AUTO" ? (
              <span className="text-xs text-foreground">↶</span>
            ) : (
              value === color && (
                <Check
                  className="size-4 text-white drop-shadow-[0_1px_1px_black]"
                  aria-hidden
                />
              )
            )}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const titleCase = (name: string) =>
  name.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Authored dyes are linear RGB; CSS swatches display their sRGB equivalent. */
const swatchColor = (
  name: string,
  palette: Record<string, [number, number, number]> | undefined,
) => {
  const tint = palette?.[name];
  return tint ? new Color(...tint).getStyle() : (swatches[name] ?? name);
};

const swatches: Record<string, string> = {
  ...clothingSwatches,
  light: "#e8bf9e",
  olive: "#bc9667",
  ivory: "#f2dfcb",
  AUTO: "transparent",
  original: "transparent",
};
