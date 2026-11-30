"use client";

import type React from "react";
import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { useSpriteWardrobe } from "@/hooks/useSpriteWardrobe";
import {
  CharacterFeatureFields,
  type CharacterFeatures,
} from "@/layout/CharacterFeatureFields";
import { CharacterPreview } from "@/layout/CharacterPreview";
import { StarterClothingFields } from "@/layout/StarterClothingFields";
import { showMutationToast } from "@/libs/toast";
import type { BaseServerResponse } from "@/server/api/trpc";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  type Attribute,
  type Color,
  colors,
  eyeColors,
  faceShapes,
  facialHairStyles,
  getCharacterAttributes,
  hairstyles,
  type SkinColor,
  skin_colors,
} from "@/validators/register";

/** Edit saved palettes and compatible traits while sharing the authoritative appearance snapshot. */
export const AttributeChange: React.FC = () => {
  const { data: spriteUser, updateUser: updateSpriteUser } =
    useRequiredUserDataSelector((u) => ({
      attributes: u.attributes,
      gender: u.gender,
      spriteWardrobe: u.spriteWardrobe,
      items: u.items,
    }));
  const { wardrobe, save: saveWardrobe, error: wardrobeError } = useSpriteWardrobe();
  const saveFlight = useSingleFlight<string>();
  const pendingAttribute = saveFlight.pending;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const {
    data,
    refetch,
    isPending: isLoading,
  } = api.profile.getUserAttributes.useQuery(undefined);
  const choices = getCharacterAttributes(
    (data ?? spriteUser?.attributes ?? []).map((row) => row.attribute),
  );
  const isBusy = pendingAttribute !== null || isLoading;
  const { mutateAsync: insertAttr } = api.profile.insertAttribute.useMutation();
  const { mutateAsync: deleteAttr } = api.profile.deleteAttribute.useMutation();

  // Attribute mutations refetch their query; the shared snapshot also refreshes sector visuals.
  useEffect(() => {
    if (
      spriteUser &&
      data &&
      JSON.stringify(data.map(({ attribute }) => attribute)) !==
        JSON.stringify(spriteUser?.attributes?.map(({ attribute }) => attribute))
    )
      void updateSpriteUser({ attributes: data });
  }, [data, updateSpriteUser, spriteUser?.attributes]);

  const saveSelection = async (
    attribute: string,
    save: () => Promise<BaseServerResponse>,
  ) => {
    await saveFlight.run(attribute, async () => {
      setErrorMessage(null);
      try {
        const result = await save();
        showMutationToast(result);
        if (result.success) await refetch();
        else setErrorMessage(result.message ?? "Could not save appearance. Try again.");
      } catch (error) {
        // The shared handler reports transport failures; keep the saved selection and allow retry here.
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Could not save appearance. Try again.",
        );
      }
    });
  };

  const features: CharacterFeatures = {
    face:
      faceShapes.find((choice) => choices.traits.includes(choice)) ??
      (spriteUser?.gender === "Female" ? "Soft features" : "Hard features"),
    hairstyle:
      hairstyles.find((choice) => choices.traits.includes(choice)) ?? "Short Hair",
    facialHair:
      facialHairStyles.find((choice) => choices.traits.includes(choice)) ?? "None",
    scar: choices.traits.includes("Scar"),
    tattoo: choices.traits.includes("Tattoo"),
  };
  return (
    <div className="@container space-y-3 py-3">
      <div className="grid items-start gap-4 @[420px]:grid-cols-[12rem_minmax(0,1fr)]">
        <CharacterPreview
          allowHeadZoom
          className="w-48 @[420px]:w-full"
          user={{
            ...spriteUser,
            spriteWardrobe: wardrobe,
            attributes: data ?? spriteUser?.attributes,
          }}
        />
        <div className="min-w-0 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["Hair", "Hair color", colors],
                ["Eyes", "Eye color", eyeColors],
                ["Skin", "Skin color", skin_colors],
              ] as const
            ).map(([attribute, label, options]) => (
              <div key={attribute} className="min-w-0 space-y-1">
                <Label htmlFor={`character-${attribute}`}>{label}</Label>
                <Select
                  disabled={isBusy}
                  value={choices[attribute]}
                  onValueChange={(color) =>
                    void saveSelection(attribute, () =>
                      insertAttr({
                        attribute,
                        color: color as Color | SkinColor | (typeof eyeColors)[number],
                      }),
                    )
                  }
                >
                  <SelectTrigger id={`character-${attribute}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {!(options as readonly string[]).includes(choices[attribute]) && (
                      <SelectItem value={choices[attribute]}>
                        {choices[attribute]}
                      </SelectItem>
                    )}
                    {options.map((color) => (
                      <SelectItem key={color} value={color}>
                        {color}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
          <CharacterFeatureFields
            disabled={isBusy}
            value={features}
            onChange={(patch) => {
              for (const [name, value] of Object.entries(patch)) {
                const old = features[name as keyof CharacterFeatures];
                const attribute =
                  name === "scar"
                    ? "Scar"
                    : name === "tattoo"
                      ? "Tattoo"
                      : (value as string);
                void saveSelection(name, () =>
                  value === false || value === "None"
                    ? deleteAttr({
                        attribute: typeof old === "string" ? old : attribute,
                      })
                    : insertAttr({ attribute: attribute as Attribute }),
                );
              }
            }}
          />
          <div className="border-t pt-3">
            <StarterClothingFields
              value={wardrobe.clothing}
              disabled={saveWardrobe.isPending}
              onChange={(clothing) => saveWardrobe.mutate({ clothing })}
            />
          </div>

          {(isBusy || saveWardrobe.isPending) && (
            <p role="status" className="text-muted-foreground text-xs">
              Saving appearance…
            </p>
          )}
          {(errorMessage || wardrobeError) && (
            <p role="alert" className="text-destructive text-sm">
              {errorMessage || wardrobeError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
