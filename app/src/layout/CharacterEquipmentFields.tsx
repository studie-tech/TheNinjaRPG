"use client";

import { useId, useState } from "react";
import {
  type Control,
  Controller,
  type FieldValues,
  type Path,
  useWatch,
} from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCharacterDesigns } from "@/hooks/characterModels";
import { CharacterAnimationCoverage } from "@/layout/CharacterAnimationCoverage";
import { CharacterColorSwatches } from "@/layout/CharacterColorSwatches";
import { CharacterDesignBrowser } from "@/layout/CharacterDesignBrowser";
import { CharacterPreview, characterAnimationLabels } from "@/layout/CharacterPreview";
import {
  resolveItemSprite,
  type SpriteItem,
  type SpriteVariant,
} from "@/libs/characterSprites/appearance";
import {
  characterDesignColors,
  characterDesignDyeZones,
  characterDesignName,
  characterMaterialLabel,
} from "@/libs/characterSprites/designs";
import { cn } from "@/libs/shadui";
import type {
  CharacterAnimationName,
  CharacterBody,
} from "@/validators/characterSprites";
import {
  characterMaterials,
  characterPreviewAnimationNames,
} from "@/validators/characterSprites";

/** Preview item and variant drafts with explicit inheritance, shared wardrobe controls and the game resolver. */
export const CharacterEquipmentFields = <
  T extends FieldValues,
  Context,
  Output extends FieldValues,
