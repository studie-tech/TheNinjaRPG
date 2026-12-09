"use client";

import { Check, Search, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CharacterColorSwatches } from "@/layout/CharacterColorSwatches";
import { CharacterThumbnail } from "@/layout/CharacterThumbnail";
import {
  type CharacterDesignConfig,
  characterDesignColors,
  characterDesignDyeZones,
  characterDesignEyes,
  characterMaterialLabel,
  characterDesignName as wardrobeName,
} from "@/libs/characterSprites/designs";
import { characterWardrobeCategory } from "@/libs/characterSprites/playground";
import { cn } from "@/libs/shadui";

import type { CharacterPlaygroundRecipe } from "@/validators/characterPlayground";
import { characterMaterials } from "@/validators/characterSprites";

type Design = {
  id: string;
  name: string;
  hidden: boolean;
  characterConfig: CharacterDesignConfig | null;
};
type Layer = CharacterPlaygroundRecipe["layers"][number];

/** Visual wardrobe: selecting artwork dresses its destination immediately, without layer setup. */
export function CharacterWardrobe({
  designs,
  recipe,
  selected,
  onSelect,
  onWear,
  onPatch,
  onRemove,
}: {
  designs: Design[];
  recipe: CharacterPlaygroundRecipe;
  selected: string;
  onSelect: (slot: string) => void;
  onWear: (
    design: Design & { characterConfig: CharacterDesignConfig },
    hand: "left" | "right",
  ) => void;
  onPatch: (slot: string, patch: Partial<Layer>) => void;
  onRemove: (slot: string) => void;
}) {
  const [section, setSection] = useState("appearance");
  const [category, setCategory] = useState("hair");
  const [hand, setHand] = useState<"left" | "right">("right");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const categories = wardrobeSections[section]!;
  const chooseCategory = (value: string) => {
    setCategory(value);
    setSearch("");
    setPage(0);
  };
  const allCategoryLayers = recipe.layers.filter((layer) => {
    const config = designs.find(
      (design) => design.id === layer.profile,
    )?.characterConfig;
    return (
      config &&
      characterWardrobeCategory(config) === category &&
      (category !== "weapons" || !!layer.mirror === (hand === "left"))
    );
  });
  const categoryLayers = ["tops", "bottoms", "footwear", "outfits", "arms"].includes(
    category,
  )
    ? allCategoryLayers.filter(
        (layer) =>
          !recipe.layers.some(
            (other) =>
              other.enabled &&
              other.slot !== layer.slot &&
              configsReplace(other.profile, layer.slot),
          ),
      )
    : allCategoryLayers;
  function configsReplace(profile: string, slot: string) {
    return designs
      .find((design) => design.id === profile)
      ?.characterConfig?.replacementSlots.includes(
        slot as CharacterDesignConfig["replacementSlots"][number],
      );
  }
  const active =
    categoryLayers.find((layer) => layer.slot === selected) ?? categoryLayers.at(-1);
  const activeDesign = designs.find((design) => design.id === active?.profile);
  const matches = designs.filter(
    (design) =>
      design.characterConfig &&
      !design.hidden &&
      characterWardrobeCategory(design.characterConfig) === category &&
      `${design.name} ${design.id}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const removable = !["body", "head"].includes(category);
  const pageSize = removable ? 8 : 9;
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  return (
    <section className="min-w-0 space-y-3" aria-label="Character wardrobe">
      <Tabs
        value={section}
        onValueChange={(value) => {
          setSection(value);
          chooseCategory(wardrobeSections[value]![0]![0]);
        }}
      >
        <TabsList className="grid grid-cols-3">
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="clothing">Clothing</TabsTrigger>
          <TabsTrigger value="equipment">Equipment</TabsTrigger>
        </TabsList>
        <TabsContent value={section} className="space-y-3">
          <fieldset className="flex flex-wrap gap-1.5" aria-label="Wardrobe category">
            {categories.map(([value, label]) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={category === value ? "default" : "outline"}
                aria-pressed={category === value}
                onClick={() => chooseCategory(value)}
              >
                {label}
              </Button>
            ))}
          </fieldset>
          {category === "weapons" && (
            <fieldset className="flex items-center gap-2" aria-label="Weapon hand">
              <span className="text-sm">Equip in</span>
              {(["right", "left"] as const).map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={hand === value ? "default" : "outline"}
                  aria-pressed={hand === value}
                  onClick={() => setHand(value)}
                >
                  {value === "right" ? "Right hand" : "Left hand"}
                </Button>
              ))}
            </fieldset>
          )}
          <div className="rounded-md border border-border bg-background/60 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-muted-foreground text-xs">
                  {category === "hair"
                    ? "Hairstyle"
                    : category === "head"
                      ? "Face"
                      : "Selected"}
                </p>
                <p className="font-semibold text-sm">
                  {activeDesign
                    ? wardrobeName(activeDesign.name)
                    : emptyLabel(category)}
                </p>
              </div>
              {active && removable && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${wardrobeName(activeDesign?.name ?? active.profile)}`}
                  onClick={() => onRemove(active.slot)}
                >
                  <X className="mr-1 size-3" aria-hidden />
                  Remove
                </Button>
              )}
            </div>
            {categoryLayers.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {categoryLayers.map((layer) => (
                  <Button
                    key={layer.slot}
                    type="button"
                    size="sm"
                    variant={active?.slot === layer.slot ? "secondary" : "ghost"}
                    onClick={() => onSelect(layer.slot)}
                  >
                    {wardrobeName(
                      designs.find((design) => design.id === layer.profile)?.name ??
                        layer.profile,
                    )}
                  </Button>
                ))}
              </div>
            )}
            {active && activeDesign?.characterConfig && (
              <WardrobeColors
                layer={active}
                config={activeDesign.characterConfig}
                body={recipe.body}
                onChange={(patch) => onPatch(active.slot, patch)}
              />
            )}
            {active && !active.enabled && (
              <p className="mt-2 text-sm">
                Hidden in the preview.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => onPatch(active.slot, { enabled: true })}
                >
                  Show it
                </button>
              </p>
            )}
            {active &&
              recipe.layers.some(
                (layer) =>
                  layer.enabled &&
                  layer.slot !== active.slot &&
                  designs
                    .find((design) => design.id === layer.profile)
                    ?.characterConfig?.replacementSlots.includes(
                      active.slot as CharacterDesignConfig["replacementSlots"][number],
                    ),
              ) && (
                <p className="mt-2 text-muted-foreground text-xs">
                  Covered by your outfit or headwear. Remove that piece to see this
                  choice.
                </p>
              )}
          </div>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search wardrobe"
              className="pl-9"
              placeholder={`Search ${categories.find(([value]) => value === category)?.[1].toLowerCase() ?? "designs"}…`}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </div>
          <p
            className="flex flex-wrap justify-between gap-1 text-muted-foreground text-xs"
            role="status"
          >
            <span>
              {matches.length} {matches.length === 1 ? "choice" : "choices"}
            </span>
            <span>Click a design to wear it</span>
          </p>
          <fieldset className="grid grid-cols-3 gap-2" aria-label="Available designs">
            {currentPage === 0 && removable && !search && (
              <button
                type="button"
                aria-pressed={!active}
                className={cn(
                  cardClass,
                  !active && "border-primary bg-accent ring-1 ring-primary",
                )}
                onClick={() =>
                  allCategoryLayers.forEach((layer) => {
                    onRemove(layer.slot);
                  })
                }
              >
                <span className="flex h-20 items-center justify-center text-muted-foreground">
                  <X className="size-7" aria-hidden />
                </span>
                <span className="font-medium text-xs">{emptyLabel(category)}</span>
              </button>
            )}
            {matches
              .slice(currentPage * pageSize, (currentPage + 1) * pageSize)
              .map((design) => {
                const worn = categoryLayers.find(
                  (layer) => layer.enabled && layer.profile === design.id,
                );
                return (
                  <button
                    key={design.id}
                    type="button"
                    aria-pressed={!!worn}
                    aria-label={`Wear ${wardrobeName(design.name)}`}
                    className={cn(
                      cardClass,
                      worn && "border-primary bg-accent ring-1 ring-primary",
                    )}
                    onClick={() =>
                      worn
                        ? onSelect(worn.slot)
                        : onWear(
                            design as Design & {
                              characterConfig: CharacterDesignConfig;
                            },
                            hand,
                          )
                    }
                  >
                    {worn && (
                      <Check
                        className="absolute top-1 right-1 size-4 text-primary"
                        aria-hidden
                      />
                    )}
                    <CharacterThumbnail
                      config={design.characterConfig!}
                      body={recipe.body}
                      label={wardrobeName(design.name)}
                      className="mx-auto h-20 w-full"
                    />
                    <span className="line-clamp-2 font-medium text-xs">
                      {wardrobeName(design.name)}
                    </span>
                  </button>
                );
              })}
          </fieldset>
          {!matches.length && (
            <div className="py-5 text-center text-sm">
              <p>No designs match your search.</p>
              <Button
                type="button"
                variant="link"
                onClick={() => {
                  setSearch("");
                  setPage(0);
                }}
              >
                Clear search
              </Button>
            </div>
          )}
          {pages > 1 && (
            <nav
              className="flex items-center justify-between gap-2"
              aria-label="Wardrobe pages"
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </Button>
              <span className="text-muted-foreground text-xs">
                {currentPage + 1} / {pages}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={currentPage + 1 >= pages}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}

function WardrobeColors({
  layer,
  config,
  body,
  onChange,
}: {
  layer: Layer;
  config: CharacterDesignConfig;
  body: CharacterPlaygroundRecipe["body"];
  onChange: (patch: Partial<Layer>) => void;
}) {
  const palettes = characterDesignColors(config, [body]);
  const eyes = characterDesignEyes(config, body, layer.color);
  const zones = characterDesignDyeZones(config);
  const channels = [
    ...characterMaterials.filter(
      (material) => characterDesignColors(config, [body], material).length > 0,
    ),
    ...zones,
  ];
  const skin = ["body", "head"].includes(config.category);
  return (
    <div className="mt-3 space-y-3">
      <CharacterColorSwatches
        label={
          skin
            ? "Skin tone"
            : ["hair", "beard"].includes(config.category)
              ? "Hair color"
              : "Main color"
        }
        value={layer.color}
        values={palettes}
        skin={skin}
        palette={
          ["body", "head", "hair", "beard"].includes(config.category)
            ? undefined
            : config.materialPalette
        }
        onChange={(color) => onChange({ color })}
      />
      {eyes.length > 1 && (
        <CharacterColorSwatches
          label="Eye color"
          value={layer.eyes ?? config.defaultEyes}
          values={eyes}
          onChange={(value) => onChange({ eyes: value })}
        />
      )}
      {channels.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">Individual colors</summary>
          <div className="mt-3 space-y-3">
            {channels.map((channel) => (
              <CharacterColorSwatches
                key={channel}
                label={
                  config.materialLabels?.[
                    channel as (typeof characterMaterials)[number]
                  ] ??
                  channelLabels[channel] ??
                  characterMaterialLabel(config, channel)
                }
                value={layer.materialColors?.[channel] ?? "AUTO"}
                palette={config.materialPalette}
                values={[
                  "AUTO",
                  ...characterDesignColors(
                    config,
                    [body],
                    characterMaterials.includes(
                      channel as (typeof characterMaterials)[number],
                    )
                      ? (channel as (typeof characterMaterials)[number])
                      : undefined,
                  ),
                ]}
                onChange={(color) =>
                  onChange({
                    materialColors: {
                      [channel]: color === "AUTO" ? null : color,
                    },
                  })
                }
              />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

const emptyLabel = (category: string) =>
  category === "hair" ? "Bald" : category === "beard" ? "Clean shaven" : "None";
const cardClass =
  "relative flex min-w-0 flex-col justify-start gap-2 rounded-md border border-border bg-background/60 p-2 text-center hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const wardrobeSections: Record<string, [string, string][]> = {
  appearance: [
    ["hair", "Hair"],
    ["head", "Face & eyes"],
    ["beard", "Facial hair"],
    ["body", "Body & skin"],
  ],
  clothing: [
    ["tops", "Tops"],
    ["bottoms", "Bottoms"],
    ["footwear", "Footwear"],
    ["outfits", "Full outfits"],
    ["arms", "Arms & hands"],
  ],
  equipment: [
    ["weapons", "Weapons"],
    ["headwear", "Headwear"],
    ["accessories", "Accessories"],
  ],
};
const channelLabels: Record<string, string> = {
  cloth: "Fabric",
  metal: "Metal",
  wood: "Wood",
  trim: "Trim",
  top: "Top",
  trousers: "Trousers",
  wraps: "Wraps",
  footwear: "Footwear",
};
