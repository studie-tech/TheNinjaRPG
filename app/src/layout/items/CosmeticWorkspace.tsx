"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { ItemSlot } from "@/drizzle/constants";
import { IMG_EQUIP_SILHOUETTE } from "@/drizzle/constants";
import { useCosmetics } from "@/hooks/useCosmetics";
import { useSpriteWardrobe } from "@/hooks/useSpriteWardrobe";
import ContentImage from "@/layout/ContentImage";
import { EquipmentPreview } from "@/layout/EquipmentPreview";
import Image from "@/layout/Image";
import { EQUIPMENT_LAYOUT } from "@/layout/items/EquipmentFigure";
import Loader from "@/layout/Loader";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import { cosmeticSlotsForItem } from "@/libs/item";
import { slotName } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";

/** Choose and remove independent visual overrides using the equipment slot layout. */
export function CosmeticWorkspace({ user }: { user: SpriteUser }) {
  const id = useId();
  const {
    wardrobe: baseWardrobe,
    save: saveBaseWardrobe,
    error: baseError,
  } = useSpriteWardrobe();
  const [slot, setSlot] = useState<ItemSlot>("HEAD");
  const { wardrobe, select, error } = useCosmetics();
  if (wardrobe.isPending) return <Loader explanation="Loading cosmetics" />;
  if (!wardrobe.data)
    return (
      <div role="alert">
        Could not load cosmetics.{" "}
        <Button onClick={() => void wardrobe.refetch()}>Retry</Button>
      </div>
    );
  const { owned, slots, unlocks } = wardrobe.data;
  const current = slots.find((entry) => entry.slot === slot);
  const candidates = owned.filter((entry) =>
    cosmeticSlotsForItem(entry.item).includes(slot),
  );
  const isOccupied = user.items?.some(
    (entry) => entry.equipped === slot && (entry.quantity ?? 0) > 0,
  );
  return (
    <div className="@container">
      <div className="grid gap-4 p-3 @min-[600px]:grid-cols-[290px_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <EquipmentPreview
              user={{ ...user, spriteWardrobe: baseWardrobe, cosmeticSlots: slots }}
              items={user.items}
            />
            <label className="flex min-w-0 flex-1 items-center gap-2 text-sm @min-[600px]:hidden">
              Slot
              <select
                value={slot}
                onChange={(event) => setSlot(event.target.value as ItemSlot)}
                className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-foreground"
              >
                {EQUIPMENT_LAYOUT.map((entry) => (
                  <option key={entry.slot} value={entry.slot}>
                    {slotName(entry.slot)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="relative mx-auto hidden w-full max-w-[290px] @min-[600px]:block">
            <Image
              src={IMG_EQUIP_SILHOUETTE}
              alt="Cosmetic equipment slots"
              width={290}
              height={461}
              className="w-full opacity-50"
            />
            {EQUIPMENT_LAYOUT.map((entry) => {
              const selected = slots.find((selection) => selection.slot === entry.slot);
              const name = selected?.variant?.name ?? selected?.item?.name;
              return (
                <button
                  key={entry.slot}
                  type="button"
                  data-slot={entry.slot}
                  aria-label={`${slotName(entry.slot)} cosmetic${name ? `: ${name}` : ", empty"}`}
                  aria-current={slot === entry.slot ? "true" : undefined}
                  onClick={() => setSlot(entry.slot)}
                  className={cn(
                    "absolute flex aspect-square w-1/5 items-center justify-center rounded-xl border-2 bg-card p-1 text-xs",
                    entry.pos,
                    slot === entry.slot && "ring-4 ring-primary/60",
                  )}
                >
                  {selected?.item ? (
                    <ContentImage
                      image={selected.variant?.image ?? selected.item.image}
                      alt={name ?? entry.label}
                      className="h-full w-full"
                      hideBorder
                    />
                  ) : (
                    entry.label
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <section
          aria-label={`${slotName(slot)} cosmetic choices`}
          aria-busy={select.isPending}
          className="flex max-h-[600px] min-w-0 flex-col gap-3 overflow-y-auto p-1"
        >
          <fieldset
            className="space-y-2 border-b pb-3"
            disabled={saveBaseWardrobe.isPending}
            aria-busy={saveBaseWardrobe.isPending}
          >
            <legend className="mb-2 font-semibold text-sm">Base accessories</legend>
            <p className="text-muted-foreground text-xs">
              Removable accessories appear wherever equipped gear leaves them visible.
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {(
                [
                  ["eyeWrap", "Eye wrap"],
                  ["glasses", "Glasses"],
                  ["piercing", "Piercing"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  htmlFor={`${id}-${key}`}
                  className="flex items-center gap-2 text-sm"
                >
                  <Checkbox
                    id={`${id}-${key}`}
                    checked={baseWardrobe.accessories[key]}
                    disabled={saveBaseWardrobe.isPending}
                    onCheckedChange={(checked) =>
                      saveBaseWardrobe.mutate({
                        accessories: {
                          ...baseWardrobe.accessories,
                          [key]: checked === true,
                        },
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            {saveBaseWardrobe.isPending && (
              <p role="status" className="text-xs">
                Saving accessories…
              </p>
            )}
            {baseError && (
              <p role="alert" className="text-destructive text-sm">
                {baseError}
              </p>
            )}
          </fieldset>
          <h2 className="font-bold text-xl">{slotName(slot)}</h2>
          {current && (
            <div className="rounded-lg border p-3">
              <p>{current.variant?.name ?? current.item?.name}</p>
              {!isOccupied && (
                <p className="text-sm text-muted-foreground">
                  Saved. Equip gear in this slot to display the cosmetic.
                </p>
              )}
              <Button
                variant="outline"
                disabled={select.isPending}
                onClick={() =>
                  select.mutate({
                    slot: slot as Exclude<ItemSlot, "NONE">,
                    itemId: null,
                  })
                }
              >
                Remove cosmetic
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {candidates.length === 0 && (
            <p>
              Make an item cosmetic from your backpack to unlock its appearance for this
              slot.
            </p>
          )}
          {candidates.map(({ item }) => (
            <div key={item.id} className="rounded-lg border p-3">
              <h3 className="mb-2 break-words font-semibold text-sm">{item.name}</h3>
              <div className="grid grid-cols-2 gap-2 @min-[900px]:grid-cols-3">
                {[
                  null,
                  ...item.variants.filter((variant) =>
                    unlocks.some((unlock) => unlock.variantId === variant.id),
                  ),
                ].map((variant) => {
                  const isSelected =
                    current?.itemId === item.id &&
                    current.variantId === (variant?.id ?? null);
                  return (
                    <Button
                      key={variant?.id ?? "base"}
                      variant={isSelected ? "secondary" : "outline"}
                      className="h-auto min-w-0 flex-col gap-2 whitespace-normal p-2 text-center"
                      disabled={select.isPending || isSelected}
                      onClick={() =>
                        select.mutate({
                          slot: slot as Exclude<ItemSlot, "NONE">,
                          itemId: item.id,
                          variantId: variant?.id ?? null,
                        })
                      }
                    >
                      <ContentImage
                        image={variant?.image ?? item.image}
                        alt={variant?.name ?? item.name}
                        className="h-12 w-12 shrink-0"
                        hideBorder
                      />
                      <span className="w-full break-words text-xs">
                        {variant?.name ?? item.name}
                        {isSelected ? " · Selected" : ""}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