>({
  control,
  item,
  variant,
  className,
}: {
  control: Control<T, Context, Output>;
  item: SpriteItem;
  variant?: SpriteVariant;
  className?: string;
}) => {
  const id = useId();
  const [body, setBody] = useState<CharacterBody>("male");
  const [hand, setHand] = useState<"HAND_1" | "HAND_2">("HAND_1");
  const [animation, setAnimation] = useState<CharacterAnimationName>(
    item.slot === "HAND" ? "combat" : "idle",
  );
  const [profile, color, materialColors] = useWatch({
    control,
    name: [
      "characterProfile",
      "characterColor",
      "characterMaterialColors",
    ] as Path<T>[],
  });
  const overrides = {
    characterProfile: profile || null,
    characterColor: color || null,
    characterMaterialColors: materialColors || null,
  } as SpriteVariant;
  // Variant drafts inherit the saved base; base drafts replace their own saved overrides.
  const previewItem = variant ? item : { ...item, ...overrides };
  const previewVariant = variant ? { ...variant, ...overrides } : undefined;
  const visual = resolveItemSprite(previewItem, previewVariant);
  const designs = useCharacterDesigns({
    profiles: [visual.profile],
    enabled: visual.profile !== "NONE",
  });
  const selectedAsset = designs.data?.find((design) => design.id === visual.profile);
  const selectedDesign = selectedAsset?.characterConfig;
  const availableColors = selectedDesign ? characterDesignColors(selectedDesign) : [];
  const channels = selectedDesign
    ? [
        ...characterMaterials.filter(
          (material) =>
            characterDesignColors(selectedDesign, ["male", "female"], material).length >
            0,
        ),
        ...characterDesignDyeZones(selectedDesign),
      ]
    : [];

  return (
    <div className={cn("@container min-w-0", className)}>
      {/* 480px fits a 216px stage beside dyes in the classic 650px content column. */}
      <div className="grid items-start gap-4 @[480px]:grid-cols-[18rem_minmax(0,1fr)]">
        <aside
          className="min-w-0 space-y-3 rounded-md border bg-background/60 p-3 @[480px]:sticky @[480px]:top-4"
          aria-label="Equipment preview"
        >
          <fieldset className="grid grid-cols-2 gap-1.5" aria-label="Preview gender">
            {(["male", "female"] as const).map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={body === value ? "default" : "outline"}
                aria-pressed={body === value}
                onClick={() => setBody(value)}
              >
                {value === "male" ? "Male" : "Female"}
              </Button>
            ))}
          </fieldset>
          {item.slot === "HAND" && visual.profile !== "NONE" && (
            <fieldset className="grid grid-cols-2 gap-1.5" aria-label="Preview hand">
              {(["HAND_1", "HAND_2"] as const).map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={hand === value ? "default" : "outline"}
                  aria-pressed={hand === value}
                  onClick={() => setHand(value)}
                >
                  {value === "HAND_1" ? "Right hand" : "Left hand"}
                </Button>
              ))}
            </fieldset>
          )}
          <div className="grid grid-cols-2 items-center gap-3 @[480px]:grid-cols-1">
            <CharacterPreview
              className="w-full max-w-64"
              animation={animation}
              label={
                visual.profile === "NONE" ? "Hidden on character" : "Equipment preview"
              }
              user={{
                gender: body === "female" ? "Female" : "Male",
                items: [
                  {
                    equipped:
                      item.slot === "HAND"
                        ? hand
                        : item.slot && item.slot !== "NONE"
                          ? item.slot
                          : "ITEM",
                    item: previewItem,
                    activeVariant: previewVariant,
                  },
                ],
              }}
            />
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`${id}-animation`}>Preview animation</Label>
              <Select
                value={animation}
                onValueChange={(value) => setAnimation(value as CharacterAnimationName)}
              >
                <SelectTrigger id={`${id}-animation`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {characterPreviewAnimationNames.map((value) => (
                    <SelectItem key={value} value={value}>
                      {characterAnimationLabels[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </aside>
        <div className="min-w-0 space-y-4">
          <Controller
            control={control}
            name={"characterProfile" as Path<T>}
            render={({ field, fieldState }) => (
              <div className="space-y-2">
                <p className="font-medium text-sm">Equipment design</p>
                <p className="font-semibold" role="status">
                  {visual.profile === "NONE"
                    ? variant && !profile
                      ? "Item has no character design"
                      : profile === "NONE"
                        ? "Hidden on character"
                        : "Not configured"
                    : ((selectedAsset
                        ? characterDesignName(selectedAsset.name)
                        : undefined) ??
                      (designs.isPending ? "Loading design…" : visual.profile))}
                </p>
                {variant && !profile && (
                  <p className="text-muted-foreground text-xs">
                    Inherits the item's design. Colours can be overridden independently.
                  </p>
                )}
                {!variant && !profile && (
                  <p className="text-muted-foreground text-xs">
                    Choose how this item looks when equipped.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <CharacterDesignBrowser
                    key={item.slot}
                    body={body}
                    selected={visual.profile}
                    slot={item.slot}
                    onSelect={field.onChange}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-pressed={!profile}
                    onClick={() => field.onChange(null)}
                  >
                    {variant ? "Inherit item design" : "Not configured"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-pressed={profile === "NONE"}
                    onClick={() => field.onChange("NONE")}
                  >
                    Hide on character
                  </Button>
                </div>
                {fieldState.error && (
                  <p role="alert" className="text-destructive text-sm">
                    {fieldState.error.message}
                  </p>
                )}
                {(designs.error || designs.unavailable > 0) &&
                  visual.profile !== "NONE" && (
                    <div role="alert" className="space-y-1 text-sm">
                      <p>Could not load this equipment design.</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void designs.refetch()}
                      >
                        Retry design
                      </Button>
                    </div>
                  )}
              </div>
            )}
          />
          {selectedDesign && (
            <>
              <Controller
                control={control}
                name={"characterColor" as Path<T>}
                render={({ field, fieldState }) => (
                  <div className="space-y-2 border-t pt-3">
                    <CharacterColorSwatches
                      label="Equipment colour"
                      palette={selectedDesign.materialPalette}
                      value={field.value || "AUTO"}
                      values={["AUTO", ...availableColors]}
                      automaticLabel={
                        variant ? "Inherit item colour" : "Automatic colour"
                      }
                      onChange={(value) =>
                        field.onChange(value === "AUTO" ? null : value)
                      }
                    />
                    {!variant && !field.value && (
                      <p className="text-muted-foreground text-xs">
                        Uses gray when available, otherwise the design default.
                      </p>
                    )}
                    {(color || (variant && item.characterColor)) &&
                      !availableColors.includes(visual.color) && (
                        <p role="status" className="text-muted-foreground text-xs">
                          The saved colour is unavailable on both builds. The preview
                          uses the design default; choose an available colour to change
                          it.
                        </p>
                      )}
                    {fieldState.error && (
                      <p role="alert" className="text-destructive text-sm">
                        {fieldState.error.message}
                      </p>
                    )}
                  </div>
                )}
              />
              {channels.length > 0 && (
                <details className="rounded-md border p-3">
                  <summary className="cursor-pointer font-medium text-sm">
                    Individual colours
                  </summary>
                  <p className="mt-2 text-muted-foreground text-xs">
                    {variant
                      ? "Unset colours inherit the item. Each zone can be changed independently."
                      : "Dye materials and clothing zones separately. Unset zones follow the equipment colour."}
                  </p>
                  <div className="mt-3 space-y-3">
                    {channels.map((channel) => (
                      <Controller
                        key={channel}
                        control={control}
                        name={"characterMaterialColors" as Path<T>}
                        render={({ field }) => {
                          const values = (field.value ?? {}) as Record<
                            string,
                            string | null
                          >;
                          const isMaterial = characterMaterials.includes(
                            channel as (typeof characterMaterials)[number],
                          );
                          const palettes = characterDesignColors(
                            selectedDesign,
                            ["male", "female"],
                            isMaterial
                              ? (channel as (typeof characterMaterials)[number])
                              : "cloth",
                          );
                          return (
                            <div className="space-y-1">
                              <CharacterColorSwatches
                                label={`${characterMaterialLabel(selectedDesign, channel)} colour`}
                                palette={selectedDesign.materialPalette}
                                value={values[channel] ?? "AUTO"}
                                values={["AUTO", ...palettes]}
                                automaticLabel={
                                  variant
                                    ? isMaterial
                                      ? "Inherit item material"
                                      : "Inherit item dye"
                                    : isMaterial
                                      ? "Use equipment colour"
                                      : "Use cloth colour"
                                }
                                onChange={(value) =>
                                  field.onChange({
                                    ...values,
                                    [channel]: value === "AUTO" ? null : value,
                                  })
                                }
                              />
                              {values[channel] &&
                                !palettes.includes(values[channel]!) && (
                                  <p
                                    role="status"
                                    className="text-muted-foreground text-xs"
                                  >
                                    Saved colour "{values[channel]}" is unavailable.
                                    Choose a colour or restore inheritance.
                                  </p>
                                )}
                            </div>
                          );
                        }}
                      />
                    ))}
                  </div>
                </details>
              )}
              <CharacterAnimationCoverage
                config={selectedDesign}
                body={body}
                color={visual.color}
                materialColors={visual.materialColors}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
